<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

import { useOverlay } from '../_shared/overlay/context';

const props = defineProps<{ class?: ClassProp }>();
const context = useOverlay('AlertDialogTitle');
</script>

<template>
  <h2
    :id="context.titleId"
    data-slot="alert-dialog-title"
    :class="cn('text-lg font-semibold break-words', props.class)"
  >
    <slot></slot>
  </h2>
</template>
