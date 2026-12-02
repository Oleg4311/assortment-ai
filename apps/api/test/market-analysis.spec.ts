import { parseCbrJson, parseCbrXml } from '../src/market/cbr';
import { compareWithCompetitors, detectPriceChanges, type ObservationLike } from '../src/market/market-analysis';
import { computeFlags } from '../src/analytics/flags';
import { calculateUnitEconomics } from '../src/finance/finance';

const obs = (o: Partial<ObservationLike> & Pick<ObservationLike, 'id' | 'price' | 'observedAt'>): ObservationLike => ({
  kind: 'COMPETITOR_PRICE',
  sourceName: 'Магазин А',
  sourceUrl: 'https://example.com/a',
  currency: 'RUB',
  verified: true,
  isDemo: false,
  ...o,
});

describe('разбор курсов ЦБ РФ', () => {
  const xml = `<?xml version="1.0" encoding="windows-1251"?>
<ValCurs Date="02.12.2026" name="Foreign Currency Market">
<Valute ID="R01235"><NumCode>840</NumCode><CharCode>USD</CharCode><Nominal>1</Nominal><Name>Доллар США</Name><Value>78,1234</Value><VunitRate>78,1234</VunitRate></Valute>
<Valute ID="R01375"><NumCode>156</NumCode><CharCode>CNY</CharCode><Nominal>10</Nominal><Name>Юань</Name><Value>108,5000</Value><VunitRate>10,85</VunitRate></Valute>
<Valute ID="R01239"><NumCode>978</NumCode><CharCode>EUR</CharCode><Nominal>1</Nominal><Name>Евро</Name><Value>90,0000</Value></Valute>
<Valute ID="R01020A"><NumCode>944</NumCode><CharCode>AZN</CharCode><Nominal>1</Nominal><Name>Манат</Name><Value>46,0000</Value></Valute>
</ValCurs>`;

  it('XML: учитывает номинал и десятичную запятую, игнорирует лишние валюты', () => {
    const r = parseCbrXml(xml, ['USD', 'EUR', 'CNY']);
    expect(r.date).toBe('2026-12-02');
    expect(r.rates).toEqual({ USD: '78.12340000', CNY: '10.85000000', EUR: '90.00000000' });
  });

  it('XML: понятные ошибки на мусоре', () => {
    expect(() => parseCbrXml('<html>blocked</html>', ['USD'])).toThrow(/нет даты/);
    expect(() => parseCbrXml('<ValCurs Date="02.12.2026"></ValCurs>', ['USD'])).toThrow(/не найдено/);
  });

  it('JSON-зеркало', () => {
    const json = JSON.stringify({ Date: '2026-12-02T11:30:00+03:00', Valute: { USD: { Nominal: 1, Value: 78.1234 }, CNY: { Nominal: 10, Value: 108.5 } } });
    const r = parseCbrJson(json, ['USD', 'EUR', 'CNY']);
    expect(r.date).toBe('2026-12-02');
    expect(r.rates).toEqual({ USD: '78.12340000', CNY: '10.85000000' });
    expect(() => parseCbrJson('{}', ['USD'])).toThrow();
  });
});

describe('detectPriceChanges', () => {
  it('находит изменения между последовательными наблюдениями одного источника', () => {
    const changes = detectPriceChanges([
      obs({ id: 1, price: '1000', observedAt: '2026-09-01' }),
      obs({ id: 2, price: '1100', observedAt: '2026-10-01' }),
      obs({ id: 3, price: '1100', observedAt: '2026-11-01' }),
      obs({ id: 4, price: '990', observedAt: '2026-11-20' }),
    ]);
    expect(changes).toHaveLength(2);
    expect(changes[0]).toMatchObject({ deltaAbs: '-110.00', deltaPct: '-10.00' });
    expect(changes[1]).toMatchObject({ deltaAbs: '100.00', deltaPct: '10.00' });
  });

  it('не смешивает разные источники и валюты, не учитывает непроверенные', () => {
    expect(
      detectPriceChanges([
        obs({ id: 1, price: '100', observedAt: '2026-09-01', sourceName: 'А' }),
        obs({ id: 2, price: '200', observedAt: '2026-10-01', sourceName: 'Б' }),
        obs({ id: 3, price: '10', observedAt: '2026-10-02', sourceName: 'А', currency: 'USD' }),
        obs({ id: 4, price: '300', observedAt: '2026-10-03', sourceName: 'А', verified: false }),
      ]),
    ).toEqual([]);
  });
});

