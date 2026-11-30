<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

const props = defineProps<{ class?: ClassProp }>();
</script>

<template>
  <div
    data-slot="alert-dialog-footer"
    :class="
      cn(
        'flex min-w-0 flex-col-reverse flex-wrap gap-2 sm:flex-row sm:justify-end',
        props.class,
      )
    "
  >
    <slot></slot>
  </div>
</template>
