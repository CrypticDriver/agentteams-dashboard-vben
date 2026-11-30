<script setup lang="ts">
import type { Component } from 'vue';

import type { ClassProp } from '../_shared/types';
import type { ButtonSize, ButtonVariant } from './variants';

import { computed, ref } from 'vue';

import { cn } from '@/lib/utils';

import { buttonVariants } from './variants';

const props = withDefaults(
  defineProps<{
    /** 渲染成什么：默认 `button`；原版 `asChild` + `<a>` 的写法改成 `as="a"`。 */
    as?: Component | string;
    class?: ClassProp;
    size?: ButtonSize;
    /** 仅 `as="button"` 时生效；不传为 `button`（不会意外提交表单）。 */
    type?: 'button' | 'reset' | 'submit';
    variant?: ButtonVariant;
  }>(),
  {
    as: 'button',
    class: undefined,
    size: 'default',
    type: undefined,
    variant: 'default',
  },
);

const root = ref<HTMLElement | null | { $el?: unknown }>(null);

const nativeType = computed(() =>
  props.as === 'button' ? (props.type ?? 'button') : props.type,
);

function resolveEl(): HTMLElement | null {
  const value = root.value;
  if (!value) return null;
  if (value instanceof HTMLElement) return value;
  return value.$el instanceof HTMLElement ? value.$el : null;
}

defineExpose({
  /** 根 DOM 元素（原版 `ref` 拿到的 button）。 */
  get el() {
    return resolveEl();
  },
  focus: (options?: FocusOptions) => resolveEl()?.focus(options),
});
</script>

<template>
  <component
    :is="props.as"
    ref="root"
    data-slot="button"
    :type="nativeType"
    :class="
      cn(
        buttonVariants({ variant: props.variant, size: props.size }),
        props.class,
      )
    "
  >
    <slot></slot>
  </component>
</template>
