<script setup lang="ts">
import type { ClassProp } from '../_shared/types';

import { computed, inject } from 'vue';

import { cn } from '@/lib/utils';

import { tabContentId, TABS_KEY, tabTriggerId } from './context';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    /** 非激活时也保留在 DOM 里（`hidden`），用于需要保活内部状态的面板。 */
    forceMount?: boolean;
    value: string;
  }>(),
  { class: undefined, forceMount: false },
);

const ctx = inject(TABS_KEY, undefined);
const active = computed(() => ctx?.value.value === props.value);
</script>

<template>
  <div
    v-if="active || props.forceMount"
    :id="ctx ? tabContentId(ctx.baseId, props.value) : undefined"
    role="tabpanel"
    data-slot="tabs-content"
    tabindex="0"
    :aria-labelledby="ctx ? tabTriggerId(ctx.baseId, props.value) : undefined"
    :data-state="active ? 'active' : 'inactive'"
    :data-orientation="ctx?.orientation.value"
    :hidden="!active"
    :class="cn('flex-1 outline-none', props.class)"
  >
    <slot v-if="active || props.forceMount"></slot>
  </div>
</template>
