<script setup lang="ts">
import type { Component } from 'vue';

import type { ClassProp } from '../_shared/types';
import type { BadgeVariant } from './variants';

import { cn } from '@/lib/utils';

import { badgeVariants } from './variants';

const props = withDefaults(
  defineProps<{
    /** 渲染成什么：默认 `span`；原版 `asChild` + `<a>` 的写法改成 `as="a"`。 */
    as?: Component | string;
    class?: ClassProp;
    variant?: BadgeVariant;
  }>(),
  { as: 'span', class: undefined, variant: 'default' },
);
</script>

<template>
  <component
    :is="props.as"
    data-slot="badge"
    :class="cn(badgeVariants({ variant: props.variant }), props.class)"
  >
    <slot></slot>
  </component>
</template>
