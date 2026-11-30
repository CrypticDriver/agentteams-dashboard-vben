<script setup lang="ts">
import type { Invite } from '@/lib/matrix-invite-store';

import { computed, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { matrixApi } from '@/lib/matrix-api';
import { useInviteStore } from '@/lib/matrix-invite-store';
import { useMatrixStore } from '@/lib/matrix-store';
import { AlertCircle, Check, Inbox as InboxIcon, X } from '@lucide/vue';

import { shortUserId } from './chat-room-sidebar';

/**
 * F-4 / 需求 4.4: pending Matrix invites, rendered above the joined room
 * list. Each row exposes accept/reject buttons that hit the dashboard's
 * server-side join/leave proxy (matrixApi.joinRoom / leaveRoom). On a 4xx
 * response we surface `errcode`/`error` inline; on success the sync loop
 * drops the entry automatically.
 */
const invites = useInviteStore((s) => s.invites);
const homeserver = useMatrixStore((s) => s.homeserver);
const accessToken = useMatrixStore((s) => s.accessToken);
const list = computed(() =>
  Object.values(invites.value).toSorted(
    (a, b) => (b.originTs ?? 0) - (a.originTs ?? 0),
  ),
);
const errors = ref<Record<string, string>>({});
const pending = ref<Record<string, 'join' | 'leave' | undefined>>({});

function clearError(roomId: string) {
  const next = { ...errors.value };
  Reflect.deleteProperty(next, roomId);
  errors.value = next;
}

function clearPending(roomId: string) {
  const next = { ...pending.value };
  Reflect.deleteProperty(next, roomId);
  pending.value = next;
}

async function callJoin(inv: Invite) {
  const hs = homeserver.value;
  const token = accessToken.value;
  if (!hs || !token) return;
  pending.value = { ...pending.value, [inv.roomId]: 'join' };
  clearError(inv.roomId);
  try {
    await matrixApi.joinRoom(hs, token, inv.roomId);
  } catch (error_) {
    const detail = error_ instanceof Error ? error_.message : String(error_);
    errors.value = { ...errors.value, [inv.roomId]: detail };
  } finally {
    clearPending(inv.roomId);
  }
}

async function callLeave(inv: Invite) {
  const hs = homeserver.value;
  const token = accessToken.value;
  if (!hs || !token) return;
  pending.value = { ...pending.value, [inv.roomId]: 'leave' };
  clearError(inv.roomId);
  try {
    await matrixApi.leaveRoom(hs, token, inv.roomId);
    // 成功拒绝：从本地缓存移除（sync loop 也会清，但等不到下一次 sync）
    useInviteStore.getState().dropByRoomId(inv.roomId);
  } catch (error_) {
    const detail = error_ instanceof Error ? error_.message : String(error_);
    errors.value = { ...errors.value, [inv.roomId]: detail };
  } finally {
    clearPending(inv.roomId);
  }
}

// HITL card may request a jump to the inbox — render the inbox row visible
// regardless of sortMode. (Atomic consumer pattern.) 原版在每次渲染时取走
// 标记；这里同样在渲染时取，另外订阅标记本身：侧栏已挂载时才置位也能触发
// 一次重渲染去消费它。
const jumpFlag = useInviteStore((s) => s.pendingInboxJump);
const renderTick = ref(0);
watch(jumpFlag, (flag) => {
  if (flag) renderTick.value += 1;
});

function visibleAt(_tick: number): boolean {
  const jumped = useInviteStore.getState().takePendingInbox();
  return jumped || list.value.length > 0;
}
</script>

<template>
  <div
    v-if="visibleAt(renderTick)"
    class="mx-1.5 mb-1.5 rounded-md border border-sky-500/30 bg-sky-500/5 p-1.5"
  >
    <p
      class="flex items-center gap-1 px-1 py-1 text-xs font-semibold tracking-wide text-sky-600 dark:text-sky-400"
    >
      <InboxIcon class="w-3 h-3" aria-hidden="true" />
      待接受的邀请 {{ list.length }}
    </p>
    <p v-if="list.length === 0" class="px-2 py-1 text-xs text-muted-foreground">
      没有待处理的邀请
    </p>
    <template v-else>
      <div
        v-for="inv in list"
        :key="inv.roomId"
        class="px-1.5 py-1 rounded hover:bg-sky-500/10"
      >
        <div class="text-xs font-medium truncate" :title="inv.roomId">
          {{ inv.roomName || inv.roomId }}
        </div>
        <div class="text-xs text-muted-foreground truncate">
          来自 {{ shortUserId(inv.sender) || inv.sender }}
        </div>
        <div
          v-if="errors[inv.roomId]"
          class="mt-1 flex items-start gap-1 text-xs text-destructive"
        >
          <AlertCircle class="w-3 h-3 mt-0.5 shrink-0" aria-hidden="true" />
          <span class="break-all">{{ errors[inv.roomId] }}</span>
        </div>
        <div class="mt-1 flex items-center gap-1">
          <Button
            size="sm"
            variant="outline"
            class="h-6 px-1.5 text-xs"
            :disabled="!!pending[inv.roomId]"
            @click="callJoin(inv)"
          >
            <Check class="w-3 h-3" aria-hidden="true" />
            接受
          </Button>
          <Button
            size="sm"
            variant="ghost"
            class="h-6 px-1.5 text-xs"
            :disabled="!!pending[inv.roomId]"
            @click="callLeave(inv)"
          >
            <X class="w-3 h-3" aria-hidden="true" />
            拒绝
          </Button>
        </div>
      </div>
    </template>
  </div>
</template>
