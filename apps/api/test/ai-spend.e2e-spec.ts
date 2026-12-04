import { authedApi, createTestApp, resetDb, startFakeOpenAi, validProduct } from './helpers';

describe('Суточный лимит учитывает фактические обращения к провайдеру, включая повторы и неудачи', () => {
  it('повторы после 5xx расходуют лимит и записываются в историю', async () => {
    const fake = await startFakeOpenAi();
    fake.handler = () => ({ status: 500, json: {} });
    const app = await createTestApp({ OPENAI_API_KEY: 'k', OPENAI_BASE_URL: fake.url, AI_DAILY_RUN_LIMIT: '3', AI_MAX_RETRIES: '2', AI_RETRY_BASE_MS: '1', AI_RATE_LIMIT_PER_MIN: '1000' });
    try {
      await resetDb(app);
      const api = await authedApi(app);
      const id = (await api().post('/api/products').send(validProduct()).expect(201)).body.id;
      await api().post('/api/ai/analyze').send({ productIds: [id] }).expect(502);
      expect(fake.requests).toHaveLength(3);
      expect((await api().get('/api/ai/runs').expect(200)).body[0].attempts).toBe(3);
      const res = await api().post('/api/ai/analyze').send({ productIds: [id] }).expect(429);
      expect(res.body.error.code).toBe('AI_BUDGET_EXCEEDED');
      expect(fake.requests).toHaveLength(3);
    } finally {
      await app.close();
      await fake.close();
    }
  });
});
