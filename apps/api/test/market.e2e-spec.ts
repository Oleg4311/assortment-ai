import { INestApplication } from '@nestjs/common';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createTestApp, resetDb, validProduct, authedApi, type ApiClient } from './helpers';

const CBR_XML = `<?xml version="1.0" encoding="windows-1251"?><ValCurs Date="02.12.2026" name="x">
<Valute ID="1"><CharCode>USD</CharCode><Nominal>1</Nominal><Value>80,5000</Value></Valute>
<Valute ID="2"><CharCode>CNY</CharCode><Nominal>10</Nominal><Value>110,0000</Value></Valute></ValCurs>`;

let cbrServer: http.Server;
let cbrBehavior: 'ok' | 'down' | 'primaryDown' = 'ok';

beforeAll(async () => {
  cbrServer = http.createServer((req, res) => {
    if (cbrBehavior === 'down') {
      res.writeHead(503).end('down');
      return;
    }
    if (cbrBehavior === 'primaryDown' && req.url?.startsWith('/primary')) {
      res.writeHead(503).end('down');
      return;
    }
    if (req.url?.startsWith('/primary')) {
      res.writeHead(200, { 'content-type': 'application/xml; charset=windows-1251' }).end(CBR_XML);
    } else {
      res.writeHead(200, { 'content-type': 'application/json' }).end(
        JSON.stringify({ Date: '2026-12-02T11:30:00+03:00', Valute: { USD: { Nominal: 1, Value: 80.5 }, EUR: { Nominal: 1, Value: 91 } } }),
      );
    }
  });
  await new Promise<void>((r) => cbrServer.listen(0, '127.0.0.1', r));
});
afterAll(async () => {
  cbrServer.closeAllConnections();
  await new Promise<void>((r) => cbrServer.close(() => r()));
});

