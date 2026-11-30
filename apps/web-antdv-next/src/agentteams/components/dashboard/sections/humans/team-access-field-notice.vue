<script setup lang="ts">
import type { TeamCandidateSource } from './team-access-field';

import { Button } from '@/components/ui/button';
import { RefreshCw } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    retryLabel?: string;
    source: TeamCandidateSource;
  }>(),
  { retryLabel: '重试加载团队' },
);
</script>

<template>
  <div
    v-if="props.source.isError"
    role="alert"
    class="flex flex-wrap items-center gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive"
  >
    <span class="min-w-0 flex-1 break-words">
      团队列表加载失败{{
        props.source.errorMessage ? `：${props.source.errorMessage}` : ''
      }}；已有团队保留不动，暂不能新增或校验团队。
    </span>
    <Button
      v-if="props.source.onRetry"
      type="button"
      variant="outline"
      size="sm"
      class="min-h-11 shrink-0"
      @click="props.source.onRetry()"
    >
      <RefreshCw class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
      {{ props.retryLabel }}
    </Button>
  </div>
  <p
    v-else-if="props.source.isLoading"
    role="status"
    class="text-xs text-muted-foreground"
  >
    团队列表加载中…
  </p>
</template>
