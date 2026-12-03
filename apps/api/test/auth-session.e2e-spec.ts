import request from 'supertest';
import { createTestApp, resetDb, TEST_PASSWORD } from './helpers';

describe('Сессии: простой, блокировка перебора, настройка', () => {
  it('сессия истекает по неактивности; перебор пароля блокирует вход', async () => {
    const app = await createTestApp({ SESSION_IDLE_MINUTES: '0.01', LOGIN_MAX_FAILURES: '3', LOGIN_LOCK_MINUTES: '5' });
    try {
      await resetDb(app);
      const raw = () => request(app.getHttpServer());
      const login = await raw().post('/api/auth/login').send({ username: 'admin', password: TEST_PASSWORD }).expect(200);
      const cookie = (login.headers['set-cookie'] as unknown as string[])[0].split(';')[0];
      await raw().get('/api/products').set('Cookie', cookie).expect(200);
      await new Promise((r) => setTimeout(r, 900)); // простой дольше 0,6 с
      await raw().get('/api/products').set('Cookie', cookie).expect(401);

      for (let i = 0; i < 3; i++) await raw().post('/api/auth/login').send({ username: 'admin', password: `wrong-password-${i}` }).expect(401);
      // после серии неудач блокируется и верный пароль
      const locked = await raw().post('/api/auth/login').send({ username: 'admin', password: TEST_PASSWORD }).expect(429);
      expect(locked.body.error.code).toBe('LOGIN_LOCKED');
      expect(locked.headers['set-cookie']).toBeUndefined();
    } finally {
      await app.close();
    }
  });
});
