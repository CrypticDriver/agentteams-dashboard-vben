<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

import { useOverlay } from '../_shared/overlay/context';

const props = defineProps<{ class?: ClassProp }>();
const context = useOverlay('DialogTitle');
</script>

<template>
  <h2
    :id="context.titleId"
    data-slot="dialog-title"
    :class="cn('text-lg leading-none font-semibold break-words', props.class)"
  >
    <slot></slot>
  </h2>
</template>
