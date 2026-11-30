<script setup lang="ts">
import { shallowRef } from 'vue';

import { Button } from '@/components/ui/button';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { RefreshCw, Settings, WifiOff } from '@lucide/vue';
import { useQueryClient } from '@tanstack/vue-query';

const props = defineProps<{
  message?: string;
  onRetry?: () => void;
}>();

const { openSettings } = useAgentTeamsStore.getState();
const queryClient = useQueryClient();
const isRefreshing = shallowRef(false);

async function handleRetry(): Promise<void> {
  isRefreshing.value = true;
  try {
    if (props.onRetry) {
      props.onRetry();
    } else {
      queryClient.invalidateQueries();
    }
  } finally {
    isRefreshing.value = false;
  }
}
</script>

<template>
  <div class="flex flex-col items-center justify-center py-16 px-4">
    <div
      class="w-16 h-16 rounded-full bg-amber-500/10 flex items-center justify-center mb-4"
    >
      <WifiOff class="w-8 h-8 text-amber-500" aria-hidden="true" />
    </div>
    <p class="text-lg font-medium mb-1">未连接到 AgentTeams Controller</p>
    <p class="text-sm text-muted-foreground mb-6 text-center max-w-md">
      {{
        props.message ||
        '无法连接到 AgentTeams Controller，请检查网络连接和 Controller 地址配置'
      }}
    </p>
    <div class="flex items-center gap-3">
      <Button variant="outline" size="sm" @click="openSettings()">
        <Settings class="w-4 h-4 mr-1.5" aria-hidden="true" />
        连接设置
      </Button>
      <Button
        variant="outline"
        size="sm"
        :disabled="isRefreshing"
        @click="handleRetry"
      >
        <RefreshCw
          :class="`w-4 h-4 mr-1.5 ${isRefreshing ? 'animate-spin' : ''}`"
          aria-hidden="true"
        />
        重试
      </Button>
    </div>
  </div>
</template>
