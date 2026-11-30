<script setup lang="ts">
import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';

const props = defineProps<{
  room: string;
}>();

const display = computed(() =>
  props.room.length > 20
    ? `${props.room.slice(0, 10)}...${props.room.slice(-4)}`
    : props.room,
);
</script>

<template>
  <Badge variant="secondary" class="text-xs font-mono">
    {{ display }}
  </Badge>
</template>
