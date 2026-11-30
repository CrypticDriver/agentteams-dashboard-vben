import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  applyTheme,
  clearTheme,
  getScopedDeclarations,
  THEME_SCOPE_STYLE_ID,
} from './apply';
import { buildThemeInitScript } from './init-script';
import { THEME_STORAGE_KEY } from './types';

/**
 * The init script runs before the app boots; executing it here against the
 * jsdom document verifies the anti-flash behavior end to end.
 *
 * 原版断言 `<html>` 上的 `dark` 类 / `data-theme` / `color-scheme` / 内联变量；
 * 嵌进宿主后这些归宿主管，断言改成 `./apply` 的同一套写法（标记 + 作用域规则）。
 */

function runScript(storageValue: null | string, prefersDark = false) {
  localStorage.clear();
  if (storageValue !== null) {
    localStorage.setItem(THEME_STORAGE_KEY, storageValue);
  }
  // jsdom has no matchMedia; stub it to control the system preference.
  const original = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: prefersDark && query.includes('dark'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;

  const script = buildThemeInitScript(THEME_STORAGE_KEY);
  // Executing the generated inline script is the test target.
  // oxlint-disable-next-line no-eval -- 被测对象就是生成的内联脚本
  eval(script);
  window.matchMedia = original;
}

describe('buildThemeInitScript', () => {
  it('keeps fixed light after nightfall for new and retired scheduled preferences', () => {
    vi.setSystemTime(new Date(2026, 10, 7, 23));
    runScript(null, true);
    expect(document.documentElement.dataset.atTheme).toBe('light');
    runScript(
      JSON.stringify({ state: { themeId: 'scheduled' }, version: 0 }),
      true,
    );
    expect(document.documentElement.dataset.atTheme).toBe('light');
  });
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 7, 12));
    clearTheme();
    document.documentElement.className = '';
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.atTheme;
    delete document.documentElement.dataset.atFontScale;
    document.documentElement.style.cssText = '';
    localStorage.clear();
  });
  afterEach(() => vi.useRealTimers());

  it('is syntactically valid javascript', () => {
    expect(
      // oxlint-disable-next-line no-new-func, typescript/no-implied-eval -- 被测对象就是生成的内联脚本
      () => new Function(buildThemeInitScript(THEME_STORAGE_KEY)),
    ).not.toThrow();
  });

  it('defaults to fixed light regardless of OS preference', () => {
    runScript(null, true);
    expect(document.documentElement.dataset.atTheme).toBe('light');
  });

  it('never touches the host-owned dark class, data-theme or color-scheme', () => {
    const root = document.documentElement;
    root.dataset.theme = 'default';
    runScript(
      JSON.stringify({ state: { themeId: 'high-contrast' }, version: 0 }),
    );
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.dataset.theme).toBe('default');
    expect(root.style.colorScheme).toBe('');

    root.classList.add('dark');
    runScript(JSON.stringify({ state: { themeId: 'light' }, version: 0 }));
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.dataset.theme).toBe('default');
  });

  it('pre-paints fixed light at the night boundary', () => {
    vi.setSystemTime(new Date(2026, 10, 7, 19));
    runScript(null, false);
    expect(document.documentElement.dataset.atTheme).toBe('light');
  });

  it('pre-paints an explicit warm-white choice', () => {
    runScript(JSON.stringify({ state: { themeId: 'warm' } }));
    expect(document.documentElement.dataset.atTheme).toBe('warm');
    expect(document.documentElement.classList.contains('warm')).toBe(true);
    expect(document.documentElement.classList.contains('high-contrast')).toBe(
      false,
    );
  });

  it('applies the light theme when persisted', () => {
    runScript(
      JSON.stringify({
        state: { themeId: 'light', customThemes: [] },
        version: 0,
      }),
    );
    const root = document.documentElement;
    expect(root.dataset.atTheme).toBe('light');
    expect(root.classList.contains('warm')).toBe(false);
    expect(document.querySelector(`style#${THEME_SCOPE_STYLE_ID}`)).toBeNull();
  });

  it('applies the high-contrast class', () => {
    runScript(
      JSON.stringify({
        state: { themeId: 'high-contrast', customThemes: [] },
        version: 0,
      }),
    );
    const root = document.documentElement;
    expect(root.classList.contains('high-contrast')).toBe(true);
    expect(root.dataset.atTheme).toBe('high-contrast');
  });

  it('applies custom theme variables, radius and font size inside the .at-root scope', () => {
    runScript(
      JSON.stringify({
        state: {
          themeId: 'brand',
          customThemes: [
            {
              id: 'brand',
              name: 'Brand',
              base: 'dark',
              variables: {
                '--primary': '#1677ff',
                '--ring': '212 100% 45%',
                '--chart-1': '#ff0000',
              },
              radius: 0.75,
              fontSize: 18,
              fontFamily: 'serif',
            },
          ],
        },
        version: 0,
      }),
    );
    const root = document.documentElement;
    const scoped = getScopedDeclarations();
    // 宿主的 HSL token：交给浏览器换算（相对色语法）；已是三元组的原样。
    expect(scoped['--primary']).toBe('from #1677ff h s l');
    expect(scoped['--ring']).toBe('212 100% 45%');
    // 模块自有变量原样。
    expect(scoped['--chart-1']).toBe('#ff0000');
    expect(scoped['--radius']).toBe('0.75rem');
    expect(scoped['--at-font-scale']).toBe('1.125');
    expect(scoped['--spacing']).toBe('calc(0.25rem * 1.125)');
    expect(scoped['font-family']).toBe(
      'ui-serif, Georgia, Cambria, "Times New Roman", Times, serif',
    );
    expect(root.dataset.atFontScale).toBe('1.125');
    expect(root.dataset.atTheme).toBe('brand');
    // <html> 上什么都没内联。
    expect(root.style.getPropertyValue('--primary')).toBe('');
    expect(root.style.getPropertyValue('--radius')).toBe('');
    expect(root.style.fontSize).toBe('');
  });

  it('hands the scope rule over to applyTheme', () => {
    const theme = {
      id: 'brand',
      name: 'Brand',
      base: 'light' as const,
      variables: { '--primary': '#1677ff' },
      radius: 0.75,
    };
    runScript(
      JSON.stringify({
        state: { themeId: 'brand', customThemes: [theme] },
        version: 0,
      }),
    );
    applyTheme(theme);
    // 同一个 <style>，值换成算好的三元组。
    expect(
      document.querySelectorAll(`style#${THEME_SCOPE_STYLE_ID}`),
    ).toHaveLength(1);
    expect(getScopedDeclarations()).toEqual({
      '--primary': '215.02 100% 54.31%',
      '--radius': '0.75rem',
    });
  });

  it('follows the system preference when themeId is system', () => {
    runScript(
      JSON.stringify({ state: { themeId: 'system' }, version: 0 }),
      false,
    );
    expect(document.documentElement.dataset.atTheme).toBe('light');

    runScript(
      JSON.stringify({ state: { themeId: 'system' }, version: 0 }),
      true,
    );
    expect(document.documentElement.dataset.atTheme).toBe('dark');
  });

  it('survives corrupted storage without throwing', () => {
    expect(() => runScript('{broken')).not.toThrow();
    // The script bails out inside its try/catch: nothing applied, no crash.
    expect(Object.hasOwn(document.documentElement.dataset, 'atTheme')).toBe(
      false,
    );
  });
});
