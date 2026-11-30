import type { ExtractState } from '@/core/zstore';
import type { EnterpriseThemeConfig, ThemeDefinition } from '@/lib/theme/types';

import type { ComputedRef, EffectScope, Ref } from 'vue';

import { computed, effectScope, ref, watch } from 'vue';

import { preferences, updatePreferences } from '@vben/preferences';

import { atFetch } from '@/core/request';
import { apiUrl } from '@/lib/api-base';
import { applyTheme, clearTheme } from '@/lib/theme/apply';
import { normalizeThemeDefinition, ThemeConfigError } from '@/lib/theme/config';
import {
  resolveTheme,
  selectAvailableThemes,
  useThemeStore,
} from '@/lib/theme/theme-store';
import { BUILTIN_THEMES } from '@/lib/theme/themes';
import { SYSTEM_THEME_ID } from '@/lib/theme/types';

/**
 * 主题接入点（原版 `<ThemeProvider>` + `useTheme()`）。
 *
 * 原版用一个 Provider 包住全应用；这里没有组件，改成一次性安装：
 * `ensureThemeInstalled()` 幂等，外壳在页面 setup 里调用（登录页同样），第一次调用
 * 时同步把当前主题应用到文档上——等价于原版 `<head>` 里的内联初始化脚本，首帧
 * 就是对的。`useTheme()` 在未安装时自己安装，所以没有"必须在 Provider 内"的报错。
 *
 * 明暗与宿主的关系（`html.dark` 只有宿主偏好设置一个写入方）：
 *
 * - 本模块**不写** `html.dark`。要切明暗就调宿主的
 *   `updatePreferences({ theme: { mode } })`，由宿主去改。
 * - 本模块当前的明暗**从宿主状态推导**（`preferences.theme.mode`，`auto` 时取系统
 *   偏好），不是自己存一份。
 * - 用户在本模块里选主题（或企业配置下发默认/锁定主题）：按主题的 `base` 把宿主
 *   切到 `dark` / `light`；选"跟随系统"则把宿主切到 `auto`。
 * - 用户在宿主里切明暗（或安装时两边不一致）：本模块跟随——选中的主题 `base` 对不上
 *   时改选内置的 `dark` / `light`（宿主是 `auto` 时改选"跟随系统"）。这一步只改本模块
 *   的选中项，不回写宿主，所以两边不会互相打架。
 * - 企业锁定时选中项不可改：宿主被切到另一种明暗后，锁定主题的变量照常生效，
 *   `resolvedTheme.base` 如实报告宿主当前的明暗。
 */

export interface UseThemeResult {
  /** Selected id, or 'system' to follow the OS preference. */
  theme: ComputedRef<string>;
  /** The theme definition actually applied right now. */
  resolvedTheme: ComputedRef<ThemeDefinition>;
  /** All pickable themes (built-in + custom + enterprise). */
  themes: ComputedRef<ThemeDefinition[]>;
  /** Select a theme, or 'system' to follow the OS preference. */
  setTheme: (_id: string) => void;
  /** True when an enterprise config prevents switching. */
  locked: ComputedRef<boolean>;
  /** True while the enterprise config request is in flight. */
  loadingEnterprise: ComputedRef<boolean>;
}

export interface EnsureThemeOptions {
  /** Skip fetching the enterprise theme.config.json (tests / login page). */
  disableEnterprise?: boolean;
}

type ThemeState = ExtractState<typeof useThemeStore>;
type ThemeBase = ThemeDefinition['base'];
type HostMode = 'auto' | ThemeBase;

const DARK_MEDIA_QUERY = '(prefers-color-scheme: dark)';

function hasMatchMedia(): boolean {
  return (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  );
}

function getSystemPrefersDark(): boolean {
  return hasMatchMedia() ? window.matchMedia(DARK_MEDIA_QUERY).matches : true;
}

