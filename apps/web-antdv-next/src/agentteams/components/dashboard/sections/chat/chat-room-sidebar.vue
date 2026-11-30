<script setup lang="ts">
import type { KindFilter, SortMode } from './chat-room-sidebar';
import type { ConversationAttention } from './conversation-switcher';
import type { RoomInfo } from './room-info';

import { computed, onBeforeUnmount, ref } from 'vue';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import {
  ChevronRight,
  Clock3,
  LayoutList,
  ListFilter,
  MessageSquare,
  PanelLeftClose,
  Search,
} from '@lucide/vue';

import { conversationSections } from './agent-conversations';
import {
  KIND_FILTERS,
  KIND_LABELS,
  persistSidebarWidth,
  publishSidebarWidth,
  publishSort,
  readSidebarWidthStore,
  shortUserId,
  SIDEBAR_MAX_W,
  SIDEBAR_MIN_W,
  useSidebarWidth,
  useSortMode,
} from './chat-room-sidebar';
import InviteInbox from './chat-room-sidebar-invite-inbox.vue';
import TaskAttention from './conversation-switcher-task-attention.vue';
import {
  filterRooms,
  groupRoomsByType,
  sortRoomsByRecency,
} from './room-builders';
import RoomListItem from './room-list-item.vue';

const props = withDefaults(
  defineProps<{
    attention?: Record<string, ConversationAttention>;
    attentionPending?: string;
    isLoading: boolean;
    isLoggedIn: boolean;
    rooms: RoomInfo[];
    selectedRoomId: null | string;
    showInvites?: boolean;
    title?: string;
    userId: null | string;
  }>(),
  {
    attention: undefined,
    attentionPending: undefined,
    showInvites: true,
    title: '协作空间',
  },
);

const emit = defineEmits<{
  collapse: [];
  selectRoom: [id: string];
}>();

defineSlots<{
  /** Replaces the account line with the caller's session cluster. */
  footer?: () => unknown;
}>();

const filter = ref('');
// 12.15（装验反馈「加上像插件那样的分类」）：空间/全部/群组/私聊——群组=成员>2
// （plugin 同款口径）；与排序模式正交。空间（F1.1）= 团队工作单元房间：
// 绑定任务上下文的一等协作单元，M1 先取 team 房间口径，空间状态事件
// （com.agentteams.space）落地后扩展为显式绑定模型。
const kindFilter = ref<KindFilter>('all');
const filtered = computed(() => filterRooms(props.rooms, filter.value));

function matchesKind(room: RoomInfo, kind: KindFilter): boolean {
  if (kind === 'space') return room.type === 'team';
  return kind === 'group'
    ? (room.memberCount ?? 0) > 2
    : (room.memberCount ?? 0) <= 2;
}

const visible = computed(() =>
  kindFilter.value === 'all'
    ? filtered.value
    : filtered.value.filter((r) => matchesKind(r, kindFilter.value)),
);
const groups = computed(() => groupRoomsByType(visible.value));
// Existing time/type preferences remain available; new profiles start with teams.
const sortMode = useSortMode();
const timeOrdered = computed(() => sortRoomsByRecency(visible.value));
const shortId = computed(() => shortUserId(props.userId));
const sections = computed(() => conversationSections(visible.value));
const collapsedTeams = ref<Record<string, boolean>>({});

const teamRows = computed(() =>
  sections.value.teams.map((team) => {
    const selected = team.rooms.some(
      (room) => room.id === props.selectedRoomId,
    );
    return {
      team,
      expanded:
        Boolean(filter.value) || !(collapsedTeams.value[team.id] ?? !selected),
      assistant:
        team.rooms.find((room) => room.agentRole === 'leader') ?? team.rooms[0],
    };
  }),
);

function toggleTeam(teamId: string, expanded: boolean) {
  collapsedTeams.value = { ...collapsedTeams.value, [teamId]: expanded };
}

function attentionFor(room: RoomInfo): ConversationAttention | undefined {
  return sortMode.value === 'workspace' && room.parentTeam
    ? undefined
    : props.attention?.[room.id];
}

function attentionPendingFor(room: RoomInfo): string | undefined {
  return sortMode.value === 'workspace' && room.parentTeam
    ? undefined
    : props.attentionPending;
}

// Resizable width (persisted) via the module store — the persisted width
// applies from the first render, no mount-time state write.
const width = useSidebarWidth();
const isResizing = ref(false);

// Detach fn for an in-flight drag: if the sidebar unmounts mid-drag
// (operator switches section), the window listeners must go with it
// instead of leaking until a pointerup that may never arrive.
let detachResize: (() => void) | null = null;
onBeforeUnmount(() => {
  detachResize?.();
  detachResize = null;
});

