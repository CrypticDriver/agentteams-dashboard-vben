<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { inject } from 'vue';

import { cn } from '@/lib/utils';

import { SELECT_MODE_KEY } from './context';

defineOptions({ inheritAttrs: false });

const props = defineProps<{ class?: ClassProp }>();
const mode = inject(SELECT_MODE_KEY, 'render');
</script>

<template>
  <div
    v-if="mode === 'render'"
    role="group"
    data-slot="select-group"
    v-bind="$attrs"
    :class="cn('', props.class)"
  >
    <slot></slot>
  </div>
  <slot v-else></slot>
</template>
