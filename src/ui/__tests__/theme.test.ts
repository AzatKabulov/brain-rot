import { ICONS, LARGE_PAIRS, MIN_TARGET, TEXT_PAIRS, color, columnsFor, contrast, font, luminance, type } from '../theme';

describe('contrast', () => {
  test('matches the WCAG reference values', () => {
    expect(contrast('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(contrast('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(luminance('#FFFFFF')).toBeCloseTo(1, 5);
    // #767676 on white is the well-known smallest grey that passes AA for body text
    expect(contrast('#767676', '#FFFFFF')).toBeGreaterThan(4.5);
    expect(contrast('#777777', '#FFFFFF')).toBeLessThan(4.6);
  });

  test.each(TEXT_PAIRS.map((p) => [p.name, p.fg, p.bg]))('%s meets AA (4.5:1)', (_name, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  });

  test.each(LARGE_PAIRS.map((p) => [p.name, p.fg, p.bg]))('%s meets the 3:1 needed for large text and graphics', (_name, fg, bg) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(3);
  });

  test('the bright brand pink is kept out of small text: it would fail', () => {
    expect(contrast(color.accent, color.bg)).toBeLessThan(4.5);
    expect(contrast(color.accentStrong, color.bg)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('tokens', () => {
  test('every color is a six-digit hex or an rgba overlay', () => {
    for (const [name, value] of Object.entries(color)) {
      expect(value).toMatch(name === 'overlay' ? /^rgba\(/ : /^#[0-9A-F]{6}$/);
    }
  });

  test('line heights leave room for the text, and sizes never go below 12', () => {
    for (const role of Object.values(type)) {
      expect(role.line).toBeGreaterThanOrEqual(role.size);
      expect(role.size).toBeGreaterThanOrEqual(12);
    }
  });

  test('touch targets are at least 44 points', () => {
    expect(MIN_TARGET).toBeGreaterThanOrEqual(44);
  });

  test('font names are distinct, and every icon has a ligature name', () => {
    expect(new Set(Object.values(font)).size).toBe(Object.values(font).length);
    for (const ligature of Object.values(ICONS)) expect(ligature).toMatch(/^[a-z0-9_]+$/);
  });
});

describe('columns for large text', () => {
  test('tiles get fewer and wider as text grows, so no word is cut in the middle', () => {
    expect([1, 1.15, 1.29].map((scale) => columnsFor(scale))).toEqual([3, 3, 3]);
    expect([1.3, 1.5, 1.74].map((scale) => columnsFor(scale))).toEqual([2, 2, 2]);
    expect([1.75, 2, 3].map((scale) => columnsFor(scale))).toEqual([1, 1, 1]);
  });

  test('a grid that is normally two wide never gets more than two', () => {
    expect(columnsFor(1, 2)).toBe(2);
    expect(columnsFor(1.5, 2)).toBe(2);
    expect(columnsFor(2, 2)).toBe(1);
  });

  test('never goes up as text gets bigger', () => {
    let last = Infinity;
    for (let scale = 0.8; scale <= 3; scale += 0.05) {
      const columns = columnsFor(scale);
      expect(columns).toBeLessThanOrEqual(last);
      last = columns;
    }
  });
});
