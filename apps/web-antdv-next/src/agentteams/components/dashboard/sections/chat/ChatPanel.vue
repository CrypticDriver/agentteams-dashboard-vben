<script setup lang="ts">
import type { ClassProp } from '@/components/ui/_shared/types';
import type { AssistantTaskFeed } from '@/hooks/use-assistant-task-feed';

import type { FunctionalComponent } from 'vue';

import type { MentionEntry } from './chat-composer';
import type { ChatContextPanel } from './ChatRoom';
import type { RoomInfo } from './room-info';

import { computed } from 'vue';

import ChatRoom from './ChatRoom.vue';
import AssistantTaskNote from './components/AssistantTaskNote.vue';
import RoomContextTabs from './components/RoomContextTabs.vue';
import ManagerModelGate from './manager-model-gate.vue';

import styles from './agent-conversation.module.css';

/**
 * 对外接口（对原版 `ChatPanelProps`）：
 * - `onContextPanelChange` 是事件 `contextPanelChange(panel)`；
 * - `onSendMessage` 保留函数 prop（原样透传给 ChatRoom，"传没传"改变发送路径）；
 * - 节点 prop `headerLeading` / `headerTitle` 是同名插槽；`className` → `class`。
 */
const props = withDefaults(
  defineProps<{
    canSend?: boolean;
    class?: ClassProp;
    contextPanel: ChatContextPanel;
    managerName?: string;
    onSendMessage?: (
      _content: string,
      _options?: { html?: boolean },
      _mentions?: MentionEntry[],
    ) => void;
    room: RoomInfo;
    /** Rooms used to scope human intervention tasks. */
    rooms?: RoomInfo[];
    taskFeed?: AssistantTaskFeed;
  }>(),
  {
    canSend: true,
    class: undefined,
    managerName: undefined,
    onSendMessage: undefined,
    rooms: undefined,
    taskFeed: undefined,
  },
);

const emit = defineEmits<{ contextPanelChange: [panel: ChatContextPanel] }>();

defineSlots<{
  headerLeading?: () => unknown;
  headerTitle?: () => unknown;
}>();

// 原版 `managerName ? <ManagerModelGate>{renderPanel}</ManagerModelGate> : renderPanel()`：
// 没有 Manager 时面板直接渲染（configured 恒为 true）。
const Ungated: FunctionalComponent = (_props, { slots }) =>
  slots.default?.({ configured: true });

const gate = computed(() =>
  props.managerName
    ? { component: ManagerModelGate, props: { name: props.managerName } }
    : { component: Ungated, props: {} },
);
const hasAssistantChrome = computed(
  () => !!props.room.agentRole || props.room.type === 'team',
);
</script>

<template>
  <component :is="gate.component" v-bind="gate.props">
    <template #default="{ configured }">
      <div
        class="flex h-full min-w-0"
        :class="[styles.conversation, props.class]"
      >
        <div class="flex-1 min-w-0">
          <ChatRoom
            :integrated-sidebar="hasAssistantChrome"
            :room-id="room.id"
            :room-name="
              room.agentRole === 'operations' ? '平台助手' : room.name
            "
            :agent-role="room.agentRole"
            :team="room.team"
            :default-worker-name="room.workerName"
            :worker-matrix-user-ids="room.workerMatrixUserIds"
            :room-phase="room.phase"
            :room-runtime="room.runtime"
            :topic="room.parentTeam ? `团队: ${room.parentTeam}` : undefined"
            :context-panel="contextPanel"
            :can-send="canSend && configured"
            :on-send-message="onSendMessage"
            class="h-full"
            @context-panel-change="(panel) => emit('contextPanelChange', panel)"
          >
            <template v-if="$slots.headerLeading" #headerLeading>
              <slot name="headerLeading"></slot>
            </template>
            <template v-if="$slots.headerTitle" #headerTitle>
              <slot name="headerTitle"></slot>
            </template>
            <template v-if="hasAssistantChrome" #headerActions>
              <AssistantTaskNote
                :key="room.id"
                :room="room"
                :rooms="rooms ?? [room]"
                :task-feed="taskFeed"
              />
            </template>
          </ChatRoom>
        </div>
        <div
          v-if="contextPanel === null && hasAssistantChrome"
          class="w-10 shrink-0 border-l border-border bg-muted/20"
        >
          <RoomContextTabs
            :active-tab="null"
            vertical
            :show-members="!room.agentRole"
            @tab-change="(tab) => emit('contextPanelChange', tab)"
          />
        </div>
      </div>
    </template>
  </component>
</template>
