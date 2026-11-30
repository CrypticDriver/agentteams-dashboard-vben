<script setup lang="ts">
import type { WorkerRuntime } from '@/lib/agentteams-api';

import { showQwenCodeBridge } from '@/lib/qwen-code-bridge';

import WorkerQwenCodeBridgeCardBody from './worker-qwen-code-bridge-card-body.vue';

const props = withDefaults(
  defineProps<{
    runtime?: WorkerRuntime;
    workerName: string;
  }>(),
  { runtime: undefined },
);

const emit = defineEmits<{
  /** 安装/更新成功后通知父级（抽屉刷新详情）。 */
  changed: [];
}>();
</script>

<template>
  <WorkerQwenCodeBridgeCardBody
    v-if="showQwenCodeBridge(props.runtime)"
    :worker-name="props.workerName"
    @changed="emit('changed')"
  />
</template>
