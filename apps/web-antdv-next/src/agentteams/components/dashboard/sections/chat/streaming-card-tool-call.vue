<script setup lang="ts">
import { computed, ref } from 'vue';

import { Button } from '@/components/ui/button';
import { ChevronDown, ChevronRight, Wrench } from '@lucide/vue';

const props = defineProps<{ payload: Record<string, unknown> }>();

const userOpen = ref<boolean | null>(null);
const toolName = computed(() =>
  typeof props.payload.tool_name === 'string'
    ? props.payload.tool_name
    : '未知工具',
);
const args = computed(() => props.payload.arguments ?? props.payload.args);
const result = computed(() => props.payload.result);
const status = computed(() =>
  typeof props.payload.status === 'string' ? props.payload.status : undefined,
);
const open = computed(() => userOpen.value ?? status.value === 'running');
const isError = computed(
  () => status.value === 'error' || status.value === 'failed',
);
const isRunning = computed(
  () => status.value === 'running' || status.value === 'in_progress',
);
const errorSummary = computed(() => {
  const value = result.value;
  return isError.value && typeof value === 'string'
    ? value
        .split('\n')
        .map((line) => line.trim())
        .find(Boolean)
    : null;
});

function formatJson(data: unknown): string {
  if (typeof data === 'string') return data;
  try {
    return JSON.stringify(data, null, 2);
  } catch {
    return String(data);
  }
}

function toggle() {
  userOpen.value = !(userOpen.value ?? status.value === 'running');
}
</script>

<template>
  <div
    class="my-2 rounded-lg border border-l-4 border-l-blue-500 bg-blue-500/5 overflow-hidden"
  >
    <Button
      variant="ghost"
      size="sm"
      class="w-full justify-between px-3 py-2 h-auto hover:bg-blue-500/10"
      @click="toggle"
    >
      <span
        class="flex items-center gap-2 text-xs font-medium text-blue-600 dark:text-blue-400"
      >
        <span class="relative shrink-0">
          <Wrench
            :class="`w-3.5 h-3.5 ${isRunning ? 'animate-pulse' : ''}`"
            aria-hidden="true"
          />
          <span
            v-if="isError"
            class="absolute -right-0.5 -top-0.5 h-1.5 w-1.5 rounded-full bg-red-500"
            aria-hidden="true"
          ></span>
        </span>
        {{ toolName }}
        <span
          v-if="status"
          :class="`text-xs px-1.5 py-0.5 rounded-full ${
            status === 'success'
              ? 'bg-green-500/20 text-green-600'
              : isError
                ? 'bg-red-500/20 text-red-600'
                : 'bg-blue-500/20 text-blue-600'
          }`"
        >
          {{ status }}
        </span>
      </span>
      <ChevronDown
        v-if="open"
        class="w-4 h-4 text-muted-foreground"
        aria-hidden="true"
      />
      <ChevronRight
        v-else
        class="w-4 h-4 text-muted-foreground"
        aria-hidden="true"
      />
    </Button>
    <p
      v-if="isError && errorSummary && !open"
      class="max-w-full overflow-hidden text-ellipsis whitespace-nowrap border-t border-red-500/10 bg-red-500/5 px-3 py-1.5 text-xs text-red-600"
    >
      {{ errorSummary }}
    </p>
    <div v-if="open" class="px-3 pb-3 space-y-2">
      <div v-if="args !== undefined">
        <p
          class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mb-1"
        >
          <span
            class="rounded px-1.5 text-xs font-semibold bg-emerald-500/10 text-emerald-600 border border-emerald-500/20"
            v-text="'IN'"
          ></span>
          参数
        </p>
        <pre
          class="text-xs whitespace-pre-wrap font-mono bg-muted/50 rounded p-2 overflow-x-auto"
          v-text="formatJson(args)"
        ></pre>
      </div>
      <div v-if="result !== undefined">
        <p
          class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground mb-1"
        >
          <span
            :class="`rounded px-1.5 text-xs font-semibold border ${isError ? 'bg-red-500/10 text-red-600 border-red-500/20' : 'bg-sky-500/10 text-sky-600 border-sky-500/20'}`"
            v-text="'OUT'"
          ></span>
          结果
        </p>
        <pre
          :class="`text-xs whitespace-pre-wrap font-mono bg-muted/50 rounded p-2 overflow-x-auto ${isError ? 'text-red-600' : ''}`"
          v-text="formatJson(result)"
        ></pre>
      </div>
    </div>
  </div>
</template>
