<script setup lang="ts">
import type { HumanFileEntry } from '@/lib/human-files-api';

import type { EntryActions } from './file-views';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  Download,
  FileText,
  FolderOpen,
  Info,
  MoreHorizontal,
  Pencil,
  Trash2,
} from '@lucide/vue';

const props = defineProps<{
  actions: EntryActions;
  entry: HumanFileEntry;
}>();
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger>
      <Button
        variant="ghost"
        size="icon"
        class="size-11 sm:size-9"
        :aria-label="`更多操作 ${props.entry.name}`"
        @click="$event.stopPropagation()"
      >
        <MoreHorizontal class="size-4" aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" @click="$event.stopPropagation()">
      <DropdownMenuItem @select="props.actions.onDetails(props.entry)">
        <Info class="size-4" aria-hidden="true" /> 详情
      </DropdownMenuItem>
      <DropdownMenuItem
        v-if="props.entry.type === 'file'"
        @select="props.actions.onDownload(props.entry)"
      >
        <Download class="size-4" aria-hidden="true" /> 下载
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem @select="props.actions.onRename(props.entry)">
        <Pencil class="size-4" aria-hidden="true" /> 重命名
      </DropdownMenuItem>
      <DropdownMenuItem @select="props.actions.onMove(props.entry)">
        <FolderOpen class="size-4" aria-hidden="true" /> 移动
      </DropdownMenuItem>
      <DropdownMenuItem
        v-if="
          props.entry.type === 'file' && props.actions.editable(props.entry)
        "
        @select="props.actions.onEdit(props.entry)"
      >
        <FileText class="size-4" aria-hidden="true" /> 编辑
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        class="text-destructive focus:text-destructive"
        :disabled="props.entry.type === 'directory'"
        @select="props.actions.onDelete(props.entry)"
      >
        <Trash2 class="size-4" aria-hidden="true" />
        {{ props.entry.type === 'directory' ? '暂不支持删除文件夹' : '删除' }}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
