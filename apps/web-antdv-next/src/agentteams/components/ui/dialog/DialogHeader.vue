<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

const props = defineProps<{ class?: ClassProp }>();
</script>

<template>
  <div
    data-slot="dialog-header"
    :class="
      cn(
        'flex min-w-0 flex-col gap-2 pr-10 text-center sm:text-left',
        props.class,
      )
    "
  >
    <slot></slot>
  </div>
</template>
