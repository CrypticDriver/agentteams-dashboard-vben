<script setup lang="ts">
import type { Insight } from '@/lib/insights-engine';

import type { Component } from 'vue';

import type { InsightIconKind } from '../overview-section';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { AlertTriangle, CheckCircle2, Info, XCircle } from '@lucide/vue';

import { insightColorClass, insightIconKind } from '../overview-section';

const props = defineProps<{ insight: Insight }>();

const ICONS: Record<InsightIconKind, Component> = {
  critical: XCircle,
  warning: AlertTriangle,
  health: CheckCircle2,
  info: Info,
};

const icon = computed(() => ICONS[insightIconKind(props.insight)]);
const colorClass = computed(() => insightColorClass(props.insight));
</script>

<template>
  <Tooltip>
    <TooltipTrigger>
      <Badge
        variant="outline"
        :class="`gap-1.5 text-xs whitespace-nowrap cursor-default ${colorClass}`"
      >
        <component :is="icon" class="w-3 h-3 shrink-0" />
        {{ insight.message }}
      </Badge>
    </TooltipTrigger>
    <TooltipContent v-if="insight.detail">
      <p class="text-xs max-w-xs">{{ insight.detail }}</p>
    </TooltipContent>
  </Tooltip>
</template>
