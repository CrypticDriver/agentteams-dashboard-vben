<script setup lang="ts">
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RefreshCw } from '@lucide/vue';

const props = defineProps<{
  description?: string;
  isLive?: boolean;
  isRefreshing?: boolean;
  onRefresh?: () => void;
  title: string;
}>();
</script>

<template>
  <div
    class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
  >
    <div class="flex items-center gap-2">
      <div>
        <h1 class="text-xl font-semibold tracking-tight">{{ props.title }}</h1>
        <p
          v-if="props.description"
          class="mt-1 text-sm leading-6 text-muted-foreground"
        >
          {{ props.description }}
        </p>
      </div>
      <Badge
        v-if="props.isLive"
        variant="outline"
        class="text-xs border-emerald-500/30 text-emerald-600 dark:text-emerald-400 gap-1"
      >
        <span
          class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"
        ></span>
        实时
      </Badge>
    </div>
    <div class="flex items-center gap-2">
      <Button
        v-if="props.onRefresh"
        variant="ghost"
        size="sm"
        class="h-8 text-sm"
        :disabled="props.isRefreshing"
        @click="props.onRefresh()"
      >
        <RefreshCw
          :class="`w-3.5 h-3.5 mr-1 ${props.isRefreshing ? 'animate-spin' : ''}`"
          aria-hidden="true"
        />
        刷新
      </Button>
      <slot name="actions"></slot>
    </div>
  </div>
</template>
