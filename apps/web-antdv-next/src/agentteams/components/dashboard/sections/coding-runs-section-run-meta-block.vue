<script setup lang="ts">
// 原版 coding-runs-section.tsx 内的 `RunMetaBlock`：详情信封的结构化元数据。
import type { CodingRunDetail } from '@/lib/agentteams-api';

import { computed } from 'vue';

import {
  CODING_RUN_STATUS_META,
  formatBytes,
  formatCodingRunInstant,
} from '@/lib/coding-runs';

const props = defineProps<{ detail: CodingRunDetail }>();

const rows = computed(() => {
  const { meta, output } = props.detail;
  const list: { label: string; value: string }[] = [];
  if (meta.cli) list.push({ label: 'CLI', value: meta.cli });
  if (meta.worker) list.push({ label: 'Worker', value: meta.worker });
  if (meta.runner) list.push({ label: 'Runner', value: meta.runner });
  if (meta.status) {
    list.push({
      label: '状态',
      value: CODING_RUN_STATUS_META[meta.status].label,
    });
  }
  if (meta.exit_code !== undefined) {
    list.push({ label: '退出码', value: String(meta.exit_code) });
  }
  if (meta.timeout_secs !== undefined) {
    list.push({ label: '超时上限', value: `${meta.timeout_secs}s` });
  }
  if (meta.started_at) {
    list.push({
      label: '开始',
      value: formatCodingRunInstant(meta.started_at),
    });
  }
  if (meta.ended_at) {
    list.push({ label: '结束', value: formatCodingRunInstant(meta.ended_at) });
  }
  if (meta.log_bytes !== undefined) {
    list.push({ label: '日志大小', value: formatBytes(meta.log_bytes) });
  }
  if (output.status && !meta.status) {
    list.push({
      label: '状态',
      value: CODING_RUN_STATUS_META[output.status].label,
    });
  }
  return list;
});
</script>

<template>
  <p v-if="rows.length === 0" class="text-xs text-muted-foreground">
    该执行记录无结构化元数据（旧 run 或上游未记录）。
  </p>
  <dl v-else class="grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-3">
    <div v-for="row in rows" :key="row.label" class="flex gap-2">
      <dt class="text-muted-foreground">{{ row.label }}</dt>
      <dd class="font-mono">{{ row.value }}</dd>
    </div>
  </dl>
</template>
