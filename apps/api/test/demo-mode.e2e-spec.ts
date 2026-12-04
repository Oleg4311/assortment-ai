import request from 'supertest';
import { createTestApp, resetDbDirect, startFakeOpenAi, validCompletion } from './helpers';

describe('Публичный деморежим (APP_MODE=demo)', () => {
  it('только чтение демо-данных, без изменений, входа, платного AI и секретов', async () => {
    const fake = await startFakeOpenAi();
    fake.handler = (_n, body) => ({ json: validCompletion(body) });
    // деморежим не стартует на базе с данными владельца: сначала очищаем базу
    await resetDbDirect();
    // даже при заданных ключах деморежим не должен обращаться к платному API
    const app = await createTestApp({ APP_MODE: 'demo', OPENAI_API_KEY: 'sk-secret-must-not-leak', OPENAI_BASE_URL: fake.url, ADMIN_PASSWORD: 'demo-should-not-matter-1' });
    try {
      const { DemoService } = await import('../src/demo/demo.service');
      await app.get(DemoService).load();
      const raw = () => request(app.getHttpServer());

      const me = (await raw().get('/api/auth/me').expect(200)).body;
      expect(me).toMatchObject({ mode: 'demo', readOnly: true, authenticated: false, csrfToken: null });

      // чтение — доступно и содержит только демо-данные
      const list = (await raw().get('/api/products?pageSize=100').expect(200)).body;
      expect(list.total).toBeGreaterThanOrEqual(12);
      expect(list.items.every((p: { isDemo: boolean }) => p.isDemo)).toBe(true);
      await raw().get('/api/analytics/dashboard').expect(200);

      // любые изменения запрещены
      const id = list.items[0].id;
      const blocked = [
        raw().post('/api/products').send({}),
        raw().patch(`/api/products/${id}`).send({ name: 'hacked' }),
        raw().delete(`/api/products/${id}`),
        raw().post('/api/products/import').attach('file', Buffer.from('sku\n1\n'), 'a.csv'),
        raw().post('/api/market/price-list').attach('file', Buffer.from('sku\n1\n'), 'a.csv'),
        raw().post(`/api/products/${id}/observations`).send({}),
        raw().post('/api/market/fx/sync'),
        raw().put('/api/market/fx/manual').send({ currency: 'USD', rate: '1' }),
        raw().post('/api/demo/load'),
        raw().delete('/api/demo'),
        raw().post('/api/auth/login').send({ username: 'admin', password: 'demo-should-not-matter-1' }),
      ];
      for (const r of blocked) expect((await r).status).toBe(403);
      expect((await raw().post('/api/ai/analyze').send({ productIds: [id] })).body.error.code).toBe('DEMO_READ_ONLY');
      expect(fake.requests).toHaveLength(0);
      expect((await raw().get(`/api/products/${id}`).expect(200)).body.name).not.toBe('hacked');

      // статус AI: отключён, ключ не раскрывается; пример анализа сохранён заранее и помечен
      const status = (await raw().get('/api/ai/status').expect(200)).body;
      expect(status).toMatchObject({ demo: true, configured: false });
      expect(JSON.stringify(status)).not.toContain('sk-secret');
      const runs = (await raw().get('/api/ai/runs').expect(200)).body;
      expect(runs).toHaveLength(1);
      expect(runs[0].model).toBe('demo-sample');
      const run = (await raw().get(`/api/ai/runs/${runs[0].id}`).expect(200)).body;
      expect(run.result.summary).toMatch(/ДЕМОНСТРАЦИОННЫЙ ПРИМЕР/);
      expect(run.result.items.length).toBe(2);
      expect(JSON.stringify(run)).not.toContain('sk-secret');
    } finally {
      await app.close();
      await fake.close();
    }
  });
});
