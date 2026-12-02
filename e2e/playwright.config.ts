import { defineConfig, devices } from '@playwright/test';

const DB = process.env.E2E_DATABASE_URL ?? 'postgresql://assortment:assortment@127.0.0.1:5433/assortment?schema=e2e';
const API_PORT = 3100;
const WEB_PORT = 4173;
const FAKE_PORT = 4010;

// Прокси окружения не должен перехватывать localhost
process.env.NO_PROXY = '127.0.0.1,localhost';
process.env.no_proxy = '127.0.0.1,localhost';

export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  workers: 1, // общая БД
  fullyParallel: false,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: { baseURL: `http://127.0.0.1:${WEB_PORT}`, trace: 'retain-on-failure', locale: 'ru-RU' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'node fake-openai.mjs',
      url: `http://127.0.0.1:${FAKE_PORT}/__count`,
      env: { FAKE_OPENAI_PORT: String(FAKE_PORT) },
      reuseExistingServer: !process.env.CI,
    },
    {
      command: 'node ../apps/api/dist/main.js',
      url: `http://127.0.0.1:${API_PORT}/api/health`,
      env: {
        PORT: String(API_PORT),
        DATABASE_URL: DB,
        CORS_ORIGIN: `http://127.0.0.1:${WEB_PORT}`,
        OPENAI_API_KEY: 'e2e-fake-key',
        OPENAI_BASE_URL: `http://127.0.0.1:${FAKE_PORT}/v1`,
        OPENAI_MODEL: 'fake-llm-e2e',
        AI_RATE_LIMIT_PER_MIN: '100',
        GENERAL_RATE_LIMIT_PER_MIN: '100000',
      },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npx vite preview --host 127.0.0.1 --port ${WEB_PORT} --strictPort`,
      cwd: '../apps/web',
      url: `http://127.0.0.1:${WEB_PORT}`,
      env: { VITE_API_PROXY: `http://127.0.0.1:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
