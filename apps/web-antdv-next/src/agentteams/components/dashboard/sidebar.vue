<script setup lang="ts">
import type { DeploymentMode } from './nav-items';
import type { RoomInfo } from './sections/chat/room-info';

import { Button } from '@/components/ui/button';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import logoUrl from '@/shell/assets/agentteams-logo.svg';
import { PanelLeftClose, PanelLeftOpen, Settings } from '@lucide/vue';

import WorkspaceNavigation from './workspace-navigation.vue';

const props = withDefaults(
  defineProps<{
    activeSection: string;
    agentRooms?: RoomInfo[];
    collapsed: boolean;
    countMap: Record<string, number>;
    mode?: DeploymentMode | null;
    sectionsWithNotifications: Set<string>;
  }>(),
  { agentRooms: undefined, mode: undefined },
);

const emit = defineEmits<{
  navClick: [sectionId: string];
  toggleCollapse: [];
}>();

const userLevel = useAgentTeamsStore((state) => state.userLevel);

function openSettings() {
  useAgentTeamsStore.getState().openSettings();
}
</script>

<template>
  <aside
    aria-label="主导航"
    class="hidden min-h-0 shrink-0 flex-col border-r border-border bg-sidebar md:flex"
    :class="props.collapsed ? 'w-16' : 'w-[232px]'"
  >
    <div class="flex h-14 shrink-0 items-center gap-2.5 px-4">
      <img
        :src="logoUrl"
        alt="AgentTeams"
        width="28"
        height="28"
        class="shrink-0 rounded-lg"
      />
      <div v-if="!props.collapsed" class="min-w-0">
        <!-- 这一行不交给格式化：自动折行会把标签拆开，与 vue/html-closing-bracket-newline 互相改写。 -->
        <!-- prettier-ignore -->
        <span class="block text-base font-semibold tracking-tight">AgentTeams</span>
        <span class="text-xs text-muted-foreground">{{
          userLevel >= 3 ? '管理工作区' : '团队工作区'
        }}</span>
      </div>
    </div>
    <div class="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
      <WorkspaceNavigation
        :mode="props.mode"
        :agent-rooms="props.agentRooms"
        :active-section="props.activeSection"
        :count-map="props.countMap"
        :sections-with-notifications="props.sectionsWithNotifications"
        :collapsed="props.collapsed"
        @expand-sidebar="emit('toggleCollapse')"
        @nav-click="(section: string) => emit('navClick', section)"
      />
    </div>
    <div class="space-y-1 border-t border-border p-3">
      <Button
        variant="ghost"
        class="min-h-10 w-full gap-2.5"
        :class="props.collapsed ? 'justify-center px-0' : 'justify-start px-3'"
        aria-label="设置"
        :title="props.collapsed ? '设置' : undefined"
        @click="openSettings"
      >
        <Settings class="size-4 shrink-0" />
        <span v-if="!props.collapsed">设置</span>
      </Button>
      <Button
        variant="ghost"
        class="min-h-10 w-full gap-2.5 text-muted-foreground"
        :class="props.collapsed ? 'justify-center px-0' : 'justify-start px-3'"
        :aria-label="props.collapsed ? '展开导航' : '收起导航'"
        :title="props.collapsed ? '展开左侧导航' : '收起左侧导航'"
        @click="emit('toggleCollapse')"
      >
        <PanelLeftOpen
          v-if="props.collapsed"
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        <PanelLeftClose v-else class="size-4 shrink-0" aria-hidden="true" />
        <span v-if="!props.collapsed">收起导航</span>
      </Button>
    </div>
  </aside>
</template>
