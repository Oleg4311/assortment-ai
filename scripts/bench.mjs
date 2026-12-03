// Нагрузочное измерение API на N товарах (PostgreSQL, схема bench). Пример: node scripts/bench.mjs 100 1000 10000
// Требует собранного API (npm run build) и доступной PostgreSQL (BENCH_DATABASE_URL, по умолчанию dev-БД на :5433).
import { execSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '../apps/api');
const DB = process.env.BENCH_DATABASE_URL ?? 'postgresql://assortment:assortment@127.0.0.1:5433/assortment?schema=bench';
const PORT = 3200;
const PASSWORD = 'bench-password-123456';
const sizes = process.argv.slice(2).map(Number).filter(Boolean);
if (sizes.length === 0) sizes.push(100, 1000, 10000);
process.env.NO_PROXY = '127.0.0.1,localhost';

const require = createRequire(path.join(apiDir, 'package.json'));
const { PrismaClient } = require('@prisma/client');

execSync('npx prisma migrate deploy', { cwd: apiDir, env: { ...process.env, DATABASE_URL: DB }, stdio: 'pipe' });
const prisma = new PrismaClient({ datasources: { db: { url: DB } } });

async function seed(n) {
  await prisma.$executeRawUnsafe('TRUNCATE "AnalysisRun","MarketObservation","Product","Supplier","FxRate","Session" RESTART IDENTITY CASCADE');
  const cols = (await prisma.$queryRawUnsafe(`SELECT column_name FROM information_schema.columns WHERE table_name='Product' AND table_schema=current_schema()`)).map((r) => r.column_name);
  const hasSearch = cols.includes('searchText');
  await prisma.$executeRawUnsafe(`
    INSERT INTO "Product"(sku,name,category,brand,model,"purchasePrice","sellPrice",currency,"logisticsCost","dutyPct","commissionPct","adCost","taxPct","otherCost","updatedAt"${hasSearch ? ',"searchText"' : ''})
    SELECT 'BENCH-'||g, 'Тестовый товар '||g, (ARRAY['PRINTER','FILAMENT','PARTS','CONSUMABLES'])[1+g%4]::"Category", 'Бренд'||(g%50), 'M'||g,
      (10+g%900)::numeric, CASE WHEN g%7=0 THEN NULL ELSE (500+g%5000)::numeric END, (ARRAY['RUB','USD','CNY'])[1+g%3],
      CASE WHEN g%5=0 THEN NULL ELSE (g%300)::numeric END, CASE WHEN g%6=0 THEN NULL ELSE 5 END, 12, (g%200)::numeric, 6, (g%40)::numeric, now()
      ${hasSearch ? `, lower('Тестовый товар '||g||' BENCH-'||g||' Бренд'||(g%50)||' M'||g)` : ''}
    FROM generate_series(1,${n}) g`);
  await prisma.$executeRawUnsafe(`
    INSERT INTO "MarketObservation"("productId",kind,"sourceName","sourceUrl",price,currency,"rawValue","observedAt",verified)
    SELECT p.id, 'COMPETITOR_PRICE', 'Магазин '||s, 'https://example.com/bench/'||p.id, (600+p.id%5500+s*10)::numeric, 'RUB', 'bench', (current_date - (s*20)), true
    FROM "Product" p, generate_series(1,2) s WHERE p.id%5<3`);
  await prisma.$executeRawUnsafe(`INSERT INTO "FxRate"(currency,rate,"rateDate",source) VALUES ('USD',80,current_date,'bench'),('CNY',11,current_date,'bench')`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function startApi() {
  const child = spawn(process.execPath, ['dist/main.js'], {
    cwd: apiDir,
    env: { ...process.env, DATABASE_URL: DB, PORT: String(PORT), ADMIN_PASSWORD: PASSWORD, GENERAL_RATE_LIMIT_PER_MIN: '1000000', CORS_ORIGIN: `http://127.0.0.1:${PORT}` },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 240; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) return child;
    } catch { /* ждём */ }
    await sleep(500);
  }
  child.kill();
  throw new Error('API не запустился');
}

const pct = (arr, p) => arr[Math.min(arr.length - 1, Math.floor((p / 100) * arr.length))];

async function measure(label, fn, runs = 15) {
  const t0 = performance.now();
  await fn(); // первый вызов (холодный: кэши пусты)
  const cold = performance.now() - t0;
  const times = [];
  for (let i = 0; i < runs; i++) {
    const t = performance.now();
    await fn();
    times.push(performance.now() - t);
  }
  times.sort((a, b) => a - b);
  return { label, cold, p50: pct(times, 50), p95: pct(times, 95), max: times[times.length - 1] };
}

const results = {};
for (const n of sizes) {
  await seed(n);
  const child = await startApi();
  try {
    const base = `http://127.0.0.1:${PORT}/api`;
    const login = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username: 'admin', password: PASSWORD }) });
    const cookie = login.headers.getSetCookie()[0].split(';')[0];
    const csrf = (await login.json()).csrfToken;
    const get = async (p) => {
      const r = await fetch(base + p, { headers: { cookie } });
      if (!r.ok) throw new Error(`${p}: ${r.status}`);
      return r.json();
    };
    const deepPage = Math.max(1, Math.floor(n / 20 / 2));
    const rows = [];
    rows.push(await measure('GET /products (стр. 1, 20 шт.)', () => get('/products?pageSize=20')));
    rows.push(await measure('GET /products?q=товар 1 (поиск по кириллице)', () => get('/products?q=' + encodeURIComponent('товар 1') + '&pageSize=20')));
    rows.push(await measure('GET /products?category=PRINTER&currency=USD', () => get('/products?category=PRINTER&currency=USD&pageSize=20')));
    rows.push(await measure('GET /products сортировка по marginPct', () => get('/products?sort=marginPct&order=desc&pageSize=20')));
    rows.push(await measure(`GET /products marginPct, глубокая страница ${deepPage}`, () => get(`/products?sort=marginPct&order=desc&pageSize=20&page=${deepPage}`)));
    rows.push(await measure('GET /analytics/dashboard', () => get('/analytics/dashboard'), 8));
    rows.push(await measure('GET /analytics/compare (4 товара)', () => get('/analytics/compare?ids=1,2,3,4')));
    rows.push(await measure('GET /products/:id', () => get('/products/1')));
    rows.push(
      await measure('POST /products (создание)', async () => {
        const r = await fetch(`${base}/products`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', cookie, 'x-csrf-token': csrf },
          body: JSON.stringify({ sku: `NEW-${Math.random().toString(36).slice(2)}`, name: 'Новый', category: 'PARTS', brand: 'B', model: 'M', purchasePrice: '10', currency: 'RUB' }),
        });
        if (r.status !== 201) throw new Error('create ' + r.status);
      }, 10),
    );
    results[n] = rows;
  } finally {
    child.kill();
    await sleep(500);
  }
}
await prisma.$disconnect();

const fmt = (x) => `${x.toFixed(0)} мс`;
const lines = [];
lines.push(`Условия: ${os.cpus()[0].model.trim()}, ${os.cpus().length} потоков, ${(os.totalmem() / 2 ** 30).toFixed(0)} ГБ RAM, ${os.platform()} ${os.release()}, Node ${process.version}, PostgreSQL 18 (embedded-postgres, локально), API и клиент на одной машине, 15 замеров после прогрева.`);
for (const n of sizes) {
  lines.push('', `### ${n} товаров`, '', '| Операция | 1-й вызов | p50 | p95 | max |', '|---|---:|---:|---:|---:|');
  for (const r of results[n]) lines.push(`| ${r.label} | ${fmt(r.cold)} | ${fmt(r.p50)} | ${fmt(r.p95)} | ${fmt(r.max)} |`);
}
console.log(lines.join('\n'));
