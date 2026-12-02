import { parse } from 'csv-parse/sync';

const FORMULA_PREFIX = /^[=+\-@\t\r]/;

/**
 * Защита от CSV/Excel formula injection: текстовая ячейка, начинающаяся с = + - @ (или TAB/CR),
 * получает ведущий апостроф и не исполняется как формула при открытии в табличном редакторе.
 */
export function neutralizeFormula(value: string): { value: string; changed: boolean } {
  if (FORMULA_PREFIX.test(value)) return { value: `'${value}`, changed: true };
  return { value, changed: false };
}

/** Экранирование ячейки при ЭКСПОРТЕ в CSV: нейтрализация формул + кавычки */
export function csvCell(raw: unknown): string {
  const text = raw === null || raw === undefined ? '' : String(raw);
  const safe = neutralizeFormula(text).value;
  return /[",;\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export interface ParsedCsv {
  headers: string[];
  rows: Record<string, string>[];
}

export class CsvParseError extends Error {}

function detectDelimiter(headerLine: string): string {
  const semicolons = (headerLine.match(/;/g) ?? []).length;
  const commas = (headerLine.match(/,/g) ?? []).length;
  const tabs = (headerLine.match(/\t/g) ?? []).length;
  if (tabs > commas && tabs > semicolons) return '\t';
  return semicolons > commas ? ';' : ',';
}

export function parseCsv(buffer: Buffer): ParsedCsv {
  let text = buffer.toString('utf8');
  if (text.includes('\u0000')) throw new CsvParseError('Файл не похож на текстовый CSV');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  if (!firstLine.trim()) throw new CsvParseError('Файл пуст или не содержит заголовка');
  try {
    const records = parse(text, {
      columns: (header: string[]) => {
        const names = header.map((h) => h.trim().toLowerCase());
        if (names.some((n) => ['__proto__', 'constructor', 'prototype'].includes(n))) throw new Error('недопустимое имя колонки');
        return names;
      },
      delimiter: detectDelimiter(firstLine),
      skip_empty_lines: true,
      relax_column_count: false,
      trim: true,
      bom: true,
    }) as Record<string, string>[];
    const headers = Object.keys(records[0] ?? Object.fromEntries(firstLine.split(detectDelimiter(firstLine)).map((h) => [h.trim().toLowerCase(), ''])));
    return { headers, rows: records };
  } catch (e) {
    throw new CsvParseError(`Ошибка разбора CSV: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** «1 234,50» / «1234.5» → «1234.50»; null если не число */
export function normalizeDecimal(raw: string): string | null {
  const v = raw.trim().replace(/\s/g, '').replace(',', '.');
  return /^\d+(\.\d+)?$/.test(v) ? v : null;
}
