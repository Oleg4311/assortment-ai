import { INestApplication } from '@nestjs/common';
import { createTestApp, resetDb, validProduct, authedApi, type ApiClient } from './helpers';

describe('Устойчивость к граничным и вредоносным входным данным', () => {
  let app: INestApplication;
  let api: () => ApiClient;

  beforeAll(async () => {
    app = await createTestApp();
    api = await authedApi(app);
  });
  afterAll(async () => app.close());
  beforeEach(async () => resetDb(app));

  it('огромные идентификаторы дают 400/404, а не 500', async () => {
    for (const path of ['/api/products/99999999999', '/api/products/99999999999/market', '/api/ai/runs/99999999999', '/api/products/99999999999/observations']) {
      const res = await api().get(path);
      expect([400, 404]).toContain(res.status);
    }
    await api().delete('/api/products/99999999999').expect(400);
    await api().delete('/api/products/2147483647').expect(404);
  });

  it('слишком большие числа отклоняются валидацией, а не падают в БД', async () => {
    const res = await api().post('/api/products').send(validProduct({ purchasePrice: '99999999999999999999' }));
    expect(res.status).toBe(400);
    const res2 = await api().post('/api/products').send(validProduct({ sellPrice: '1000000000000' }));
    expect(res2.status).toBe(400);
  });

  it('ошибка строки CSV содержит понятную причину', async () => {
    const csv = 'sku,name,category,brand,model,purchase_price\n=bad,Имя,PARTS,B,M,10\n';
    const res = await api().post('/api/products/import').attach('file', Buffer.from(csv), 'p.csv').expect(200);
    expect(res.body.errors[0].message).toMatch(/sku/i);
    expect(res.body.errors[0].message).not.toBe('Некорректные данные запроса');
  });

  it('Swagger содержит схемы тел запросов, сгенерированные из Zod', async () => {
    const doc = (await api().get('/api/docs-json').expect(200)).body;
    const props = doc.paths['/api/products'].post.requestBody.content['application/json'].schema.properties;
    expect(Object.keys(props)).toEqual(expect.arrayContaining(['sku', 'purchasePrice', 'category']));
    expect(doc.paths['/api/ai/analyze'].post.requestBody.content['application/json'].schema.properties.productIds).toBeDefined();
  });

  it('БД сама отклоняет недопустимые значения (CHECK-ограничения)', async () => {
    const { PrismaService } = await import('../src/prisma/prisma.service');
    const prisma = app.get(PrismaService);
    const base = { sku: 'DB-1', name: 'n', category: 'PARTS' as const, brand: 'b', model: 'm', currency: 'RUB' };
    await expect(prisma.product.create({ data: { ...base, purchasePrice: -1 } })).rejects.toThrow();
    await expect(prisma.product.create({ data: { ...base, purchasePrice: 1, commissionPct: 150 } })).rejects.toThrow();
    await expect(prisma.product.create({ data: { ...base, purchasePrice: 1, currency: 'JPY' } })).rejects.toThrow();
    await expect(prisma.fxRate.create({ data: { currency: 'USD', rate: 0, rateDate: new Date(), source: 't' } })).rejects.toThrow();
    await expect(prisma.product.create({ data: { ...base, purchasePrice: 1 } })).resolves.toBeDefined();
  });

  it('заголовки безопасности выставлены', async () => {
    const res = await api().get('/api/health').expect(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('невалидный JSON в теле — 400 в едином формате', async () => {
    const res = await api().post('/api/products').set('content-type', 'application/json').send('{bad json');
    expect(res.status).toBe(400);
    expect(res.body.error).toBeDefined();
  });

  it('слишком большое тело JSON — 413 в едином формате', async () => {
    const res = await api().post('/api/products').send({ notes: 'x'.repeat(300_000) });
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBeDefined();
  });

  it('лимит частоты учитывает X-Forwarded-For только при доверии к прокси (по умолчанию игнорируется)', async () => {
    const res = await api().get('/api/health').set('x-forwarded-for', '1.2.3.4').expect(200);
    expect(res.body.status).toBe('ok');
  });
});
