import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('Exceptions');

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const { status, body } = this.map(exception);
    if (status === 500) this.logger.error(exception instanceof Error ? (exception.stack ?? exception.message) : String(exception));
    res.status(status).json(body);
  }

  private map(exception: unknown): { status: number; body: unknown } {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const response = exception.getResponse();
      if (typeof response === 'object' && response !== null && 'error' in response && typeof (response as { error: unknown }).error === 'object') {
        return { status, body: response };
      }
      if (status === HttpStatus.TOO_MANY_REQUESTS && !(typeof response === 'object' && response !== null && 'error' in response)) {
        return {
          status,
          body: { error: { code: 'RATE_LIMITED', message: 'Слишком много запросов. Повторите позже.' } },
        };
      }
      const message =
        typeof response === 'string'
          ? response
          : ((response as { message?: string | string[] }).message ?? exception.message);
      return {
        status,
        body: { error: { code: status === 404 ? 'NOT_FOUND' : status === 413 ? 'PAYLOAD_TOO_LARGE' : 'HTTP_ERROR', message: Array.isArray(message) ? message.join('; ') : message } },
      };
    }
    const http = exception as { status?: number; statusCode?: number; type?: string } | null;
    const httpStatus = http?.status ?? http?.statusCode;
    if (typeof httpStatus === 'number' && httpStatus >= 400 && httpStatus < 500 && typeof http?.type === 'string') {
      // ошибки body-parser (http-errors): слишком большое тело, битый JSON
      return httpStatus === 413
        ? { status: 413, body: { error: { code: 'PAYLOAD_TOO_LARGE', message: 'Слишком большой запрос' } } }
        : { status: 400, body: { error: { code: 'BAD_REQUEST', message: 'Не удалось разобрать тело запроса' } } };
    }
    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        return { status: 409, body: { error: { code: 'CONFLICT', message: 'Запись с такими уникальными данными уже существует' } } };
      }
      if (exception.code === 'P2025') {
        return { status: 404, body: { error: { code: 'NOT_FOUND', message: 'Запись не найдена' } } };
      }
    }
    return { status: 500, body: { error: { code: 'INTERNAL', message: 'Внутренняя ошибка сервера' } } };
  }
}
