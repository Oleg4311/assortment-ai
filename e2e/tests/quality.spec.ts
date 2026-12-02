import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:3100/api';

test.beforeAll(async ({ request }) => {
  await request.delete(`${API}/demo`);
  await request.post(`${API}/demo/load`);
  await request.put(`${API}/market/fx/manual`, { data: { currency: 'USD', rate: '80' } });
  await request.put(`${API}/market/fx/manual`, { data: { currency: 'CNY', rate: '11' } });
});

async function setTheme(page: Page, dark: boolean) {
  await page.addInitScript((d) => localStorage.setItem('theme', d ? 'dark' : 'light'), dark);
}

for (const dark of [false, true]) {
  test(`доступность (axe, WCAG A/AA), тема: ${dark ? 'тёмная' : 'светлая'}`, async ({ page, request }) => {
    await setTheme(page, dark);
    const list = await (await request.get(`${API}/products?pageSize=100&sort=sku&order=asc`)).json();
    const first = list.items[0].id;
    const ids = list.items.slice(0, 3).map((p: { id: number }) => p.id).join(',');
    const routes = ['/', '/catalog', `/products/${first}`, `/compare?ids=${ids}`, '/ai', '/history', '/market'];
    for (const route of routes) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      await page.waitForTimeout(500);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
      const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
      expect(serious.map((v) => `${route}: ${v.id} ${v.help} -> ${v.nodes.map((n) => n.target.join(' ') + ' ' + (n.any[0]?.message ?? '')).join(' ; ')}`), `axe ${route}`).toEqual([]);
    }
  });
}

test('приложение работает под строгим CSP из nginx (без inline-скриптов)', async ({ page }) => {
  const csp =
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
  const violations: string[] = [];
  page.on('console', (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) violations.push(m.text());
  });
  await page.route('**/*', async (route) => {
    if (route.request().resourceType() !== 'document') return route.continue();
    const res = await route.fetch();
    await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': csp } });
  });
  await page.goto('/catalog');
  await expect(page.getByRole('heading', { name: 'Каталог' })).toBeVisible();
  await expect(page.getByRole('link', { name: /DEMO|ДЕМО|\[ДЕМО\]/ }).first()).toBeVisible();
  await page.getByRole('button', { name: /Включить (тёмную|светлую) тему/ }).click();
  expect(violations).toEqual([]);
});

test('сбой API показывается состоянием ошибки с повтором, а не белым экраном', async ({ page }) => {
  await page.route('**/api/products?**', (route) => route.fulfill({ status: 500, json: { error: { code: 'INTERNAL', message: 'Внутренняя ошибка сервера' } } }));
  await page.goto('/catalog');
  await expect(page.getByRole('alert')).toContainText('Внутренняя ошибка сервера');
  await expect(page.getByRole('button', { name: 'Повторить' })).toBeVisible();
});
