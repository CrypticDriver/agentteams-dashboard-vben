<script setup lang="ts">
import type { WorkerUploadResult } from './worker-upload-dialog';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Check } from '@lucide/vue';

const props = defineProps<{
  isUploading: boolean;
  open: boolean;
  result: null | WorkerUploadResult;
}>();

const emit = defineEmits<{
  fileChange: [file: File | null];
  'update:open': [open: boolean];
}>();

function onFile(event: Event) {
  emit('fileChange', (event.target as HTMLInputElement).files?.[0] ?? null);
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent class="sm:max-w-md max-w-[95vw]">
      <DialogHeader>
        <DialogTitle>上传技能包</DialogTitle>
      </DialogHeader>
      <div class="py-4 space-y-4">
        <div>
          <Label class="block mb-2">选择文件</Label>
          <Input
            type="file"
            accept=".zip"
            :disabled="props.isUploading"
            @change="onFile"
          />
          <p class="text-xs text-muted-foreground mt-1">
            须包含 SKILL.md（含 name / description 字段）
          </p>
        </div>

        <p v-if="props.isUploading" class="text-sm text-muted-foreground">
          上传中...
        </p>

        <div
          v-if="props.result"
          class="flex items-start gap-2 rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300"
        >
          <Check class="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <p class="font-medium">{{ props.result.skillName }}</p>
            <p class="text-xs opacity-80">{{ props.result.description }}</p>
            <p class="text-xs opacity-75 mt-1">
              {{ props.result.filesCount }} 个文件已上传
            </p>
            <p v-if="props.result.note" class="text-xs opacity-75 mt-1">
              {{ props.result.note }}
            </p>
          </div>
        </div>

        <div
          v-if="!props.isUploading && !props.result"
          class="rounded-md border border-dashed border-border p-4 text-center"
        >
          <p class="text-xs text-muted-foreground">
            技能包将直接写入 MinIO 存储，可在「技能」页面查看
          </p>
        </div>
      </div>
      <DialogFooter>
        <Button variant="outline" @click="emit('update:open', false)">
          关闭
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
