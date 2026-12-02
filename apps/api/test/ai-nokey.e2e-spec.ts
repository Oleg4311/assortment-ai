import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp, resetDb, validProduct } from './helpers';

describe('AI без ключа и ограничение частоты', () => {
  it('без OPENAI_API_KEY: статус с инструкцией, анализ — 503, остальное работает', async () => {
    const saved = process.env.OPENAI_API_KEY;
    delete process.env.OPENAI_API_KEY;
    const app: INestApplication = await createTestApp();
    try {
      await resetDb(app);
      const api = () => request(app.getHttpServer());
      const st = (await api().get('/api/ai/status').expect(200)).body;
      expect(st.configured).toBe(false);
      expect(st.message).toMatch(/OPENAI_API_KEY/);
      const id = (await api().post('/api/products').send(validProduct()).expect(201)).body.id;
      const res = await api().post('/api/ai/analyze').send({ productIds: [id] }).expect(503);
      expect(res.body.error.code).toBe('AI_NOT_CONFIGURED');
      expect((await api().get('/api/ai/runs').expect(200)).body).toEqual([]); // нет записи о несостоявшемся вызове
      await api().get('/api/products').expect(200);
    } finally {
      await app.close();
      if (saved) process.env.OPENAI_API_KEY = saved;
    }
  });
});
