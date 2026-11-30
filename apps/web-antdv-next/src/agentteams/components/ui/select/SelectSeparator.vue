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
    aria-hidden="true"
    data-slot="select-separator"
    :class="cn('bg-border pointer-events-none -mx-1 my-1 h-px', props.class)"
  ></div>
</template>
