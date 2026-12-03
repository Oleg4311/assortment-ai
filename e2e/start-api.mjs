// Готовит схему БД (миграции + очистка) и только затем запускает API: Playwright поднимает webServer до globalSetup.
import { resetDb } from './reset-db.mjs';

await resetDb(process.env.DATABASE_URL);
await import('../apps/api/dist/main.js');
