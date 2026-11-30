<script setup lang="ts">
import type { Notification } from '@/lib/notification-store';

import type { Component } from 'vue';

import { computed } from 'vue';

import { AlertTriangle, CheckCircle2, Info, XCircle } from '@lucide/vue';

import { formatActivityTime } from '../overview-section';

const props = defineProps<{ notification: Notification }>();

const iconMap: Record<
  Notification['type'],
  { class: string; icon: Component }
> = {
  success: {
    icon: CheckCircle2,
    class: 'w-4 h-4 text-emerald-500 flex-shrink-0',
  },
  error: { icon: XCircle, class: 'w-4 h-4 text-red-500 flex-shrink-0' },
  warning: {
    icon: AlertTriangle,
    class: 'w-4 h-4 text-amber-500 flex-shrink-0',
  },
  info: { icon: Info, class: 'w-4 h-4 text-blue-500 flex-shrink-0' },
};

const entry = computed(() => iconMap[props.notification.type]);

const timeStr = computed(() =>
  formatActivityTime(props.notification.timestamp, Date.now()),
);
</script>

<template>
  <div
    class="flex items-start gap-2.5 py-2 px-2 rounded-lg hover:bg-accent/50 transition-colors"
  >
    <component :is="entry.icon" :class="entry.class" />
    <div class="min-w-0 flex-1">
      <p class="text-sm font-medium truncate">{{ notification.title }}</p>
      <p class="text-xs text-muted-foreground truncate">
        {{ notification.message }}
      </p>
    </div>
    <span
      class="text-xs text-muted-foreground whitespace-nowrap flex-shrink-0"
      v-text="timeStr"
    ></span>
  </div>
</template>
