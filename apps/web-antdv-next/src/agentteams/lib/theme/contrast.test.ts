import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

// 主题 token 的对比度门（移植自原版 lib/theme/contrast.test.ts）。
//
// 原版所有 token 都在 `app/globals.css` 一个文件里；目标拆成了两层：
//   · 模块自有：`styles/tokens.css` 里的 `--status-*`（`:root` / `.dark` /
//     `.high-contrast`），以及限定在 `.at-root` 里的暖白 / 高对比基础调色板
//     （`.warm .at-root`、`.high-contrast .at-root`）；
//   · 宿主（Vben）提供：冷灰白 / 深石墨两套主题的基础色（`--background`、
//     `--card`、`--primary` …）。
// 所以这里只验模块自有的部分。冷灰白 / 深石墨下状态色要对着卡片底色算，而
// `--card` 不在模块样式里，取的是宿主设计变量文件里的真实值（不是抄原版的
// `#ffffff` / `#22252b`）：
//   · 亮色：`packages/@core/base/design/src/design-tokens/default.css` 的 `:root`；
//   · 深色：同目录 `dark.css` 的 `.dark[data-theme='default']`。
// 宿主另有若干套预设主题（`[data-theme='violet']` 等），它们的 `--card` 另有一条
// 用例一并过一遍。宿主基础文本色的 AA 归宿主管，原版「冷灰白 / 深石墨」两组
// 文本对用例不迁。

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STYLES = path.resolve(HERE, '../../styles');
const HOST_TOKENS = path.resolve(
  HERE,
  '../../../../../../packages/@core/base/design/src/design-tokens',
);

