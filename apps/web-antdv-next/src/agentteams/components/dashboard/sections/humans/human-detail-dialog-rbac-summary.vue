<script setup lang="ts">
import type { HumanResponse } from '@/lib/agentteams-api';

import type { Component } from 'vue';

import { computed } from 'vue';

import { Badge } from '@/components/ui/badge';
import { getAccessSummary } from '@/lib/rbac-engine';
import {
  CheckCircle,
  Eye,
  Moon,
  Pencil,
  Play,
  Shield,
  Sun,
  Trash2,
} from '@lucide/vue';

const props = defineProps<{
  human: HumanResponse;
}>();

const PERM_ICONS: Record<string, Component> = {
  view: Eye,
  create: Play,
  update: Pencil,
  delete: Trash2,
  wake: Sun,
  sleep: Moon,
  'ensure-ready': CheckCircle,
};

const PERM_LABELS: Record<string, string> = {
  view: '查看',
  create: '创建',
  update: '编辑',
  delete: '删除',
  wake: '唤醒',
  sleep: '休眠',
  'ensure-ready': '就绪',
};

const summary = computed(() => getAccessSummary(props.human));
</script>

<template>
  <div class="p-3 rounded-lg bg-muted/30 border border-border/50 space-y-2">
    <div class="flex items-center gap-2">
      <Shield class="w-4 h-4 text-status-info" aria-hidden="true" />
      <span class="text-xs font-medium">权限摘要</span>
      <Badge variant="outline" class="text-xs">{{ summary.level }}</Badge>
    </div>
    <div class="flex flex-wrap gap-1">
      <Badge
        v-for="perm in summary.permissions"
        :key="perm"
        variant="secondary"
        class="text-xs gap-1"
      >
        <component
          :is="PERM_ICONS[perm]"
          v-if="PERM_ICONS[perm]"
          class="w-3 h-3"
          aria-hidden="true"
        />
        {{ PERM_LABELS[perm] || perm }}
      </Badge>
    </div>
    <div class="text-xs text-muted-foreground space-y-0.5">
      <p>团队范围: {{ summary.teamScope }}</p>
      <p>Worker 范围: {{ summary.workerScope }}</p>
    </div>
  </div>
</template>
