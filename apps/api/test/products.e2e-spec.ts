import { INestApplication } from '@nestjs/common';
import { createTestApp, resetDb, validProduct, authedApi, type ApiClient } from './helpers';

describe('Каталог товаров (API)', () => {
  let app: INestApplication;
  let api: () => ApiClient;

  beforeAll(async () => {
    app = await createTestApp();
    api = await authedApi(app);
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    await resetDb(app);
    await api().put('/api/market/fx/manual').send({ currency: 'USD', rate: '80' }).expect(200);
  });

  it('GET /health проверяет БД', async () => {
    const res = await api().get('/api/health').expect(200);
    expect(res.body).toEqual({ status: 'ok', database: 'up' });
  });

  it('создаёт товар и возвращает рассчитанную экономику с курсом', async () => {
    const created = await api().post('/api/products').send(validProduct()).expect(201);
    expect(created.body.supplier.name).toBe('Поставщик 1');
    const res = await api().get(`/api/products/${created.body.id}`).expect(200);
    expect(res.body.economics.contributionPerUnit).toBe('2500.00');
    expect(res.body.economics.marginPct).toBe('16.67');
    expect(res.body.fx).toMatchObject({ currency: 'USD', rate: '80', source: 'Ручной ввод' });
  });

  it('без курса валюты экономика помечается неизвестной', async () => {
    const { body } = await api().post('/api/products').send(validProduct({ sku: 'EUR-1', currency: 'EUR' })).expect(201);
    const res = await api().get(`/api/products/${body.id}`).expect(200);
    expect(res.body.economics.missing).toContain('fxRate');
    expect(res.body.economics.marginPct).toBeNull();
  });

  it('пропущенные статьи расходов — «неизвестно», а не ноль; явный 0 — известный ноль', async () => {
    const body = { sku: 'U-1', name: 'n', category: 'PARTS', brand: 'b', model: 'm', purchasePrice: '100', currency: 'RUB', sellPrice: '300' };
    const a = (await api().post('/api/products').send(body).expect(201)).body;
    const ea = (await api().get(`/api/products/${a.id}`).expect(200)).body;
    expect(a.logisticsCost).toBeNull();
    expect(ea.economics).toMatchObject({ approximate: true, logistics: null });
    expect(ea.economics.unknownCosts).toHaveLength(6);
    const b = (await api().post('/api/products').send({ ...body, sku: 'U-2', logisticsCost: '0', dutyPct: '0', commissionPct: '0', adCost: '0', taxPct: '0', otherCost: '0' }).expect(201)).body;
    const eb = (await api().get(`/api/products/${b.id}`).expect(200)).body;
    expect(eb.economics).toMatchObject({ approximate: false, logistics: '0.00', unknownCosts: [] });
    // CSV: пустая ячейка = неизвестно, «0» = известный ноль
    const csv = ['sku,name,category,brand,model,purchase_price,sell_price,currency,logistics', 'U-3,n,PARTS,b,m,10,50,RUB,', 'U-4,n,PARTS,b,m,10,50,RUB,0', ''].join('\n');
    const dry = (await api().post('/api/products/import').attach('file', Buffer.from(csv), 'p.csv').expect(200)).body;
    expect(dry.warnings.some((w: { message: string }) => /не приравниваются к нулю/.test(w.message))).toBe(true);
    const list = (await api().get('/api/products?q=U-3').expect(200)).body.items[0];
    expect(list.logisticsCost).toBeNull();
    expect((await api().get('/api/products?q=U-4').expect(200)).body.items[0].logisticsCost).toBe('0');
  });

  it('валидирует входные данные: 400 со списком полей', async () => {
    const res = await api().post('/api/products').send(validProduct({ sku: 'bad sku!', purchasePrice: '-5', category: 'TOYS' })).expect(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    const fields = res.body.error.details.map((d: { field: string }) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['sku', 'purchasePrice', 'category']));
  });

  it('не допускает дубликат SKU (409)', async () => {
    await api().post('/api/products').send(validProduct()).expect(201);
    const res = await api().post('/api/products').send(validProduct()).expect(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('редактирует и удаляет; 404 для несуществующего', async () => {
    const { body } = await api().post('/api/products').send(validProduct()).expect(201);
    const upd = await api().patch(`/api/products/${body.id}`).send({ sellPrice: '20000', supplierName: 'Другой' }).expect(200);
    expect(upd.body.sellPrice).toBe('20000');
    expect(upd.body.supplier.name).toBe('Другой');
    await api().delete(`/api/products/${body.id}`).expect(204);
    const res = await api().get(`/api/products/${body.id}`).expect(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    await api().delete('/api/products/99999').expect(404);
    await api().get('/api/products/abc').expect(400);
  });

  describe('список: поиск, фильтры, сортировка, пагинация', () => {
    beforeEach(async () => {
      const items = [
        validProduct({ sku: 'P-1', name: 'Принтер Альфа', brand: 'Alpha', sellPrice: '20000' }),
        validProduct({ sku: 'P-2', name: 'Принтер Бета', brand: 'Beta', sellPrice: '12000' }),
        validProduct({ sku: 'F-1', name: 'PLA пластик', brand: 'Alpha', category: 'FILAMENT', purchasePrice: '5', sellPrice: null }),
        validProduct({ sku: 'F-2', name: 'PETG пластик', brand: 'Gamma', category: 'FILAMENT', purchasePrice: '6', currency: 'RUB', sellPrice: '900' }),
      ];
      for (const i of items) await api().post('/api/products').send(i).expect(201);
    });

    it('поиск без учёта регистра по названию/бренду/SKU', async () => {
      expect((await api().get('/api/products?q=альфа').expect(200)).body.items.map((i: { sku: string }) => i.sku)).toEqual(['P-1']);
      expect((await api().get('/api/products?q=ALPHA').expect(200)).body.total).toBe(2); // бренд Alpha: P-1 и F-1
    });

    it('фильтр по категории', async () => {
      const res = await api().get('/api/products?category=FILAMENT').expect(200);
      expect(res.body.items.map((i: { sku: string }) => i.sku).sort()).toEqual(['F-1', 'F-2']);
    });

    it('сортировка по вычисляемой маржинальности; неизвестные — в конце', async () => {
      const res = await api().get('/api/products?sort=marginPct&order=desc').expect(200);
      const skus = res.body.items.map((i: { sku: string }) => i.sku);
      expect(skus[0]).toBe('P-1');
      expect(skus[skus.length - 1]).toBe('F-1'); // нет цены продажи
      const asc = await api().get('/api/products?sort=marginPct&order=asc').expect(200);
      expect(asc.body.items[asc.body.items.length - 1].sku).toBe('F-1');
    });

    it('пагинация', async () => {
      const p1 = await api().get('/api/products?pageSize=3&page=1&sort=sku&order=asc').expect(200);
      const p2 = await api().get('/api/products?pageSize=3&page=2&sort=sku&order=asc').expect(200);
      expect(p1.body).toMatchObject({ total: 4, pages: 2 });
      expect(p1.body.items).toHaveLength(3);
      expect(p2.body.items).toHaveLength(1);
      expect(p2.body.items[0].sku).toBe('P-2');
    });

    it('отклоняет неверные параметры', async () => {
      await api().get('/api/products?pageSize=1000').expect(400);
      await api().get('/api/products?sort=password').expect(400);
    });

    it('сценарий: количество задаёт пользователь, ответ содержит оговорку', async () => {
      const list = await api().get('/api/products?q=P-1').expect(200);
      const id = list.body.items[0].id;
      const res = await api().get(`/api/products/${id}/scenario?units=10&fixedCosts=10000`).expect(200);
      expect(res.body.scenario.contribution).toBe('66000.00'); // (20000 - 13400) * 10
      expect(res.body.scenario.disclaimer).toMatch(/не прогноз спроса/);
      await api().get(`/api/products/${id}/scenario?units=-3`).expect(400);
    });
  });

  describe('CSV-импорт', () => {
    const csv = [
      'sku,name,category,brand,model,purchase_price,sell_price,currency,supplier,commission_pct',
      'C-1,Филамент PLA,filament,Acme,PLA1,"6,5",1190,USD,Acme Ltd,15',
      'C-2,"=HYPERLINK(""http://evil"")",PARTS,Acme,H1,12,,USD,,12',
      'C-3,Без цены,PARTS,Acme,H2,abc,100,RUB,,0',
      'C-4,Валюта,PARTS,Acme,H3,10,100,JPY,,0',
      'C-1,Дубликат,PARTS,Acme,H4,10,100,RUB,,0',
      'C-5,Ниже закупки,PARTS,Acme,H5,500,100,RUB,,0',
    ].join('\n');

    it('dryRun: проверка без записи, ошибки и предупреждения построчно', async () => {
      const res = await api().post('/api/products/import?dryRun=true').attach('file', Buffer.from(csv), 'p.csv').expect(200);
      expect(res.body).toMatchObject({ dryRun: true, totalRows: 6, validRows: 3, created: 0 });
      expect(res.body.errors.map((e: { row: number; field: string }) => `${e.row}:${e.field}`).sort()).toEqual(['4:purchase_price', '5:currency', '6:sku']);
      const warnTexts = res.body.warnings.map((w: { message: string }) => w.message).join('|');
      expect(warnTexts).toMatch(/апостроф/);
      expect(warnTexts).toMatch(/ниже закупочной/);
      expect(warnTexts).toMatch(/Цена продажи не задана/);
      expect((await api().get('/api/products').expect(200)).body.total).toBe(0);
    });

    it('импорт сохраняет валидные строки, нейтрализует формулы, обновляет по SKU', async () => {
      const res = await api().post('/api/products/import').attach('file', Buffer.from(csv), 'p.csv').expect(200);
      expect(res.body).toMatchObject({ created: 3, updated: 0 });
      const list = (await api().get('/api/products?sort=sku&order=asc').expect(200)).body.items;
      expect(list.map((i: { sku: string }) => i.sku)).toEqual(['C-1', 'C-2', 'C-5']);
      expect(list[0].purchasePrice).toBe('6.5');
      expect(list[1].name.startsWith("'=")).toBe(true);

      const again = await api().post('/api/products/import').attach('file', Buffer.from('sku,name,category,brand,model,purchase_price\nC-1,Новое имя,FILAMENT,Acme,PLA1,7\n'), 'p.csv').expect(200);
      expect(again.body).toMatchObject({ created: 0, updated: 1 });
      expect((await api().get('/api/products?q=Новое').expect(200)).body.total).toBe(1);
    });

    it('повторный импорт идемпотентен: без изменений — ничего не пишется, изменённая строка — обновляется', async () => {
      const file = ['sku,name,category,brand,model,purchase_price,currency', 'I-1,Один,PARTS,B,M,10,RUB', 'I-2,Два,PARTS,B,M,20,RUB'].join('\n');
      const first = (await api().post('/api/products/import').attach('file', Buffer.from(file), 'p.csv').expect(200)).body;
      expect(first).toMatchObject({ created: 2, updated: 0, unchanged: 0 });
      const second = (await api().post('/api/products/import').attach('file', Buffer.from(file), 'p.csv').expect(200)).body;
      expect(second).toMatchObject({ created: 0, updated: 0, unchanged: 2 });
      const changed = file.replace('I-2,Два,PARTS,B,M,20', 'I-2,Два,PARTS,B,M,25');
      expect((await api().post('/api/products/import').attach('file', Buffer.from(changed), 'p.csv').expect(200)).body).toMatchObject({ created: 0, updated: 1, unchanged: 1 });
      expect((await api().get('/api/products').expect(200)).body.total).toBe(2);
    });

    it('дубликат SKU внутри файла и значения вне схемы попадают в отчёт, а валидные строки сохраняются атомарно', async () => {
      const file = ['sku,name,category,brand,model,purchase_price,currency', 'A-1,Один,PARTS,B,M,10,RUB', 'A-1,Дубль,PARTS,B,M,11,RUB', 'bad sku,Имя,PARTS,B,M,12,RUB', 'A-2,Два,PARTS,B,M,13,RUB'].join('\n');
      const res = (await api().post('/api/products/import').attach('file', Buffer.from(file), 'p.csv').expect(200)).body;
      expect(res).toMatchObject({ created: 2 });
      expect(res.errors.map((e: { row: number }) => e.row).sort()).toEqual([3, 4]);
      expect((await api().get('/api/products').expect(200)).body.total).toBe(2);
    });

    it('экспорт CSV не содержит исполняемых формул', async () => {
      await api().post('/api/products/import').attach('file', Buffer.from(csv), 'p.csv').expect(200);
      const res = await api().get('/api/products/export.csv').expect(200);
      expect(res.headers['content-type']).toMatch(/text\/csv/);
      expect(res.text).toContain(`"'=HYPERLINK(""http://evil"")"`);
      expect(res.text.split('\r\n').some((l) => /,=HYPERLINK/.test(l))).toBe(false);
    });

    it('отклоняет: нет файла, нет колонок, не CSV, слишком большой файл', async () => {
      expect((await api().post('/api/products/import').expect(400)).body.error.code).toBe('FILE_REQUIRED');
      expect((await api().post('/api/products/import').attach('file', Buffer.from('a,b\n1,2\n'), 'x.csv').expect(400)).body.error.code).toBe('CSV_COLUMNS');
      expect((await api().post('/api/products/import').attach('file', Buffer.from([1, 2, 0, 3]), 'x.bin').expect(400)).body.error.code).toBe('CSV_INVALID');
      const big = Buffer.alloc(1_100_000, 'a');
      const res = await api().post('/api/products/import').attach('file', big, 'big.csv');
      expect(res.status).toBe(413);
    });
  });

  it('демо-данные: загрузка идемпотентна, удаляются только демо-записи', async () => {
    await api().post('/api/products').send(validProduct({ sku: 'REAL-1' })).expect(201);
    const first = await api().post('/api/demo/load').expect(200);
    expect(first.body.created).toBeGreaterThanOrEqual(12);
    expect((await api().post('/api/demo/load').expect(200)).body.created).toBe(0);
    const demo = await api().get('/api/products?demo=true&pageSize=100').expect(200);
    expect(demo.body.items.every((p: { isDemo: boolean; brand: string }) => p.isDemo && p.brand === 'DEMO')).toBe(true);
    await api().delete('/api/demo').expect(200);
    const left = await api().get('/api/products?pageSize=100').expect(200);
    expect(left.body.items.map((p: { sku: string }) => p.sku)).toEqual(['REAL-1']);
  });

  it('дашборд и сравнение', async () => {
    await api().post('/api/demo/load').expect(200);
    const dash = await api().get('/api/analytics/dashboard').expect(200);
    expect(dash.body.totals.products).toBeGreaterThanOrEqual(12);
    expect(dash.body.totals.demoProducts).toBe(dash.body.totals.products);
    expect(dash.body.byCategory).toHaveLength(4);
    expect(dash.body.attention.length).toBeGreaterThan(0);
    const list = (await api().get('/api/products?pageSize=3').expect(200)).body.items;
    const ids = list.map((i: { id: number }) => i.id).join(',');
    const cmp = await api().get(`/api/analytics/compare?ids=${ids}`).expect(200);
    expect(cmp.body).toHaveLength(3);
    await api().get('/api/analytics/compare?ids=1').expect(400);
  });

  it('Swagger-документация доступна', async () => {
    const res = await api().get('/api/docs-json').expect(200);
    expect(Object.keys(res.body.paths)).toEqual(expect.arrayContaining(['/api/products', '/api/ai/analyze']));
  });
});
