<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

const props = defineProps<{ class?: ClassProp }>();
</script>

<template>
  <div
    data-slot="sheet-footer"
    :class="
      cn(
        'mt-auto flex flex-col-reverse gap-2 p-4 sm:flex-row sm:justify-end',
        props.class,
      )
    "
  >
    <slot></slot>
  </div>
</template>
