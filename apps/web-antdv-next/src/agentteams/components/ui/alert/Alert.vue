<script setup lang="ts">
import type { ClassProp } from '../_shared/types';
import type { AlertVariant } from './variants';

import { cn } from '@/lib/utils';

import { alertVariants } from './variants';

const props = withDefaults(
  defineProps<{ class?: ClassProp; variant?: AlertVariant }>(),
  { class: undefined, variant: 'default' },
);
</script>

<template>
  <div
    data-slot="alert"
    role="alert"
    :class="cn(alertVariants({ variant: props.variant }), props.class)"
  >
    <slot></slot>
  </div>
</template>
