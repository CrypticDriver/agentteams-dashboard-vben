<script setup lang="ts">
import type { RoomContextTab } from './RoomContextPanel';

import { computed } from 'vue';

import { FolderTree, ListTodo, MessagesSquare, Users } from '@lucide/vue';

/**
 * 上下文面板的 tab 条（横排）/ 收起后的图标快捷入口（竖排）。
 *
 * 对外接口（对原版）：`onTabChange` 是 `tabChange(tab)` 事件；`children` 是默认插槽。
 */
const props = withDefaults(
  defineProps<{
    activeTab: null | RoomContextTab;
    memberCount?: number;
    showMembers?: boolean;
    threadCount?: number;
    vertical?: boolean;
  }>(),
  { memberCount: 0, showMembers: true, threadCount: 0, vertical: false },
);

const emit = defineEmits<{
  // 原版签名是 `(tab: RoomContextTab | null) => void`，但实际只会带具体的 tab 触发。
  tabChange: [tab: null | RoomContextTab];
}>();

const tabs = [
  { id: 'tasks', label: '任务', icon: ListTodo },
  { id: 'members', label: '成员', icon: Users },
  { id: 'files', label: '文件', icon: FolderTree },
  { id: 'thread', label: '话题', icon: MessagesSquare },
] as const;

const entries = computed(() =>
  tabs
    .filter((tab) => props.showMembers || tab.id !== 'members')
    .map((tab) => ({
      ...tab,
      count:
        tab.id === 'members'
          ? props.memberCount
          : tab.id === 'thread'
            ? props.threadCount
            : 0,
    })),
);
</script>

<template>
  <nav
    aria-label="会话资料"
    :class="
      vertical
        ? 'flex w-full flex-col items-center gap-2 py-2'
        : 'flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border px-2 py-1.5 custom-scrollbar'
    "
  >
    <button
      v-for="tab in entries"
      :key="tab.id"
      type="button"
      :aria-label="`${tab.label}${tab.count ? ` ${tab.count}` : ''}`"
      :aria-pressed="activeTab === tab.id"
      :title="tab.label"
      :class="`shrink-0 rounded-md px-2 py-1 text-xs transition-colors ${
        activeTab === tab.id
          ? 'bg-muted font-medium text-foreground'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      }`"
      @click="emit('tabChange', tab.id)"
    >
      <component
        :is="tab.icon"
        v-if="vertical"
        class="size-4"
        aria-hidden="true"
      />
      <template v-else>
        {{ tab.label
        }}<span v-if="tab.count > 0" class="ml-0.5 font-mono">{{
          tab.count
        }}</span>
      </template>
    </button>
    <slot></slot>
  </nav>
</template>
