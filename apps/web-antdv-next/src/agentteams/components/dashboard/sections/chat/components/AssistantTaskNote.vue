<script setup lang="ts">
import type { AssistantTaskFeed } from '@/hooks/use-assistant-task-feed';
import type { AssistantTaskNoteItem } from '@/lib/assistant-task-notes';

import type { RoomInfo } from '../room-info';

import { computed, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { toast } from '@/core/toast';
import { useAssistantTaskFeed } from '@/hooks/use-assistant-task-feed';
import {
  assistantTaskNotes,
  TASK_NOTE_GROUPS,
} from '@/lib/assistant-task-notes';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { openChatRoom } from '@/lib/open-chat-room';
import { useSectionStore } from '@/lib/section-store';
import { Hand, Loader2, RefreshCw } from '@lucide/vue';

const props = defineProps<{
  room: RoomInfo;
  rooms: RoomInfo[];
  taskFeed?: AssistantTaskFeed;
}>();

type TaskNoteGroup = (typeof TASK_NOTE_GROUPS)[number];

function openItem(item: AssistantTaskNoteItem) {
  if (item.confirmationId) {
    openChatRoom(item.roomId);
  } else if (item.projectId) {
    useHitlInboxStore.getState().setPendingProjectKey({
      id: item.projectId,
      ...(item.teamId ? { team: item.teamId } : {}),
    });
    useSectionStore.getState().setActiveSection('tasks');
  }
}

const expanded = ref(false);
const confirmations = useHitlInboxStore((state) => state.confirmations);
const localFeed = useAssistantTaskFeed(
  () => props.room,
  () => !props.taskFeed,
);
const feed = computed(() => props.taskFeed ?? localFeed);
const loading = computed(() => feed.value.loading.value);
const degraded = computed(() => feed.value.degraded.value);
const partialError = computed(() => feed.value.partialError.value);

const items = computed(() =>
  assistantTaskNotes(
    props.room,
    props.rooms,
    feed.value.workflows.value,
    confirmations.value,
  ),
);
const actionable = computed(() =>
  items.value.filter((item) =>
    TASK_NOTE_GROUPS.some(
      (group) => group.id === item.group && group.attention,
    ),
  ),
);
const attentionIds = computed(() =>
  actionable.value.map((item) => `${item.id}:${item.group}`),
);
let previousAttention: null | Set<string> = null;

watch(
  [attentionIds, loading, expanded, () => props.room.id],
  () => {
    if (loading.value) return;
    const previous = previousAttention;
    const added = previous
      ? attentionIds.value.filter((id) => !previous.has(id)).length
      : 0;
    previousAttention = new Set(attentionIds.value);
    if (added > 0 && !expanded.value) {
      toast.info(`新增 ${added} 项需要关注的任务`, {
        id: `task-note-${props.room.id}`,
        action: {
          label: '查看待办',
          onClick: () => {
            expanded.value = true;
          },
        },
      });
    }
  },
  { immediate: true },
);

const summary = computed(
  () =>
    `${actionable.value.length} 项待处理${degraded.value || partialError.value ? ' · 数据待更新' : ''}`,
);

const groups = computed(() =>
  TASK_NOTE_GROUPS.map((group) => ({
    group,
    items: actionable.value.filter((item) => item.group === group.id),
  })).filter((entry) => entry.items.length > 0),
);

function headingClass(group: TaskNoteGroup): string {
  if (group.id === 'failed') return 'text-red-600 dark:text-red-400';
  return group.attention
    ? 'text-amber-700 dark:text-amber-400'
    : 'text-muted-foreground';
}

function itemBorderClass(group: TaskNoteGroup): string {
  if (group.id === 'failed') return 'border-red-500/25';
  return group.attention ? 'border-amber-500/20' : 'border-border/60';
}

function actionLabel(item: AssistantTaskNoteItem): string {
  return item.confirmationId ? '去确认' : '查看任务';
}

function itemMeta(item: AssistantTaskNoteItem): string {
  return [item.projectTitle, item.assignee && `负责人 ${item.assignee}`]
    .filter(Boolean)
    .join(' · ');
}

function selectItem(item: AssistantTaskNoteItem) {
  expanded.value = false;
  openItem(item);
}
</script>

<template>
  <Popover v-model:open="expanded">
    <PopoverTrigger>
      <Button
        variant="ghost"
        size="sm"
        class="gap-1.5"
        :aria-label="`待我处理，${summary}`"
        :disabled="
          actionable.length === 0 && !loading && !degraded && !partialError
        "
      >
        <Hand class="size-4" aria-hidden="true" />
        <span>待我处理</span>
        <Loader2
          v-if="loading"
          class="size-3 animate-spin"
          aria-label="任务加载中"
        />
        <span
          v-else
          :class="
            actionable.length > 0
              ? 'font-mono text-amber-700 dark:text-amber-400'
              : 'font-mono'
          "
        >
          · {{ actionable.length }}
        </span>
      </Button>
    </PopoverTrigger>
    <PopoverContent
      align="end"
      class="w-80 max-w-[90vw] p-0"
      aria-label="待我处理"
    >
      <div
        class="flex items-center justify-between border-b border-border px-4 py-2"
      >
        <h3 class="text-sm font-semibold">待我处理</h3>
        <Button
          variant="ghost"
          size="icon"
          class="size-8"
          aria-label="刷新待我处理"
          @click="feed.refresh()"
        >
          <RefreshCw class="size-3.5" aria-hidden="true" />
        </Button>
      </div>
      <div class="max-h-[60vh] space-y-4 overflow-y-auto custom-scrollbar p-4">
        <p
          v-if="degraded || partialError"
          class="rounded-lg border border-status-waiting/25 bg-status-waiting/5 p-3 text-sm leading-6 text-status-waiting"
          role="status"
        >
          {{
            degraded ? '任务暂时无法更新' : '部分任务暂时无法更新'
          }}，请稍后刷新。已显示的事项仍可查看。
        </p>
        <p
          v-if="loading && actionable.length === 0"
          class="py-3 text-sm text-muted-foreground"
        >
          正在加载任务…
        </p>
        <div
          v-if="
            !loading && !degraded && !partialError && actionable.length === 0
          "
          class="space-y-2 py-4"
        >
          <p class="text-sm font-medium">当前没有需要你处理的事项</p>
          <p class="text-sm leading-6 text-muted-foreground">
            需要你确认、验收或介入的任务会显示在这里。
          </p>
        </div>
        <section
          v-for="entry in groups"
          :key="entry.group.id"
          class="space-y-2"
        >
          <h4
            class="flex items-center justify-between text-sm font-medium"
            :class="headingClass(entry.group)"
          >
            {{ entry.group.label }}<span>{{ entry.items.length }}</span>
          </h4>
          <button
            v-for="item in entry.items"
            :key="item.id"
            type="button"
            :aria-label="`${actionLabel(item)}：${item.title}`"
            class="w-full rounded-lg border bg-background px-3 py-3 text-left transition-colors hover:bg-primary/5 focus-visible:outline-2 focus-visible:outline-primary"
            :class="itemBorderClass(entry.group)"
            @click="selectItem(item)"
          >
            <span class="block text-sm font-medium leading-6">
              {{ item.title }}
            </span>
            <span
              v-if="item.projectTitle || item.assignee"
              class="mt-1 block text-sm leading-6 text-muted-foreground"
            >
              {{ itemMeta(item) }}
            </span>
            <span class="mt-2 block text-sm text-primary">
              {{ actionLabel(item) }} →
            </span>
          </button>
        </section>
      </div>
    </PopoverContent>
  </Popover>
</template>
