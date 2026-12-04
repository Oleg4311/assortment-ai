// Снимок публичного деморежима в JSON для статической демонстрации (GitHub Pages без сервера).
// Данные берутся из настоящего API в APP_MODE=demo: демо-товары + реальные курсы ЦБ РФ на момент снимка.
//   npm run build -w apps/api && node scripts/snapshot-demo.mjs
import { execSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '../apps/api');
const out = path.resolve(here, '../apps/web/src/static-demo/snapshot.json');
const DB = process.env.SNAPSHOT_DATABASE_URL ?? 'postgresql://assortment:assortment@127.0.0.1:5433/assortment?schema=static_demo';
const PORT = 3400;
process.env.NO_PROXY = [process.env.NO_PROXY, '127.0.0.1,localhost'].filter(Boolean).join(',');

execSync('npx prisma migrate deploy', { cwd: apiDir, env: { ...process.env, DATABASE_URL: DB }, stdio: 'pipe' });
const require = createRequire(path.join(apiDir, 'package.json'));
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient({ datasources: { db: { url: DB } } });
await prisma.$executeRawUnsafe('TRUNCATE "AnalysisRun","MarketObservation","Product","Supplier","FxRate","Session" RESTART IDENTITY CASCADE');
await prisma.$disconnect();

const child = spawn(process.execPath, ['dist/main.js'], {
  cwd: apiDir,
  env: { ...process.env, DATABASE_URL: DB, PORT: String(PORT), APP_MODE: 'demo', AUTO_SEED_DEMO: 'true', GENERAL_RATE_LIMIT_PER_MIN: '100000' },
  stdio: ['ignore', 'ignore', 'inherit'],
});
const get = async (p) => {
  const r = await fetch(`http://127.0.0.1:${PORT}/api${p}`);
  assert.equal(r.status, 200, `${p}: ${r.status}`);
  return r.json();
};

try {
  for (let i = 0; i < 90; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) break;
    } catch { /* ждём */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  const list = await get('/products?pageSize=100&sort=sku&order=asc');
  const ids = list.items.map((p) => p.id);
  const snapshot = {
    generatedAt: new Date().toISOString(),
    me: await get('/auth/me'),
    products: {},
    market: {},
    observations: {},
    compare: {},
    dashboard: await get('/analytics/dashboard'),
    assessments: await get('/analytics/assessments'),
    fx: await get('/market/fx'),
    sources: await get('/market/sources'),
    aiStatus: await get('/ai/status'),
    aiRuns: await get('/ai/runs'),
    aiRunDetails: {},
  };
  for (const id of ids) {
    snapshot.products[id] = await get(`/products/${id}`);
    snapshot.market[id] = await get(`/products/${id}/market`);
    snapshot.observations[id] = await get(`/products/${id}/observations`);
  }
  for (let i = 0; i < ids.length; i += 7) {
    let chunk = ids.slice(i, i + 7);
    if (chunk.length < 2) chunk = [ids[0], ...chunk];
    for (const item of await get(`/analytics/compare?ids=${chunk.join(',')}`)) snapshot.compare[item.product.id] = item;
  }
  for (const r of snapshot.aiRuns) snapshot.aiRunDetails[r.id] = await get(`/ai/runs/${r.id}`);
  assert.ok(Object.values(snapshot.products).every((p) => p.isDemo), 'в снимке должны быть только демо-данные');
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, JSON.stringify(snapshot));
  console.log(`Снимок: ${ids.length} товаров, курсов ${snapshot.fx.length}, AI-примеров ${snapshot.aiRuns.length}, ${(fs.statSync(out).size / 1024).toFixed(0)} КБ → ${out}`);
} finally {
  child.kill();
}
