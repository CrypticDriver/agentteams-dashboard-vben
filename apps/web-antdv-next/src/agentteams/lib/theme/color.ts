/**
 * 颜色取值形式的换算（原版没有这个文件）。
 *
 * 原版的主题变量是完整颜色（`#1677ff`、`oklch(…)`），直接写进 `--primary` 就能用；
 * 宿主（Vben）的基础 token 是 HSL 三元组（`212 100% 45%`），消费处写成
 * `hsl(var(--primary))`。主题变量要在 `.at-root` 作用域里覆盖宿主的基础 token，
 * 就得先换成三元组，否则 `hsl(#1677ff)` 是无效值，整条声明作废。
 */

/** 宿主以 `hsl(var(--x))` 形式消费的 token 名（不带 `--`）。 */
const HOST_HSL_TOKENS = new Set([
  'accent',
  'accent-dark',
  'accent-darker',
  'accent-foreground',
  'accent-hover',
  'accent-lighter',
  'background',
  'background-deep',
  'border',
  'card',
  'card-foreground',
  'destructive',
  'destructive-foreground',
  'foreground',
  'header',
  'heavy',
  'heavy-foreground',
  'info',
  'info-foreground',
  'input',
  'input-background',
  'input-placeholder',
  'main',
  'menu',
  'muted',
  'muted-foreground',
  'overlay',
  'overlay-content',
  'popover',
  'popover-foreground',
  'primary',
  'primary-foreground',
  'ring',
  'secondary',
  'secondary-desc',
  'secondary-foreground',
  'sidebar',
  'sidebar-deep',
  'success',
  'success-foreground',
  'warning',
  'warning-foreground',
]);

/** 宿主按主色生成的色阶：`--primary-50` … `--yellow-700`。 */
const HOST_HSL_SHADE =
  /^(?:destructive|green|primary|red|success|warning|yellow)-\d{2,3}$/;

/**
 * 与 `isHostHslToken` 等价的正则源码（匹配带 `--` 的完整变量名），给不能引用
 * 本模块的内联脚本用（`./init-script`）。
 */
export function hostHslTokenPattern(): string {
  const names = [...HOST_HSL_TOKENS].join('|');
  return `^--(?:${names}|(?:destructive|green|primary|red|success|warning|yellow)-\\d{2,3})$`;
}

/** `--x` 是否是宿主的 HSL 三元组 token（值必须写成 `H S% L%`）。 */
export function isHostHslToken(name: string): boolean {
  if (!name.startsWith('--')) return false;
  const key = name.slice(2);
  return HOST_HSL_TOKENS.has(key) || HOST_HSL_SHADE.test(key);
}

/**
 * 只有本模块定义、宿主没有的变量：`--chart-*`、`--status-*`、`--sidebar-*`
 * （不含宿主的 `--sidebar` / `--sidebar-deep`）、`--elevation-card`、`--card-glass`，
 * 以及 `--at-*`。这些名字写在 `<html>` 上也改不到宿主的样子。
 */
export function isModuleOnlyVariable(name: string): boolean {
  if (isHostHslToken(name)) return false;
  return /^--(?:at-.+|card-glass|chart-\d+|elevation-card|sidebar-.+|status-.+)$/.test(
    name,
  );
}

