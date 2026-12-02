import request from 'supertest';
import { createTestApp, resetDb, startFakeOpenAi, validCompletion, validProduct } from './helpers';

describe('Ограничение частоты AI-запросов', () => {
  it('после лимита — 429 в едином формате, до обращения к OpenAI', async () => {
    const fake = await startFakeOpenAi();
    fake.handler = (_n, body) => ({ json: validCompletion(body) });
    const app = await createTestApp({ OPENAI_API_KEY: 'k', OPENAI_BASE_URL: fake.url, AI_RATE_LIMIT_PER_MIN: '2' });
    try {
      await resetDb(app);
      const api = () => request(app.getHttpServer());
      const id = (await api().post('/api/products').send(validProduct()).expect(201)).body.id;
      await api().post('/api/ai/analyze').send({ productIds: [id] }).expect(200);
      await api().post('/api/ai/analyze').send({ productIds: [id] }).expect(200);
      const res = await api().post('/api/ai/analyze').send({ productIds: [id] }).expect(429);
      expect(res.body.error.code).toBe('RATE_LIMITED');
      expect(fake.requests).toHaveLength(1);
    } finally {
      await app.close();
      await fake.close();
    }
  });
});
