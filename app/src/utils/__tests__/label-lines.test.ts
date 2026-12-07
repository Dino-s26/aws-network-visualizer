import { describe, it, expect } from 'vitest';
import {
  EXPANDED_MAX_HEIGHT,
  PREFIX_CHIPS_PER_ROW,
  estimateLabelHalfHeight,
  isPrefixLine,
  labelRowCount,
  splitLabelLines,
} from '../label-lines';

// Documentation ranges only (RFC 5737 / 3849).
const prefixes = (n: number) => Array.from({ length: n }, (_, i) => `198.51.${i}.0/24`);
const label = (n: number) => ['Allowed Prefixes (advertised)', 'gateway-name', ...prefixes(n), 'State: associated'];

describe('isPrefixLine', () => {
  it('accepts IPv4 and IPv6 prefixes, with stray whitespace', () => {
    expect(isPrefixLine('198.51.100.0/24')).toBe(true);
    expect(isPrefixLine('  198.51.100.0/24  ')).toBe(true);
    expect(isPrefixLine('2001:db8::/32')).toBe(true);
  });

  it('rejects titles, ids and status lines', () => {
    for (const line of ['Allowed Prefixes (advertised)', 'State: associated', 'tgw-0123456789abcdef0', 'VIF: available', '198.51.100.0', '']) {
      expect(isPrefixLine(line), line).toBe(false);
    }
  });
});

describe('splitLabelLines', () => {
  it('turns a list of two or more prefixes into a chip between the title and the status line', () => {
    const p = splitLabelLines(label(34));
    expect(p.chip).toBe(true);
    expect(p.prefixes).toEqual(prefixes(34));
    expect(p.before).toEqual([
      { text: 'Allowed Prefixes (advertised)', index: 0 },
      { text: 'gateway-name', index: 1 },
    ]);
    expect(p.after).toEqual([{ text: 'State: associated', index: 2 + 34 }]);
  });

  it('keeps a single prefix as a plain line, in place', () => {
    const p = splitLabelLines(label(1));
    expect(p.chip).toBe(false);
    expect(p.prefixes).toEqual([]);
    expect(p.before.map((l) => l.text)).toEqual(label(1));
  });

  it('never drops a line that is not a prefix, wherever it sits', () => {
    const lines = ['Title', ...prefixes(3), 'note: keep me', ...prefixes(2)];
    const p = splitLabelLines(lines);
    expect(p.after.map((l) => l.text)).toEqual(['note: keep me']);
    expect(p.prefixes).toHaveLength(5);
  });

  it('copes with an empty label', () => {
    expect(splitLabelLines([])).toEqual({ before: [], prefixes: [], after: [], chip: false });
  });
});

describe('labelRowCount', () => {
  it('counts a closed chip as one row', () => {
    expect(labelRowCount(splitLabelLines(label(34)), false)).toBe(3 + 1);
  });

  it('adds the chip rows when open', () => {
    expect(labelRowCount(splitLabelLines(label(34)), true)).toBe(3 + 1 + Math.ceil(34 / PREFIX_CHIPS_PER_ROW));
  });

  it('is the plain line count without a chip', () => {
    expect(labelRowCount(splitLabelLines(label(1)), true)).toBe(4);
  });
});

describe('estimateLabelHalfHeight', () => {
  it('never goes below the old single-line figure', () => {
    expect(estimateLabelHalfHeight(1, false)).toBe(14);
    expect(estimateLabelHalfHeight(0, false)).toBe(14);
  });

  it('grows with the number of visible lines', () => {
    expect(estimateLabelHalfHeight(8, false)).toBe((8 * 11 + 8) / 2);
    expect(estimateLabelHalfHeight(30, false)).toBeGreaterThan(estimateLabelHalfHeight(8, false));
  });

  it('caps an expanded list at the scroll height, because it scrolls instead of growing', () => {
    expect(estimateLabelHalfHeight(30, true)).toBe(EXPANDED_MAX_HEIGHT / 2);
    expect(estimateLabelHalfHeight(30, false)).toBeGreaterThan(EXPANDED_MAX_HEIGHT / 2);
  });

  it('a closed chip is far smaller than the old full list', () => {
    const closed = labelRowCount(splitLabelLines(label(28)), false);
    expect(estimateLabelHalfHeight(closed, false)).toBeLessThan(estimateLabelHalfHeight(label(28).length, false) / 2);
  });
});
