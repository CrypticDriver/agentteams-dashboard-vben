<script setup lang="ts">
import type { AttachmentPayload, ParsedA2uiBlock } from '@/lib/a2ui/parser';

import type { RunProcessDisclosureProps } from './run-process-disclosure';
import type { ToolCallPayload } from './toolcalls';

import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  useId,
  useTemplateRef,
  watch,
} from 'vue';

import {
  ChevronDown,
  ChevronRight,
  Lightbulb,
  Loader2,
  TriangleAlert,
} from '@lucide/vue';

import AttachmentCard from '../attachment-card.vue';
import MarkdownMessage from '../markdown-message.vue';
import StreamingCard from '../streaming-card.vue';
import ThinkingCard from '../thinking-card.vue';
import {
  isBlockFailed,
  isBlockRunning,
  toolPayloadOf,
} from './run-process-disclosure';
import { ToolCallView } from './toolcalls';

// `active` / `isStreaming` 的 undefined 有语义（`active ?? …`、
// `block.isStreaming ?? isStreaming`）。Vue 会把缺省的布尔 prop 强转成 false，
// 这里显式把默认值钉回 undefined，保持与原版「没传」一致。
const props = withDefaults(defineProps<RunProcessDisclosureProps>(), {
  active: undefined,
  isStreaming: undefined,
});

const userOpen = ref<null | { live: boolean; open: boolean }>(null);
const previewRef = useTemplateRef<HTMLDivElement>('preview');
const contentRef = useTemplateRef<HTMLDivElement>('content');
// 原版 useRef：不参与渲染，普通变量即可。
let followLatest = true;
const panelId = useId();

const thinkingCount = computed(
  () => props.blocks.filter((block) => block.type === 'thinking').length,
);
const toolCount = computed(
  () => props.blocks.filter((block) => toolPayloadOf(block) !== null).length,
);
const failedCount = computed(
  () => props.blocks.filter((block) => isBlockFailed(block)).length,
);
const running = computed(() =>
  props.blocks.some((block) =>
    isBlockRunning(block, props.isStreaming === true),
  ),
);
// A live run that has only produced narration so far (qwenpaw answers by
// editing its root placeholder at the very end) has no running block and no
// answer. Without this it renders as a closed "过程" row and looks silent.
// A finalized turn is authoritative even when a historical tool step still
// carries `running`. Manual expansion belongs only to its current phase.
const live = computed(
  () => props.active ?? (running.value || props.isStreaming === true),
);
const open = computed(() =>
  userOpen.value?.live === live.value ? userOpen.value.open : live.value,
);

let observer: null | ResizeObserver = null;

function stopFollowing() {
  observer?.disconnect();
  observer = null;
}

function follow() {
  const preview = previewRef.value;
  if (preview && followLatest) preview.scrollTop = preview.scrollHeight;
}

/** 原版 useEffect([blocks, live, open])：展开且进行中时跟随到底并观察内容高度。 */
function syncFollowing() {
  stopFollowing();
  if (!open.value || !live.value) return;
  follow();
  if (!contentRef.value || typeof ResizeObserver === 'undefined') return;
  observer = new ResizeObserver(follow);
  observer.observe(contentRef.value);
}

onMounted(syncFollowing);
watch([() => props.blocks, live, open], syncFollowing, { flush: 'post' });
onBeforeUnmount(stopFollowing);

const detail = computed(() => {
  const parts: string[] = [];
  if (thinkingCount.value > 0) parts.push(`思考 ${thinkingCount.value}`);
  if (toolCount.value > 0) parts.push(`工具 ${toolCount.value}`);
  if (failedCount.value > 0) parts.push(`失败 ${failedCount.value}`);
  return live.value ? '正在处理' : parts.join(' · ');
});

function toggle() {
  followLatest = true;
  userOpen.value = { live: live.value, open: !open.value };
}

function onPreviewScroll(event: Event) {
  const panel = event.currentTarget as HTMLDivElement;
  followLatest = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 32;
}

function toolCallPayload(block: ParsedA2uiBlock): ToolCallPayload {
  return (block.payload ?? {}) as ToolCallPayload;
}

function cardPayload(block: ParsedA2uiBlock): Record<string, unknown> {
  return block.payload as Record<string, unknown>;
}

function attachmentPayload(block: ParsedA2uiBlock): AttachmentPayload {
  return block.payload as unknown as AttachmentPayload;
}
</script>

<template>
  <section
    class="my-1.5 w-full overflow-hidden rounded-lg border border-border/50 bg-muted/20"
    data-testid="run-process"
    :data-state="open ? 'open' : 'closed'"
    :data-steps="props.blocks.length"
  >
    <button
      type="button"
      class="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40"
      :aria-expanded="open"
      :aria-controls="open ? panelId : undefined"
      @click="toggle"
    >
      <Loader2
        v-if="live"
        class="h-3.5 w-3.5 shrink-0 animate-spin text-emerald-500"
        aria-hidden="true"
      />
      <Lightbulb v-else class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span class="shrink-0 font-medium text-foreground/80">过程</span>
      <span class="min-w-0 truncate">{{ detail }}</span>
      <TriangleAlert
        v-if="failedCount > 0"
        class="h-3 w-3 shrink-0 text-red-500"
        aria-hidden="true"
      />
      <ChevronDown
        v-if="open"
        class="ml-auto h-4 w-4 shrink-0"
        aria-hidden="true"
      />
      <ChevronRight
        v-else
        class="ml-auto h-4 w-4 shrink-0"
        aria-hidden="true"
      />
    </button>

    <div
      v-if="open"
      :id="panelId"
      ref="preview"
      data-testid="run-process-preview"
      class="custom-scrollbar max-h-60 overflow-y-auto overscroll-contain border-t border-border/40 px-2 py-2"
      @scroll="onPreviewScroll"
    >
      <div ref="content" class="space-y-1.5">
        <template
          v-for="(block, idx) in props.blocks"
          :key="`${block.type}-${idx}`"
        >
          <ThinkingCard
            v-if="block.type === 'thinking'"
            :content="block.content || ''"
            :is-streaming="block.isStreaming ?? props.isStreaming"
            :runtime="block.runtimeHint ?? props.runtime"
            :event-id="props.eventId"
            :revision-count="props.revisionCount"
            embedded
          />
          <ToolCallView
            v-else-if="block.type === 'tool_call'"
            :payload="toolCallPayload(block)"
            :runtime="block.runtimeHint ?? props.runtime"
            :event-id="props.eventId"
            :revision-count="props.revisionCount"
            :embedded="true"
          />
          <div v-else-if="block.type === 'card'" class="w-full [&>div]:my-0">
            <StreamingCard :payload="cardPayload(block)" />
          </div>
          <div
            v-else-if="block.type === 'text'"
            class="w-full px-1 py-0.5 text-sm leading-relaxed"
          >
            <MarkdownMessage
              :content="block.text ?? ''"
              :is-streaming="block.isStreaming ?? props.isStreaming"
            />
          </div>
          <div
            v-else-if="block.type === 'attachment' && block.payload"
            class="w-full"
          >
            <AttachmentCard :payload="attachmentPayload(block)" compact />
          </div>
        </template>
      </div>
    </div>
  </section>
</template>
