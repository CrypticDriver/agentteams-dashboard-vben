import { preferences, updatePreferences } from '@vben/preferences';

import {
  __resetThemeForTests,
  ensureThemeInstalled,
} from '@/components/theme/theme-provider';
import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { __resetRequestForTests } from '@/core/request';
import { clearTheme, getScopedDeclarations } from '@/lib/theme/apply';
import { exportTheme } from '@/lib/theme/config';
import { THEME_STORAGE_KEY, useThemeStore } from '@/lib/theme/theme-store';
import { FONT_FAMILY_STACKS } from '@/lib/theme/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ThemeTab from './theme-tab.vue';

/**
 * 原版 `theme-tab.test.tsx` 的 8 个用例 + 转写时补的"保存后实际生效"用例。
 *
 * 原版用 `<ThemeProvider>` 包住再渲染；这里对应 `ensureThemeInstalled()`。
 * 明暗归宿主偏好设置管（`html.dark` 只有它写），单测里宿主没有初始化，所以原版
 * 断言 `html.dark` 的地方改成断言 `preferences.theme.mode`（本模块推给宿主的值）。
 * 主题的其余效果钉在真正被写的地方：`<html>` / `<body>` 上的标记，和 `.at-root`
 * 作用域规则里的变量。
 */

const toastMock = vi.hoisted(() => ({
  error: vi.fn(),
  info: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
}));
vi.mock('@/core/toast', () => ({ toast: toastMock }));

const root = document.documentElement;

function renderTab() {
  ensureThemeInstalled();
  mountBody(ThemeTab);
}

/** 元素自己的文本节点（不含子元素里的文字），带图标的按钮 / 标签也能按文字找到。 */
function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .trim();
}

function byText<T extends HTMLElement = HTMLElement>(text: string): null | T {
  return queryAll<T>('body *').find((el) => ownText(el) === text) ?? null;
}

function mustText<T extends HTMLElement = HTMLElement>(text: string): T {
  const el = byText<T>(text);
  if (!el) throw new Error(`找不到文本：${text}`);
  return el;
}

/** 可访问名称（文本内容）匹配的按钮，等价于 `getByRole('button', { name })`。 */
function buttonByName(name: RegExp): HTMLButtonElement {
  const el = queryAll<HTMLButtonElement>('button').find((b) =>
    name.test((b.textContent ?? '').replaceAll(/\s+/g, ' ').trim()),
  );
  if (!el) throw new Error(`找不到按钮：${name}`);
  return el;
}

/** 文本所在的按钮（`新建`、`导出` 这类带图标的按钮）。 */
function buttonOf(text: string): HTMLButtonElement {
  const button = mustText(text).closest('button');
  if (!button) throw new Error(`文本不在按钮里：${text}`);
  return button;
}

const byLabel = <T extends HTMLElement = HTMLInputElement>(label: string) =>
  must<T>(`[aria-label="${label}"]`);

async function waitFor(check: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await settle(10);
  }
  throw new Error(`等待超时：${label}`);
}

async function createCustom(): Promise<void> {
  userClick(buttonOf('新建'));
  await waitFor(
    () => query('[data-testid="theme-editor"]') !== null,
    '主题编辑器',
  );
}

/** 拖动滑块 / 取色：原生 input 的 `input` 事件。 */
async function setInput(label: string, value: number | string): Promise<void> {
  typeInto(byLabel(label), String(value));
  await settle(0);
}

/** 编辑器里第 `index` 个下拉（按出现顺序），选中 `value`。 */
async function choose(index: number, value: string): Promise<void> {
  const trigger = queryAll<HTMLButtonElement>(
    '[data-testid="theme-editor"] [role="combobox"]',
  )[index];
  if (!trigger) throw new Error(`找不到第 ${index} 个下拉`);
  userClick(trigger);
  await settle();
  userClick(must(`[role="option"][data-value="${value}"]`));
  await settle();
}

/** 标签文字下面那个输入框（`主题名称`、`自定义 Body 类名`）。 */
function inputUnder(labelText: string): HTMLInputElement {
  const input = mustText(labelText).parentElement?.querySelector('input');
  if (!input) throw new Error(`找不到输入框：${labelText}`);
  return input;
}

