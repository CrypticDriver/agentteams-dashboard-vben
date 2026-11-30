import type { ThemeDefinition } from '@/lib/theme/types';

import { preferences, updatePreferences } from '@vben/preferences';

import {
  cleanup,
  mountHost,
  must,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { __resetRequestForTests } from '@/core/request';
import {
  clearTheme,
  getScopedDeclarations,
  THEME_SCOPE_STYLE_ID,
} from '@/lib/theme/apply';
import { THEME_STORAGE_KEY, useThemeStore } from '@/lib/theme/theme-store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  __resetThemeForTests,
  ensureThemeInstalled,
  SYSTEM_THEME_ID,
  useTheme,
} from './theme-provider';

/**
 * 原版 `theme-provider.test.tsx` 的 8 个用例 + 嵌入宿主后新增的约束：
 * `html.dark` 只由宿主偏好设置写、本模块的明暗跟随宿主、主题只作用在 `.at-root`。
 *
 * 原版断言里的 `dataset.theme` 对应这里的 `dataset.atTheme`（`data-theme` 是宿主的
 * 内置主题标记），内联的 `--primary` 对应作用域规则里的三元组。
 */

const root = document.documentElement;

function mountProbe() {
  mountHost({
    components: {},
    setup: () => {
      const { theme, resolvedTheme, setTheme, themes, locked } = useTheme();
      return { theme, resolvedTheme, setTheme, themes, locked };
    },
    template: `<div>
      <span data-testid="theme-id">{{ theme }}</span>
      <span data-testid="resolved">{{ resolvedTheme.id }}</span>
      <span data-testid="base">{{ resolvedTheme.base }}</span>
      <span data-testid="count">{{ themes.length }}</span>
      <span data-testid="locked">{{ locked }}</span>
      <button data-testid="go-light" @click="setTheme('light')">go light</button>
      <button data-testid="go-dark" @click="setTheme('dark')">go dark</button>
    </div>`,
  });
}

const text = (testId: string) => must(`[data-testid="${testId}"]`).textContent;

function notFoundFetch() {
  return vi.fn(async () => new Response(null, { status: 404 }));
}

function jsonFetch(body: unknown) {
  return vi.fn(async () => Response.json(body, { status: 200 }));
}

/** 可控的系统明暗偏好（jsdom 没有 matchMedia）。 */
function stubSystemScheme(initialDark: boolean) {
  const listeners = new Set<(event: { matches: boolean }) => void>();
  let dark = initialDark;
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return dark && query.includes('dark');
    },
    media: query,
    addEventListener: (_type: string, cb: (e: { matches: boolean }) => void) =>
      listeners.add(cb),
    removeEventListener: (
      _type: string,
      cb: (e: { matches: boolean }) => void,
    ) => listeners.delete(cb),
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  }));
  return {
    listeners,
    set(next: boolean) {
      dark = next;
      for (const cb of listeners) cb({ matches: next });
    },
  };
}

/**
 * 宿主初始化后对系统偏好变化的处理（`@vben-core/preferences` 的 `setupWatcher`，
 * 单测里宿主没有初始化，这里照抄它的动作）：auto 模式下先切到实际明暗、再切回 auto。
 */
function hostSystemListener({ matches }: { matches: boolean }) {
  if (preferences.theme.mode === 'auto') {
    updatePreferences({ theme: { mode: matches ? 'dark' : 'light' } });
    updatePreferences({ theme: { mode: 'auto' } });
  }
}

function setHostMode(mode: 'auto' | 'dark' | 'light') {
  updatePreferences({ theme: { mode } });
}

