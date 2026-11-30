<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { computed, ref } from 'vue';

import { cn } from '@/lib/utils';

const props = withDefaults(
  defineProps<{
    /** `v-model:checked`。不传则为非受控（初值取 `defaultChecked`）。 */
    checked?: boolean;
    class?: ClassProp;
    defaultChecked?: boolean;
    disabled?: boolean;
  }>(),
  {
    checked: undefined,
    class: undefined,
    defaultChecked: false,
    disabled: false,
  },
);

const emit = defineEmits<{ 'update:checked': [checked: boolean] }>();

const inner = ref(props.defaultChecked);
const isChecked = computed(() => props.checked ?? inner.value);
const state = computed(() => (isChecked.value ? 'checked' : 'unchecked'));

function toggle() {
  if (props.disabled) return;
  const next = !isChecked.value;
  inner.value = next;
  emit('update:checked', next);
}
</script>

<template>
  <button
    type="button"
    role="switch"
    data-slot="switch"
    value="on"
    :aria-checked="isChecked"
    :data-state="state"
    :data-disabled="props.disabled ? '' : undefined"
    :disabled="props.disabled"
    :class="
      cn(
        'peer data-[state=checked]:bg-primary data-[state=unchecked]:bg-input focus-visible:border-ring focus-visible:ring-ring/50 dark:data-[state=unchecked]:bg-input/80 inline-flex h-[1.15rem] w-8 shrink-0 items-center rounded-full border border-transparent shadow-xs transition-all outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50',
        props.class,
      )
    "
    @click="toggle"
  >
    <span
      data-slot="switch-thumb"
      :data-state="state"
      :data-disabled="props.disabled ? '' : undefined"
      class="bg-background dark:data-[state=unchecked]:bg-foreground dark:data-[state=checked]:bg-primary-foreground pointer-events-none block size-4 rounded-full ring-0 transition-transform data-[state=checked]:translate-x-[calc(100%-2px)] data-[state=unchecked]:translate-x-0"
    ></span>
  </button>
</template>
