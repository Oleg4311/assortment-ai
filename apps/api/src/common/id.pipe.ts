import { HttpStatus, Injectable, PipeTransform } from '@nestjs/common';
import { AppError } from './errors';

const PG_INT_MAX = 2_147_483_647;

/** Идентификатор записи: целое от 1 до максимума INT PostgreSQL (иначе Prisma падает с 500) */
@Injectable()
export class ParseIdPipe implements PipeTransform<string, number> {
  transform(value: string): number {
    if (!/^\d{1,10}$/.test(value) || Number(value) < 1 || Number(value) > PG_INT_MAX) {
      throw new AppError(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Некорректный идентификатор');
    }
    return Number(value);
  }
}
