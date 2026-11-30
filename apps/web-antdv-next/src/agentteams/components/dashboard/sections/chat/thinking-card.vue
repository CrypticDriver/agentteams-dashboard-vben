<script setup lang="ts">
import { computed, ref } from 'vue';

import EventDebugInfo from '@/components/dashboard/event-debug-info.vue';
import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronRight, Lightbulb, Loader2 } from '@lucide/vue';

const props = defineProps<{
  content: string;
  /** Rendered as a step inside the run-process disclosure (no inner fold). */
  embedded?: boolean;
  /** Root Matrix event id, available via the debug affordance (AC-C7). */
  eventId?: string;
  isStreaming?: boolean;
  /** Number of m.replace revisions merged into the message. */
  revisionCount?: number;
  /** Runtime that produced this thinking block (kept for callers/tooling). */
  runtime?: null | string;
  title?: string;
}>();

const userOpen = ref<boolean | null>(null);
const open = computed(() => userOpen.value ?? Boolean(props.isStreaming));
const resolvedTitle = computed(() => props.title ?? '思考过程');
const body = computed(
  () => props.content || (props.isStreaming ? '正在思考...' : ''),
);

function toggle() {
  userOpen.value = !(userOpen.value ?? Boolean(props.isStreaming));
}
</script>

<template>
  <div v-if="props.embedded" class="px-1 py-0.5">
    <div
      class="flex min-w-0 items-center gap-2 text-xs font-medium text-muted-foreground"
    >
      <Loader2
        v-if="props.isStreaming"
        class="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-500"
        aria-hidden="true"
      />
      <Lightbulb v-else class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span class="truncate">{{ resolvedTitle }}</span>
      <span
        v-if="props.isStreaming"
        class="text-xs text-emerald-500 animate-pulse"
        v-text="'思考中...'"
      ></span>
    </div>
    <pre
      :class="`mt-1 whitespace-pre-wrap font-mono text-xs text-muted-foreground ${props.isStreaming ? 'animate-pulse' : ''}`"
      v-text="body"
    ></pre>
    <div v-if="props.eventId" class="mt-2">
      <EventDebugInfo
        :event-id="props.eventId"
        :revision-count="props.revisionCount"
      />
    </div>
  </div>
  <div
    v-else
    class="my-2 rounded-lg border border-border/60 bg-muted/30 overflow-hidden"
  >
    <Button
      variant="ghost"
      size="sm"
      class="w-full justify-between px-3 py-2 h-auto"
      :aria-expanded="open"
      @click="toggle"
    >
      <span
        class="flex items-center gap-2 text-xs font-medium text-muted-foreground min-w-0"
      >
        <Loader2
          v-if="props.isStreaming"
          class="w-3.5 h-3.5 animate-spin text-emerald-500"
          aria-hidden="true"
        />
        <Lightbulb v-else class="w-3.5 h-3.5" aria-hidden="true" />
        <span class="truncate">{{ resolvedTitle }}</span>
        <span
          v-if="props.isStreaming"
          class="text-xs text-emerald-500 animate-pulse"
          v-text="'思考中...'"
        ></span>
      </span>
      <ChevronDown
        v-if="open"
        class="w-4 h-4 text-muted-foreground"
        aria-hidden="true"
      />
      <ChevronRight
        v-else
        class="w-4 h-4 text-muted-foreground"
        aria-hidden="true"
      />
    </Button>
    <div v-if="open" class="px-3 pb-3">
      <pre
        :class="`text-xs whitespace-pre-wrap font-mono text-muted-foreground ${props.isStreaming ? 'animate-pulse' : ''}`"
        v-text="body"
      ></pre>
      <div v-if="props.eventId" class="mt-2">
        <EventDebugInfo
          :event-id="props.eventId"
          :revision-count="props.revisionCount"
        />
      </div>
    </div>
  </div>
</template>
