<script setup lang="ts">
import { computed } from 'vue';

import { formatMessageTime } from './MessageBubble';

const props = defineProps<{ timestamp: number }>();

const time = computed(() => formatMessageTime(props.timestamp));
</script>

<template>
  <span class="text-xs text-muted-foreground/60 select-none">
    {{ time }}
  </span>
</template>
