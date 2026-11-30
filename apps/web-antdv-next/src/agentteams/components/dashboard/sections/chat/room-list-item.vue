<script setup lang="ts">
import type { ConversationAttention } from './conversation-switcher';
import type { RoomInfo } from './room-info';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import WorkerSessionRunningDot from '@/components/worker-session-dot-running.vue';
import WorkerSessionDot from '@/components/worker-session-dot.vue';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import {
  useRoomRunningState,
  useRoomSessionState,
} from '@/hooks/use-worker-session-state';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { INTERACTIVE_STATES_CLASS } from '@/lib/interaction-states';
import { RUNTIME_LABELS } from '@/lib/phase-colors';
import {
  PHASE_STATUS_TOKEN,
  statusDotClass,
  statusTextClass,
} from '@/lib/status-tokens';
import {
  Bot,
  Crown,
  FolderKanban,
  MessageSquare,
  UserCheck,
  Users,
} from '@lucide/vue';

import {
  canOpenConversation,
  LEADER_ACCESS_LABELS,
} from './agent-conversations';
import TaskAttention from './conversation-switcher-task-attention.vue';

const props = defineProps<{
  attention?: ConversationAttention;
  attentionPending?: string;
  isSelected: boolean;
  room: RoomInfo;
}>();

const emit = defineEmits<{ click: [] }>();

const typeIcon = computed(() => {
  switch (props.room.type) {
    case 'human': {
      return { icon: UserCheck, class: 'w-4 h-4 text-cyan-500' };
    }
    case 'manager': {
      return { icon: Crown, class: 'w-4 h-4 text-violet-500' };
    }
    case 'project': {
      return { icon: FolderKanban, class: 'w-4 h-4 text-sky-500' };
    }
    case 'team': {
      return { icon: Users, class: 'w-4 h-4 text-muted-foreground' };
    }
    case 'worker': {
      return { icon: Bot, class: 'w-4 h-4 text-muted-foreground' };
    }
    default: {
      // 12.15：通用房间用对话气泡（原先 Hash '#' 像是频道符——装验反馈）。
      return { icon: MessageSquare, class: 'w-4 h-4 text-muted-foreground' };
    }
  }
});

// Clear the unread red dot immediately on click. The actual m.fully_read
// upload (and any subsequent server-confirmed reset) is handled by
// ChatRoom's markAllRead — but doing this here too means the badge
// disappears the moment the user selects the room, even before the
// message query resolves.
function handleClick() {
  if (props.room.unreadCount && props.room.unreadCount > 0) {
    useRoomMetaStore.getState().clearUnread(props.room.id);
  }
  emit('click');
}

// Session dot (A17): 1:1 worker rooms show the full three states
// (running/done/idle); team rooms only express running — a human
// message in a team room must never flash green (v1.51 decision).
// Manager/human rooms get no dot.
const isWorkerRoom = computed(() => props.room.type === 'worker');
const isTeamRoom = computed(() => props.room.type === 'team');
const workerRoomState = useRoomSessionState(
  () => (isWorkerRoom.value ? props.room.id : undefined),
  () => (isWorkerRoom.value ? props.room.matrixUserId : undefined),
);
const teamRunning = useRoomRunningState(
  () => (isTeamRoom.value ? props.room.id : undefined),
  () => (isTeamRoom.value ? props.room.workerMatrixUserIds : undefined),
);
const pendingCount = useHitlInboxStore(
  (state) =>
    Object.values(state.confirmations).filter(
      (item) => item.roomId === props.room.id,
    ).length,
);
// 阶段名 → 语义色只走 PHASE_STATUS_TOKEN 一处（方案 v3 A-2）；认不出的阶段
// （旧服务端可能回别的词）给中性色，不替它编一个运行状态。
const phaseToken = computed(() =>
  props.room.phase ? PHASE_STATUS_TOKEN[props.room.phase] : undefined,
);
const accessible = computed(() => canOpenConversation(props.room));
const accessLabel = computed(() =>
  props.room.access && props.room.access !== 'joined'
    ? LEADER_ACCESS_LABELS[props.room.access]
    : undefined,
);

