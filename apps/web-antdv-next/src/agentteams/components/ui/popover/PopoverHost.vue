<script setup lang="ts">
import { computed, inject } from 'vue';

import { Popover as AntPopover } from 'antdv-next';

import { readContent } from '../_shared/content-registry';
import { toOffset, toPlacement } from '../_shared/placement';
import { Slot } from '../_shared/slot';
import { useDismissOutside } from '../_shared/use-dismiss-outside';
import { usePopupRealign } from '../_shared/use-popup-realign';
import { POPOVER_KEY } from './context';
import PopoverPopup from './PopoverPopup.vue';

import '../_shared/popup.css';

/**
 * 内部组件：PopoverTrigger / PopoverAnchor 共用的宿主。
 *
 * antd Popover 只当定位 + 传送门 + Esc 用（`trigger` 传空数组）；开关、点外面 / 焦点
 * 移到外面关闭、焦点进出都在封装里按 Radix 的规则自己做。
 */
defineOptions({ inheritAttrs: false });

const props = defineProps<{ mode: 'anchor' | 'trigger' }>();

const found = inject(POPOVER_KEY, undefined);
if (!found) {
  throw new Error('<PopoverTrigger> / <PopoverAnchor> 必须放在 <Popover> 里面');
}
const context = found;

const content = computed(() => readContent(context.registry));
const isOpen = computed(() => context.open.value && !!content.value);
/** 同一个 Popover 里有 Anchor 时，Trigger 不再承载弹层。 */
const plain = computed(
  () => props.mode === 'trigger' && context.anchorCount.value > 0,
);
const side = computed(() => content.value?.props.side ?? 'bottom');
const align = computed(() => content.value?.props.align ?? 'center');
const realign = usePopupRealign(isOpen);

const slotAttrs = computed<Record<string, unknown>>(() => {
  if (props.mode === 'anchor') return { 'data-slot': 'popover-anchor' };
  return {
    'aria-controls': isOpen.value ? context.contentId : undefined,
    'aria-expanded': context.open.value,
    'aria-haspopup': 'dialog',
    'data-slot': 'popover-trigger',
    'data-state': context.open.value ? 'open' : 'closed',
  };
});

function setEl(el: HTMLElement | null): void {
  if (props.mode === 'trigger') context.triggerEl.value = el;
  else context.anchorEl.value = el;
}

function onClick(event: MouseEvent): void {
  if (props.mode !== 'trigger' || event.defaultPrevented) return;
  context.setOpen(!context.open.value);
}

/** antd 只会因为 Esc 主动要求关闭。 */
function onOpenChange(next: boolean): void {
  if (!next) context.setOpen(false);
}

useDismissOutside({
  active: () => isOpen.value && !plain.value,
  // 与 Radix 一致：触发元素算"里面"（点它由它自己的 click 负责开关），锚点不算。
  inside: () => [context.contentEl.value, context.triggerEl.value],
  onDismiss() {
    context.interactedOutside.value = true;
    context.setOpen(false);
  },
});
</script>

<template>
  <Slot
    v-if="plain"
    v-bind="{ ...slotAttrs, ...$attrs }"
    :forward-el="setEl"
    @click="onClick"
  >
    <slot></slot>
  </Slot>
  <AntPopover
    v-else
    :open="isOpen"
    :trigger="[]"
    :placement="toPlacement(side, align)"
    :align="{
      offset: toOffset(
        side,
        align,
        content?.props.sideOffset ?? 4,
        content?.props.alignOffset ?? 0,
      ),
    }"
    :arrow="false"
    :motion="{ name: 'at-ui-motion' }"
    :classes="{
      root: 'at-root at-ui-popup at-ui-popover',
      container: 'at-ui-popover-shell',
      content: 'at-ui-popover-shell',
    }"
    destroy-on-hidden
    @open-change="onOpenChange"
  >
    <template #content>
      <PopoverPopup v-if="content && isOpen && realign() >= 0" />
      <!-- 占位不能省：antd 发现内容为空时会强制保持关闭。 -->
      <span v-else hidden></span>
    </template>
    <Slot
      v-bind="{ ...slotAttrs, ...$attrs }"
      :forward-el="setEl"
      :wrapper-tag="mode === 'anchor' ? 'div' : 'span'"
      :wrapper-class="mode === 'anchor' ? '' : 'inline-flex'"
      @click="onClick"
    >
      <slot></slot>
    </Slot>
  </AntPopover>
</template>

<style>
/* 非 scoped、不进 @layer：把 antd Popover 的容器清成透明壳，可见面板是我们自己的 div。 */
.at-ui-popover.at-root {
  width: max-content;
  max-width: 100vw;
  filter: none;
}

.at-ui-popover.at-root .at-ui-popover-shell {
  min-width: 0;
  min-height: 0;
  padding: 0;
  font: inherit;
  line-height: inherit;
  color: inherit;
  background: transparent;
  border-radius: 0;
  box-shadow: none;
}
</style>
