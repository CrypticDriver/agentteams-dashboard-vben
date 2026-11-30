<script setup lang="ts">
// 注入结果表的「状态」单元格（原版 millforge-inject-panel.tsx 内部的 StatusCell）。

import type { MillforgeInjectEntry } from '@/lib/agentteams-api';

import { CheckCircle2, MinusCircle, XCircle } from '@lucide/vue';

const props = defineProps<{
  entry: MillforgeInjectEntry;
}>();
</script>

<template>
  <span
    v-if="props.entry.status === 'unchanged'"
    class="inline-flex items-center gap-1 text-muted-foreground"
  >
    <MinusCircle class="size-3" aria-hidden="true" />
    无变化（已跳过）
  </span>
  <span
    v-else-if="props.entry.status === 'ok'"
    class="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400"
  >
    <CheckCircle2 class="size-3" aria-hidden="true" />
    成功{{ props.entry.verified ? '（读回验证）' : '' }}
  </span>
  <span v-else class="inline-flex items-center gap-1 text-destructive">
    <XCircle class="size-3" aria-hidden="true" />
    失败
  </span>
</template>