function readCss(file: string): string {
  return fs.readFileSync(file, 'utf8').replaceAll(/\/\*[\s\S]*?\*\//g, '');
}

const TOKENS_CSS = readCss(path.join(STYLES, 'tokens.css'));
const TAILWIND_THEME_CSS = readCss(path.join(STYLES, 'tailwind-theme.css'));
const HOST_LIGHT_CSS = readCss(path.join(HOST_TOKENS, 'default.css'));
const HOST_DARK_CSS = readCss(path.join(HOST_TOKENS, 'dark.css'));

type Vars = Record<string, string>;

interface CssRule {
  selectors: string[];
  vars: Vars;
}

/** 把（没有嵌套的）样式表拆成规则：选择器列表 + 其中的自定义属性。 */
function rules(css: string): CssRule[] {
  const out: CssRule[] = [];
  for (const match of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    // 选择器前面可能粘着上一条 `@import …;`。
    const prelude = (match[1] ?? '').split(';').at(-1) ?? '';
    const vars: Vars = {};
    for (const declaration of (match[2] ?? '').matchAll(
      /(--[\w-]+)\s*:\s*([^;]+);/g,
    )) {
      const name = declaration[1];
      const value = declaration[2];
      if (name !== undefined && value !== undefined) {
        vars[name] = value.trim().replaceAll(/\s+/g, ' ');
      }
    }
    out.push({
      selectors: prelude.split(',').map((selector) => selector.trim()),
      vars,
    });
  }
  return out;
}

/** 选择器列表里含 `selector` 的第一条规则的自定义属性（对应原版的 `section()`）。 */
function section(css: string, selector: string): Vars {
  const rule = rules(css).find((candidate) =>
    candidate.selectors.includes(selector),
  );
  if (!rule) throw new Error(`section ${selector} not found`);
  return rule.vars;
}

function need(vars: Vars, name: string, where: string): string {
  const value = vars[name];
  if (!value) throw new Error(`${where} 缺 ${name}`);
  return value;
}

// ── color parsing ───────────────────────────────────────────────────────────

type Rgb = [number, number, number];

function oklchToLinearSrgb(L: number, C: number, Hd: number): Rgb {
  const hr = (Hd * Math.PI) / 180;
  const a = C * Math.cos(hr);
  const b = C * Math.sin(hr);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function linearToSrgb(c: number): number {
  const v = Math.min(1, Math.max(0, c));
  return v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055;
}

function hslToSrgb(h: number, s: number, l: number): Rgb {
  const a = s * Math.min(l, 1 - l);
  const channel = (n: number): number => {
    const k = (n + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [channel(0), channel(8), channel(4)];
}

function num(text: string | undefined): number {
  if (text === undefined) throw new Error('missing number');
  return Number.parseFloat(text);
}

/**
 * 认三种写法：十六进制；`oklch(L C H)`（原版写 `0.49 0.11 185`，目标经样式格式化
 * 后是 `49% 0.11 185deg`，两种都认）；宿主基础 token 的 HSL 三元组（`0 0% 3.92%`、
 * `222.34deg 10.43% 12.27%`）。
 */
function parseColor(raw: string): Rgb {
  const v = raw.trim();
  if (v.startsWith('#')) {
    const hex = v.slice(1);
    const full =
      hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex.slice(0, 6);
    return [
      Number.parseInt(full.slice(0, 2), 16) / 255,
      Number.parseInt(full.slice(2, 4), 16) / 255,
      Number.parseInt(full.slice(4, 6), 16) / 255,
    ];
  }
  const oklch = v.match(
    /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*\)$/,
  );
  if (oklch) {
    const lightness = num(oklch[1]) / (oklch[2] === '%' ? 100 : 1);
    const [r, g, b] = oklchToLinearSrgb(
      lightness,
      num(oklch[3]),
      num(oklch[4]),
    );
    return [linearToSrgb(r), linearToSrgb(g), linearToSrgb(b)];
  }
  const hsl = v.match(/^([\d.]+)(?:deg)?\s+([\d.]+)%\s+([\d.]+)%$/);
  if (hsl) return hslToSrgb(num(hsl[1]), num(hsl[2]) / 100, num(hsl[3]) / 100);
  throw new Error(`unsupported color: ${v}`);
}

function luminance(rgb: Rgb): number {
  const linear = (c: number): number =>
    c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  const [r, g, b] = rgb;
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrastRatio(fgRaw: string, bgRaw: string): number {
  const l1 = luminance(parseColor(fgRaw));
  const l2 = luminance(parseColor(bgRaw));
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

// ── helpers sanity (WCAG anchors) ───────────────────────────────────────────

describe('contrast helper', () => {
  it('matches WCAG anchor values', () => {
    expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
    expect(contrastRatio('#767676', '#ffffff')).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#767676', '#ffffff')).toBeLessThan(4.6);
  });

  it('achromatic contrast is symmetric, bounded, and extreme pairs pass AA (property)', () => {
    const arbL = fc
      .double({ min: 0, max: 1, noNaN: true })
      .map((x) => Math.round(x * 1e4) / 1e4);
    fc.assert(
      fc.property(arbL, arbL, (a, b) => {
        const ratio = contrastRatio(`oklch(${a} 0 0)`, `oklch(${b} 0 0)`);
        // Symmetry — the WCAG ratio is direction-independent.
        expect(ratio).toBeCloseTo(
          contrastRatio(`oklch(${b} 0 0)`, `oklch(${a} 0 0)`),
          6,
        );
        // Bounded by the black/white extremes.
        expect(ratio).toBeGreaterThanOrEqual(1);
        expect(ratio).toBeLessThanOrEqual(21);
      }),
      { numRuns: 500 },
    );
    // Any light-gray ≥ 0.75 on any near-black ≤ 0.25 clears AA — the
    // envelope our muted/foreground token pairs stay inside.
    fc.assert(
      fc.property(arbL, arbL, (a, b) => {
        fc.pre(a >= 0.75 && b <= 0.25);
        expect(
          contrastRatio(`oklch(${a} 0 0)`, `oklch(${b} 0 0)`),
        ).toBeGreaterThanOrEqual(4.5);
      }),
      { numRuns: 500 },
    );
  });

  // 目标新增：目标样式表的写法与原版不同，确认解析结果一致。
  it('目标样式表的写法（百分比亮度 / deg 色相 / HSL 三元组）与原版写法算出同一个值', () => {
    expect(contrastRatio('oklch(49% 0.11 185deg)', '#ffffff')).toBeCloseTo(
      contrastRatio('oklch(0.49 0.11 185)', '#ffffff'),
      10,
    );
    // `.high-contrast .at-root` 的 --card（注释里的原值 #0a0a0a）。
    expect(contrastRatio('#ffffff', '0 0% 3.92%')).toBeCloseTo(
      contrastRatio('#ffffff', '#0a0a0a'),
      2,
    );
    // `.warm .at-root` 的 --muted-foreground（原值 #726f65）。
    expect(contrastRatio('46.15 6.05% 42.16%', '#fffefa')).toBeCloseTo(
      contrastRatio('#726f65', '#fffefa'),
      2,
    );
    expect(() => parseColor('hsl(var(--card))')).toThrow('unsupported color');
  });
});

// ── theme token assertions ──────────────────────────────────────────────────

const TEXT_PAIRS: [string, string][] = [
  ['--foreground', '--background'],
  ['--muted-foreground', '--background'],
  ['--muted-foreground', '--card'],
  ['--primary-foreground', '--primary'],
  ['--secondary-foreground', '--secondary'],
  ['--accent-foreground', '--accent'],
  ['--card-foreground', '--card'],
];

// 原版四套主题都验；目标里冷灰白 / 深石墨的基础色归宿主，只剩模块自己在 `.at-root`
// 里覆盖的两套。
describe.each([
  ['warm', '.warm .at-root'],
  ['high-contrast', '.high-contrast .at-root'],
] as const)('%s theme tokens (UI-05)', (_, selector) => {
  const vars = section(TOKENS_CSS, selector);

  it.each(TEXT_PAIRS)('%s on %s is WCAG AA (≥ 4.5:1)', (fg, bg) => {
    const fgValue = need(vars, fg, selector);
    const bgValue = need(vars, bg, selector);
    const ratio = contrastRatio(fgValue, bgValue);
    expect(
      ratio,
      `${fg} (${fgValue}) on ${bg} (${bgValue}) = ${ratio.toFixed(2)}:1`,
    ).toBeGreaterThanOrEqual(4.5);
  });
});

// ── 语义状态色（方案 v3 A-1/A-2）─────────────────────────────────────────────
// 徽章文本直接落在卡片上，所以按 --card 断言；底/边是同一色的淡染，只会更高。
// 三套主题必须各有一条：高对比主题不是「更淡的暗色」，它要过 AAA。
const STATUS_TOKENS = [
  '--status-running',
  '--status-waiting',
  '--status-blocked',
  '--status-done',
  '--status-failed',
  '--status-info',
];

/** 各主题下状态色的取值：`:root` 打底，主题自己的块覆盖（与原版同一叠法）。 */
function statusVars(selector: string): Vars {
  return { ...section(TOKENS_CSS, ':root'), ...section(TOKENS_CSS, selector) };
}

describe.each([
  // 状态色所在的块、卡片底色的来源、卡片底色、下限
  [
    'light',
    ':root',
    '宿主 default.css :root',
    section(HOST_LIGHT_CSS, ':root')['--card'],
    4.5,
  ],
  [
    'dark',
    '.dark',
    "宿主 dark.css .dark[data-theme='default']",
    section(HOST_DARK_CSS, ".dark[data-theme='default']")['--card'],
    4.5,
  ],
  // 暖白没有自己的状态色，用 `:root` 的；卡片底色是模块自己的。
  [
    'warm',
    ':root',
    'tokens.css .warm .at-root',
    section(TOKENS_CSS, '.warm .at-root')['--card'],
    4.5,
  ],
  [
    'high-contrast',
    '.high-contrast',
    'tokens.css .high-contrast .at-root',
    section(TOKENS_CSS, '.high-contrast .at-root')['--card'],
    7,
  ],
] as const)(
  '%s theme status tokens (A-2)',
  (_, selector, cardSource, card, minRatio) => {
    const vars = statusVars(selector);

    it.each(STATUS_TOKENS)(`%s on --card ≥ ${minRatio}:1`, (token) => {
      const value = vars[token];
      if (!value) {
        throw new Error(`${selector} 缺 ${token}（三套主题必须同集）`);
      }
      if (!card) throw new Error(`${cardSource} 缺 --card`);
      const ratio = contrastRatio(value, card);
      expect(
        ratio,
        `${token} (${value}) on --card (${card}，${cardSource}) = ${ratio.toFixed(2)}:1`,
      ).toBeGreaterThanOrEqual(minRatio);
    });
  },
);

// 目标新增：`:root` / `.dark` / `.high-contrast` 三个块各自都要写全（上面的用例里
// 主题块缺了会回落到 `:root`，发现不了）。
it.each([':root', '.dark', '.high-contrast'])(
  '%s 自己定义了全部六个状态色',
  (selector) => {
    const own = section(TOKENS_CSS, selector);
    expect(STATUS_TOKENS.filter((token) => !own[token])).toEqual([]);
  },
);

// 目标新增：宿主还有别的预设主题，卡片底色各不相同（亮色全是白，深色从 3.9% 到
// 12.27% 亮度不等）。状态色在这些底色上同样要过 AA。
it('状态色在宿主其余预设主题的卡片底色上同样 ≥ 4.5:1', () => {
  const failures: string[] = [];
  const check = (hostCss: string, selector: string): number => {
    const cards = new Set(
      rules(hostCss).flatMap((rule) =>
        rule.vars['--card'] ? [rule.vars['--card']] : [],
      ),
    );
    const vars = statusVars(selector);
    for (const card of cards) {
      for (const token of STATUS_TOKENS) {
        const value = need(vars, token, selector);
        const ratio = contrastRatio(value, card);
        if (ratio < 4.5) {
          failures.push(
            `${selector} ${token} (${value}) on --card (${card}) = ${ratio.toFixed(2)}:1`,
          );
        }
      }
    }
    return cards.size;
  };
  // 防空扫：两份宿主文件里都要真的取到了卡片底色。
  expect(check(HOST_LIGHT_CSS, ':root')).toBeGreaterThanOrEqual(1);
  expect(check(HOST_DARK_CSS, '.dark')).toBeGreaterThanOrEqual(2);
  expect(failures).toEqual([]);
});

it('语义状态色已映射成 Tailwind 颜色，组件侧才有单轨可走（A-1）', () => {
  const themeInline = section(TAILWIND_THEME_CSS, '@theme inline');
  for (const token of STATUS_TOKENS) {
    expect(themeInline[token.replace(/^--/, '--color-')]).toBe(`var(${token})`);
  }
});

// 目标新增：模块补进 Tailwind 主题的每个键都指向 tokens.css `:root` 里真的定义了的
// 变量（映射不悬空）。
it('tailwind-theme.css 的映射引用的变量在 tokens.css :root 里都有定义', () => {
  const themeInline = section(TAILWIND_THEME_CSS, '@theme inline');
  const root = section(TOKENS_CSS, ':root');
  const entries = Object.entries(themeInline);
  expect(entries.length).toBeGreaterThan(STATUS_TOKENS.length);
  const dangling: string[] = [];
  for (const [key, value] of entries) {
    const referenced = value.match(/^var\((--[\w-]+)\)$/)?.[1];
    if (!referenced || !root[referenced]) dangling.push(`${key}: ${value}`);
  }
  expect(dangling).toEqual([]);
});
