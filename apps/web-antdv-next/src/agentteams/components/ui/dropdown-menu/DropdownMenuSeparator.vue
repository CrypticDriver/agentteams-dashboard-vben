<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

const props = defineProps<{ class?: ClassProp }>();
</script>

<template>
  <div
    data-slot="dropdown-menu-separator"
    role="separator"
    aria-orientation="horizontal"
    :class="cn('bg-border -mx-1 my-1 h-px', props.class)"
  >
    <slot></slot>
  </div>
</template>
