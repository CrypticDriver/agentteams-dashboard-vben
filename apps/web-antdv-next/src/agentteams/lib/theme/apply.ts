import type { ThemeDefinition } from './types';

import { isModuleOnlyVariable, toScopedValue } from './color';
import { FONT_FAMILY_STACKS } from './types';

/**
 * Applies a ThemeDefinition to the document.
 *
 * 原版把主题整个写在 `<html>` 上（`dark` 类、`data-theme`、内联变量、根字号）。
 * 嵌进宿主后 `<html>` 归宿主管，所以这里分三层写：
 *
 * 1. **明暗不归这里管。** `html.dark` 只有宿主的偏好设置（`@vben/preferences`）
 *    一个写入方；本函数不碰 `dark` 类、`data-theme`（宿主的内置主题标记）和
 *    `color-scheme`。明暗与主题的对齐在 `@/components/theme/theme-provider`。
 * 2. **标记**写在 `<html>` / `<body>` 上，名字都是本模块自己的：`high-contrast` /
 *    `warm` 类、`data-at-theme`、`data-bg-type` 等。它们本身不带样式，所有规则
 *    （`@/styles`）都限定在 `.at-root` 里，宿主其它页面不受影响。
 * 3. **变量**写进一条受管规则 `html:root .at-root { … }`（`<style id="at-theme-scope">`）：
 *    页面根和传送到 body 的弹层根都带 `at-root`，两边都生效；`<html>` 上宿主自己的
 *    `--primary`、`--radius` 不动。宿主的基础 token 是 HSL 三元组，写入前换算
 *    （见 `./color`）。只有本模块才有的变量（`--chart-*`、`--status-*`、`--sidebar-*`、
 *    背景效果变量）同时照原版内联在 `<html>` 上，挂在 body 下的取色探针也能读到。
 *
 * 字号：原版改根字号让所有 rem 一起缩放，这里改不了根字号，换成在作用域里缩放
 * 文字档位（`--text-*`，见 `@/styles/tokens.css`）与间距基数（`--spacing`）。
 */

/** 受管规则所在的 `<style>` 元素 id。 */
export const THEME_SCOPE_STYLE_ID = 'at-theme-scope';

/**
 * 受管规则的选择器。优先级 (0,2,1)，高于 `@/styles/tokens.css` 里的
 * `.at-root`、`.warm .at-root`、`.high-contrast .at-root`，与样式表加载先后无关。
 */
export const THEME_SCOPE_SELECTOR = 'html:root .at-root';

/** 原版根字号的基准（px）。 */
const BASE_FONT_SIZE = 16;
/** Tailwind `--spacing` 的缺省值（rem）。 */
const DEFAULT_SPACING = 0.25;

/** 只在 `<html>` 上内联的背景效果变量（名字只有本模块用）。 */
const EFFECT_VARIABLES = [
  '--gradient-dir',
  '--bg-gradient-start',
  '--bg-gradient-mid',
  '--bg-gradient-end',
  '--bg-mesh-color-1',
  '--bg-mesh-color-2',
  '--bg-mesh-color-3',
  '--bg-noise-opacity',
  '--bg-particle-density',
  '--surface-transparency',
  '--glass-blur',
] as const;

let appliedVariables: string[] = [];
/** `appliedVariables` 里同时内联在 `<html>` 上的那部分（只有模块自有变量）。 */
let inlinedVariables: string[] = [];

export function resetAppliedVariables(): void {
  appliedVariables = [];
  inlinedVariables = [];
}

/** Currently applied custom variables (for tests/debugging). */
export function getAppliedVariables(): readonly string[] {
  return appliedVariables;
}

function findScopeRule(): CSSStyleRule | null {
  const element = document.querySelector<HTMLStyleElement>(
    `style#${THEME_SCOPE_STYLE_ID}`,
  );
  const rule = element?.sheet?.cssRules[0];
  return rule && 'style' in rule ? (rule as CSSStyleRule) : null;
}

/**
 * 取（必要时创建）受管规则。用 CSSOM 的 `setProperty` 逐条写，而不是拼样式文本：
 * 主题值来自用户导入的 JSON / 企业配置，拼文本会让 `}` 之类的字符逃出规则。
 */
function ensureScopeRule(): CSSStyleRule | null {
  const existing = findScopeRule();
  if (existing) return existing;
  document.querySelector(`style#${THEME_SCOPE_STYLE_ID}`)?.remove();
  const element = document.createElement('style');
  element.id = THEME_SCOPE_STYLE_ID;
  document.head.append(element);
  element.sheet?.insertRule(`${THEME_SCOPE_SELECTOR} {}`, 0);
  return findScopeRule();
}

