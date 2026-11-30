import type { ShallowRef } from 'vue';

import { onBeforeUnmount, onMounted, shallowRef } from 'vue';

// ── 主题适配（dashboard 无 antd/无插件 useThemeColors）──────────────────
export interface G3DPalette {
  surface: string;
  label: string;
  labelBackground: string;
  labelBorder: string;
  root: string;
  active: string;
  muted: string;
  isDark: boolean;
}

const SSR_FALLBACK: G3DPalette = {
  surface: '#ffffff',
  label: '#292522',
  labelBackground: '#fffdfb',
  labelBorder: '#ffc58f',
  root: '#ff7f16',
  active: '#d9650b',
  muted: '#c7bfb8',
  isDark: false,
};

/** 任意 CSS 颜色值（oklch/var 展开后）→ 浏览器序列化的 rgb(a) 串
 * （THREE.Color 对 oklch 直解不稳，统一经 DOM 序列化兜底）。 */
function resolveCssColor(value: string): string {
  if (!value) return '';
  const probe = document.createElement('span');
  probe.style.color = value;
  document.body.append(probe);
  const resolved = window.getComputedStyle(probe).color;
  probe.remove();
  return resolved;
}

/** 读当前主题：.dark 类 + 计算后 CSS 变量（跟随 ThemeProvider 任意
 * 内置/自定义/企业主题——变量由 apply.ts 写到根元素内联样式）。 */
function readPalette(): G3DPalette {
  const root = document.documentElement;
  const cs = window.getComputedStyle(root);
  const isDark = root.classList.contains('dark');
  return {
    surface:
      resolveCssColor(cs.getPropertyValue('--background').trim()) ||
      (isDark ? '#141414' : '#ffffff'),
    label:
      resolveCssColor(cs.getPropertyValue('--foreground').trim()) ||
      (isDark ? 'rgba(255,255,255,0.88)' : '#292522'),
    // QwenPaw 官方回退值（暖灰，任意主题不违和——原值照抄）。
    labelBackground: isDark ? '#2a2622' : '#fffdfb',
    labelBorder: isDark ? 'rgba(255,127,22,0.55)' : '#ffc58f',
    root: '#ff7f16',
    active: isDark ? '#ff8a33' : '#d9650b',
    muted: isDark ? '#57534e' : '#c7bfb8',
    isDark,
  };
}

/** 返回只读用途的 ref：挂载前是回退色，挂载后读一次当前主题，此后跟随
 * 根元素 class/style 与系统深浅色变化。 */
export function useGraph3DPalette(): Readonly<ShallowRef<G3DPalette>> {
  const palette = shallowRef<G3DPalette>(SSR_FALLBACK);
  let stop: (() => void) | undefined;
  onMounted(() => {
    const refresh = () => {
      palette.value = readPalette();
    };
    const root = document.documentElement;
    const mo = new MutationObserver(refresh);
    mo.observe(root, { attributes: true, attributeFilter: ['class', 'style'] });
    // jsdom 无 matchMedia（测试环境守卫；真浏览器恒有）
    const mq =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;
    mq?.addEventListener?.('change', refresh);
    refresh();
    stop = () => {
      mo.disconnect();
      mq?.removeEventListener?.('change', refresh);
    };
  });
  onBeforeUnmount(() => {
    stop?.();
    stop = undefined;
  });
  return palette;
}