const fallbackPreview = computed(() => {
  if (props.room.agentRole === 'operations') return '资源管理与日常运维';
  if (props.room.agentRole === 'leader') return '任务协调 · 与 Leader 私聊';
  if (props.room.type === 'team') return '团队协作群聊';
  return props.room.type === 'project' ? '项目协作群聊' : '暂无消息';
});
const preview = computed(
  () =>
    accessLabel.value || props.room.lastMessagePreview || fallbackPreview.value,
);
const unreadLabel = computed(() =>
  props.room.unreadHighlightCount
    ? `${props.room.unreadHighlightCount} 条 @提醒 · ${props.room.unreadCount} 条未读`
    : `${props.room.unreadCount} 条未读`,
);
</script>

<template>
  <button
    type="button"
    :disabled="!accessible"
    :aria-current="props.isSelected ? 'page' : undefined"
    :title="accessLabel"
    class="room-list-item-tap w-full border text-left p-3 rounded-lg"
    :class="[
      INTERACTIVE_STATES_CLASS,
      props.isSelected
        ? 'bg-primary/5 border-primary/15'
        : 'border-transparent hover:bg-accent',
    ]"
    @click="handleClick"
  >
    <div class="flex items-center gap-2.5">
      <div class="relative">
        <component
          :is="typeIcon.icon"
          :class="typeIcon.class"
          aria-hidden="true"
        />
        <div
          v-if="phaseToken"
          class="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full"
          :class="statusDotClass(phaseToken)"
        ></div>
      </div>
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5">
          <p class="font-medium text-sm truncate">{{ props.room.name }}</p>
          <WorkerSessionDot
            v-if="isWorkerRoom && props.room.matrixUserId"
            :state="workerRoomState"
          />
          <WorkerSessionRunningDot v-if="isTeamRoom" :running="teamRunning" />
          <Badge
            v-if="!props.room.agentRole && props.room.phase"
            variant="outline"
            class="text-xs px-1 py-0 shrink-0"
            :class="phaseToken ? statusTextClass(phaseToken) : ''"
          >
            {{ props.room.phase }}
          </Badge>
        </div>
        <!-- Runtime badge on its own row (below the name) so long room
             names are never pushed off-screen by a second badge. -->
        <div class="flex items-center gap-1.5 mt-0.5 min-w-0">
          <Badge
            v-if="!props.room.agentRole && props.room.runtime"
            variant="outline"
            class="text-xs px-1 py-0 shrink-0"
            :title="props.room.runtime"
          >
            {{ RUNTIME_LABELS[props.room.runtime] || props.room.runtime }}
          </Badge>
          <p class="text-xs text-muted-foreground truncate min-w-0">
            {{ preview }}
          </p>
        </div>
        <TaskAttention
          v-if="props.room.agentRole"
          :counts="props.attention"
          :pending="props.attentionPending"
        />
      </div>
      <div class="flex shrink-0 flex-col items-end gap-1.5">
        <Badge
          v-if="pendingCount > 0 && !props.attention"
          variant="secondary"
          class="h-4 px-1.5 text-xs"
          :aria-label="`${pendingCount} 条待处理`"
          :title="`${pendingCount} 条待处理`"
        >
          {{ pendingCount }}
        </Badge>
        <span
          v-if="
            props.room.unreadCount !== undefined && props.room.unreadCount > 0
          "
          class="shrink-0 rounded-full"
          :class="
            props.room.unreadHighlightCount
              ? 'h-2.5 w-2.5 bg-red-500 ring-2 ring-red-500/30'
              : 'h-2 w-2 bg-red-500'
          "
          :aria-label="unreadLabel"
          :title="unreadLabel"
        ></span>
      </div>
    </div>
  </button>
</template>

<style scoped>
/* 原版 framer-motion 的 whileTap={{ scale: 0.99 }}：按下时轻微缩小。 */
.room-list-item-tap:active:not(:disabled) {
  transform: scale(0.99);
}
</style>
