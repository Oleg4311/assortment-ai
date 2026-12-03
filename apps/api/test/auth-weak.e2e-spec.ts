import { createTestApp } from './helpers';
import { hashPassword, verifyPassword } from '../src/auth/password';

describe('Пароли', () => {
  it('слишком короткий ADMIN_PASSWORD не даёт запустить приложение', async () => {
    await expect(createTestApp({ ADMIN_PASSWORD: 'short' })).rejects.toThrow(/не менее 12/);
  });

  it('scrypt: хэш солёный, верификация корректна, чужие форматы отклоняются', async () => {
    const a = await hashPassword('correct horse battery');
    const b = await hashPassword('correct horse battery');
    expect(a).not.toBe(b);
    expect(a.startsWith('scrypt$')).toBe(true);
    expect(await verifyPassword('correct horse battery', a)).toBe(true);
    expect(await verifyPassword('correct horse batterz', a)).toBe(false);
    expect(await verifyPassword('x', 'plain-text')).toBe(false);
  });
});
