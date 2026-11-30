<script setup lang="ts">
import type { RateLimitConfig } from './models-section';

import { ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  AlertTriangle,
  Clock,
  Gauge,
  Plus,
  Route,
  Save,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Zap,
} from '@lucide/vue';

import { DEFAULT_RATE_LIMIT } from './models-section';

const props = defineProps<{
  routes: Array<{ name: string }> | undefined;
}>();

const configs = ref<RateLimitConfig[]>([]);
const showAdd = ref(false);
const newConfig = ref<RateLimitConfig>({ ...DEFAULT_RATE_LIMIT });

function inputValue(event: Event) {
  return (event.target as HTMLInputElement | HTMLSelectElement).value;
}

function intValue(event: Event) {
  const target = event.target as HTMLInputElement;
  const next = Number.parseInt(target.value, 10) || 0;
  // React 的受控 number 输入框在 DOM 值与状态不等时会回写（清空后显示 0、
  // 输入 1.5 显示 1）。这里是原生 input，手动对齐这一表现。
  if ((next === 0 && target.value === '') || Number(target.value) !== next) {
    target.value = String(next);
  }
  return next;
}

function handleAdd() {
  if (!newConfig.value.routeName) return;
  configs.value = [...configs.value, { ...newConfig.value }];
  newConfig.value = { ...DEFAULT_RATE_LIMIT };
  showAdd.value = false;
}

function handleRemove(idx: number) {
  configs.value = configs.value.filter((_, i) => i !== idx);
}

function handleToggle(idx: number) {
  configs.value = configs.value.map((c, i) =>
    i === idx ? { ...c, enabled: !c.enabled } : c,
  );
}

function handleUpdateField<K extends keyof RateLimitConfig>(
  idx: number,
  field: K,
  value: RateLimitConfig[K],
) {
  configs.value = configs.value.map((c, i) =>
    i === idx ? { ...c, [field]: value } : c,
  );
}

