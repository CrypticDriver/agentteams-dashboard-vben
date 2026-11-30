<script setup lang="ts">
import { computed } from 'vue';

import { Avatar } from '@/components/ui/avatar';

import { senderPalette } from './MessageBubble';

const props = defineProps<{
  isMe: boolean;
  label: string;
  sender: string;
}>();

const palette = computed(() => senderPalette(props.sender));
</script>

<template>
  <Avatar class="h-[30px] w-[30px] shrink-0 rounded-[9px]">
    <div
      :class="`flex h-full w-full items-center justify-center rounded-[9px] border border-border text-xs font-semibold ${
        props.isMe ? 'bg-primary/15 text-primary' : palette.avatar
      }`"
      :title="props.label"
    >
      {{ props.label.slice(0, 2).toUpperCase() }}
    </div>
  </Avatar>
</template>
