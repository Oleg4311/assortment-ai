import { HttpStatus } from '@nestjs/common';
import { z, ZodType } from 'zod';
import { AppError } from './errors';

/** Разбор входных данных схемой Zod; при ошибке — 400 с перечнем проблем по полям. */
export function parseWith<T extends ZodType>(schema: T, data: unknown): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    const issues = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    throw new AppError(HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR', 'Некорректные данные запроса', issues);
  }
  return result.data;
}

export const CURRENCIES = ['RUB', 'USD', 'EUR', 'CNY'] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

/** Десятичное число из строки/числа: хранится и передаётся строкой, точность не теряется */
export const decimalInput = (opts: { min?: number; max?: number } = {}) =>
  z
    .union([z.string(), z.number()])
    .transform((v) => (typeof v === 'number' ? String(v) : v.trim().replace(/\s/g, '').replace(',', '.')))
    .refine((v) => /^-?\d+(\.\d+)?$/.test(v), 'Ожидается число')
    .refine((v) => opts.min === undefined || Number(v) >= opts.min, `Не меньше ${opts.min}`)
    .refine((v) => opts.max === undefined || Number(v) <= opts.max, `Не больше ${opts.max}`);
