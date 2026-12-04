import type { Category, Currency, Verdict } from './types';

export const UNKNOWN = 'неизвестно';

const nf = new Intl.NumberFormat('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** «1 234,50 ₽» из строки с десятичной точкой; null → «неизвестно» */
export function rub(v: string | null | undefined): string {
  if (v === null || v === undefined) return UNKNOWN;
  return `${nf.format(Number(v))} ₽`;
}

/** Значение-граница при неполных расходах: «≥ 13 520,00 ₽»; неизвестное остаётся «неизвестно» */
export function bound(sign: '≥' | '≤', value: string | null | undefined, formatted: string, approximate: boolean): string {
  return approximate && value !== null && value !== undefined ? `${sign} ${formatted}` : formatted;
}

export function pct(v: string | null | undefined): string {
  if (v === null || v === undefined) return UNKNOWN;
  return `${nf.format(Number(v))} %`;
}

export function signedPct(v: string | null | undefined): string {
  if (v === null || v === undefined) return UNKNOWN;
  const n = Number(v);
  return `${n > 0 ? '+' : ''}${nf.format(n)} %`;
}

export const SYMBOL: Record<Currency, string> = { RUB: '₽', USD: '$', EUR: '€', CNY: '¥' };

export function money(v: string, currency: string): string {
  return `${nf.format(Number(v))} ${SYMBOL[currency as Currency] ?? currency}`;
}

export function date(v: string | null | undefined): string {
  if (!v) return UNKNOWN;
  return new Date(v).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

export function dateTime(v: string): string {
  return new Date(v).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export const CATEGORY_LABEL: Record<Category, string> = {
  PRINTER: '3D-принтеры',
  FILAMENT: 'Пластик/филамент',
  PARTS: 'Запчасти',
  CONSUMABLES: 'Расходные материалы',
};

export const VERDICT_LABEL: Record<Verdict, string> = {
  STUDY: 'Изучить дальше',
  TEST_SMALL_BATCH: 'Тестовая закупка',
  REPRICE: 'Пересмотреть цену',
  REJECT: 'Отказаться',
};

export const CONFIDENCE_LABEL: Record<string, string> = { low: 'низкая', medium: 'средняя', high: 'высокая' };

export function marginTone(m: string | null): 'good' | 'warn' | 'bad' | 'muted' {
  if (m === null) return 'muted';
  const n = Number(m);
  if (n < 0) return 'bad';
  if (n < 10) return 'warn';
  return 'good';
}

export function durationMs(ms: number): string {
  return ms < 1000 ? `${ms} мс` : `${(ms / 1000).toFixed(1)} с`;
}
