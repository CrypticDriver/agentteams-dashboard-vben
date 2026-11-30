import type { ComputedRef, InjectionKey } from 'vue';

import { computed, inject, provide, ref, useId } from 'vue';

export type OverlayKind = 'alert-dialog' | 'dialog' | 'sheet';

export interface OverlayContext {
  contentId: string;
  descriptionId: string;
  kind: OverlayKind;
  open: ComputedRef<boolean>;
  setOpen: (open: boolean) => void;
  titleId: string;
}

const OVERLAY_KEY: InjectionKey<OverlayContext> = Symbol('at-ui-overlay');

interface OverlayRootProps {
  defaultOpen?: boolean;
  open?: boolean;
}

/**
 * Dialog / AlertDialog / Sheet 根组件共用的开合状态。
 * 传了 `open` 即受控（只发 `update:open`，不改内部状态）；没传则用内部状态，
 * 初值取 `defaultOpen`。
 */
export function useOverlayRoot(
  kind: OverlayKind,
  props: OverlayRootProps,
  notify: (open: boolean) => void,
): OverlayContext {
  const inner = ref(props.defaultOpen === true);
  const open = computed(() =>
    props.open === undefined ? inner.value : props.open,
  );
  const id = useId();
  const context: OverlayContext = {
    contentId: `${id}-content`,
    descriptionId: `${id}-description`,
    kind,
    open,
    setOpen(next) {
      if (next === open.value) return;
      if (props.open === undefined) inner.value = next;
      notify(next);
    },
    titleId: `${id}-title`,
  };
  provide(OVERLAY_KEY, context);
  return context;
}

export function useOverlay(component: string): OverlayContext {
  const context = inject(OVERLAY_KEY, undefined);
  if (!context) {
    throw new Error(
      `<${component}> 必须放在 <Dialog> / <AlertDialog> / <Sheet> 里面`,
    );
  }
  return context;
}
