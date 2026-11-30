<script setup lang="ts">
import type { DisplayMessage } from '@/hooks/use-matrix';

import { Check, CheckCheck, Loader2 } from '@lucide/vue';

/**
 * element-web style delivery state for my own messages:
 * sending → spinner, error → `!`, sent → single ✓, read by another member → ✓✓.
 *
 * 原版在发送者行与续接消息的页脚里各写了一遍同样的三段判断，这里收成一个件。
 */
const props = defineProps<{
  isReadByOthers: boolean;
  message: DisplayMessage;
}>();
</script>

<template>
  <Loader2
    v-if="props.message.isMe && props.message.status === 'sending'"
    class="w-3 h-3 animate-spin text-muted-foreground"
    aria-label="发送中"
  />
  <span
    v-if="props.message.isMe && props.message.status === 'error'"
    class="text-red-500 font-medium"
    title="发送失败"
    v-text="'!'"
  ></span>
  <template v-if="props.message.isMe && !props.message.status">
    <CheckCheck
      v-if="props.isReadByOthers"
      class="w-3.5 h-3.5 text-emerald-500"
      aria-label="已读"
    />
    <Check
      v-else
      class="w-3.5 h-3.5 text-muted-foreground"
      aria-label="已发送"
    />
  </template>
</template>
