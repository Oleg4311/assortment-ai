import { HttpException, HttpStatus } from '@nestjs/common';

/** Единый формат ошибок API: { error: { code, message, details? } } */
export class AppError extends HttpException {
  constructor(
    status: HttpStatus,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super({ error: { code, message, details } }, status);
    this.message = message;
  }
}

export const notFound = (what: string) => new AppError(HttpStatus.NOT_FOUND, 'NOT_FOUND', `${what} не найден`);
export const badRequest = (code: string, message: string, details?: unknown) =>
  new AppError(HttpStatus.BAD_REQUEST, code, message, details);
export const conflict = (code: string, message: string) => new AppError(HttpStatus.CONFLICT, code, message);
