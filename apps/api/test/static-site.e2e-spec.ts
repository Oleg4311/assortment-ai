import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { createTestApp } from './helpers';

describe('Однопроцессное развёртывание: API раздаёт интерфейс', () => {
  it('SPA с CSP, глубокие ссылки, API не перехватывается', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'static-'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><div id="root"></div>');
    fs.writeFileSync(path.join(dir, 'theme-init.js'), '1;');
    const app = await createTestApp({ STATIC_DIR: dir });
    try {
      const raw = () => request(app.getHttpServer());
      for (const p of ['/', '/catalog', '/products/5']) {
        const res = await raw().get(p).expect(200);
        expect(res.text).toContain('id="root"');
        expect(res.headers['content-security-policy']).toMatch(/script-src 'self'/);
        expect(res.headers['x-frame-options']).toBe('DENY');
      }
      await raw().get('/theme-init.js').expect(200).expect('content-type', /javascript/);
      expect((await raw().get('/api/health').expect(200)).body.status).toBe('ok');
      expect((await raw().get('/api/nope').expect(404)).body.error).toBeDefined();
      await raw().get('/api/products').expect(401);
      await raw().post('/catalog').expect(404);
    } finally {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
