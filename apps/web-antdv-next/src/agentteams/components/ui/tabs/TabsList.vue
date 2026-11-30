<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { inject } from 'vue';

import { cn } from '@/lib/utils';

import { TABS_KEY } from './context';

const props = defineProps<{ class?: ClassProp }>();

const ctx = inject(TABS_KEY, undefined);

// 方向键在 tab 之间移动焦点并切换（Radix 的 automatic activation），首尾循环。
function onKeydown(event: KeyboardEvent) {
  const list = event.currentTarget as HTMLElement;
  const tabs = [
    ...list.querySelectorAll<HTMLButtonElement>('[role="tab"]:not(:disabled)'),
  ];
  if (tabs.length === 0) return;
  const index = tabs.indexOf(document.activeElement as HTMLButtonElement);
  const vertical = ctx?.orientation.value === 'vertical';
  let next = -1;
  if (event.key === (vertical ? 'ArrowDown' : 'ArrowRight')) {
    next = index + 1 >= tabs.length ? 0 : index + 1;
  } else if (event.key === (vertical ? 'ArrowUp' : 'ArrowLeft')) {
    next = index - 1 < 0 ? tabs.length - 1 : index - 1;
  } else if (event.key === 'Home') {
    next = 0;
  } else if (event.key === 'End') {
    next = tabs.length - 1;
  }
  const target = tabs[next];
  if (!target) return;
  event.preventDefault();
  target.focus();
  target.click();
}
</script>

<template>
  <div
    data-slot="tabs-list"
    role="tablist"
    :aria-orientation="ctx?.orientation.value"
    :data-orientation="ctx?.orientation.value"
    :class="
      cn(
        'bg-muted text-muted-foreground inline-flex h-11 w-fit items-center justify-center rounded-lg p-[3px] sm:h-9',
        props.class,
      )
    "
    @keydown="onKeydown"
  >
    <slot></slot>
  </div>
</template>
