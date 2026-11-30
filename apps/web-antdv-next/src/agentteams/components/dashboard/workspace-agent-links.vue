<script setup lang="ts">
import type { RoomInfo } from './sections/chat/room-info';

import { useRoomMetaStore } from '@/hooks/use-matrix';
import { openChatRoom } from '@/lib/open-chat-room';
import { Bot, ShieldCheck } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    activeSection: string;
    collapsed?: boolean;
    rooms?: RoomInfo[];
  }>(),
  { collapsed: false, rooms: () => [] },
);

const emit = defineEmits<{ navigate: [section: string] }>();

const activeRoomId = useRoomMetaStore((state) => state.activeRoomId);

function isOperations(room: RoomInfo): boolean {
  return room.agentRole === 'operations';
}

function labelOf(room: RoomInfo): string {
  return isOperations(room) ? '平台助手' : room.name;
}

function isSelected(room: RoomInfo): boolean {
  return props.activeSection === 'chat' && activeRoomId.value === room.id;
}

function open(room: RoomInfo) {
  emit('navigate', 'chat');
  openChatRoom(room.id);
}
</script>

<template>
  <div class="mb-5 px-2">
    <p
      v-if="!collapsed"
      class="mb-2 px-3 text-xs font-medium text-muted-foreground"
    >
      你的 Agent
    </p>
    <button
      v-for="room in rooms"
      :key="room.id"
      type="button"
      :title="labelOf(room)"
      :aria-label="`与${labelOf(room)}对话`"
      :aria-current="isSelected(room) ? 'page' : undefined"
      :class="`mb-1 flex min-h-12 w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary ${isSelected(room) ? 'bg-primary/10 text-primary' : 'text-foreground hover:bg-muted'}`"
      @click="open(room)"
    >
      <span
        :class="`flex size-8 shrink-0 items-center justify-center rounded-xl ${isSelected(room) ? 'bg-primary/15' : 'bg-primary/8 text-primary'}`"
      >
        <component
          :is="isOperations(room) ? ShieldCheck : Bot"
          class="size-4"
        />
      </span>
      <span v-if="!collapsed" class="min-w-0">
        <span class="block truncate text-sm font-medium">
          {{ labelOf(room) }}
        </span>
        <span class="mt-0.5 block truncate text-xs text-muted-foreground">
          {{ isOperations(room) ? '平台管理与运维' : 'Team Leader · 团队协作' }}
        </span>
      </span>
    </button>
    <p
      v-if="!collapsed && rooms.length === 0"
      class="px-3 py-3 text-xs leading-6 text-muted-foreground"
    >
      可用的助手将在这里显示
    </p>
  </div>
</template>