async function fetchEnterpriseConfig(): Promise<EnterpriseThemeConfig | null> {
  try {
    const res = await atFetch(apiUrl('/api/dashboard/theme'), {
      credentials: 'same-origin',
    });
    if (res.status === 404) return null;
    if (!res.ok) return null;
    const raw = (await res.json()) as {
      defaultTheme?: unknown;
      locked?: unknown;
      themes?: unknown[];
    };
    const themes = Array.isArray(raw.themes)
      ? raw.themes
          .map((t) => {
            try {
              return normalizeThemeDefinition(t, { allowEnterprise: true });
            } catch (error) {
              if (error instanceof ThemeConfigError) {
                console.warn(
                  '[theme] skip invalid enterprise theme:',
                  error.message,
                );
              }
              return null;
            }
          })
          .filter((t): t is ThemeDefinition => t !== null)
      : [];
    return {
      themes,
      defaultTheme:
        typeof raw.defaultTheme === 'string' ? raw.defaultTheme : undefined,
      locked: raw.locked === true,
    };
  } catch {
    return null;
  }
}

/** 实际生效的主题 id（企业锁定且有默认主题时以它为准，与 `resolveTheme` 一致）。 */
function effectiveThemeId(state: ThemeState): string {
  return state.enterpriseLocked && state.enterpriseDefaultTheme
    ? state.enterpriseDefaultTheme
    : state.themeId;
}

/** 选中的主题要求宿主处于哪种模式；主题不存在（企业主题尚未加载等）返回 null。 */
function desiredHostMode(state: ThemeState): HostMode | null {
  const id = effectiveThemeId(state);
  if (id === SYSTEM_THEME_ID) return 'auto';
  return selectAvailableThemes(state).find((t) => t.id === id)?.base ?? null;
}

interface Installation {
  loading: Ref<boolean>;
  result: UseThemeResult;
  scope: EffectScope;
  teardown: () => void;
}

let installation: Installation | null = null;
/** 企业配置请求是否已发起过（每次安装只发一次）。 */
let enterpriseStarted = false;
/** 安装代次：重置后，上一代在途的企业配置请求结果作废。 */
let generation = 0;
/** 正在把本模块的选中项对齐到宿主：这次 store 变更不回推宿主。 */
let adapting = false;

