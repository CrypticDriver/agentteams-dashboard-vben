<script setup lang="ts">
/**
 * 我的工作台（PRD F4.2）：聚合「等我」事项 —— 待处理干预/审批（HITL
 * 收件箱）、@我的消息（房间 highlight）、暂停项目；每类条目可直达上下文。
 * 优先级：待干预 > 待放行/审批 > @我（F4.3 同一口径）。
 */
import { computed, ref } from 'vue';

import SectionHeader from '@/components/dashboard/section-header.vue';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { usePendingTally } from '@/hooks/use-pending-tally';
import { selectConfirmationList, useHitlInboxStore } from '@/lib/hitl-inbox';
import {
  formatInterventionTimeout,
  partitionByAge,
  useInterventionTimeoutMs,
} from '@/lib/intervention-timeout';
import { useInviteStore } from '@/lib/matrix-invite-store';
import { openChatRoom } from '@/lib/open-chat-room';
import {
  ArrowRight,
  AtSign,
  Inbox,
  MessageSquare,
  Sparkles,
} from '@lucide/vue';

import AgedToggle from './my-workbench-section-aged-toggle.vue';
import WelcomeSteps from './welcome-steps.vue';

function formatRelative(ts: number): string {
  const diff = Date.now() - ts;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)} 分钟前`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)} 小时前`;
  return new Date(ts).toLocaleDateString('zh-CN');
}

// selector 只取 map（引用稳定），排序派生走 computed。
const confirmationsMap = useHitlInboxStore((s) => s.confirmations);
const confirmations = computed(() =>
  selectConfirmationList(confirmationsMap.value),
);
const invites = useInviteStore((s) => s.invites);
const roomMeta = useRoomMetaStore((s) => s.meta);

// 原版 `useRoomLabels()`。
const roomLabels = computed(() => {
  const labels: Record<string, string> = {};
  for (const [id, meta] of Object.entries(roomMeta.value)) {
    if (meta.roomName) labels[id] = meta.roomName;
  }
  return labels;
});

// @我的消息：房间 highlight（@提及未读）Top 列表。
const mentionedRooms = computed(() =>
  Object.entries(roomMeta.value)
    .filter(([, m]) => (m.unreadHighlightCount ?? 0) > 0)
    .toSorted(
      (a, b) =>
        (b[1].unreadHighlightCount ?? 0) - (a[1].unreadHighlightCount ?? 0),
    )
    .slice(0, 8),
);

const interventions = computed(() =>
  confirmations.value.filter((c) => c.question),
);
const approvals = computed(() =>
  confirmations.value.filter((c) => !c.question),
);
// C-4：超过等待窗口的条目默认收起来（不删不丢），卡片标题里的计数仍用全量，
// 所以用户不会以为旧的待办自动消失了。
const timeoutMs = useInterventionTimeoutMs();
const showAgedInterventions = ref(false);
const showAgedApprovals = ref(false);
const interventionAged = computed(() =>
  partitionByAge(interventions.value, timeoutMs.value),
);
const approvalAged = computed(() =>
  partitionByAge(approvals.value, timeoutMs.value),
);
const shownInterventions = computed(() =>
  showAgedInterventions.value
    ? interventions.value
    : interventionAged.value.fresh,
);
const shownApprovals = computed(() =>
  showAgedApprovals.value ? approvals.value : approvalAged.value.fresh,
);
// 「等我」总数走统一口径（C-1）：比本页分项多出 @我 一项，与导航徽标、
// 待办横幅取同一个 selector，不再各算一套。
const tally = usePendingTally();
const pendingCount = computed(() => tally.value.total);

const inviteEntries = computed(() => Object.entries(invites.value));
const inviteCount = computed(() => Object.keys(invites.value).length);
</script>

