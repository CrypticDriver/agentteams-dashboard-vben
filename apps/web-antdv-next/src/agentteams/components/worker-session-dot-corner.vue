<script setup lang="ts">
import type { ClassProp } from '@/components/ui/_shared/types';
import type { WorkerSessionState } from '@/lib/worker-session-state';

import { computed } from 'vue';

const props = withDefaults(
  defineProps<{
    ringClassName?: ClassProp;
    state: WorkerSessionState;
  }>(),
  { ringClassName: 'ring-background' },
);

// Avatar-corner variant (9/18 chat convention, reused 9/19 by the member
// list): 10px dot pinned to the avatar's bottom-right with a ring in the
// surface color. Same three states / colors as the message-bubble dots.
// The parent element must be `relative`.
const CORNER_STYLE: Record<
  WorkerSessionState,
  { className: string; label: string }
> = {
  running: {
    className: 'worker-status-breathe bg-sky-500',
    label: '运行中',
  },
  done: { className: 'bg-emerald-500', label: '已完成（10 分钟内）' },
  idle: { className: 'bg-zinc-400/70', label: '空闲' },
};

const s = computed(() => CORNER_STYLE[props.state]);
</script>

<template>
  <span
    class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2"
    :class="[props.ringClassName, s.className]"
    :title="s.label"
    :aria-label="s.label"
  ></span>
</template>
