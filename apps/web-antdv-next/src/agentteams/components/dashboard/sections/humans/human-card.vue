<script setup lang="ts">
import type { HumanResponse } from '@/lib/agentteams-api';

import { computed } from 'vue';

import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import ResourceListMenu from '@/components/dashboard/resource-list-menu.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Eye, Shield, UserCheck } from '@lucide/vue';

import { PERMISSION_BADGE_CLASSES, PERMISSION_LABELS } from './human-types';

const props = defineProps<{
  human: HumanResponse;
  index: number;
}>();

const emit = defineEmits<{
  delete: [name: string];
  edit: [human: HumanResponse];
  view: [human: HumanResponse];
}>();

function permissionLabel(h: HumanResponse): string {
  const level = h.permissionLevel ?? 2;
  return PERMISSION_LABELS[level] || `L${level}`;
}

const level = computed(() => props.human.permissionLevel ?? 2);

function onCardKeydown(event: KeyboardEvent) {
  if (event.target !== event.currentTarget) return;
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  emit('view', props.human);
}
</script>

<template>
  <div
    class="human-card-enter"
    :style="{ animationDelay: `${props.index * 0.03}s` }"
  >
    <Card
      class="glass-card hover-lift cursor-pointer"
      data-testid="human-card"
      role="group"
      tabindex="0"
      :aria-label="`打开 ${props.human.name} 详情`"
      @click="emit('view', props.human)"
      @keydown="onCardKeydown"
    >
      <CardContent class="p-4">
        <div class="flex items-start justify-between gap-2 mb-3">
          <div class="flex items-center gap-2 min-w-0">
            <StatusDot :phase="props.human.phase" />
            <UserCheck
              class="w-5 h-5 text-teal-500 shrink-0"
              aria-hidden="true"
            />
            <span class="truncate font-medium">
              {{ props.human.displayName || props.human.name }}
            </span>
          </div>
          <PhaseBadge kind="human" :phase="props.human.phase" />
        </div>

        <div class="space-y-1.5 text-sm">
          <p
            v-if="
              props.human.displayName &&
              props.human.displayName !== props.human.name
            "
            class="truncate text-xs text-muted-foreground"
            :title="props.human.name"
          >
            {{ props.human.name }}
          </p>
          <div class="flex items-center justify-between">
            <span class="text-muted-foreground">权限</span>
            <Badge
              variant="outline"
              :class="`text-xs ${PERMISSION_BADGE_CLASSES[level] || ''}`"
            >
              <Shield class="w-3 h-3 mr-1" aria-hidden="true" />
              {{ permissionLabel(props.human) }}
            </Badge>
          </div>
        </div>

        <div
          class="flex items-center gap-1.5 mt-3 pt-3 border-t border-border"
          @click.stop
        >
          <Button
            variant="ghost"
            size="sm"
            class="h-9 flex-1 text-xs max-sm:h-11"
            @click="emit('view', props.human)"
          >
            <Eye class="w-3 h-3 mr-1" aria-hidden="true" />
            详情
          </Button>
          <ResourceListMenu
            :label="`${props.human.name} 更多操作`"
            :items="[
              { label: '编辑', onSelect: () => emit('edit', props.human) },
              {
                label: '删除',
                onSelect: () => emit('delete', props.human.name),
                destructive: true,
              },
            ]"
          />
        </div>
      </CardContent>
    </Card>
  </div>
</template>

<style scoped>
.human-card-enter {
  animation: human-card-enter 0.3s ease-out both;
}

@keyframes human-card-enter {
  from {
    opacity: 0;
    transform: translateY(20px);
  }

  to {
    opacity: 1;
    transform: translateY(0);
  }
}
</style>
