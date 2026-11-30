<script setup lang="ts">
import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { usePendingTally } from '@/hooks/use-pending-tally';
import { useSectionStore } from '@/lib/section-store';
import { BellRing } from '@lucide/vue';

/**
 * 待办聚合横幅（PRD F4.3）：「N 条待你处理」按优先级聚合 ——
 * 待干预 > 待审批/邀请 > @我的；点击直达我的工作台；可关闭（本会话）。
 * 数据源 = 现有 Matrix /sync 驱动的 store（不承诺统一 SSE，§8.2 G5）。
 */

// C-1：分项与总数取自同一个 selector，横幅里的数字与导航徽标、
// 我的工作台永远一致（以前三处各算一套）。
const tally = usePendingTally();

const parts = computed(() => {
  const { interventions, approvals, invites, mentionRooms } = tally.value;
  const approvalCount = approvals + invites;
  const list: string[] = [];
  if (interventions > 0) list.push(`${interventions} 条待干预`);
  if (approvalCount > 0) list.push(`${approvalCount} 条待审批`);
  if (mentionRooms > 0) list.push(`${mentionRooms} 个房间 @你`);
  return list;
});

function handleOpen() {
  useSectionStore.getState().setActiveSection('my-workbench');
}
</script>

<template>
  <div
    v-if="tally.total !== 0"
    role="status"
    class="flex items-center gap-2 px-4 py-1.5 text-xs bg-sky-500/10 border-b border-sky-500/20 text-sky-700 dark:text-sky-400"
  >
    <BellRing class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
    <span class="flex-1 truncate">
      {{ tally.total }} 条待你处理（{{ parts.join(' · ') }}）
    </span>
    <Button
      variant="ghost"
      size="sm"
      class="h-5 px-2 text-xs text-inherit hover:bg-sky-500/20"
      @click="handleOpen"
    >
      去处理
    </Button>
  </div>
</template>
