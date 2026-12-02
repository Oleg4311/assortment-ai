import { execSync } from 'node:child_process';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

/**
 * Если задан TEST_DATABASE_URL (CI с service-контейнером Postgres) — используем его.
 * Иначе поднимаем встроенный PostgreSQL (embedded-postgres), без Docker.
 */
export default async function globalSetup(): Promise<void> {
  let url = process.env.TEST_DATABASE_URL;
  if (!url) {
    // embedded-postgres — ESM-пакет: нативный import() нужен, чтобы ts-jest (CommonJS) не превратил его в require
    const nativeImport = new Function('m', 'return import(m)') as (m: string) => Promise<{
      default: new (o: Record<string, unknown>) => { initialise(): Promise<void>; start(): Promise<void>; createDatabase(n: string): Promise<void> };
    }>;
    const { default: EmbeddedPostgres } = await nativeImport('embedded-postgres');
    const port = 5544;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assortment-pg-'));
    const pg = new EmbeddedPostgres({
      databaseDir: dir,
      user: 'test',
      password: 'test',
      port,
      persistent: false,
      initdbFlags: ['--encoding=UTF8', '--locale=C'],
    });
    await pg.initialise();
    await pg.start();
    await pg.createDatabase('assortment_test');
    (globalThis as Record<string, unknown>).__PG__ = pg;
    (globalThis as Record<string, unknown>).__PG_DIR__ = dir;
    url = `postgresql://test:test@127.0.0.1:${port}/assortment_test`;
  }
  process.env.DATABASE_URL = url;
  execSync('npx prisma migrate deploy', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: url },
    stdio: 'pipe',
  });
}
