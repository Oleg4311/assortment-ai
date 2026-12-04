/**
 * Оценка перспективности товара по правилам: детерминированная, объяснимая, без LLM.
 *
 * Использует только то, что есть в системе: экономику, подтверждённые пользователем цены конкурентов,
 * происхождение и свежесть данных. Спрос НЕ оценивается: данных о продажах нет.
 *
 * Каждый фактор помечен видом достоверности:
 *   fact     — подтверждённый факт (официальный источник или цена, проверенная пользователем по ссылке);
 *   calc     — расчёт по известным данным;
 *   estimate — приблизительная оценка (допущение владельца, непроверенный источник, граница при неполных расходах);
 *   unknown  — показатель неизвестен.
 */
import Decimal from 'decimal.js';
import { calculateUnitEconomics, COST_FIELD_LABEL, medianOf, convertToRub, type CostField, type UnitEconomics } from '../finance/finance';
import { daysSince, type CompetitorComparison, type ObservationLike, type PriceChange } from '../market/market-analysis';

export const RULES_VERSION = '1.0.0';
export const TARGET_MARGIN_PCT = 15;
export const MIN_MARGIN_PCT = 10;
export const ABOVE_MARKET_PCT = 10;
export const MIN_VERIFIED_OFFERS = 2;
export const MARKET_STALE_DAYS = 90;

export type Verdict =
  | 'CANDIDATE'
  | 'MARGINAL'
  | 'REVIEW_PRICE'
  | 'NEEDS_DATA'
  | 'LOW_PROMISE'
  | 'NOT_COMPETITIVE'
  | 'NOT_PROFITABLE'
  | 'INSUFFICIENT_DATA';

export const VERDICT_TITLE: Record<Verdict, string> = {
  CANDIDATE: 'Кандидат на тестовую закупку',
  MARGINAL: 'Изучить: запас умеренный',
  REVIEW_PRICE: 'Пересмотреть цену',
  NEEDS_DATA: 'Не хватает данных для решения',
  LOW_PROMISE: 'Малоперспективен при этой цене',
  NOT_COMPETITIVE: 'Неконкурентен по цене',
  NOT_PROFITABLE: 'Убыточен',
  INSUFFICIENT_DATA: 'Оценить нельзя',
};

/** Выводы, при которых рекомендовать закупку нельзя независимо от мнения модели */
export const BLOCKING_VERDICTS: Verdict[] = ['NOT_PROFITABLE', 'NOT_COMPETITIVE', 'LOW_PROMISE', 'INSUFFICIENT_DATA'];

export type FactorKind = 'fact' | 'calc' | 'estimate' | 'unknown';

export interface Factor {
  key: string;
  label: string;
  value: string;
  kind: FactorKind;
  note?: string;
}

export interface AssessmentSource {
  label: string;
  url: string;
  date: string;
  verified: boolean;
  origin?: string;
}

export interface Assessment {
  rulesVersion: string;
  verdict: Verdict;
  title: string;
  reason: string;
  /** Достоверность данных, на которых стоит вывод */
  confidence: 'high' | 'medium' | 'low';
  factors: Factor[];
  /** Экономика, если продавать по медиане рынка */
  atMarketPrice: { priceRub: string; contribution: string; marginPct: string | null; basis: 'verified' | 'unverified'; approximate: boolean } | null;
  nextSteps: string[];
  sources: AssessmentSource[];
}

export interface AssessmentInput {
  isDemo: boolean;
  purchasePrice: string;
  currency: string;
  sellPrice: string | null;
  costs: Record<CostField, string | null>;
  economics: UnitEconomics;
  fx: { rate: string; rateDate: string; source: string; sourceUrl: string | null } | null;
  competitors: CompetitorComparison;
  observations: ObservationLike[];
  priceChanges: PriceChange[];
  now?: Date;
}

/** «18901.9» → «18 901,90» (русская запись для текстов вывода) */
function ru(v: Decimal.Value, places?: number): string {
  const text = places === undefined ? new Decimal(v).toString() : new Decimal(v).toFixed(places);
  const [int, frac] = text.split('.');
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return frac ? `${grouped},${frac}` : grouped;
}
const money = (v: Decimal.Value) => `${ru(v, 2)} ₽`;
const percent = (v: string | null) => (v === null ? 'неизвестно' : `${ru(v, 2)} %`);