describe('ensureThemeInstalled + useTheme', () => {
  beforeEach(() => {
    __resetThemeForTests();
    __resetRequestForTests();
    clearTheme();
    setHostMode('light');
    useThemeStore.setState({
      themeId: 'light',
      customThemes: [],
      enterpriseThemes: [],
      enterpriseDefaultTheme: null,
      enterpriseLocked: false,
      enterpriseLoaded: false,
    });
    vi.stubGlobal('fetch', notFoundFetch());
  });
  afterEach(() => {
    cleanup();
    __resetThemeForTests();
    clearTheme();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  // ── 原版用例 ────────────────────────────────────────────

  it('keeps a fixed theme across nightfall without a clock timer', async () => {
    const system = stubSystemScheme(false);
    system.listeners.add(hostSystemListener);
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 7, 18, 59, 59));
    useThemeStore.setState({ themeId: 'light' });
    ensureThemeInstalled({ disableEnterprise: true });
    mountProbe();
    expect(root.dataset.atTheme).toBe('light');
    vi.advanceTimersByTime(1000);
    expect(root.dataset.atTheme).toBe('light');
    userClick(must('[data-testid="go-light"]'));
    vi.advanceTimersByTime(0);
    // 宿主偏好设置的保存是防抖的（150ms），除此之外本模块不起任何定时器。
    vi.advanceTimersByTime(200);
    expect(vi.getTimerCount()).toBe(0);
    vi.setSystemTime(new Date(2026, 10, 8, 23));
    window.dispatchEvent(new Event('focus'));
    // 天黑了、系统切到暗色：选的是固定主题，不跟。
    system.set(true);
    expect(root.dataset.atTheme).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);
  });

  it('keeps an explicit warm theme after sleep at night', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 7, 12));
    useThemeStore.setState({ themeId: 'warm' });
    ensureThemeInstalled({ disableEnterprise: true });
    mountProbe();
    expect(root.dataset.atTheme).toBe('warm');
    expect(root.classList.contains('dark')).toBe(false);
    vi.setSystemTime(new Date(2026, 10, 7, 22));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(root.dataset.atTheme).toBe('warm');
    expect(root.classList.contains('warm')).toBe(true);
  });

  it('keeps the fixed theme when enterprise locking has no default override', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 7, 18, 59, 59));
    useThemeStore.setState({ themeId: 'light' });
    ensureThemeInstalled({ disableEnterprise: true });
    mountProbe();
    useThemeStore.getState().setEnterpriseConfig({ themes: [], locked: true });
    vi.advanceTimersByTime(1000);
    expect(root.dataset.atTheme).toBe('light');
  });

  it('applies the selected built-in theme to the document', async () => {
    setHostMode('dark');
    useThemeStore.setState({ themeId: 'dark' });
    ensureThemeInstalled();
    mountProbe();
    await settle(0);
    // dark 类是宿主偏好设置写的；本模块只写自己的标记。
    expect(root.classList.contains('dark')).toBe(true);
    expect(preferences.theme.mode).toBe('dark');
    expect(root.dataset.atTheme).toBe('dark');
    expect(text('resolved')).toBe('dark');
  });

  it('switches themes at runtime without a reload', async () => {
    setHostMode('dark');
    useThemeStore.setState({ themeId: 'dark' });
    ensureThemeInstalled();
    mountProbe();
    await settle(0);
    expect(root.classList.contains('dark')).toBe(true);

    userClick(must('[data-testid="go-light"]'));
    await settle(0);
    // 经宿主偏好设置切到亮色。
    expect(preferences.theme.mode).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.dataset.atTheme).toBe('light');
    expect(text('resolved')).toBe('light');

    userClick(must('[data-testid="go-dark"]'));
    await settle(0);
    expect(preferences.theme.mode).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.dataset.atTheme).toBe('dark');
  });

  it('applies a custom theme variables inside the module scope', async () => {
    const custom: ThemeDefinition = {
      id: 'brand',
      name: 'Brand',
      base: 'light',
      variables: { '--primary': '#ff0000' },
    };
    useThemeStore.setState({ themeId: 'brand', customThemes: [custom] });
    ensureThemeInstalled();
    mountProbe();
    await settle(0);
    // 原版：<html> 内联 --primary: #ff0000。这里：写进 .at-root 作用域，换成宿主的
    // HSL 三元组；<html> 上内联的 --primary 是宿主偏好设置写的主色，不被覆盖。
    const hostPrimary = root.style.getPropertyValue('--primary');
    expect(getScopedDeclarations()['--primary']).toBe('0 100% 50%');
    expect(hostPrimary).not.toBe('#ff0000');
    expect(hostPrimary).not.toBe('0 100% 50%');
    useThemeStore.getState().setThemeId('light');
    expect(getScopedDeclarations()['--primary']).toBeUndefined();
    expect(root.style.getPropertyValue('--primary')).toBe(hostPrimary);
    useThemeStore.getState().setThemeId('brand');
    expect(root.dataset.atTheme).toBe('brand');
  });

  it('exposes built-in themes and reflects the selection', () => {
    setHostMode('dark');
    useThemeStore.setState({ themeId: 'dark' });
    ensureThemeInstalled();
    mountProbe();
    expect(text('theme-id')).toBe('dark');
    expect(Number(text('count'))).toBeGreaterThanOrEqual(3);
  });

  it('useTheme installs the theme on first use instead of throwing', () => {
    // 原版：Provider 之外调用 useTheme 抛错。这里没有 Provider，首次使用即安装。
    useThemeStore.setState({ themeId: 'warm' });
    expect(Object.hasOwn(root.dataset, 'atTheme')).toBe(false);
    const { theme, resolvedTheme } = useTheme();
    expect(theme.value).toBe('warm');
    expect(resolvedTheme.value.id).toBe('warm');
    expect(root.dataset.atTheme).toBe('warm');
    expect(SYSTEM_THEME_ID).toBe('system');
  });

  // ── 首帧 / 幂等 ─────────────────────────────────────────

  it('applies synchronously on the first call and is idempotent', async () => {
    const fetchMock = notFoundFetch();
    vi.stubGlobal('fetch', fetchMock);
    useThemeStore.setState({ themeId: 'warm' });
    ensureThemeInstalled();
    // 同步生效：不等任何异步。
    expect(root.classList.contains('warm')).toBe(true);
    expect(root.dataset.atTheme).toBe('warm');

    ensureThemeInstalled();
    ensureThemeInstalled({ disableEnterprise: true });
    useTheme();
    await settle(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0 as never]).toBe('/api/dashboard/theme/');
    expect(document.querySelectorAll(`#${THEME_SCOPE_STYLE_ID}`)).toHaveLength(
      1,
    );
  });

  it('disableEnterprise settles without a request; a later plain call still fetches', async () => {
    const fetchMock = notFoundFetch();
    vi.stubGlobal('fetch', fetchMock);
    ensureThemeInstalled({ disableEnterprise: true });
    const { loadingEnterprise } = useTheme();
    expect(useThemeStore.getState().enterpriseLoaded).toBe(true);
    expect(loadingEnterprise.value).toBe(false);
    await settle(0);
    expect(fetchMock).not.toHaveBeenCalled();

    ensureThemeInstalled();
    await settle(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  // ── 明暗只有宿主一个写入方 ───────────────────────────────

  it('never writes html.dark itself: the host preference is the only writer', async () => {
    // 宿主是亮色、本模块存的是暗色主题：安装时以宿主为准，不替宿主加 dark。
    useThemeStore.setState({ themeId: 'dark' });
    ensureThemeInstalled({ disableEnterprise: true });
    expect(root.classList.contains('dark')).toBe(false);
    expect(preferences.theme.mode).toBe('light');
    expect(useThemeStore.getState().themeId).toBe('light');
    expect(root.dataset.atTheme).toBe('light');
  });

  it('follows the host when it toggles dark, without writing back', async () => {
    useThemeStore.setState({ themeId: 'warm' });
    ensureThemeInstalled({ disableEnterprise: true });
    mountProbe();
    expect(root.classList.contains('warm')).toBe(true);

    setHostMode('dark');
    await settle(0);
    expect(preferences.theme.mode).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(useThemeStore.getState().themeId).toBe('dark');
    expect(root.classList.contains('warm')).toBe(false);
    expect(root.dataset.atTheme).toBe('dark');
    expect(text('resolved')).toBe('dark');
    expect(text('base')).toBe('dark');

    setHostMode('light');
    await settle(0);
    expect(preferences.theme.mode).toBe('light');
    expect(useThemeStore.getState().themeId).toBe('light');
    expect(root.dataset.atTheme).toBe('light');
  });

  it('pushes the base of the picked theme to the host', () => {
    ensureThemeInstalled({ disableEnterprise: true });
    const { setTheme, resolvedTheme } = useTheme();

    setTheme('high-contrast');
    expect(preferences.theme.mode).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);
    expect(root.classList.contains('high-contrast')).toBe(true);
    expect(resolvedTheme.value.id).toBe('high-contrast');

    setTheme('warm');
    expect(preferences.theme.mode).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);
    expect(root.classList.contains('high-contrast')).toBe(false);
    expect(root.classList.contains('warm')).toBe(true);
    // 没有来回打架：选中项停在用户选的那个。
    expect(useThemeStore.getState().themeId).toBe('warm');
  });

  it('pushes the new base when the active custom theme is edited', () => {
    const custom: ThemeDefinition = {
      id: 'brand',
      name: 'Brand',
      base: 'light',
      variables: { '--primary': '#ff0000' },
    };
    useThemeStore.setState({ themeId: 'brand', customThemes: [custom] });
    ensureThemeInstalled({ disableEnterprise: true });
    useThemeStore.getState().updateCustomTheme({ ...custom, base: 'dark' });
    expect(preferences.theme.mode).toBe('dark');
    expect(useThemeStore.getState().themeId).toBe('brand');
    expect(root.dataset.atTheme).toBe('brand');
  });

  it('maps "system" to the host auto mode and tracks the OS preference', () => {
    const system = stubSystemScheme(false);
    system.listeners.add(hostSystemListener);
    ensureThemeInstalled({ disableEnterprise: true });
    const { setTheme, resolvedTheme, theme } = useTheme();

    setTheme(SYSTEM_THEME_ID);
    expect(preferences.theme.mode).toBe('auto');
    expect(resolvedTheme.value.id).toBe('light');
    expect(root.dataset.atTheme).toBe('light');

    system.set(true);
    expect(preferences.theme.mode).toBe('auto');
    expect(theme.value).toBe(SYSTEM_THEME_ID);
    expect(resolvedTheme.value.id).toBe('dark');
    expect(root.dataset.atTheme).toBe('dark');
    expect(root.classList.contains('dark')).toBe(true);

    system.set(false);
    expect(theme.value).toBe(SYSTEM_THEME_ID);
    expect(resolvedTheme.value.id).toBe('light');
    expect(root.classList.contains('dark')).toBe(false);
  });

  it('falls back to "system" when the host is on auto and the stored theme disagrees', () => {
    stubSystemScheme(true);
    setHostMode('auto');
    useThemeStore.setState({ themeId: 'warm' });
    ensureThemeInstalled({ disableEnterprise: true });
    expect(preferences.theme.mode).toBe('auto');
    expect(useThemeStore.getState().themeId).toBe(SYSTEM_THEME_ID);
    expect(root.dataset.atTheme).toBe('dark');
    expect(root.classList.contains('warm')).toBe(false);
  });

  // ── 保存后生效并跨刷新保持 ───────────────────────────────

  it('persists the choice and re-applies it after a re-init', async () => {
    const custom: ThemeDefinition = {
      id: 'brand',
      name: 'Brand',
      base: 'dark',
      variables: { '--primary': '#1677ff', '--chart-1': '#ff0000' },
      radius: 0.75,
      fontSize: 18,
    };
    ensureThemeInstalled({ disableEnterprise: true });
    useThemeStore.getState().addCustomTheme(custom);
    useTheme().setTheme('brand');
    expect(getScopedDeclarations()['--primary']).toBe('215.02 100% 54.31%');
    expect(preferences.theme.mode).toBe('dark');

    // 模拟刷新：文档上的痕迹全没了，store 回到缺省值后从 localStorage 还原。
    // 宿主的明暗由宿主自己持久化，这里保持不变。
    __resetThemeForTests();
    expect(Object.hasOwn(root.dataset, 'atTheme')).toBe(false);
    expect(document.querySelector(`#${THEME_SCOPE_STYLE_ID}`)).toBeNull();
    const saved = JSON.parse(localStorage.getItem(THEME_STORAGE_KEY) ?? '{}');
    expect(saved.state.themeId).toBe('brand');
    useThemeStore.setState({
      themeId: 'light',
      customThemes: [],
      enterpriseLoaded: false,
    });
    localStorage.setItem(THEME_STORAGE_KEY, JSON.stringify(saved));
    await useThemeStore.persist.rehydrate();

    ensureThemeInstalled({ disableEnterprise: true });
    expect(useThemeStore.getState().themeId).toBe('brand');
    expect(root.dataset.atTheme).toBe('brand');
    const scoped = getScopedDeclarations();
    expect(scoped['--primary']).toBe('215.02 100% 54.31%');
    expect(scoped['--radius']).toBe('0.75rem');
    expect(scoped['--at-font-scale']).toBe('1.125');
    expect(root.style.getPropertyValue('--chart-1')).toBe('#ff0000');
    expect(root.dataset.atFontScale).toBe('1.125');
    expect(preferences.theme.mode).toBe('dark');
  });

  // ── 企业配置 ────────────────────────────────────────────

  it('loads the enterprise config through the module request layer', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchMock = jsonFetch({
      themes: [
        {
          id: 'corp',
          name: 'Corp',
          base: 'dark',
          variables: { '--primary': '#00ff00' },
        },
        { id: '', name: 'broken' },
      ],
      defaultTheme: 'corp',
      locked: false,
    });
    vi.stubGlobal('fetch', fetchMock);
    ensureThemeInstalled();
    const { themes, loadingEnterprise, locked } = useTheme();
    expect(loadingEnterprise.value).toBe(true);
    await settle(0);
    await settle(0);
    expect(loadingEnterprise.value).toBe(false);
    expect(locked.value).toBe(false);
    expect(themes.value.map((t) => t.id)).toContain('corp');
    expect(themes.value.find((t) => t.id === 'corp')?.enterprise).toBe(true);
    // 非法的企业主题跳过并告警。
    expect(themes.value.some((t) => t.name === 'broken')).toBe(false);
    expect(warn).toHaveBeenCalledWith(
      '[theme] skip invalid enterprise theme:',
      expect.any(String),
    );
    // 用户选的是固定主题：企业默认主题不覆盖。
    expect(useThemeStore.getState().themeId).toBe('light');
    expect(preferences.theme.mode).toBe('light');
  });

  it('honors the enterprise default when the user follows the system', async () => {
    stubSystemScheme(false);
    setHostMode('auto');
    useThemeStore.setState({ themeId: SYSTEM_THEME_ID });
    vi.stubGlobal(
      'fetch',
      jsonFetch({
        themes: [
          {
            id: 'corp',
            name: 'Corp',
            base: 'dark',
            variables: { '--primary': '#00ff00' },
          },
        ],
        defaultTheme: 'corp',
      }),
    );
    ensureThemeInstalled();
    await settle(0);
    await settle(0);
    expect(useThemeStore.getState().themeId).toBe('corp');
    expect(preferences.theme.mode).toBe('dark');
    expect(root.dataset.atTheme).toBe('corp');
    expect(getScopedDeclarations()['--primary']).toBe('120 100% 50%');
  });

  it('enforces a locked enterprise theme and tolerates the host toggling', async () => {
    vi.stubGlobal(
      'fetch',
      jsonFetch({
        themes: [
          {
            id: 'corp',
            name: 'Corp',
            base: 'dark',
            variables: { '--primary': '#00ff00' },
          },
        ],
        defaultTheme: 'corp',
        locked: true,
      }),
    );
    ensureThemeInstalled();
    mountProbe();
    await settle(0);
    await settle(0);
    expect(text('locked')).toBe('true');
    expect(text('resolved')).toBe('corp');
    expect(text('base')).toBe('dark');
    // 锁定主题到位时把宿主切到它的明暗。
    expect(preferences.theme.mode).toBe('dark');
    expect(root.dataset.atTheme).toBe('corp');

    // 锁定：切不动。
    userClick(must('[data-testid="go-light"]'));
    await settle(0);
    expect(text('resolved')).toBe('corp');
    expect(preferences.theme.mode).toBe('dark');

    // 用户在宿主里切到亮色：不把宿主改回去，锁定主题的变量照常生效，
    // resolvedTheme.base 如实报告当前明暗。
    setHostMode('light');
    await settle(0);
    expect(preferences.theme.mode).toBe('light');
    expect(text('resolved')).toBe('corp');
    expect(text('base')).toBe('light');
    expect(getScopedDeclarations()['--primary']).toBe('120 100% 50%');
    expect(useThemeStore.getState().themeId).toBe('light');
  });

  it('keeps a stored enterprise theme while its definition is still loading', async () => {
    setHostMode('dark');
    useThemeStore.setState({ themeId: 'corp' });
    let release: (response: Response) => void = () => {};
    vi.stubGlobal(
      'fetch',
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            release = resolve;
          }),
      ),
    );
    ensureThemeInstalled();
    // 定义还没到：先按宿主的明暗显示内置主题，不改用户的选择。
    expect(useThemeStore.getState().themeId).toBe('corp');
    expect(root.dataset.atTheme).toBe('dark');

    release(
      Response.json(
        {
          themes: [
            {
              id: 'corp',
              name: 'Corp',
              base: 'dark',
              variables: { '--primary': '#00ff00' },
            },
          ],
        },
        { status: 200 },
      ),
    );
    await settle(0);
    await settle(0);
    expect(useThemeStore.getState().themeId).toBe('corp');
    expect(root.dataset.atTheme).toBe('corp');
    expect(preferences.theme.mode).toBe('dark');
  });

  it('treats a failed enterprise request as "no enterprise config"', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    ensureThemeInstalled();
    const { loadingEnterprise, locked } = useTheme();
    await settle(0);
    await settle(0);
    expect(useThemeStore.getState().enterpriseLoaded).toBe(true);
    expect(loadingEnterprise.value).toBe(false);
    expect(locked.value).toBe(false);
  });
});
