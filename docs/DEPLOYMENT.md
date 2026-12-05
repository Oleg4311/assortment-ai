# Развёртывание

Три варианта, от простого к полному. Секреты (пароль владельца, ключ OpenAI, пароль БД) задаются только в окружении сервера и не попадают в репозиторий и образы.

## 1. Статическая демонстрация (GitHub Pages) — уже настроена

- Адрес: <https://oleg4311.github.io/assortment-ai/>.
- Это снимок публичного деморежима без сервера: вымышленные товары (бренд DEMO), реальные курсы ЦБ РФ на дату снимка, сохранённый пример AI-анализа, только чтение. Нет базы данных и вызовов AI.
- Деплой: workflow [`pages.yml`](../.github/workflows/pages.yml) на каждый push в `main`, после публикации прогоняется E2E по настоящему адресу.
- Обновить снимок: `npm run build -w apps/api && npm run snapshot:demo` (нужна PostgreSQL, см. README) и закоммитить `apps/web/src/static-demo/snapshot.json`.

## 2. Docker Compose на своём сервере (полная версия)

```bash
git clone https://github.com/Oleg4311/assortment-ai.git && cd assortment-ai
cp .env.example .env
# в .env задайте минимум:
#   POSTGRES_PASSWORD=<случайный пароль>
#   ADMIN_PASSWORD=<пароль владельца, не короче 12 символов>   (или ADMIN_PASSWORD_HASH)
#   OPENAI_API_KEY=<ключ, если нужен AI>
docker compose up --build -d          # режим владельца: http://localhost:8080
docker compose --profile demo up -d   # дополнительно публичное демо (только чтение): http://localhost:8081
```

Миграции применяются при старте API. Данные — в томе `pgdata`; `docker compose down` его сохраняет (не используйте `down -v`, если данные нужны).

Хэш пароля вместо открытого пароля: `npm run hash-password -w apps/api` и значение в `ADMIN_PASSWORD_HASH`. В `.env` для Compose знаки `$` в хэше нужно удваивать (`$$`).

**Публичный доступ требует HTTPS.** Поставьте перед `web` TLS-прокси (Caddy, Traefik, nginx с certbot) и задайте `COOKIE_SECURE=true`, `CORS_ORIGIN=https://ваш-домен`. Если перед встроенным nginx появляется ещё один прокси, настройте в `apps/web/nginx.conf` доверие к его `X-Forwarded-For` (сейчас nginx считается крайним и перезаписывает этот заголовок), иначе все клиенты будут делить один лимит.

### Резервное копирование

```bash
docker compose exec db pg_dump -U assortment assortment > backup.sql
docker compose exec -T db psql -U assortment assortment < backup.sql
```

## 3. Render: полная рабочая версия

[`render.yaml`](../render.yaml) описывает **режим владельца**: один контейнер ([`Dockerfile.fullstack`](../Dockerfile.fullstack), API раздаёт интерфейс) и управляемая PostgreSQL. Тот же образ с теми же переменными, 512 МБ памяти и перезапуском проверяется в CI приёмочным скриптом.

Рабочий экземпляр: <https://assortment-ai.onrender.com> (развёрнут 2026-12-05).

**Развёртывание своей копии:**

1. Откройте <https://render.com/deploy?repo=https://github.com/Oleg4311/assortment-ai> и войдите через GitHub.
2. Render спросит два значения (хранятся только в Render):
   - `ADMIN_PASSWORD` — ваш пароль входа, не короче 12 символов;
   - `OPENAI_API_KEY` — ключ OpenAI; можно оставить пустым и добавить позже во вкладке Environment.
3. Нажмите Apply и дождитесь статуса Live. Адрес вида `https://assortment-ai….onrender.com`.

Значения с `sync: false` Render запрашивает только при первом создании; позже они меняются во вкладке Environment сервиса.

**Приёмка** (из папки проекта, PowerShell):

```powershell
$env:ADMIN_PASSWORD="ваш пароль"
node scripts/verify-deployment.mjs https://ваш-адрес.onrender.com --real-case
# перезапустите сервис в Render (Manual Deploy → Restart) и повторите без флагов: проверит сохранность данных
node scripts/verify-deployment.mjs https://ваш-адрес.onrender.com
# платный вызов OpenAI на развёрнутом сервере:
node scripts/verify-deployment.mjs https://ваш-адрес.onrender.com --ai
```

**Ограничения бесплатных тарифов** по [документации Render](https://render.com/docs/free) на 2026-12-04: веб-сервис засыпает после 15 минут без запросов и просыпается около минуты; на рабочее пространство — одна бесплатная PostgreSQL объёмом 1 ГБ без резервных копий, **она истекает через 30 дней** (затем 14 дней на переход на платный тариф и удаление). Перед показом работодателю откройте сайт заранее и проверьте, что база жива. Платные тарифы подключайте только по своему решению.

Лимиты входа считаются по адресу клиента. На Render перед приложением несколько прокси, поэтому в `render.yaml` задано `TRUST_PROXY=3`: при значении 1 восемь неверных паролей подряд не вызывали блокировки (проверено 2026-12-05). Если Render изменит схему прокси, проверьте снова: после пяти неверных паролей шестой должен получать отказ `LOGIN_LOCKED`, поддельный `X-Forwarded-For` не должен его снимать, а вход с другой сети — оставаться открытым.

Публичный просмотр без входа — статическая демонстрация (раздел 1). Режим `demo` с сервером требует отдельной базы и откажется стартовать на базе с данными владельца.

## Проверка после развёртывания

```bash
curl -s https://ваш-домен/api/health          # {"status":"ok","database":"up"}
curl -s https://ваш-домен/api/auth/me          # mode: owner | demo
curl -si https://ваш-домен/api/products | head -1   # owner без входа: 401
```
