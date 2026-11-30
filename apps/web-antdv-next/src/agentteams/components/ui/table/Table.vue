<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

defineOptions({ inheritAttrs: false });

const props = defineProps<{ class?: ClassProp }>();
</script>

<template>
  <div data-slot="table-container" class="relative w-full overflow-x-auto">
    <table
      data-slot="table"
      v-bind="$attrs"
      :class="cn('w-full caption-bottom text-sm', props.class)"
    >
      <slot></slot>
    </table>
  </div>
</template>
