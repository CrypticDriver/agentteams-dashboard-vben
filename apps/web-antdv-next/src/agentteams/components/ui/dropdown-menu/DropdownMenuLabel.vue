<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

const props = withDefaults(
  defineProps<{ class?: ClassProp; inset?: boolean }>(),
  { class: undefined, inset: false },
);
</script>

<template>
  <div
    data-slot="dropdown-menu-label"
    :data-inset="inset ? 'true' : undefined"
    :class="
      cn('px-2 py-1.5 text-sm font-medium data-[inset]:pl-8', props.class)
    "
  >
    <slot></slot>
  </div>
</template>