interface Rgba {
  a: number;
  b: number;
  g: number;
  r: number;
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

function round(n: number, digits = 2): number {
  const factor = 10 ** digits;
  const rounded = Math.round(n * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/** `50%` → 0.5（乘 `percentScale`）；`0.5` → 0.5。解析失败返回 null。 */
function parseNumber(token: string, percentScale = 1): null | number {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%?)$/i.exec(token);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  return match[2] ? (value / 100) * percentScale : value;
}

function parseAlpha(token: string | undefined): null | number {
  if (token === undefined) return 1;
  const value = parseNumber(token);
  return value === null ? null : clamp01(value);
}

/** 色相：`210`、`210deg`、`0.5turn`、`3.14rad`、`200grad` → 角度。 */
function parseHue(token: string): null | number {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(deg|grad|rad|turn)?$/i.exec(token);
  if (!match) return null;
  const value = Number(match[1]);
  if (!Number.isFinite(value)) return null;
  switch (match[2]?.toLowerCase()) {
    case 'grad': {
      return value * 0.9;
    }
    case 'rad': {
      return (value * 180) / Math.PI;
    }
    case 'turn': {
      return value * 360;
    }
    default: {
      return value;
    }
  }
}

/** `fn(a b c / d)` 或 `fn(a, b, c, d)` → `['a','b','c','d']`。 */
function functionArgs(value: string, names: string[]): null | string[] {
  const match = /^([a-z]+)\((.*)\)$/i.exec(value);
  if (!match || !names.includes(match[1]!.toLowerCase())) return null;
  const args = match[2]!
    .replaceAll('/', ' ')
    .split(/[\s,]+/)
    .filter(Boolean);
  return args.length === 3 || args.length === 4 ? args : null;
}

function parseHex(value: string): null | Rgba {
  const match = /^#([\da-f]{3,8})$/i.exec(value);
  if (!match) return null;
  let hex = match[1]!;
  if (hex.length === 3 || hex.length === 4) {
    hex = [...hex].map((ch) => ch + ch).join('');
  }
  if (hex.length !== 6 && hex.length !== 8) return null;
  const channel = (index: number) =>
    Number.parseInt(hex.slice(index, index + 2), 16) / 255;
  return {
    r: channel(0),
    g: channel(2),
    b: channel(4),
    a: hex.length === 8 ? channel(6) : 1,
  };
}

function parseRgb(value: string): null | Rgba {
  const args = functionArgs(value, ['rgb', 'rgba']);
  if (!args) return null;
  const channels = args.slice(0, 3).map((token) => {
    const parsed = parseNumber(token, 255);
    return parsed === null ? null : clamp01(parsed / 255);
  });
  const a = parseAlpha(args[3]);
  const [r, g, b] = channels;
  if (
    r === null ||
    r === undefined ||
    g === null ||
    g === undefined ||
    b === null ||
    b === undefined ||
    a === null
  )
    return null;
  return { r, g, b, a };
}

const linearToSrgb = (x: number) =>
  x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055;

/** OKLab → sRGB（Björn Ottosson 的矩阵），超出色域的通道直接截断。 */
function oklabToRgb(L: number, a: number, b: number, alpha: number): Rgba {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return {
    r: clamp01(
      linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    ),
    g: clamp01(
      linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    ),
    b: clamp01(
      linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    ),
    a: alpha,
  };
}

function parseOklch(value: string): null | Rgba {
  const args = functionArgs(value, ['oklch']);
  if (!args) return null;
  const L = parseNumber(args[0]!);
  const C = parseNumber(args[1]!, 0.4);
  const H = parseHue(args[2]!);
  const alpha = parseAlpha(args[3]);
  if (L === null || C === null || H === null || alpha === null) return null;
  const hue = (H * Math.PI) / 180;
  return oklabToRgb(
    clamp01(L),
    Math.max(0, C) * Math.cos(hue),
    Math.max(0, C) * Math.sin(hue),
    alpha,
  );
}

function parseOklab(value: string): null | Rgba {
  const args = functionArgs(value, ['oklab']);
  if (!args) return null;
  const L = parseNumber(args[0]!);
  const a = parseNumber(args[1]!, 0.4);
  const b = parseNumber(args[2]!, 0.4);
  const alpha = parseAlpha(args[3]);
  if (L === null || a === null || b === null || alpha === null) return null;
  return oklabToRgb(clamp01(L), a, b, alpha);
}

function formatTriplet(h: number, s: number, l: number, alpha: number): string {
  const hue = round(((h % 360) + 360) % 360);
  const base = `${hue} ${round(s)}% ${round(l)}%`;
  return alpha < 1 ? `${base} / ${round(alpha, 3)}` : base;
}

function rgbToTriplet({ r, g, b, a }: Rgba): string {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (delta > 1e-9) {
    s = delta / (1 - Math.abs(2 * l - 1));
    if (max === r) h = ((g - b) / delta) % 6;
    else if (max === g) h = (b - r) / delta + 2;
    else h = (r - g) / delta + 4;
    h *= 60;
  }
  return formatTriplet(h, clamp01(s) * 100, l * 100, a);
}

function parseHsl(value: string): null | string {
  const args = functionArgs(value, ['hsl', 'hsla']);
  if (!args) return null;
  const h = parseHue(args[0]!);
  const s = parseNumber(args[1]!, 100);
  const l = parseNumber(args[2]!, 100);
  const alpha = parseAlpha(args[3]);
  if (h === null || s === null || l === null || alpha === null) return null;
  // 不带 % 的写法（`hsl(210 40 98)`）数值本身就是百分数。
  return formatTriplet(
    h,
    Math.min(100, Math.max(0, s)),
    Math.min(100, Math.max(0, l)),
    alpha,
  );
}

/** 已经是三元组（`210 40% 98%`、`210deg 40% 98% / 50%`）：原样可用。 */
const TRIPLET =
  /^[+-]?(?:\d+\.?\d*|\.\d+)(?:deg|grad|rad|turn)?[\s,]+(?:\d+\.?\d*|\.\d+)%[\s,]+(?:\d+\.?\d*|\.\d+)%(?:\s*\/\s*(?:\d+\.?\d*|\.\d+)%?)?$/i;

const NAMED: Record<string, string> = {
  black: '0 0% 0%',
  transparent: '0 0% 0% / 0',
  white: '0 0% 100%',
};

/**
 * 把一个 CSS 颜色换成 HSL 三元组（`H S% L%`，带透明度时 `H S% L% / A`）。
 * 认得 hex、`rgb()`、`hsl()`、`oklch()`、`oklab()`、三元组本身和
 * `white` / `black` / `transparent`；认不出返回 null。
 */
export function toHslTriplet(value: string): null | string {
  const input = value.trim();
  if (input === '') return null;
  if (TRIPLET.test(input)) return input;
  const named = NAMED[input.toLowerCase()];
  if (named) return named;
  const hsl = parseHsl(input);
  if (hsl) return hsl;
  const rgba =
    parseHex(input) ??
    parseRgb(input) ??
    parseOklch(input) ??
    parseOklab(input);
  return rgba ? rgbToTriplet(rgba) : null;
}

/**
 * 宿主 HSL token 在作用域里的取值。换算不了的写法（`color-mix(…)`、`var(…)`、
 * 具名色）退到 CSS 相对色语法：`hsl(var(--x))` 展开成 `hsl(from <颜色> h s l)`，
 * 由浏览器换算（Chrome 119+ / Safari 16.4+ / Firefox 128+）。
 */
export function toHostTokenValue(value: string): string {
  return toHslTriplet(value) ?? `from ${value.trim()} h s l`;
}

/** 主题变量在 `.at-root` 作用域里的取值：宿主 HSL token 换形式，其余原样。 */
export function toScopedValue(name: string, value: string): string {
  return isHostHslToken(name) ? toHostTokenValue(value) : value;
}
