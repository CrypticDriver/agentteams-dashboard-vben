<script setup lang="ts">
// 行内「拉起就绪」——L1-only，phase 非 Running/Ready 才显（B4）。
// 独立子组件：mutation 钩子只在该按钮挂载时才跑（老控制器 404 → 隐藏，
// 失败回落的 toast 由 useEnsureReadyWorker 统一发）。
import { ref } from 'vue';

import { useEnsureReadyWorker } from '@/hooks/use-agentteams-mutations';
import { isUnsupportedEndpointError } from '@/lib/api-error';
import { Loader2, Play } from '@lucide/vue';

const props = defineProps<{
  workerName: string;
}>();

const ensureReady = useEnsureReadyWorker();
const pending = ref(false);
const unsupported = ref(false);

function handleClick() {
  pending.value = true;
  ensureReady.mutate(props.workerName, {
    onError: (err) => {
      if (isUnsupportedEndpointError(err)) unsupported.value = true;
    },
    onSettled: () => {
      pending.value = false;
    },
  });
}
</script>

<template>
  <button
    v-if="!unsupported"
    type="button"
    title="拉起就绪"
    aria-label="拉起就绪"
    :disabled="pending"
    class="ml-1 inline-flex size-8 shrink-0 items-center justify-center rounded-md border bg-background text-muted-foreground transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50"
    @click.stop="handleClick"
  >
    <Loader2 v-if="pending" class="size-3 animate-spin" aria-hidden="true" />
    <Play v-else class="size-3" aria-hidden="true" />
  </button>
</template>
