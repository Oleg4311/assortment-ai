// Локальная PostgreSQL без Docker (embedded-postgres). Данные: .pgdata/ (в .gitignore).
// Запуск: npm run dev:db  →  postgresql://assortment:assortment@127.0.0.1:5433/assortment
import EmbeddedPostgres from 'embedded-postgres';
import fs from 'node:fs';

const port = Number(process.env.DEV_DB_PORT ?? 5433);
const dir = new URL('../.pgdata', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const fresh = !fs.existsSync(`${dir}/PG_VERSION`);

const pg = new EmbeddedPostgres({
  databaseDir: dir,
  user: 'assortment',
  password: 'assortment',
  port,
  persistent: true,
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

if (fresh) await pg.initialise();
await pg.start();
if (fresh) await pg.createDatabase('assortment');
console.log(`PostgreSQL запущен: postgresql://assortment:assortment@127.0.0.1:${port}/assortment`);

const stop = async () => {
  await pg.stop();
  process.exitCode = 0;
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
setInterval(() => {}, 1 << 30);
