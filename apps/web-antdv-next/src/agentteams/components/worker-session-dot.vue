<script setup lang="ts">
import type { ClassProp } from '@/components/ui/_shared/types';
import type { WorkerSessionState } from '@/lib/worker-session-state';

import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    class?: ClassProp;
    state: WorkerSessionState;
  }>(),
  { class: '' },
);

// 8px session dot (A17). Palette (9/14 design freeze):
//   blue #3b82f6 = running (breathing, 1.2s pulse)
//   green #52c41a = finished (steady)
//   gray #c0c4cc  = no task (steady)
// The breathing animation lives on a CSS class (globals.css,
// `wt-session-pulse`) so prefers-reduced-motion can kill it — an
// inline animation cannot be overridden.

const STATE_STYLE: Record<
  WorkerSessionState,
  { color: string; label: string; pulse: boolean }
> = {
  running: { color: '#3b82f6', label: '运行中', pulse: true },
  done: { color: '#52c41a', label: '运行完成', pulse: false },
  // Theme token: the old fixed #c0c4cc is ~1.6:1 on light backgrounds (UI-02).
  idle: { color: 'var(--muted-foreground)', label: '无任务', pulse: false },
};

const s = computed(() => STATE_STYLE[props.state]);
</script>

<template>
  <span
    role="img"
    :aria-label="s.label"
    :title="s.label"
    class="inline-block h-2 w-2 shrink-0 rounded-full"
    :class="[s.pulse ? 'wt-session-pulse' : '', props.class]"
    :style="{ backgroundColor: s.color }"
  ></span>
</template>
