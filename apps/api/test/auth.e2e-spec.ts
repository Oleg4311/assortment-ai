import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { authedApi, createTestApp, resetDb, startFakeOpenAi, validCompletion, validProduct, TEST_PASSWORD, type FakeOpenAi } from './helpers';

describe('Авторизация владельца', () => {
  let app: INestApplication;
  let fake: FakeOpenAi;
  const raw = () => request(app.getHttpServer());

  beforeAll(async () => {
    fake = await startFakeOpenAi();
    fake.handler = (_n, body) => ({ json: validCompletion(body) });
    app = await createTestApp({ OPENAI_API_KEY: 'k', OPENAI_BASE_URL: fake.url, AI_RATE_LIMIT_PER_MIN: '1000' });
    await resetDb(app);
  });
  afterAll(async () => {
    await app.close();
    await fake.close();
  });

  it('health и состояние сессии доступны без входа; секреты не раскрываются', async () => {
    await raw().get('/api/health').expect(200);
    const me = (await raw().get('/api/auth/me').expect(200)).body;
    expect(me).toEqual({ mode: 'owner', authenticated: false, readOnly: false, configured: true, csrfToken: null });
  });

  it('без входа закрыты чтение коммерческих данных, история AI и источники', async () => {
    for (const path of ['/api/products', '/api/products/1', '/api/products/export.csv', '/api/analytics/dashboard', '/api/analytics/compare?ids=1,2', '/api/market/fx', '/api/market/sources', '/api/ai/status', '/api/ai/runs', '/api/ai/runs/1', '/api/products/1/market']) {
      const res = await raw().get(path);
      expect([path, res.status]).toEqual([path, 401]);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  it('без входа запрещены изменение, удаление, импорт, демо-загрузка и вызов LLM', async () => {
    const attempts: Array<[string, request.Test]> = [
      ['create', raw().post('/api/products').send(validProduct())],
      ['update', raw().patch('/api/products/1').send({ name: 'x' })],
      ['delete', raw().delete('/api/products/1')],
      ['import', raw().post('/api/products/import').attach('file', Buffer.from('sku\n1\n'), 'a.csv')],
      ['price-list', raw().post('/api/market/price-list').attach('file', Buffer.from('sku\n1\n'), 'a.csv')],
      ['observation', raw().post('/api/products/1/observations').send({})],
      ['fx-sync', raw().post('/api/market/fx/sync')],
      ['fx-manual', raw().put('/api/market/fx/manual').send({ currency: 'USD', rate: '1' })],
      ['demo-load', raw().post('/api/demo/load')],
      ['demo-delete', raw().delete('/api/demo')],
      ['ai', raw().post('/api/ai/analyze').send({ productIds: [1] })],
    ];
    for (const [name, req] of attempts) expect([name, (await req).status]).toEqual([name, 401]);
    expect(fake.requests).toHaveLength(0); // платный вызов не совершён
    const owner = await authedApi(app);
    expect((await owner().get('/api/products').expect(200)).body.total).toBe(0); // ничего не создано
  });

  it('вход: неверные данные — 401 без cookie; верные — httpOnly SameSite=Strict cookie', async () => {
    const bad = await raw().post('/api/auth/login').send({ username: 'admin', password: 'wrong-password-123' }).expect(401);
    expect(bad.headers['set-cookie']).toBeUndefined();
    expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');
    const good = await raw().post('/api/auth/login').send({ username: 'admin', password: TEST_PASSWORD }).expect(200);
    const cookie = (good.headers['set-cookie'] as unknown as string[])[0];
    expect(cookie).toMatch(/^sid=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
    expect(cookie).toMatch(/Path=\/api/);
    expect(good.body.csrfToken).toBeTruthy();
    expect(JSON.stringify(good.body)).not.toContain(TEST_PASSWORD);
  });

  it('CSRF: изменяющий запрос с cookie, но без токена или с чужим токеном/источником — 403', async () => {
    const agent = request.agent(app.getHttpServer());
    const login = await agent.post('/api/auth/login').send({ username: 'admin', password: TEST_PASSWORD }).expect(200);
    const csrf = login.body.csrfToken as string;
    expect((await agent.post('/api/products').send(validProduct()).expect(403)).body.error.code).toBe('CSRF_TOKEN');
    expect((await agent.post('/api/products').set('x-csrf-token', 'wrong').send(validProduct()).expect(403)).body.error.code).toBe('CSRF_TOKEN');
    const evil = await agent.post('/api/products').set('x-csrf-token', csrf).set('Origin', 'https://evil.example').send(validProduct()).expect(403);
    expect(evil.body.error.code).toBe('CSRF_ORIGIN');
    await agent.post('/api/products').set('x-csrf-token', csrf).set('Origin', 'http://localhost:5173').send(validProduct({ sku: 'CSRF-OK' })).expect(201);
    // чтение с cookie работает без токена
    await agent.get('/api/products').expect(200);
    // вход с чужого источника (login CSRF) отклоняется
    await raw().post('/api/auth/login').set('Origin', 'https://evil.example').send({ username: 'admin', password: TEST_PASSWORD }).expect(403);
  });

  it('выход завершает сессию на сервере: старый cookie больше не работает', async () => {
    const agent = request.agent(app.getHttpServer());
    const login = await agent.post('/api/auth/login').send({ username: 'admin', password: TEST_PASSWORD }).expect(200);
    const cookie = (login.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
    await agent.post('/api/auth/logout').set('x-csrf-token', login.body.csrfToken).expect(204);
    await raw().get('/api/products').set('Cookie', cookie).expect(401);
    expect((await raw().get('/api/auth/me').set('Cookie', cookie).expect(200)).body.authenticated).toBe(false);
  });

  it('в БД хранится только хэш токена сессии', async () => {
    const { PrismaService } = await import('../src/prisma/prisma.service');
    const login = await raw().post('/api/auth/login').send({ username: 'admin', password: TEST_PASSWORD }).expect(200);
    const token = (login.headers['set-cookie'] as unknown as string[])[0].split(';')[0].replace('sid=', '');
    const rows = await app.get(PrismaService).session.findMany();
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.some((r) => r.id === token)).toBe(false);
    expect(rows.every((r) => /^[0-9a-f]{64}$/.test(r.id))).toBe(true);
  });

  it('поддельные и мусорные cookie не дают доступа', async () => {
    await raw().get('/api/products').set('Cookie', 'sid=forged').expect(401);
    await raw().get('/api/products').set('Cookie', 'sid=%E0%A4%A').expect(401);
    await raw().get('/api/products').set('Cookie', `sid=${'a'.repeat(500)}`).expect(401);
  });

  it('вызов LLM для вошедшего владельца работает', async () => {
    const owner = await authedApi(app);
    const id = (await owner().post('/api/products').send(validProduct({ sku: 'AUTH-AI' })).expect(201)).body.id;
    await owner().post('/api/ai/analyze').send({ productIds: [id] }).expect(200);
    expect(fake.requests).toHaveLength(1);
  });
});
