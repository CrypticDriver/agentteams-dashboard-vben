<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { computed, inject } from 'vue';

import { cn } from '@/lib/utils';
import { CircleIcon } from '@lucide/vue';

import { DROPDOWN_MENU_RADIO_KEY } from './context';
import { useMenuItem } from './use-menu-item';

const props = withDefaults(
  defineProps<{ class?: ClassProp; disabled?: boolean; value: string }>(),
  { class: undefined, disabled: false },
);

const emit = defineEmits<{
  click: [event: MouseEvent];
  select: [event: Event];
}>();

const group = inject(DROPDOWN_MENU_RADIO_KEY, undefined);
if (!group) {
  throw new Error(
    '<DropdownMenuRadioItem> 必须放在 <DropdownMenuRadioGroup> 里面',
  );
}
const checked = computed(() => group.value.value === props.value);

const { highlighted, on } = useMenuItem(
  'DropdownMenuRadioItem',
  () => props.disabled,
  emit,
  () => group.select(props.value),
);
</script>

<template>
  <div
    role="menuitemradio"
    tabindex="-1"
    data-slot="dropdown-menu-radio-item"
    :aria-checked="checked"
    :data-state="checked ? 'checked' : 'unchecked'"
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
      <span v-if="checked" data-state="checked">
        <CircleIcon class="size-2 fill-current" />
      </span>
    </span>
    <slot></slot>
  </div>
</template>
