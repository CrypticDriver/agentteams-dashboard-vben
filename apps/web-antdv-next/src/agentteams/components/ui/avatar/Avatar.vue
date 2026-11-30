<script setup lang="ts">
import type { ClassProp } from '../_shared/types';
import type { AvatarImageStatus } from './context';

import { provide, ref } from 'vue';

import { cn } from '@/lib/utils';

import { AVATAR_KEY } from './context';

const props = defineProps<{ class?: ClassProp }>();

const status = ref<AvatarImageStatus>('idle');
provide(AVATAR_KEY, { status });
</script>

<template>
  <span
    data-slot="avatar"
    :class="
      cn(
        'relative flex size-8 shrink-0 overflow-hidden rounded-full',
        props.class,
      )
    "
  >
    <slot></slot>
  </span>
</template>
