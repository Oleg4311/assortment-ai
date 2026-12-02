import { CanActivate, ExecutionContext, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { AppError } from '../common/errors';
import { ENV, type Env } from '../config/env';
import { AuthService, SESSION_COOKIE, type SessionInfo } from './auth.service';
import { IS_PUBLIC } from './public.decorator';

export type AuthedRequest = Request & { session?: SessionInfo };

export function readCookie(req: Request, name: string): string | undefined {
  const header = req.headers.cookie;
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0 && part.slice(0, idx).trim() === name) {
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** CSRF, второй рубеж: заголовок Origin (если он есть) должен совпадать с хостом запроса или входить в CORS_ORIGIN */
export function isTrustedOrigin(req: Request, corsOrigins: string[]): boolean {
  const origin = req.headers.origin;
  if (!origin) return true; // небраузерный клиент; CSRF-токен проверяется отдельно
  try {
    const url = new URL(origin);
    const host = (req.headers['x-forwarded-host'] as string | undefined) ?? req.headers.host;
    return url.host === host || corsOrigins.includes(origin);
  } catch {
    return false;
  }
}

@Injectable()
export class AuthGuard implements CanActivate {
  private readonly corsOrigins: string[];

  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.corsOrigins = env.CORS_ORIGIN.split(',').map((s) => s.trim());
  }

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [ctx.getHandler(), ctx.getClass()])) return true;
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const safe = ['GET', 'HEAD', 'OPTIONS'].includes(req.method.toUpperCase());

    if (this.env.APP_MODE === 'demo') {
      // Публичная демонстрация: только чтение демонстрационных данных
      if (!safe) throw new AppError(HttpStatus.FORBIDDEN, 'DEMO_READ_ONLY', 'Демонстрационный режим: изменение данных и вызовы платного AI отключены.');
      return true;
    }

    if (!this.auth.configured) {
      throw new AppError(HttpStatus.SERVICE_UNAVAILABLE, 'AUTH_NOT_CONFIGURED', 'Вход не настроен: задайте ADMIN_PASSWORD или ADMIN_PASSWORD_HASH на сервере.');
    }
    const session = await this.auth.getSession(readCookie(req, SESSION_COOKIE));
    if (!session) throw new AppError(HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED', 'Требуется вход');
    if (!safe) {
      if (!isTrustedOrigin(req, this.corsOrigins)) throw new AppError(HttpStatus.FORBIDDEN, 'CSRF_ORIGIN', 'Недопустимый источник запроса');
      if (!this.auth.checkCsrf(session, req.headers['x-csrf-token'] as string | undefined)) {
        throw new AppError(HttpStatus.FORBIDDEN, 'CSRF_TOKEN', 'Отсутствует или неверен CSRF-токен');
      }
    }
    req.session = session;
    return true;
  }
}
