<script setup lang="ts">
import { FolderOpen, Loader2 } from '@lucide/vue';

/** 未选中时的详情栏空态（右栏不得空白）。 */
const props = defineProps<{
  empty: boolean;
  loading: boolean;
  mode: 'empty-dir' | 'loading' | 'pick';
}>();
</script>

<template>
  <div
    v-if="props.loading"
    class="flex h-full items-center justify-center rounded-xl border bg-card p-3 text-xs text-muted-foreground"
  >
    <Loader2 class="mr-2 size-4 animate-spin" aria-hidden="true" /> 加载中…
  </div>
  <div
    v-else
    class="flex h-full flex-col items-center justify-center gap-2 rounded-xl border bg-card p-4 text-center"
  >
    <FolderOpen class="size-8 text-muted-foreground" aria-hidden="true" />
    <p class="text-sm font-medium">
      {{ props.empty ? '此目录为空' : '选择一个文件查看详情' }}
    </p>
    <p class="text-xs text-muted-foreground">
      {{
        props.mode === 'empty-dir'
          ? '使用上方工具条上传文件或新建文件夹'
          : '单击行设为焦点，Ctrl/Shift 或「多选」进入批量选择'
      }}
    </p>
  </div>
</template>
