<script setup lang="ts">
import type { Component } from 'vue';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';

import { healthCardState } from '../overview-section';

const props = withDefaults(
  defineProps<{
    detail?: string;
    healthy?: boolean | null;
    icon: Component;
    name: string;
  }>(),
  { detail: undefined, healthy: undefined },
);

const state = computed(() => healthCardState(props.healthy));
</script>

<template>
  <div
    class="flex items-center gap-3 p-3 rounded-lg bg-background/50 border border-border/50"
  >
    <component :is="icon" :class="`w-4 h-4 flex-shrink-0 ${state.iconClass}`" />
    <div class="flex-1 min-w-0">
      <div class="flex items-center justify-between mb-1">
        <span class="text-xs font-medium">{{ name }}</span>
        <Badge
          variant="outline"
          :class="`text-xs h-4 px-1.5 ${state.badgeClass}`"
        >
          {{ state.label }}
        </Badge>
      </div>
      <Progress :value="state.pct" class="h-1.5" />
      <p v-if="detail" class="text-xs text-muted-foreground mt-0.5 truncate">
        {{ detail }}
      </p>
    </div>
  </div>
</template>
