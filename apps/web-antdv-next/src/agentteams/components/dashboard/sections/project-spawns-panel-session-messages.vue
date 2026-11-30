<script setup lang="ts">
// 单个子会话的懒加载消息流（原版 SpawnSessionMessages）。
import type { MessagesState } from './project-spawns-panel';

import { computed, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { getSpawnMessages } from '@/lib/agentteams-projects-api';
import { shortErrorMessage } from '@/lib/api-error';
import { classifySpawnError, spawnHasMoreCount } from '@/lib/spawns';
import { Loader2 } from '@lucide/vue';

import SpawnMessageRow from './project-spawns-panel-message-row.vue';

const props = defineProps<{
  projectId: string;
  sessionId: string;
}>();

const tick = ref(0);
const state = ref<MessagesState>({ kind: 'loading' });

watch(
  [() => props.projectId, () => props.sessionId, tick],
  (_value, _previous, onCleanup) => {
    const controller = new AbortController();
    state.value = { kind: 'loading' };
    getSpawnMessages(props.projectId, props.sessionId, {
      signal: controller.signal,
    })
      .then((data) => {
        state.value = { kind: 'ok', data };
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') {
          return;
        }
        const cls = classifySpawnError(error);
        if (cls === 'unsupported') {
          state.value = { kind: 'empty' };
        } else if (cls === 'forbidden') {
          state.value = { kind: 'forbidden' };
        } else {
          state.value = { kind: 'error', message: shortErrorMessage(error) };
        }
      });
    onCleanup(() => controller.abort());
  },
  { immediate: true },
);

const messages = computed(() =>
  state.value.kind === 'ok' ? state.value.data.messages : [],
);
const moreCount = computed(() =>
  state.value.kind === 'ok'
    ? spawnHasMoreCount(state.value.data.has_more, messages.value.length)
    : 0,
);
</script>

<template>
  <p
    v-if="state.kind === 'loading'"
    class="flex items-center gap-1.5 text-xs text-muted-foreground"
  >
    <Loader2 class="h-3 w-3 animate-spin" aria-hidden="true" /> 加载中…
  </p>
  <p v-else-if="state.kind === 'empty'" class="text-xs text-muted-foreground">
    暂无消息
  </p>
  <p
    v-else-if="state.kind === 'forbidden'"
    class="text-xs text-red-600 dark:text-red-400"
  >
    无权限查看
  </p>
  <div
    v-else-if="state.kind === 'error'"
    class="flex flex-wrap items-center gap-2"
  >
    <Button
      variant="outline"
      size="sm"
      class="min-h-11 text-xs"
      @click="tick += 1"
    >
      加载失败 · 重试
    </Button>
    <span
      v-if="state.message"
      class="min-w-0 break-words text-xs text-muted-foreground"
    >
      {{ state.message }}
    </span>
  </div>
  <p v-else-if="messages.length === 0" class="text-xs text-muted-foreground">
    暂无消息
  </p>
  <div v-else class="min-w-0 space-y-2">
    <ScrollArea class="max-h-72 w-full">
      <div class="space-y-2 pr-2">
        <SpawnMessageRow
          v-for="(message, i) in messages"
          :key="message.seq ?? `idx-${i}`"
          :message="message"
        />
      </div>
    </ScrollArea>
    <p v-if="moreCount > 0" class="text-xs text-muted-foreground">
      仅显示最近 {{ moreCount }} 条
    </p>
  </div>
</template>
