<script setup lang="ts">
import type { ChatContextPanel } from './ChatRoom';
import type { ChatSectionView } from './ChatSection';
import type { RoomMetaByRoomId } from './room-builders';
import type { RoomInfo } from './room-info';
import type { RuntimeMap } from './runtime-map-context';

import {
  computed,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  useTemplateRef,
  watch,
} from 'vue';

import ApiErrorState from '@/components/dashboard/api-error-state.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { useHumans } from '@/hooks/use-agentteams-humans';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useAssistantTaskFeed } from '@/hooks/use-assistant-task-feed';
import { useChatRoomAccess } from '@/hooks/use-chat-room-access';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import {
  assistantTaskNotes,
  attentionCounts,
} from '@/lib/assistant-task-notes';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useMatrixStore } from '@/lib/matrix-store';
import { useSectionStore } from '@/lib/section-store';
import { AlertTriangle, PanelLeftOpen } from '@lucide/vue';

import {
  canOpenConversation,
  conversationStorageKey,
  LEADER_ACCESS_LABELS,
  preferredAgentRoom,
  withLeaderAccess,
} from './agent-conversations';
import ChatAuthBadge from './chat-auth-badge.vue';
import ChatEmptyState from './chat-empty-state.vue';
import ChatRoomSidebar from './chat-room-sidebar.vue';
import ChatPanel from './ChatPanel.vue';
import { NARROW_MQ, projectionHint } from './ChatSection';
import { provideChatStore } from './ChatStore';
import ConversationSwitcher from './conversation-switcher.vue';
import MatrixStatusBanner from './matrix-status-banner.vue';
import { buildRooms, sortRoomsByRecency } from './room-builders';
import { RUNTIME_MAP_KEY } from './runtime-map-context';
import ServerCapabilityPopover from './server-capability-popover.vue';
import SyncStatusChip from './sync-status-chip.vue';

const props = withDefaults(defineProps<{ view?: ChatSectionView }>(), {
  view: 'all',
});

const workersQuery = useWorkers();
const teamsQuery = useTeams();
const managersQuery = useManagers();
const humansQuery = useHumans();
const workers = workersQuery.data;
const teams = teamsQuery.data;
const managers = managersQuery.data;
const humans = humansQuery.data;

const agentTeams = useAgentTeamsStore();
const matrix = useMatrixStore();
const isConnected = computed(() => agentTeams.value.isConnected);
const userLevel = computed(() => agentTeams.value.userLevel);
const sessionUser = computed(() => agentTeams.value.sessionUser);
const isLoggedIn = computed(() => matrix.value.isLoggedIn);
const userId = computed(() => matrix.value.userId);

const accountKey = computed(() =>
  conversationStorageKey(
    matrix.value.homeserver,
    userId.value || sessionUser.value || '',
  ),
);
const selectionKey = computed(() =>
  accountKey.value && props.view !== 'all'
    ? `${accountKey.value}:${props.view}`
    : accountKey.value,
);
const roomAccess = useChatRoomAccess();
const topSwitcherRef = useTemplateRef<{ focus: () => void }>('topSwitcher');
const headerSwitcherRef = useTemplateRef<{ focus: () => void }>(
  'headerSwitcher',
);

const selection = ref<{ id: null | string; scope: null | string }>({
  scope: null,
  id: null,
});
const selectedRoomId = computed(() =>
  selection.value.scope === selectionKey.value ? selection.value.id : null,
);
const showLoginDialog = ref(false);
const contextPanel = ref<ChatContextPanel>(null);
const isRoomListCollapsed = ref(props.view !== 'teams');
const mobileRoomListOpen = ref(false);

function getNarrowViewport(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia(NARROW_MQ).matches;
}
const narrowViewport = ref(getNarrowViewport());
let narrowQuery: MediaQueryList | null = null;
function syncNarrowViewport() {
  narrowViewport.value = getNarrowViewport();
}
onMounted(() => {
  if (typeof window === 'undefined' || !window.matchMedia) return;
  narrowQuery = window.matchMedia(NARROW_MQ);
  narrowQuery.addEventListener('change', syncNarrowViewport);
});
onBeforeUnmount(() => {
  narrowQuery?.removeEventListener('change', syncNarrowViewport);
  narrowQuery = null;
});

