<script setup lang="ts">
import type { DisplayMessage } from '@/hooks/use-matrix';

import type { RoomContextPanelProps, RoomContextTab } from './RoomContextPanel';

import { Button } from '@/components/ui/button';
import { PanelRightClose } from '@lucide/vue';

import ThreadPanel from '../structures/ThreadPanel.vue';
import MembersPanel from './MembersSidebar.vue';
import ThreadList from './RoomContextPanel-thread-list.vue';
import RoomContextTabs from './RoomContextTabs.vue';
import RoomTasksPanel from './RoomTasksPanel.vue';
import FilesPanel from './WorkersFilesSidebar.vue';

/**
 * 房间右侧唯一的上下文面板（320px）：任务/成员/文件/话题共用一条
 * tab 头与关闭按钮，数据全部来自 AgentTeams 底座（Matrix + Controller），
 * <lg 统一收成右侧抽屉 —— 不再出现宽度 208/320/256~600 三套侧栏。
 *
 * 对外接口（对原版）：`onTabChange` / `onClose` / `onSelectWorker` / `onOpenThread`
 * 是事件 `tabChange(tab)` / `close()` / `selectWorker(worker | null)` /
 * `openThread(message)`。
 */
withDefaults(defineProps<RoomContextPanelProps>(), {
  memberMap: undefined,
  showMembers: true,
  team: undefined,
  workerMatrixUserIds: undefined,
});

const emit = defineEmits<{
  close: [];
  openThread: [message: DisplayMessage];
  selectWorker: [worker: null | string];
  tabChange: [tab: RoomContextTab];
}>();

function handleTabChange(tab: null | RoomContextTab): void {
  if (tab) emit('tabChange', tab);
}
</script>

<template>
  <aside
    class="flex w-80 shrink-0 flex-col overflow-hidden border-l border-border bg-card max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-40 max-lg:w-[min(20rem,85vw)] max-lg:shadow-xl"
  >
    <RoomContextTabs
      :active-tab="activeTab"
      :show-members="showMembers"
      :member-count="roomMembers.length"
      :thread-count="threadRoots.length"
      @tab-change="handleTabChange"
    >
      <Button
        variant="ghost"
        size="sm"
        class="ml-auto h-6 w-6 shrink-0 p-0"
        title="关闭面板"
        aria-label="关闭上下文面板"
        @click="emit('close')"
      >
        <PanelRightClose class="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
    </RoomContextTabs>

    <div class="min-h-0 flex-1 overflow-hidden">
      <RoomTasksPanel v-if="activeTab === 'tasks'" :room-id="roomId" />

      <MembersPanel
        v-if="activeTab === 'members'"
        :room-members="roomMembers"
        :sender-status-map="senderStatusMap"
      />

      <FilesPanel
        v-if="activeTab === 'files'"
        :team="team"
        :worker-options="workerOptions"
        :effective-selected-worker="effectiveSelectedWorker"
        :selected-is-team-shared="selectedIsTeamShared"
        @select-worker="(worker) => emit('selectWorker', worker)"
      />

      <template v-if="activeTab === 'thread'">
        <ThreadPanel
          v-if="activeThread"
          :room-id="roomId"
          :root-message="activeThread"
          :member-map="memberMap"
          :worker-matrix-user-ids="workerMatrixUserIds"
        />
        <ThreadList
          v-else
          :roots="threadRoots"
          :member-map="memberMap"
          @open="(message) => emit('openThread', message)"
        />
      </template>
    </div>
  </aside>
</template>