function handleExportConfig() {
  const pluginConfigs = configs.value
    .filter((c) => c.enabled)
    .map((c) => ({
      routeName: c.routeName,
      pluginName: 'wasm-rate-limit',
      config: {
        rule_name: `rate-limit-${c.routeName}`,
        limit_by_header: c.perConsumer ? 'x-consumer-name' : undefined,
        rate: c.rps > 0 ? `${c.rps}` : undefined,
        rpm: c.rpm > 0 ? `${c.rpm}` : undefined,
        burst: c.burst > 0 ? `${c.burst}` : undefined,
        show_limit_quota_header: true,
      },
    }));
  const blob = new Blob([JSON.stringify(pluginConfigs, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'higress-rate-limit-config.json';
  a.click();
  URL.revokeObjectURL(url);
}
</script>

<template>
  <div class="space-y-3">
    <div class="flex items-center justify-between">
      <h3 class="text-sm font-semibold flex items-center gap-2">
        <Gauge class="size-4 text-amber-500" aria-hidden="true" />限流策略 (Rate
        Limit)
      </h3>
      <div class="flex items-center gap-2">
        <Button
          v-if="configs.length > 0"
          variant="outline"
          size="sm"
          class="h-7 text-xs"
          @click="handleExportConfig"
        >
          <Save class="mr-1 size-3" aria-hidden="true" />导出配置
        </Button>
        <Button
          variant="outline"
          size="sm"
          class="h-7 text-xs"
          @click="showAdd = !showAdd"
        >
          <Plus class="mr-1 size-3" aria-hidden="true" />添加限流规则
        </Button>
      </div>
    </div>
    <div
      v-if="showAdd"
      class="border border-border rounded-lg p-4 space-y-3 bg-card/50"
    >
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div>
          <label class="text-xs text-muted-foreground">目标路由 *</label>
          <select
            class="flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm"
            :value="newConfig.routeName"
            @change="
              (event: Event) =>
                (newConfig = { ...newConfig, routeName: inputValue(event) })
            "
          >
            <option value="">选择路由...</option>
            <option v-for="r in props.routes" :key="r.name" :value="r.name">
              {{ r.name }}
            </option>
          </select>
        </div>
        <div>
          <label class="text-xs text-muted-foreground">RPS (每秒请求数)</label>
          <input
            type="number"
            class="flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm"
            :value="newConfig.rps"
            min="0"
            @input="
              (event: Event) =>
                (newConfig = { ...newConfig, rps: intValue(event) })
            "
          />
        </div>
        <div>
          <label class="text-xs text-muted-foreground">
            RPM (每分钟请求数)
          </label>
          <input
            type="number"
            class="flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm"
            :value="newConfig.rpm"
            min="0"
            @input="
              (event: Event) =>
                (newConfig = { ...newConfig, rpm: intValue(event) })
            "
          />
        </div>
        <div>
          <label class="text-xs text-muted-foreground">突发容量</label>
          <input
            type="number"
            class="flex h-8 w-full rounded-md border border-input bg-transparent px-2 text-sm"
            :value="newConfig.burst"
            min="0"
            @input="
              (event: Event) =>
                (newConfig = { ...newConfig, burst: intValue(event) })
            "
          />
        </div>
      </div>
      <div class="flex items-center gap-3">
        <label class="flex items-center gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            :checked="newConfig.perConsumer"
            class="rounded"
            @change="
              (event: Event) =>
                (newConfig = {
                  ...newConfig,
                  perConsumer: (event.target as HTMLInputElement).checked,
                })
            "
          />按 Consumer 限流（不同 Consumer 独立计数）
        </label>
      </div>
      <div class="flex items-center gap-2">
        <Button size="sm" :disabled="!newConfig.routeName" @click="handleAdd">
          添加
        </Button>
        <Button variant="ghost" size="sm" @click="showAdd = false">取消</Button>
      </div>
    </div>
    <p
      v-if="configs.length === 0 && !showAdd"
      class="text-xs text-muted-foreground text-center py-4"
    >
      暂无限流规则。点击「添加限流规则」为 AI 路由配置请求频率限制。
    </p>
    <div
      v-for="(config, idx) in configs"
      :key="`${config.routeName}-${idx}`"
      :class="`flex items-center gap-3 p-3 rounded-lg border ${config.enabled ? 'border-border bg-card/50' : 'border-border/50 bg-muted/20 opacity-60'}`"
    >
      <button
        type="button"
        role="switch"
        :aria-checked="config.enabled"
        :aria-label="`限流规则 ${config.routeName} 启用状态`"
        @click="handleToggle(idx)"
      >
        <ToggleRight
          v-if="config.enabled"
          class="size-5 text-emerald-500"
          aria-hidden="true"
        />
        <ToggleLeft v-else class="size-5 text-gray-400" aria-hidden="true" />
      </button>
      <div class="flex-1 min-w-0">
        <div class="flex items-center gap-2">
          <Route class="size-3.5 text-muted-foreground" aria-hidden="true" />
          <span class="text-xs font-medium">{{ config.routeName }}</span>
          <Badge v-if="config.perConsumer" variant="secondary" class="text-xs">
            按 Consumer
          </Badge>
        </div>
        <div class="flex items-center gap-3 mt-1 text-xs text-muted-foreground">
          <span v-if="config.rps > 0" class="flex items-center gap-1">
            <Zap class="size-3" aria-hidden="true" />{{ config.rps }} req/s
          </span>
          <span v-if="config.rpm > 0" class="flex items-center gap-1">
            <Clock class="size-3" aria-hidden="true" />{{ config.rpm }} req/min
          </span>
          <span v-if="config.burst > 0">突发: {{ config.burst }}</span>
        </div>
      </div>
      <input
        type="number"
        class="w-16 h-7 rounded border border-input bg-transparent px-1.5 text-xs text-center"
        :value="config.rps"
        title="RPS"
        @input="
          (event: Event) => handleUpdateField(idx, 'rps', intValue(event))
        "
      />
      <span class="text-xs text-muted-foreground">req/s</span>
      <Button
        variant="ghost"
        size="sm"
        class="h-7 w-7 p-0"
        @click="handleRemove(idx)"
      >
        <Trash2 class="size-3.5 text-destructive" aria-hidden="true" />
      </Button>
    </div>
    <div
      v-if="configs.length > 0"
      class="border border-border/50 rounded-lg p-3 bg-muted/20"
    >
      <div class="flex items-start gap-2">
        <AlertTriangle
          class="size-4 text-amber-500 shrink-0 mt-0.5"
          aria-hidden="true"
        />
        <div class="text-xs text-muted-foreground space-y-0.5">
          <p>
            限流配置导出后需通过 Higress Console API 或 kubectl 应用到网关。
          </p>
          <p>
            配置格式: Higress <code>wasm-rate-limit</code> 插件，支持 per-route
            和 per-consumer 限流。
          </p>
        </div>
      </div>
    </div>
  </div>
</template>
