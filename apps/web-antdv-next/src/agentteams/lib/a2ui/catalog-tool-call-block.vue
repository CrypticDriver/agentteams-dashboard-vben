<script setup lang="ts">
import type { CatalogRenderProps } from './catalog-renderer';

import { computed, ref } from 'vue';

import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Loader2,
  Wrench,
  XCircle,
  Zap,
} from '@lucide/vue';

const renderProps = defineProps<CatalogRenderProps>();

function formatJson(value: unknown): string {
  if (typeof value === 'string') {
    try {
      return JSON.stringify(JSON.parse(value), null, 2);
    } catch {
      return value;
    }
  }
  if (typeof value === 'object' && value !== null) {
    return JSON.stringify(value, null, 2);
  }
  return String(value ?? '');
}

const toolName = computed(() =>
  typeof renderProps.props.toolName === 'string'
    ? renderProps.props.toolName
    : '工具调用',
);
const status = computed(
  () => (renderProps.props.status as string) ?? 'success',
);
const isStreaming = computed(() => renderProps.props.isStreaming === true);
const userOpen = ref<boolean | null>(null);
const copied = ref(false);

const argsStr = computed(() => formatJson(renderProps.props.arguments));
const resultStr = computed(() => formatJson(renderProps.props.result));
const open = computed(
  () => userOpen.value ?? (isStreaming.value || status.value === 'running'),
);

function toggle() {
  userOpen.value = !(
    userOpen.value ??
    (isStreaming.value || status.value === 'running')
  );
}

function copyResult() {
  void navigator.clipboard.writeText(resultStr.value);
  copied.value = true;
  setTimeout(() => {
    copied.value = false;
  }, 2000);
}
</script>

<template>
  <div
    class="my-2 rounded-lg border border-blue-500/20 bg-blue-500/5 overflow-hidden"
  >
    <button
      class="flex items-center gap-2 w-full px-3 py-2 text-left hover:bg-blue-500/10 transition-colors"
      @click="toggle"
    >
      <Loader2
        v-if="isStreaming"
        class="w-4 h-4 text-blue-500 animate-spin"
        aria-hidden="true"
      />
      <Wrench v-else class="w-4 h-4 text-blue-500" aria-hidden="true" />
      <span
        class="text-xs font-medium text-blue-600 dark:text-blue-400 flex-1 truncate"
        v-text="toolName"
      ></span>
      <span
        v-if="status === 'error'"
        class="flex items-center gap-1 text-xs text-red-600 dark:text-red-400"
      >
        <XCircle class="w-3 h-3" aria-hidden="true" /> 失败
      </span>
      <span
        v-else-if="status === 'running'"
        class="flex items-center gap-1 text-xs text-blue-600 dark:text-blue-400"
      >
        <Loader2 class="w-3 h-3 animate-spin" aria-hidden="true" /> 执行中
      </span>
      <span
        v-else
        class="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400"
      >
        <CheckCircle2 class="w-3 h-3" aria-hidden="true" /> 成功
      </span>
      <ChevronDown
        v-if="open"
        class="w-3.5 h-3.5 text-muted-foreground ml-1"
        aria-hidden="true"
      />
      <ChevronRight
        v-else
        class="w-3.5 h-3.5 text-muted-foreground ml-1"
        aria-hidden="true"
      />
    </button>
    <div v-if="open" class="px-3 pb-3 border-t border-blue-500/10 space-y-2">
      <div v-if="argsStr">
        <p
          class="text-xs font-medium text-muted-foreground mt-2 mb-1 flex items-center gap-1"
        >
          <Zap class="w-3 h-3" aria-hidden="true" /> 参数
        </p>
        <pre
          class="text-xs bg-muted/50 rounded p-2 overflow-x-auto whitespace-pre-wrap break-all"
          v-text="argsStr"
        ></pre>
      </div>
      <div v-if="resultStr">
        <div class="flex items-center justify-between mt-2 mb-1">
          <p
            class="text-xs font-medium text-muted-foreground flex items-center gap-1"
          >
            <CheckCircle2 class="w-3 h-3" aria-hidden="true" /> 结果
          </p>
          <button
            class="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1"
            @click="copyResult"
          >
            <Check v-if="copied" class="w-3 h-3" aria-hidden="true" /><Copy
              v-else
              class="w-3 h-3"
              aria-hidden="true"
            />{{ copied ? '已复制' : '复制' }}
          </button>
        </div>
        <pre
          class="text-xs bg-muted/50 rounded p-2 overflow-x-auto whitespace-pre-wrap break-all max-h-48 overflow-y-auto"
          v-text="resultStr"
        ></pre>
      </div>
      <div
        v-if="isStreaming && !resultStr"
        class="flex items-center gap-2 text-xs text-muted-foreground py-2"
      >
        <Loader2 class="w-3 h-3 animate-spin" aria-hidden="true" />等待结果...
      </div>
    </div>
  </div>
</template>
