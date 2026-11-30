<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { cn } from '@/lib/utils';
import { CheckIcon } from '@lucide/vue';

import { useMenuItem } from './use-menu-item';

const props = withDefaults(
  defineProps<{
    checked?: 'indeterminate' | boolean;
    class?: ClassProp;
    disabled?: boolean;
  }>(),
  { checked: false, class: undefined, disabled: false },
);

const emit = defineEmits<{
  click: [event: MouseEvent];
  select: [event: Event];
  'update:checked': [checked: boolean];
}>();

const { highlighted, on } = useMenuItem(
  'DropdownMenuCheckboxItem',
  () => props.disabled,
  emit,
  () => emit('update:checked', props.checked !== true),
);
</script>

<template>
  <div
    role="menuitemcheckbox"
    tabindex="-1"
    data-slot="dropdown-menu-checkbox-item"
    :aria-checked="checked === 'indeterminate' ? 'mixed' : checked"
    :data-state="
      checked === 'indeterminate'
        ? 'indeterminate'
        : checked
          ? 'checked'
          : 'unchecked'
    "
    :data-disabled="disabled ? '' : undefined"
    :aria-disabled="disabled ? 'true' : undefined"
    :data-highlighted="highlighted ? '' : undefined"
    :class="
      cn(
        'focus:bg-accent focus:text-accent-foreground relative flex min-h-11 cursor-default items-center gap-2 rounded-sm py-1.5 pr-2 pl-8 text-sm outline-hidden select-none data-[disabled]:pointer-events-none data-[disabled]:opacity-50 sm:min-h-0 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=\'size-\'])]:size-4',
        props.class,
      )
    "
    v-on="on"
  >
    <span
      class="pointer-events-none absolute left-2 flex size-3.5 items-center justify-center"
    >
      <span
        v-if="checked"
        :data-state="checked === true ? 'checked' : 'indeterminate'"
      >
        <CheckIcon class="size-4" />
      </span>
    </span>
    <slot></slot>
  </div>
</template>
