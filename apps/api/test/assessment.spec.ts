import { assessProduct, type AssessmentInput } from '../src/analytics/assessment';
import { calculateUnitEconomics, type CostField } from '../src/finance/finance';
import { compareWithCompetitors, type ObservationLike } from '../src/market/market-analysis';

const now = new Date('2026-12-05T12:00:00Z');
const obs = (o: Partial<ObservationLike> & Pick<ObservationLike, 'id' | 'price'>): ObservationLike => ({
  kind: 'COMPETITOR_PRICE', sourceName: `Магазин ${o.id}`, sourceUrl: `https://example.com/${o.id}`, currency: 'RUB', observedAt: '2026-12-01', verified: true, isDemo: false, ...o,
});
const zero: Record<CostField, string | null> = { logisticsCost: '0', dutyPct: '0', commissionPct: '0', adCost: '0', taxPct: '0', otherCost: '0' };

function make(over: { sell?: string | null; purchase?: string; costs?: Partial<Record<CostField, string | null>>; observations?: ObservationLike[]; currency?: string; fx?: string | null; isDemo?: boolean } = {}): AssessmentInput {
  const costs = { ...zero, ...over.costs };
  const currency = over.currency ?? 'RUB';
  const fxRate = over.fx === undefined ? (currency === 'RUB' ? null : '80') : over.fx;
  const sellPrice = over.sell === undefined ? '2000' : over.sell;
  const observations = over.observations ?? [obs({ id: 1, price: '1950' }), obs({ id: 2, price: '2100' })];
  const purchasePrice = over.purchase ?? '1000';
  const fx = fxRate ? { rate: fxRate, rateDate: '2026-12-05', source: 'ЦБ РФ (cbr.ru)', sourceUrl: 'https://www.cbr.ru/x' } : null;
  const rates = new Map(fxRate ? [[currency, fxRate]] : []);
  return {
    isDemo: over.isDemo ?? false, purchasePrice, currency, sellPrice, costs, fx, observations, priceChanges: [], now,
    economics: calculateUnitEconomics({ purchasePrice, purchaseCurrency: currency, fxRate, sellPrice, ...costs }),
    competitors: compareWithCompetitors(sellPrice, observations, rates),
  };
}

describe('Оценка перспективности (правила)', () => {
  it('кандидат: расходы известны, маржа выше цели, есть свежие проверенные предложения, цена в рынке', () => {
    const a = assessProduct(make());
    expect(a.verdict).toBe('CANDIDATE');
    expect(a.confidence).toBe('medium'); // закупочная цена без подтверждённого источника
    expect(a.reason).toMatch(/Спрос не проверен/);
    const confirmed = assessProduct(make({ observations: [obs({ id: 1, price: '1950' }), obs({ id: 2, price: '2100' }), obs({ id: 3, price: '1000', kind: 'SUPPLIER_PRICE' })] }));
    expect(confirmed.confidence).toBe('high');
    expect(confirmed.factors.find((f) => f.key === 'purchasePrice')?.kind).toBe('fact');
  });

  it('спрос всегда помечен как неизвестный', () => {
    for (const input of [make(), make({ sell: null, observations: [] })]) {
      expect(assessProduct(input).factors.find((f) => f.key === 'demand')).toMatchObject({ kind: 'unknown', value: 'оценить невозможно' });
    }
  });

  it('убыточность устанавливается даже при неполных расходах (граница сверху уже отрицательна)', () => {
    const a = assessProduct(make({ sell: '900', costs: { logisticsCost: null } }));
    expect(a.verdict).toBe('NOT_PROFITABLE');
    expect(a.reason).toMatch(/даже без учёта неизвестных расходов/);
  });

  it('неконкурентен: безубыточная цена выше всех проверенных предложений', () => {
    expect(assessProduct(make({ sell: '3000', costs: { logisticsCost: '1500' } })).verdict).toBe('NOT_COMPETITIVE');
  });

  it('низкая и умеренная маржа, цена выше рынка', () => {
    expect(assessProduct(make({ sell: '1080' })).verdict).toBe('LOW_PROMISE');
    expect(assessProduct(make({ sell: '1140', observations: [obs({ id: 1, price: '1150' }), obs({ id: 2, price: '1160' })] })).verdict).toBe('MARGINAL');
    expect(assessProduct(make({ sell: '2600' })).verdict).toBe('REVIEW_PRICE');
  });

  it('неизвестные расходы при хорошей верхней границе — «не хватает данных», а не кандидат', () => {
    const a = assessProduct(make({ costs: { logisticsCost: null } }));
    expect(a.verdict).toBe('NEEDS_DATA');
    expect(a.confidence).toBe('low');
    expect(a.nextSteps.join(' ')).toMatch(/логистика/);
  });

  it('мало или устаревшие проверенные предложения — не кандидат', () => {
    expect(assessProduct(make({ observations: [obs({ id: 1, price: '2000' })] })).verdict).toBe('NEEDS_DATA');
    expect(assessProduct(make({ observations: [obs({ id: 1, price: '2000', observedAt: '2026-01-01' }), obs({ id: 2, price: '2050', observedAt: '2026-01-02' })] })).verdict).toBe('NEEDS_DATA');
  });

  it('непроверенные цены дают только ориентир: вывод по ним не строится', () => {
    const a = assessProduct(make({ sell: null, costs: { logisticsCost: null }, observations: [obs({ id: 1, price: '1500', verified: false })] }));
    expect(a.verdict).toBe('INSUFFICIENT_DATA');
    expect(a.atMarketPrice).toMatchObject({ basis: 'unverified', priceRub: '1500.00', contribution: '500.00', approximate: true });
    expect(a.factors.find((f) => f.key === 'atMarket')?.kind).toBe('estimate');
    expect(a.factors.find((f) => f.key === 'market')?.kind).toBe('unknown');
    expect(a.sources.some((s) => !s.verified)).toBe(true);
  });

  it('без своей цены оценивает по медиане проверенных предложений', () => {
    const a = assessProduct(make({ sell: null }));
    expect(a.verdict).toBe('CANDIDATE');
    expect(a.atMarketPrice).toMatchObject({ basis: 'verified', priceRub: '2025.00' });
  });

  it('без курса — оценить нельзя; демо-данные не дают достоверности', () => {
    expect(assessProduct(make({ currency: 'USD', fx: null })).verdict).toBe('INSUFFICIENT_DATA');
    expect(assessProduct(make({ isDemo: true })).confidence).toBe('low');
  });
});
