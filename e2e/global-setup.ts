// @ts-expect-error — JS-модуль без типов
import { resetDb } from './reset-db.mjs';

export default async function globalSetup(): Promise<void> {
  await resetDb();
}
