import fs from 'node:fs';

export default async function globalTeardown(): Promise<void> {
  const g = globalThis as Record<string, unknown>;
  const pg = g.__PG__ as { stop: () => Promise<void> } | undefined;
  if (pg) await pg.stop();
  const dir = g.__PG_DIR__ as string | undefined;
  if (dir) {
    // На Windows каталог может быть занят процессом postgres ещё некоторое время: чистка best-effort
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
    } catch {
      /* временный каталог ОС будет очищен позже */
    }
  }
}
