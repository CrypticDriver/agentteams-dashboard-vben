<script setup lang="ts">
import type { WorkerResponse } from '@/lib/agentteams-api';

import { computed, ref } from 'vue';

import { Button } from '@/components/ui/button';
import { useUpdateWorker } from '@/hooks/use-agentteams-mutations';

import WorkerEnvEditor from './worker-env-editor.vue';
import WorkerGatewayProbe from './worker-gateway-probe.vue';

const props = defineProps<{
  worker: WorkerResponse;
}>();

const emit = defineEmits<{
  saved: [];
}>();

const updateWorker = useUpdateWorker();
const { isPending } = updateWorker;

const initial = computed<Record<string, string>>(() =>
  props.worker.envEditable ? (props.worker.env ?? {}) : {},
);
const env = ref<Record<string, string>>(initial.value);
const valid = ref(true);
const changed = computed(
  () => JSON.stringify(env.value) !== JSON.stringify(initial.value),
);

function save() {
  updateWorker.mutate(
    { name: props.worker.name, data: { env: env.value } },
    { onSuccess: () => emit('saved') },
  );
}
</script>

<template>
  <div
    v-if="!props.worker.envEditable"
    class="space-y-2 text-xs text-muted-foreground"
  >
    <p>当前 Controller 或账号不支持编辑环境变量。</p>
    <WorkerGatewayProbe
      :key="props.worker.name"
      :worker-name="props.worker.name"
    />
  </div>
  <div v-else class="space-y-2">
    <WorkerEnvEditor
      :value="initial"
      @update:value="(next: Record<string, string>) => (env = next)"
      @validity-change="(next: boolean) => (valid = next)"
    />
    <div class="flex items-center gap-2">
      <Button
        size="sm"
        class="h-7 text-xs"
        :disabled="!changed || !valid || isPending"
        @click="save"
      >
        {{ isPending ? '保存中...' : '保存环境变量' }}
      </Button>
      <span v-if="changed" class="text-xs text-amber-600">有未保存的修改</span>
    </div>
    <WorkerGatewayProbe
      :key="props.worker.name"
      :worker-name="props.worker.name"
    />
  </div>
</template>