function currentCustom() {
  const state = useThemeStore.getState();
  const theme = state.customThemes.find((t) => t.id === state.themeId);
  if (!theme) throw new Error('当前选中的不是自定义主题');
  return theme;
}

/**
 * 模拟刷新页面：卸载页面与主题、文档上的痕迹全清，store 回到缺省值后从
 * localStorage 还原，再重新安装。宿主的明暗由宿主自己持久化，保持不变。
 */
async function simulateReload(): Promise<void> {
  cleanup();
  __resetThemeForTests();
  expect(Object.hasOwn(root.dataset, 'atTheme')).toBe(false);
  expect(getScopedDeclarations()).toEqual({});
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  expect(saved).toBeTruthy();
  useThemeStore.setState({
    themeId: 'light',
    customThemes: [],
    enterpriseLoaded: false,
  });
  localStorage.setItem(THEME_STORAGE_KEY, saved ?? '');
  await useThemeStore.persist.rehydrate();
  ensureThemeInstalled({ disableEnterprise: true });
}

function importFile(file: unknown): void {
  const input = byLabel('导入主题配置文件');
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function jsonFile(body: unknown, name = 'theme.json'): File {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const file = new File([text], name, { type: 'application/json' });
  // jsdom 的 File 不一定带 `text()`；补一个等价实现。
  if (typeof file.text !== 'function') {
    Object.defineProperty(file, 'text', { value: async () => text });
  }
  return file;
}

describe('ThemeTab (settings → 外观)', () => {
  beforeEach(() => {
    __resetThemeForTests();
    __resetRequestForTests();
    clearTheme();
    updatePreferences({ theme: { mode: 'dark' } });
    useThemeStore.setState({
      themeId: 'dark',
      customThemes: [],
      enterpriseThemes: [],
      enterpriseDefaultTheme: null,
      enterpriseLocked: false,
      enterpriseLoaded: false,
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 404 })),
    );
  });
  afterEach(() => {
    cleanup();
    __resetThemeForTests();
    clearTheme();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  // ── 原版用例 ────────────────────────────────────────────

  it('lists the built-in themes and the system option', () => {
    renderTab();
    expect(byText('跟随系统')).not.toBeNull();
    expect(byText('冷灰白')).not.toBeNull();
    expect(byText('深石墨')).not.toBeNull();
    expect(byText('暖白')).not.toBeNull();
    expect(byText('高对比度')).not.toBeNull();
  });

  it('creates a custom theme and opens the editor', async () => {
    renderTab();
    userClick(buttonOf('新建'));
    await waitFor(
      () => useThemeStore.getState().customThemes.length === 1,
      '自定义主题',
    );
    // The editor appears for the newly created (active) custom theme.
    expect(query('[data-testid="theme-editor"]')).not.toBeNull();
    expect(toastMock.success).toHaveBeenCalled();
  });

  it('exposes at least 8 editable visual parameters in the editor', async () => {
    renderTab();
    await createCustom();
    // 8 color pickers + radius slider + font-size slider
    const colorInputs = queryAll('button');
    expect(query('[aria-label="圆角大小"]')).not.toBeNull();
    expect(query('[aria-label="字号"]')).not.toBeNull();
    expect(
      queryAll('[aria-label]').filter((el) =>
        /主色|背景色|文字色|卡片背景|边框色|危险色|次要文字色/.test(
          el.getAttribute('aria-label') ?? '',
        ),
      ).length,
    ).toBeGreaterThanOrEqual(7);
    expect(colorInputs.length).toBeGreaterThan(0);
  });

  it('shows new visual effect controls in the editor', async () => {
    renderTab();
    await createCustom();
    // New sections should be visible
    expect(byText('视觉效果')).not.toBeNull();
    expect(byText('表面透明度与毛玻璃')).not.toBeNull();
    expect(byText('布局参数')).not.toBeNull();
    // Animation speed selector
    expect(byText('动画速度')).not.toBeNull();
    // Background type buttons
    expect(byText('纯色')).not.toBeNull();
    expect(byText('渐变')).not.toBeNull();
    expect(byText('网格')).not.toBeNull();
    expect(byText('噪点')).not.toBeNull();
    expect(byText('粒子')).not.toBeNull();
    // Transparency controls
    expect(query('[aria-label="表面透明度"]')).not.toBeNull();
    expect(query('[aria-label="毛玻璃模糊"]')).not.toBeNull();
  });

  it('switching theme updates the document', async () => {
    renderTab();
    expect(preferences.theme.mode).toBe('dark');
    expect(root.dataset.atTheme).toBe('dark');
    userClick(buttonByName(/^冷灰白/));
    // 原版断言 html.dark 消失；这里 html.dark 归宿主写，本模块把宿主切到 light。
    await waitFor(() => preferences.theme.mode === 'light', '宿主切到亮色');
    expect(root.dataset.atTheme).toBe('light');
    expect(useThemeStore.getState().themeId).toBe('light');
  });

  it('does not offer the retired automatic schedule controls', () => {
    renderTab();
    expect(
      queryAll('[role="switch"]').find(
        (el) =>
          el.getAttribute('aria-label') === '按时间自动切换' ||
          (el.textContent ?? '').includes('按时间自动切换'),
      ),
    ).toBeUndefined();
    expect(byText('按时间自动切换')).toBeNull();
    expect(query('[aria-label="夜间开始"]')).toBeNull();
  });

  it('supports manual warm-white selection', () => {
    renderTab();
    userClick(buttonByName(/^暖白/));
    expect(useThemeStore.getState().themeId).toBe('warm');
  });

  it('offers export/import actions for custom themes', async () => {
    renderTab();
    await createCustom();
    expect(byText('导入 JSON')).not.toBeNull();
    expect(byText('导出')).not.toBeNull();
  });

  // ── 转写时补的用例：选择器 ───────────────────────────────

  it('marks the selected card and shows 内置 / 自定义 badges', async () => {
    renderTab();
    const dark = buttonByName(/^深石墨/);
    expect(dark.className).toContain('border-primary bg-primary/5');
    expect(dark.textContent).toContain('内置');
    expect(buttonByName(/^冷灰白/).className).toContain('border-border');
    expect(buttonByName(/^跟随系统$/).textContent?.trim()).toBe('跟随系统');
    expect(
      byText('暂无自定义主题。点击「新建」创建，或导入 JSON 主题配置。'),
    ).not.toBeNull();
    expect(query('[data-testid="theme-editor"]')).toBeNull();

    await createCustom();
    const mine = buttonByName(/^我的主题/);
    expect(mine.textContent).toContain('自定义');
    expect(mine.className).toContain('border-primary bg-primary/5');
    expect(buttonByName(/^深石墨/).className).toContain('border-border');
    expect(
      byText('暂无自定义主题。点击「新建」创建，或导入 JSON 主题配置。'),
    ).toBeNull();
    expect(byText('暗色底')).not.toBeNull();
    expect(toastMock.success).toHaveBeenCalledWith(
      '已创建自定义主题，现在可以调整各项参数',
    );
  });

  it('applies warm / high-contrast marks and keeps them after a reload', async () => {
    renderTab();
    userClick(buttonByName(/^暖白/));
    await settle(0);
    expect(root.classList.contains('warm')).toBe(true);
    expect(root.classList.contains('high-contrast')).toBe(false);
    expect(root.dataset.atTheme).toBe('warm');
    expect(preferences.theme.mode).toBe('light');

    userClick(buttonByName(/^高对比度/));
    await settle(0);
    expect(root.classList.contains('high-contrast')).toBe(true);
    expect(root.classList.contains('warm')).toBe(false);
    expect(root.dataset.atTheme).toBe('high-contrast');
    expect(preferences.theme.mode).toBe('dark');

    await simulateReload();
    expect(useThemeStore.getState().themeId).toBe('high-contrast');
    expect(root.classList.contains('high-contrast')).toBe(true);
    expect(root.dataset.atTheme).toBe('high-contrast');
    expect(preferences.theme.mode).toBe('dark');
  });

  it('"跟随系统" hands the light/dark decision to the host', async () => {
    // jsdom 没有 matchMedia；宿主切到 auto 时要读系统偏好。
    vi.stubGlobal('matchMedia', (media: string) => ({
      matches: media.includes('dark'),
      media,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }));
    renderTab();
    userClick(buttonByName(/^跟随系统$/));
    await settle(0);
    expect(useThemeStore.getState().themeId).toBe('system');
    expect(preferences.theme.mode).toBe('auto');
    expect(buttonByName(/^跟随系统$/).className).toContain(
      'border-primary bg-primary/5',
    );
  });

  it('shows the editor only while a custom theme is selected', async () => {
    renderTab();
    await createCustom();
    expect(byText('导出')).not.toBeNull();
    userClick(buttonByName(/^深石墨/));
    await settle(0);
    expect(query('[data-testid="theme-editor"]')).toBeNull();
    // 自定义主题还在列表里，但没选中就没有「导出」。
    expect(useThemeStore.getState().customThemes).toHaveLength(1);
    expect(byText('导出')).toBeNull();
    userClick(buttonByName(/^我的主题/));
    await settle(0);
    expect(query('[data-testid="theme-editor"]')).not.toBeNull();
  });

  it('gives a second custom theme a fresh id and the current base', async () => {
    renderTab();
    userClick(buttonByName(/^冷灰白/));
    await settle(0);
    await createCustom();
    expect(currentCustom().id).toBe('my-theme');
    expect(currentCustom().base).toBe('light');
    expect(currentCustom().variables?.['--primary']).toBe('#25282d');
    expect(byText('亮色底')).not.toBeNull();

    userClick(buttonOf('新建'));
    await waitFor(
      () => useThemeStore.getState().customThemes.length === 2,
      '第二个自定义主题',
    );
    const ids = useThemeStore.getState().customThemes.map((t) => t.id);
    expect(new Set(ids).size).toBe(2);
    expect(useThemeStore.getState().themeId).toBe(ids[1]);
  });

  // ── 转写时补的用例：编辑后实际生效 ───────────────────────

  it('a new custom theme takes effect in the module scope right away', async () => {
    renderTab();
    await createCustom();
    expect(root.dataset.atTheme).toBe('my-theme');
    const scoped = getScopedDeclarations();
    // 暗色预设：#e9ebef / #1b1d22 换成宿主的 HSL 三元组。
    expect(scoped['--primary']).toBe('220 15.79% 92.55%');
    expect(scoped['--background']).toBe('222.86 11.48% 11.96%');
    expect(scoped['--radius']).toBe('0.625rem');
    expect(scoped['--at-font-scale']).toBe('1');
    // 宿主自己的 `<html>` 内联变量没有被本模块写。
    expect(root.style.getPropertyValue('--background')).not.toBe('#1b1d22');
    expect(preferences.theme.mode).toBe('dark');
  });

  it('quick colour scheme changes the scoped variables and survives a reload', async () => {
    renderTab();
    await createCustom();
    userClick(buttonByName(/^深海$/));
    await settle(0);
    expect(toastMock.success).toHaveBeenCalledWith('已应用配色方案');
    const expected = {
      '--primary': '217.22 91.22% 59.8%',
      '--primary-foreground': '0 0% 100%',
      '--background': '222.22 47.37% 11.18%',
      '--card': '217.24 32.58% 17.45%',
      '--border': '215.29 25% 26.67%',
    };
    expect(getScopedDeclarations()).toMatchObject(expected);
    // 预设没覆盖到的变量保持原值。
    expect(currentCustom().variables?.['--ring']).toBe('#9198a4');
    // 颜色输入框回显新值。
    expect(byLabel('主色').value).toBe('#3b82f6');

    await simulateReload();
    expect(useThemeStore.getState().themeId).toBe('my-theme');
    expect(root.dataset.atTheme).toBe('my-theme');
    expect(getScopedDeclarations()).toMatchObject(expected);
  });

  it('colour pickers and hex fields write through to the scope', async () => {
    renderTab();
    await createCustom();
    await setInput('主色', '#ff0000');
    expect(getScopedDeclarations()['--primary']).toBe('0 100% 50%');
    expect(currentCustom().variables?.['--primary']).toBe('#ff0000');

    // 取色器旁边的文本框：可以写任意 CSS 颜色。
    const hexField =
      byLabel('背景色').parentElement?.querySelectorAll('input')[1];
    expect(hexField).toBeTruthy();
    typeInto(hexField as HTMLInputElement, 'rgb(0 255 0)');
    await settle(0);
    expect(currentCustom().variables?.['--background']).toBe('rgb(0 255 0)');
    expect(getScopedDeclarations()['--background']).toBe('120 100% 50%');
    // 不是 6 位 hex 时取色器退回 #888888。
    expect(byLabel('背景色').value).toBe('#888888');

    // 只有本模块才有的变量（图表色）同时内联在 <html> 上。
    await setInput('图表 1', '#123456');
    expect(getScopedDeclarations()['--chart-1']).toBe('#123456');
    expect(root.style.getPropertyValue('--chart-1')).toBe('#123456');
  });

  it('layout sliders change radius / font scale / spacing and survive a reload', async () => {
    renderTab();
    await createCustom();
    await setInput('圆角大小', 1);
    await setInput('字号', 18);
    await setInput('间距基准', 0.3);
    expect(byText('圆角大小（1 rem）')).not.toBeNull();
    expect(byText('字号（18 px，缩放整体界面）')).not.toBeNull();
    expect(byText('间距基准（0.3 rem）')).not.toBeNull();
    const check = () => {
      const scoped = getScopedDeclarations();
      expect(scoped['--radius']).toBe('1rem');
      expect(scoped['--at-font-scale']).toBe('1.125');
      expect(scoped['--spacing']).toBe('calc(0.3rem * 1.125)');
      expect(root.dataset.atFontScale).toBe('1.125');
    };
    check();
    expect(currentCustom()).toMatchObject({
      radius: 1,
      fontSize: 18,
      spacing: 0.3,
    });

    await simulateReload();
    check();
  });

  it('surface transparency and blur toggle the glass marks', async () => {
    renderTab();
    await createCustom();
    expect(byText('表面透明度（1.00，1=不透明)')).not.toBeNull();
    expect(byText('毛玻璃模糊（0px）')).not.toBeNull();
    expect(document.body.classList.contains('glass-surfaces')).toBe(false);

    await setInput('表面透明度', 0.5);
    await setInput('毛玻璃模糊', 12);
    expect(byText('表面透明度（0.50，1=不透明)')).not.toBeNull();
    expect(byText('毛玻璃模糊（12px）')).not.toBeNull();
    const check = () => {
      expect(root.dataset.surfaceTransparency).toBe('0.5');
      expect(root.style.getPropertyValue('--surface-transparency')).toBe('0.5');
      expect(document.body.classList.contains('glass-surfaces')).toBe(true);
      expect(root.dataset.backdropBlur).toBe('12');
      expect(root.style.getPropertyValue('--glass-blur')).toBe('12px');
    };
    check();

    await simulateReload();
    check();
  });

  it('animation speed, font family and base selects take effect', async () => {
    renderTab();
    await createCustom();
    // 下拉顺序：基础模式、动画速度、字体风格。
    await choose(1, 'slow');
    expect(root.dataset.animationSpeed).toBe('slow');
    expect(document.body.classList.contains('animate-slow')).toBe(true);
    await choose(1, 'none');
    expect(document.body.classList.contains('animate-slow')).toBe(false);
    expect(document.body.classList.contains('animate-none')).toBe(true);

    expect(byText('选择字体风格')).not.toBeNull();
    await choose(2, 'mono');
    expect(currentCustom().fontFamily).toBe('mono');
    expect(getScopedDeclarations()['font-family']).toBe(
      FONT_FAMILY_STACKS.mono,
    );
    expect(getScopedDeclarations()['--font-family']).toBe(
      FONT_FAMILY_STACKS.mono,
    );

    // 改基础模式：主题的 base 变了，本模块把宿主切到对应明暗。
    expect(preferences.theme.mode).toBe('dark');
    await choose(0, 'light');
    expect(currentCustom().base).toBe('light');
    expect(preferences.theme.mode).toBe('light');
    expect(useThemeStore.getState().themeId).toBe('my-theme');
    expect(byText('亮色底')).not.toBeNull();

    await simulateReload();
    expect(root.dataset.animationSpeed).toBe('none');
    expect(document.body.classList.contains('animate-none')).toBe(true);
    expect(getScopedDeclarations()['font-family']).toBe(
      FONT_FAMILY_STACKS.mono,
    );
    expect(useThemeStore.getState().themeId).toBe('my-theme');
    expect(preferences.theme.mode).toBe('light');
  });

  it('background effects switch body marks and reveal their own controls', async () => {
    renderTab();
    await createCustom();
    expect(query('[aria-label="渐变颜色 1"]')).toBeNull();

    // 渐变：方向 + 颜色（凑够 2 个才写入，与原版一致）。
    userClick(buttonOf('渐变'));
    await settle(0);
    expect(buttonOf('渐变').className).toContain(
      'border-primary bg-primary/10',
    );
    expect(root.dataset.bgType).toBe('gradient');
    expect(document.body.classList.contains('bg-gradient')).toBe(true);
    expect(root.style.getPropertyValue('--gradient-dir')).toBe('to-br');
    expect(byLabel('渐变颜色 1').value).toBe('#10b981');
    expect(byLabel('渐变颜色 2').value).toBe('#3b82f6');
    expect(byLabel('渐变颜色 3').value).toBe('#8b5cf6');
    // 下拉顺序变成：基础模式、动画速度、渐变方向、字体风格。
    await choose(2, 'radial');
    expect(root.style.getPropertyValue('--gradient-dir')).toBe('radial');
    await setInput('渐变颜色 1', '#ff0000');
    expect(currentCustom().gradientColors).toEqual(['#ff0000']);
    expect(root.style.getPropertyValue('--bg-gradient-start')).toBe('');
    await setInput('渐变颜色 2', '#00ff00');
    expect(currentCustom().gradientColors).toEqual(['#ff0000', '#00ff00']);
    expect(root.style.getPropertyValue('--bg-gradient-start')).toBe('#ff0000');
    expect(root.style.getPropertyValue('--bg-gradient-mid')).toBe('#00ff00');
    expect(root.style.getPropertyValue('--bg-gradient-end')).toBe('#00ff00');

    // 网格：沿用同一组颜色。
    userClick(buttonOf('网格'));
    await settle(0);
    expect(document.body.classList.contains('bg-gradient')).toBe(false);
    expect(document.body.classList.contains('bg-mesh')).toBe(true);
    expect(root.style.getPropertyValue('--bg-mesh-color-1')).toBe('#ff0000');
    expect(query('[aria-label="渐变颜色 1"]')).not.toBeNull();

    // 噪点。
    userClick(buttonOf('噪点'));
    await settle(0);
    expect(query('[aria-label="渐变颜色 1"]')).toBeNull();
    expect(byText('噪点透明度（0.03）')).not.toBeNull();
    expect(document.body.classList.contains('bg-noise')).toBe(true);
    await setInput('噪点透明度', 0.1);
    expect(byText('噪点透明度（0.1）')).not.toBeNull();
    expect(root.style.getPropertyValue('--bg-noise-opacity')).toBe('0.1');
    expect(root.dataset.noiseOpacity).toBe('0.1');

    // 粒子。
    userClick(buttonOf('粒子'));
    await settle(0);
    expect(query('[aria-label="噪点透明度"]')).toBeNull();
    expect(byText('粒子密度（30）')).not.toBeNull();
    await setInput('粒子密度', 50);
    expect(byText('粒子密度（50）')).not.toBeNull();
    const check = () => {
      expect(root.dataset.bgType).toBe('particles');
      expect(document.body.classList.contains('bg-particles')).toBe(true);
      expect(document.body.classList.contains('bg-noise')).toBe(false);
      expect(root.style.getPropertyValue('--bg-particle-density')).toBe('50');
      expect(root.dataset.particleDensity).toBe('50');
    };
    check();

    await simulateReload();
    check();

    // 回到纯色：背景标记全部清掉。
    mountBody(ThemeTab);
    userClick(buttonOf('纯色'));
    await settle(0);
    expect(root.dataset.bgType).toBe('solid');
    for (const cls of ['bg-gradient', 'bg-mesh', 'bg-noise', 'bg-particles']) {
      expect(document.body.classList.contains(cls)).toBe(false);
    }
    expect(query('[aria-label="粒子密度"]')).toBeNull();
  });

  it('renaming updates the card and the editor heading', async () => {
    renderTab();
    await createCustom();
    expect(inputUnder('主题名称').value).toBe('我的主题');
    typeInto(inputUnder('主题名称'), '品牌蓝');
    await settle(0);
    expect(currentCustom()).toMatchObject({
      name: '我的主题',
      nameZh: '品牌蓝',
    });
    expect(buttonByName(/^品牌蓝/).textContent).toContain('自定义');
    expect(
      must('[data-testid="theme-editor"]').textContent?.replaceAll(/\s+/g, ''),
    ).toContain('编辑「品牌蓝」（改动实时预览并自动保存）');
    // 删除按钮的名称仍取 `name`（原版如此）。
    expect(query('[aria-label="删除主题 我的主题"]')).not.toBeNull();
  });

  it('custom body class is added, replaced and removed', async () => {
    renderTab();
    await createCustom();
    const field = () => inputUnder('自定义 Body 类名');
    expect(field().getAttribute('placeholder')).toBe(
      '可选，用于添加额外 CSS 类',
    );
    typeInto(field(), 'brand-skin extra');
    await settle(0);
    expect(document.body.classList.contains('brand-skin')).toBe(true);
    expect(document.body.classList.contains('extra')).toBe(true);
    expect(root.dataset.bodyClass).toBe('brand-skin extra');

    await simulateReload();
    expect(document.body.classList.contains('brand-skin')).toBe(true);
    expect(document.body.classList.contains('extra')).toBe(true);

    mountBody(ThemeTab);
    typeInto(field(), '');
    await settle(0);
    expect(currentCustom().bodyClass).toBeUndefined();
    expect(document.body.classList.contains('brand-skin')).toBe(false);
    expect(document.body.classList.contains('extra')).toBe(false);
    expect(Object.hasOwn(root.dataset, 'bodyClass')).toBe(false);
  });

  // ── 转写时补的用例：删除 / 导入 / 导出 ───────────────────

  it('deleting the selected custom theme falls back to the default theme', async () => {
    renderTab();
    await createCustom();
    await setInput('主色', '#ff0000');
    userClick(byLabel('删除主题 我的主题'));
    await settle(0);
    expect(toastMock.success).toHaveBeenCalledWith('已删除自定义主题');
    expect(useThemeStore.getState().customThemes).toEqual([]);
    expect(useThemeStore.getState().themeId).toBe('light');
    expect(query('[data-testid="theme-editor"]')).toBeNull();
    expect(root.dataset.atTheme).toBe('light');
    expect(Object.hasOwn(getScopedDeclarations(), '--primary')).toBe(false);
    expect(preferences.theme.mode).toBe('light');
    expect(
      JSON.parse(localStorage.getItem(THEME_STORAGE_KEY) ?? '{}').state,
    ).toEqual({ themeId: 'light', customThemes: [] });
  });

  it('exports the selected custom theme as a JSON download', async () => {
    renderTab();
    await createCustom();
    const blobs: Blob[] = [];
    const createObjectURL = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return 'blob:theme';
    });
    const revokeObjectURL = vi.fn();
    Object.assign(URL, { createObjectURL, revokeObjectURL });
    const downloads: Array<{ download: string; href: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
      function click(this: HTMLAnchorElement) {
        downloads.push({ download: this.download, href: this.href });
      },
    );
    try {
      userClick(buttonOf('导出'));
      await settle(0);
      expect(downloads).toEqual([
        { download: 'agentteams-theme-my-theme.json', href: 'blob:theme' },
      ]);
      expect(blobs).toHaveLength(1);
      expect(blobs[0]?.type).toBe('application/json');
      expect(blobs[0]?.size).toBe(
        new Blob([exportTheme(currentCustom())]).size,
      );
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:theme');
    } finally {
      Reflect.deleteProperty(URL, 'createObjectURL');
      Reflect.deleteProperty(URL, 'revokeObjectURL');
    }
  });

  it('imports a theme file, selects it and applies it', async () => {
    renderTab();
    const input = byLabel('导入主题配置文件');
    expect(input.getAttribute('accept')).toBe('application/json,.json');
    const click = vi.spyOn(input, 'click').mockImplementation(() => {});
    userClick(buttonOf('导入 JSON'));
    expect(click).toHaveBeenCalledTimes(1);

    importFile(
      jsonFile({
        kind: 'agentteams-dashboard-theme',
        version: 1,
        theme: {
          id: 'brand',
          name: 'Brand',
          base: 'light',
          variables: { '--primary': '#1677ff' },
          radius: 0.75,
        },
      }),
    );
    await waitFor(
      () => useThemeStore.getState().themeId === 'brand',
      '导入后选中',
    );
    expect(toastMock.success).toHaveBeenCalledWith('主题「Brand」导入成功');
    expect(input.value).toBe('');
    expect(root.dataset.atTheme).toBe('brand');
    expect(getScopedDeclarations()['--primary']).toBe('215.02 100% 54.31%');
    expect(getScopedDeclarations()['--radius']).toBe('0.75rem');
    expect(preferences.theme.mode).toBe('light');
    await settle(0);
    expect(query('[data-testid="theme-editor"]')).not.toBeNull();
    expect(buttonByName(/^Brand/).textContent).toContain('自定义');

    await simulateReload();
    expect(useThemeStore.getState().themeId).toBe('brand');
    expect(getScopedDeclarations()['--primary']).toBe('215.02 100% 54.31%');
  });

  it('reports import failures without touching the current theme', async () => {
    renderTab();
    importFile(jsonFile('{ not json'));
    await waitFor(
      () => toastMock.error.mock.calls.length === 1,
      '导入失败提示',
    );
    expect(toastMock.error).toHaveBeenLastCalledWith('文件不是合法的 JSON');

    // 不是主题校验错误（读文件本身失败）：统一提示「导入失败」。
    importFile({
      text: async () => {
        throw new Error('读不了');
      },
    });
    await waitFor(
      () => toastMock.error.mock.calls.length === 2,
      '导入失败提示',
    );
    expect(toastMock.error).toHaveBeenLastCalledWith('导入失败');

    expect(useThemeStore.getState().customThemes).toEqual([]);
    expect(useThemeStore.getState().themeId).toBe('dark');
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  // ── 转写时补的用例：企业锁定 ─────────────────────────────

  it('locks every switch / create / import / delete control under an enterprise lock', async () => {
    useThemeStore.setState({
      customThemes: [{ id: 'mine', name: 'Mine', base: 'dark' }],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          {
            themes: [
              {
                id: 'corp',
                name: 'Corp',
                nameZh: '企业蓝',
                base: 'dark',
                variables: { '--primary': '#1677ff' },
              },
            ],
            defaultTheme: 'corp',
            locked: true,
          },
          { status: 200 },
        ),
      ),
    );
    renderTab();
    expect(byText('企业配置已锁定主题切换')).toBeNull();
    await waitFor(
      () => byText('企业配置已锁定主题切换') !== null,
      '企业锁定提示',
    );
    const corp = buttonByName(/^企业蓝/);
    expect(corp.textContent).toContain('企业');
    expect(corp.disabled).toBe(true);
    expect(buttonByName(/^跟随系统$/).disabled).toBe(true);
    expect(buttonByName(/^冷灰白/).disabled).toBe(true);
    expect(buttonOf('新建').disabled).toBe(true);
    expect(buttonOf('导入 JSON').disabled).toBe(true);
    expect(byLabel<HTMLButtonElement>('删除主题 Mine').disabled).toBe(true);
    // 锁定的企业主题已经生效。
    expect(root.dataset.atTheme).toBe('corp');
    expect(getScopedDeclarations()['--primary']).toBe('215.02 100% 54.31%');

    // 用 `el.click()`：禁用的按钮不派发 click（`dispatchEvent` 在 jsdom 里会绕过禁用态）。
    buttonByName(/^冷灰白/).click();
    buttonOf('新建').click();
    byLabel<HTMLButtonElement>('删除主题 Mine').click();
    await settle(0);
    expect(useThemeStore.getState().themeId).toBe('dark');
    expect(useThemeStore.getState().customThemes).toHaveLength(1);
    expect(root.dataset.atTheme).toBe('corp');
    // 企业主题不可编辑。
    expect(query('[data-testid="theme-editor"]')).toBeNull();
  });
});
