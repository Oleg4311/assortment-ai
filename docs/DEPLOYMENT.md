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

## 3. Хостинг «контейнер + управляемая PostgreSQL» (Render, Railway, Fly.io)

[`Dockerfile.fullstack`](../Dockerfile.fullstack) собирает один контейнер: API раздаёт интерфейс сам (`STATIC_DIR`) с тем же CSP.

**Render, публичное демо (нужен ваш вход в Render):**

1. Откройте <https://render.com/deploy?repo=https://github.com/Oleg4311/assortment-ai> и войдите через GitHub.
2. Подтвердите Blueprint [`render.yaml`](../render.yaml): сервис `assortment-ai-demo` и БД `assortment-demo-db` (тариф free).
3. Дождитесь деплоя и откройте выданный URL `https://…onrender.com`.
4. Проверьте: `STATIC_URL` здесь не нужен; достаточно открыть `/api/health` и `/api/auth/me` (ожидается `"mode":"demo"`).

Ограничения бесплатных тарифов по [документации Render](https://render.com/docs/free) на 2026-12-04: веб-сервис засыпает после 15 минут без запросов и просыпается около минуты; на рабочее пространство — одна бесплатная PostgreSQL объёмом 1 ГБ, **она истекает через 30 дней** (затем 14 дней на переход на платный тариф и удаление). Перед показом работодателю проверьте, что база ещё жива. Платные тарифы подключайте только по своему решению.

Порт Render передаёт в `PORT` (по умолчанию 10000) — приложение его читает; этот вариант запуска образа проверяется в CI.

**Режим владельца на том же хостинге** — отдельный сервис с отдельной базой и переменными:

| Переменная | Значение |
|---|---|
| `APP_MODE` | `owner` |
| `ADMIN_PASSWORD` или `ADMIN_PASSWORD_HASH` | задать как секрет |
| `COOKIE_SECURE` | `true` |
| `TRUST_PROXY` | `1` (один прокси хостинга) |
| `DATABASE_URL` | строка управляемой PostgreSQL |
| `OPENAI_API_KEY` | секрет (по желанию) |
| `AI_DAILY_RUN_LIMIT` | лимит расходов, например `30` |

Не используйте для демо и владельца одну базу: приложение в режиме `demo` откажется стартовать, если найдёт в ней данные владельца.

Лимиты входа считаются по адресу клиента при `TRUST_PROXY=1`. На хостинге с несколькими прокси перед приложением проверьте это: если все клиенты определяются как один адрес, увеличьте `TRUST_PROXY`.

## Проверка после развёртывания

```bash
curl -s https://ваш-домен/api/health          # {"status":"ok","database":"up"}
curl -s https://ваш-домен/api/auth/me          # mode: owner | demo
curl -si https://ваш-домен/api/products | head -1   # owner без входа: 401
```
