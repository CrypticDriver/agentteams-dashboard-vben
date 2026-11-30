<script setup lang="ts">
import type { ConversationAttention } from './conversation-switcher';
import type { RoomInfo } from './room-info';

import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ChevronDown } from '@lucide/vue';

import {
  canOpenConversation,
  conversationSections,
  LEADER_ACCESS_LABELS,
} from './agent-conversations';
import TaskAttention from './conversation-switcher-task-attention.vue';

interface Choice {
  id: string;
  name: string;
  room: RoomInfo;
  target: RoomInfo | undefined;
}

const props = defineProps<{
  attention: Record<string, ConversationAttention>;
  pending?: string;
  /** 不传时等于 `rooms`。 */
  relatedRooms?: RoomInfo[];
  rooms: RoomInfo[];
  selectedRoomId: null | string;
}>();

const emit = defineEmits<{ selectRoom: [id: string] }>();

const sections = computed(() => conversationSections(props.rooms));

function leadRoomOf(team: { rooms: RoomInfo[] }): RoomInfo | undefined {
  return (
    team.rooms.find((room) => room.agentRole === 'leader') ?? team.rooms[0]
  );
}

function teamRoleLabel(room: RoomInfo): string {
  if (!room.teamRole) return '';
  return ` · ${room.teamRole === 'admin' ? '管理员' : '成员'}`;
}

const choices = computed<Choice[]>(() => [
  ...sections.value.operations.map((room) => ({
    id: room.id,
    name: room.name,
    target: room,
    room,
  })),
  ...sections.value.teams.flatMap((team) => {
    const room = leadRoomOf(team);
    if (!room) return [];
    return [
      {
        id: team.id,
        name: `${team.name}${teamRoleLabel(room)}`,
        room,
        target: team.rooms.find((item) => canOpenConversation(item)),
      },
    ];
  }),
]);
const selected = computed(() =>
  props.rooms.find((room) => room.id === props.selectedRoomId),
);
const currentTeam = computed(() =>
  conversationSections(props.relatedRooms ?? props.rooms).teams.find(
    (team) => team.id === selected.value?.parentTeam,
  ),
);
const relatedRoom = computed(() =>
  currentTeam.value?.rooms.find((room) =>
    selected.value?.type === 'team'
      ? room.agentRole === 'leader' && canOpenConversation(room)
      : room.type === 'team',
  ),
);
const current = computed(() =>
  choices.value.find(
    (choice) =>
      choice.id === selected.value?.parentTeam ||
      choice.id === selected.value?.id,
  ),
);
const label = computed(() => {
  if (current.value) {
    return `${current.value.name}${selected.value?.type === 'team' ? ' · 团队协作' : ''}`;
  }
  return selected.value ? selected.value.name : '选择团队';
});
const otherAttention = computed(() => {
  if (props.pending) return 0;
  let total = 0;
  for (const team of sections.value.teams) {
    if (team.id === current.value?.id) continue;
    const room = leadRoomOf(team);
    const counts = room ? props.attention[room.id] : undefined;
    if (counts) total += counts.confirmation + counts.review + counts.failed;
  }
  return total;
});
const only = computed(() => choices.value[0]);
const onlyAccessLabel = computed(() => {
  const choice = only.value;
  if (!choice || choice.target) return undefined;
  const access = choice.room.access;
  return access && access !== 'joined'
    ? LEADER_ACCESS_LABELS[access]
    : undefined;
});

function blockedLabel(choice: Choice): string | undefined {
  const access = choice.room.access;
  return !choice.target && access && access !== 'joined'
    ? LEADER_ACCESS_LABELS[access]
    : undefined;
}

function pick(id: string) {
  const choice = choices.value.find((item) => item.id === id);
  if (choice?.target) emit('selectRoom', choice.target.id);
}
</script>

<template>
  <div class="flex min-w-0 items-center gap-2">
    <div v-if="choices.length <= 1" class="min-w-0 flex-1">
      <p class="truncate text-sm font-medium">
        {{ selected ? label : (only?.name ?? label) }}
      </p>
      <p v-if="onlyAccessLabel" class="truncate text-xs text-muted-foreground">
        {{ onlyAccessLabel }}
      </p>
    </div>
    <DropdownMenu v-else>
      <DropdownMenuTrigger>
        <Button
          variant="ghost"
          size="sm"
          class="h-9 min-w-0 max-w-full gap-2 px-2"
          :aria-label="`切换团队，当前：${label}`"
        >
          <span class="truncate text-sm">{{ label }}</span>
          <span
            v-if="otherAttention > 0"
            class="shrink-0 rounded-full bg-status-waiting/10 px-1.5 text-xs text-status-waiting"
            :aria-label="`其他团队 ${otherAttention} 项待处理`"
            :title="`其他团队有 ${otherAttention} 项待确认、待验收或失败事项`"
          >
            {{ otherAttention }}
          </span>
          <ChevronDown
            class="size-4 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        class="max-h-[70dvh] w-72 max-w-[90vw] overflow-y-auto"
      >
        <DropdownMenuLabel>选择工作范围</DropdownMenuLabel>
        <DropdownMenuRadioGroup :value="current?.id ?? ''" @update:value="pick">
          <DropdownMenuRadioItem
            v-for="choice in choices"
            :key="choice.id"
            :value="choice.id"
            :disabled="!choice.target"
            class="items-start py-3"
          >
            <span class="min-w-0 space-y-1">
              <span class="block truncate text-sm font-medium">
                {{ choice.name }}
              </span>
              <span
                v-if="blockedLabel(choice)"
                class="block text-xs text-muted-foreground"
              >
                {{ blockedLabel(choice) }}
              </span>
              <TaskAttention
                v-else
                :counts="props.attention[choice.room.id]"
                :pending="props.pending"
              />
            </span>
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
    <Button
      v-if="relatedRoom"
      variant="outline"
      size="sm"
      class="shrink-0"
      @click="emit('selectRoom', relatedRoom.id)"
    >
      {{ relatedRoom.type === 'team' ? '团队协作' : '团队助手' }}
    </Button>
  </div>
</template>
