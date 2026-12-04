// Приёмочная проверка РАЗВЁРНУТОГО приложения по публичному адресу.
//
//   node scripts/verify-deployment.mjs https://ваш-сервис.onrender.com
//
// Пароль владельца берётся из переменной ADMIN_PASSWORD (не из аргументов).
//   --real-case   загрузить data/real-case в развёрнутое приложение и курсы ЦБ РФ (создаёт настоящие записи)
//   --ai          выполнить AI-анализ реального товара (ПЛАТНЫЙ вызов на ключе сервера)
// Повторный запуск после перезапуска сервиса подтверждает сохранность данных (ищется отметка первого запуска).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const base = args.find((a) => !a.startsWith('--'))?.replace(/\/$/, '');
const flags = new Set(args.filter((a) => a.startsWith('--')));
const password = process.env.ADMIN_PASSWORD;
if (!base || !password) {
  console.error('Использование: ADMIN_PASSWORD=… node scripts/verify-deployment.mjs https://адрес [--real-case] [--ai]');
  process.exit(2);
}
const local = ['localhost', '127.0.0.1'].includes(new URL(base).hostname);

let cookie = '';
let csrf = '';
const req = async (method, url, { body, form, auth = true } = {}) => {
  const headers = {};
  if (auth && cookie) headers.cookie = cookie;
  if (auth && csrf && method !== 'GET') headers['x-csrf-token'] = csrf;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(base + url, { method, headers, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined), signal: AbortSignal.timeout(120_000) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch { /* не JSON */ }
  return { status: res.status, headers: res.headers, json, text };
};
let n = 0;
const check = async (title, fn) => {
  const note = await fn();
  console.log(`ok ${String(++n).padStart(2)}  ${title}${note ? `: ${note}` : ''}`);
};

try {
  await check('HTTPS', () => {
    assert.ok(local || base.startsWith('https://'), 'нужен адрес https://');
    return local ? 'пропущено для localhost' : base;
  });
  await check('API и PostgreSQL отвечают (первый ответ спящего сервиса может занять около минуты)', async () => {
    const r = await req('GET', '/api/health', { auth: false });
    assert.equal(r.status, 200, r.text.slice(0, 200));
    assert.equal(r.json.database, 'up');
  });
  await check('интерфейс и заголовки безопасности', async () => {
    const r = await fetch(`${base}/catalog`);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /id="root"/);
    assert.match(r.headers.get('content-security-policy') ?? '', /script-src 'self'/);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  });
  await check('без входа данные и изменения закрыты', async () => {
    const me = await req('GET', '/api/auth/me', { auth: false });
    assert.equal(me.json.mode, 'owner', 'ожидалась полная версия (APP_MODE=owner)');
    assert.equal(me.json.configured, true, 'не задан ADMIN_PASSWORD на сервере');
    for (const [m, u] of [['GET', '/api/products'], ['POST', '/api/products'], ['POST', '/api/ai/analyze']]) {
      assert.equal((await req(m, u, { auth: false, body: m === 'POST' ? {} : undefined })).status, 401, `${m} ${u}`);
    }
  });
  await check('вход владельца и защищённая cookie', async () => {
    const r = await req('POST', '/api/auth/login', { body: { username: process.env.ADMIN_USERNAME ?? 'admin', password }, auth: false });
    assert.equal(r.status, 200, r.json?.error?.message);
    const set = r.headers.getSetCookie()[0];
    assert.match(set, /HttpOnly/);
    assert.match(set, /SameSite=Strict/);
    if (!local) assert.match(set, /Secure/, 'на HTTPS cookie должна быть Secure (COOKIE_SECURE=true)');
    cookie = set.split(';')[0];
    csrf = r.json.csrfToken;
  });
  await check('запись и чтение; сохранность после предыдущего запуска', async () => {
    const found = await req('GET', '/api/products?q=DEPLOY-CHECK');
    if (found.json.total > 0) return `отметка от ${found.json.items[0].createdAt} на месте — данные пережили время и перезапуски`;
    const created = await req('POST', '/api/products', {
      body: { sku: 'DEPLOY-CHECK', name: 'Проверка развёртывания (можно удалить)', category: 'CONSUMABLES', brand: 'check', model: 'check', purchasePrice: '1', currency: 'RUB' },
    });
    assert.equal(created.status, 201, created.text.slice(0, 300));
    assert.equal((await req('GET', `/api/products/${created.json.id}`)).status, 200);
    return 'отметка создана; перезапустите сервис и запустите проверку снова';
  });

  if (flags.has('--real-case')) {
    await check('реальный кейс: импорт, курсы ЦБ РФ, оценка', async () => {
      const sync = await req('POST', '/api/market/fx/sync');
      assert.equal(sync.status, 200, sync.json?.error?.message);
      for (const [url, file] of [['/api/products/import', 'products.csv'], ['/api/market/price-list', 'price-list.csv'], ['/api/market/price-list', 'competitors.csv']]) {
        const form = new FormData();
        form.append('file', new Blob([fs.readFileSync(path.join(root, 'data/real-case', file))]), file);
        const r = await req('POST', url, { form });
        assert.equal(r.status, 200, r.text.slice(0, 300));
        assert.deepEqual(r.json.errors, []);
      }
      const p = (await req('GET', '/api/products?q=REAL-ENDER')).json.items[0];
      const a = (await req('GET', `/api/analytics/assessments/${p.id}`)).json;
      return `курсы на ${sync.json.date}; ${p.sku}: ${a.title}. ${a.reason}`;
    });
  }
  if (flags.has('--ai')) {
    await check('настоящий AI-анализ реального товара (платный вызов)', async () => {
      const status = (await req('GET', '/api/ai/status')).json;
      assert.equal(status.configured, true, 'на сервере не задан OPENAI_API_KEY');
      const p = (await req('GET', '/api/products?q=REAL-ENDER')).json.items[0];
      assert.ok(p, 'сначала загрузите реальный кейс: --real-case');
      const r = await req('POST', '/api/ai/analyze', { body: { productIds: [p.id] } });
      assert.equal(r.status, 200, `${r.json?.error?.code}: ${r.json?.error?.message}`);
      const run = r.json;
      const item = run.result.items[0];
      const saved = await req('GET', `/api/ai/runs/${run.id}`);
      assert.equal(saved.status, 200);
      return `модель ${run.model}, токены ${run.promptTokens}/${run.completionTokens}, стоимость ${run.costUsd ?? 'неизвестна'} USD, ${item.verdict} (${item.confidence}); непроверяемые числа: ${run.result.unverifiedNumbers.join(', ') || 'нет'}`;
    });
  }
  console.log(`\nПроверка пройдена: ${n} пунктов.`);
} catch (e) {
  console.error(`\nНе пройдено на пункте ${n + 1}: ${e instanceof Error ? e.message : e}`);
  process.exitCode = 1;
}
