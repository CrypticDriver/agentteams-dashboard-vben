<script setup lang="ts">
import type { ClassProp } from '@/components/ui/_shared/types';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { RUNTIME_LABELS } from '@/lib/phase-colors';
import { getRuntimeMeta } from '@/lib/runtime-meta';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    runtime: string;
    /** 'sm' renders a compact corner badge (used on Chat thinking/tool cards). */
    size?: 'default' | 'sm';
    /** Show the runtime capability note on hover. */
    withTooltip?: boolean;
  }>(),
  { class: undefined, size: 'default', withTooltip: false },
);

const meta = computed(() => getRuntimeMeta(props.runtime));
const label = computed(() => RUNTIME_LABELS[props.runtime] || props.runtime);
const sizeClass = computed(() =>
  props.size === 'sm' ? 'text-xs px-1.5 py-0 gap-0.5' : 'text-xs',
);
const badgeClass = computed(() => [
  meta.value?.badgeClass ?? '',
  sizeClass.value,
  props.class,
]);
</script>

<template>
  <Tooltip v-if="props.withTooltip && meta">
    <TooltipTrigger>
      <Badge variant="outline" :class="badgeClass">
        <component
          :is="meta.icon"
          :class="props.size === 'sm' ? 'w-2.5 h-2.5' : undefined"
          aria-hidden="true"
        />
        {{ label }}
      </Badge>
    </TooltipTrigger>
    <TooltipContent>
      <p class="text-xs">{{ meta.description }}</p>
    </TooltipContent>
  </Tooltip>
  <Badge v-else variant="outline" :class="badgeClass">
    <component
      :is="meta.icon"
      v-if="meta"
      :class="props.size === 'sm' ? 'w-2.5 h-2.5' : undefined"
      aria-hidden="true"
    />
    {{ label }}
  </Badge>
</template>
