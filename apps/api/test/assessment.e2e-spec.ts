import { INestApplication } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { authedApi, createTestApp, resetDb, startFakeOpenAi, validCompletion, validProduct, type ApiClient, type FakeOpenAi } from './helpers';

const data = path.resolve(__dirname, '../../../data/real-case');
const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

describe('Оценка перспективности и подтверждение источников (API)', () => {
  let app: INestApplication;
  let fake: FakeOpenAi;
  let api: () => ApiClient;

  beforeAll(async () => {
    fake = await startFakeOpenAi();
    fake.handler = (_n, body) => ({ json: validCompletion(body) });
    app = await createTestApp({ OPENAI_API_KEY: 'k', OPENAI_BASE_URL: fake.url, AI_RATE_LIMIT_PER_MIN: '1000' });
    api = await authedApi(app);
  });
  afterAll(async () => {
    await app.close();
    await fake.close();
  });
  beforeEach(async () => {
    await resetDb(app);
    await api().put('/api/market/fx/manual').send({ currency: 'USD', rate: '80' }).expect(200);
  });

  it('реальный кейс: непроверенные цены дают только ориентир; после подтверждения по ссылке участвуют в выводе', async () => {
    await api().post('/api/products/import').attach('file', fs.readFileSync(path.join(data, 'products.csv')), 'products.csv').expect(200);
    const comp = (await api().post('/api/market/price-list').attach('file', fs.readFileSync(path.join(data, 'competitors.csv')), 'competitors.csv').expect(200)).body;
    expect(comp).toMatchObject({ imported: 2, errors: [] });
    const id = (await api().get('/api/products?q=REAL-ENDER').expect(200)).body.items[0].id;

    const before = (await api().get(`/api/analytics/assessments/${id}`).expect(200)).body;
    expect(before.verdict).toBe('INSUFFICIENT_DATA');
    expect(before.atMarketPrice.basis).toBe('unverified');
    expect(before.factors.find((f: { key: string }) => f.key === 'demand').kind).toBe('unknown');

    const obs = (await api().get(`/api/products/${id}/observations`).expect(200)).body;
    expect(obs.every((o: { verified: boolean; verifiedAt: string | null }) => !o.verified && o.verifiedAt === null)).toBe(true);
    const kns = obs.find((o: { sourceName: string }) => o.sourceName.startsWith('KNS'));
    const confirmed = (await api().patch(`/api/products/${id}/observations/${kns.id}`).send({ verified: true }).expect(200)).body;
    expect(confirmed.verifiedAt).toBeTruthy();

    const after = (await api().get(`/api/analytics/assessments/${id}`).expect(200)).body;
    expect(after.verdict).toBe('NEEDS_DATA'); // расходы неизвестны — перспективность не подтверждается
    expect(after.atMarketPrice).toMatchObject({ basis: 'verified', priceRub: '17673.00', approximate: true });
    expect(after.factors.find((f: { key: string }) => f.key === 'market').kind).toBe('fact');
    await api().patch(`/api/products/${id}/observations/${kns.id}`).send({ verified: false }).expect(200);
    expect((await api().get(`/api/analytics/assessments/${id}`).expect(200)).body.verdict).toBe('INSUFFICIENT_DATA');
  });

  it('сводка по ассортименту отсортирована: кандидаты первыми; блокирующий вывод запрещает «тестовую закупку» модели', async () => {
    const rub = { currency: 'RUB', purchasePrice: '1000', logisticsCost: '0', dutyPct: '0', commissionPct: '0', adCost: '0', taxPct: '0', otherCost: '0' };
    const good = (await api().post('/api/products').send(validProduct({ ...rub, sku: 'GOOD', sellPrice: '2000' })).expect(201)).body.id;
    const bad = (await api().post('/api/products').send(validProduct({ ...rub, sku: 'BAD', sellPrice: '1050' })).expect(201)).body.id;
    for (const [i, price] of ['1950', '2050'].entries()) {
      await api().post(`/api/products/${good}/observations`).send({ kind: 'COMPETITOR_PRICE', sourceName: `S${i}`, sourceUrl: 'https://shop.example/x', price, currency: 'RUB', observedAt: yesterday, verified: true }).expect(201);
    }
    const overview = (await api().get('/api/analytics/assessments').expect(200)).body;
    expect(overview.items.map((i: { sku: string }) => i.sku)).toEqual(['GOOD', 'BAD']);
    expect(overview.counts).toMatchObject({ CANDIDATE: 1, LOW_PROMISE: 1 });
    expect(overview.truncated).toBe(false);
    expect((await api().get(`/api/analytics/assessments?ids=${bad}`).expect(200)).body.items).toHaveLength(1);
    await api().get('/api/analytics/assessments/999999').expect(404);

    const run = (await api().post('/api/ai/analyze').send({ productIds: [bad] }).expect(200)).body;
    expect(run.input.facts[`p${bad}.assessment`]).toMatch(/^LOW_PROMISE/);
    expect(run.input.facts[`p${bad}.demand`]).toMatch(/неизвестен/);
    expect(run.result.items[0].verdict).toBe('STUDY');
    expect(run.result.guards.join(' ')).toMatch(/правила оценки запрещают/);
  });

  it('демонстрационную запись нельзя объявить проверенной; чужое наблюдение — 404', async () => {
    await api().post('/api/demo/load').expect(200);
    const id = (await api().get('/api/products?q=DEMO-FDM-100').expect(200)).body.items[0].id;
    const obs = (await api().get(`/api/products/${id}/observations`).expect(200)).body[0];
    expect((await api().patch(`/api/products/${id}/observations/${obs.id}`).send({ verified: true }).expect(400)).body.error.code).toBe('DEMO_OBSERVATION');
    await api().patch(`/api/products/${id}/observations/999999`).send({ verified: true }).expect(404);
  });
});
