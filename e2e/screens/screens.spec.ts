import { test, type Page } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const API = 'http://127.0.0.1:3100/api';
const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/screenshots');

async function shot(page: Page, name: string) {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(600); // анимации графиков recharts
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false });
}

async function setTheme(page: Page, dark: boolean) {
  await page.evaluate((d) => {
    localStorage.setItem('theme', d ? 'dark' : 'light');
    document.documentElement.classList.toggle('dark', d);
  }, dark);
}

test('скриншоты интерфейса на демонстрационных данных', async ({ page, request }) => {
  test.setTimeout(120_000);
  // чистое состояние и демо-набор; курсы — настоящие курсы ЦБ РФ, если источник доступен
  await request.delete(`${API}/demo`);
  const list = await (await request.get(`${API}/products?pageSize=100`)).json();
  for (const p of list.items) await request.delete(`${API}/products/${p.id}`);
  await request.post(`${API}/demo/load`);
  const sync = await request.post(`${API}/market/fx/sync`);
  if (!sync.ok()) {
    for (const [currency, rate] of [['USD', '80'], ['EUR', '90'], ['CNY', '11']]) {
      await request.put(`${API}/market/fx/manual`, { data: { currency, rate } });
    }
  }
  const products = (await (await request.get(`${API}/products?pageSize=100&sort=sku&order=asc`)).json()).items as Array<{ id: number; sku: string }>;
  const id = (sku: string) => products.find((p) => p.sku === sku)!.id;

  await page.goto('/');
  await setTheme(page, false);
  await page.goto('/');
  await shot(page, 'dashboard-light');

  await page.goto('/catalog');
  await shot(page, 'catalog');

  await page.goto(`/products/${id('DEMO-FDM-100')}`);
  await page.getByText('Рыночные данные').scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'product');

  await page.goto(`/compare?ids=${id('DEMO-FDM-100')},${id('DEMO-FDM-200')},${id('DEMO-PLA-1K')},${id('DEMO-PETG-1K')}`);
  await shot(page, 'compare');

  await page.goto(`/ai?ids=${id('DEMO-FDM-100')},${id('DEMO-PLA-1K')}`);
  await page.getByRole('button', { name: /Проанализировать/ }).click();
  await page.getByTestId('ai-result').waitFor();
  await shot(page, 'ai-analysis');

  await page.goto('/history');
  await shot(page, 'history');

  await page.goto('/market');
  await shot(page, 'market');

  await setTheme(page, true);
  await page.goto('/');
  await shot(page, 'dashboard-dark');

  // мобильная версия
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/catalog');
  await shot(page, 'mobile-catalog');
});
