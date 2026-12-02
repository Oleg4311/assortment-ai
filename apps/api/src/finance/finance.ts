/**
 * Финансовая модель единицы товара.
 *
 * Чистые функции без доступа к БД и сети. Все деньги — Decimal (decimal.js),
 * числа с плавающей точкой не используются. Вход и выход — строки/Decimal,
 * чтобы значения не теряли точность при передаче через JSON.
 *
 * ВАЖНО: «маржинальный доход» (contribution) = цена продажи минус переменные
 * расходы на единицу. Это НЕ чистая прибыль: постоянные расходы компании
 * (аренда, зарплаты, склад) сюда не входят. Количество в сценариях задаёт
 * пользователь — это не прогноз спроса.
 */
import Decimal from 'decimal.js';

/** Версия формул. Меняется при любом изменении логики расчётов; сохраняется вместе с AI-анализом. */
export const CALC_VERSION = '1.0.0';

export type Num = Decimal.Value;

export interface UnitEconomicsInput {
  /** Закупочная цена за единицу в валюте закупки */
  purchasePrice: Num;
  purchaseCurrency: string;
  /** Курс: рублей за 1 единицу валюты закупки. Для RUB не нужен. null — курс неизвестен. */
  fxRate: Num | null;
  /** Цена продажи за единицу, ₽. null — не задана. */
  sellPrice: Num | null;
  /** Логистика на единицу, ₽ */
  logisticsCost: Num;
  /** Пошлина, % от закупочной стоимости в рублях */
  dutyPct: Num;
  /** Комиссия площадки, % от цены продажи */
  commissionPct: Num;
  /** Реклама на единицу, ₽ */
  adCost: Num;
  /** Налог, % от цены продажи (выручки) */
  taxPct: Num;
  /** Прочие расходы на единицу, ₽ */
  otherCost: Num;
}

export type MissingInput = 'fxRate' | 'sellPrice';

export interface UnitEconomics {
  calcVersion: string;
  currency: 'RUB';
  /** Какие входные данные отсутствуют; зависящие от них показатели равны null */
  missing: MissingInput[];
  purchaseCostRub: string | null;
  duty: string | null;
  logistics: string;
  /** Себестоимость поступления на склад: закупка + пошлина + логистика */
  landedCost: string | null;
  commission: string | null;
  advertising: string;
  tax: string | null;
  otherCost: string;
  /** Сумма всех расходов на единицу */
  totalUnitCost: string | null;
  sellPrice: string | null;
  /** Маржинальный доход с единицы (НЕ чистая прибыль) */
  contributionPerUnit: string | null;
  /** Маржинальность = маржинальный доход / цена продажи, % */
  marginPct: string | null;
  /** Цена продажи, при которой маржинальный доход с единицы равен нулю */
  breakEvenPrice: string | null;
}

const ZERO = new Decimal(0);
const HUNDRED = new Decimal(100);

