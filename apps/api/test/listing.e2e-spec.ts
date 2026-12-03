import { INestApplication } from '@nestjs/common';
import { authedApi, createTestApp, resetDb, type ApiClient } from './helpers';

describe('Листинг каталога в SQL: сортировка по вычисляемым полям, пагинация, поиск', () => {
  let app: INestApplication;
  let api: () => ApiClient;

  beforeAll(async () => {
    app = await createTestApp();
    api = await authedApi(app);
  });
  afterAll(async () => app.close());

  // детерминированный «случайный» набор: значения и неизвестные статьи расходов вперемешку
  const rnd = (seed: number) => {
    let x = seed;
    return () => (x = (x * 1103515245 + 12345) % 2147483648) / 2147483648;
  };

  beforeEach(async () => {
    await resetDb(app);
    await api().put('/api/market/fx/manual').send({ currency: 'USD', rate: '83.5' }).expect(200);
    const r = rnd(42);
    const cur = ['RUB', 'USD', 'EUR'] as const; // EUR — без курса: маржа неизвестна
    for (let i = 0; i < 70; i++) {
      const maybe = (v: number) => (r() < 0.25 ? null : String(Math.round(v * 100) / 100));
      await api()
        .post('/api/products')
        .send({
          sku: `L-${String(i).padStart(3, '0')}`,
          name: i % 2 ? `Привет-товар ${i}` : `ПРИВЕТ Товар ${i}`,
          category: (['PRINTER', 'FILAMENT', 'PARTS', 'CONSUMABLES'] as const)[i % 4],
          brand: `Бренд${i % 5}`,
          model: `M${i}`,
          purchasePrice: String(Math.round((5 + r() * 400) * 100) / 100),
          currency: cur[Math.floor(r() * 3)],
          sellPrice: r() < 0.15 ? null : String(Math.round((300 + r() * 40000) * 100) / 100),
          logisticsCost: maybe(r() * 800),
          dutyPct: maybe(r() * 20),
          commissionPct: maybe(r() * 25),
          adCost: maybe(r() * 500),
          taxPct: maybe(r() * 10),
          otherCost: maybe(r() * 300),
        })
        .expect(201);
    }
  });

  const all = async (qs: string) => {
    const out: Array<{ sku: string; economics: { marginPct: string | null; contributionPerUnit: string | null } }> = [];
    for (let page = 1; ; page++) {
      const res = (await api().get(`/api/products?${qs}&pageSize=10&page=${page}`).expect(200)).body;
      out.push(...res.items);
      if (page >= res.pages) return { items: out, total: res.total };
    }
  };

  const isSorted = (values: Array<string | null>, dir: 'asc' | 'desc') => {
    let seenNull = false;
    let prev: number | null = null;
    for (const v of values) {
      if (v === null) {
        seenNull = true;
        continue;
      }
      if (seenNull) return false; // неизвестные — только в конце
      const n = Number(v);
      if (prev !== null && (dir === 'asc' ? n < prev : n > prev)) return false;
      prev = n;
    }
    return true;
  };

  it.each([
    ['marginPct', 'desc'],
    ['marginPct', 'asc'],
    ['contributionPerUnit', 'desc'],
    ['contributionPerUnit', 'asc'],
  ] as const)('сортировка SQL по %s (%s) совпадает с расчётом в коде; нет дублей и потерь между страницами', async (field, dir) => {
    const { items, total } = await all(`sort=${field}&order=${dir}`);
    expect(total).toBe(70);
    expect(new Set(items.map((i) => i.sku)).size).toBe(70);
    expect(isSorted(items.map((i) => i.economics[field]), dir)).toBe(true);
    // есть и известные, и неизвестные значения — проверка не вырожденная
    expect(items.some((i) => i.economics[field] === null)).toBe(true);
    expect(items.some((i) => i.economics[field] !== null)).toBe(true);
  });

  it('сортировка по обычным колонкам и стабильный порядок при равных значениях', async () => {
    const byCat = await all('sort=category&order=asc');
    const cats = byCat.items.map((i) => i.sku);
    expect(new Set(cats).size).toBe(70);
    const bySku = await all('sort=sku&order=desc');
    expect(bySku.items[0].sku).toBe('L-069');
    expect(bySku.items[69].sku).toBe('L-000');
  });

  it('поиск по кириллице без учёта регистра выполняется в SQL и сочетается с фильтрами и пагинацией', async () => {
    const res = (await api().get('/api/products?q=привет&pageSize=100').expect(200)).body;
    expect(res.total).toBe(70); // «Привет-товар» и «ПРИВЕТ Товар»
    const upper = (await api().get(`/api/products?q=${encodeURIComponent('ПРИВЕТ-ТОВАР 3')}&pageSize=100`).expect(200)).body;
    expect(upper.items.map((i: { sku: string }) => i.sku).sort()).toEqual(['L-003', 'L-031', 'L-033', 'L-035', 'L-037', 'L-039']);
    const filtered = (await api().get('/api/products?q=привет&category=PRINTER&pageSize=100').expect(200)).body;
    expect(filtered.items.every((i: { category: string }) => i.category === 'PRINTER')).toBe(true);
    // служебные символы LIKE не работают как шаблоны
    expect((await api().get('/api/products?q=%25').expect(200)).body.total).toBe(0);
    expect((await api().get('/api/products?q=_').expect(200)).body.total).toBe(0);
  });

  it('агрегаты дашборда (SQL) совпадают с расчётом в коде по тем же товарам; кэш сбрасывается записью', async () => {
    const { items } = await all('sort=sku&order=asc');
    const known = items.filter((i) => i.economics.marginPct !== null);
    const dash = (await api().get('/api/analytics/dashboard').expect(200)).body;
    expect(dash.totals.products).toBe(70);
    expect(dash.totals.withKnownMargin).toBe(known.length);
    expect(dash.totals.negativeMargin).toBe(known.filter((i) => Number(i.economics.marginPct) < 0).length);
    const avg = known.reduce((a, i) => a + Number(i.economics.marginPct), 0) / known.length;
    expect(Math.abs(Number(dash.totals.avgMarginPct) - avg)).toBeLessThan(0.05); // в коде среднее по округлённым значениям
    expect(dash.byCategory.reduce((a: number, c: { count: number }) => a + c.count, 0)).toBe(70);
    expect(dash.attention.length).toBeGreaterThan(0);
    expect(dash.attention.length).toBeLessThanOrEqual(10);
    await api().post('/api/products').send({ sku: 'NEW-1', name: 'n', category: 'PARTS', brand: 'b', model: 'm', purchasePrice: '10', currency: 'RUB' }).expect(201);
    expect((await api().get('/api/analytics/dashboard').expect(200)).body.totals.products).toBe(71);
  });

  it('смена названия обновляет поиск', async () => {
    const id = (await api().get('/api/products?q=L-005').expect(200)).body.items[0].id;
    await api().patch(`/api/products/${id}`).send({ name: 'Уникальнейшее Название' }).expect(200);
    expect((await api().get(`/api/products?q=${encodeURIComponent('уникальнейшее')}`).expect(200)).body.total).toBe(1);
    expect((await api().get('/api/products?q=L-005').expect(200)).body.total).toBe(1); // sku по-прежнему ищется
  });
});
