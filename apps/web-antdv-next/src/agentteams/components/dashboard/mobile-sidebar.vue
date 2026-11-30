<script setup lang="ts">
import type { DeploymentMode } from './nav-items';
import type { RoomInfo } from './sections/chat/room-info';

import { Button } from '@/components/ui/button';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import logoUrl from '@/shell/assets/agentteams-logo.svg';
import { Settings, X } from '@lucide/vue';

import WorkspaceNavigation from './workspace-navigation.vue';

const props = withDefaults(
  defineProps<{
    activeSection: string;
    agentRooms?: RoomInfo[];
    countMap: Record<string, number>;
    mode?: DeploymentMode | null;
    open: boolean;
    sectionsWithNotifications: Set<string>;
  }>(),
  { agentRooms: undefined, mode: undefined },
);

const emit = defineEmits<{
  close: [];
  navClick: [sectionId: string];
}>();

function handleSettings() {
  emit('close');
  useAgentTeamsStore.getState().openSettings();
}
</script>

<template>
  <Transition name="at-mobile-sidebar-backdrop">
    <div
      v-if="props.open"
      class="fixed inset-0 z-40 bg-black opacity-50 md:hidden"
      @click="emit('close')"
    ></div>
  </Transition>
  <Transition name="at-mobile-sidebar-panel">
    <aside
      v-if="props.open"
      aria-label="移动导航"
      class="fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-border bg-card md:hidden"
    >
      <div class="flex h-16 shrink-0 items-center justify-between px-4">
        <div class="flex items-center gap-2">
          <img
            :src="logoUrl"
            alt="AgentTeams"
            width="32"
            height="32"
            class="rounded-lg"
          />
          <span class="text-base font-semibold">AgentTeams</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="关闭导航"
          @click="emit('close')"
        >
          <X class="size-5" />
        </Button>
      </div>
      <div class="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
        <WorkspaceNavigation
          :mode="props.mode"
          :agent-rooms="props.agentRooms"
          :active-section="props.activeSection"
          :count-map="props.countMap"
          :sections-with-notifications="props.sectionsWithNotifications"
          @nav-click="(section: string) => emit('navClick', section)"
        />
      </div>
      <div class="p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Button
          variant="ghost"
          class="min-h-11 w-full justify-start"
          aria-label="设置"
          @click="handleSettings"
        >
          <Settings class="size-4" />设置
        </Button>
      </div>
    </aside>
  </Transition>
</template>

<style>
/* 原版 framer-motion：遮罩 opacity 0 → 0.5，抽屉 x -280 → 0（spring）。 */
.at-mobile-sidebar-backdrop-enter-active,
.at-mobile-sidebar-backdrop-leave-active {
  transition: opacity 0.2s ease;
}

.at-mobile-sidebar-backdrop-enter-from,
.at-mobile-sidebar-backdrop-leave-to {
  opacity: 0;
}

.at-mobile-sidebar-panel-enter-active,
.at-mobile-sidebar-panel-leave-active {
  transition: transform 0.3s cubic-bezier(0.22, 1, 0.36, 1);
}

.at-mobile-sidebar-panel-enter-from,
.at-mobile-sidebar-panel-leave-to {
  transform: translateX(-280px);
}
</style>
