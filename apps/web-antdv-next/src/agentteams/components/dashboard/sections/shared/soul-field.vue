<script setup lang="ts">
import { computed, ref } from 'vue';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Paperclip } from '@lucide/vue';

import { WORKER_SOUL_LINE_BUDGET } from './soul-field';

/**
 * SOUL 输入（对齐插件：多行 textarea + 📎 上传 .md/.txt 粘贴 + 行数预算提示）。
 * WorkerCreateDialog 与建队内联新建 Worker 共用。
 */
const props = withDefaults(
  defineProps<{
    placeholder?: string;
    rows?: number;
    value: string;
  }>(),
  { placeholder: 'Worker 人格描述（可选）', rows: 3 },
);

const emit = defineEmits<{ 'update:value': [soul: string] }>();

const fileRef = ref<HTMLInputElement | null>(null);
const fileError = ref<null | string>(null);

const lineCount = computed(() =>
  props.value ? props.value.split('\n').length : 0,
);

function handleFile(file: File) {
  if (!/\.(md|txt)$/i.test(file.name)) {
    fileError.value = '仅支持 .md / .txt 文件';
    return;
  }
  const reader = new FileReader();
  reader.addEventListener('load', () => {
    const text = typeof reader.result === 'string' ? reader.result : '';
    if (!text) {
      fileError.value = '文件读取为空，已忽略';
      return;
    }
    fileError.value = null;
    emit('update:value', text);
  });
  reader.addEventListener('error', () => {
    fileError.value = '文件读取失败，请手动粘贴';
  });
  // oxlint-disable-next-line unicorn/prefer-blob-reading-methods -- 与原版一致用 FileReader：读取失败走 error 事件给出固定文案
  reader.readAsText(file);
}

function onFileChange(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file) handleFile(file);
  input.value = '';
}
</script>

<template>
  <div class="space-y-1.5 min-w-0">
    <div class="flex items-center justify-between gap-2">
      <Textarea
        class="w-full min-w-0 resize-y"
        :value="props.value"
        :placeholder="props.placeholder"
        :rows="props.rows"
        @update:value="emit('update:value', $event)"
      />
    </div>
    <div class="flex items-center gap-2 flex-wrap">
      <input
        ref="fileRef"
        type="file"
        accept=".md,.txt"
        class="hidden"
        @change="onFileChange"
      />
      <Button
        type="button"
        variant="ghost"
        size="sm"
        class="h-6 px-1.5 text-xs text-muted-foreground"
        @click="fileRef?.click()"
      >
        <Paperclip class="h-3 w-3 mr-1" aria-hidden="true" />
        上传 SOUL 文件（.md/.txt）
      </Button>
      <span
        v-if="lineCount > WORKER_SOUL_LINE_BUDGET"
        class="text-xs text-amber-600 dark:text-amber-400"
      >
        SOUL 建议 ≤{{ WORKER_SOUL_LINE_BUDGET }} 行（当前 {{ lineCount }} 行）
      </span>
      <span v-if="fileError" class="text-xs text-red-600 dark:text-red-400">
        {{ fileError }}
      </span>
    </div>
  </div>
</template>
