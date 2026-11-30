import { describe, expect, it } from 'vitest';

import {
  hostHslTokenPattern,
  isHostHslToken,
  isModuleOnlyVariable,
  toHostTokenValue,
  toHslTriplet,
  toScopedValue,
} from './color';

describe('isHostHslToken', () => {
  it('recognises the host base tokens and generated shades', () => {
    for (const name of [
      '--primary',
      '--background',
      '--card-foreground',
      '--sidebar',
      '--sidebar-deep',
      '--primary-500',
      '--destructive-50',
    ]) {
      expect(isHostHslToken(name)).toBe(true);
    }
  });

  it('rejects module-only and unknown names', () => {
    for (const name of [
      '--chart-1',
      '--status-done',
      '--sidebar-accent',
      '--radius',
      '--primary-5',
      'primary',
    ]) {
      expect(isHostHslToken(name)).toBe(false);
    }
  });

  it('agrees with the exported regex source', () => {
    const pattern = new RegExp(hostHslTokenPattern());
    for (const name of [
      '--primary',
      '--accent',
      '--accent-foreground',
      '--sidebar',
      '--primary-500',
      '--chart-1',
      '--sidebar-accent',
      '--radius',
      '--primary-5',
      '--xprimary',
      '--primaryx',
    ]) {
      expect(pattern.test(name)).toBe(isHostHslToken(name));
    }
  });
});

describe('isModuleOnlyVariable', () => {
  it('covers the variables only this module defines', () => {
    for (const name of [
      '--chart-3',
      '--status-failed',
      '--sidebar-foreground',
      '--sidebar-ring',
      '--elevation-card',
      '--card-glass',
      '--at-font-scale',
    ]) {
      expect(isModuleOnlyVariable(name)).toBe(true);
    }
  });

  it('excludes host tokens and unrelated names', () => {
    for (const name of [
      '--sidebar',
      '--sidebar-deep',
      '--primary',
      '--radius',
      '--font-family',
    ]) {
      expect(isModuleOnlyVariable(name)).toBe(false);
    }
  });
});

describe('toHslTriplet', () => {
  it('converts hex colours', () => {
    expect(toHslTriplet('#ffffff')).toBe('0 0% 100%');
    expect(toHslTriplet('#000')).toBe('0 0% 0%');
    expect(toHslTriplet('#ff0000')).toBe('0 100% 50%');
    expect(toHslTriplet('#1677ff')).toBe('215.02 100% 54.31%');
    expect(toHslTriplet('#fffefa')).toBe('48 100% 99.02%');
    expect(toHslTriplet('#FFD60A')).toBe('49.96 100% 51.96%');
    expect(toHslTriplet('#ff000080')).toBe('0 100% 50% / 0.502');
    expect(toHslTriplet('#f008')).toBe('0 100% 50% / 0.533');
  });

  it('converts rgb() in both syntaxes', () => {
    expect(toHslTriplet('rgb(255, 0, 0)')).toBe('0 100% 50%');
    expect(toHslTriplet('rgb(0 128 0)')).toBe('120 100% 25.1%');
    expect(toHslTriplet('rgba(0, 0, 255, 0.5)')).toBe('240 100% 50% / 0.5');
    expect(toHslTriplet('rgb(100% 0% 0% / 25%)')).toBe('0 100% 50% / 0.25');
  });

  it('unwraps hsl() and keeps existing triplets verbatim', () => {
    expect(toHslTriplet('hsl(212 100% 45%)')).toBe('212 100% 45%');
    expect(toHslTriplet('hsl(212deg, 100%, 45%)')).toBe('212 100% 45%');
    expect(toHslTriplet('hsla(0.5turn 50% 50% / 0.3)')).toBe(
      '180 50% 50% / 0.3',
    );
    expect(toHslTriplet('212 100% 45%')).toBe('212 100% 45%');
    expect(toHslTriplet('  240deg 5.88% 90%  ')).toBe('240deg 5.88% 90%');
    expect(toHslTriplet('0 0% 0% / 45%')).toBe('0 0% 0% / 45%');
  });

  it('converts oklch() and oklab()', () => {
    expect(toHslTriplet('oklch(1 0 0)')).toBe('0 0% 100%');
    expect(toHslTriplet('oklch(0 0 0)')).toBe('0 0% 0%');
    expect(toHslTriplet('oklch(100% 0 0deg)')).toBe('0 0% 100%');
    // 无彩色：色相无意义，饱和度为 0，亮度单调。
    const grey = toHslTriplet('oklch(0.556 0 0)');
    expect(grey).toMatch(/^0 0% \d+(\.\d+)?%$/);
    // sRGB 红 = oklch(62.8% 0.2577 29.23)。
    const red = toHslTriplet('oklch(62.8% 0.2577 29.23)');
    const [h, s, l] = (red ?? '').split(' ').map((n) => Number.parseFloat(n));
    expect(h === undefined || (h > 1 && h < 359)).toBe(false);
    expect(s).toBeGreaterThan(98);
    expect(l).toBeGreaterThan(49);
    expect(l).toBeLessThan(51);
    // oklab 的同一颜色给出同一结果。
    const viaLab = toHslTriplet('oklab(0.628 0.2249 0.1258)');
    const [h2, s2, l2] = (viaLab ?? '')
      .split(' ')
      .map((n) => Number.parseFloat(n));
    expect(h2 === undefined || (h2 > 1 && h2 < 359)).toBe(false);
    expect(s2).toBeGreaterThan(98);
    expect(Math.abs((l2 ?? 0) - (l ?? 0))).toBeLessThan(1);
    expect(toHslTriplet('oklch(0.7 0.1 200 / 50%)')).toMatch(/ \/ 0\.5$/);
  });

  it('knows the three keywords that need no colour table', () => {
    expect(toHslTriplet('white')).toBe('0 0% 100%');
    expect(toHslTriplet('BLACK')).toBe('0 0% 0%');
    expect(toHslTriplet('transparent')).toBe('0 0% 0% / 0');
  });

  it('returns null for anything it cannot parse', () => {
    for (const value of [
      '',
      'rebeccapurple',
      'var(--brand)',
      'color-mix(in oklab, red, blue)',
      '#12',
      'rgb(1 2)',
      'hsl(a b c)',
    ]) {
      expect(toHslTriplet(value)).toBeNull();
    }
  });
});

describe('toHostTokenValue / toScopedValue', () => {
  it('falls back to relative colour syntax so hsl(var(--x)) stays valid', () => {
    expect(toHostTokenValue('#ff0000')).toBe('0 100% 50%');
    expect(toHostTokenValue(' rebeccapurple ')).toBe(
      'from rebeccapurple h s l',
    );
    expect(toHostTokenValue('var(--brand)')).toBe('from var(--brand) h s l');
  });

  it('converts only host HSL tokens', () => {
    expect(toScopedValue('--primary', '#ff0000')).toBe('0 100% 50%');
    expect(toScopedValue('--chart-1', '#ff0000')).toBe('#ff0000');
    expect(toScopedValue('--radius', '0.5rem')).toBe('0.5rem');
    expect(toScopedValue('--sidebar-accent', '#eae8de')).toBe('#eae8de');
  });
});
