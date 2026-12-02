import Decimal from 'decimal.js';
import { COST_FIELD_LABEL, type UnitEconomics } from '../finance/finance';
import { daysSince, type CompetitorComparison, type PriceChange } from '../market/market-analysis';

export type FlagCode =
  | 'NO_SELL_PRICE'
  | 'NO_FX_RATE'
  | 'STALE_FX_RATE'
  | 'INCOMPLETE_COSTS'
  | 'NEGATIVE_MARGIN'
  | 'LOW_MARGIN'
  | 'NO_MARKET_DATA'
  | 'STALE_MARKET_DATA'
  | 'PRICE_ABOVE_MARKET'
  | 'PRICE_CHANGED'
  | 'DEMO_DATA';

export interface Flag {
  code: FlagCode;
  severity: 'critical' | 'warning' | 'info';
  message: string;
}

export const LOW_MARGIN_PCT = 10;
export const STALE_DAYS = 90;
export const ABOVE_MARKET_PCT = 20;
export const RECENT_CHANGE_DAYS = 30;
export const STALE_FX_DAYS = 7;

/** Детерминированные признаки проблем данных/экономики. Считаются кодом, не нейросетью. */
export function computeFlags(input: {
  isDemo: boolean;
  economics: UnitEconomics;
  competitors: CompetitorComparison;
  priceChanges: PriceChange[];
  now?: Date;
}): Flag[] {
  const { economics: e, competitors: c } = input;
  const now = input.now ?? new Date();
  const flags: Flag[] = [];
  if (e.missing.includes('sellPrice')) {
    flags.push({ code: 'NO_SELL_PRICE', severity: 'warning', message: 'Не задана цена продажи — маржинальность неизвестна' });
  }
  if (e.missing.includes('fxRate')) {
    flags.push({ code: 'NO_FX_RATE', severity: 'warning', message: 'Нет курса валюты закупки — расчёт в рублях невозможен' });
  }
  if (e.unknownCosts.length > 0) {
    flags.push({
      code: 'INCOMPLETE_COSTS',
      severity: 'warning',
      message: `Неизвестны статьи расходов: ${e.unknownCosts.map((c) => COST_FIELD_LABEL[c]).join(', ')} — расчёт приблизительный, расходы занижены`,
    });
  }
  if (e.fxRateDate && daysSince(e.fxRateDate, now) > STALE_FX_DAYS) {
    flags.push({ code: 'STALE_FX_RATE', severity: 'warning', message: `Курс валюты закупки от ${e.fxRateDate} старше ${STALE_FX_DAYS} дней` });
  }
  if (e.marginPct !== null) {
    const m = new Decimal(e.marginPct);
    if (m.lt(0)) flags.push({ code: 'NEGATIVE_MARGIN', severity: 'critical', message: `Отрицательный маржинальный доход (${e.marginPct}%)` });
    else if (m.lt(LOW_MARGIN_PCT)) flags.push({ code: 'LOW_MARGIN', severity: 'warning', message: `Низкая маржинальность: ${e.marginPct}%` });
  }
  if (c.offers.length === 0) {
    flags.push({ code: 'NO_MARKET_DATA', severity: 'info', message: 'Нет подтверждённых цен конкурентов — рыночное положение неизвестно' });
  } else if (c.newestObservationDate && daysSince(c.newestObservationDate, now) > STALE_DAYS) {
    flags.push({ code: 'STALE_MARKET_DATA', severity: 'warning', message: `Данные о ценах конкурентов старше ${STALE_DAYS} дней` });
  }
  if (c.ownVsMedianPct !== null && new Decimal(c.ownVsMedianPct).gt(ABOVE_MARKET_PCT)) {
    flags.push({ code: 'PRICE_ABOVE_MARKET', severity: 'warning', message: `Цена выше медианы конкурентов на ${c.ownVsMedianPct}%` });
  }
  const recent = input.priceChanges.filter((p) => daysSince(p.to.observedAt, now) <= RECENT_CHANGE_DAYS);
  if (recent.length) {
    flags.push({ code: 'PRICE_CHANGED', severity: 'info', message: `Изменений цен за ${RECENT_CHANGE_DAYS} дней: ${recent.length}` });
  }
  if (input.isDemo) {
    flags.push({ code: 'DEMO_DATA', severity: 'info', message: 'Демонстрационные данные — не реальные цены' });
  }
  return flags;
}
