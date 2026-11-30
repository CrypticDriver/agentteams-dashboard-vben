<script setup lang="ts">
// A2：Manager 行（与团队「一个等级」；紫 M 头像 + runtime·model + 状态灯）。
import type { ManagerResponse } from '@/lib/agentteams-api';

import StatusDot from '@/components/dashboard/status-dot.vue';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Crown } from '@lucide/vue';

const props = defineProps<{
  manager: ManagerResponse;
  selected: boolean;
}>();

const emit = defineEmits<{
  select: [manager: ManagerResponse];
}>();
</script>

<template>
  <button
    type="button"
    :data-manager-name="props.manager.name"
    :aria-current="props.selected ? 'true' : undefined"
    :class="`flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none ${
      props.selected
        ? 'border-violet-500/60 bg-violet-500/10'
        : 'border-border/60 bg-muted/20 hover:bg-muted/50'
    }`"
    @click="emit('select', props.manager)"
  >
    <Avatar class="size-7 shrink-0 rounded-md">
      <AvatarFallback
        class="rounded-md bg-gradient-to-br from-violet-600 to-violet-400 text-white"
      >
        <Crown class="size-3.5" aria-hidden="true" />
      </AvatarFallback>
    </Avatar>
    <span class="flex min-w-0 flex-1 flex-col">
      <span class="flex min-w-0 items-center gap-1.5">
        <span class="truncate text-xs font-semibold">
          {{ props.manager.name }}
        </span>
        <Badge
          variant="outline"
          class="shrink-0 border-violet-500/40 bg-violet-500/10 text-xs text-violet-600 dark:text-violet-400"
        >
          Manager
        </Badge>
      </span>
      <span class="truncate text-xs text-muted-foreground">
        {{ props.manager.runtime || 'qwenpaw' }} ·
        {{ props.manager.model || '-' }}
      </span>
    </span>
    <StatusDot :phase="props.manager.state" />
  </button>
</template>
