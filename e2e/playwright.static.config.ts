import { defineConfig, devices } from '@playwright/test';

// Статическая демонстрация. Без STATIC_URL поднимает vite preview сборки dist-static;
// с STATIC_URL проверяет опубликованный адрес (например, GitHub Pages).
process.env.NO_PROXY = '127.0.0.1,localhost';

export default defineConfig({
  testDir: './static',
  timeout: 45_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: [['list']],
  use: { locale: 'ru-RU' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: process.env.STATIC_URL
    ? undefined
    : {
        command: 'npx vite preview --mode static-demo --outDir dist-static --host 127.0.0.1 --port 4175 --strictPort',
        cwd: '../apps/web',
        url: 'http://127.0.0.1:4175/assortment-ai/',
        reuseExistingServer: false,
      },
});