function clearScopeRule(): void {
  const rule = findScopeRule();
  if (!rule) return;
  for (const name of [...rule.style]) rule.style.removeProperty(name);
}

/**
 * 当前写在 `.at-root` 作用域里的声明（测试 / 排查用）。键是属性名，值是写入的
 * 文本（宿主 HSL token 已换成三元组）。
 */
export function getScopedDeclarations(): Record<string, string> {
  const out: Record<string, string> = {};
  const rule = findScopeRule();
  if (!rule) return out;
  for (const name of [...rule.style]) {
    out[name] = rule.style.getPropertyValue(name);
  }
  return out;
}

function clearInlineTheme(root: HTMLElement): void {
  // 只清自己内联过的名字：宿主偏好设置也在 <html> 上内联 `--primary` 等变量。
  for (const name of inlinedVariables) {
    root.style.removeProperty(name);
  }
  inlinedVariables = [];
  appliedVariables = [];
  for (const name of EFFECT_VARIABLES) {
    root.style.removeProperty(name);
  }
  clearScopeRule();
  // Clear background effect attributes
  delete root.dataset.atFontScale;
  delete root.dataset.bgType;
  delete root.dataset.surfaceTransparency;
  delete root.dataset.backdropBlur;
  delete root.dataset.noiseOpacity;
  delete root.dataset.particleDensity;
  delete root.dataset.animationSpeed;
  // Clear body class
  const body = document.body;
  for (const cls of [
    'bg-gradient',
    'bg-mesh',
    'bg-noise',
    'bg-particles',
    'glass-surfaces',
  ]) {
    body.classList.remove(cls);
  }
  const prevBodyClass = root.dataset.bodyClass;
  if (prevBodyClass) {
    prevBodyClass.split(' ').forEach((cls) => body.classList.remove(cls));
    delete root.dataset.bodyClass;
  }
}

export interface ApplyThemeOptions {
  /** 写标记与模块自有变量的元素，缺省 `document.documentElement`。 */
  root?: HTMLElement;
}

