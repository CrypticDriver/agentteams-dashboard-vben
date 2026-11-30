<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

import { useOverlay } from '../_shared/overlay/context';

const props = defineProps<{ class?: ClassProp }>();
const context = useOverlay('SheetTitle');
</script>

<template>
  <h2
    :id="context.titleId"
    data-slot="sheet-title"
    :class="cn('text-foreground text-base font-semibold', props.class)"
  >
    <slot></slot>
  </h2>
</template>
