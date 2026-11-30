import type { ThemeDefinition } from './types';

import { beforeEach, describe, expect, it } from 'vitest';

import {
  applyTheme,
  clearTheme,
  getAppliedVariables,
  getScopedDeclarations,
  THEME_SCOPE_SELECTOR,
  THEME_SCOPE_STYLE_ID,
} from './apply';
import { BUILTIN_THEMES } from './themes';

/**
 * 原版断言的是 `<html>` 上的 `dark` 类 / `data-theme` / `color-scheme` / 内联变量。
 * 嵌进宿主后这些归宿主管（见 `./apply` 文件头），断言相应改成：
 * 宿主的东西一律不碰；标记写在 `<html>` 上；变量写进 `.at-root` 作用域规则。
 */
describe('applyTheme', () => {
  beforeEach(() => {
    clearTheme();
    const root = document.documentElement;
    root.className = '';
    root.removeAttribute('style');
    delete root.dataset.theme;
  });

  it('applies a light built-in theme without inline variables', () => {
    const light = BUILTIN_THEMES.find((t) => t.id === 'light')!;
    applyTheme(light);
    const root = document.documentElement;
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.dataset.atTheme).toBe('light');
    expect(getAppliedVariables()).toHaveLength(0);
    expect(getScopedDeclarations()).toEqual({});
  });

  it('never touches the host-owned dark class, data-theme or color-scheme', () => {
    const root = document.documentElement;
    const dark = BUILTIN_THEMES.find((t) => t.id === 'dark')!;
    const light = BUILTIN_THEMES.find((t) => t.id === 'light')!;

    // 宿主处于亮色：应用暗色主题不会替宿主加上 dark。
    root.dataset.theme = 'default';
    applyTheme(dark);
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.dataset.theme).toBe('default');
    expect(root.style.colorScheme).toBe('');
    expect(root.dataset.atTheme).toBe('dark');

    // 宿主处于暗色：应用亮色主题、清除主题都不会把 dark 摘掉。
    root.classList.add('dark');
    applyTheme(light);
    expect(root.classList.contains('dark')).toBe(true);
    clearTheme();
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.dataset.theme).toBe('default');
  });

  it('marks high-contrast and warm with their own classes', () => {
    const hc = BUILTIN_THEMES.find((t) => t.id === 'high-contrast')!;
    const warm = BUILTIN_THEMES.find((t) => t.id === 'warm')!;
    const root = document.documentElement;
    applyTheme(hc);
    expect(root.classList.contains('high-contrast')).toBe(true);
    expect(root.classList.contains('warm')).toBe(false);
    expect(root.dataset.atTheme).toBe('high-contrast');
    applyTheme(warm);
    expect(root.classList.contains('high-contrast')).toBe(false);
    expect(root.classList.contains('warm')).toBe(true);
    expect(root.dataset.atTheme).toBe('warm');
  });

  it('writes custom variables into the .at-root scope and cleans them when switching away', () => {
    const custom: ThemeDefinition = {
      id: 'brand',
      name: 'Brand',
      base: 'light',
      variables: { '--primary': '#1677ff', '--background': '#fefefe' },
      radius: 0.5,
      fontSize: 15,
      spacing: 0.25,
    };
    applyTheme(custom);
    const root = document.documentElement;

    // 宿主的基础 token 是 HSL 三元组：写进作用域前换算。
    const scoped = getScopedDeclarations();
    expect(scoped['--primary']).toBe('215.02 100% 54.31%');
    expect(scoped['--background']).toBe('0 0% 99.61%');
    expect(scoped['--radius']).toBe('0.5rem');
    expect(scoped['--at-font-scale']).toBe('0.9375');
    expect(scoped['--spacing']).toBe('calc(0.25rem * 0.9375)');
    expect(root.dataset.atFontScale).toBe('0.9375');
    expect(getAppliedVariables()).toEqual(
      expect.arrayContaining(['--primary', '--background']),
    );

    // 受管规则只有一条，选择器限定在 .at-root。
    const style = document.querySelector<HTMLStyleElement>(
      `style#${THEME_SCOPE_STYLE_ID}`,
    );
    const rules = [...(style?.sheet?.cssRules ?? [])] as CSSStyleRule[];
    expect(rules).toHaveLength(1);
    expect(rules[0]?.selectorText).toBe(THEME_SCOPE_SELECTOR);

    // <html> 上宿主自己的变量、根字号不被改写。
    expect(root.style.getPropertyValue('--primary')).toBe('');
    expect(root.style.getPropertyValue('--background')).toBe('');
    expect(root.style.getPropertyValue('--radius')).toBe('');
    expect(root.style.getPropertyValue('--spacing')).toBe('');
    expect(root.style.fontSize).toBe('');

    // Switching to a built-in theme must remove every override.
    const light = BUILTIN_THEMES.find((t) => t.id === 'light')!;
    applyTheme(light);
    expect(getScopedDeclarations()).toEqual({});
    expect(Object.hasOwn(root.dataset, 'atFontScale')).toBe(false);
    expect(getAppliedVariables()).toHaveLength(0);
  });

  it('keeps the spacing as-is when no font size is set', () => {
    applyTheme({ id: 'roomy', name: 'Roomy', base: 'light', spacing: 0.3 });
    expect(getScopedDeclarations()['--spacing']).toBe('0.3rem');
    expect(Object.hasOwn(document.documentElement.dataset, 'atFontScale')).toBe(
      false,
    );
  });

  it('leaves host variables on <html> alone', () => {
    const root = document.documentElement;
    // 宿主偏好设置把主色、圆角内联在 <html> 上。
    root.style.setProperty('--primary', '212 100% 45%');
    root.style.setProperty('--radius', '0.5rem');
    applyTheme({
      id: 'brand',
      name: 'Brand',
      base: 'light',
      variables: { '--primary': '#ff0000' },
      radius: 1,
    });
    expect(root.style.getPropertyValue('--primary')).toBe('212 100% 45%');
    expect(root.style.getPropertyValue('--radius')).toBe('0.5rem');
    clearTheme();
    expect(root.style.getPropertyValue('--primary')).toBe('212 100% 45%');
    expect(root.style.getPropertyValue('--radius')).toBe('0.5rem');
  });

  it('mirrors module-only variables inline on <html> and cleans them up', () => {
    const custom: ThemeDefinition = {
      id: 'brand',
      name: 'Brand',
      base: 'light',
      variables: {
        '--chart-1': '#ff0000',
        '--status-done': 'oklch(46% 0.14 152)',
        '--sidebar': '#f5f4ef',
        '--sidebar-accent': '#eae8de',
      },
    };
    applyTheme(custom);
    const root = document.documentElement;
    const scoped = getScopedDeclarations();
    // 模块自有变量是完整颜色：原样写，并内联一份在 <html> 上。
    expect(scoped['--chart-1']).toBe('#ff0000');
    expect(root.style.getPropertyValue('--chart-1')).toBe('#ff0000');
    expect(root.style.getPropertyValue('--status-done')).toBe(
      'oklch(46% 0.14 152)',
    );
    expect(scoped['--sidebar-accent']).toBe('#eae8de');
    expect(root.style.getPropertyValue('--sidebar-accent')).toBe('#eae8de');
    // --sidebar 是宿主的 HSL token：只进作用域，换成三元组。
    expect(scoped['--sidebar']).toBe('50 23.08% 94.9%');
    expect(root.style.getPropertyValue('--sidebar')).toBe('');

    applyTheme(BUILTIN_THEMES.find((t) => t.id === 'light')!);
    expect(root.style.getPropertyValue('--chart-1')).toBe('');
    expect(root.style.getPropertyValue('--status-done')).toBe('');
    expect(root.style.getPropertyValue('--sidebar-accent')).toBe('');
  });

  it('ignores malformed variable entries', () => {
    const custom = {
      id: 'weird',
      name: 'Weird',
      base: 'light',
      variables: { primary: '#fff', '--ok': '#000' },
    } as unknown as ThemeDefinition;
    applyTheme(custom);
    const scoped = getScopedDeclarations();
    expect(scoped['--ok']).toBe('#000');
    expect(Object.hasOwn(scoped, 'primary')).toBe(false);
  });

  it('cannot be escaped by a crafted variable value', () => {
    applyTheme({
      id: 'evil',
      name: 'Evil',
      base: 'light',
      variables: { '--at-x': 'red } body { display: none' },
    });
    const style = document.querySelector<HTMLStyleElement>(
      `style#${THEME_SCOPE_STYLE_ID}`,
    );
    expect(style?.sheet?.cssRules).toHaveLength(1);
  });

  it('clearTheme removes every hook', () => {
    const hc = BUILTIN_THEMES.find((t) => t.id === 'high-contrast')!;
    applyTheme(hc);
    applyTheme({
      id: 'brand',
      name: 'Brand',
      base: 'light',
      variables: { '--primary': '#1677ff' },
      backgroundType: 'gradient',
    });
    clearTheme();
    const root = document.documentElement;
    expect(root.classList.contains('high-contrast')).toBe(false);
    expect(root.classList.contains('warm')).toBe(false);
    expect(Object.hasOwn(root.dataset, 'atTheme')).toBe(false);
    expect(Object.hasOwn(root.dataset, 'bgType')).toBe(false);
    expect(document.querySelector(`style#${THEME_SCOPE_STYLE_ID}`)).toBeNull();
    expect(document.body.classList.contains('bg-gradient')).toBe(false);
  });

  it('applies fontFamily inside the scope and clears it', () => {
    const custom: ThemeDefinition = {
      id: 'brand',
      name: 'Brand',
      base: 'light',
      fontFamily: 'system',
    };
    applyTheme(custom);
    const root = document.documentElement;
    const stack =
      'ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    expect(getScopedDeclarations()['font-family']).toBe(stack);
    // 宿主的 font-sans 工具类取 --font-family。
    expect(getScopedDeclarations()['--font-family']).toBe(stack);
    expect(root.style.getPropertyValue('font-family')).toBe('');

    // Switching to a built-in theme must remove the font override.
    const light = BUILTIN_THEMES.find((t) => t.id === 'light')!;
    applyTheme(light);
    expect(getScopedDeclarations()).toEqual({});
  });

  it('marks the background effect on <html> / <body> and sets its variables', () => {
    const root = document.documentElement;
    const body = document.body;
    applyTheme({
      id: 'grad',
      name: 'Grad',
      base: 'dark',
      backgroundType: 'gradient',
      gradientDirection: 'to-r',
      gradientColors: ['#111111', '#222222'],
      animationSpeed: 'slow',
    });
    expect(root.dataset.bgType).toBe('gradient');
    expect(body.classList.contains('bg-gradient')).toBe(true);
    expect(root.style.getPropertyValue('--gradient-dir')).toBe('to-r');
    expect(root.style.getPropertyValue('--bg-gradient-start')).toBe('#111111');
    expect(root.style.getPropertyValue('--bg-gradient-mid')).toBe('#222222');
    expect(root.style.getPropertyValue('--bg-gradient-end')).toBe('#222222');
    expect(root.dataset.animationSpeed).toBe('slow');
    expect(body.classList.contains('animate-slow')).toBe(true);

    applyTheme({
      id: 'noise',
      name: 'Noise',
      base: 'dark',
      backgroundType: 'noise',
      noiseOpacity: 0.08,
    });
    expect(root.dataset.bgType).toBe('noise');
    expect(body.classList.contains('bg-gradient')).toBe(false);
    expect(body.classList.contains('bg-noise')).toBe(true);
    expect(root.style.getPropertyValue('--bg-noise-opacity')).toBe('0.08');
    expect(root.style.getPropertyValue('--gradient-dir')).toBe('');
    expect(root.dataset.animationSpeed).toBe('normal');
    expect(body.classList.contains('animate-slow')).toBe(false);
  });

  it('writes the --surface-transparency variable and cleans it up', () => {
    const custom: ThemeDefinition = {
      id: 'glass',
      name: 'Glass',
      base: 'light',
      surfaceTransparency: 0.6,
    };
    applyTheme(custom);
    const root = document.documentElement;
    expect(root.style.getPropertyValue('--surface-transparency')).toBe('0.6');
    expect(document.body.classList.contains('glass-surfaces')).toBe(true);

    // Transparency 1 (default) → no glass class; switching themes resets the var.
    const light = BUILTIN_THEMES.find((t) => t.id === 'light')!;
    applyTheme(light);
    expect(root.style.getPropertyValue('--surface-transparency')).toBe('1');
    expect(document.body.classList.contains('glass-surfaces')).toBe(false);
  });

  it('cleans up a previous theme bodyClass when the next theme has none', () => {
    const withClass: ThemeDefinition = {
      id: 'branded',
      name: 'Branded',
      base: 'light',
      bodyClass: 'corp-branding fancy-bg',
    };
    applyTheme(withClass);
    const body = document.body;
    expect(body.classList.contains('corp-branding')).toBe(true);
    expect(body.classList.contains('fancy-bg')).toBe(true);
    expect(document.documentElement.dataset.bodyClass).toBe(
      'corp-branding fancy-bg',
    );

    // Switch to a theme without a bodyClass: old class and attribute must go.
    const light = BUILTIN_THEMES.find((t) => t.id === 'light')!;
    applyTheme(light);
    expect(body.classList.contains('corp-branding')).toBe(false);
    expect(body.classList.contains('fancy-bg')).toBe(false);
    expect(Object.hasOwn(document.documentElement.dataset, 'bodyClass')).toBe(
      false,
    );

    // And a theme with a different bodyClass replaces the previous one.
    applyTheme(withClass);
    applyTheme({
      id: 'other',
      name: 'Other',
      base: 'light',
      bodyClass: 'other-bg',
    });
    expect(body.classList.contains('corp-branding')).toBe(false);
    expect(body.classList.contains('other-bg')).toBe(true);
  });
});
