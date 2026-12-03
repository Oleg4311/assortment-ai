// Smoke-тест настоящих контейнеров: docker compose up → PostgreSQL, миграции, API, nginx, авторизация,
// товар, CSV, расчёты, AI через фейкового провайдера, лимиты через nginx, перезапуск и сохранность данных,
// публичный деморежим. Использует отдельный проект compose, чтобы не затрагивать пользовательские данные.
//
//   node scripts/docker-smoke.mjs            # оставить контейнеры остановленными, тома сохранить
//   SMOKE_CLEANUP=1 node scripts/docker-smoke.mjs   # удалить контейнеры и тома этого тестового проекта (CI)
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = 'assortment-smoke';
const WEB_PORT = process.env.WEB_PORT ?? '8097';
const DEMO_PORT = process.env.DEMO_PORT ?? '8098';
const PASSWORD = 'smoke-admin-password-123';
const BASE = `http://localhost:${WEB_PORT}`;
const DEMO = `http://localhost:${DEMO_PORT}`;
const env = { ...process.env, SMOKE_PASSWORD: PASSWORD, WEB_PORT, DEMO_PORT, POSTGRES_PASSWORD: 'smoke-db-password' };
process.env.NO_PROXY = 'localhost,127.0.0.1';

const compose = (...args) =>
  execFileSync('docker', ['compose', '-p', PROJECT, '-f', 'docker-compose.yml', '-f', 'docker-compose.smoke.yml', '--profile', 'demo', ...args], {
    cwd: root,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });

let step = 0;
const check = async (title, fn) => {
  step += 1;
  const started = Date.now();
  await fn();
  console.log(`ok ${String(step).padStart(2)}  ${title}  (${Date.now() - started} мс)`);
};

