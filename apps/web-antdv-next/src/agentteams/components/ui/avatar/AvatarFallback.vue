<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { inject, onBeforeUnmount, onMounted, ref } from 'vue';

import { cn } from '@/lib/utils';

import { AVATAR_KEY } from './context';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    /** 延迟多少毫秒再显示占位（避免图片很快加载完时闪一下）。 */
    delayMs?: number;
  }>(),
  { class: undefined, delayMs: undefined },
);

const ctx = inject(AVATAR_KEY, undefined);
const canRender = ref(props.delayMs === undefined);
let timer: ReturnType<typeof setTimeout> | undefined;

onMounted(() => {
  if (props.delayMs !== undefined) {
    timer = setTimeout(() => {
      canRender.value = true;
    }, props.delayMs);
  }
});

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
});
</script>

<template>
  <span
    v-if="canRender && ctx?.status.value !== 'loaded'"
    data-slot="avatar-fallback"
    :class="
      cn(
        'bg-muted flex size-full items-center justify-center rounded-full',
        props.class,
      )
    "
  >
    <slot></slot>
  </span>
</template>
