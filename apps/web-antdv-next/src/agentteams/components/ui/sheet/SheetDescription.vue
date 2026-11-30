<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

import { useOverlay } from '../_shared/overlay/context';

const props = defineProps<{ class?: ClassProp }>();
const context = useOverlay('SheetDescription');
</script>

<template>
  <p
    :id="context.descriptionId"
    data-slot="sheet-description"
    :class="cn('text-muted-foreground text-xs', props.class)"
  >
    <slot></slot>
  </p>
</template>
