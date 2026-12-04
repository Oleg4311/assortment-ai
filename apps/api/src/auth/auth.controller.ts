import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { AppError } from '../common/errors';
import { ZodBody } from '../common/swagger';
import { parseWith } from '../common/zod';
import { ENV, type Env } from '../config/env';
import { AuthedRequest, isTrustedOrigin, readCookie } from './auth.guard';
import { AuthService, SESSION_COOKIE } from './auth.service';
import { Public } from './public.decorator';

const LOGIN_LIMIT = Number(process.env.LOGIN_RATE_LIMIT_PER_MIN ?? 10);

const loginSchema = z.object({ username: z.string().min(1).max(100), password: z.string().min(1).max(500) });

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  private readonly corsOrigins: string[];

  constructor(
    private readonly auth: AuthService,
    @Inject(ENV) private readonly env: Env,
  ) {
    this.corsOrigins = env.CORS_ORIGIN.split(',').map((s) => s.trim());
  }

  @Public()
  @Get('me')
  @ApiOperation({ summary: 'Режим приложения и состояние сессии' })
  async me(@Req() req: AuthedRequest) {
    if (this.env.APP_MODE === 'demo') return { mode: 'demo', authenticated: false, readOnly: true, configured: true, csrfToken: null };
    const session = await this.auth.getSession(readCookie(req, SESSION_COOKIE));
    return {
      mode: 'owner',
      authenticated: session !== null,
      readOnly: false,
      configured: this.auth.configured,
      csrfToken: session?.csrfToken ?? null,
    };
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: LOGIN_LIMIT, ttl: 60_000 } })
  @ZodBody(loginSchema)
  @ApiOperation({ summary: 'Вход владельца (cookie-сессия, httpOnly, SameSite=Strict)' })
  async login(@Req() req: AuthedRequest, @Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    if (this.env.APP_MODE === 'demo') throw new AppError(HttpStatus.FORBIDDEN, 'DEMO_READ_ONLY', 'В демонстрационном режиме вход отключён');
    if (!isTrustedOrigin(req, this.corsOrigins)) throw new AppError(HttpStatus.FORBIDDEN, 'CSRF_ORIGIN', 'Недопустимый источник запроса');
    const data = parseWith(loginSchema, body);
    const { token, csrfToken } = await this.auth.login(data.username, data.password, req.ip ?? 'unknown');
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      sameSite: 'strict',
      secure: this.env.COOKIE_SECURE,
      path: '/api',
      maxAge: this.auth.ttlSeconds * 1000,
    });
    return { authenticated: true, csrfToken };
  }

  @Post('logout')
  @HttpCode(204)
  @ApiOperation({ summary: 'Завершение сессии (требует CSRF-токен)' })
  async logout(@Req() req: AuthedRequest, @Res({ passthrough: true }) res: Response) {
    if (req.session) await this.auth.logout(req.session.id);
    res.clearCookie(SESSION_COOKIE, { httpOnly: true, sameSite: 'strict', secure: this.env.COOKIE_SECURE, path: '/api' });
  }
}
