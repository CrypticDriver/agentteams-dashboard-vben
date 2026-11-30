<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    /** 纯装饰（默认）时 `role="none"`，否则 `role="separator"`。 */
    decorative?: boolean;
    orientation?: 'horizontal' | 'vertical';
  }>(),
  { class: undefined, decorative: true, orientation: 'horizontal' },
);
</script>

<template>
  <div
    data-slot="separator"
    :data-orientation="props.orientation"
    :role="props.decorative ? 'none' : 'separator'"
    :aria-orientation="
      !props.decorative && props.orientation === 'vertical'
        ? 'vertical'
        : undefined
    "
    :class="
      cn(
        'bg-border shrink-0 data-[orientation=horizontal]:h-px data-[orientation=horizontal]:w-full data-[orientation=vertical]:h-full data-[orientation=vertical]:w-px',
        props.class,
      )
    "
  ></div>
</template>
