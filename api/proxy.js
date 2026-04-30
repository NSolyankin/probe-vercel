// Полноценный прозрачный прокси Supabase на Vercel.
// Принимает любой путь и проксирует его на Supabase, сохраняя метод, заголовки и тело.
//
// Маршрутизация (см. vercel.json):
//   /healthcheck                 -> ловится rewrite'ом, отвечает локально (без Supabase)
//   /auth/v1/token?...           -> path=auth/v1/token, query прокидывается as-is
//   /rest/v1/profiles?...        -> path=rest/v1/profiles, и т.д.
//
// CORS: эхо запрошенных заголовков (как делает текущий Cloudflare Worker).

const SUPABASE_URL = 'https://nxxjbiwrkrlylpfypzvi.supabase.co';

// Заголовки, которые нельзя проксировать клиенту в ответе (управляются движком).
const HOP_BY_HOP_RESPONSE = new Set([
  'connection', 'keep-alive', 'transfer-encoding', 'te', 'trailer',
  'upgrade', 'proxy-authorization', 'proxy-authenticate',
  'content-encoding', 'content-length'
]);

// Заголовки запроса, которые лучше не передавать в Supabase.
const SKIP_REQUEST_HEADERS = new Set([
  'host', 'connection', 'content-length', 'cookie',
  'x-forwarded-for', 'x-forwarded-host', 'x-forwarded-proto',
  'x-real-ip', 'x-vercel-id', 'x-vercel-deployment-url',
  'x-vercel-forwarded-for', 'x-vercel-ip-country',
  'x-vercel-ip-country-region', 'x-vercel-ip-city',
  'x-vercel-ip-latitude', 'x-vercel-ip-longitude',
  'x-vercel-ip-timezone', 'x-vercel-proxied-for',
  'x-vercel-sc-headers', 'x-vercel-sc-host'
]);

function corsHeaders(req) {
  // Эхо запрошенных заголовков, как в Cloudflare Worker
  const reqHeaders = req.headers['access-control-request-headers'] || '*';
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD',
    'Access-Control-Allow-Headers': reqHeaders,
    'Access-Control-Expose-Headers': '*',
    'Access-Control-Max-Age': '86400'
  };
}

// Читает сырое тело запроса как Buffer (когда bodyParser: false)
function readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

module.exports = async (req, res) => {
  // Preflight CORS
  if (req.method === 'OPTIONS') {
    Object.entries(corsHeaders(req)).forEach(([k, v]) => res.setHeader(k, v));
    return res.status(204).end();
  }

  // Берём path из query (его установит vercel.json через rewrite).
  // path может прийти строкой 'auth/v1/token' или массивом ['auth','v1','token']
  const path = (req.query && req.query.path) || '';
  const pathStr = Array.isArray(path) ? path.join('/') : String(path);

  // Healthcheck — отдельный быстрый ответ, не идём в Supabase
  if (pathStr === 'healthcheck' || pathStr === '') {
    Object.entries(corsHeaders(req)).forEach(([k, v]) => res.setHeader(k, v));
    res.setHeader('Content-Type', 'application/json');
    return res.status(200).json({
      ok: true,
      platform: 'vercel',
      timestamp: new Date().toISOString(),
      version: 'proxy-v1'
    });
  }

  // Сборка целевого URL: SUPABASE_URL + '/' + pathStr + query (без 'path').
  const targetUrl = new URL(SUPABASE_URL + '/' + pathStr.replace(/^\/+/, ''));
  Object.entries(req.query || {}).forEach(([key, value]) => {
    if (key === 'path') return;
    if (Array.isArray(value)) {
      value.forEach(v => targetUrl.searchParams.append(key, v));
    } else if (value != null) {
      targetUrl.searchParams.append(key, value);
    }
  });

  // Заголовки запроса — копируем все, кроме служебных
  const fwdHeaders = {};
  Object.entries(req.headers || {}).forEach(([k, v]) => {
    if (SKIP_REQUEST_HEADERS.has(k.toLowerCase())) return;
    if (Array.isArray(v)) {
      fwdHeaders[k] = v.join(', ');
    } else if (v != null) {
      fwdHeaders[k] = String(v);
    }
  });

  // Тело запроса — читаем сырое тело для всех методов, кроме GET/HEAD.
  let body = undefined;
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  if (hasBody) {
    try {
      const rawBody = await readRawBody(req);
      if (rawBody && rawBody.length > 0) {
        body = rawBody;
      }
    } catch (err) {
      Object.entries(corsHeaders(req)).forEach(([k, v]) => res.setHeader(k, v));
      res.setHeader('Content-Type', 'application/json');
      return res.status(400).json({
        ok: false,
        platform: 'vercel',
        error: 'Failed to read request body: ' + (err && err.message || String(err))
      });
    }
  }

  try {
    const upstream = await fetch(targetUrl.toString(), {
      method: req.method,
      headers: fwdHeaders,
      body,
      redirect: 'manual'
    });

    // Прокидываем статус
    res.status(upstream.status);

    // Прокидываем заголовки ответа, кроме hop-by-hop
    upstream.headers.forEach((value, key) => {
      if (HOP_BY_HOP_RESPONSE.has(key.toLowerCase())) return;
      res.setHeader(key, value);
    });

    // CORS-заголовки — добавляем поверх
    Object.entries(corsHeaders(req)).forEach(([k, v]) => res.setHeader(k, v));

    // Тело ответа — отдаём как есть, без парсинга
    const buf = Buffer.from(await upstream.arrayBuffer());
    return res.send(buf);
  } catch (err) {
    Object.entries(corsHeaders(req)).forEach(([k, v]) => res.setHeader(k, v));
    res.setHeader('Content-Type', 'application/json');
    return res.status(502).json({
      ok: false,
      platform: 'vercel',
      error: 'Upstream error: ' + (err && err.message || String(err))
    });
  }
};

// Отключаем body parsing, чтобы получать сырое тело
module.exports.config = {
  api: {
    bodyParser: false
  }
};
