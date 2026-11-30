<script setup lang="ts">
// 千锻注入历史——GET /millforge/injections（留 50，最新在前）：时间/团队/
// build/整体成败/SOUL·新建逐项计数/core 技能状态；空态与失败重试。

import type { MillforgeInjectEntry } from '@/lib/agentteams-api';

import type { MillforgeCore } from './use-millforge-core';

import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { AlertCircle, Loader2, RefreshCw } from '@lucide/vue';

const props = defineProps<{
  core: MillforgeCore;
}>();

function formatTime(value: string): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('zh-CN');
}

function countOk(entries: MillforgeInjectEntry[] | undefined): string {
  const list = entries ?? [];
  return `${list.filter((entry) => entry.status === 'ok').length}/${list.length}`;
}

const CORE_LABELS: Record<string, string> = {
  ok: '成功',
  skipped: '跳过',
  partial: '部分失败',
  error: '失败',
};
</script>

<template>
  <div class="space-y-2">
    <div class="flex flex-wrap items-center gap-2">
      <span class="text-xs font-semibold text-muted-foreground">
        注入历史（最近 50 条）
      </span>
      <Button
        variant="outline"
        size="sm"
        class="h-7 text-xs"
        data-testid="millforge-history-refresh"
        :disabled="props.core.injLoading"
        @click="void props.core.loadInjections()"
      >
        <Loader2
          v-if="props.core.injLoading"
          class="size-3 animate-spin"
          aria-hidden="true"
        />
        <RefreshCw v-else class="size-3" aria-hidden="true" />
        刷新
      </Button>
    </div>

    <Alert v-if="props.core.injError" variant="destructive" class="py-2">
      <AlertCircle class="size-4" aria-hidden="true" />
      <AlertDescription class="flex flex-wrap items-center gap-2 text-xs">
        <span class="break-all">
          注入历史读取失败：{{ props.core.injError }}
        </span>
        <Button
          variant="outline"
          size="sm"
          class="h-7 text-xs"
          @click="void props.core.loadInjections()"
        >
          重试
        </Button>
      </AlertDescription>
    </Alert>

    <div
      v-if="!props.core.injError"
      class="max-h-[52vh] overflow-auto rounded-md border"
    >
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead class="h-8 text-xs">时间</TableHead>
            <TableHead class="h-8 text-xs">团队</TableHead>
            <TableHead class="h-8 text-xs">build</TableHead>
            <TableHead class="h-8 text-xs">整体</TableHead>
            <TableHead class="h-8 text-xs">SOUL</TableHead>
            <TableHead class="h-8 text-xs">新建</TableHead>
            <TableHead class="h-8 text-xs">core 技能</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow v-if="props.core.injections.length === 0">
            <TableCell colspan="7" class="text-xs text-muted-foreground">
              {{ props.core.injLoading ? '读取中…' : '暂无注入记录' }}
            </TableCell>
          </TableRow>
          <template v-else>
            <TableRow
              v-for="record in props.core.injections"
              :key="record.id || `${record.at}:${record.build_id}`"
            >
              <TableCell class="py-1 text-xs text-muted-foreground">
                {{ formatTime(record.at) }}
              </TableCell>
              <TableCell class="max-w-32 truncate py-1 text-xs">
                {{ record.team || '—' }}
              </TableCell>
              <TableCell class="py-1 font-mono text-xs">
                {{ String(record.build_id || '').slice(0, 10) }}…
              </TableCell>
              <TableCell class="py-1">
                <Badge
                  v-if="record.partial"
                  variant="outline"
                  class="text-xs text-amber-600 dark:text-amber-400"
                >
                  部分失败
                </Badge>
                <Badge
                  v-else
                  variant="outline"
                  class="text-xs text-emerald-600 dark:text-emerald-400"
                >
                  全部成功
                </Badge>
              </TableCell>
              <TableCell class="py-1 font-mono text-xs">
                {{ countOk(record.souls) }}
              </TableCell>
              <TableCell class="py-1 font-mono text-xs">
                {{ record.created?.length ? countOk(record.created) : '—' }}
              </TableCell>
              <TableCell class="py-1 text-xs">
                {{
                  CORE_LABELS[record.core_skill?.status] ??
                  record.core_skill?.status ??
                  '—'
                }}
              </TableCell>
            </TableRow>
          </template>
        </TableBody>
      </Table>
    </div>
  </div>
</template>
