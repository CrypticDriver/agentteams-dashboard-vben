<script setup lang="ts">
import CopyButton from '@/components/dashboard/copy-button.vue';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Info } from '@lucide/vue';

/**
 * Debug-only Matrix event id. Kept out of the default card body so routine
 * reading stays focused on the tool/thinking content; opening it reveals the
 * full id (not a truncated one) with a copy action for troubleshooting.
 */
const props = defineProps<{
  eventId: string;
  /** Number of m.replace revisions merged into the message. */
  revisionCount?: number;
}>();
</script>

<template>
  <Popover>
    <PopoverTrigger>
      <button
        type="button"
        data-testid="event-debug-trigger"
        aria-label="查看消息详情"
        title="查看消息详情"
        class="inline-flex items-center rounded p-1 text-muted-foreground/60 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <Info class="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </PopoverTrigger>
    <PopoverContent align="start" class="w-80 max-w-[90vw] p-3">
      <p class="text-xs font-medium text-muted-foreground">Matrix 事件 ID</p>
      <div class="mt-1 flex items-start gap-1">
        <code
          data-testid="event-chain-info"
          class="min-w-0 break-all font-mono text-xs"
        >
          {{ props.eventId }}
        </code>
        <CopyButton :text="props.eventId" label="复制事件 ID" />
      </div>
      <p v-if="props.revisionCount" class="mt-2 text-xs text-muted-foreground">
        编辑 {{ props.revisionCount }} 次
      </p>
    </PopoverContent>
  </Popover>
</template>
