<script setup lang="ts">
import type { RoomMember } from '@/hooks/use-matrix';
import type { WorkerSessionState } from '@/lib/worker-session-state';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import WorkerSessionCornerDot from '@/components/worker-session-dot-corner.vue';

/** 房间成员 body（无面板外框）：数据 = Matrix room members + Worker 心跳。 */
const props = defineProps<{
  roomMembers: RoomMember[];
  senderStatusMap: Record<string, WorkerSessionState>;
}>();

function memberColor(member: RoomMember): string {
  return member.userId.split(':').pop() === 'agentteams.io'
    ? 'text-emerald-600'
    : 'text-muted-foreground';
}

function localPart(member: RoomMember): string {
  return (member.userId.split(':')[0] ?? '').slice(1);
}

function copyUserId(member: RoomMember) {
  void navigator.clipboard.writeText(member.userId);
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <p
      class="shrink-0 px-3 py-2 text-xs font-semibold tracking-wide text-muted-foreground"
    >
      成员 ({{ props.roomMembers.length }})
    </p>
    <div class="flex-1 space-y-0.5 overflow-y-auto custom-scrollbar p-2 pt-0">
      <div
        v-for="member in props.roomMembers"
        :key="member.userId"
        class="flex cursor-pointer items-center gap-2 rounded px-2 py-1.5 hover:bg-accent"
        title="点击复制用户ID"
        @click="copyUserId(member)"
      >
        <span class="relative inline-flex shrink-0">
          <Avatar class="h-6 w-6 shrink-0">
            <AvatarFallback :class="`text-xs ${memberColor(member)}`">
              {{ member.displayName.slice(0, 2).toUpperCase() }}
            </AvatarFallback>
          </Avatar>
          <WorkerSessionCornerDot
            v-if="props.senderStatusMap[member.userId]"
            :state="props.senderStatusMap[member.userId] ?? 'idle'"
            ring-class-name="ring-card"
          />
        </span>
        <div class="min-w-0 flex-1">
          <p class="truncate text-xs font-medium">{{ member.displayName }}</p>
          <p class="truncate font-mono text-xs text-muted-foreground">
            {{ localPart(member) }}
          </p>
        </div>
      </div>
    </div>
  </div>
</template>
