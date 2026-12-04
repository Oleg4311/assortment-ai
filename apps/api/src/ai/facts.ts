/**
 * Подготовка структурированных входных данных для LLM.
 *
 * Все числа посчитаны кодом (finance.ts, market-analysis.ts). Модель получает плоский словарь
 * «фактов» (ключ → значение) и обязана ссылаться на эти ключи в обосновании. Неизвестные
 * показатели в словарь не попадают — они перечислены в `unknown`, чтобы модель не домысливала.
 */
import { createHash } from 'node:crypto';
import { CALC_VERSION } from '../finance/finance';
import type { AnalyticsService } from '../analytics/analytics.service';

export type ProductContext = Awaited<ReturnType<AnalyticsService['context']>>[number];

export interface AiSource {
  type: 'calculation' | 'fx' | 'competitor_price' | 'supplier_price';
  label: string;
  url?: string;
  date?: string;
  isDemo?: boolean;
}

export interface AiInput {
  calcVersion: string;
  products: Array<{
    productId: number;
    sku: string;
    name: string;
    category: string;
    brand: string;
    model: string;
    isDemo: boolean;
    unknown: string[];
  }>;
  /** Плоский словарь проверенных фактов: ключ вида `p12.marginPct` */
  facts: Record<string, string>;
  sources: AiSource[];
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  if (value && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function buildAiInput(contexts: ProductContext[]): AiInput {
  const facts: Record<string, string> = {};
  const sources: AiSource[] = [];
  const products: AiInput['products'] = [];

  for (const c of contexts) {
    const p = c.product;
    const k = (name: string) => `p${p.id}.${name}`;
    const e = c.economics;
    const unknown: string[] = [];
    const put = (name: string, value: string | null | undefined, unit = '') => {
      if (value === null || value === undefined) unknown.push(name);
      else facts[k(name)] = `${value}${unit}`;
    };

    facts[k('purchasePrice')] = `${p.purchasePrice} ${p.currency}`;
    facts[k('category')] = p.category;
    if (p.isDemo) facts[k('isDemo')] = 'true: демонстрационные данные, не реальные цены';
    put('sellPrice', e.sellPrice, ' RUB');
    // при неизвестных расходах это не точные значения, а границы — модель должна видеть это в самом факте
    const lower = e.approximate ? ' (нижняя граница: часть расходов неизвестна)' : '';
    const upper = e.approximate ? ' (верхняя граница: часть расходов неизвестна)' : '';
    put('purchaseCostRub', e.purchaseCostRub, ' RUB');
    put('landedCost', e.landedCost, ` RUB${lower}`);
    put('totalUnitCost', e.totalUnitCost, ` RUB${lower}`);
    put('contributionPerUnit', e.contributionPerUnit, ` RUB${upper}`);
    put('marginPct', e.marginPct, ` %${upper}`);
    put('breakEvenPrice', e.breakEvenPrice, ` RUB${lower}`);
    if (c.fx) facts[k('fxRate')] = `${c.fx.rate} RUB за 1 ${c.fx.currency} на ${c.fx.rateDate} (${c.fx.source})`;
    put('logisticsCost', e.logistics, ' RUB');
    put('commissionPct', p.commissionPct, ' %');
    put('dutyPct', p.dutyPct, ' %');
    put('taxPct', p.taxPct, ' %');
    put('adCost', e.advertising, ' RUB');
    put('otherCost', e.otherCost, ' RUB');
    if (e.approximate) {
      facts[k('economicsApproximate')] =
        `true: неизвестны статьи расходов (${e.unknownCosts.join(', ')}); расходы занижены, маржинальный доход и маржинальность — оптимистичная оценка`;
    }
    if (e.fxRateDate) facts[k('fxRateDate')] = e.fxRateDate;

    const comp = c.competitors;
    facts[k('competitorOffers')] = String(comp.offers.length);
    put('competitorMin', comp.min, ' RUB');
    put('competitorMedian', comp.median, ' RUB');
    put('competitorMax', comp.max, ' RUB');
    put('ownVsMedianPct', comp.ownVsMedianPct, ' %');
    put('ownVsMinPct', comp.ownVsMinPct, ' %');
    if (c.latestSupplierPrice) {
      facts[k('supplierPriceObserved')] = `${c.latestSupplierPrice.price} ${c.latestSupplierPrice.currency} на ${c.latestSupplierPrice.observedAt}`;
    } else unknown.push('supplierPriceObserved');
    c.priceChanges.slice(0, 3).forEach((ch, i) => {
      facts[k(`priceChange${i + 1}`)] =
        `${ch.sourceName}: ${ch.from.price} → ${ch.to.price} ${ch.currency} (${ch.from.observedAt} → ${ch.to.observedAt}), ${ch.deltaPct ?? 'н/д'} %`;
    });
    for (const f of c.flags) facts[k(`flag.${f.code}`)] = f.message;
    // вывод правил (посчитан кодом): модель обязана с ним считаться
    facts[k('assessment')] = `${c.assessment.verdict}: ${c.assessment.title}. ${c.assessment.reason}`;
    facts[k('dataConfidence')] = c.assessment.confidence;
    if (c.assessment.atMarketPrice) {
      const m = c.assessment.atMarketPrice;
      facts[k('atMarketPrice')] = `${m.priceRub} RUB (медиана ${m.basis === 'verified' ? 'проверенных' : 'НЕпроверенных'} цен): маржинальный доход ${m.contribution} RUB, ${m.marginPct} %${m.approximate ? ' (верхняя граница)' : ''}`;
    }
    facts[k('demand')] = 'неизвестен: данных о спросе и продажах нет';

    products.push({
      productId: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category,
      brand: p.brand,
      model: p.model,
      isDemo: p.isDemo,
      unknown,
    });

    sources.push({ type: 'calculation', label: `Расчёт экономики товара ${p.sku}, версия формул ${CALC_VERSION}` });
    if (c.fx) sources.push({ type: 'fx', label: `${c.fx.currency}: ${c.fx.source}`, url: c.fx.sourceUrl ?? undefined, date: c.fx.rateDate });
    for (const o of comp.offers) {
      sources.push({ type: 'competitor_price', label: `${p.sku}: ${o.sourceName}`, url: o.sourceUrl, date: o.observedAt, isDemo: o.isDemo });
    }
    if (c.latestSupplierPrice) {
      sources.push({
        type: 'supplier_price',
        label: `${p.sku}: ${c.latestSupplierPrice.sourceName}`,
        url: c.latestSupplierPrice.sourceUrl,
        date: c.latestSupplierPrice.observedAt,
        isDemo: c.latestSupplierPrice.isDemo,
      });
    }
  }
  return { calcVersion: CALC_VERSION, products, facts, sources };
}

export function hashInput(input: AiInput, promptVersion: string, model: string): string {
  return createHash('sha256')
    .update(stableStringify({ input, promptVersion, model, calcVersion: CALC_VERSION }))
    .digest('hex');
}
