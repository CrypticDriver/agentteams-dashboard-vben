<script setup lang="ts">
/**
 * 等待窗口档位选择（F2.2 / C-4）：只给预置档位不给自由输入，因为它同时
 * 是干预卡倒计时的阈值和列表折叠的阈值，一个说不清的数会让两边对不上。
 * 存到 localStorage 后全应用同步（见 `@/lib/intervention-timeout`）。
 *
 * 原版 hitl-inbox-card.tsx 内的 `TimeoutPicker`。
 */
import {
  INTERVENTION_TIMEOUT_PRESETS,
  setInterventionTimeoutMs,
} from '@/lib/intervention-timeout';
import { TimerReset } from '@lucide/vue';

const props = defineProps<{ timeoutMs: number }>();

function onChange(event: Event) {
  setInterventionTimeoutMs(Number((event.target as HTMLSelectElement).value));
}
</script>

<template>
  <label class="flex items-center gap-1 text-xs text-muted-foreground">
    <TimerReset class="h-3 w-3 shrink-0" aria-hidden="true" />
    <span>干预等待窗口</span>
    <select
      :value="props.timeoutMs"
      class="h-5 rounded-md border border-border/60 bg-background px-1 text-xs text-foreground"
      @change="onChange"
    >
      <option
        v-for="preset in INTERVENTION_TIMEOUT_PRESETS"
        :key="preset.ms"
        :value="preset.ms"
      >
        {{ preset.label }}
      </option>
    </select>
  </label>
</template>
