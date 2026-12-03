import { HttpStatus, Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppError } from '../common/errors';
import { ENV, type Env } from '../config/env';
import { PrismaService } from '../prisma/prisma.service';
import { hashPassword, verifyPassword } from './password';

export interface SessionInfo {
  id: string;
  csrfToken: string;
}

export const SESSION_COOKIE = 'sid';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly logger = new Logger(AuthService.name);
  private passwordHash: string | undefined;
  /** Блокировка после серии неудачных входов (в памяти процесса: один владелец, одна реплика) */
  private failures = 0;
  private lockedUntil = 0;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(ENV) private readonly env: Env,
  ) {}

  async onModuleInit(): Promise<void> {
    if (this.env.APP_MODE !== 'owner') return;
    if (this.env.ADMIN_PASSWORD_HASH) this.passwordHash = this.env.ADMIN_PASSWORD_HASH;
    else if (this.env.ADMIN_PASSWORD) {
      if (this.env.ADMIN_PASSWORD.length < 12) {
        throw new Error('ADMIN_PASSWORD должен содержать не менее 12 символов');
      }
      this.passwordHash = await hashPassword(this.env.ADMIN_PASSWORD);
    } else {
      this.logger.warn('Пароль владельца не задан (ADMIN_PASSWORD / ADMIN_PASSWORD_HASH): защищённые маршруты вернут 503');
    }
  }

  get configured(): boolean {
    return this.passwordHash !== undefined;
  }

  get ttlSeconds(): number {
    return Math.round(this.env.SESSION_TTL_HOURS * 3600);
  }

  async login(username: string, password: string): Promise<{ token: string; csrfToken: string }> {
    if (!this.passwordHash) {
      throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'AUTH_NOT_CONFIGURED', 'Вход не настроен: задайте ADMIN_PASSWORD или ADMIN_PASSWORD_HASH на сервере.');
    }
    const now = Date.now();
    if (this.lockedUntil > now) {
      const minutes = Math.ceil((this.lockedUntil - now) / 60000);
      throw new AppError(HttpStatus.TOO_MANY_REQUESTS, 'LOGIN_LOCKED', `Слишком много неудачных попыток входа. Повторите через ${minutes} мин.`);
    }
    // проверка пароля выполняется всегда, чтобы время ответа не выдавало верность имени пользователя
    const passwordOk = await verifyPassword(password, this.passwordHash);
    const userOk = safeEqual(username, this.env.ADMIN_USERNAME);
    if (!(passwordOk && userOk)) {
      this.failures += 1;
      if (this.failures >= this.env.LOGIN_MAX_FAILURES) {
        this.lockedUntil = now + this.env.LOGIN_LOCK_MINUTES * 60000;
        this.failures = 0;
        this.logger.warn('Вход временно заблокирован после серии неудачных попыток');
      }
      throw new AppError(HttpStatus.UNAUTHORIZED, 'INVALID_CREDENTIALS', 'Неверное имя пользователя или пароль');
    }
    this.failures = 0;
    await this.prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    const token = randomBytes(32).toString('base64url');
    const csrfToken = randomBytes(24).toString('base64url');
    await this.prisma.session.create({
      data: { id: sha256(token), csrfToken, expiresAt: new Date(now + this.ttlSeconds * 1000) },
    });
    return { token, csrfToken };
  }

  async getSession(token: string | undefined): Promise<SessionInfo | null> {
    if (!token || token.length > 200) return null;
    const row = await this.prisma.session.findUnique({ where: { id: sha256(token) } });
    if (!row) return null;
    const now = Date.now();
    const idleMs = this.env.SESSION_IDLE_MINUTES * 60000;
    if (row.expiresAt.getTime() <= now || row.lastSeenAt.getTime() + idleMs <= now) {
      await this.prisma.session.delete({ where: { id: row.id } }).catch(() => undefined);
      return null;
    }
    if (now - row.lastSeenAt.getTime() > 30_000) {
      await this.prisma.session.update({ where: { id: row.id }, data: { lastSeenAt: new Date(now) } }).catch(() => undefined);
    }
    return { id: row.id, csrfToken: row.csrfToken };
  }

  async logout(sessionId: string): Promise<void> {
    await this.prisma.session.deleteMany({ where: { id: sessionId } });
  }

  checkCsrf(session: SessionInfo, header: string | undefined): boolean {
    return typeof header === 'string' && safeEqual(session.csrfToken, header);
  }
}