/** После перезапуска nginx начинает слушать не мгновенно, а старые keep-alive соединения рвутся: ждём живой ответ через весь стек */
async function waitReady(base) {
  let last = '';
  for (let i = 0; i < 90; i++) {
    try {
      const res = await fetch(`${base}/api/health`);
      if (res.ok) return;
      last = `HTTP ${res.status}`;
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`сервис ${base} не ответил: ${last}`);
}

class Client {
  constructor(base) {
    this.base = base;
    this.cookie = '';
    this.csrf = '';
  }
  async req(method, url, { body, form, headers = {} } = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (this.csrf && method !== 'GET') h['x-csrf-token'] = this.csrf;
    if (body !== undefined) h['content-type'] = 'application/json';
    const res = await fetch(this.base + url, { method, headers: h, body: form ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch { /* не JSON */ }
    return { status: res.status, headers: res.headers, json, text };
  }
  async login() {
    const res = await this.req('POST', '/api/auth/login', { body: { username: 'admin', password: PASSWORD } });
    assert.equal(res.status, 200, res.text);
    this.cookie = res.headers.getSetCookie()[0].split(';')[0];
    this.csrf = res.json.csrfToken;
    return res;
  }
}

const csvForm = (name, text) => {
  const form = new FormData();
  form.append('file', new Blob([text], { type: 'text/csv' }), name);
  return form;
};

async function main() {
  const t0 = Date.now();
  await check('docker compose up --build --wait (БД, миграции, API, nginx, демо)', () => {
    compose('up', '--build', '-d', '--wait', '--wait-timeout', '600');
  });

  const owner = new Client(BASE);
  await check('health API через nginx и интерфейс открываются', async () => {
    const h = await owner.req('GET', '/api/health');
    assert.equal(h.status, 200);
    assert.equal(h.json.database, 'up');
    const page = await fetch(`${BASE}/catalog`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<div id="root"><\/div>/);
  });

  await check('миграции применены (лог API)', () => {
    const log = compose('logs', '--no-color', 'api');
    assert.match(log, /(migrations have been successfully applied|No pending migrations)/);
  });

  await check('заголовки безопасности и CSP реального nginx', async () => {
    const page = await fetch(`${BASE}/`);
    assert.match(page.headers.get('content-security-policy') ?? '', /default-src 'self'; script-src 'self'/);
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(page.headers.get('x-frame-options'), 'DENY');
    assert.equal(page.headers.get('server'), 'nginx');
    const api = await owner.req('GET', '/api/health');
    assert.equal(api.headers.get('x-powered-by'), null);
    const asset = await fetch(`${BASE}/theme-init.js`);
    assert.equal(asset.status, 200);
  });

  await check('без входа: 401 на чтение, изменение, импорт, удаление и вызов LLM', async () => {
    const anon = new Client(BASE);
    for (const [method, url, opts] of [
      ['GET', '/api/products'],
      ['GET', '/api/ai/runs'],
      ['GET', '/api/analytics/dashboard'],
      ['POST', '/api/products', { body: {} }],
      ['DELETE', '/api/products/1'],
      ['POST', '/api/products/import', { form: csvForm('a.csv', 'sku\n1\n') }],
      ['POST', '/api/ai/analyze', { body: { productIds: [1] } }],
    ]) {
      const res = await anon.req(method, url, opts);
      assert.equal(res.status, 401, `${method} ${url} -> ${res.status}`);
    }
  });

  await check('вход: неверный пароль — 401; вход — HttpOnly SameSite=Strict cookie', async () => {
    const bad = await owner.req('POST', '/api/auth/login', { body: { username: 'admin', password: 'wrong-password-000' } });
    assert.equal(bad.status, 401);
    const good = await owner.login();
    const cookie = good.headers.getSetCookie()[0];
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
  });

  await check('CSRF через nginx: без токена — 403, с чужим Origin — 403', async () => {
    const noToken = new Client(BASE);
    noToken.cookie = owner.cookie;
    assert.equal((await noToken.req('PUT', '/api/market/fx/manual', { body: {} })).status, 403);
    const evil = await owner.req('PUT', '/api/market/fx/manual', { body: { currency: 'USD', rate: '80' }, headers: { origin: 'https://evil.example' } });
    assert.equal(evil.status, 403);
  });

  let productId;
  await check('курс, создание и чтение товара, расчёт экономики', async () => {
    assert.equal((await owner.req('PUT', '/api/market/fx/manual', { body: { currency: 'USD', rate: '80' } })).status, 200);
    const created = await owner.req('POST', '/api/products', {
      headers: { origin: BASE },
      body: { sku: 'SMOKE-1', name: 'Smoke принтер', category: 'PRINTER', brand: 'S', model: 'M', purchasePrice: '100', currency: 'USD', sellPrice: '15000', logisticsCost: '500', dutyPct: '10', commissionPct: '12', adCost: '300', taxPct: '6', otherCost: '200' },
    });
    assert.equal(created.status, 201, created.text);
    productId = created.json.id;
    const got = await owner.req('GET', `/api/products/${productId}`);
    assert.equal(got.json.economics.contributionPerUnit, '2500.00');
    assert.equal(got.json.economics.marginPct, '16.67');
    assert.equal(got.json.economics.breakEvenPrice, '11951.22');
  });

  await check('импорт CSV: проверка, импорт, повторный импорт без дублей', async () => {
    const csv = 'sku,name,category,brand,model,purchase_price,sell_price,currency\nSMOKE-CSV,Пластик из CSV,FILAMENT,S,M,10,100,RUB\n';
    const dry = await owner.req('POST', '/api/products/import?dryRun=true', { form: csvForm('p.csv', csv) });
    assert.equal(dry.json.willCreate, 1, dry.text);
    const first = await owner.req('POST', '/api/products/import', { form: csvForm('p.csv', csv) });
    assert.equal(first.json.created, 1, first.text);
    const again = await owner.req('POST', '/api/products/import', { form: csvForm('p.csv', csv) });
    assert.equal(again.json.created, 0);
    assert.equal(again.json.unchanged, 1);
    const found = await owner.req('GET', `/api/products?q=${encodeURIComponent('пластик')}`);
    assert.equal(found.json.total, 1);
  });

  await check('AI через тестового провайдера: результат, кэш, история', async () => {
    const first = await owner.req('POST', '/api/ai/analyze', { body: { productIds: [productId] } });
    assert.equal(first.status, 200, first.text);
    assert.equal(first.json.status, 'SUCCESS');
    assert.equal(first.json.cached, false);
    const second = await owner.req('POST', '/api/ai/analyze', { body: { productIds: [productId] } });
    assert.equal(second.json.cached, true);
    assert.equal((await owner.req('GET', '/api/ai/runs')).json.length, 1);
  });

  await check('лимит частоты через настоящий nginx: поддельный X-Forwarded-For его не сбрасывает', async () => {
    // правильный пароль, чтобы не сработала блокировка по неудачам: остаётся только лимит по адресу (10/мин)
    let limited = 0;
    for (let i = 0; i < 14; i++) {
      const res = await new Client(BASE).req('POST', '/api/auth/login', { body: { username: 'admin', password: PASSWORD }, headers: { 'x-forwarded-for': `203.0.113.${i}` } });
      if (res.status === 429) limited += 1;
    }
    assert.ok(limited > 0, 'ожидались ответы 429 при подмене X-Forwarded-For');
  });

  await check('перезапуск контейнеров: данные и сессия сохраняются', async () => {
    compose('restart', 'db', 'api', 'web');
    compose('up', '-d', '--wait', '--wait-timeout', '300');
    await waitReady(BASE);
    const res = await owner.req('GET', `/api/products/${productId}`);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.sku, 'SMOKE-1');
  });

  await check('пересоздание контейнеров (down без -v → up): том PostgreSQL сохраняет данные и историю', async () => {
    compose('down');
    compose('up', '-d', '--wait', '--wait-timeout', '300');
    await waitReady(BASE);
    await waitReady(DEMO);
    const res = await owner.req('GET', '/api/products');
    assert.equal(res.status, 200, res.text);
    assert.equal(res.json.total, 2);
    assert.equal((await owner.req('GET', '/api/ai/runs')).json.length, 1);
  });

  await check('публичный деморежим (отдельная схема): чтение без входа, изменения запрещены, пример анализа', async () => {
    const demo = new Client(DEMO);
    const me = await demo.req('GET', '/api/auth/me');
    assert.equal(me.json.mode, 'demo');
    const list = await demo.req('GET', '/api/products?pageSize=100');
    assert.ok(list.json.total >= 12);
    assert.ok(list.json.items.every((p) => p.isDemo));
    assert.ok(!list.json.items.some((p) => p.sku.startsWith('SMOKE')), 'демо не должно видеть данные владельца');
    for (const [method, url, opts] of [['POST', '/api/products', { body: {} }], ['DELETE', '/api/demo'], ['POST', '/api/ai/analyze', { body: { productIds: [1] } }]]) {
      assert.equal((await demo.req(method, url, opts)).status, 403, `${method} ${url}`);
    }
    const runs = await demo.req('GET', '/api/ai/runs');
    assert.equal(runs.json[0].model, 'demo-sample');
  });

  console.log(`\nSmoke-тест пройден: ${step} проверок за ${Math.round((Date.now() - t0) / 1000)} с`);
}

try {
  await main();
} catch (e) {
  console.error(`\nSmoke-тест не пройден на шаге ${step}:`, e instanceof Error ? e.message : e);
  try {
    console.error(compose('ps'));
    console.error(compose('logs', '--no-color', '--tail', '40', 'api'));
  } catch { /* логи недоступны */ }
  process.exitCode = 1;
} finally {
  try {
    // тома тестового проекта удаляются только по явному запросу (в CI)
    compose(...(process.env.SMOKE_CLEANUP ? ['down', '-v'] : ['down']));
  } catch { /* уже остановлено */ }
}
