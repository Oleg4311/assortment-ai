/** Чистые функции анализа рыночных наблюдений: сравнение цен и отслеживание изменений. */
import Decimal from 'decimal.js';
import { convertToRub, medianOf, percentDiff } from '../finance/finance';

export interface ObservationLike {
  id: number;
  kind: 'SUPPLIER_PRICE' | 'COMPETITOR_PRICE';
  sourceName: string;
  sourceUrl: string;
  price: string;
  currency: string;
  observedAt: string; // YYYY-MM-DD
  verified: boolean;
  isDemo: boolean;
}

export interface PriceChange {
  kind: ObservationLike['kind'];
  sourceName: string;
  currency: string;
  from: { price: string; observedAt: string };
  to: { price: string; observedAt: string };
  deltaAbs: string;
  deltaPct: string | null;
}

/** Изменения цены между последовательными сохранёнными наблюдениями одного источника (в одной валюте) */
export function detectPriceChanges(observations: ObservationLike[]): PriceChange[] {
  const groups = new Map<string, ObservationLike[]>();
  for (const o of observations) {
    if (o.kind === 'COMPETITOR_PRICE' && !o.verified) continue;
    const key = `${o.kind}|${o.sourceName}|${o.currency}`;
    const list = groups.get(key) ?? [];
    list.push(o);
    groups.set(key, list);
  }
  const changes: PriceChange[] = [];
  for (const list of groups.values()) {
    const sorted = [...list].sort((a, b) => a.observedAt.localeCompare(b.observedAt) || a.id - b.id);
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const cur = sorted[i];
      const delta = new Decimal(cur.price).sub(prev.price);
      if (delta.isZero()) continue;
      changes.push({
        kind: cur.kind,
        sourceName: cur.sourceName,
        currency: cur.currency,
        from: { price: prev.price, observedAt: prev.observedAt },
        to: { price: cur.price, observedAt: cur.observedAt },
        deltaAbs: delta.toDecimalPlaces(2).toFixed(2),
        deltaPct: percentDiff(cur.price, prev.price),
      });
    }
  }
  return changes.sort((a, b) => b.to.observedAt.localeCompare(a.to.observedAt));
}

export interface CompetitorOffer {
  sourceName: string;
  sourceUrl: string;
  observedAt: string;
  originalPrice: string;
  originalCurrency: string;
  priceRub: string;
  isDemo: boolean;
}

export interface CompetitorComparison {
  /** Подтверждённые предложения (последнее по каждому источнику), пересчитанные в рубли */
  offers: CompetitorOffer[];
  /** Предложения, которые нельзя сравнить (нет курса валюты) */
  excluded: Array<{ sourceName: string; reason: string }>;
  unverifiedCount: number;
  min: string | null;
  median: string | null;
  max: string | null;
  /** Своя цена относительно медианы / минимума конкурентов, %; null — неизвестно */
  ownVsMedianPct: string | null;
  ownVsMinPct: string | null;
  newestObservationDate: string | null;
}

export function compareWithCompetitors(
  ownSellPrice: string | null,
  observations: ObservationLike[],
  fxRates: Map<string, string>,
): CompetitorComparison {
  const competitor = observations.filter((o) => o.kind === 'COMPETITOR_PRICE');
  const verified = competitor.filter((o) => o.verified);
  const latestBySource = new Map<string, ObservationLike>();
  for (const o of verified) {
    const prev = latestBySource.get(o.sourceName);
    if (!prev || o.observedAt > prev.observedAt || (o.observedAt === prev.observedAt && o.id > prev.id)) {
      latestBySource.set(o.sourceName, o);
    }
  }
  const offers: CompetitorOffer[] = [];
  const excluded: CompetitorComparison['excluded'] = [];
  for (const o of latestBySource.values()) {
    const rub = convertToRub(o.price, o.currency, fxRates.get(o.currency) ?? null);
    if (!rub) {
      excluded.push({ sourceName: o.sourceName, reason: `Нет курса ${o.currency}` });
      continue;
    }
    offers.push({
      sourceName: o.sourceName,
      sourceUrl: o.sourceUrl,
      observedAt: o.observedAt,
      originalPrice: o.price,
      originalCurrency: o.currency,
      priceRub: rub.toDecimalPlaces(2).toFixed(2),
      isDemo: o.isDemo,
    });
  }
  const values = offers.map((o) => new Decimal(o.priceRub));
  const sorted = [...values].sort((a, b) => a.comparedTo(b));
  const min = sorted[0] ?? null;
  const max = sorted[sorted.length - 1] ?? null;
  const median = medianOf(values);
  return {
    offers: offers.sort((a, b) => new Decimal(a.priceRub).comparedTo(b.priceRub)),
    excluded,
    unverifiedCount: competitor.length - verified.length,
    min: min ? min.toFixed(2) : null,
    median: median ? median.toDecimalPlaces(2).toFixed(2) : null,
    max: max ? max.toFixed(2) : null,
    ownVsMedianPct: ownSellPrice && median ? percentDiff(ownSellPrice, median) : null,
    ownVsMinPct: ownSellPrice && min ? percentDiff(ownSellPrice, min) : null,
    newestObservationDate: offers.map((o) => o.observedAt).sort().pop() ?? null,
  };
}

/** Количество дней между датой YYYY-MM-DD и сегодня (UTC) */
export function daysSince(date: string, now: Date = new Date()): number {
  const ms = now.getTime() - new Date(`${date}T00:00:00.000Z`).getTime();
  return Math.floor(ms / 86_400_000);
}