const isLoading = computed(
  () =>
    workersQuery.isLoading.value ||
    teamsQuery.isLoading.value ||
    managersQuery.isLoading.value ||
    humansQuery.isLoading.value,
);
const hasError = computed(() => !isConnected.value);

// ChatIR needs every Agent's runtime to assemble process events into turns.
const runtimeMap = computed<RuntimeMap>(() => {
  const map: RuntimeMap = {};
  for (const worker of workers.value ?? []) {
    if (worker.matrixUserID) {
      map[worker.matrixUserID] = {
        runtime: worker.runtime,
        workerName: worker.name,
      };
    }
  }
  for (const manager of managers.value ?? []) {
    if (manager.matrixUserID) {
      map[manager.matrixUserID] = {
        runtime: manager.runtime as RuntimeMap[string]['runtime'],
        workerName: manager.name,
      };
    }
  }
  return map;
});

// 原版是 <ChatProvider><RuntimeMapProvider map>…；这里直接在本组件上 provide：
// 宿主对 section 套了 <Transition mode="out-in">，根必须是单个元素节点。
provideChatStore();
provide(RUNTIME_MAP_KEY, runtimeMap);

// Per-room meta (lastMessageTs + unread counts) feeds the sidebar sort and
// badge. We don't re-sort on every keystroke — just pass the meta to
// buildRooms and sort at the boundary.
const roomMeta = useRoomMetaStore((s) => s.meta);
// Controller 项目工作流是项目群的第二来源：/sync 没采集到 m.room.name 时
// source_room_id 仍能补齐侧栏房间。这里始终拉取（enabled=true），同一份
// taskFeed 继续驱动 attention 徽标，不额外发起第二套 projects 查询。
const taskFeed = useAssistantTaskFeed(undefined, true);

function teamRoleOf(room: RoomInfo): RoomInfo['teamRole'] {
  if (!room.team) return undefined;
  const isAdmin = room.team.admin
    ? room.team.admin.name === sessionUser.value
    : userLevel.value >= 3;
  return isAdmin ? 'admin' : 'member';
}

const availableRooms = computed<RoomInfo[]>(() =>
  withLeaderAccess(
    sortRoomsByRecency(
      buildRooms(
        workers.value,
        teams.value,
        managers.value,
        roomMeta.value as RoomMetaByRoomId,
        humans.value,
        taskFeed.workflows.value,
      ),
    ),
    roomAccess.joinedRooms.value,
    roomAccess.state.value,
  )
    .filter(
      (room) =>
        room.access === 'joined' &&
        (userLevel.value >= 3 || room.agentRole !== 'operations'),
    )
    .map((room) => ({ ...room, teamRole: teamRoleOf(room) })),
);
// 项目群与团队房间同属「我的团队」视图：两者都是团队工作单元，只是
// 侧栏分组不同（我的团队 / 项目群）。
function isTeamViewRoom(room: RoomInfo): boolean {
  return room.type === 'team' || room.type === 'project';
}
const rooms = computed(() =>
  availableRooms.value.filter(
    (room) =>
      props.view === 'all' ||
      (props.view === 'teams'
        ? isTeamViewRoom(room)
        : room.agentRole === 'operations' ||
          (room.agentRole === 'leader' && room.teamRole === 'admin')),
  ),
);
const confirmations = useHitlInboxStore((state) => state.confirmations);
const attention = computed(() =>
  Object.fromEntries(
    rooms.value
      .filter((room) => room.agentRole || room.type === 'team')
      .map((room) => [
        room.id,
        attentionCounts(
          assistantTaskNotes(
            room,
            rooms.value,
            taskFeed.workflows.value,
            confirmations.value,
          ),
        ),
      ]),
  ),
);
const attentionPending = computed(() => {
  if (taskFeed.degraded.value || taskFeed.partialError.value)
    return '任务数据待更新';
  return taskFeed.loading.value ? '任务同步中…' : undefined;
});

