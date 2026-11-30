<script setup lang="ts">
import type { RoomMember } from '@/hooks/use-matrix';

import type { RoomInfo } from './room-info';

import { computed } from 'vue';

import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Bot, Crown, Hash, Users } from '@lucide/vue';

interface TeamOverview {
  managers: RoomInfo[];
  team: RoomInfo;
  workers: RoomInfo[];
}

const props = withDefaults(
  defineProps<{
    members?: RoomMember[];
    rooms: RoomInfo[];
    selectedRoomId?: null | string;
  }>(),
  { members: () => [], selectedRoomId: undefined },
);

const topology = computed<{
  currentRoom: null | RoomInfo;
  overview?: TeamOverview[];
  relatedRooms: RoomInfo[];
  teamMembers: RoomMember[];
}>(() => {
  if (props.selectedRoomId) {
    const selectedRoom = props.rooms.find((r) => r.id === props.selectedRoomId);
    if (selectedRoom) {
      return {
        currentRoom: selectedRoom,
        relatedRooms: props.rooms.filter(
          (r) =>
            r.parentTeam === selectedRoom.parentTeam &&
            r.id !== props.selectedRoomId,
        ),
        teamMembers: props.members,
      };
    }
  }

  const teamRooms = props.rooms.filter((r) => r.type === 'team');
  const workerRooms = props.rooms.filter((r) => r.type === 'worker');
  const managerRooms = props.rooms.filter((r) => r.type === 'manager');

  return {
    currentRoom: null,
    relatedRooms: [],
    teamMembers: [],
    overview: teamRooms.map((teamRoom) => ({
      team: teamRoom,
      workers: workerRooms.filter((w) => w.parentTeam === teamRoom.parentTeam),
      managers: managerRooms.filter(
        (m) => m.parentTeam === teamRoom.parentTeam,
      ),
    })),
  };
});
</script>

<template>
  <!-- Show current room context -->
  <div v-if="topology.currentRoom" class="space-y-3">
    <h3 class="text-sm font-semibold flex items-center gap-2">
      <Hash class="w-4 h-4 text-emerald-500" aria-hidden="true" />
      当前房间
    </h3>
    <Card class="glass-card">
      <CardContent class="p-3">
        <div class="flex items-center gap-2 mb-2">
          <Hash class="w-3 h-3 text-emerald-500" aria-hidden="true" />
          <span class="font-medium text-xs truncate">
            {{ topology.currentRoom.name }}
          </span>
          <Badge variant="outline" class="text-xs ml-auto">
            {{ topology.currentRoom.type }}
          </Badge>
        </div>
        <div
          class="flex items-center gap-1 mt-2 text-xs text-muted-foreground font-mono truncate"
        >
          <span>{{ topology.currentRoom.id }}</span>
        </div>
        <div
          v-if="topology.currentRoom.parentTeam"
          class="flex items-center gap-1 mt-1 text-xs"
        >
          <Users class="w-3 h-3 text-muted-foreground" aria-hidden="true" />
          <span>团队: {{ topology.currentRoom.parentTeam }}</span>
        </div>
        <div v-if="topology.teamMembers.length > 0" class="mt-2 pt-2 border-t">
          <p class="text-xs text-muted-foreground mb-1">
            当前成员 ({{ topology.teamMembers.length }})
          </p>
          <div class="space-y-1">
            <div
              v-for="m in topology.teamMembers"
              :key="m.userId"
              class="flex items-center gap-1.5"
            >
              <Avatar class="w-5 h-5">
                <AvatarFallback class="text-xs bg-muted text-muted-foreground">
                  {{ m.displayName.slice(0, 2).toUpperCase() }}
                </AvatarFallback>
              </Avatar>
              <span class="text-xs truncate flex-1">{{ m.displayName }}</span>
            </div>
          </div>
        </div>
        <div v-if="topology.relatedRooms.length > 0" class="mt-2 pt-2 border-t">
          <p class="text-xs text-muted-foreground mb-1">同团队房间</p>
          <div class="space-y-1">
            <div
              v-for="r in topology.relatedRooms.slice(0, 3)"
              :key="r.id"
              class="flex items-center gap-1 text-xs"
            >
              <Hash class="w-3 h-3 text-muted-foreground" aria-hidden="true" />
              <span class="truncate">{{ r.name }}</span>
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  </div>

  <!-- Show overview -->
  <div
    v-else-if="topology.overview && topology.overview.length > 0"
    class="space-y-3"
  >
    <h3 class="text-sm font-semibold flex items-center gap-2">
      <Users class="w-4 h-4 text-emerald-500" aria-hidden="true" />
      房间拓扑
    </h3>
    <Card
      v-for="entry in topology.overview"
      :key="entry.team.id"
      class="glass-card"
    >
      <CardContent class="p-3">
        <div class="flex items-center gap-2 mb-2">
          <Users class="w-3 h-3 text-emerald-500" aria-hidden="true" />
          <span class="font-medium text-xs">{{ entry.team.parentTeam }}</span>
          <Badge variant="outline" class="text-xs ml-auto">
            {{ entry.workers.length + entry.managers.length }}
          </Badge>
        </div>
        <div class="space-y-1.5 ml-5">
          <div
            v-for="mgr in entry.managers"
            :key="mgr.id"
            class="flex items-center gap-1.5 text-xs"
          >
            <Crown class="w-3 h-3 text-violet-500" aria-hidden="true" />
            <span class="font-medium">{{ mgr.name }}</span>
            <span class="text-muted-foreground">↔</span>
            <span class="text-muted-foreground">团队</span>
          </div>
          <div
            v-for="wr in entry.workers"
            :key="wr.id"
            class="flex items-center gap-1.5 text-xs"
          >
            <Bot class="w-3 h-3 text-emerald-500" aria-hidden="true" />
            <span class="font-medium">{{ wr.name }}</span>
            <span class="text-muted-foreground">↔</span>
            <span class="text-muted-foreground">团队</span>
          </div>
          <p
            v-if="entry.workers.length === 0 && entry.managers.length === 0"
            class="text-xs text-muted-foreground"
          >
            暂无成员
          </p>
        </div>
      </CardContent>
    </Card>
  </div>
</template>
