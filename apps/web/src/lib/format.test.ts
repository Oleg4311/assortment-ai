import { describe, expect, it } from 'vitest';
import { bound, marginTone, money, pct, rub, signedPct, UNKNOWN } from './format';

describe('форматирование', () => {
  it('неизвестные значения не превращаются в ноль', () => {
    expect(rub(null)).toBe(UNKNOWN);
    expect(pct(null)).toBe(UNKNOWN);
    expect(signedPct(undefined)).toBe(UNKNOWN);
  });
  it('рубли и проценты в русской локали', () => {
    expect(rub('1234.5').replace(/\s/g, ' ')).toBe('1 234,50 ₽');
    expect(pct('16.67').replace(/\s/g, ' ')).toBe('16,67 %');
    expect(signedPct('10').startsWith('+')).toBe(true);
    expect(money('6.5', 'USD')).toContain('$');
  });
  it('границы подписываются только у известных значений приблизительного расчёта', () => {
    expect(bound('≥', '10', '10,00 ₽', true)).toBe('≥ 10,00 ₽');
    expect(bound('≥', '10', '10,00 ₽', false)).toBe('10,00 ₽');
    expect(bound('≤', null, UNKNOWN, true)).toBe(UNKNOWN);
  });
  it('тон маржинальности', () => {
    expect(marginTone(null)).toBe('muted');
    expect(marginTone('-1')).toBe('bad');
    expect(marginTone('5')).toBe('warn');
    expect(marginTone('25')).toBe('good');
  });
});
