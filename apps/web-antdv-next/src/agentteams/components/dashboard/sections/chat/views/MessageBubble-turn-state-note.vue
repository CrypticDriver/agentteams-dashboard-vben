<script setup lang="ts">
import type { DisplayMessage } from '@/hooks/use-matrix';

import { CircleSlash, Link2, Loader2 } from '@lucide/vue';

/**
 * ChatIR turn states that need a visible explanation: a detached thread, a
 * run that never produced an answer, and a run that just opened.
 */
const props = defineProps<{
  hasBlocks: boolean;
  state?: DisplayMessage['turnState'];
}>();
</script>

<template>
  <p
    v-if="props.state === 'detached'"
    class="flex items-center gap-1.5 text-xs text-muted-foreground/70"
    data-turn-state="detached"
  >
    <Link2 class="h-3 w-3 shrink-0" aria-hidden="true" />
    原消息不在当前加载范围，以下为该话题中的回复
  </p>
  <p
    v-else-if="props.state === 'interrupted'"
    class="flex items-center gap-1.5 text-xs text-status-waiting"
    data-turn-state="interrupted"
  >
    <CircleSlash class="h-3 w-3 shrink-0" aria-hidden="true" />
    本轮未生成最终答复
  </p>
  <p
    v-else-if="props.state === 'pending' && !props.hasBlocks"
    class="flex items-center gap-1.5 text-xs text-muted-foreground"
    data-turn-state="pending"
  >
    <Loader2 class="h-3 w-3 shrink-0 animate-spin" aria-hidden="true" />
    等待回复…
  </p>
</template>
