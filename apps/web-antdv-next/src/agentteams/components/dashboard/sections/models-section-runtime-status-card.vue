<script setup lang="ts">
import type { HigressStatus } from '@/lib/agentteams-api';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import {
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Globe,
  Monitor,
  Server,
  Zap,
} from '@lucide/vue';

const props = defineProps<{ higress: HigressStatus | undefined }>();

const gateway = computed(() => props.higress?.gateway);
const console_ = computed(() => props.higress?.console);
const expanded = ref(false);

const modeLabel = computed(() =>
  props.higress?.mode === 'external' ? '外部适配' : '嵌入直连',
);
const gatewayLabel = computed(() =>
  gateway.value?.configured ? gateway.value.endpoint : '未配置',
);
const consoleLabel = computed(() =>
  console_.value?.configured ? console_.value.endpoint : '未配置',
);

const summary = computed(() => {
  if (props.higress?.mode === 'external') {
    return gateway.value?.state === 'reachable'
      ? `Manager/Worker 经 Higress Gateway 访问模型：${gatewayLabel.value}`
      : '外部适配模式尚未配置可用的 Gateway 数据平面地址';
  }
  return gateway.value?.state === 'reachable'
    ? `嵌入模式经 Gateway 访问：${gatewayLabel.value}`
    : 'Controller 直连 LLM Provider（未启用 Gateway 数据平面）';
});
</script>

<template>
  <div v-if="props.higress" class="space-y-3">
    <div
      class="flex items-center gap-3 rounded-lg border border-border/50 bg-muted/30 p-4"
    >
      <Zap
        :class="`size-4 shrink-0 ${props.higress.healthy ? 'text-emerald-500' : 'text-amber-500'}`"
        aria-hidden="true"
      />
      <div class="min-w-0 flex-1">
        <p class="text-sm font-medium">运行时模型访问方式</p>
        <p
          class="mt-0.5 truncate text-xs text-muted-foreground"
          :title="summary"
        >
          {{ summary }}
        </p>
      </div>
      <Badge variant="secondary" class="shrink-0 text-xs">
        {{ modeLabel }}
      </Badge>
      <button
        class="shrink-0 text-muted-foreground hover:text-foreground"
        :aria-label="expanded ? '收起详情' : '展开详情'"
        @click="expanded = !expanded"
      >
        <ChevronDown v-if="expanded" class="size-4" aria-hidden="true" />
        <ChevronRight v-else class="size-4" aria-hidden="true" />
      </button>
    </div>
    <div
      v-if="expanded"
      class="grid gap-3 rounded-lg border border-border/50 bg-card/50 p-4 text-xs"
    >
      <div class="grid gap-2 sm:grid-cols-2">
        <div class="space-y-1">
          <p class="font-medium flex items-center gap-1.5">
            <Globe class="size-3.5 text-cyan-500" aria-hidden="true" />Gateway
            数据平面
          </p>
          <p class="font-mono text-xs text-muted-foreground break-all">
            {{ gatewayLabel }}
          </p>
          <div class="flex items-center gap-1.5">
            <Monitor
              v-if="gateway?.state === 'reachable'"
              class="size-3 text-emerald-500"
              aria-hidden="true"
            />
            <AlertTriangle
              v-if="gateway?.state === 'unreachable'"
              class="size-3 text-amber-500"
              aria-hidden="true"
            />
            <Globe
              v-if="gateway?.state === 'unconfigured'"
              class="size-3 text-muted-foreground"
              aria-hidden="true"
            />
            <span class="text-xs text-muted-foreground capitalize">
              {{ gateway?.state }}
            </span>
            <span
              v-if="gateway?.httpStatus !== undefined"
              class="text-xs text-muted-foreground/70"
            >
              HTTP {{ gateway.httpStatus }}
            </span>
          </div>
          <p v-if="gateway?.error" class="text-xs text-destructive">
            {{ gateway.error }}
          </p>
        </div>
        <div class="space-y-1">
          <p class="font-medium flex items-center gap-1.5">
            <Server
              class="size-3.5 text-violet-500"
              aria-hidden="true"
            />Console 管理端
          </p>
          <p class="font-mono text-xs text-muted-foreground break-all">
            {{ consoleLabel }}
          </p>
          <div class="flex items-center gap-1.5">
            <Monitor
              v-if="console_?.state === 'reachable'"
              class="size-3 text-emerald-500"
              aria-hidden="true"
            />
            <AlertTriangle
              v-if="console_?.state === 'unreachable'"
              class="size-3 text-amber-500"
              aria-hidden="true"
            />
            <Server
              v-if="console_?.state === 'unconfigured'"
              class="size-3 text-muted-foreground"
              aria-hidden="true"
            />
            <span class="text-xs text-muted-foreground capitalize">
              {{ console_?.state }}
            </span>
            <span
              v-if="console_?.httpStatus !== undefined"
              class="text-xs text-muted-foreground/70"
            >
              HTTP {{ console_.httpStatus }}
            </span>
          </div>
          <p v-if="console_?.error" class="text-xs text-destructive">
            {{ console_.error }}
          </p>
        </div>
      </div>
      <p class="text-xs text-muted-foreground">
        健康状态以 Gateway POST /v1/chat/completions 探测为准；仅 404 表示 AI
        路由未代理。Console 为可选管理端，不影响运行时可用状态。
      </p>
    </div>
  </div>
</template>
