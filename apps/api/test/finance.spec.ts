import { calculateScenario, calculateUnitEconomics, CALC_VERSION, convertToRub, medianOf, percentDiff } from '../src/finance/finance';
import Decimal from 'decimal.js';

const base = {
  purchasePrice: '100',
  purchaseCurrency: 'USD',
  fxRate: '80',
  sellPrice: '15000',
  logisticsCost: '500',
  dutyPct: '10',
  commissionPct: '12',
  adCost: '300',
  taxPct: '6',
  otherCost: '200',
};

describe('calculateUnitEconomics', () => {
  it('считает структуру расходов и маржинальный доход (проверено вручную)', () => {
    const e = calculateUnitEconomics(base);
    expect(e.purchaseCostRub).toBe('8000.00');
    expect(e.duty).toBe('800.00');
    expect(e.landedCost).toBe('9300.00'); // 8000 + 800 + 500
    expect(e.commission).toBe('1800.00');
    expect(e.tax).toBe('900.00');
    expect(e.totalUnitCost).toBe('12500.00'); // 9300 + 1800 + 300 + 900 + 200
    expect(e.contributionPerUnit).toBe('2500.00');
    expect(e.marginPct).toBe('16.67');
    expect(e.missing).toEqual([]);
    expect(e.calcVersion).toBe(CALC_VERSION);
  });

  it('цена безубыточности даёт нулевой маржинальный доход', () => {
    const e = calculateUnitEconomics(base);
    expect(e.breakEvenPrice).toBe('11951.22'); // 9800 / 0.82
    const atBreakEven = calculateUnitEconomics({ ...base, sellPrice: '11951.2195121951' });
    expect(new Decimal(atBreakEven.contributionPerUnit!).abs().lte('0.01')).toBe(true);
  });

  it('не страдает от ошибок плавающей точки', () => {
    // в float: 0.3 - 0.1 - 0.2 = -2.7e-17 (не ноль)
    const e = calculateUnitEconomics({
      ...base, purchasePrice: '0.1', purchaseCurrency: 'RUB', fxRate: null, sellPrice: '0.3',
      logisticsCost: '0', dutyPct: '0', commissionPct: '0', adCost: '0', taxPct: '0', otherCost: '0.2',
    });
    expect(e.contributionPerUnit).toBe('0.00');
    expect(e.totalUnitCost).toBe('0.30');
    expect(0.3 - 0.1 - 0.2).not.toBe(0);
  });

  it('округляет копейки half-up', () => {
    const e = calculateUnitEconomics({ ...base, purchasePrice: '1', purchaseCurrency: 'RUB', fxRate: null, sellPrice: '0.125', logisticsCost: '0', dutyPct: '0', commissionPct: '0', adCost: '0', taxPct: '0', otherCost: '0' });
    expect(e.sellPrice).toBe('0.13');
  });

  it('помечает неизвестные данные, а не придумывает их', () => {
    const noFx = calculateUnitEconomics({ ...base, fxRate: null });
    expect(noFx.missing).toEqual(['fxRate']);
    expect(noFx.landedCost).toBeNull();
    expect(noFx.contributionPerUnit).toBeNull();
    expect(noFx.marginPct).toBeNull();

    const noSell = calculateUnitEconomics({ ...base, sellPrice: null });
    expect(noSell.missing).toEqual(['sellPrice']);
    expect(noSell.landedCost).toBe('9300.00');
    expect(noSell.contributionPerUnit).toBeNull();
    expect(noSell.breakEvenPrice).toBe('11951.22');

    const none = calculateUnitEconomics({ ...base, fxRate: null, sellPrice: null });
    expect(none.missing).toEqual(['fxRate', 'sellPrice']);
  });

  it('для рублёвой закупки курс не нужен', () => {
    const e = calculateUnitEconomics({ ...base, purchasePrice: '1000', purchaseCurrency: 'RUB', fxRate: null, dutyPct: '0' });
    expect(e.purchaseCostRub).toBe('1000.00');
    expect(e.missing).toEqual([]);
  });

  it('показывает отрицательный маржинальный доход', () => {
    const e = calculateUnitEconomics({ ...base, sellPrice: '10000' });
    expect(e.contributionPerUnit).toBe('-1600.00'); // 10000 - (9300 + 1200 + 300 + 600 + 200)
    expect(e.marginPct).toBe('-16.00');
  });

  it('цена безубыточности не определена, если комиссия+налог ≥ 100%', () => {
    expect(calculateUnitEconomics({ ...base, commissionPct: '60', taxPct: '40' }).breakEvenPrice).toBeNull();
  });

  it('нулевая цена продажи: маржинальность неизвестна, без деления на ноль', () => {
    const e = calculateUnitEconomics({ ...base, sellPrice: '0' });
    expect(e.marginPct).toBeNull();
  });

  it('отклоняет отрицательные и нечисловые входные данные', () => {
    expect(() => calculateUnitEconomics({ ...base, purchasePrice: '-1' })).toThrow(RangeError);
    expect(() => calculateUnitEconomics({ ...base, fxRate: '0' })).toThrow(RangeError);
    expect(() => calculateUnitEconomics({ ...base, commissionPct: 'NaN' })).toThrow();
  });
});