/** Округление денег до копеек (ROUND_HALF_UP) и сериализация в строку */
export function money(value: Decimal): string {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function pct(value: Decimal): string {
  return value.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
}

function d(value: Num): Decimal {
  return new Decimal(value);
}

function assertNonNegative(name: string, value: Decimal): void {
  if (!value.isFinite() || value.isNegative()) {
    throw new RangeError(`${name} должно быть неотрицательным числом`);
  }
}

export function calculateUnitEconomics(input: UnitEconomicsInput): UnitEconomics {
  const purchase = d(input.purchasePrice);
  const logistics = d(input.logisticsCost);
  const duty = d(input.dutyPct);
  const commissionPct = d(input.commissionPct);
  const ad = d(input.adCost);
  const taxPct = d(input.taxPct);
  const other = d(input.otherCost);

  assertNonNegative('purchasePrice', purchase);
  assertNonNegative('logisticsCost', logistics);
  assertNonNegative('dutyPct', duty);
  assertNonNegative('commissionPct', commissionPct);
  assertNonNegative('adCost', ad);
  assertNonNegative('taxPct', taxPct);
  assertNonNegative('otherCost', other);

  const missing: MissingInput[] = [];

  let fx: Decimal | null;
  if (input.purchaseCurrency === 'RUB') {
    fx = new Decimal(1);
  } else if (input.fxRate === null || input.fxRate === undefined) {
    fx = null;
    missing.push('fxRate');
  } else {
    fx = d(input.fxRate);
    if (!fx.isFinite() || fx.lte(0)) throw new RangeError('fxRate должен быть положительным');
  }

  let sell: Decimal | null = null;
  if (input.sellPrice !== null && input.sellPrice !== undefined) {
    sell = d(input.sellPrice);
    assertNonNegative('sellPrice', sell);
  } else {
    missing.push('sellPrice');
  }

  const purchaseRub = fx ? purchase.mul(fx) : null;
  const dutyAmount = purchaseRub ? purchaseRub.mul(duty).div(HUNDRED) : null;
  const landed = purchaseRub && dutyAmount ? purchaseRub.add(dutyAmount).add(logistics) : null;

  const commission = sell ? sell.mul(commissionPct).div(HUNDRED) : null;
  const tax = sell ? sell.mul(taxPct).div(HUNDRED) : null;

  const totalUnitCost =
    landed && commission && tax ? landed.add(commission).add(ad).add(tax).add(other) : null;

  const contribution = sell && totalUnitCost ? sell.sub(totalUnitCost) : null;
  const marginPct = contribution && sell && sell.gt(0) ? contribution.div(sell).mul(HUNDRED) : null;

  // P - P*(c+t)/100 - (landed + ad + other) = 0  =>  P = (landed + ad + other) / (1 - (c+t)/100)
  let breakEven: Decimal | null = null;
  if (landed) {
    const share = commissionPct.add(taxPct).div(HUNDRED);
    const denominator = new Decimal(1).sub(share);
    if (denominator.gt(0)) {
      breakEven = landed.add(ad).add(other).div(denominator);
    }
  }

  return {
    calcVersion: CALC_VERSION,
    currency: 'RUB',
    missing,
    purchaseCostRub: purchaseRub ? money(purchaseRub) : null,
    duty: dutyAmount ? money(dutyAmount) : null,
    logistics: money(logistics),
    landedCost: landed ? money(landed) : null,
    commission: commission ? money(commission) : null,
    advertising: money(ad),
    tax: tax ? money(tax) : null,
    otherCost: money(other),
    totalUnitCost: totalUnitCost ? money(totalUnitCost) : null,
    sellPrice: sell ? money(sell) : null,
    contributionPerUnit: contribution ? money(contribution) : null,
    marginPct: marginPct ? pct(marginPct) : null,
    breakEvenPrice: breakEven ? money(breakEven) : null,
  };
}

export interface ScenarioInput {
  /** Количество единиц, которое ЗАДАЁТ ПОЛЬЗОВАТЕЛЬ. Не прогноз спроса. */
  units: number;
  /** Разовые расходы на партию (сертификация, тестовая закупка и т.п.), ₽ */
  fixedCosts?: Num;
}

export interface ScenarioResult {
  units: number;
  fixedCosts: string;
  revenue: string;
  variableCosts: string;
  /** Суммарный маржинальный доход партии до вычета разовых расходов */
  contribution: string;
  /** Маржинальный доход после вычета разовых расходов партии (всё ещё не чистая прибыль компании) */
  contributionAfterFixed: string;
  /** Сколько единиц нужно продать, чтобы покрыть разовые расходы; null, если доход с единицы ≤ 0 */
  unitsToCoverFixed: number | null;
  disclaimer: string;
}

export const SCENARIO_DISCLAIMER =
  'Сценарий построен на количестве, заданном пользователем. Это не прогноз спроса и не чистая прибыль: постоянные расходы компании не учтены.';

export function calculateScenario(economics: UnitEconomics, scenario: ScenarioInput): ScenarioResult | null {
  if (!Number.isInteger(scenario.units) || scenario.units < 0) {
    throw new RangeError('units должно быть неотрицательным целым числом');
  }
  if (economics.sellPrice === null || economics.totalUnitCost === null || economics.contributionPerUnit === null) {
    return null;
  }
  const fixed = d(scenario.fixedCosts ?? 0);
  assertNonNegative('fixedCosts', fixed);
  const units = new Decimal(scenario.units);
  const revenue = d(economics.sellPrice).mul(units);
  const variable = d(economics.totalUnitCost).mul(units);
  const contribution = revenue.sub(variable);
  const perUnit = d(economics.contributionPerUnit);
  const unitsToCover = fixed.isZero()
    ? 0
    : perUnit.gt(0)
      ? fixed.div(perUnit).ceil().toNumber()
      : null;
  return {
    units: scenario.units,
    fixedCosts: money(fixed),
    revenue: money(revenue),
    variableCosts: money(variable),
    contribution: money(contribution),
    contributionAfterFixed: money(contribution.sub(fixed)),
    unitsToCoverFixed: unitsToCover,
    disclaimer: SCENARIO_DISCLAIMER,
  };
}

/** Перевод суммы в рубли по курсу; null, если курс неизвестен */
export function convertToRub(amount: Num, currency: string, fxRate: Num | null): Decimal | null {
  if (currency === 'RUB') return d(amount);
  if (fxRate === null || fxRate === undefined) return null;
  return d(amount).mul(d(fxRate));
}

/** Процентная разница (a - b) / b * 100 со знаком; null, если b = 0 */
export function percentDiff(a: Num, b: Num): string | null {
  const base = d(b);
  if (base.isZero()) return null;
  return pct(d(a).sub(base).div(base).mul(HUNDRED));
}

export function medianOf(values: Decimal[]): Decimal | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((x, y) => x.comparedTo(y));
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : sorted[mid - 1].add(sorted[mid]).div(2);
}

export { ZERO as DECIMAL_ZERO };
