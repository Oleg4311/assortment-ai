import { expect, test } from '@playwright/test';

// Проверка статической демонстрации: локально (vite preview) или по публичному адресу (STATIC_URL).
const BASE = process.env.STATIC_URL ?? 'http://127.0.0.1:4175/assortment-ai/';
const url = (p = '') => new URL(p, BASE.endsWith('/') ? BASE : `${BASE}/`).toString();

test('статическая демонстрация: дашборд, каталог с поиском и сортировкой, карточка, сценарий, сравнение, история; без сервера', async ({ page }) => {
  const errors: string[] = [];
  const apiCalls: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/\/api\//.test(new URL(r.url()).pathname)) apiCalls.push(r.url());
  });

  await page.goto(url());
  await expect(page.getByTestId('static-banner')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page.getByText('ДЕМО · только чтение')).toBeVisible();

  await page.getByRole('link', { name: 'Каталог' }).click();
  await expect(page.getByRole('button', { name: 'Добавить товар' })).toBeDisabled();
  await page.getByLabel('Поиск').fill('филамент');
  await expect(page.getByRole('link', { name: /PLA-филамент 1\.75/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Starter 220/ })).toHaveCount(0);
  await page.getByLabel('Поиск').fill('');
  await page.getByRole('button', { name: 'Маржинальность' }).click();

  await page.getByLabel('Поиск').fill('Starter');
  await page.getByRole('link', { name: /Starter 220/ }).click();
  await expect(page.getByRole('heading', { name: /Starter 220/ })).toBeVisible();
  await expect(page.getByTestId('assessment-verdict')).not.toBeEmpty();
  await page.getByLabel('Количество', { exact: true }).fill('10');
  await expect(page.getByTestId('scenario')).toContainText('Выручка');
  await expect(page.getByTestId('scenario')).toContainText(/380\s?000,00 ₽/); // 38 000 × 10

  await page.getByRole('link', { name: 'История анализа' }).click();
  await page.getByRole('row').filter({ hasText: 'demo-sample' }).first().click();
  await expect(page.getByTestId('ai-result').getByText(/ДЕМОНСТРАЦИОННЫЙ ПРИМЕР/).first()).toBeVisible();

  await page.getByRole('link', { name: 'AI-анализ' }).click();
  await expect(page.getByRole('button', { name: /Проанализировать/ })).toBeDisabled();

  await page.getByRole('link', { name: 'Каталог' }).click();
  await page.getByLabel('Поиск').fill('');
  const boxes = page.getByRole('checkbox', { name: /Выбрать DEMO/ });
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.getByRole('button', { name: 'Сравнить' }).click();
  await expect(page.getByTestId('compare-table')).toBeVisible();

  expect(errors).toEqual([]);
  expect(apiCalls).toEqual([]);
});

test('прямая ссылка на внутреннюю страницу открывается', async ({ page }) => {
  await page.goto(url('market'));
  await expect(page.getByRole('heading', { name: 'Рынок и источники данных' })).toBeVisible();
});
