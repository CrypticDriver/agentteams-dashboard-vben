<script setup lang="ts">
import { computed, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { Clock, Loader2, RefreshCw, Settings, WifiOff } from '@lucide/vue';

const isConnected = useAgentTeamsStore((state) => state.isConnected);
const isChecking = useAgentTeamsStore((state) => state.isChecking);
const connectionError = useAgentTeamsStore((state) => state.connectionError);
const controllerUrl = useAgentTeamsStore((state) => state.controllerUrl);
const autoReconnect = useAgentTeamsStore((state) => state.autoReconnect);
const reconnectInterval = useAgentTeamsStore(
  (state) => state.reconnectInterval,
);

const intervalSec = computed(() => Math.round(reconnectInterval.value / 1000));
const countdown = ref(intervalSec.value);

// Tick every second when disconnected, recomputing the countdown from
// elapsed time (start time stays local to the effect)
watch(
  [isConnected, autoReconnect, intervalSec],
  ([connected, auto, seconds], _previous, onCleanup) => {
    if (connected || !auto) return;

    const startTime = Date.now();

    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - startTime) / 1000);
      const remaining = seconds - (elapsed % seconds);
      countdown.value = remaining === seconds ? seconds : remaining;
    }, 1000);

    onCleanup(() => clearInterval(timer));
  },
  { immediate: true },
);

function handleRetry() {
  void useAgentTeamsStore.getState().checkConnection();
}

function openSettings() {
  useAgentTeamsStore.getState().openSettings();
}
</script>

<template>
  <div
    v-if="!isConnected"
    class="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2 flex items-center justify-between gap-2"
  >
    <div
      class="flex items-center gap-2 text-sm text-amber-600 dark:text-amber-400 min-w-0"
    >
      <WifiOff class="w-4 h-4 shrink-0" />
      <span class="font-medium shrink-0">未连接到 AgentTeams Controller</span>
      <!-- v-text：文字紧贴标签（不能多出空白），写成插值会让 oxfmt 与 vue/html-closing-bracket-newline 互相改写。 -->
      <span
        class="text-amber-500/70 truncate text-xs"
        v-text="`(${controllerUrl})`"
      ></span>
      <span
        v-if="connectionError"
        class="text-amber-500/70 text-xs shrink-0"
        v-text="`- ${connectionError}`"
      ></span>
    </div>
    <div class="flex items-center gap-2 shrink-0">
      <!-- Auto-reconnect indicator -->
      <div
        v-if="autoReconnect && !isChecking && countdown > 0"
        class="flex items-center gap-1.5 text-xs text-amber-500/80"
      >
        <Clock class="w-3 h-3" />
        <span>{{ countdown }}s</span>
      </div>
      <div
        v-if="isChecking"
        class="flex items-center gap-1.5 text-xs text-amber-500/80"
      >
        <Loader2 class="w-3 h-3 animate-spin" />
        <span>连接中...</span>
      </div>
      <Button
        variant="outline"
        size="sm"
        :disabled="isChecking"
        class="h-7 text-xs border-amber-500/30 text-amber-600 hover:bg-amber-500/10 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-300"
        @click="handleRetry"
      >
        <RefreshCw
          class="w-3 h-3 mr-1"
          :class="isChecking ? 'animate-spin' : ''"
        />
        重试
      </Button>
      <Button
        variant="outline"
        size="sm"
        class="h-7 text-xs"
        @click="openSettings"
      >
        <Settings class="w-3 h-3 mr-1" />
        设置
      </Button>
    </div>
  </div>
</template>
