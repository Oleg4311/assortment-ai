import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:3100/api';

async function cleanAll(request: APIRequestContext) {
  await request.delete(`${API}/demo`);
  const list = await (await request.get(`${API}/products?pageSize=100`)).json();
  for (const p of list.items) await request.delete(`${API}/products/${p.id}`);
  await request.put(`${API}/market/fx/manual`, { data: { currency: 'USD', rate: '80' } });
}

async function createProduct(request: APIRequestContext, over: Record<string, unknown> = {}) {
  const res = await request.post(`${API}/products`, {
    data: {
      sku: 'E2E-001', name: 'E2E принтер', category: 'PRINTER', brand: 'E2E', model: 'X1',
      purchasePrice: '100', currency: 'USD', sellPrice: '15000', supplierName: 'E2E поставщик',
      logisticsCost: '500', dutyPct: '10', commissionPct: '12', adCost: '300', taxPct: '6', otherCost: '200',
      ...over,
    },
  });
  expect(res.status()).toBe(201);
  return (await res.json()) as { id: number };
}

test.beforeEach(async ({ request }) => {
  await cleanAll(request);
});

test('пустой каталог → загрузка демо-данных → Dashboard с пометкой «демо»', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Каталог пуст')).toBeVisible();
  await page.getByRole('button', { name: 'Загрузить демо-данные' }).click();
  await expect(page.getByText('Товаров в каталоге')).toBeVisible();
  await expect(page.getByText(/демонстрационных товаров \(бренд DEMO\)/)).toBeVisible();
  await expect(page.getByText('Требуют внимания')).toBeVisible();
  // демо-записи помечены в каталоге
  await page.getByRole('link', { name: 'Каталог' }).click();
  await expect(page.getByText('ДЕМО', { exact: true }).first()).toBeVisible();
});

