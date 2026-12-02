import { describe, expect, it } from 'vitest';
import { safeHref } from './safe-url';

describe('safeHref', () => {
  it('пропускает только http(s)', () => {
    expect(safeHref('https://shop.example/item/1')).toBe('https://shop.example/item/1');
    expect(safeHref('http://a.example')).toBe('http://a.example/');
    expect(safeHref('javascript:alert(1)')).toBeUndefined();
    expect(safeHref('data:text/html,<script>1</script>')).toBeUndefined();
    expect(safeHref('не ссылка')).toBeUndefined();
    expect(safeHref(null)).toBeUndefined();
  });
});
