/**
 * Сквозной сценарий на реальном кейсе (data/real-case): импорт → курс → расчёт → цены конкурентов → AI → история.
 * Расходы и цены продажи реальных товаров неизвестны и НЕ придумываются. LLM — локальная имитация.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { API, expect, test, type OwnerApi } from '../fixtures';

const data = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data/real-case');

async function cleanAll(api: OwnerApi) {
  await api.delete(`${API}/demo`);
  const list = await (await api.get(`${API}/products?pageSize=100`)).json();
  for (const p of list.items) await api.delete(`${API}/products/${p.id}`);
  // тестовый курс вводится вручную и помечен «ручной ввод»: тест не зависит от доступности cbr.ru
  await api.put(`${API}/market/fx/manual`, { data: { currency: 'USD', rate: '80' } });
}

test('реальный кейс: от импорта до истории анализа без выдуманных значений', async ({ page, api }) => {
  await cleanAll(api);

  // 1. импорт товаров и прайс-листа через интерфейс
  await page.goto('/catalog');
  await page.getByRole('button', { name: 'Импорт CSV' }).click();
  await page.getByLabel('CSV-файл').setInputFiles(path.join(data, 'products.csv'));
  await page.getByRole('button', { name: 'Проверить' }).click();
  await expect(page.getByTestId('import-report').getByText('Корректных: 3')).toBeVisible();
  await expect(page.getByTestId('import-report').getByText(/не приравниваются к нулю/).first()).toBeVisible();
  await page.getByRole('button', { name: /Импортировать/ }).click();
  await expect(page.getByText(/Импорт выполнен: создано 3/)).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть', exact: true }).last().click();

  await page.goto('/market');
  await page.getByRole('button', { name: 'Загрузить прайс-лист' }).click();
  await page.getByLabel('CSV-файл').setInputFiles({ name: 'price-list.csv', mimeType: 'text/csv', buffer: fs.readFileSync(path.join(data, 'price-list.csv')) });
  await page.getByRole('button', { name: 'Проверить' }).click();
  await page.getByRole('button', { name: /Импортировать/ }).click();
  await expect(page.getByText(/Импорт выполнен: добавлено наблюдений: 3/)).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть', exact: true }).last().click();
  // цены конкурентов тем же механизмом: загружаются непроверенными
  await page.getByRole('button', { name: 'Загрузить прайс-лист' }).click();
  await page.getByLabel('CSV-файл').setInputFiles({ name: 'competitors.csv', mimeType: 'text/csv', buffer: fs.readFileSync(path.join(data, 'competitors.csv')) });
  await page.getByRole('button', { name: 'Проверить' }).click();
  await page.getByRole('button', { name: /Импортировать/ }).click();
  await expect(page.getByText(/Импорт выполнен: добавлено наблюдений: 2/)).toBeVisible();

  // 2–4. карточка: закупка в рублях по курсу, неизвестное не равно нулю, границы подписаны
  await page.goto('/catalog');
  await page.getByRole('link', { name: 'Creality Ender-3 V3 SE' }).click();
  await expect(page.getByTestId('approximate-note')).toContainText('логистика');
  await expect(page.getByText(/13\s?520,00 ₽/).first()).toBeVisible(); // 169 × 80
  await expect(page.getByTestId('stat-landed')).toContainText(/≥\s*13\s?520,00 ₽/);
  await expect(page.getByTestId('stat-breakeven')).toContainText(/≥\s*13\s?520,00 ₽/);
  await expect(page.getByTestId('stat-margin')).toContainText('неизвестно');

  // 5. вывод по правилам: непроверенные цены — только ориентир
  await expect(page.getByTestId('assessment-verdict')).toHaveText('Оценить нельзя');
  const assessment = page.getByTestId('assessment');
  await expect(assessment.getByText('Непроверенные цены конкурентов')).toBeVisible();
  await expect(assessment.getByText('оценить невозможно')).toBeVisible(); // спрос
  await expect(page.getByTestId('stat-median')).toContainText('неизвестно');

  // подтверждение цены по ссылке переводит её в факт
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Подтвердить цену: KNS (карточка товара)' }).click();
  await expect(page.getByTestId('assessment-verdict')).toHaveText('Не хватает данных для решения');
  await expect(page.getByTestId('stat-median')).toContainText(/17\s?673,00 ₽/);
  await expect(assessment.getByText(/Если продавать по медиане проверенных цен/)).toBeVisible();

  // владелец проверил и вводит свою цену продажи (тестовое значение сценария, не рыночный факт)
  await page.getByRole('button', { name: 'Редактировать' }).click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('Цена продажи, ₽').fill('20000');
  await dlg.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByTestId('stat-margin')).toContainText(/≤\s*32,40 %/); // (20000 − 13520) / 20000

  // 6–7. AI (имитация): по неполной экономике нет «тестовой закупки»; результат в истории
  await page.getByRole('button', { name: 'AI-анализ' }).first().click();
  await page.getByRole('button', { name: /Проанализировать/ }).click();
  const result = page.getByTestId('ai-result');
  await expect(result.getByText('Изучить дальше').first()).toBeVisible();
  await expect(result.getByText(/экономика приблизительная/)).toBeVisible();
  await page.getByRole('link', { name: 'История анализа' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Creality Ender-3 V3 SE' }).first()).toBeVisible();

  // сводка по ассортименту и сравнение альтернатив
  await page.getByRole('link', { name: 'Dashboard' }).click();
  await expect(page.getByTestId('assortment-overview').getByRole('link', { name: 'Creality Ender-3 V3 SE' })).toBeVisible();
  await page.getByRole('link', { name: 'Каталог' }).click();
  await page.getByLabel('Выбрать REAL-ENDER3V3SE').check();
  await page.getByLabel('Выбрать REAL-HYPERPLA').check();
  await page.getByRole('button', { name: 'Сравнить' }).click();
  await expect(page.getByTestId('compare-table').getByText('Вывод по правилам')).toBeVisible();
  await expect(page.getByTestId('compare-table').getByText('Оценить нельзя').first()).toBeVisible();
});

test('узкий экран 360px: ни одна страница не прокручивается по горизонтали', async ({ page, api }) => {
  await cleanAll(api);
  await api.post(`${API}/demo/load`);
  const list = await (await api.get(`${API}/products?pageSize=100&sort=sku&order=asc`)).json();
  const ids = list.items.slice(0, 3).map((p: { id: number }) => p.id);
  const productId = list.items.find((p: { sku: string }) => p.sku === 'DEMO-FDM-100').id;
  await page.setViewportSize({ width: 360, height: 760 });
  const bad: string[] = [];
  for (const route of ['/', '/catalog', `/products/${productId}`, `/compare?ids=${ids.join(',')}`, '/ai', '/history', `/history?product=${productId}`, '/market']) {
    await page.goto(route);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(300);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (overflow > 1) bad.push(`${route}: +${overflow}px`);
  }
  expect(bad).toEqual([]);
});
