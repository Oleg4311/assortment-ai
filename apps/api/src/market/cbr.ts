/** Разбор ответов Банка России. Чистые функции — тестируются на фикстурах. */
import Decimal from 'decimal.js';

export interface ParsedRates {
  /** Дата, на которую установлены курсы (YYYY-MM-DD) */
  date: string;
  /** Валюта → рублей за 1 единицу */
  rates: Record<string, string>;
}

function toIsoFromRu(date: string): string | null {
  const m = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(date.trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** https://www.cbr.ru/scripts/XML_daily.asp */
export function parseCbrXml(xml: string, wanted: readonly string[]): ParsedRates {
  const dateAttr = /<ValCurs[^>]*\bDate="([^"]+)"/.exec(xml)?.[1];
  const date = dateAttr ? toIsoFromRu(dateAttr) : null;
  if (!date) throw new Error('В ответе ЦБ РФ нет даты курсов');
  const rates: Record<string, string> = {};
  for (const block of xml.match(/<Valute\b[\s\S]*?<\/Valute>/g) ?? []) {
    const code = /<CharCode>([A-Z]{3})<\/CharCode>/.exec(block)?.[1];
    if (!code || !wanted.includes(code)) continue;
    const nominal = /<Nominal>(\d+)<\/Nominal>/.exec(block)?.[1];
    const value = /<Value>([\d,]+)<\/Value>/.exec(block)?.[1];
    if (!nominal || !value) continue;
    const perUnit = new Decimal(value.replace(',', '.')).div(nominal);
    if (perUnit.gt(0)) rates[code] = perUnit.toDecimalPlaces(8).toFixed(8);
  }
  if (Object.keys(rates).length === 0) throw new Error('В ответе ЦБ РФ не найдено нужных валют');
  return { date, rates };
}

/** https://www.cbr-xml-daily.ru/daily_json.js — публичное JSON-зеркало ежедневных курсов ЦБ РФ */
export function parseCbrJson(text: string, wanted: readonly string[]): ParsedRates {
  const json = JSON.parse(text) as { Date?: string; Valute?: Record<string, { Nominal: number; Value: number }> };
  const date = json.Date?.slice(0, 10);
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !json.Valute) throw new Error('Неожиданный формат JSON курсов');
  const rates: Record<string, string> = {};
  for (const code of wanted) {
    const v = json.Valute[code];
    if (!v || !(v.Nominal > 0) || !(v.Value > 0)) continue;
    rates[code] = new Decimal(String(v.Value)).div(v.Nominal).toDecimalPlaces(8).toFixed(8);
  }
  if (Object.keys(rates).length === 0) throw new Error('В ответе не найдено нужных валют');
  return { date, rates };
}
