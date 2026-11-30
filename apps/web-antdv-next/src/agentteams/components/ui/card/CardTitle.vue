<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

const props = defineProps<{ class?: ClassProp }>();
</script>

<template>
  <div
    data-slot="card-title"
    :class="cn('leading-none font-semibold', props.class)"
  >
    <slot></slot>
  </div>
</template>
