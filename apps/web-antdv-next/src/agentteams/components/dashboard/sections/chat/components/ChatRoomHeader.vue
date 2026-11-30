<script setup lang="ts">
import type { TeamResponse } from '@/lib/agentteams-api';
import type { WorkerSessionState } from '@/lib/worker-session-state';

import type { RoomInfo } from '../room-info';
import type { RoomContextTab } from './RoomContextPanel';

import { computed } from 'vue';

import { Avatar } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import WorkerSessionDot from '@/components/worker-session-dot.vue';
import { RUNTIME_LABELS } from '@/lib/phase-colors';
import {
  FolderTree,
  ListTodo,
  MessagesSquare,
  UserCheck,
  Users,
} from '@lucide/vue';

import ContextChip from './ChatRoomHeader-context-chip.vue';

/**
 * 房间头：头像 + 标题 + 状态 + 右侧上下文入口。
 *
 * 对外接口（对原版）：
 * - `onTogglePanel` 是 `togglePanel(panel)` 事件；
 * - 节点 prop `headerActions` / `headerLeading` / `headerTitle` 是同名插槽
 *   （`headerTitle` 没给时回退到房间名标题）。
 */
const props = withDefaults(
  defineProps<{
    activePanel: null | RoomContextTab;
    agentRole?: RoomInfo['agentRole'];
    avatar?: string;
    compact?: boolean;
    memberCount: number;
    roomName: string;
    /** Worker phase shown in the conversation header. */
    roomPhase?: string;
    /** Worker runtime shown in the conversation header. */
    roomRuntime?: string;
    sessionDot: { runningOnly: boolean; state: WorkerSessionState };
    /** Full AgentTeams team resource for team rooms (drives the header detail). */
    team?: TeamResponse;
    threadCount: number;
    topic?: string;
    /**
     * Worker MXIDs of this room — drives the session dot (A17):
     *  one MXID = 1:1 room (three states), several = team room (running
     *  only). Omitted for manager/human rooms (no dot).
     */
    workerMatrixUserIds?: string[];
  }>(),
  {
    agentRole: undefined,
    avatar: undefined,
    compact: false,
    roomPhase: undefined,
    roomRuntime: undefined,
    team: undefined,
    topic: undefined,
    workerMatrixUserIds: undefined,
  },
);

const emit = defineEmits<{ togglePanel: [panel: RoomContextTab] }>();

defineSlots<{
  headerActions?: () => unknown;
  headerLeading?: () => unknown;
  headerTitle?: () => unknown;
}>();

const teamName = computed(() =>
  props.team ? props.team.teamName || props.team.name : '',
);

/** 原版的三元嵌套：没有 Worker → 不画；团队房间只画 running；1:1 房间画三态。 */
const dotState = computed<null | WorkerSessionState>(() => {
  if (!props.workerMatrixUserIds || props.workerMatrixUserIds.length === 0) {
    return null;
  }
  if (props.sessionDot.runningOnly) {
    return props.sessionDot.state === 'running' ? 'running' : null;
  }
  return props.sessionDot.state;
});
</script>

<template>
  <div
    data-chat-room-header="true"
    class="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 overflow-hidden border-b border-border px-4 py-3 sm:h-18 sm:flex-nowrap sm:px-6 sm:py-0"
  >
    <slot name="headerLeading"></slot>
    <Avatar v-if="avatar" class="w-8 h-8 shrink-0 rounded-lg">
      <img :src="avatar" :alt="roomName" />
    </Avatar>
    <div
      v-else
      class="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0"
    >
      <span class="text-xs font-semibold text-primary">{{
        agentRole ? 'AT' : roomName.charAt(0).toUpperCase()
      }}</span>
    </div>
    <div class="flex-1 min-w-0">
      <div class="flex items-center gap-1.5">
        <div class="min-w-0">
          <slot name="headerTitle">
            <h3
              class="font-semibold text-base leading-tight truncate"
              :title="team?.description || roomName"
            >
              {{ roomName }}
            </h3>
          </slot>
        </div>
        <WorkerSessionDot v-if="dotState" :state="dotState" />
        <span
          class="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"
          title="实时同步"
        ></span>
        <Badge
          v-if="!agentRole && roomPhase"
          variant="outline"
          class="text-xs px-1 py-0 h-4 shrink-0"
        >
          {{ roomPhase }}
        </Badge>
        <Badge
          v-if="!agentRole && roomRuntime"
          variant="secondary"
          class="text-xs px-1 py-0 h-4 shrink-0"
        >
          {{ RUNTIME_LABELS[roomRuntime] || roomRuntime }}
        </Badge>
      </div>
      <p v-if="agentRole" class="mt-1 truncate text-sm text-muted-foreground">
        {{
          agentRole === 'operations'
            ? '你的平台管理助手 · 资源、部署与日常运维'
            : '你的团队助手 · 目标拆解、任务协调与交付'
        }}
      </p>
      <div
        v-else-if="team"
        class="flex min-w-0 items-center gap-2 text-xs text-muted-foreground"
      >
        <span
          v-if="teamName && teamName !== roomName"
          class="inline-flex min-w-0 shrink items-center gap-1"
          :title="teamName"
        >
          <Users class="w-3 h-3 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ teamName }}</span>
        </span>
        <span
          class="inline-flex shrink-0 items-center gap-1"
          title="就绪 Worker / 总 Worker"
        >
          <UserCheck class="w-3 h-3 text-emerald-500" aria-hidden="true" />
          {{ team.readyWorkers }}/{{ team.totalWorkers }} Worker
        </span>
        <template v-if="team.leaderName">
          <span aria-hidden="true" class="shrink-0 text-muted-foreground/60">
            ·
          </span>
          <span class="shrink-0 truncate text-muted-foreground">
            Leader {{ team.leaderName }}
          </span>
        </template>
      </div>
      <p v-else-if="topic" class="text-xs text-muted-foreground truncate">
        {{ topic }}
      </p>
    </div>
    <div
      :class="`flex ${compact ? 'w-auto' : 'w-full sm:w-auto'} shrink-0 flex-wrap items-center justify-end gap-1 max-sm:gap-0.5 sm:flex-nowrap`"
    >
      <template v-if="!compact">
        <ContextChip
          :active="activePanel === 'tasks'"
          :icon="ListTodo"
          label="任务"
          @click="emit('togglePanel', 'tasks')"
        />
        <ContextChip
          v-if="!agentRole"
          :active="activePanel === 'members'"
          :icon="Users"
          label="成员"
          :count="memberCount"
          @click="emit('togglePanel', 'members')"
        />
        <ContextChip
          :active="activePanel === 'files'"
          :icon="FolderTree"
          label="文件"
          @click="emit('togglePanel', 'files')"
        />
        <ContextChip
          :active="activePanel === 'thread'"
          :icon="MessagesSquare"
          label="话题"
          :count="threadCount"
          @click="emit('togglePanel', 'thread')"
        />
      </template>
      <slot name="headerActions"></slot>
    </div>
  </div>
</template>
