<script setup lang="ts">
import { computed } from 'vue';

import { useWorkers } from '@/hooks/use-agentteams-workers';
import { openChatRoom } from '@/lib/open-chat-room';

/** 责任 Agent 徽标（F1.5）：已知该 Agent 的房间时一步直达其会话。 */
const props = defineProps<{ name: string }>();

const { data: workers } = useWorkers();
const roomId = computed(
  () => workers.value?.find((w) => w.name === props.name)?.roomID,
);
</script>

<template>
  <span v-if="!roomId" class="shrink-0 text-muted-foreground">@{{ name }}</span>
  <button
    v-else
    type="button"
    :title="`打开 ${name} 的会话`"
    class="shrink-0 text-muted-foreground hover:text-violet-600 dark:hover:text-violet-400 transition-colors"
    @click="openChatRoom(roomId)"
  >
    @{{ name }}
  </button>
</template>
