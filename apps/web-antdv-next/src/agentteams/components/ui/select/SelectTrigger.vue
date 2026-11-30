<script setup lang="ts">
import type { DropdownProps } from 'antdv-next';

import type { ClassProp } from '../_shared/types';

import { computed, inject } from 'vue';

import { cn } from '@/lib/utils';
import { ChevronDownIcon } from '@lucide/vue';
import { Dropdown as AntDropdown } from 'antdv-next';

import { readContent } from '../_shared/content-registry';
import { toOffset, toPlacement } from '../_shared/placement';
import { Slot } from '../_shared/slot';
import { useDismissOutside } from '../_shared/use-dismiss-outside';
import { usePopupRealign } from '../_shared/use-popup-realign';
import { isEmptyValue, SELECT_KEY } from './context';
import SelectPopup from './SelectPopup.vue';

import '../_shared/popup.css';

/**
 * 触发器是我们自己的 `button[role=combobox]`（`class` 与其余属性都落在它上面）；
 * antd Dropdown 只当定位 + 传送门 + Esc 用（`trigger` 传空数组）。
 */
defineOptions({ inheritAttrs: false });

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    disabled?: boolean;
    size?: 'default' | 'sm';
  }>(),
  { class: undefined, disabled: false, size: 'default' },
);

const found = inject(SELECT_KEY, undefined);
if (!found) {
  throw new Error('<SelectTrigger> 必须放在 <Select> 里面');
}
const context = found;

const content = computed(() => readContent(context.registry));
const isOpen = computed(() => context.open.value && !!content.value);
const isDisabled = computed(() => props.disabled || context.disabled.value);
const side = computed(() => content.value?.props.side ?? 'bottom');
const align = computed(() => content.value?.props.align ?? 'start');
// antd 的类型只列了上 / 下 6 种落位，运行时 12 种都支持。
const placement = computed(
  () => toPlacement(side.value, align.value) as DropdownProps['placement'],
);
const realign = usePopupRealign(isOpen);

function setEl(el: HTMLElement | null): void {
  context.triggerEl.value = el;
}

/**
 * 这次 click 是不是用户直接按在触发器上（指针按下 / Enter / 空格）产生的。
 * 点关联的 `<label for>` 时浏览器也会给触发器派发一次 click，那种只聚焦、不展开
 * （与 Radix 一致）。
 */
let pressed = false;

function onPointerdown(): void {
  pressed = true;
}

function onClick(event: MouseEvent): void {
  const direct = pressed || !event.isTrusted;
  pressed = false;
  if (event.defaultPrevented || isDisabled.value || !direct) return;
  context.setOpen(!context.open.value);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.defaultPrevented || isDisabled.value) return;
  if (event.key === 'Enter' || event.key === ' ') {
    pressed = true;
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    context.setOpen(true);
  }
}

/** antd 只会因为 Esc 主动要求关闭。 */
function onOpenChange(next: boolean): void {
  if (!next) context.setOpen(false);
}

useDismissOutside({
  active: () => isOpen.value,
  inside: () => [context.contentEl.value, context.triggerEl.value],
  onDismiss() {
    context.interactedOutside.value = true;
    context.setOpen(false);
  },
});
</script>

<template>
  <AntDropdown
    :open="isOpen"
    :trigger="[]"
    :placement="placement"
    :align="{
      offset: toOffset(side, align, content?.props.sideOffset ?? 0),
    }"
    transition-name="at-ui-motion"
    :min-overlay-width-match-trigger="false"
    :classes="{ root: 'at-root at-ui-popup at-ui-select' }"
    destroy-on-hidden
    @open-change="onOpenChange"
  >
    <template #popupRender>
      <SelectPopup v-if="content && isOpen" />
    </template>
    <Slot v-if="realign() >= 0" :forward-el="setEl">
      <button
        type="button"
        role="combobox"
        aria-autocomplete="none"
        :aria-controls="context.contentId"
        :aria-expanded="context.open.value"
        :aria-required="context.required.value"
        data-slot="select-trigger"
        :data-size="size"
        :data-state="context.open.value ? 'open' : 'closed'"
        :data-placeholder="isEmptyValue(context.value.value) ? '' : undefined"
        :data-disabled="isDisabled ? '' : undefined"
        :disabled="isDisabled"
        v-bind="$attrs"
        :class="
          cn(
            'border-input data-[placeholder]:text-muted-foreground [&_svg:not([class*=\'text-\'])]:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 dark:hover:bg-input/50 flex min-h-11 w-fit items-center justify-between gap-2 rounded-md border bg-transparent px-3 py-2 text-sm whitespace-nowrap shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 data-[size=default]:h-9 data-[size=sm]:h-8 sm:min-h-9 sm:data-[size=sm]:min-h-8 *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-2 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=\'size-\'])]:size-4',
            props.class,
          )
        "
        @pointerdown="onPointerdown"
        @click="onClick"
        @keydown="onKeydown"
      >
        <slot></slot>
        <ChevronDownIcon class="size-4 opacity-50" aria-hidden="true" />
      </button>
    </Slot>
  </AntDropdown>
</template>
