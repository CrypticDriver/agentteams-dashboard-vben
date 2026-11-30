import type { PendingTally } from '@/lib/hitl-inbox';

import type { ComputedRef } from 'vue';

import { computed } from 'vue';

import { useRoomMetaStore } from '@/hooks/use-matrix';
import { selectPendingTally, useHitlInboxStore } from '@/lib/hitl-inbox';
import { useInviteStore } from '@/lib/matrix-invite-store';

/**
 * 「等我」计数（C-1 单一口径）：待干预 / 待审批 / Matrix 邀请 / @我的房间。
 *
 * 导航徽标、待办横幅、我的工作台三处以前各算各的（有的算邀请、有的算
 * 暂停项目），同一个「N 条待处理」在不同位置数字不一样。统一走这里。
 */
export function usePendingTally(): ComputedRef<PendingTally> {
  const confirmations = useHitlInboxStore((s) => s.confirmations);
  const invites = useInviteStore((s) => s.invites);
  const roomMeta = useRoomMetaStore((s) => s.meta);

  return computed(() =>
    selectPendingTally(confirmations.value, invites.value, roomMeta.value),
  );
}
