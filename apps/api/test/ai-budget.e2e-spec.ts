import request from 'supertest';
import { createTestApp, resetDb, startFakeOpenAi, validCompletion, validProduct } from './helpers';

describe('Суточный лимит обращений к модели', () => {
  it('после лимита новые запросы получают 429 AI_BUDGET_EXCEEDED, кэш по-прежнему работает', async () => {
    const fake = await startFakeOpenAi();
    fake.handler = (_n, body) => ({ json: validCompletion(body) });
    const app = await createTestApp({ OPENAI_API_KEY: 'k', OPENAI_BASE_URL: fake.url, AI_DAILY_RUN_LIMIT: '2', AI_RATE_LIMIT_PER_MIN: '1000' });
    try {
      await resetDb(app);
      const api = () => request(app.getHttpServer());
      const ids: number[] = [];
      for (const sku of ['B-1', 'B-2', 'B-3']) ids.push((await api().post('/api/products').send(validProduct({ sku })).expect(201)).body.id);
      await api().post('/api/ai/analyze').send({ productIds: [ids[0]] }).expect(200);
      await api().post('/api/ai/analyze').send({ productIds: [ids[1]] }).expect(200);
      const res = await api().post('/api/ai/analyze').send({ productIds: [ids[2]] }).expect(429);
      expect(res.body.error.code).toBe('AI_BUDGET_EXCEEDED');
      expect(fake.requests).toHaveLength(2);
      // повтор уже выполненного анализа — из кэша, лимит не затрагивается
      expect((await api().post('/api/ai/analyze').send({ productIds: [ids[0]] }).expect(200)).body.cached).toBe(true);
      expect((await api().get('/api/ai/status').expect(200)).body.dailyRunLimit).toBe(2);
    } finally {
      await app.close();
      await fake.close();
    }
  });
});
