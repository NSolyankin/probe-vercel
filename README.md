# probe-vercel

Разведочный эндпоинт на Vercel для проверки, проходит ли ТСПУ запросы к `*.vercel.app`.

## Endpoints

После деплоя на Vercel (домен будет `https://<project-name>.vercel.app`):

- `GET https://<project>.vercel.app/api/probe?action=healthcheck`
- `GET https://<project>.vercel.app/api/probe?action=test-supabase`
- `POST https://<project>.vercel.app/api/probe?action=test-echo` (с JSON-телом)

## Как задеплоить

1. Создать репозиторий на GitHub (например, `probe-vercel`).
2. Загрузить туда содержимое этой папки (`api/probe.js`, этот README).
3. Зарегистрироваться на vercel.com через GitHub.
4. Нажать "Add New Project", выбрать репозиторий, задеплоить с настройками по умолчанию.
5. Vercel выдаст URL. Открыть его + `/api/probe?action=healthcheck` — должно вернуть `{"ok":true}`.
