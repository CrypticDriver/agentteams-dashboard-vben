<script setup lang="ts">
import type { TeamAttentionItem } from '@/lib/agentteams-api';

import { computed } from 'vue';

import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { openChatRoom } from '@/lib/open-chat-room';
import { useSectionStore } from '@/lib/section-store';

const props = defineProps<{
  item: TeamAttentionItem;
}>();

/** "2026-11-04T08:00:00Z" → "12分钟前" (local clock). */
function formatRelativeTime(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return '';
  const diff = Date.now() - timestamp;
  if (diff < 60_000) return `${Math.max(1, Math.floor(diff / 1000))}秒前`;
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}小时前`;
  return `${Math.floor(diff / 86_400_000)}天前`;
}

/**
 * Deep-link one row into the task board's project view. Reuses the established
 * pending-project channel (setPendingProjectKey + tasks section), which the
 * chat workflow card and loop cards already use.
 */
function openProject(projectId: string, teamId: string) {
  useHitlInboxStore
    .getState()
    .setPendingProjectKey(
      teamId ? { id: projectId, team: teamId } : { id: projectId },
    );
  useSectionStore.getState().setActiveSection('tasks');
}

const pending = computed(() => !props.item.resolved);

const className = computed(() => {
  let tone = 'border-border/60 bg-background/40 hover:bg-accent/60';
  if (props.item.overdue && pending.value) {
    tone = 'border-red-500/30 bg-red-500/5 hover:bg-red-500/10';
  } else if (pending.value) {
    tone = 'border-sky-500/20 bg-sky-500/5 hover:bg-sky-500/10';
  }
  return `w-full rounded-lg border px-3 py-2 text-left text-xs transition-colors ${tone}`;
});

// Answering happens in the task's Matrix room, so a row bound to a room
// deep-links there; the rest still open the project view.
const clickable = computed(
  () => Boolean(props.item.roomId) || Boolean(props.item.projectId),
);

function handleClick() {
  if (props.item.roomId) {
    openChatRoom(props.item.roomId);
  } else if (props.item.projectId) {
    openProject(props.item.projectId, props.item.teamId);
  }
}
</script>

<template>
  <component
    :is="clickable ? 'button' : 'div'"
    :type="clickable ? 'button' : undefined"
    :class="className"
    @click="handleClick"
  >
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <span class="truncate font-medium">
        {{ props.item.kind || '提问'
        }}{{
          props.item.options?.length
            ? ` · ${props.item.options.length} 个选项`
            : ''
        }}{{ props.item.freeform ? ' · 自由回答' : '' }}
      </span>
      <span class="whitespace-nowrap text-xs text-muted-foreground">
        {{ formatRelativeTime(Date.parse(props.item.requestedAt)) }}
      </span>
    </div>
    <div class="mt-0.5 truncate text-xs text-muted-foreground">
      {{ props.item.question || '（无问题文本）' }}
    </div>
    <div
      class="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground"
    >
      <span class="truncate font-mono">{{ props.item.projectId || '-' }}</span>
      <span class="truncate font-mono">· {{ props.item.taskId }}</span>
      <span
        v-if="props.item.overdue && pending"
        class="text-red-600 dark:text-red-400"
      >
        · 已超时
      </span>
      <span
        v-if="props.item.resolved"
        class="text-emerald-600 dark:text-emerald-400"
      >
        · 已处理
      </span>
      <span
        v-if="props.item.notified === null && pending"
        class="text-amber-600 dark:text-amber-400"
      >
        · 未通知
      </span>
      <span
        v-if="props.item.notified && props.item.notified.gaps.length > 0"
        class="text-amber-600 dark:text-amber-400"
      >
        · 通知缺口 {{ props.item.notified.gaps.length }}
      </span>
    </div>
  </component>
</template>
