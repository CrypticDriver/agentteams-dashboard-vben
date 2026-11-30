<script setup lang="ts">
import type { HumanFileEntry } from '@/lib/human-files-api';

import type { SearchRowActions } from './file-search-results';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { searchEntryName } from '@/lib/files-search';
import {
  Download,
  FolderOpen,
  Info,
  MoreHorizontal,
  Trash2,
} from '@lucide/vue';

const props = defineProps<{
  actions: SearchRowActions;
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
        :aria-label="`更多操作 ${searchEntryName(props.entry)}`"
        @click="$event.stopPropagation()"
      >
        <MoreHorizontal class="size-4" aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" @click="$event.stopPropagation()">
      <DropdownMenuItem
        v-if="props.entry.type === 'directory'"
        @select="props.actions.onEnter(props.entry)"
      >
        <FolderOpen class="size-4" aria-hidden="true" /> 进入
      </DropdownMenuItem>
      <DropdownMenuItem @select="props.actions.onDetails(props.entry)">
        <Info class="size-4" aria-hidden="true" /> 详情
      </DropdownMenuItem>
      <template v-if="props.entry.type !== 'directory'">
        <DropdownMenuItem @select="props.actions.onDownload(props.entry)">
          <Download class="size-4" aria-hidden="true" /> 下载
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          class="text-destructive focus:text-destructive"
          @select="props.actions.onDelete(props.entry)"
        >
          <Trash2 class="size-4" aria-hidden="true" /> 删除
        </DropdownMenuItem>
      </template>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
