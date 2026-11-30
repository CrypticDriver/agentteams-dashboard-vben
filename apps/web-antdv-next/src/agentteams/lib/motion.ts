import type { ComputedRef, Ref } from 'vue';

import { computed, onScopeDispose, readonly, ref } from 'vue';

/**
 * 原版取自 framer-motion 的 `Transition` 类型；这里只保留本文件用到的形状
 * （时长单位秒，`ease` 为缓动名或三次贝塞尔四元组）。
 */
export interface Transition {
  [key: string]: unknown;
  delay?: number;
  duration?: number;
  ease?: readonly number[] | string;
}

/**
 * 动效预算规范（方案 v3 A-7）：
 * 1. 时长约束：微交互与结构过渡恒 ≤ 200ms；
 * 2. 属性约束：只允许操作 transform (位移/缩放) 与 opacity，禁止对 height/width/padding
 *    等触发布局重排（reflow）的几何属性做动画；
 * 3. 无障碍约束：全局尊重 prefers-reduced-motion 与用户显式关闭动效偏好。
 */
export const MOTION_BUDGET_MS = 200;
export const MOTION_BUDGET_SEC = 0.2;

export const MOTION_EASE_OUT = [0.16, 1, 0.3, 1] as const;

export const MOTION_PRESETS = {
  fade: {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    exit: { opacity: 0 },
    transition: { duration: MOTION_BUDGET_SEC, ease: 'easeOut' },
  },
  slideDown: {
    initial: { opacity: 0, y: -4 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: -4 },
    transition: { duration: MOTION_BUDGET_SEC, ease: 'easeOut' },
  },
  slideUp: {
    initial: { opacity: 0, y: 4 },
    animate: { opacity: 1, y: 0 },
    exit: { opacity: 0, y: 4 },
    transition: { duration: MOTION_BUDGET_SEC, ease: 'easeOut' },
  },
  tapScale: {
    scale: 0.99,
  },
} as const;

const STORAGE_KEY = 'agentteams_reduced_motion';

/**
 * 全局动效状态与偏好监听 Hook。
 * 综合系统 media 查询与本地持久化开关，决定当前是否降级为静态/零动效模式。
 */
export function useAppReducedMotion(): {
  override: Readonly<Ref<boolean | null>>;
  setOverride: (_reduced: boolean | null) => void;
  shouldReduceMotion: ComputedRef<boolean>;
} {
  const systemReduced = ref(false);
  const override = ref<boolean | null>(null);
  if (typeof window !== 'undefined') {
    try {
      const val = localStorage.getItem(STORAGE_KEY);
      if (val === 'true') override.value = true;
      if (val === 'false') override.value = false;
    } catch {
      // localStorage disabled
    }
  }

  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
  ) {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    systemReduced.value = media.matches;

    const handler = (e: MediaQueryListEvent) => {
      systemReduced.value = e.matches;
    };

    media.addEventListener?.('change', handler);
    onScopeDispose(() => media.removeEventListener?.('change', handler));
  }

  const setOverride = (val: boolean | null) => {
    override.value = val;
    try {
      if (val === null) {
        localStorage.removeItem(STORAGE_KEY);
      } else {
        localStorage.setItem(STORAGE_KEY, String(val));
      }
    } catch {
      // ignore storage failure
    }
  };

  const shouldReduceMotion = computed(() =>
    override.value === null ? systemReduced.value : override.value,
  );

  return { shouldReduceMotion, setOverride, override: readonly(override) };
}

/**
 * 根据是否减弱动效安全裁剪 transition 对象：
 * 开启减弱动效时返回 { duration: 0 } 瞬间切换，避免视觉晃动。
 */
export function getSafeTransition(
  baseTransition?: Transition,
  shouldReduce?: boolean,
): Transition {
  if (shouldReduce) {
    return { duration: 0 };
  }
  return {
    duration: MOTION_BUDGET_SEC,
    ease: 'easeOut',
    ...baseTransition,
  };
}