<template>
  <div class="space-y-4">
    <SectionHeader
      title="我的工作台"
      description="一屏处理全部「等我」事项 —— 待干预 > 待审批 > @我的"
    />

    <WelcomeSteps
      :visible="
        confirmations.length === 0 &&
        mentionedRooms.length === 0 &&
        inviteCount === 0
      "
    />

    <!-- 三栏看板：待干预 / 待审批+邀请 / @我，宽屏并排，窄屏回落单列 -->
    <div class="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
      <!-- 待处理干预（优先级最高） -->
      <Card class="py-3 border-l-4 border-l-status-waiting">
        <CardContent class="px-4 space-y-2">
          <p class="text-xs font-semibold flex items-center gap-1.5">
            <Inbox class="h-3.5 w-3.5 text-status-waiting" aria-hidden="true" />
            待处理干预（{{ interventions.length }}）
          </p>
          <p
            v-if="interventions.length === 0"
            class="text-xs text-muted-foreground"
          >
            没有等待你答复的执行中提问。
          </p>
          <button
            v-for="item in shownInterventions"
            :key="item.id"
            type="button"
            class="w-full text-left rounded-lg border border-status-waiting/20 bg-status-waiting/5 hover:bg-status-waiting/10 px-3 py-2 transition-colors"
            @click="openChatRoom(item.roomId)"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-medium truncate">
                {{ item.question }}
              </span>
              <span class="text-xs text-muted-foreground whitespace-nowrap">
                {{ formatRelative(item.timestamp) }}
              </span>
            </div>
            <span
              class="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"
            >
              <MessageSquare class="h-2.5 w-2.5" aria-hidden="true" />
              {{ roomLabels[item.roomId] ?? item.roomId }}
            </span>
          </button>
          <AgedToggle
            v-if="interventionAged.aged.length > 0"
            :count="interventionAged.aged.length"
            :timeout-label="formatInterventionTimeout(timeoutMs)"
            :expanded="showAgedInterventions"
            @toggle="showAgedInterventions = !showAgedInterventions"
          />
        </CardContent>
      </Card>

      <!-- 待审批 + 邀请 -->
      <Card class="py-3 border-l-4 border-l-status-blocked">
        <CardContent class="px-4 space-y-2">
          <p class="text-xs font-semibold flex items-center gap-1.5">
            <Inbox class="h-3.5 w-3.5 text-status-blocked" aria-hidden="true" />
            待审批（{{ approvals.length }}）· 邀请（{{ inviteCount }}）
          </p>
          <p
            v-if="approvals.length === 0 && inviteCount === 0"
            class="text-xs text-muted-foreground"
          >
            没有待你审批的工具请求或房间邀请。
          </p>
          <button
            v-for="item in shownApprovals"
            :key="item.id"
            type="button"
            class="w-full text-left rounded-lg border border-status-blocked/20 bg-status-blocked/5 hover:bg-status-blocked/10 px-3 py-2 transition-colors"
            @click="openChatRoom(item.roomId)"
          >
            <div class="flex items-center justify-between gap-2">
              <span class="text-sm font-medium truncate">
                工具审批 · {{ item.toolName }}
              </span>
              <span class="text-xs text-muted-foreground whitespace-nowrap">
                {{ formatRelative(item.timestamp) }}
              </span>
            </div>
            <span
              class="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground"
            >
              <MessageSquare class="h-2.5 w-2.5" aria-hidden="true" />
              {{ roomLabels[item.roomId] ?? item.roomId }}
            </span>
          </button>
          <AgedToggle
            v-if="approvalAged.aged.length > 0"
            :count="approvalAged.aged.length"
            :timeout-label="formatInterventionTimeout(timeoutMs)"
            :expanded="showAgedApprovals"
            @toggle="showAgedApprovals = !showAgedApprovals"
          />
          <button
            v-for="[roomId, invite] in inviteEntries"
            :key="roomId"
            type="button"
            class="w-full text-left rounded-lg border border-border/60 hover:bg-accent/50 px-3 py-2 transition-colors"
            @click="openChatRoom(roomId)"
          >
            <span class="text-sm font-medium">
              房间邀请 · {{ roomLabels[roomId] ?? invite.roomId ?? roomId }}
            </span>
          </button>
        </CardContent>
      </Card>

      <!-- @我的消息 -->
      <Card class="py-3">
        <CardContent class="px-4 space-y-2">
          <p class="text-xs font-semibold flex items-center gap-1.5">
            <AtSign
              class="h-3.5 w-3.5 text-muted-foreground"
              aria-hidden="true"
            />
            @我的消息（{{ mentionedRooms.length }} 个房间）
          </p>
          <p
            v-if="mentionedRooms.length === 0"
            class="text-xs text-muted-foreground"
          >
            没有未读的 @提及。
          </p>
          <button
            v-for="[roomId, meta] in mentionedRooms"
            :key="roomId"
            type="button"
            class="w-full text-left rounded-lg border border-border/60 hover:bg-accent/50 px-3 py-2 transition-colors flex items-center gap-2"
            @click="openChatRoom(roomId)"
          >
            <MessageSquare
              class="h-3 w-3 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <span class="text-sm truncate flex-1">
              {{ roomLabels[roomId] ?? meta.roomName ?? roomId }}
            </span>
            <Badge variant="outline" class="text-xs shrink-0">
              {{ meta.unreadHighlightCount }} 条 @提醒
            </Badge>
            <ArrowRight
              class="h-3 w-3 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
          </button>
        </CardContent>
      </Card>
    </div>

    <p
      v-if="pendingCount === 0 && mentionedRooms.length === 0"
      class="flex items-center gap-1.5 text-xs text-muted-foreground"
    >
      <Sparkles class="h-3.5 w-3.5" aria-hidden="true" />
      全部处理完毕。
    </p>
  </div>
</template>
