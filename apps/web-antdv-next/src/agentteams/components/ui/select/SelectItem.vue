<script setup lang="ts">
import type { ClassProp } from '../_shared/types';
import type { SelectItemRecord } from './context';

import {
  computed,
  inject,
  onBeforeUnmount,
  onBeforeUpdate,
  ref,
  useSlots,
  watch,
} from 'vue';

import { cn } from '@/lib/utils';
import { CheckIcon } from '@lucide/vue';

import { SELECT_KEY, SELECT_MODE_KEY } from './context';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    disabled?: boolean;
    /** 首字母定位用的文本；不传则取条目的文本内容。 */
    textValue?: string;
    value: string;
  }>(),
  { class: undefined, disabled: false, textValue: undefined },
);

const found = inject(SELECT_KEY, undefined);
if (!found) {
  throw new Error('<SelectItem> 必须放在 <Select> 里面');
}
const context = found;
const mode = inject(SELECT_MODE_KEY, 'render');

const selected = computed(() => context.value.value === props.value);
const highlighted = ref(false);

if (mode === 'collect') {
  const key = Symbol('select-item');
  const record: SelectItemRecord = {
    disabled: props.disabled,
    slots: useSlots(),
    value: props.value,
  };
  context.items.set(key, record);
  context.itemsVersion.value += 1;
  watch(
    () => [props.value, props.disabled] as const,
    ([value, disabled]) => {
      record.value = value;
      record.disabled = disabled;
      context.itemsVersion.value += 1;
    },
  );
  // 插槽内容变了（父级重渲染带来的更新）也要通知 SelectValue。
  onBeforeUpdate(() => {
    context.itemsVersion.value += 1;
  });
  onBeforeUnmount(() => {
    context.items.delete(key);
    context.itemsVersion.value += 1;
  });
}

function panelOf(target: EventTarget | null): HTMLElement | null {
  return target instanceof HTMLElement
    ? target.closest<HTMLElement>('[role="listbox"]')
    : null;
}

function onClick(): void {
  if (props.disabled) return;
  context.select(props.value);
}

function onPointermove(event: PointerEvent): void {
  if (event.pointerType !== 'mouse') return;
  const target = event.currentTarget;
  if (!(target instanceof HTMLElement)) return;
  if (props.disabled) {
    panelOf(target)?.focus({ preventScroll: true });
  } else if (document.activeElement !== target) {
    target.focus({ preventScroll: true });
  }
}

function onPointerleave(event: PointerEvent): void {
  if (event.pointerType !== 'mouse') return;
  if (event.currentTarget === document.activeElement) {
    panelOf(event.currentTarget)?.focus({ preventScroll: true });
  }
}
</script>

<template>
  <div
    v-if="mode === 'render'"
    role="option"
    tabindex="-1"
    data-slot="select-item"
    :aria-selected="selected"
    :data-state="selected ? 'checked' : 'unchecked'"
    :data-disabled="disabled ? '' : undefined"
    :aria-disabled="disabled ? 'true' : undefined"
    :data-highlighted="highlighted ? '' : undefined"
    :data-text-value="textValue"
    :data-value="value"
    :class="
      cn(
        'focus:bg-accent focus:text-accent-foreground [&_svg:not([class*=\'text-\'])]:text-muted-foreground relative flex min-h-11 w-full cursor-default items-center gap-2 rounded-sm py-1.5 pr-8 pl-2 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 sm:min-h-0 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=\'size-\'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2',
        props.class,
      )
    "
    @click="onClick"
    @pointermove="onPointermove"
    @pointerleave="onPointerleave"
    @focus="highlighted = true"
    @blur="highlighted = false"
  >
    <span class="absolute right-2 flex size-3.5 items-center justify-center">
      <span v-if="selected" aria-hidden="true">
        <CheckIcon class="size-4" />
      </span>
    </span>
    <span><slot></slot></span>
  </div>
</template>
