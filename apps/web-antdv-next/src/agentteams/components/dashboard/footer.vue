<script setup lang="ts">
import { Separator } from '@/components/ui/separator';
import {
  Activity,
  Clock,
  Globe,
  MessageSquare,
  RefreshCw,
  Wifi,
  WifiOff,
} from '@lucide/vue';

const props = defineProps<{
  connectionLatency: null | number;
  controllerUrl: string;
  isConnected: boolean;
  lastRefreshText: string;
  latencyColor: string;
  latencyText: string;
  matrixLoggedIn: boolean;
  matrixSyncing: boolean;
  reconnectInterval: number;
}>();
</script>

<template>
  <footer
    class="flex h-8 shrink-0 items-center gap-3 whitespace-nowrap border-t border-border bg-card px-4 text-xs text-muted-foreground"
  >
    <div class="flex shrink-0 items-center gap-1.5">
      <Wifi v-if="props.isConnected" class="w-3 h-3 text-emerald-500" />
      <WifiOff v-else class="w-3 h-3 text-amber-500" />
      <span>{{ props.isConnected ? '已连接' : '未连接' }}</span>
      <template v-if="props.isConnected && props.connectionLatency != null">
        <Separator orientation="vertical" class="h-3" />
        <span class="flex items-center gap-0.5" :class="props.latencyColor">
          <Activity class="w-3 h-3" />
          {{ props.latencyText }}
        </span>
      </template>
    </div>

    <template v-if="props.controllerUrl">
      <Separator orientation="vertical" class="hidden h-3 md:block" />
      <div
        class="hidden min-w-0 max-w-[200px] items-center gap-1 md:flex"
        :title="props.controllerUrl"
      >
        <Globe class="size-3 shrink-0" />
        <span class="truncate">{{
          props.controllerUrl.replace(/^https?:\/\//, '')
        }}</span>
      </div>
    </template>
    <Separator orientation="vertical" class="hidden h-3 md:block" />
    <div class="hidden items-center gap-1 md:flex" title="上次刷新">
      <Clock class="size-3" />
      <span>{{ props.lastRefreshText }}</span>
    </div>
    <Separator orientation="vertical" class="hidden h-3 md:block" />
    <div class="hidden items-center gap-1 md:flex" title="重连间隔">
      <RefreshCw class="size-3" />
      <span>{{ props.reconnectInterval / 1000 }}s</span>
    </div>

    <div class="flex-1"></div>

    <div class="flex shrink-0 items-center gap-1.5">
      <MessageSquare class="w-3 h-3" />
      <span>
        {{
          props.matrixLoggedIn
            ? props.matrixSyncing
              ? '消息同步中'
              : '对话已连接'
            : '对话未连接'
        }}
      </span>
      <span
        v-if="props.matrixLoggedIn"
        class="w-1.5 h-1.5 rounded-full"
        :class="
          props.matrixSyncing ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'
        "
      ></span>
    </div>
  </footer>
</template>
