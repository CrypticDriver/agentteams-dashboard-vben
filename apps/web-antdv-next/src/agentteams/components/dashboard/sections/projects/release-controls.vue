<script setup lang="ts">
import type { ReleaseRecord } from '@/lib/release-record';

import { computed, ref } from 'vue';

import ArtifactStateBadge from '@/components/dashboard/sections/projects/artifact-state-badge.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { artifactStateFromTask } from '@/lib/artifact-state';
import { useMatrixStore } from '@/lib/matrix-store';
import {
  fetchRoomState,
  latestReleaseForTask,
  parseReleaseRecords,
  sendReleaseRecord,
} from '@/lib/release-record';
import { CircleCheck, RotateCcw } from '@lucide/vue';
import { useQuery, useQueryClient } from '@tanstack/vue-query';

/**
 * 放行控制（PRD F3.3）：读取 `com.agentteams.release` 房间状态事件历史，
 * 显示当前工件态与放行/撤销动作（协作者及以上，附录 B：观察者只读）。
 * 动作经 BFF 写状态事件并落 release.* 审计；撤销生成新记录而非覆盖。
 */
const props = defineProps<{
  compact?: boolean;
  projectId: string;
  resultStatus?: string;
  roomId?: string;
  round?: number;
  taskId?: string;
  /** 任务归一化状态/验收结论（无放行历史时推导兜底态）。 */
  taskStatus?: string;
}>();

const userLevel = useAgentTeamsStore((s) => s.userLevel);
const currentUserId = useMatrixStore((s) => s.userId);
const queryClient = useQueryClient();
const actionError = ref<null | string>(null);

const stateQuery = useQuery({
  queryKey: computed(() => ['room-release-state', props.roomId]),
  queryFn: () => fetchRoomState(props.roomId!),
  enabled: () => Boolean(props.roomId),
  refetchInterval: 15_000,
  staleTime: 5000,
  retry: false,
});
const records = computed<ReleaseRecord[]>(() =>
  props.roomId ? parseReleaseRecords(stateQuery.data.value) : [],
);

const canAct = computed(() => Boolean(props.roomId) && userLevel.value >= 2);
const latest = computed(() =>
  latestReleaseForTask(records.value, props.taskId),
);
const released = computed(() => latest.value?.action === 'release');
const info = computed(() =>
  artifactStateFromTask(
    { status: props.taskStatus, result_status: props.resultStatus },
    records.value,
    props.taskId,
  ),
);
const releaseCount = computed(
  () => records.value.filter((r) => r.action === 'release').length,
);

async function act(action: 'release' | 'revoke') {
  const roomId = props.roomId;
  if (!roomId) return;
  actionError.value = null;
  try {
    await sendReleaseRecord(roomId, {
      action,
      project_id: props.projectId,
      ...(props.taskId ? { task_id: props.taskId } : {}),
      ...(props.round ? { round: props.round } : {}),
      actor: currentUserId.value ?? 'unknown',
    });
    await queryClient.invalidateQueries({
      queryKey: ['room-release-state', roomId],
    });
  } catch (error) {
    // Surface the failure: a silent write failure leaves the operator
    // believing the artifact was released while the room state never moved.
    actionError.value = error instanceof Error ? error.message : '放行写入失败';
  }
}
</script>

<template>
  <span class="inline-flex items-center gap-1.5 flex-wrap">
    <ArtifactStateBadge :info="info" />
    <Badge
      v-if="released"
      variant="outline"
      class="text-xs shrink-0"
      :title="`放行人 ${latest?.actor ?? ''}`"
    >
      <CircleCheck class="h-2.5 w-2.5" aria-hidden="true" />
      v{{ releaseCount }}
    </Badge>
    <template v-if="canAct">
      <Button
        v-if="released"
        variant="ghost"
        size="sm"
        class="h-5 px-1.5 text-xs text-muted-foreground hover:text-foreground"
        title="撤销放行（生成新记录，历史不覆盖）"
        @click="act('revoke')"
      >
        <RotateCcw class="h-2.5 w-2.5" aria-hidden="true" />
        撤销
      </Button>
      <Button
        v-else
        variant="outline"
        size="sm"
        class="h-5 px-1.5 text-xs"
        title="人工放行（写入房间状态事件并落审计）"
        @click="act('release')"
      >
        <CircleCheck class="h-2.5 w-2.5" aria-hidden="true" />
        放行
      </Button>
    </template>
    <span
      v-if="actionError"
      role="alert"
      class="text-xs text-red-600 dark:text-red-400"
    >
      {{ actionError }}
    </span>
    <span
      v-if="!compact && !roomId && info.state === 'released'"
      class="text-xs text-muted-foreground"
      :title="info.note"
    >
      （完成态推导）
    </span>
  </span>
</template>