function handleSelectRoom(roomId: string, remember = true) {
  const room = availableRooms.value.find((item) => item.id === roomId);
  if (!room || !canOpenConversation(room)) return;
  if (
    props.view !== 'all' &&
    (props.view === 'teams') !== isTeamViewRoom(room)
  ) {
    useHitlInboxStore.getState().setPendingChatRoomId(roomId);
    useSectionStore
      .getState()
      .setActiveSection(isTeamViewRoom(room) ? 'my-teams' : 'chat');
    return;
  }
  if (remember) {
    useHitlInboxStore.getState().takePendingChatRoomId();
    if (selectionKey.value) {
      try {
        window.localStorage.setItem(selectionKey.value, roomId);
      } catch {
        /* Non-persistent browser. */
      }
    }
  }
  useRoomMetaStore.getState().setActiveRoomId(roomId);
  selection.value = { scope: selectionKey.value, id: roomId };
  contextPanel.value = null;
  mobileRoomListOpen.value = false;
}
function selectRoom(roomId: string) {
  handleSelectRoom(roomId);
}

const projectionNotices = computed(() => {
  const notices: { key: string; message: string; retry: () => void }[] = [];
  if (workersQuery.isError.value) {
    notices.push({
      key: 'workers',
      message: projectionHint('Workers', workersQuery.error.value),
      retry: () => {
        void workersQuery.refetch();
      },
    });
  }
  if (teamsQuery.isError.value) {
    notices.push({
      key: 'teams',
      message: projectionHint('Teams', teamsQuery.error.value),
      retry: () => {
        void teamsQuery.refetch();
      },
    });
  }
  if (managersQuery.isError.value) {
    notices.push({
      key: 'managers',
      message: projectionHint('Managers', managersQuery.error.value),
      retry: () => {
        void managersQuery.refetch();
      },
    });
  }
  if (humansQuery.isError.value) {
    notices.push({
      key: 'humans',
      message: projectionHint('Humans', humansQuery.error.value),
      retry: () => {
        void humansQuery.refetch();
      },
    });
  }
  return notices;
});

function syncActiveRoom() {
  const active =
    selectedRoomId.value &&
    rooms.value.some(
      (room) => room.id === selectedRoomId.value && canOpenConversation(room),
    )
      ? selectedRoomId.value
      : null;
  useRoomMetaStore.getState().setActiveRoomId(active);
}

// Deep-link consumption: read the pending value WITHOUT clearing it, and
// only take (clear) it once the room list is loaded and actually contains
// the target room. FUNC-04: clearing unconditionally during render dropped
// the deep link whenever the rooms list was still loading.
const pendingChatRoomId = useHitlInboxStore((state) => state.pendingChatRoomId);
function consumeDeepLinkOrPickDefault() {
  if (isLoading.value) return;
  const pending = pendingChatRoomId.value;
  if (pending) {
    const target = availableRooms.value.find((room) => room.id === pending);
    if (target && canOpenConversation(target)) {
      useHitlInboxStore.getState().takePendingChatRoomId();
      handleSelectRoom(pending, false);
    }
    return;
  }
  if (
    availableRooms.value.some(
      (room) => room.id === selectedRoomId.value && canOpenConversation(room),
    )
  )
    return;
  if (
    roomAccess.state.value === 'checking' &&
    rooms.value.some((room) => room.agentRole === 'leader')
  )
    return;
  let rememberedId: null | string = null;
  if (selectionKey.value) {
    try {
      rememberedId = window.localStorage.getItem(selectionKey.value);
    } catch {
      /* Non-persistent browser. */
    }
  }
  const preferred =
    props.view === 'teams'
      ? (rooms.value.find((room) => room.id === rememberedId) ??
        rooms.value.toSorted((a, b) =>
          (a.parentTeam ?? '').localeCompare(b.parentTeam ?? ''),
        )[0])
      : preferredAgentRoom(rooms.value, userLevel.value ?? 3, rememberedId);
  if (preferred) handleSelectRoom(preferred.id, false);
}

