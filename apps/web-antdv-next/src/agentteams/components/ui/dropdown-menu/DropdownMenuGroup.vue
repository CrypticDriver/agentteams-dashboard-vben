<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

const props = defineProps<{ class?: ClassProp }>();
</script>

<template>
  <div
    data-slot="dropdown-menu-group"
    role="group"
    :class="cn('', props.class)"
  >
    <slot></slot>
  </div>
</template>
