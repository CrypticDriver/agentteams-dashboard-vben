<script setup lang="ts">
import { computed, ref } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

import { validateEnvRows } from './worker-env-editor';

const props = defineProps<{
  value: Record<string, string>;
}>();

const emit = defineEmits<{
  'update:value': [env: Record<string, string>];
  validityChange: [valid: boolean];
}>();

const rows = ref<[string, string][]>(Object.entries(props.value));
const error = computed(() => validateEnvRows(rows.value));

function update(next: [string, string][]) {
  rows.value = next;
  const valid = !validateEnvRows(next);
  emit('validityChange', valid);
  if (valid) emit('update:value', Object.fromEntries(next));
}

function setName(index: number, name: string) {
  update(
    rows.value.map((row, i): [string, string] =>
      i === index ? [name, row[1]] : row,
    ),
  );
}

function setValue(index: number, value: string) {
  update(
    rows.value.map((row, i): [string, string] =>
      i === index ? [row[0], value] : row,
    ),
  );
}
</script>

<template>
  <div class="space-y-2">
    <div class="flex items-start gap-1">
      <p class="text-xs text-muted-foreground">
        修改环境变量会重建托管 Worker 容器，可能中断当前任务。
      </p>
      <InfoTip label="环境变量说明">
        <span class="block">
          持久化工作区会保留。非托管 Worker 需由运行方手动更新进程环境。
        </span>
        <span class="mt-1 block">
          系统已设置的变量优先，不应在这里覆盖。值可能含密钥，请勿截图分享。
        </span>
      </InfoTip>
    </div>
    <div
      v-for="(row, index) in rows"
      :key="index"
      class="flex items-start gap-2"
    >
      <Input
        :aria-label="`变量名 ${index + 1}`"
        :value="row[0]"
        @update:value="(name: string) => setName(index, name)"
      />
      <textarea
        :aria-label="`变量值 ${index + 1}`"
        class="min-w-0 flex-1 rounded border p-2 text-sm"
        :value="row[1]"
        @input="
          (event: Event) =>
            setValue(index, (event.target as HTMLTextAreaElement).value)
        "
      ></textarea>
      <Button
        type="button"
        variant="outline"
        @click="update(rows.filter((_, i) => i !== index))"
      >
        删除
      </Button>
    </div>
    <p v-if="error" role="alert" class="text-xs text-destructive">
      {{ error }}
    </p>
    <Button
      type="button"
      variant="outline"
      @click="update([...rows, ['', '']])"
    >
      添加环境变量
    </Button>
  </div>
</template>
