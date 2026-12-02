import { defineConfig } from '@playwright/test';
import base from './playwright.config';

// Генерация скриншотов для README: npm run screenshots -w e2e
export default defineConfig({
  ...base,
  testDir: './screens',
  retries: 0,
  use: { ...base.use, viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 },
});
