<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';

import { useMenuItem } from './use-menu-item';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    disabled?: boolean;
    inset?: boolean;
    variant?: 'default' | 'destructive';
  }>(),
  { class: undefined, disabled: false, inset: false, variant: 'default' },
);

const emit = defineEmits<{
  /** 先于 select 触发；`preventDefault()` 后不再 select、也不关闭菜单。 */
  click: [event: MouseEvent];
  /** 选中（点击 / Enter / 空格）；`preventDefault()` 可让菜单保持打开。 */
  select: [event: Event];
}>();

const { highlighted, on } = useMenuItem(
  'DropdownMenuItem',
  () => props.disabled,
  emit,
);
</script>

<template>
  <div
    role="menuitem"
    tabindex="-1"
    data-slot="dropdown-menu-item"
    :data-inset="inset ? 'true' : undefined"
    :data-variant="variant"
    :data-disabled="disabled ? '' : undefined"
    :aria-disabled="disabled ? 'true' : undefined"
    :data-highlighted="highlighted ? '' : undefined"
    :class="
      cn(
        'focus:bg-accent focus:text-accent-foreground data-[variant=destructive]:text-destructive data-[variant=destructive]:focus:bg-destructive/10 dark:data-[variant=destructive]:focus:bg-destructive/20 data-[variant=destructive]:focus:text-destructive data-[variant=destructive]:*:[svg]:!text-destructive [&_svg:not([class*=\'text-\'])]:text-muted-foreground relative flex min-h-11 cursor-default items-center gap-2 rounded-sm px-2 py-1.5 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 data-[inset]:pl-8 sm:min-h-0 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=\'size-\'])]:size-4',
        props.class,
      )
    "
    v-on="on"
  >
    <slot></slot>
  </div>
</template>
