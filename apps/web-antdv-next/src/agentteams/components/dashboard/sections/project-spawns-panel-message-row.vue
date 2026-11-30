<script setup lang="ts">
// 子会话消息流里的一行（原版 SpawnMessageRow）。
import type { SpawnMessage } from '@/lib/agentteams-projects-api';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { foldMessageContent } from '@/lib/spawns';

import { fmtSpawnTime } from './project-spawns-panel';

const props = defineProps<{ message: SpawnMessage }>();

const expanded = ref(false);
const fold = computed(() => foldMessageContent(props.message.content));
const role = computed(() => props.message.role || '?');
const when = computed(() => fmtSpawnTime(props.message.created_at));
</script>

<template>
  <div class="min-w-0 border-l-2 pl-2">
    <div class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
      <Badge
        variant="outline"
        :class="`text-xs ${
          role === 'user'
            ? 'border-amber-500/40 text-amber-700 dark:text-amber-400'
            : 'border-sky-500/40 text-sky-700 dark:text-sky-400'
        }`"
      >
        {{ role }}
      </Badge>
      <span v-if="message.name" class="text-xs font-medium">
        {{ message.name }}
      </span>
      <span v-if="when" class="text-xs text-muted-foreground">{{ when }}</span>
    </div>
    <div
      v-if="message.content"
      class="mt-0.5 whitespace-pre-wrap break-words text-xs leading-relaxed"
    >
      {{ expanded ? message.content : fold.text }}
    </div>
    <Button
      v-if="fold.folded"
      variant="link"
      size="sm"
      class="min-h-11 px-0 text-xs"
      @click="expanded = !expanded"
    >
      {{ expanded ? '收起' : '展开' }}
    </Button>
  </div>
</template>