export function applyTheme(
  theme: ThemeDefinition,
  options: ApplyThemeOptions = {},
): void {
  const root = options.root ?? document.documentElement;
  const body = document.body;

  clearInlineTheme(root);

  const scope = ensureScopeRule();
  const setScoped = (name: string, value: string) => {
    scope?.style.setProperty(name, value);
  };

  // 不写 `dark` 类 / `data-theme` / `color-scheme`：归宿主偏好设置管。
  root.classList.toggle('high-contrast', theme.id === 'high-contrast');
  root.classList.toggle('warm', theme.id === 'warm');
  root.dataset.atTheme = theme.id;

  // Apply custom CSS variables
  if (theme.variables) {
    for (const [name, value] of Object.entries(theme.variables)) {
      if (!name.startsWith('--') || typeof value !== 'string') continue;
      setScoped(name, toScopedValue(name, value));
      if (isModuleOnlyVariable(name)) {
        root.style.setProperty(name, value);
        inlinedVariables.push(name);
      }
      appliedVariables.push(name);
    }
  }

  // Apply radius
  if (typeof theme.radius === 'number' && Number.isFinite(theme.radius)) {
    setScoped('--radius', `${theme.radius}rem`);
  }

  // Apply font size：作用域内按比例缩放文字档位与间距基数（见文件头）。
  const fontScale =
    typeof theme.fontSize === 'number' && Number.isFinite(theme.fontSize)
      ? theme.fontSize / BASE_FONT_SIZE
      : null;
  if (fontScale !== null) {
    root.dataset.atFontScale = String(fontScale);
    setScoped('--at-font-scale', String(fontScale));
  }

  // Apply spacing
  const spacing =
    typeof theme.spacing === 'number' && Number.isFinite(theme.spacing)
      ? theme.spacing
      : null;
  if (spacing !== null || fontScale !== null) {
    const rem = `${spacing ?? DEFAULT_SPACING}rem`;
    setScoped(
      '--spacing',
      fontScale === null ? rem : `calc(${rem} * ${fontScale})`,
    );
  }

  // Apply font family
  if (
    typeof theme.fontFamily === 'string' &&
    FONT_FAMILY_STACKS[theme.fontFamily]
  ) {
    const stack = FONT_FAMILY_STACKS[theme.fontFamily];
    setScoped('font-family', stack);
    // 宿主的 `font-sans` 工具类取 `--font-family`。
    setScoped('--font-family', stack);
  }

  // Apply animation speed
  const animationSpeed = theme.animationSpeed ?? 'normal';
  root.dataset.animationSpeed = animationSpeed;
  body.classList.toggle('animate-none', animationSpeed === 'none');
  body.classList.toggle('animate-slow', animationSpeed === 'slow');
  body.classList.toggle('animate-fast', animationSpeed === 'fast');

  // Apply background type
  const bgType = theme.backgroundType ?? 'solid';
  root.dataset.bgType = bgType;

  // Remove old bg classes
  body.classList.remove('bg-gradient', 'bg-mesh', 'bg-noise', 'bg-particles');

  // Apply specific background classes
  if (bgType === 'gradient') {
    body.classList.add('bg-gradient');
    const dir = theme.gradientDirection ?? 'to-br';
    root.style.setProperty('--gradient-dir', dir);
    if (theme.gradientColors && theme.gradientColors.length >= 2) {
      root.style.setProperty('--bg-gradient-start', theme.gradientColors[0]!);
      root.style.setProperty(
        '--bg-gradient-mid',
        theme.gradientColors[1] ?? theme.gradientColors[0]!,
      );
      root.style.setProperty(
        '--bg-gradient-end',
        theme.gradientColors[2] ??
          theme.gradientColors[1] ??
          theme.gradientColors[0]!,
      );
    }
  } else if (bgType === 'mesh') {
    body.classList.add('bg-mesh');
    if (theme.gradientColors && theme.gradientColors.length >= 2) {
      root.style.setProperty('--bg-mesh-color-1', theme.gradientColors[0]!);
      root.style.setProperty(
        '--bg-mesh-color-2',
        theme.gradientColors[1] ?? theme.gradientColors[0]!,
      );
      root.style.setProperty(
        '--bg-mesh-color-3',
        theme.gradientColors[2] ??
          theme.gradientColors[1] ??
          theme.gradientColors[0]!,
      );
    }
  } else if (bgType === 'noise') {
    body.classList.add('bg-noise');
    root.style.setProperty(
      '--bg-noise-opacity',
      String(theme.noiseOpacity ?? 0.03),
    );
  } else if (bgType === 'particles') {
    body.classList.add('bg-particles');
    root.style.setProperty(
      '--bg-particle-density',
      String(theme.particleDensity ?? 30),
    );
  }

  // Apply surface transparency
  const surfaceTransparency =
    typeof theme.surfaceTransparency === 'number'
      ? theme.surfaceTransparency
      : 1;
  root.dataset.surfaceTransparency = String(surfaceTransparency);
  root.style.setProperty('--surface-transparency', String(surfaceTransparency));
  body.classList.toggle('glass-surfaces', surfaceTransparency < 0.95);

  // Apply backdrop blur
  const backdropBlur =
    typeof theme.backdropBlur === 'number' ? theme.backdropBlur : 0;
  root.dataset.backdropBlur = String(backdropBlur);
  if (backdropBlur > 0) {
    root.style.setProperty('--glass-blur', `${backdropBlur}px`);
  } else {
    root.style.removeProperty('--glass-blur');
  }

  // Apply noise opacity
  const noiseOpacity =
    typeof theme.noiseOpacity === 'number' ? theme.noiseOpacity : 0;
  root.dataset.noiseOpacity = String(noiseOpacity);

  // Apply particle density
  const particleDensity =
    typeof theme.particleDensity === 'number' ? theme.particleDensity : 0;
  root.dataset.particleDensity = String(particleDensity);

  // Apply custom body class (and clean up a previous theme's class first so
  // switching to a theme without a bodyClass does not leave stale styles).
  const prevBodyClass = root.dataset.bodyClass;
  if (prevBodyClass) {
    prevBodyClass.split(' ').forEach((cls) => body.classList.remove(cls));
    delete root.dataset.bodyClass;
  }
  if (theme.bodyClass) {
    root.dataset.bodyClass = theme.bodyClass;
    theme.bodyClass.split(' ').forEach((cls) => body.classList.add(cls));
  }
}

/**
 * Removes every theme hook from the document (used when unmounting the
 * provider in tests).
 */
export function clearTheme(options: ApplyThemeOptions = {}): void {
  const root = options.root ?? document.documentElement;
  clearInlineTheme(root);
  root.classList.remove('high-contrast', 'warm');
  delete root.dataset.atTheme;
  document.querySelector(`style#${THEME_SCOPE_STYLE_ID}`)?.remove();
  document.body.classList.remove(
    'animate-none',
    'animate-slow',
    'animate-fast',
    'bg-gradient',
    'bg-mesh',
    'bg-noise',
    'bg-particles',
    'glass-surfaces',
  );
}
