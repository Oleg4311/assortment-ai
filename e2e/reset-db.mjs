// Применяет миграции к E2E-схеме и очищает таблицы. Вызывается из globalSetup.
import { execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const apiDir = path.resolve(here, '../apps/api');
export const E2E_DATABASE_URL =
  process.env.E2E_DATABASE_URL ?? 'postgresql://assortment:assortment@127.0.0.1:5433/assortment?schema=e2e';

export async function resetDb() {
  execSync('npx prisma migrate deploy', { cwd: apiDir, env: { ...process.env, DATABASE_URL: E2E_DATABASE_URL }, stdio: 'pipe' });
  const require = createRequire(path.join(apiDir, 'package.json'));
  const { PrismaClient } = require('@prisma/client');
  const prisma = new PrismaClient({ datasources: { db: { url: E2E_DATABASE_URL } } });
  try {
    await prisma.$executeRawUnsafe('TRUNCATE "AnalysisRun","MarketObservation","Product","Supplier","FxRate","Session" RESTART IDENTITY CASCADE');
  } finally {
    await prisma.$disconnect();
  }
}