function startResize(e: PointerEvent) {
  e.preventDefault();
  const startX = e.clientX;
  const startW = readSidebarWidthStore();
  isResizing.value = true;
  const onMove = (ev: PointerEvent) => {
    publishSidebarWidth(
      Math.min(
        SIDEBAR_MAX_W,
        Math.max(SIDEBAR_MIN_W, startW + ev.clientX - startX),
      ),
    );
  };
  const onUp = () => {
    detachResize = null;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    isResizing.value = false;
    persistSidebarWidth(readSidebarWidthStore());
  };
  detachResize = onUp;
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function onSeparatorKeydown(event: KeyboardEvent) {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
  event.preventDefault();
  const step = event.shiftKey ? 32 : 8;
  // Sidebar sits on the left: ArrowRight widens it, ArrowLeft narrows.
  const delta = event.key === 'ArrowRight' ? step : -step;
  const next = Math.min(
    SIDEBAR_MAX_W,
    Math.max(SIDEBAR_MIN_W, Math.round(width.value) + delta),
  );
  publishSidebarWidth(next);
  persistSidebarWidth(next);
}
</script>

<template>
  <div
    class="relative shrink-0 flex flex-col border-r border-border bg-muted/20 overflow-hidden"
    :class="isResizing ? 'select-none' : ''"
    :style="{ width: `${width}px`, maxWidth: '88vw' }"
  >
    <!-- Drag handle: right edge, Element-style col-resize -->
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="调整会话列表宽度"
      :aria-valuemin="SIDEBAR_MIN_W"
      :aria-valuemax="SIDEBAR_MAX_W"
      :aria-valuenow="Math.round(width)"
      tabindex="0"
      class="absolute top-0 right-[-2px] w-1 h-full cursor-col-resize z-10 transition-colors focus:bg-primary/60 focus:outline-none"
      :class="
        isResizing ? 'bg-primary/60' : 'bg-transparent hover:bg-primary/40'
      "
      @pointerdown="startResize"
      @keydown="onSeparatorKeydown"
    ></div>
    <!-- 面板头固定 56px：标题 + 三个图标控件（分类/排序/收起）。分类与
         搜索下沉到列表工具条，避免头部堆文字；分隔线与房间头水平对齐。 -->
    <div
      class="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3"
    >
      <span class="whitespace-nowrap text-xs font-semibold tracking-wide">
        {{ props.title }}
      </span>
      <div class="ml-auto flex shrink-0 items-center gap-1">
        <DropdownMenu>
          <DropdownMenuTrigger>
            <button
              type="button"
              aria-label="房间分类"
              :title="`房间分类：${KIND_LABELS[kindFilter]}`"
              class="flex h-8 cursor-pointer items-center gap-1 rounded px-1.5 text-muted-foreground hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground"
            >
              <ListFilter class="h-3.5 w-3.5" aria-hidden="true" />
              <span v-if="width >= 220" class="whitespace-nowrap text-xs">
                {{ KIND_LABELS[kindFilter] }}
              </span>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" class="w-32">
            <DropdownMenuRadioGroup
              :value="kindFilter"
              @update:value="(value) => (kindFilter = value as KindFilter)"
            >
              <DropdownMenuRadioItem
                v-for="k in KIND_FILTERS"
                :key="k"
                :value="k"
                class="cursor-pointer text-xs"
              >
                {{ KIND_LABELS[k] }}
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <DropdownMenu>
          <DropdownMenuTrigger>
            <Button
              variant="ghost"
              size="icon"
              class="size-8"
              aria-label="会话排列"
            >
              <Clock3
                v-if="sortMode === 'time'"
                class="size-4"
                aria-hidden="true"
              />
              <LayoutList v-else class="size-4" aria-hidden="true" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              :value="sortMode"
              @update:value="(value) => publishSort(value as SortMode)"
            >
              <DropdownMenuRadioItem value="workspace">
                按团队分组
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="time">
                按最近消息
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="type">
                按房间类型
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <button
          type="button"
          class="flex size-8 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground"
          title="隐藏会话列表"
          @click="emit('collapse')"
        >
          <PanelLeftClose class="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
    <div class="shrink-0 px-2 pt-2 pb-1.5">
      <div class="relative">
        <Search
          class="absolute left-2.5 top-1/2 -translate-y-1/2 w-3 h-3 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          v-model:value="filter"
          placeholder="搜索对话…"
          class="h-7 pl-7 text-xs bg-background/70 rounded-md"
        />
      </div>
    </div>
    <div class="flex-1 overflow-y-auto p-1.5 space-y-0.5 custom-scrollbar">
      <InviteInbox v-if="props.showInvites" />
      <template v-if="props.isLoading">
        <Skeleton v-for="i in 5" :key="i" class="h-14 w-full rounded-lg" />
      </template>
      <div v-else-if="filtered.length === 0" class="text-center py-8">
        <MessageSquare
          class="w-8 h-8 text-muted-foreground mx-auto mb-2"
          aria-hidden="true"
        />
        <p class="text-xs text-muted-foreground">暂无对话</p>
        <p class="text-xs text-muted-foreground mt-1">
          {{
            props.isLoggedIn
              ? '创建 Agent 或团队后，对话会自动显示在这里'
              : '连接对话后，即可查看 Agent、团队及项目的协作记录'
          }}
        </p>
      </div>
      <div v-else-if="sortMode === 'workspace'" class="space-y-4">
        <section v-if="sections.operations.length > 0" aria-label="平台助手">
          <RoomListItem
            v-for="room in sections.operations"
            :key="room.id"
            :room="room"
            :is-selected="props.selectedRoomId === room.id"
            :attention="attentionFor(room)"
            :attention-pending="attentionPendingFor(room)"
            @click="emit('selectRoom', room.id)"
          />
        </section>
        <section
          v-if="sections.teams.length > 0"
          aria-label="我的团队"
          class="space-y-1"
        >
          <p class="px-2 py-1 text-xs font-medium text-muted-foreground">
            我的团队
          </p>
          <div v-for="row in teamRows" :key="row.team.id">
            <button
              type="button"
              :aria-expanded="row.expanded"
              :aria-label="`${row.expanded ? '收起' : '展开'}团队：${row.team.name}`"
              class="flex min-h-11 w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-accent focus-visible:outline-2 focus-visible:outline-primary"
              @click="toggleTeam(row.team.id, row.expanded)"
            >
              <ChevronRight
                class="size-4 shrink-0 text-muted-foreground transition-transform"
                :class="row.expanded ? 'rotate-90' : ''"
                aria-hidden="true"
              />
              <span class="min-w-0 flex-1">
                <span class="block truncate text-sm font-medium">
                  {{ row.team.name
                  }}<span
                    v-if="row.assistant?.teamRole"
                    class="ml-2 text-xs font-normal text-muted-foreground"
                  >
                    {{ row.assistant.teamRole === 'admin' ? '管理员' : '成员' }}
                  </span>
                </span>
                <TaskAttention
                  :counts="
                    row.assistant
                      ? props.attention?.[row.assistant.id]
                      : undefined
                  "
                  :pending="props.attentionPending"
                />
              </span>
            </button>
            <div v-if="row.expanded" class="ml-2 border-l border-border pl-1">
              <RoomListItem
                v-for="room in row.team.rooms"
                :key="room.id"
                :room="room"
                :is-selected="props.selectedRoomId === room.id"
                :attention="attentionFor(room)"
                :attention-pending="attentionPendingFor(room)"
                @click="emit('selectRoom', room.id)"
              />
            </div>
          </div>
        </section>
        <section
          v-if="sections.projects.length > 0"
          aria-label="项目群"
          class="space-y-1"
        >
          <p class="px-2 py-1 text-xs font-medium text-muted-foreground">
            项目群
          </p>
          <RoomListItem
            v-for="room in sections.projects"
            :key="room.id"
            :room="room"
            :is-selected="props.selectedRoomId === room.id"
            :attention="attentionFor(room)"
            :attention-pending="attentionPendingFor(room)"
            @click="emit('selectRoom', room.id)"
          />
        </section>
        <section v-if="sections.other.length > 0" aria-label="其他对话">
          <p class="px-2 py-1 text-xs font-medium text-muted-foreground">
            其他对话
          </p>
          <RoomListItem
            v-for="room in sections.other"
            :key="room.id"
            :room="room"
            :is-selected="props.selectedRoomId === room.id"
            :attention="attentionFor(room)"
            :attention-pending="attentionPendingFor(room)"
            @click="emit('selectRoom', room.id)"
          />
        </section>
      </div>
      <template v-else-if="sortMode === 'time'">
        <RoomListItem
          v-for="room in timeOrdered"
          :key="room.id"
          :room="room"
          :is-selected="props.selectedRoomId === room.id"
          :attention="attentionFor(room)"
          :attention-pending="attentionPendingFor(room)"
          @click="emit('selectRoom', room.id)"
        />
      </template>
      <template v-else>
        <section v-for="group in groups" :key="group.type" class="mb-1.5">
          <p class="px-2 py-1 text-xs font-medium text-muted-foreground">
            {{ group.label }}<span class="ml-1">{{ group.rooms.length }}</span>
          </p>
          <RoomListItem
            v-for="room in group.rooms"
            :key="room.id"
            :room="room"
            :is-selected="props.selectedRoomId === room.id"
            :attention="attentionFor(room)"
            :attention-pending="attentionPendingFor(room)"
            @click="emit('selectRoom', room.id)"
          />
        </section>
      </template>
    </div>
    <div class="shrink-0 border-t border-border bg-card/30 p-2">
      <slot name="footer">
        <div class="flex items-center gap-2">
          <div
            class="w-2 h-2 shrink-0 rounded-full"
            :class="
              props.isLoggedIn ? 'animate-pulse bg-emerald-500' : 'bg-amber-500'
            "
          ></div>
          <p class="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {{
              props.isLoggedIn
                ? `已登录: ${shortId}`
                : '未连接 · 暂时只能查看对话列表'
            }}
          </p>
        </div>
      </slot>
    </div>
  </div>
</template>
