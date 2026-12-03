import { INestApplication } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { authedApi, createTestApp, resetDb, type ApiClient } from './helpers';

const dir = path.resolve(__dirname, '../../../data/real-case');

describe('Кейс на реальных товарах (data/real-case)', () => {
  let app: INestApplication;
  let api: () => ApiClient;

  beforeAll(async () => {
    app = await createTestApp();
    api = await authedApi(app);
    await resetDb(app);
  });
  afterAll(async () => app.close());

  it('файлы импортируются без ошибок; неизвестные расходы и цена продажи не превращаются в нули', async () => {
    const products = (await api().post('/api/products/import').attach('file', fs.readFileSync(path.join(dir, 'products.csv')), 'products.csv').expect(200)).body;
    expect(products.errors).toEqual([]);
    expect(products.created).toBe(3);
    const prices = (await api().post('/api/market/price-list').attach('file', fs.readFileSync(path.join(dir, 'price-list.csv')), 'price-list.csv').expect(200)).body;
    expect(prices.errors).toEqual([]);
    expect(prices.imported).toBe(3);
    await api().put('/api/market/fx/manual').send({ currency: 'USD', rate: '83' }).expect(200);
    const id = (await api().get('/api/products?q=REAL-ENDER').expect(200)).body.items[0].id;
    const p = (await api().get(`/api/products/${id}`).expect(200)).body;
    expect(p.isDemo).toBe(false);
    expect(p.sellPrice).toBeNull();
    expect(p.logisticsCost).toBeNull();
    expect(p.economics).toMatchObject({ approximate: true, contributionPerUnit: null, marginPct: null });
    const obs = (await api().get(`/api/products/${id}/observations`).expect(200)).body;
    expect(obs[0]).toMatchObject({ origin: 'PRICE_LIST', verified: false, observedAt: '2026-12-03' });
    expect(obs[0].sourceUrl).toMatch(/^https:\/\/store\.creality\.com\//);
  });
});