function install(): Installation {
  const scope = effectScope(true);
  const created = scope.run(() => {
    const state = useThemeStore();
    const loading = ref(false);
    // 系统偏好变化时让 `hostDark` 重新求值（宿主模式是 `auto` 时才用得到）。
    const systemTick = ref(0);

    const hostDark = computed(() => {
      const mode = preferences.theme.mode;
      if (mode === 'auto') {
        void systemTick.value;
        return getSystemPrefersDark();
      }
      return mode === 'dark';
    });

    const resolvedTheme = computed<ThemeDefinition>(() => {
      const theme = resolveTheme(state.value, hostDark.value);
      const hostBase: ThemeBase = hostDark.value ? 'dark' : 'light';
      if (theme.base === hostBase) return theme;
      // 明暗以宿主为准。内置明/暗主题（含"主题不存在"时的兜底）直接换成对应的
      // 另一个；其它主题保留定义，只把 `base` 改成实际的明暗。
      if (theme.id === 'light' || theme.id === 'dark') {
        return BUILTIN_THEMES.find((t) => t.id === hostBase) ?? theme;
      }
      return { ...theme, base: hostBase };
    });

    /** 宿主一侧变了（或安装时两边不一致）：本模块跟随，不回写宿主。 */
    const followHost = () => {
      const current = useThemeStore.getState();
      // 锁定：选中项不可改，也不把宿主改回去。
      if (current.enterpriseLocked) return;
      const id = effectiveThemeId(current);
      if (id === SYSTEM_THEME_ID) return;
      const selected = selectAvailableThemes(current).find((t) => t.id === id);
      // 主题不存在：可能是还没加载到的企业主题，保留用户的选择。
      if (!selected) return;
      const hostBase: ThemeBase = hostDark.value ? 'dark' : 'light';
      if (selected.base === hostBase) return;
      adapting = true;
      try {
        useThemeStore.setState({
          themeId:
            preferences.theme.mode === 'auto' ? SYSTEM_THEME_ID : hostBase,
        });
      } finally {
        adapting = false;
      }
    };

    /** 本模块一侧变了：把宿主切到主题要求的模式（唯一写 `html.dark` 的途径）。 */
    const pushToHost = (mode: HostMode) => {
      if (preferences.theme.mode === mode) return;
      updatePreferences({ theme: { mode } });
    };

    const unsubscribe = useThemeStore.subscribe((next, prev) => {
      if (adapting) return;
      const mode = desiredHostMode(next);
      const before = desiredHostMode(prev);
      const idChanged = effectiveThemeId(next) !== effectiveThemeId(prev);
      const loadedNow = next.enterpriseLoaded && !prev.enterpriseLoaded;
      if (!idChanged && mode === before && !loadedNow) return;
      // 选中项没变、只是主题定义刚到位（企业配置加载完成）：算安装时的对齐，
      // 以宿主为准。选中项变了、或当前主题的 `base` 被改了：推给宿主。
      if (mode === null || (!idChanged && (before === null || loadedNow))) {
        followHost();
        return;
      }
      pushToHost(mode);
    });

    watch(hostDark, followHost, { flush: 'sync' });
    followHost();

    // Apply synchronously whenever the effective theme changes.
    watch(resolvedTheme, (theme) => applyTheme(theme), {
      flush: 'sync',
      immediate: true,
    });

    const onSystemChange = () => {
      systemTick.value += 1;
    };
    const mql = hasMatchMedia() ? window.matchMedia(DARK_MEDIA_QUERY) : null;
    mql?.addEventListener('change', onSystemChange);

    const result: UseThemeResult = {
      theme: computed(() => state.value.themeId),
      resolvedTheme,
      themes: computed(() => selectAvailableThemes(state.value)),
      setTheme: (id: string) => useThemeStore.getState().setThemeId(id),
      locked: computed(() => state.value.enterpriseLocked),
      loadingEnterprise: computed(
        () => loading.value && !state.value.enterpriseLoaded,
      ),
    };

    return {
      loading,
      result,
      teardown: () => {
        unsubscribe();
        mql?.removeEventListener('change', onSystemChange);
      },
    };
  });
  // `scope.run` 只在作用域已停止时返回 undefined，这里是刚建的。
  return { ...(created as Omit<Installation, 'scope'>), scope };
}

function startEnterpriseFetch(target: Installation): void {
  enterpriseStarted = true;
  target.loading.value = true;
  const startedIn = generation;
  void fetchEnterpriseConfig()
    .then((config) => {
      if (startedIn !== generation) return;
      useThemeStore.getState().setEnterpriseConfig(config);
    })
    .finally(() => {
      if (startedIn === generation) target.loading.value = false;
    });
}

/**
 * 安装主题（幂等）。第一次调用时同步应用当前主题并开始跟随宿主明暗；
 * 之后的调用只在企业配置还没请求过时补发请求。
 *
 * `disableEnterprise`：不请求企业配置，直接按"没有企业配置"处理（原版同名属性）。
 * 之后若有不带该选项的调用，仍会请求。
 */
export function ensureThemeInstalled(options: EnsureThemeOptions = {}): void {
  if (typeof document === 'undefined') return;
  installation ??= install();
  if (enterpriseStarted) return;
  if (options.disableEnterprise) {
    if (!useThemeStore.getState().enterpriseLoaded) {
      useThemeStore.getState().setEnterpriseConfig(null);
    }
    return;
  }
  startEnterpriseFetch(installation);
}

export function useTheme(): UseThemeResult {
  if (!installation) ensureThemeInstalled();
  installation ??= install();
  return installation.result;
}

/** Test hook: 卸载主题（停掉监听、清掉文档上的主题痕迹）；不动 store。 */
export function __resetThemeForTests(): void {
  generation += 1;
  enterpriseStarted = false;
  adapting = false;
  if (installation) {
    installation.teardown();
    installation.scope.stop();
    installation = null;
  }
  if (typeof document !== 'undefined') clearTheme();
}

export { SYSTEM_THEME_ID };
