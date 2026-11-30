<script setup lang="ts">
import type { RankedSearch, SearchPageState } from '@/lib/files-search';
import type { HumanFileEntry } from '@/lib/human-files-api';

import type { SearchRowActions } from './file-search-results';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { resultRelPath, SEARCH_RESULT_CAP } from '@/lib/files-search';

import SearchResultRow from './file-search-results-row.vue';

/** 全局搜索结果区：加载 / 失败 / 空态 / 结果列表 / 200 上限 / 分页提示。 */
const props = defineProps<{
  actions: SearchRowActions;
  /** 非降级错误文案（降级 = 全局搜索不可用，由页面外层提示）。 */
  error: string;
  loadingMore: boolean;
  page: SearchPageState;
  /** 去抖 / 首次请求在途（含「已生效但首屏未回」）。 */
  pending: boolean;
  ranked: RankedSearch;
  selectedPath: null | string;
}>();

const emit = defineEmits<{
  activate: [entry: HumanFileEntry];
  loadMore: [];
}>();

const empty = computed(
  () => !props.pending && props.error === '' && props.ranked.matched === 0,
);

const rows = computed(() =>
  props.ranked.results.map((entry) => ({ entry, path: resultRelPath(entry) })),
);
</script>

<template>
  <div class="min-w-0" data-testid="files-search-results">
    <p
      v-if="props.pending"
      class="py-8 text-center text-xs text-muted-foreground"
      role="status"
    >
      搜索中…
    </p>
    <div
      v-if="!props.pending && props.error !== ''"
      role="alert"
      class="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-xs text-destructive"
    >
      搜索失败：{{ props.error }}
    </div>
    <div
      v-if="empty"
      class="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground"
    >
      没有匹配的文件或文件夹
    </div>
    <ul v-if="rows.length > 0" class="divide-y divide-border/50" role="list">
      <SearchResultRow
        v-for="row in rows"
        :key="row.path"
        :entry="row.entry"
        :selected="props.selectedPath === row.path"
        :actions="props.actions"
        @activate="emit('activate', $event)"
      />
    </ul>
    <p
      v-if="props.ranked.capped"
      class="px-2 pt-2 text-xs text-muted-foreground"
    >
      仅显示前 {{ SEARCH_RESULT_CAP }} 条，继续输入缩小范围
    </p>
    <div
      v-if="props.page.hasMore"
      class="flex flex-wrap items-center gap-2 px-2 pt-2"
    >
      <Badge variant="outline" class="text-xs">
        结果基于前 {{ props.page.loaded }} 项
      </Badge>
      <Button
        variant="outline"
        size="sm"
        class="min-h-11 sm:min-h-9"
        :disabled="props.loadingMore"
        @click="emit('loadMore')"
      >
        {{ props.loadingMore ? '加载中…' : '加载更多' }}
      </Button>
    </div>
  </div>
</template>