// 原版是两个 useEffect：先「清 activeRoomId 的守卫」（依赖 selectedRoomId / rooms），
// 后「深链消费 / 默认选房」；同一次提交里按声明顺序执行，后者要压过前者写的
// setActiveRoomId(null)。这里合成一个 post-flush watcher 来钉死这个顺序。
onMounted(() => {
  syncActiveRoom();
  consumeDeepLinkOrPickDefault();
});
watch(
  [
    selectedRoomId,
    rooms,
    isLoading,
    pendingChatRoomId,
    availableRooms,
    userLevel,
    selectionKey,
    roomAccess.state,
    () => props.view,
  ],
  (now, before) => {
    if (now[0] !== before[0] || now[1] !== before[1]) syncActiveRoom();
    consumeDeepLinkOrPickDefault();
  },
  { flush: 'post' },
);

const selectedRoom = computed(
  () =>
    availableRooms.value.find(
      (room) => room.id === selectedRoomId.value && canOpenConversation(room),
    ) || null,
);
const managerName = computed(() => {
  const room = selectedRoom.value;
  return room?.agentRole === 'operations'
    ? managers.value?.find((manager) => manager.roomID === room.id)?.name
    : undefined;
});
const sidebarTitle = computed(() => {
  if (props.view === 'teams') return '我的团队';
  return props.view === 'assistants' ? '助手' : undefined;
});
const blockedPendingLabel = computed(() => {
  const pending = pendingChatRoomId.value;
  if (!pending) return null;
  const room = rooms.value.find((item) => item.id === pending);
  if (!room || canOpenConversation(room)) return null;
  return LEADER_ACCESS_LABELS[room.access as keyof typeof LEADER_ACCESS_LABELS];
});

function toggleRoomList() {
  if (narrowViewport.value) {
    mobileRoomListOpen.value = true;
  } else {
    isRoomListCollapsed.value = !isRoomListCollapsed.value;
  }
}
function openLoginDialog() {
  showLoginDialog.value = true;
}
function logout() {
  matrix.value.logout();
}
function refetchAccess() {
  void roomAccess.refetch();
}
function restoreSwitcherFocus(event: Event) {
  event.preventDefault();
  (headerSwitcherRef.value ?? topSwitcherRef.value)?.focus();
}
</script>

