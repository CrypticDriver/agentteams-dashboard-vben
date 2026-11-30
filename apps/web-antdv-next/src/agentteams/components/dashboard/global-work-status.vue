<script setup lang="ts">
import type { AssistantTaskNoteItem } from '@/lib/assistant-task-notes';

import { computed, ref } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { setHash } from '@/core/router-bridge';
import { useAssistantTaskFeed } from '@/hooks/use-assistant-task-feed';
import { workflowTaskNotes } from '@/lib/assistant-task-notes';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { hashForSection } from '@/lib/nav-hash';

const emit = defineEmits<{ navClick: [section: string] }>();

const groups = [
  { label: '进行中', statuses: ['running'] },
  { label: '待验收', statuses: ['review'] },
  { label: '异常', statuses: ['failed', 'blocked', 'revision'] },
];

// Controller projects are filtered by the authenticated account; share the
// same workflow queries used by the conversation intervention entry.
const { workflows, loading, degraded, partialError } = useAssistantTaskFeed();
const tasks = computed(() => workflowTaskNotes(workflows.value));
const open = ref<null | string>(null);
const unavailable = computed(() => degraded.value || partialError.value);

const views = computed(() =>
  groups.map((group) => {
    const items = tasks.value.filter((task) =>
      group.statuses.includes(task.group),
    );
    let count: number | string = items.length;
    if (loading.value) count = '…';
    else if (unavailable.value) count = '—';
    return { count, items, label: group.label };
  }),
);

function handleOpenChange(label: string, value: boolean) {
  open.value = value ? label : null;
}

function handleTaskClick(task: AssistantTaskNoteItem) {
  if (!task.projectId) return;
  useHitlInboxStore.getState().setPendingProjectKey({
    id: task.projectId,
    ...(task.teamId ? { team: task.teamId } : {}),
  });
  open.value = null;
  emit('navClick', 'tasks');
  setHash(
    `#${hashForSection('tasks')}?project=${encodeURIComponent(task.projectId)}`,
  );
}
</script>

<template>
  <div
    role="group"
    aria-label="工作状态"
    class="hidden shrink-0 items-center gap-1 xl:flex"
  >
    <Popover
      v-for="group in views"
      :key="group.label"
      :open="open === group.label"
      @update:open="(value: boolean) => handleOpenChange(group.label, value)"
    >
      <PopoverTrigger>
        <Button
          variant="ghost"
          size="sm"
          class="gap-1.5 text-muted-foreground"
          :aria-label="`${group.label} ${group.count}`"
        >
          {{ group.label
          }}<span class="font-mono text-foreground">{{ group.count }}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" class="w-80 max-w-[90vw]">
        <h3 class="text-sm font-semibold">{{ group.label }}</h3>
        <p class="mt-1 text-xs text-muted-foreground">当前账号可见的任务</p>
        <p v-if="loading" class="mt-3 text-sm" role="status">正在同步任务…</p>
        <p v-if="unavailable" class="mt-3 text-sm" role="status">
          任务状态暂时无法完整更新，请稍后重试。
        </p>
        <p
          v-if="!loading && !unavailable && group.items.length === 0"
          class="mt-3 text-sm text-muted-foreground"
        >
          暂无{{ group.label }}任务
        </p>
        <div
          class="mt-3 max-h-[50vh] space-y-2 overflow-y-auto custom-scrollbar"
        >
          <button
            v-for="task in group.items"
            :key="task.id"
            class="block w-full rounded-md border border-border p-3 text-left text-sm hover:bg-muted"
            @click="handleTaskClick(task)"
          >
            <span class="block font-medium">{{ task.title }}</span>
            <span class="mt-1 block text-xs text-muted-foreground">{{
              [task.projectTitle, task.assignee].filter(Boolean).join(' · ')
            }}</span>
          </button>
        </div>
      </PopoverContent>
    </Popover>
  </div>
</template>
