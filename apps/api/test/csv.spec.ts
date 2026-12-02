import { csvCell, neutralizeFormula, normalizeDecimal, parseCsv, CsvParseError } from '../src/common/csv';

describe('защита от formula injection', () => {
  it.each(['=1+1', '+7 999', '-2+3', '@SUM(A1)', '\tcmd', '\rcmd'])('нейтрализует %j', (v) => {
    const r = neutralizeFormula(v);
    expect(r.changed).toBe(true);
    expect(r.value.startsWith("'")).toBe(true);
  });
  it('не трогает обычный текст', () => {
    expect(neutralizeFormula('PLA 1.75')).toEqual({ value: 'PLA 1.75', changed: false });
  });
  it('csvCell экранирует и кавычки, и формулы', () => {
    expect(csvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell(null)).toBe('');
  });
});

describe('parseCsv', () => {
  it('определяет разделитель ; и убирает BOM', () => {
    const p = parseCsv(Buffer.from('﻿SKU;Name\nA1;Тест\n', 'utf8'));
    expect(p.headers).toEqual(['sku', 'name']);
    expect(p.rows).toEqual([{ sku: 'A1', name: 'Тест' }]);
  });
  it('ошибка на пустом и бинарном файле, и на неверном числе колонок', () => {
    expect(() => parseCsv(Buffer.from(''))).toThrow(CsvParseError);
    expect(() => parseCsv(Buffer.from([0x50, 0x4b, 0x00, 0x03]))).toThrow(CsvParseError);
    expect(() => parseCsv(Buffer.from('a,b\n1,2,3\n'))).toThrow(CsvParseError);
  });
  it('normalizeDecimal', () => {
    expect(normalizeDecimal('1 234,50')).toBe('1234.50');
    expect(normalizeDecimal('12.5')).toBe('12.5');
    expect(normalizeDecimal('-5')).toBeNull();
    expect(normalizeDecimal('abc')).toBeNull();
  });
});
