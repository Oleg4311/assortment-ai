import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { PASSWORD } from '../fixtures';

const DEMO = 'http://127.0.0.1:4174';

test('вход владельца: без сессии — страница входа и 401 от API; неверный пароль; вход, выход', async ({ page }) => {
  await page.goto('/catalog');
  await expect(page.getByRole('heading', { name: 'Ассортимент AI' })).toBeVisible();
  await expect(page.getByRole('form', { name: 'Вход' })).toBeVisible();
  expect((await page.request.get('/api/products')).status()).toBe(401);

  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
  expect(axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => v.id)).toEqual([]);

  await page.getByLabel('Пароль').fill('wrong-password-000');
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.getByText('Неверное имя пользователя или пароль')).toBeVisible();

  await page.getByLabel('Пароль').fill(PASSWORD);
  await page.getByLabel('Пароль').press('Enter'); // клавиатурный вход
  await expect(page.getByRole('heading', { name: 'Каталог' })).toBeVisible();

  // сессия переживает перезагрузку страницы
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Каталог' })).toBeVisible();

  await page.getByRole('button', { name: 'Выйти' }).click();
  await expect(page.getByRole('form', { name: 'Вход' })).toBeVisible();
  expect((await page.request.get('/api/products')).status()).toBe(401);
});

test('истёкшая сессия: интерфейс возвращает на вход', async ({ page, context }) => {
  await page.goto('/');
  await page.getByLabel('Пароль').fill(PASSWORD);
  await page.getByRole('button', { name: 'Войти' }).click();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await context.clearCookies();
  await page.getByRole('link', { name: 'Каталог' }).click();
  await expect(page.getByRole('form', { name: 'Вход' })).toBeVisible();
});

test('публичная демонстрация: без входа, только чтение, пример анализа помечен, платный AI отключён', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(DEMO);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('ДЕМО · только чтение')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Выйти' })).toHaveCount(0);

  await page.goto(`${DEMO}/catalog`);
  await expect(page.getByRole('button', { name: 'Добавить товар' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Импорт CSV' })).toBeDisabled();
  await page.getByRole('link', { name: /Starter 220/ }).click();
  await expect(page.getByRole('button', { name: 'Редактировать' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Удалить' }).first()).toBeDisabled();

  await page.goto(`${DEMO}/ai`);
  await expect(page.getByTestId('ai-demo-note')).toBeVisible();
  await expect(page.getByRole('button', { name: /Проанализировать/ })).toBeDisabled();

  await page.goto(`${DEMO}/history`);
  await page.getByRole('row').filter({ hasText: 'demo-sample' }).first().click();
  await expect(page.getByTestId('ai-result').getByText(/ДЕМОНСТРАЦИОННЫЙ ПРИМЕР/).first()).toBeVisible();

  // попытка изменить данные напрямую отклоняется сервером
  const res = await page.request.post(`${DEMO}/api/demo/load`);
  expect(res.status()).toBe(403);
  expect(errors).toEqual([]);
});

test('узкий экран: меню открывается, каталог и вход работают', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`${DEMO}/catalog`);
  await expect(page.getByRole('heading', { name: 'Каталог' })).toBeVisible();
  await page.getByRole('button', { name: 'Меню' }).click();
  await page.getByRole('link', { name: 'Рынок и источники' }).click();
  await expect(page.getByRole('heading', { name: 'Рынок и источники данных' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