/** Медиана последних НЕпроверенных предложений конкурентов — только ориентир, в вывод о конкурентоспособности не входит */
function unverifiedMarket(observations: ObservationLike[], fx: AssessmentInput['fx'], currency: string) {
  const latest = new Map<string, ObservationLike>();
  for (const o of observations) {
    if (o.kind !== 'COMPETITOR_PRICE' || o.verified) continue;
    const prev = latest.get(o.sourceName);
    if (!prev || o.observedAt >= prev.observedAt) latest.set(o.sourceName, o);
  }
  const offers = [...latest.values()]
    .map((o) => ({ o, rub: convertToRub(o.price, o.currency, o.currency === currency ? (fx?.rate ?? null) : null) }))
    .filter((x): x is { o: ObservationLike; rub: Decimal } => x.rub !== null);
  return { offers, median: medianOf(offers.map((x) => x.rub)) };
}

export function assessProduct(input: AssessmentInput): Assessment {
  const now = input.now ?? new Date();
  const e = input.economics;
  const c = input.competitors;
  const factors: Factor[] = [];
  const nextSteps: string[] = [];
  const sources: AssessmentSource[] = [];
  const add = (key: string, label: string, value: string, kind: FactorKind, note?: string) => factors.push({ key, label, value, kind, note });

  // --- закупочная цена и её подтверждение ---
  const supplier = input.observations
    .filter((o) => o.kind === 'SUPPLIER_PRICE' && o.currency === input.currency && new Decimal(o.price).eq(input.purchasePrice))
    .sort((a, b) => Number(b.verified) - Number(a.verified) || b.observedAt.localeCompare(a.observedAt))[0];
  const purchase = `${ru(input.purchasePrice)} ${input.currency}`;
  if (supplier) {
    add('purchasePrice', 'Закупочная цена', purchase, supplier.verified ? 'fact' : 'estimate', supplier.verified ? `подтверждена вами: ${supplier.sourceName}, ${supplier.observedAt}` : `совпадает с непроверенной записью: ${supplier.sourceName}, ${supplier.observedAt}`);
    sources.push({ label: supplier.sourceName, url: supplier.sourceUrl, date: supplier.observedAt, verified: supplier.verified });
    if (!supplier.verified) nextSteps.push('Проверить закупочную цену по ссылке и отметить запись как проверенную');
  } else {
    add('purchasePrice', 'Закупочная цена', purchase, 'estimate', 'источник цены не приложен');
    nextSteps.push('Приложить источник закупочной цены (прайс-лист поставщика или ссылку)');
  }

  if (input.currency !== 'RUB') {
    if (input.fx) {
      const official = !input.fx.source.startsWith('Ручной');
      add('fxRate', `Курс ${input.currency}`, `${ru(input.fx.rate)} ₽ на ${input.fx.rateDate}`, official ? 'fact' : 'estimate', input.fx.source);
      if (input.fx.sourceUrl) sources.push({ label: input.fx.source, url: input.fx.sourceUrl, date: input.fx.rateDate, verified: official });
    } else {
      add('fxRate', `Курс ${input.currency}`, 'нет', 'unknown');
      nextSteps.push('Загрузить курс ЦБ РФ');
    }
  }

  // --- расходы ---
  const known = (Object.keys(input.costs) as CostField[]).filter((k) => input.costs[k] !== null);
  if (known.length) {
    add('knownCosts', 'Заданные расходы', known.map((k) => `${COST_FIELD_LABEL[k]} ${ru(input.costs[k]!)}${k.endsWith('Pct') ? ' %' : ' ₽'}`).join(', '), 'estimate', 'допущения, внесённые владельцем');
  }
  if (e.unknownCosts.length) {
    add('unknownCosts', 'Неизвестные расходы', e.unknownCosts.map((k) => COST_FIELD_LABEL[k]).join(', '), 'unknown', 'не приравнены к нулю: итог — граница');
    nextSteps.push(`Узнать расходы: ${e.unknownCosts.map((k) => COST_FIELD_LABEL[k]).join(', ')} (если расхода нет — указать 0)`);
  }
  const boundKind: FactorKind = e.approximate ? 'estimate' : 'calc';
  add('landedCost', 'Себестоимость поступления', e.landedCost ? `${e.approximate ? '≥ ' : ''}${money(e.landedCost)}` : 'неизвестно', e.landedCost ? boundKind : 'unknown');
  add('breakEven', 'Цена безубыточности', e.breakEvenPrice ? `${e.approximate ? '≥ ' : ''}${money(e.breakEvenPrice)}` : 'неизвестно', e.breakEvenPrice ? boundKind : 'unknown');
  add('plannedPrice', 'Ваша цена продажи', input.sellPrice ? money(input.sellPrice) : 'не задана', input.sellPrice ? 'estimate' : 'unknown', input.sellPrice ? 'план, а не результат продаж' : undefined);
  if (input.sellPrice) {
    add('margin', 'Маржинальность при вашей цене', e.marginPct ? `${e.approximate ? '≤ ' : ''}${percent(e.marginPct)}` : 'неизвестно', e.marginPct ? boundKind : 'unknown');
  }

  // --- рынок ---
  const unverified = unverifiedMarket(input.observations, input.fx, input.currency);
  const age = c.newestObservationDate ? daysSince(c.newestObservationDate, now) : null;
  const marketFresh = age !== null && age <= MARKET_STALE_DAYS;
  if (c.offers.length) {
    add('market', 'Проверенные цены конкурентов', `${c.offers.length}: от ${money(c.min!)} до ${money(c.max!)}, медиана ${money(c.median!)}`, 'fact', `проверены вами по ссылкам; самая свежая — ${c.newestObservationDate}${marketFresh ? '' : ' (устарела)'}`);
    c.offers.forEach((o) => sources.push({ label: o.sourceName, url: o.sourceUrl, date: o.observedAt, verified: true }));
  } else {
    add('market', 'Проверенные цены конкурентов', 'нет', 'unknown', 'положение на рынке не установлено');
  }
  if (unverified.offers.length) {
    add('unverifiedMarket', 'Непроверенные цены конкурентов', `${unverified.offers.length}, медиана ${money(unverified.median!)}`, 'estimate', 'ориентир; в вывод о конкурентоспособности не входит');
    unverified.offers.forEach(({ o }) => sources.push({ label: o.sourceName, url: o.sourceUrl, date: o.observedAt, verified: false }));
    nextSteps.push('Открыть ссылки непроверенных цен конкурентов и подтвердить верные');
  }
  if (c.offers.length < MIN_VERIFIED_OFFERS) nextSteps.push(`Собрать не менее ${MIN_VERIFIED_OFFERS} проверенных цен конкурентов`);
  else if (!marketFresh) nextSteps.push('Обновить цены конкурентов');
  if (input.priceChanges.length) {
    const p = input.priceChanges[0];
    add('priceChange', 'Последнее изменение цены', `${p.sourceName}: ${ru(p.from.price)} → ${ru(p.to.price)} ${p.currency} (${p.to.observedAt})`, 'calc');
  }

  // --- что будет при продаже по рынку ---
  const marketMedian = c.median ? new Decimal(c.median) : unverified.median;
  let atMarketPrice: Assessment['atMarketPrice'] = null;
  if (marketMedian && input.fx !== undefined && !e.missing.includes('fxRate')) {
    const at = calculateUnitEconomics({
      purchasePrice: input.purchasePrice,
      purchaseCurrency: input.currency,
      fxRate: input.fx?.rate ?? null,
      sellPrice: marketMedian,
      ...input.costs,
    });
    if (at.contributionPerUnit !== null) {
      const basis = c.median ? 'verified' : 'unverified';
      atMarketPrice = { priceRub: marketMedian.toDecimalPlaces(2).toFixed(2), contribution: at.contributionPerUnit, marginPct: at.marginPct, basis, approximate: at.approximate };
      const kind: FactorKind = basis === 'verified' && !at.approximate ? 'calc' : 'estimate';
      add(
        'atMarket',
        `Если продавать по медиане ${basis === 'verified' ? 'проверенных' : 'непроверенных'} цен`,
        `маржинальный доход ${at.approximate ? '≤ ' : ''}${money(at.contributionPerUnit)} (${at.approximate ? '≤ ' : ''}${percent(at.marginPct)})`,
        kind,
        at.approximate ? 'это весь запас, из которого ещё нужно покрыть неизвестные расходы' : undefined,
      );
    }
  }
  add('demand', 'Спрос и объём продаж', 'оценить невозможно', 'unknown', 'в системе нет данных о продажах и спросе; перспективность по спросу этим выводом не подтверждается');

  // --- вывод ---
  const decide = (): { verdict: Verdict; reason: string } => {
    if (e.missing.includes('fxRate')) return { verdict: 'INSUFFICIENT_DATA', reason: 'Нет курса валюты закупки: нельзя посчитать себестоимость в рублях.' };
    if (!input.sellPrice && !c.median) {
      return { verdict: 'INSUFFICIENT_DATA', reason: 'Нет ни вашей цены продажи, ни проверенных цен конкурентов: не с чем сравнить себестоимость.' };
    }
    // оцениваем по вашей цене, а если она не задана — по медиане проверенных цен
    const judged = input.sellPrice ? { margin: e.marginPct, label: 'при вашей цене' } : { margin: atMarketPrice?.marginPct ?? null, label: 'при цене по медиане проверенных предложений' };
    const bound = e.approximate ? 'не более ' : '';
    if (judged.margin !== null && new Decimal(judged.margin).lt(0)) {
      return { verdict: 'NOT_PROFITABLE', reason: `Маржинальность ${judged.label} отрицательная (${bound}${percent(judged.margin)})${e.approximate ? ' даже без учёта неизвестных расходов' : ''}.` };
    }
    if (c.max && e.breakEvenPrice && new Decimal(e.breakEvenPrice).gt(c.max)) {
      return { verdict: 'NOT_COMPETITIVE', reason: `Цена безубыточности ${e.approximate ? 'не ниже ' : ''}${money(e.breakEvenPrice)} выше всех проверенных предложений (максимум ${money(c.max)}).` };
    }
    if (judged.margin !== null && new Decimal(judged.margin).lt(MIN_MARGIN_PCT)) {
      return { verdict: 'LOW_PROMISE', reason: `Маржинальность ${judged.label} ${bound}${percent(judged.margin)} — ниже порога ${MIN_MARGIN_PCT} %.` };
    }
    if (e.approximate) {
      return { verdict: 'NEEDS_DATA', reason: `Неизвестны расходы (${e.unknownCosts.map((k) => COST_FIELD_LABEL[k]).join(', ')}): маржинальность ${judged.label} не более ${percent(judged.margin)}, подтвердить перспективность нельзя.` };
    }
    if (c.offers.length < MIN_VERIFIED_OFFERS || !marketFresh) {
      return { verdict: 'NEEDS_DATA', reason: `Экономика посчитана (${percent(judged.margin)} ${judged.label}), но рынок подтверждён недостаточно: свежих проверенных предложений меньше ${MIN_VERIFIED_OFFERS}.` };
    }
    if (input.sellPrice && c.ownVsMedianPct !== null && new Decimal(c.ownVsMedianPct).gt(ABOVE_MARKET_PCT)) {
      return { verdict: 'REVIEW_PRICE', reason: `Ваша цена выше медианы проверенных предложений на ${percent(c.ownVsMedianPct)} (порог ${ABOVE_MARKET_PCT} %).` };
    }
    if (judged.margin !== null && new Decimal(judged.margin).gte(TARGET_MARGIN_PCT)) {
      return { verdict: 'CANDIDATE', reason: `Маржинальность ${percent(judged.margin)} ${judged.label} не ниже цели ${TARGET_MARGIN_PCT} %, расходы известны, цена в рынке. Спрос не проверен — начинать с небольшой партии.` };
    }
    return { verdict: 'MARGINAL', reason: `Маржинальность ${percent(judged.margin)} ${judged.label}: между ${MIN_MARGIN_PCT} % и ${TARGET_MARGIN_PCT} %.` };
  };
  const { verdict, reason } = decide();

  const purchaseConfirmed = Boolean(supplier?.verified);
  let confidence: Assessment['confidence'] = 'low';
  if (!e.approximate && c.offers.length >= 1 && e.missing.length === 0) confidence = 'medium';
  if (confidence === 'medium' && c.offers.length >= MIN_VERIFIED_OFFERS && marketFresh && purchaseConfirmed) confidence = 'high';
  if (input.isDemo) confidence = 'low';
  if (input.isDemo) nextSteps.unshift('Это демонстрационные данные: вывод показывает механику, а не рынок');
  if (verdict === 'CANDIDATE' || verdict === 'MARGINAL') nextSteps.push('Проверить спрос вне системы (запросы клиентов, статистика площадок) и начать с малой партии');

  return { rulesVersion: RULES_VERSION, verdict, title: VERDICT_TITLE[verdict], reason, confidence, factors, atMarketPrice, nextSteps: [...new Set(nextSteps)], sources };
}
