import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * Подгружает .env (корень репозитория, затем apps/api) средствами Node ≥ 20.12.
 * Уже заданные переменные окружения не перезаписываются. Отсутствие файла — не ошибка
 * (в Docker и CI конфигурация приходит из окружения).
 */
for (const file of [path.resolve(process.cwd(), '.env'), path.resolve(process.cwd(), '../../.env')]) {
  if (existsSync(file)) process.loadEnvFile(file);
}
