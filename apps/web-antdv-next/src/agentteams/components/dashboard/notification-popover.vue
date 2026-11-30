<script setup lang="ts">
import type { Notification } from '@/lib/notification-store';

import type { Component } from 'vue';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { getHash, setHash } from '@/core/router-bridge';
import { roomHash } from '@/lib/nav-hash';
import { hasNotificationTarget } from '@/lib/notification-nav';
import { useNotificationStore } from '@/lib/notification-store';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Check,
  CheckCircle2,
  Info,
  Trash2,
  XCircle,
} from '@lucide/vue';
import { formatDistanceToNow } from 'date-fns';
import { zhCN } from 'date-fns/locale';

const typeIcons: Record<string, Component> = {
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  info: Info,
};

const typeColors: Record<string, string> = {
  success: 'text-emerald-500',
  error: 'text-red-500',
  warning: 'text-amber-500',
  info: 'text-cyan-500',
};

const notifications = useNotificationStore((state) => state.notifications);
const count = computed(
  () => notifications.value.filter((item) => !item.read).length,
);
// 跳完要把气泡关掉，所以 open 由本组件持有（原来是非受控，关不掉）。
const open = ref(false);

function markAllRead() {
  useNotificationStore.getState().markAllRead();
}

function clearAll() {
  useNotificationStore.getState().clearAll();
}

/**
 * 通知点击的跳转（原版 `lib/notification-nav.ts` 的 `openNotificationTarget`）：
 * 房间类通知优先用 `roomId` 拼分层深链，其余走生产者写入的 `actionUrl`。
 * 转写后 hash 是路由桥的虚拟 hash，这里用 `getHash()` / `setHash()` 读写。
 *
 * 返回 false 表示这条通知没有可跳转的上下文（只标记已读）；目标与当前一致时
 * 视为「已经在上下文里」，返回 true。
 */
function openTarget(notification: Notification): boolean {
  let target: null | string = null;
  if (notification.roomId) {
    target = roomHash(notification.roomId);
  } else if (notification.actionUrl?.startsWith('#')) {
    target = notification.actionUrl;
  }
  if (!target) return false;
  if (getHash() !== target) setHash(target);
  return true;
}

function handleClick(notification: Notification) {
  useNotificationStore.getState().markAsRead(notification.id);
  if (openTarget(notification)) open.value = false;
}

function badgeVariant(type: Notification['type']) {
  if (type === 'success') return 'default';
  if (type === 'error') return 'destructive';
  if (type === 'warning') return 'secondary';
  return 'outline';
}

function badgeLabel(type: Notification['type']) {
  if (type === 'success') return '成功';
  if (type === 'error') return '错误';
  if (type === 'warning') return '警告';
  return '信息';
}
</script>

<template>
  <Popover v-model:open="open">
    <PopoverTrigger>
      <Button
        variant="ghost"
        size="icon"
        class="h-9 w-9 relative"
        :aria-label="`通知（${count} 条未读）`"
      >
        <Bell class="w-4 h-4" aria-hidden="true" />
        <span
          v-if="count > 0"
          class="absolute -top-0.5 -right-0.5 h-4 w-4 rounded-full bg-destructive text-destructive-foreground text-xs flex items-center justify-center"
        >
          {{ count > 9 ? '9+' : count }}
        </span>
      </Button>
    </PopoverTrigger>
    <PopoverContent class="w-80 p-0" align="end">
      <div class="flex items-center justify-between p-3 border-b">
        <span class="font-medium text-sm">通知</span>
        <div class="flex gap-1">
          <Button
            variant="ghost"
            size="sm"
            class="h-7 text-xs"
            @click="markAllRead"
          >
            <Check class="w-3 h-3 mr-1" />
            全部已读
          </Button>
          <Button
            variant="ghost"
            size="sm"
            class="h-7 text-xs"
            @click="clearAll"
          >
            <Trash2 class="w-3 h-3 mr-1" />
            清空
          </Button>
        </div>
      </div>
      <!-- Native overflow scroll: Radix ScrollArea's focusable viewport
           paints a ring that gets clipped into stray edge stripes. -->
      <div class="max-h-96 overflow-y-auto custom-scrollbar">
        <div
          v-if="notifications.length === 0"
          class="p-6 text-center text-sm text-muted-foreground"
        >
          暂无通知
        </div>
        <div v-else class="divide-y">
          <button
            v-for="n in notifications"
            :key="n.id"
            type="button"
            class="block w-full p-3 text-left text-sm transition-colors hover:bg-accent focus-visible:bg-accent"
            :class="
              n.read ? '' : 'border-l-2 border-l-primary bg-primary/[0.04]'
            "
            @click="handleClick(n)"
          >
            <div class="flex items-start gap-2">
              <component
                :is="typeIcons[n.type] || Info"
                class="w-4 h-4 mt-0.5 shrink-0"
                :class="typeColors[n.type] || 'text-muted-foreground'"
              />
              <div class="flex-1 min-w-0">
                <div class="flex items-start justify-between gap-2">
                  <p
                    class="font-medium"
                    :class="
                      n.read ? 'text-muted-foreground' : 'text-foreground'
                    "
                  >
                    {{ n.title }}
                  </p>
                  <Badge
                    :variant="badgeVariant(n.type)"
                    class="text-xs shrink-0"
                  >
                    {{ badgeLabel(n.type) }}
                  </Badge>
                </div>
                <p class="text-xs text-muted-foreground truncate mt-0.5">
                  {{ n.message }}
                </p>
              </div>
            </div>
            <div class="mt-1 ml-6 flex items-center justify-between gap-2">
              <p class="text-xs text-muted-foreground">
                {{
                  formatDistanceToNow(n.timestamp, {
                    addSuffix: true,
                    locale: zhCN,
                  })
                }}
              </p>
              <span
                v-if="hasNotificationTarget(n)"
                class="inline-flex items-center gap-0.5 text-xs text-primary"
              >
                查看上下文
                <ArrowRight class="h-3 w-3" aria-hidden="true" />
              </span>
            </div>
          </button>
        </div>
      </div>
    </PopoverContent>
  </Popover>
</template>