describe('Рыночные данные (API)', () => {
  let app: INestApplication;
  let api: () => ApiClient;

  beforeAll(async () => {
    const base = `http://127.0.0.1:${(cbrServer.address() as AddressInfo).port}`;
    app = await createTestApp({ CBR_URL: `${base}/primary`, CBR_FALLBACK_URL: `${base}/fallback` });
    api = await authedApi(app);
  });
  afterAll(async () => app.close());
  beforeEach(async () => {
    cbrBehavior = 'ok';
    await resetDb(app);
  });

  it('реестр источников: активные и запланированные честно разделены', async () => {
    const res = await api().get('/api/market/sources').expect(200);
    const byId = Object.fromEntries(res.body.map((s: { id: string; status: string }) => [s.id, s.status]));
    expect(byId['cbr-fx']).toBe('active');
    expect(byId['marketplace-api']).toBe('planned');
  });

  it('синхронизация курсов ЦБ РФ: сохраняет значение, дату и источник', async () => {
    const res = await api().post('/api/market/fx/sync').expect(200);
    expect(res.body).toMatchObject({ date: '2026-12-02', source: 'ЦБ РФ (cbr.ru)' });
    const rates = (await api().get('/api/market/fx').expect(200)).body;
    expect(rates.find((r: { currency: string }) => r.currency === 'USD')).toMatchObject({ rate: '80.5', rateDate: '2026-12-02' });
    expect(rates.find((r: { currency: string }) => r.currency === 'CNY').rate).toBe('11');
    // повторная загрузка не плодит дубликаты
    await api().post('/api/market/fx/sync').expect(200);
    expect((await api().get('/api/market/fx/USD/history').expect(200)).body).toHaveLength(1);
  });

  it('основной источник недоступен — берётся резервное зеркало', async () => {
    cbrBehavior = 'primaryDown';
    const res = await api().post('/api/market/fx/sync').expect(200);
    expect(res.body.source).toBe('ЦБ РФ (зеркало cbr-xml-daily.ru)');
    expect(res.body.rates.EUR).toBe('91.00000000');
  });

  it('оба источника недоступны — понятная ошибка 502, данные не портятся', async () => {
    cbrBehavior = 'down';
    const res = await api().post('/api/market/fx/sync').expect(502);
    expect(res.body.error.code).toBe('FX_SOURCE_UNAVAILABLE');
    expect(res.body.error.details).toHaveLength(2);
    expect((await api().get('/api/market/fx').expect(200)).body).toEqual([]);
  });

  it('ручной курс помечается источником «Ручной ввод» и валидируется', async () => {
    const res = await api().put('/api/market/fx/manual').send({ currency: 'CNY', rate: '11,2' }).expect(200);
    expect(res.body).toMatchObject({ currency: 'CNY', rate: '11.2', source: 'Ручной ввод' });
    await api().put('/api/market/fx/manual').send({ currency: 'RUB', rate: '1' }).expect(400);
    await api().put('/api/market/fx/manual').send({ currency: 'USD', rate: '-3' }).expect(400);
    await api().put('/api/market/fx/manual').send({ currency: 'USD', rate: '3', rateDate: '2999-01-01' }).expect(400);
  });

  describe('наблюдения цен', () => {
    let productId: number;
    beforeEach(async () => {
      await api().put('/api/market/fx/manual').send({ currency: 'USD', rate: '80' }).expect(200);
      productId = (await api().post('/api/products').send(validProduct({ sellPrice: '1000', purchasePrice: '5', currency: 'RUB', dutyPct: '0', logisticsCost: '0', commissionPct: '0', taxPct: '0', adCost: '0', otherCost: '0' })).expect(201)).body.id;
    });
    const obs = (over: Record<string, unknown> = {}) => ({
      kind: 'COMPETITOR_PRICE',
      sourceName: 'Магазин А',
      sourceUrl: 'https://shop.example/item/1',
      price: '1200',
      currency: 'RUB',
      observedAt: '2026-10-01',
      verified: true,
      ...over,
    });

    it('сохраняет ссылку, дату, валюту и исходное значение', async () => {
      const res = await api().post(`/api/products/${productId}/observations`).send(obs({ rawValue: '1 200 руб.' })).expect(201);
      expect(res.body).toMatchObject({ sourceUrl: 'https://shop.example/item/1', observedAt: '2026-10-01', currency: 'RUB', rawValue: '1 200 руб.', verified: true });
    });

    it('происхождение ручного ввода сохраняется, дубликат наблюдения — 409', async () => {
      const first = await api().post(`/api/products/${productId}/observations`).send(obs({ sourceName: 'Дубль', price: '777' })).expect(201);
      expect(first.body).toMatchObject({ origin: 'MANUAL', verified: true });
      const dup = await api().post(`/api/products/${productId}/observations`).send(obs({ sourceName: 'Дубль', price: '777' })).expect(409);
      expect(dup.body.error.code).toBe('CONFLICT');
      await api().post(`/api/products/${productId}/observations`).send(obs({ observedAt: '2026-02-30' })).expect(400);
    });

    it('валидация: ссылка обязательна и только http(s), дата не в будущем, цена > 0', async () => {
      const post = (o: Record<string, unknown>) => api().post(`/api/products/${productId}/observations`).send(o);
      await post(obs({ sourceUrl: 'не ссылка' })).expect(400);
      await post(obs({ sourceUrl: 'javascript:alert(1)' })).expect(400);
      await post(obs({ observedAt: '2999-01-01' })).expect(400);
      await post(obs({ price: '0' })).expect(400);
      await api().post('/api/products/9999/observations').send(obs()).expect(404);
    });

    it('сравнение: только проверенные предложения, пересчёт валюты, позиция своей цены', async () => {
      const post = (o: Record<string, unknown>) => api().post(`/api/products/${productId}/observations`).send(o).expect(201);
      await post(obs({ sourceName: 'А', price: '1200' }));
      await post(obs({ sourceName: 'Б', price: '10', currency: 'USD' })); // 800 ₽
      await post(obs({ sourceName: 'В', price: '1', verified: false }));
      const res = (await api().get(`/api/products/${productId}/market`).expect(200)).body;
      expect(res.competitors.offers.map((o: { priceRub: string }) => o.priceRub)).toEqual(['800.00', '1200.00']);
      expect(res.competitors).toMatchObject({ min: '800.00', median: '1000.00', max: '1200.00', ownVsMedianPct: '0.00', ownVsMinPct: '25.00', unverifiedCount: 1 });
    });

    it('отслеживает изменения цены между сохранёнными наблюдениями', async () => {
      const post = (o: Record<string, unknown>) => api().post(`/api/products/${productId}/observations`).send(o).expect(201);
      await post(obs({ price: '1000', observedAt: '2026-09-01' }));
      await post(obs({ price: '1100', observedAt: '2026-10-01' }));
      const res = (await api().get(`/api/products/${productId}/market`).expect(200)).body;
      expect(res.priceChanges).toHaveLength(1);
      expect(res.priceChanges[0]).toMatchObject({ deltaPct: '10.00', from: { price: '1000' }, to: { price: '1100' } });
      expect(res.series[0].points).toHaveLength(2);
    });

    it('без наблюдений рыночные показатели неизвестны', async () => {
      const res = (await api().get(`/api/products/${productId}/market`).expect(200)).body;
      expect(res.competitors.median).toBeNull();
      expect(res.competitors.ownVsMedianPct).toBeNull();
      expect(res.latestSupplierPrice).toBeNull();
    });

    it('удаление наблюдения', async () => {
      const { body } = await api().post(`/api/products/${productId}/observations`).send(obs()).expect(201);
      await api().delete(`/api/products/${productId}/observations/${body.id}`).expect(204);
      await api().delete(`/api/products/${productId}/observations/${body.id}`).expect(404);
    });
  });

  describe('прайс-лист поставщика (CSV)', () => {
    beforeEach(async () => {
      await api().post('/api/products').send(validProduct({ sku: 'S-1' })).expect(201);
    });
    const csv = [
      'sku,price,currency,source_url,observed_at,supplier',
      'S-1,"95,5",USD,https://supplier.example/price.pdf,2026-11-01,Поставщик 1',
      'S-1,100,usd,https://supplier.example/price.pdf,2026-11-20,Поставщик 1',
      'UNKNOWN,1,USD,https://supplier.example/x,2026-11-01,',
      'S-1,0,USD,https://supplier.example/x,2026-11-01,',
      'S-1,5,USD,ftp://x,2026-11-01,',
      'S-1,5,USD,https://supplier.example/x,2999-01-01,',
    ].join('\n');

    it('dryRun, затем импорт и фиксация изменения цены поставщика', async () => {
      const dry = await api().post('/api/market/price-list?dryRun=true').attach('file', Buffer.from(csv), 'price.csv').expect(200);
      expect(dry.body).toMatchObject({ accepted: 2, imported: 0, totalRows: 6 });
      expect(dry.body.errors).toHaveLength(3);
      expect(dry.body.warnings[0].message).toMatch(/не найден/);
      const res = await api().post('/api/market/price-list').attach('file', Buffer.from(csv), 'price.csv').expect(200);
      expect(res.body.imported).toBe(2);
      const id = (await api().get('/api/products?q=S-1').expect(200)).body.items[0].id;
      const market = (await api().get(`/api/products/${id}/market`).expect(200)).body;
      expect(market.latestSupplierPrice).toMatchObject({ price: '100', currency: 'USD', observedAt: '2026-11-20' });
      expect(market.priceChanges[0]).toMatchObject({ kind: 'SUPPLIER_PRICE', from: { price: '95.5' }, to: { price: '100' } });
    });

    it('повторная загрузка того же прайс-листа не создаёт дубликатов; прайс-лист не помечается «проверенным»', async () => {
      const one = ['sku,price,currency,source_url,observed_at,supplier', 'S-1,50,USD,https://supplier.example/p.pdf,2026-11-01,Поставщик 1'].join('\n');
      const first = await api().post('/api/market/price-list').attach('file', Buffer.from(one), 'p.csv').expect(200);
      expect(first.body).toMatchObject({ imported: 1, duplicates: 0 });
      const again = await api().post('/api/market/price-list').attach('file', Buffer.from(one), 'p.csv').expect(200);
      expect(again.body).toMatchObject({ imported: 0, duplicates: 1 });
      const doubled = [one, 'S-1,50,USD,https://supplier.example/p.pdf,2026-11-01,Поставщик 1'].join('\n');
      expect((await api().post('/api/market/price-list').attach('file', Buffer.from(doubled), 'p.csv').expect(200)).body.imported).toBe(0);
      const id = (await api().get('/api/products?q=S-1').expect(200)).body.items[0].id;
      const obs = (await api().get(`/api/products/${id}/observations`).expect(200)).body;
      expect(obs).toHaveLength(1);
      expect(obs[0]).toMatchObject({ origin: 'PRICE_LIST', verified: false });
    });

    it('несуществующие календарные даты отклоняются', async () => {
      const bad = ['sku,price,currency,source_url,observed_at', 'S-1,5,USD,https://supplier.example/x,2026-02-31', 'S-1,5,USD,https://supplier.example/x,2026-13-01', 'S-1,5,USD,https://supplier.example/x,0026-01-01'].join('\n');
      const res = await api().post('/api/market/price-list?dryRun=true').attach('file', Buffer.from(bad), 'p.csv').expect(200);
      expect(res.body.errors).toHaveLength(3);
      expect(res.body.accepted).toBe(0);
    });

    it('требует нужные колонки и файл', async () => {
      expect((await api().post('/api/market/price-list').expect(400)).body.error.code).toBe('FILE_REQUIRED');
      expect((await api().post('/api/market/price-list').attach('file', Buffer.from('sku,price\nS-1,1\n'), 'x.csv').expect(400)).body.error.code).toBe('CSV_COLUMNS');
    });
  });
});
