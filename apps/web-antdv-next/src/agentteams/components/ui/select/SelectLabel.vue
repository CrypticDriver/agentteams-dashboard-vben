<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { inject } from 'vue';

import { cn } from '@/lib/utils';

import { SELECT_MODE_KEY } from './context';

const props = defineProps<{ class?: ClassProp }>();
const mode = inject(SELECT_MODE_KEY, 'render');
</script>

<template>
  <div
    v-if="mode === 'render'"
    data-slot="select-label"
    :class="cn('text-muted-foreground px-2 py-1.5 text-xs', props.class)"
  >
    <slot></slot>
  </div>
</template>
