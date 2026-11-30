<script setup lang="ts">
import { Card, CardContent } from '@/components/ui/card';
import { Bot, Crown, Users } from '@lucide/vue';
</script>

<template>
  <Card class="glass-card">
    <CardContent class="p-4">
      <h3 class="text-sm font-semibold mb-3">通信拓扑</h3>
      <div class="flex items-center justify-center gap-4 py-4 flex-wrap">
        <div class="flex flex-col items-center">
          <div
            class="flex items-center gap-2 px-3 py-2 rounded-xl border-2 border-purple-500/40 bg-purple-500/10"
          >
            <Crown class="w-4 h-4 text-purple-500" aria-hidden="true" />
            <span class="text-sm">Manager</span>
          </div>
          <p class="text-xs text-muted-foreground mt-1">协调调度</p>
        </div>
        <svg width="40" height="24" viewBox="0 0 40 24" class="shrink-0">
          <line
            x1="0"
            y1="12"
            x2="32"
            y2="12"
            stroke="currentColor"
            stroke-width="1.5"
            class="text-purple-500/40"
          />
          <polygon points="32,6 40,12 32,18" class="fill-purple-500/40" />
        </svg>
        <div class="flex flex-col items-center">
          <div
            class="flex items-center gap-2 px-3 py-2 rounded-xl border-2 border-emerald-500/40 bg-emerald-500/10"
          >
            <Users class="w-4 h-4 text-emerald-500" aria-hidden="true" />
            <span class="text-sm">Teams</span>
          </div>
          <p class="text-xs text-muted-foreground mt-1">团队房间</p>
        </div>
        <svg width="40" height="24" viewBox="0 0 40 24" class="shrink-0">
          <line
            x1="0"
            y1="12"
            x2="32"
            y2="12"
            stroke="currentColor"
            stroke-width="1.5"
            class="text-emerald-500/40"
          />
          <polygon points="32,6 40,12 32,18" class="fill-emerald-500/40" />
        </svg>
        <div class="flex flex-col items-center">
          <div
            class="flex items-center gap-2 px-3 py-2 rounded-xl border-2 border-emerald-500/40 bg-emerald-500/10"
          >
            <Bot class="w-4 h-4 text-emerald-500" aria-hidden="true" />
            <span class="text-sm">Workers</span>
          </div>
          <p class="text-xs text-muted-foreground mt-1">执行任务</p>
        </div>
      </div>
    </CardContent>
  </Card>
</template>
