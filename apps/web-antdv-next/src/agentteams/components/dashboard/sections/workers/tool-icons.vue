<script setup lang="ts">
import type { ClassProp } from '@/components/ui/_shared/types';

import { computed } from 'vue';

import { resolveToolIcon } from './tool-icons';

/** 单工具图标；包装层带 data-testid，SVG 本身对读屏隐藏。 */
const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    name: string;
    runtime?: string;
  }>(),
  { class: 'size-4', runtime: undefined },
);

const icon = computed(() => resolveToolIcon(props.runtime, props.name));
</script>

<template>
  <span
    class="inline-flex shrink-0 items-center justify-center"
    :data-testid="`tool-icon-${props.name}`"
    aria-hidden="true"
  >
    <component :is="icon" :class="props.class" aria-hidden="true" />
  </span>
</template>
