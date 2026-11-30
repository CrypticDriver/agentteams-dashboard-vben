<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

const props = defineProps<{ class?: ClassProp }>();
</script>

<template>
  <div
    data-slot="card-footer"
    :class="cn('flex items-center px-5 [.border-t]:pt-5', props.class)"
  >
    <slot></slot>
  </div>
</template>
