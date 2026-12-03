import request from 'supertest';
import { createTestApp, resetDb } from './helpers';

describe('Пароль владельца не настроен', () => {
  it('закрытые маршруты возвращают 503 AUTH_NOT_CONFIGURED, вход невозможен, health работает', async () => {
    const app = await createTestApp({ ADMIN_PASSWORD: '' });
    try {
      await resetDb(app);
      const raw = () => request(app.getHttpServer());
      await raw().get('/api/health').expect(200);
      expect((await raw().get('/api/products').expect(503)).body.error.code).toBe('AUTH_NOT_CONFIGURED');
      expect((await raw().post('/api/products').send({}).expect(503)).body.error.code).toBe('AUTH_NOT_CONFIGURED');
      expect((await raw().post('/api/auth/login').send({ username: 'admin', password: 'anything-123456' }).expect(503)).body.error.code).toBe('AUTH_NOT_CONFIGURED');
      expect((await raw().get('/api/auth/me').expect(200)).body.configured).toBe(false);
    } finally {
      await app.close();
    }
  });
});