test('создание товара через форму, расчёт экономики на карточке, удаление', async ({ page }) => {
  await page.goto('/catalog');
  await page.getByRole('button', { name: 'Добавить товар' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('SKU').fill('UI-100');
  await dlg.getByLabel('Название').fill('Принтер из формы');
  await dlg.getByLabel('Бренд').fill('FormBrand');
  await dlg.getByLabel('Модель').fill('F1');
  await dlg.getByLabel('Закупочная цена за единицу').fill('100');
  await dlg.getByLabel('Цена продажи, ₽').fill('15000');
  await dlg.getByLabel('Логистика, ₽').fill('500');
  await dlg.getByLabel('Пошлина, % закупки').fill('10');
  await dlg.getByLabel('Комиссия, % цены').fill('12');
  await dlg.getByLabel('Реклама, ₽').fill('300');
  await dlg.getByLabel('Налог, % выручки').fill('6');
  await dlg.getByLabel('Прочие расходы, ₽').fill('200');
  await dlg.getByRole('button', { name: 'Сохранить' }).click();

  // карточка товара: 100 USD × 80 = 8000; маржинальный доход 2500; маржинальность 16,67 %
  await expect(page.getByRole('heading', { name: 'Принтер из формы' })).toBeVisible();
  await expect(page.getByText('16,67 %').first()).toBeVisible();
  await expect(page.getByText(/2\s?500,00 ₽/).first()).toBeVisible();
  await expect(page.getByText('не чистая прибыль').first()).toBeVisible();

  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Удалить' }).click();
  await expect(page).toHaveURL(/\/catalog$/);
  await expect(page.getByText('Принтер из формы')).toHaveCount(0);
});

test('ошибка валидации формы показывается пользователю', async ({ page }) => {
  await page.goto('/catalog');
  await page.getByRole('button', { name: 'Добавить товар' }).first().click();
  const dlg = page.getByRole('dialog');
  await dlg.getByLabel('SKU').fill('bad sku!');
  await dlg.getByLabel('Название').fill('Некорректный');
  await dlg.getByLabel('Бренд').fill('B');
  await dlg.getByLabel('Модель').fill('M');
  await dlg.getByLabel('Закупочная цена за единицу').fill('10');
  await dlg.getByRole('button', { name: 'Сохранить' }).click();
  await expect(dlg.getByText(/Некорректные данные запроса/)).toBeVisible();
});

test('поиск, фильтр и сортировка каталога', async ({ page, request }) => {
  await createProduct(request, { sku: 'A-1', name: 'Альфа принтер', sellPrice: '30000' });
  await createProduct(request, { sku: 'B-1', name: 'Бета пластик', category: 'FILAMENT', purchasePrice: '5', sellPrice: '800' });
  await page.goto('/catalog');
  await expect(page.getByRole('link', { name: 'Альфа принтер' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Бета пластик' })).toBeVisible();

  await page.getByLabel('Поиск').fill('альфа');
  await expect(page.getByRole('link', { name: 'Бета пластик' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Альфа принтер' })).toBeVisible();

  await page.getByLabel('Поиск').fill('');
  await page.getByLabel('Категория', { exact: true }).selectOption('FILAMENT');
  await expect(page.getByRole('link', { name: 'Альфа принтер' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Бета пластик' })).toBeVisible();

  await page.getByLabel('Поиск').fill('нет-такого');
  await expect(page.getByText('Ничего не найдено')).toBeVisible();
});

test('импорт CSV: проверка показывает ошибки и предупреждения, затем импорт с нейтрализацией формул', async ({ page }) => {
  const csv = [
    'sku,name,category,brand,model,purchase_price,sell_price,currency',
    'CSV-1,Хороший товар,PARTS,Acme,H1,10,100,RUB',
    'CSV-2,"=HYPERLINK(""http://evil"")",PARTS,Acme,H2,10,100,RUB',
    'CSV-3,Без цены закупки,PARTS,Acme,H3,abc,100,RUB',
  ].join('\n');
  await page.goto('/catalog');
  await page.getByRole('button', { name: 'Импорт CSV' }).click();
  await page.getByLabel('CSV-файл').setInputFiles({ name: 'products.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Проверить' }).click();
  const report = page.getByTestId('import-report');
  await expect(report.getByText('Корректных: 2')).toBeVisible();
  await expect(report.getByText('Ошибок: 1')).toBeVisible();
  await expect(report.getByText(/добавлен апостроф/)).toBeVisible();
  await expect(report.getByText(/не неотрицательное число/)).toBeVisible();

  await page.getByRole('button', { name: /Импортировать/ }).click();
  await expect(page.getByText(/Импорт выполнен: создано 2/)).toBeVisible();
  await page.getByRole('button', { name: 'Закрыть', exact: true }).last().click();
  await expect(page.getByRole('link', { name: 'Хороший товар' })).toBeVisible();
  await expect(page.getByRole('link', { name: "'=HYPERLINK" })).toBeVisible(); // нейтрализовано апострофом
});

test('рыночные данные: цена конкурента со ссылкой, сравнение, изменение цены; сценарий', async ({ page, request }) => {
  const { id } = await createProduct(request, { currency: 'RUB', purchasePrice: '5000', sellPrice: '9000', dutyPct: '0', logisticsCost: '0', commissionPct: '10', adCost: '0', taxPct: '0', otherCost: '0' });
  await page.goto(`/products/${id}`);
  await expect(page.getByText('Нет рыночных наблюдений')).toBeVisible();

  const add = async (source: string, price: string, date: string) => {
    await page.getByRole('button', { name: 'Добавить цену' }).click();
    const form = page.getByRole('form', { name: 'Новая цена' });
    await form.getByLabel('Источник (название)').fill(source);
    await form.getByLabel('Ссылка на источник').fill('https://shop.example/item/42');
    await form.getByLabel('Цена', { exact: true }).fill(price);
    await form.getByLabel('Дата получения').fill(date);
    await form.getByLabel('Я проверил цену по ссылке').check();
    await form.getByRole('button', { name: 'Сохранить' }).click();
    await expect(form).toHaveCount(0);
  };
  await add('Магазин Х', '10000', '2026-10-01');
  await add('Магазин Х', '9500', '2026-11-15');

  await expect(page.getByText('Конкуренты: медиана')).toBeVisible();
  await expect(page.getByText(/9\s?500,00 ₽/).first()).toBeVisible();
  await expect(page.getByText(/−?-5,00 %|-5,00 %/).first()).toBeVisible(); // 9500 vs 10000
  await expect(page.getByRole('link', { name: /ссылка/ }).first()).toHaveAttribute('href', 'https://shop.example/item/42');
  await expect(page.getByText('Изменения цен между наблюдениями')).toBeVisible();

  // сценарий: контрибуция/ед. = 9000 - 5000 - 900 = 3100; ×10 = 31000
  await page.getByLabel('Количество', { exact: true }).fill('10');
  await expect(page.getByTestId('scenario').getByText(/31\s?000,00 ₽/).first()).toBeVisible();
  await expect(page.getByText('Количество задаёте вы — это не прогноз спроса')).toBeVisible();
});

test('AI-анализ (фейковый LLM): результат с фактами, повтор берётся из кэша, история', async ({ page, request }) => {
  const { id } = await createProduct(request);
  await page.goto(`/ai?ids=${id}`);
  await expect(page.getByText('AI не настроен')).toHaveCount(0);
  await page.getByRole('button', { name: /Проанализировать/ }).click();

  const result = page.getByTestId('ai-result');
  await expect(result.getByText('Тестовый ответ фейкового LLM')).toBeVisible();
  await expect(result.getByText('Тестовая закупка').first()).toBeVisible();
  await expect(result.getByText('Маржинальность рассчитана программно')).toBeVisible();
  await expect(result.getByText('marginPct').first()).toBeVisible(); // ссылка на факт
  await expect(result.getByText('fake-llm-e2e')).toBeVisible();

  const before = (await (await request.get('http://127.0.0.1:4010/__count')).json()).count;
  await page.getByRole('button', { name: /Проанализировать/ }).click();
  await expect(page.getByText(/показан сохранённый результат/)).toBeVisible();
  const after = (await (await request.get('http://127.0.0.1:4010/__count')).json()).count;
  expect(after).toBe(before); // повторный запрос не ушёл в модель

  await page.getByRole('link', { name: 'История анализа' }).click();
  await expect(page.getByRole('heading', { name: /Запуски/ })).toBeVisible();
  await page.getByRole('row').filter({ hasText: 'fake-llm-e2e' }).first().click();
  await expect(page.getByTestId('ai-result')).toBeVisible();
});

test('AI без ключа: раздел показывает понятную инструкцию по настройке', async ({ page }) => {
  await page.route('**/api/ai/status', (route) =>
    route.fulfill({
      json: {
        configured: false, model: 'gpt-4o-mini', promptVersion: 'v1', calcVersion: '1.0.0', costTrackingEnabled: false, rateLimitPerMinute: 5,
        message: 'AI-анализ не настроен: задайте OPENAI_API_KEY в серверном окружении (см. .env.example) и перезапустите API. Остальные разделы работают без ключа.',
      },
    }),
  );
  await page.goto('/ai');
  const box = page.getByTestId('ai-not-configured');
  await expect(box.getByText('Задайте ключ OpenAI на сервере')).toBeVisible();
  await expect(box.getByText(/OPENAI_API_KEY/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: /Проанализировать/ })).toBeDisabled();
});

test('сравнение товаров из каталога', async ({ page, request }) => {
  await createProduct(request, { sku: 'CMP-1', name: 'Сравнение раз' });
  await createProduct(request, { sku: 'CMP-2', name: 'Сравнение два', sellPrice: '20000' });
  await page.goto('/catalog');
  await page.getByLabel('Выбрать CMP-1').check();
  await page.getByLabel('Выбрать CMP-2').check();
  await page.getByRole('button', { name: 'Сравнить' }).click();
  const table = page.getByTestId('compare-table');
  await expect(table.getByText('Сравнение раз')).toBeVisible();
  await expect(table.getByText('Сравнение два')).toBeVisible();
  await expect(table.getByText('Маржинальность')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Сравнение маржинальности' })).toBeVisible();
});

async function isDark(page: Page) {
  return page.evaluate(() => document.documentElement.classList.contains('dark'));
}

test('переключение светлой и тёмной темы сохраняется после перезагрузки', async ({ page }) => {
  await page.goto('/');
  const before = await isDark(page);
  await page.getByRole('button', { name: /Включить (тёмную|светлую) тему/ }).click();
  expect(await isDark(page)).toBe(!before);
  await page.reload();
  expect(await isDark(page)).toBe(!before);
});

test('курсы: ручной ввод помечается как «ручной ввод»', async ({ page }) => {
  await page.goto('/market');
  await page.getByLabel('Валюта', { exact: true }).selectOption('CNY');
  await page.getByLabel('Курс', { exact: true }).fill('11,5');
  await page.getByRole('button', { name: 'Сохранить' }).click();
  await expect(page.getByRole('row', { name: /CNY/ })).toContainText('11.5000');
  await expect(page.getByRole('row', { name: /CNY/ }).getByText('ручной ввод')).toBeVisible();
  await expect(page.getByText('не реализован').first()).toBeVisible(); // честный статус неподключённых источников
});
