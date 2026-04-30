// Разведочный прокси-эндпоинт на Vercel.
// Цель: узнать, проходит ли ТСПУ запросы к *.vercel.app.
//
// Маршруты:
//   GET  /api/probe?action=healthcheck   -> {"ok":true,"platform":"vercel"}
//   GET  /api/probe?action=test-supabase -> результат GET-запроса к Supabase
//   POST /api/probe?action=test-echo     -> возвращает тело запроса обратно

const SUPABASE_URL = 'https://nxxjbiwrkrlylpfypzvi.supabase.co';

// CORS-заголовки: разрешаем доступ с любого домена
function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Max-Age': '86400'
  };
}

module.exports = async (req, res) => {
  // Preflight CORS
  if (req.method === 'OPTIONS') {
    Object.entries(corsHeaders()).forEach(([k, v]) => res.setHeader(k, v));
    return res.status(204).end();
  }

  Object.entries(corsHeaders()).forEach(([k, v]) => res.setHeader(k, v));

  const action = (req.query && req.query.action) || 'healthcheck';

  // healthcheck — простой ответ, что прокси жив
  if (action === 'healthcheck') {
    return res.status(200).json({
      ok: true,
      platform: 'vercel',
      timestamp: new Date().toISOString()
    });
  }

  // test-supabase — пробуем сходить на Supabase из этого прокси
  if (action === 'test-supabase') {
    try {
      const r = await fetch(SUPABASE_URL + '/rest/v1/', {
        method: 'GET',
        headers: { 'Accept': 'application/json' }
      });
      const text = await r.text();
      return res.status(200).json({
        ok: true,
        platform: 'vercel',
        supabase_status: r.status,
        supabase_response_preview: text.slice(0, 200)
      });
    } catch (e) {
      return res.status(500).json({
        ok: false,
        platform: 'vercel',
        error: String(e && e.message || e)
      });
    }
  }

  // test-echo — принимает POST с JSON и возвращает обратно
  if (action === 'test-echo') {
    if (req.method !== 'POST') {
      return res.status(405).json({ ok: false, error: 'POST required for test-echo' });
    }
    return res.status(200).json({
      ok: true,
      platform: 'vercel',
      method: req.method,
      received_body: req.body || null,
      headers_seen: {
        'content-type': req.headers['content-type'] || null,
        'user-agent': req.headers['user-agent'] || null
      }
    });
  }

  return res.status(400).json({ ok: false, error: 'Unknown action: ' + action });
};
