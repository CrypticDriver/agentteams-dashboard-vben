<script setup lang="ts">
import { computed } from 'vue';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Zap } from '@lucide/vue';

import StreamingCardToolCall from './streaming-card-tool-call.vue';

const props = defineProps<{ payload: Record<string, unknown> }>();

// Detect tool_call type and render specialized card
const isToolCall = computed(
  () => props.payload.type === 'tool_call' || Boolean(props.payload.tool_name),
);
const title = computed(() =>
  typeof props.payload.title === 'string' ? props.payload.title : '卡片',
);
const content = computed(() =>
  typeof props.payload.content === 'string'
    ? props.payload.content
    : JSON.stringify(props.payload, null, 2),
);
const actions = computed(() =>
  Array.isArray(props.payload.actions)
    ? (props.payload.actions as { label: string; url?: string }[])
    : [],
);
</script>

<template>
  <StreamingCardToolCall v-if="isToolCall" :payload="props.payload" />
  <Card v-else class="my-2 border-l-4 border-l-emerald-500">
    <CardHeader class="py-2">
      <CardTitle class="text-sm flex items-center gap-2">
        <Zap class="w-3.5 h-3.5 text-emerald-500" aria-hidden="true" />
        {{ title }}
      </CardTitle>
    </CardHeader>
    <CardContent class="py-2">
      <pre class="text-xs whitespace-pre-wrap font-mono">{{ content }}</pre>
      <div v-if="actions.length > 0" class="flex gap-2 mt-2">
        <a
          v-for="(action, idx) in actions"
          :key="idx"
          :href="action.url || '#'"
          target="_blank"
          rel="noopener noreferrer"
          class="text-xs text-emerald-600 hover:underline"
        >
          {{ action.label }}
        </a>
      </div>
    </CardContent>
  </Card>
</template>