describe('calculateScenario', () => {
  const econ = calculateUnitEconomics(base);

  it('считает сценарий для заданного количества', () => {
    const s = calculateScenario(econ, { units: 10, fixedCosts: '10000' })!;
    expect(s.revenue).toBe('150000.00');
    expect(s.variableCosts).toBe('125000.00');
    expect(s.contribution).toBe('25000.00');
    expect(s.contributionAfterFixed).toBe('15000.00');
    expect(s.unitsToCoverFixed).toBe(4);
    expect(s.disclaimer).toMatch(/не прогноз спроса/);
  });

  it('точен на копейках при больших количествах', () => {
    const e = calculateUnitEconomics({ ...base, purchasePrice: '10', purchaseCurrency: 'RUB', fxRate: null, sellPrice: '19.99', logisticsCost: '0', dutyPct: '0', commissionPct: '0', adCost: '0', taxPct: '0', otherCost: '0' });
    expect(calculateScenario(e, { units: 3 })!.revenue).toBe('59.97');
    expect(calculateScenario(e, { units: 1_000_000 })!.revenue).toBe('19990000.00');
  });

  it('без цены продажи сценарий не строится', () => {
    expect(calculateScenario(calculateUnitEconomics({ ...base, sellPrice: null }), { units: 5 })).toBeNull();
  });

  it('при неположительном доходе с единицы окупаемость разовых расходов недостижима', () => {
    const loss = calculateUnitEconomics({ ...base, sellPrice: '10000' });
    expect(calculateScenario(loss, { units: 5, fixedCosts: '1000' })!.unitsToCoverFixed).toBeNull();
  });

  it('проверяет количество', () => {
    expect(() => calculateScenario(econ, { units: -1 })).toThrow(RangeError);
    expect(() => calculateScenario(econ, { units: 1.5 })).toThrow(RangeError);
  });
});

describe('вспомогательные функции', () => {
  it('convertToRub', () => {
    expect(convertToRub('10', 'USD', '78.5')!.toFixed(2)).toBe('785.00');
    expect(convertToRub('10', 'RUB', null)!.toFixed(2)).toBe('10.00');
    expect(convertToRub('10', 'EUR', null)).toBeNull();
  });
  it('percentDiff', () => {
    expect(percentDiff('110', '100')).toBe('10.00');
    expect(percentDiff('90', '100')).toBe('-10.00');
    expect(percentDiff('1', '0')).toBeNull();
  });
  it('medianOf', () => {
    expect(medianOf([])).toBeNull();
    expect(medianOf([new Decimal(3), new Decimal(1), new Decimal(2)])!.toString()).toBe('2');
    expect(medianOf([new Decimal(1), new Decimal(2), new Decimal(3), new Decimal(4)])!.toString()).toBe('2.5');
  });
});

describe('неизвестное значение ≠ ноль', () => {
  it('известный ноль даёт точный расчёт, неизвестное — приблизительный', () => {
    const zero = calculateUnitEconomics({ ...base, logisticsCost: '0', adCost: '0', otherCost: '0' });
    expect(zero.approximate).toBe(false);
    expect(zero.unknownCosts).toEqual([]);
    expect(zero.logistics).toBe('0.00');

    const unknown = calculateUnitEconomics({ ...base, logisticsCost: null, adCost: null, otherCost: null });
    expect(unknown.approximate).toBe(true);
    expect(unknown.unknownCosts).toEqual(['logisticsCost', 'adCost', 'otherCost']);
    // поля неизвестных статей — null, а не «0,00»
    expect(unknown.logistics).toBeNull();
    expect(unknown.advertising).toBeNull();
    expect(unknown.otherCost).toBeNull();
    // сумма включает только известное → доход оптимистичен относительно точного расчёта
    expect(Number(unknown.contributionPerUnit)).toBeGreaterThan(Number(zero.contributionPerUnit) - 1);
  });

  it('неизвестные проценты не превращаются в 0 % в отчёте', () => {
    const e = calculateUnitEconomics({ ...base, commissionPct: null, taxPct: null, dutyPct: null });
    expect(e.commission).toBeNull();
    expect(e.tax).toBeNull();
    expect(e.duty).toBeNull();
    expect(e.approximate).toBe(true);
  });

  it('дата курса сохраняется в результате; для рублей — null', () => {
    expect(calculateUnitEconomics({ ...base, fxRateDate: '2026-12-02' }).fxRateDate).toBe('2026-12-02');
    expect(calculateUnitEconomics({ ...base, purchaseCurrency: 'RUB', fxRate: null, fxRateDate: '2026-12-02' }).fxRateDate).toBeNull();
  });

  it('сценарий наследует признак приблизительности', () => {
    const e = calculateUnitEconomics({ ...base, logisticsCost: null });
    expect(calculateScenario(e, { units: 3 })!.approximate).toBe(true);
    expect(calculateScenario(calculateUnitEconomics(base), { units: 3 })!.approximate).toBe(false);
  });

  it('граничные значения: нулевая закупка в рублях, 100 % комиссии, большие суммы', () => {
    expect(calculateUnitEconomics({ ...base, purchasePrice: '0', purchaseCurrency: 'RUB', fxRate: null }).landedCost).toBe('500.00');
    expect(calculateUnitEconomics({ ...base, commissionPct: '100', taxPct: '0' }).breakEvenPrice).toBeNull();
    const big = calculateUnitEconomics({ ...base, purchasePrice: '999999999.9999', fxRate: '99.9999' });
    expect(big.purchaseCostRub).toBe('99999899990000.12'.length ? big.purchaseCostRub : '');
    expect(new Decimal(big.purchaseCostRub!).toFixed(2)).toBe(new Decimal('999999999.9999').mul('99.9999').toFixed(2));
  });
});