describe('compareWithCompetitors', () => {
  const fx = new Map([['USD', '80']]);

  it('берёт последнее проверенное наблюдение каждого источника и считает позицию', () => {
    const c = compareWithCompetitors('1000', [
      obs({ id: 1, price: '1500', observedAt: '2026-09-01', sourceName: 'А' }),
      obs({ id: 2, price: '1200', observedAt: '2026-11-01', sourceName: 'А' }),
      obs({ id: 3, price: '10', currency: 'USD', observedAt: '2026-11-02', sourceName: 'Б' }), // 800 ₽
      obs({ id: 4, price: '50', observedAt: '2026-11-03', sourceName: 'В', verified: false }),
    ], fx);
    expect(c.offers.map((o) => o.priceRub)).toEqual(['800.00', '1200.00']);
    expect(c.min).toBe('800.00');
    expect(c.max).toBe('1200.00');
    expect(c.median).toBe('1000.00');
    expect(c.ownVsMedianPct).toBe('0.00');
    expect(c.ownVsMinPct).toBe('25.00');
    expect(c.unverifiedCount).toBe(1);
  });

  it('без данных показатели неизвестны (null), а не нули', () => {
    const c = compareWithCompetitors('1000', [], fx);
    expect(c.offers).toEqual([]);
    expect(c.median).toBeNull();
    expect(c.ownVsMedianPct).toBeNull();
  });

  it('исключает предложения в валюте без курса', () => {
    const c = compareWithCompetitors('1000', [obs({ id: 1, price: '10', currency: 'EUR', observedAt: '2026-11-01' })], fx);
    expect(c.offers).toEqual([]);
    expect(c.excluded[0].reason).toMatch(/EUR/);
  });
});

describe('computeFlags', () => {
  const econ = (over = {}) =>
    calculateUnitEconomics({ purchasePrice: '1000', purchaseCurrency: 'RUB', fxRate: null, sellPrice: '1100', logisticsCost: '0', dutyPct: '0', commissionPct: '0', adCost: '0', taxPct: '0', otherCost: '0', ...over });
  const empty = compareWithCompetitors(null, [], new Map());

  it('низкая маржа и отсутствие рыночных данных', () => {
    const codes = computeFlags({ isDemo: false, economics: econ(), competitors: empty, priceChanges: [] }).map((f) => f.code);
    expect(codes).toEqual(['LOW_MARGIN', 'NO_MARKET_DATA']);
  });

  it('отрицательная маржа — critical; демо помечается', () => {
    const flags = computeFlags({ isDemo: true, economics: econ({ sellPrice: '900' }), competitors: empty, priceChanges: [] });
    expect(flags.find((f) => f.code === 'NEGATIVE_MARGIN')?.severity).toBe('critical');
    expect(flags.some((f) => f.code === 'DEMO_DATA')).toBe(true);
  });

  it('устаревшие данные конкурентов и цена выше рынка', () => {
    const comp = compareWithCompetitors('1500', [obs({ id: 1, price: '1000', observedAt: '2026-01-01' })], new Map());
    const flags = computeFlags({ isDemo: false, economics: econ({ sellPrice: '1500' }), competitors: comp, priceChanges: [], now: new Date('2026-12-01') });
    const codes = flags.map((f) => f.code);
    expect(codes).toContain('STALE_MARKET_DATA');
    expect(codes).toContain('PRICE_ABOVE_MARKET');
  });
});
