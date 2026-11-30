<script setup lang="ts">
import type { UploadItem, UploadProgress } from '@/lib/files-model';

import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { fmtBytes } from '@/lib/files-model';
import { cn } from '@/lib/utils';
import { CheckCircle2, Loader2, RotateCcw, X, XCircle } from '@lucide/vue';

const props = defineProps<{
  items: UploadItem[];
  progress: UploadProgress;
}>();

const emit = defineEmits<{
  cancel: [id: string];
  dismiss: [];
  retry: [id: string];
}>();
</script>

<template>
  <div
    v-if="props.items.length > 0"
    class="rounded-xl border bg-card p-3"
    data-testid="upload-queue"
  >
    <div class="flex items-center justify-between gap-2">
      <p class="text-xs font-medium">
        上传队列 {{ props.progress.finished }}/{{ props.progress.total
        }}<span v-if="props.progress.failed > 0" class="ml-2 text-destructive">
          失败 {{ props.progress.failed }}
        </span>
      </p>
      <Button
        variant="ghost"
        size="sm"
        class="min-h-11 sm:min-h-8"
        aria-label="收起上传队列"
        @click="emit('dismiss')"
      >
        <X class="size-3.5" aria-hidden="true" /> 收起
      </Button>
    </div>
    <Progress
      :value="props.progress.percent"
      class="mt-2 h-1.5"
      aria-label="上传总进度"
    />
    <ul class="mt-2 max-h-40 space-y-1 overflow-y-auto">
      <li
        v-for="item in props.items"
        :key="item.id"
        class="flex min-h-11 items-center gap-2 text-xs"
      >
        <span class="shrink-0">
          <CheckCircle2
            v-if="item.status === 'success'"
            class="size-4 text-status-done"
            aria-label="成功"
          />
          <XCircle
            v-else-if="item.status === 'failed'"
            class="size-4 text-destructive"
            aria-label="失败"
          />
          <Loader2
            v-else-if="item.status === 'uploading'"
            class="size-4 animate-spin"
            aria-label="上传中"
          />
          <span
            v-else
            class="block size-4 rounded-full border"
            aria-label="等待"
          ></span>
        </span>
        <span class="min-w-0 flex-1">
          <span class="block truncate" :title="item.path">
            {{ item.name }}
          </span>
          <span class="block truncate text-xs text-muted-foreground">
            {{ fmtBytes(item.size)
            }}{{
              item.status === 'failed' && item.error ? ` · ${item.error}` : ''
            }}
          </span>
        </span>
        <Button
          v-if="item.status === 'failed'"
          variant="ghost"
          size="sm"
          class="min-h-11 sm:min-h-8"
          @click="emit('retry', item.id)"
        >
          <RotateCcw class="size-3.5" aria-hidden="true" /> 重试
        </Button>
        <Button
          v-else-if="item.status !== 'success'"
          variant="ghost"
          size="sm"
          :class="cn('min-h-11 text-muted-foreground sm:min-h-8')"
          :aria-label="`取消 ${item.name}`"
          @click="emit('cancel', item.id)"
        >
          取消
        </Button>
      </li>
    </ul>
  </div>
</template>
