<script setup lang="ts">
import type { DeploymentMode, NavItem } from './nav-items';
import type { RoomInfo } from './sections/chat/room-info';
import type { WorkspaceMenu } from './workspace-navigation';

import { computed, reactive, useId, watch } from 'vue';

import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { openChatRoom } from '@/lib/open-chat-room';
import { ChevronDown } from '@lucide/vue';

import { isNavItemVisible, navItems } from './nav-items';
import { canOpenConversation } from './sections/chat/agent-conversations';
import { workspaceMenuFor, workspaceMenus } from './workspace-navigation';

const props = withDefaults(
  defineProps<{
    activeSection: string;
    agentRooms?: RoomInfo[];
    collapsed?: boolean;
    countMap: Record<string, number>;
    mode?: DeploymentMode | null;
    sectionsWithNotifications: Set<string>;
  }>(),
  { agentRooms: () => [], collapsed: false, mode: undefined },
);

const emit = defineEmits<{
  expandSidebar: [];
  navClick: [section: string];
}>();

const userLevel = useAgentTeamsStore((state) => state.userLevel);
const taskBoardVisible = useAgentTeamsStore((state) => state.taskBoardVisible);
const expandedMenus = reactive<Record<string, boolean>>({});
const id = useId();

watch(
  () => props.activeSection,
  (activeSection) => {
    const activeMenu = workspaceMenuFor(activeSection);
    if (activeMenu && !expandedMenus[activeMenu.id]) {
      expandedMenus[activeMenu.id] = true;
    }
  },
  { immediate: true },
);

interface MenuView {
  active: boolean;
  count: number;
  expanded: boolean;
  grouped: boolean;
  items: NavItem[];
  menu: WorkspaceMenu;
  notification: boolean;
}

const menus = computed<MenuView[]>(() =>
  workspaceMenus.map((menu) => {
    const active = menu.sections.includes(props.activeSection);
    const items = menu.sections.flatMap((section) => {
      const item = navItems.find((entry) => entry.id === section);
      return item &&
        item.id !== 'chat' &&
        item.id !== 'my-teams' &&
        item.id !== 'resources' &&
        isNavItemVisible(
          item,
          props.mode,
          taskBoardVisible.value,
          userLevel.value,
        )
        ? [item]
        : [];
    });
    const grouped = menu.id !== 'chat' && menu.id !== 'my-teams';
    const expanded = !props.collapsed && (expandedMenus[menu.id] ?? active);
    const count = ['chat', 'my-teams', 'my-workbench'].includes(menu.id)
      ? (props.countMap[menu.id] ?? 0)
      : 0;
    const notification = menu.sections.some((section) =>
      props.sectionsWithNotifications.has(section),
    );
    return { active, count, expanded, grouped, items, menu, notification };
  }),
);

function handleMenuClick(view: MenuView) {
  const { menu } = view;
  if (view.grouped) {
    expandedMenus[menu.id] = props.collapsed || !view.expanded;
    if (props.collapsed) emit('expandSidebar');
    return;
  }
  emit('navClick', menu.id);
  if (menu.id !== 'chat') return;
  const current = useRoomMetaStore.getState().activeRoomId;
  // ChatSection restores the account's last selection and verifies DM access.
  const room = props.agentRooms.find(
    (agent) => agent.id === current && canOpenConversation(agent),
  );
  if (room) openChatRoom(room.id);
}

function ariaCurrent(view: MenuView): 'page' | 'true' | undefined {
  if (!view.active) return undefined;
  return props.collapsed || !view.grouped ? 'page' : 'true';
}

function itemLabel(item: NavItem): string {
  return item.id === 'humans' ? '用户' : item.label;
}

function itemCount(item: NavItem): number {
  return props.countMap[item.id] ?? 0;
}
</script>

<template>
  <nav aria-label="主要功能" class="space-y-1 px-3 py-3">
    <div v-for="view in menus" :key="view.menu.id">
      <button
        type="button"
        :aria-label="view.menu.label"
        :title="props.collapsed ? view.menu.label : undefined"
        :aria-current="ariaCurrent(view)"
        :aria-expanded="view.grouped ? view.expanded : undefined"
        :aria-controls="
          view.grouped && !props.collapsed ? `${id}-${view.menu.id}` : undefined
        "
        :data-nav-section="view.menu.id"
        :data-nav-group="view.menu.id"
        class="relative flex min-h-11 w-full items-center md:min-h-10 gap-2.5 rounded-lg text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary"
        :class="[
          props.collapsed ? 'justify-center px-0' : 'px-3',
          view.active && (!view.grouped || props.collapsed)
            ? 'bg-primary/10 text-primary'
            : view.active
              ? 'text-foreground hover:bg-accent'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground',
        ]"
        @click="handleMenuClick(view)"
      >
        <component
          :is="view.menu.icon"
          class="size-4 shrink-0"
          aria-hidden="true"
        />
        <span v-if="!props.collapsed" class="truncate">{{
          view.menu.label
        }}</span>
        <span
          v-if="view.count > 0"
          class="rounded-full bg-primary/10 px-1.5 text-xs text-primary"
          :class="props.collapsed ? 'absolute right-0 top-0' : 'ml-auto'"
          v-text="view.count > 99 ? '99+' : view.count"
        ></span>
        <span
          v-if="view.notification && !view.active && view.count === 0"
          aria-label="有新动态"
          class="ml-auto size-2 rounded-full bg-primary"
        ></span>
        <ChevronDown
          v-if="view.grouped && !props.collapsed"
          aria-hidden="true"
          class="ml-auto size-4 shrink-0 transition-transform"
          :class="view.expanded ? '' : '-rotate-90'"
        />
      </button>
      <div
        v-if="view.grouped && !props.collapsed"
        :id="`${id}-${view.menu.id}`"
        role="group"
        :aria-label="`${view.menu.label}分类`"
        :hidden="!view.expanded"
        class="ml-5 mt-0.5 space-y-0.5 pl-3"
      >
        <button
          v-for="item in view.items"
          :key="item.id"
          type="button"
          :aria-label="itemLabel(item)"
          :data-nav-section="item.id"
          :aria-current="props.activeSection === item.id ? 'page' : undefined"
          class="flex min-h-11 w-full items-center md:min-h-9 gap-2 rounded-md px-3 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-primary"
          :class="
            props.activeSection === item.id
              ? 'bg-primary/10 font-medium text-primary'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground'
          "
          @click="emit('navClick', item.id)"
        >
          <span>{{ itemLabel(item) }}</span>
          <span
            v-if="itemCount(item) > 0"
            class="ml-auto text-xs tabular-nums"
            v-text="itemCount(item) > 99 ? '99+' : itemCount(item)"
          ></span>
        </button>
      </div>
    </div>
  </nav>
</template>
