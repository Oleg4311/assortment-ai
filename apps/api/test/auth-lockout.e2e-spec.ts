import request from 'supertest';
import { createTestApp, resetDb, TEST_PASSWORD } from './helpers';

describe('Блокировка входа не позволяет постороннему закрыть доступ владельцу', () => {
  it('неудачи с одного адреса блокируют только его', async () => {
    const app = await createTestApp({ TRUST_PROXY: '1', LOGIN_MAX_FAILURES: '3', LOGIN_RATE_LIMIT_PER_MIN: '1000' });
    try {
      await resetDb(app);
      const login = (ip: string, password: string) => request(app.getHttpServer()).post('/api/auth/login').set('x-forwarded-for', ip).send({ username: 'admin', password });
      for (let i = 0; i < 3; i++) await login('198.51.100.7', `wrong-password-${i}`).expect(401);
      expect((await login('198.51.100.7', TEST_PASSWORD).expect(429)).body.error.code).toBe('LOGIN_LOCKED');
      await login('203.0.113.5', TEST_PASSWORD).expect(200);
    } finally {
      await app.close();
    }
  });
});
