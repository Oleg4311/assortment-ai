/**
 * Печатает scrypt-хэш пароля для ADMIN_PASSWORD_HASH.
 * Пароль читается из переменной PASSWORD или из первой строки stdin (не из аргументов, чтобы не попасть в историю команд).
 */
import { createInterface } from 'node:readline';
import { hashPassword } from './password';

async function readPassword(): Promise<string> {
  if (process.env.PASSWORD) return process.env.PASSWORD;
  process.stderr.write('Введите пароль (не менее 12 символов) и нажмите Enter: ');
  const rl = createInterface({ input: process.stdin });
  for await (const line of rl) {
    rl.close();
    return line;
  }
  return '';
}

readPassword()
  .then(async (password) => {
    if (password.length < 12) throw new Error('Пароль должен содержать не менее 12 символов');
    process.stdout.write(`${await hashPassword(password)}\n`);
  })
  .catch((e: unknown) => {
    process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  });
