<script lang="ts">
export type CardVariant = 'default' | 'elevated' | 'glass';

// 卡片质感单轨（方案 v3 A-1）：三种变体只组合语义 token——底 --card（玻璃底是它的
// 透射 --card-glass）、边 --border、影 --shadow-card（值由主题样式按主题给）。
const CARD_VARIANTS: Record<CardVariant, string> = {
  default: 'bg-card shadow-card',
  elevated: 'bg-card shadow-card ring-1 ring-border',
  glass: 'bg-[var(--card-glass)] shadow-card backdrop-blur-xl',
};
</script>

<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

const props = withDefaults(
  defineProps<{ class?: ClassProp; variant?: CardVariant }>(),
  { class: undefined, variant: 'default' },
);
</script>

<template>
  <div
    data-slot="card"
    :data-variant="props.variant"
    :class="
      cn(
        'text-card-foreground flex flex-col gap-5 rounded-xl border py-5',
        CARD_VARIANTS[props.variant],
        props.class,
      )
    "
  >
    <slot></slot>
  </div>
</template>
