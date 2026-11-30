<script setup lang="ts">
import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';

import { displayValue } from './tool-call-card';

const props = defineProps<{
  kind?: 'detail' | 'in' | 'out' | 'out-error';
  label: string;
  value: unknown;
}>();

const badge = computed(() =>
  props.kind === 'in'
    ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
    : props.kind === 'out-error'
      ? 'bg-red-500/10 text-red-600 border-red-500/20'
      : 'bg-sky-500/10 text-sky-600 border-sky-500/20',
);
</script>

<template>
  <div class="rounded-lg bg-muted/40 border border-border/30">
    <div
      class="flex items-center gap-1.5 px-3 py-1.5 border-b border-border/20"
    >
      <Badge
        v-if="
          props.kind === 'in' ||
          props.kind === 'out' ||
          props.kind === 'out-error'
        "
        variant="outline"
        :class="`h-4 px-1.5 text-xs font-semibold leading-none ${badge}`"
      >
        {{ props.kind === 'in' ? 'IN' : 'OUT' }}
      </Badge>
      <p
        class="text-xs font-semibold text-muted-foreground uppercase tracking-wide"
      >
        {{ props.label }}
      </p>
    </div>
    <pre
      class="max-h-80 overflow-auto whitespace-pre-wrap p-3 font-mono text-xs text-foreground"
      v-text="displayValue(props.value)"
    ></pre>
  </div>
</template>