<template>
  <ApiErrorState v-if="hasError" />
  <div v-else class="flex min-h-0 flex-1 flex-col overflow-hidden">
    <div
      v-if="!selectedRoom"
      class="flex shrink-0 items-center justify-between gap-3 px-4 py-1 sm:px-6"
    >
      <Button
        ref="topSwitcher"
        variant="ghost"
        size="icon"
        class="size-9 shrink-0 text-muted-foreground"
        aria-label="打开空间列表"
        title="打开对话列表"
        @click="toggleRoomList"
      >
        <PanelLeftOpen class="size-4" />
      </Button>
      <div class="min-w-0 flex-1">
        <ConversationSwitcher
          :rooms="rooms"
          :related-rooms="availableRooms"
          :selected-room-id="selectedRoomId"
          :attention="attention"
          :pending="attentionPending"
          @select-room="selectRoom"
        />
      </div>
      <SyncStatusChip />
    </div>
    <div
      v-for="notice in projectionNotices"
      :key="notice.key"
      class="shrink-0 mx-4 mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-3 py-2 flex items-start gap-2 text-xs text-amber-700 dark:text-amber-300"
      role="status"
    >
      <AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <p class="flex-1">{{ notice.message }}</p>
      <Button
        variant="ghost"
        size="sm"
        class="h-6 px-2 text-xs"
        @click="notice.retry"
      >
        重试
      </Button>
    </div>

    <div
      v-if="roomAccess.state.value === 'error'"
      role="status"
      class="mx-4 flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground"
    >
      <span class="flex-1">对话成员身份暂时无法核验，请重试。</span>
      <Button variant="ghost" size="sm" @click="refetchAccess">重新核验</Button>
    </div>
    <p
      v-if="blockedPendingLabel !== null"
      role="status"
      class="mx-4 rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground"
    >
      {{ blockedPendingLabel }}
    </p>
    <MatrixStatusBanner
      v-if="!isLoggedIn"
      :is-logged-in="isLoggedIn"
      @login-click="openLoginDialog"
    />

    <div class="flex-1 flex min-h-0">
      <ChatRoomSidebar
        v-if="!isRoomListCollapsed && !narrowViewport"
        :rooms="rooms"
        :title="sidebarTitle"
        :show-invites="view !== 'assistants'"
        :selected-room-id="selectedRoomId"
        :is-logged-in="isLoggedIn"
        :user-id="userId"
        :is-loading="isLoading"
        :attention="attention"
        :attention-pending="attentionPending"
        @select-room="selectRoom"
        @collapse="isRoomListCollapsed = true"
      >
        <template #footer>
          <div class="flex flex-wrap items-center gap-1.5">
            <SyncStatusChip />
            <ServerCapabilityPopover />
            <ChatAuthBadge
              v-model:show-login-dialog="showLoginDialog"
              compact
              :is-logged-in="isLoggedIn"
              :user-id="userId"
              @logout="logout"
              @login-click="openLoginDialog"
            />
          </div>
        </template>
      </ChatRoomSidebar>

      <Dialog
        :open="narrowViewport && mobileRoomListOpen"
        @update:open="(open) => (mobileRoomListOpen = open)"
      >
        <DialogContent
          aria-modal="true"
          :show-close-button="false"
          class="inset-y-0 left-0 top-0 flex h-dvh w-fit max-w-[88vw] translate-x-0 translate-y-0 flex-col gap-0 rounded-none border-0 bg-background p-0 sm:max-w-[88vw] [&>div]:h-full"
          @close-auto-focus="restoreSwitcherFocus"
        >
          <DialogTitle class="sr-only">切换对话</DialogTitle>
          <DialogDescription class="sr-only">
            选择平台助手、团队助手或其他对话
          </DialogDescription>
          <ChatRoomSidebar
            :rooms="rooms"
            :title="sidebarTitle"
            :show-invites="view !== 'assistants'"
            :selected-room-id="selectedRoomId"
            :is-logged-in="isLoggedIn"
            :user-id="userId"
            :is-loading="isLoading"
            :attention="attention"
            :attention-pending="attentionPending"
            @select-room="selectRoom"
            @collapse="mobileRoomListOpen = false"
          >
            <template #footer>
              <div class="flex flex-wrap items-center gap-1.5">
                <SyncStatusChip />
                <ServerCapabilityPopover />
                <ChatAuthBadge
                  v-model:show-login-dialog="showLoginDialog"
                  compact
                  :is-logged-in="isLoggedIn"
                  :user-id="userId"
                  @logout="logout"
                  @login-click="openLoginDialog"
                />
              </div>
            </template>
          </ChatRoomSidebar>
        </DialogContent>
      </Dialog>

      <div class="flex-1 flex flex-col min-w-0 min-h-0">
        <ChatPanel
          v-if="selectedRoom"
          :key="selectedRoom.id"
          :room="selectedRoom"
          :manager-name="managerName"
          :rooms="availableRooms"
          :context-panel="contextPanel"
          :task-feed="taskFeed"
          @context-panel-change="(panel) => (contextPanel = panel)"
        >
          <template #headerLeading>
            <Button
              ref="headerSwitcher"
              variant="ghost"
              size="icon"
              class="size-8 shrink-0 text-muted-foreground"
              aria-label="打开空间列表"
              title="打开对话列表"
              @click="toggleRoomList"
            >
              <PanelLeftOpen class="size-4" />
            </Button>
          </template>
          <template #headerTitle>
            <ConversationSwitcher
              :rooms="rooms"
              :related-rooms="availableRooms"
              :selected-room-id="selectedRoomId"
              :attention="attention"
              :pending="attentionPending"
              @select-room="selectRoom"
            />
          </template>
        </ChatPanel>
        <ChatEmptyState
          v-else
          :is-logged-in="isLoggedIn"
          :view="view"
          @login-click="openLoginDialog"
        />
      </div>
    </div>
  </div>
</template>
