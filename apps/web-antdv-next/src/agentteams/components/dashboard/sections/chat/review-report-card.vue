<script setup lang="ts">
import type {
  ReviewVerdict,
  RuntimeReviewIssue,
  RuntimeReviewReportBlock,
} from '@/lib/a2ui/protocol';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useMatrixStore } from '@/lib/matrix-store';
import {
  fetchRoomState,
  parseReleaseRecords,
  parseSpaceConfig,
  sendReleaseRecord,
  sendSpaceConfig,
} from '@/lib/release-record';
import {
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Send,
  Zap,
} from '@lucide/vue';
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query';

/**
 * 结构化审查报告卡（PRD F3.1/F3.2/F3.4）。
 *
 * - 报告：verdict + 轮次徽标 + 问题列表（分级/位置/复现/责任节点），
 *   一键折叠为摘要；问题项单条勾选。
 * - 修复派单（F3.2，G2 降级）：勾选问题项生成结构化指令消息发回房间
 *   （任务创建依赖上游契约，派单先以消息形态由 Manager 消费），标注轮次。
 * - 放行（F3.3）：verdict=pass 时放行动作写入房间状态事件
 *   （com.agentteams.release）并落审计，联动工件卡三态。
 * - 自动放行（F3.4）：管理员按空间显式开启（默认关）；pass + 开启时提示
 *   放行入口（同一轮次幂等）。
 */
const props = defineProps<{
  /** 原报告事件 id（修复派单消息引用）。 */
  eventId?: string;
  /** 派单/放行说明等以消息发回房间的降级通道。 */
  onSend?: (_text: string) => void;
  payload: RuntimeReviewReportBlock['payload'];
}>();

const VERDICT_META: Record<
  ReviewVerdict,
  { className: string; label: string }
> = {
  pass: {
    label: '审查通过',
    className:
      'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  },
  revision_needed: {
    label: '需修订',
    className:
      'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-400',
  },
  blocked: {
    label: '阻塞',
    className: 'border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-400',
  },
};

const SEVERITY_LABELS: Record<RuntimeReviewIssue['severity'], string> = {
  blocker: '阻断',
  suggestion: '建议',
};

const SEVERITY_STYLES: Record<RuntimeReviewIssue['severity'], string> = {
  blocker: 'border-red-500/40 bg-red-500/15 text-red-700 dark:text-red-400',
  suggestion:
    'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-400',
};

// 报告卡所在房间 = 当前活跃房间（聊天面板内渲染；话题面板同房间）。
const activeRoomId = useRoomMetaStore((s) => s.activeRoomId);
const roomId = computed(() => activeRoomId.value ?? undefined);
const userLevel = useAgentTeamsStore((s) => s.userLevel);
const currentUserId = useMatrixStore((s) => s.userId);
const queryClient = useQueryClient();
const expanded = ref(true);
const checked = ref<Set<string>>(new Set());

const verdict = computed(() => VERDICT_META[props.payload.verdict]);
const blockers = computed(() =>
  props.payload.issues.filter((i) => i.severity === 'blocker'),
);
const suggestions = computed(() =>
  props.payload.issues.filter((i) => i.severity === 'suggestion'),
);

// 放行历史 + 空间配置（同一 state 查询，15s 口径）。
const stateQuery = useQuery({
  queryKey: computed(() => ['room-release-state', roomId.value]),
  queryFn: () => fetchRoomState(roomId.value!),
  enabled: () => Boolean(roomId.value),
  refetchInterval: 15_000,
  staleTime: 5000,
  retry: false,
});
const releaseRecords = computed(() =>
  roomId.value ? parseReleaseRecords(stateQuery.data.value) : [],
);
const spaceConfig = computed(() =>
  roomId.value ? parseSpaceConfig(stateQuery.data.value) : null,
);
const autoRelease = computed(() => spaceConfig.value?.auto_release === true);
const releasedThisRound = computed(() =>
  releaseRecords.value.some(
    (r) => r.action === 'release' && r.round === props.payload.round,
  ),
);

const {
  mutate: writeState,
  isPending: writePending,
  isError: writeFailed,
  error: writeError,
} = useMutation({
  mutationFn: async (action: 'release' | 'revoke' | 'toggle-auto') => {
    const room = roomId.value;
    if (!room) throw new Error('no room');
    await (action === 'toggle-auto'
      ? sendSpaceConfig(room, {
          auto_release: !autoRelease.value,
          updated_by: currentUserId.value ?? 'unknown',
        })
      : sendReleaseRecord(room, {
          action,
          ...(props.payload.project_id
            ? { project_id: props.payload.project_id }
            : {}),
          round: props.payload.round,
          actor: currentUserId.value ?? 'unknown',
        }));
  },
  onSuccess: () => {
    void queryClient.invalidateQueries({
      queryKey: ['room-release-state', roomId.value],
    });
  },
});

const writeErrorMessage = computed(() =>
  writeError.value instanceof Error ? writeError.value.message : '写入失败',
);

function toggleIssue(id: string) {
  const next = new Set(checked.value);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  checked.value = next;
}

function dispatchFix() {
  const picked = props.payload.issues.filter((i) => checked.value.has(i.id));
  if (picked.length === 0 || !props.onSend) return;
  const lines = picked.map((issue, i) => {
    const parts = [
      `${i + 1}. [${SEVERITY_LABELS[issue.severity]}] ${issue.anchor ?? issue.id}`,
      issue.repro ? `   复现：${issue.repro}` : null,
      issue.owner_node ? `   责任节点：${issue.owner_node}` : null,
    ].filter(Boolean);
    return (parts as string[]).join('\n');
  });
  const text = [
    `【修复派单 · 第 ${props.payload.round} 轮】`,
    `请处理以下 ${picked.length} 个审查问题${props.eventId ? `（原报告事件 ${props.eventId}）` : ''}：`,
    '',
    ...lines,
  ].join('\n');
  props.onSend(text);
}

const autoReleaseHint = computed(
  () =>
    autoRelease.value &&
    props.payload.verdict === 'pass' &&
    !releasedThisRound.value,
);
</script>

<template>
  <Card
    class="my-2 w-[min(100%,56rem)] max-w-full border-l-4 border-l-sky-500 py-4"
  >
    <CardHeader class="gap-2 px-4 py-0">
      <div class="flex items-center justify-between gap-3">
        <CardTitle class="flex items-center gap-2 text-sm">
          <ClipboardCheck
            class="h-4 w-4 text-sky-600 dark:text-sky-400"
            aria-hidden="true"
          />
          {{ payload.title || '审查报告' }}
          <Badge variant="outline" class="text-xs">
            第 {{ payload.round }} 轮
          </Badge>
        </CardTitle>
        <div class="flex items-center gap-1.5">
          <Badge variant="outline" :class="`text-xs ${verdict.className}`">
            {{ verdict.label }}
          </Badge>
          <button
            type="button"
            class="text-muted-foreground hover:text-foreground transition-colors"
            :title="expanded ? '折叠为摘要' : '展开全部问题'"
            :aria-expanded="expanded"
            @click="expanded = !expanded"
          >
            <ChevronDown
              v-if="expanded"
              class="h-3.5 w-3.5"
              aria-hidden="true"
            />
            <ChevronRight v-else class="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <!-- 摘要行（折叠态可见） -->
      <p class="text-xs text-muted-foreground">
        {{ blockers.length }} 阻断 · {{ suggestions.length }} 建议{{
          payload.summary ? ` · ${payload.summary}` : ''
        }}
      </p>
    </CardHeader>

    <CardContent v-if="expanded" class="space-y-2 px-4 pt-3">
      <label
        v-for="issue in payload.issues"
        :key="issue.id"
        :class="`flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors ${
          checked.has(issue.id)
            ? 'border-sky-500/60 bg-sky-500/10'
            : 'border-border/60 hover:bg-accent/50'
        }`"
      >
        <input
          type="checkbox"
          :checked="checked.has(issue.id)"
          class="mt-0.5 h-3.5 w-3.5 shrink-0 accent-sky-600"
          :aria-label="`勾选问题 ${issue.anchor ?? issue.id}`"
          @change="toggleIssue(issue.id)"
        />
        <span class="min-w-0 flex-1 space-y-0.5">
          <span class="flex items-center gap-1.5 flex-wrap">
            <Badge
              variant="outline"
              :class="`text-xs shrink-0 ${SEVERITY_STYLES[issue.severity]}`"
            >
              {{ SEVERITY_LABELS[issue.severity] }}
            </Badge>
            <span class="font-medium">{{ issue.anchor ?? issue.id }}</span>
          </span>
          <span v-if="issue.repro" class="block text-xs text-muted-foreground">
            复现：{{ issue.repro }}
          </span>
          <span
            v-if="issue.owner_node"
            class="block text-xs text-muted-foreground"
          >
            责任节点：<span class="font-mono">{{ issue.owner_node }}</span>
          </span>
        </span>
      </label>

      <div class="flex items-center gap-2 pt-1 flex-wrap">
        <Button
          variant="outline"
          size="sm"
          class="h-7 gap-1 px-3 text-xs"
          :disabled="checked.size === 0 || !onSend"
          title="勾选问题项生成修复派单消息（由 Manager 消费）"
          @click="dispatchFix"
        >
          <Send class="h-3 w-3" aria-hidden="true" />
          派发修复{{ checked.size > 0 ? `（${checked.size}）` : '' }}
        </Button>

        <template v-if="roomId && userLevel >= 2">
          <Badge
            v-if="releasedThisRound"
            variant="outline"
            class="text-xs border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
          >
            本轮已放行
          </Badge>
          <Button
            v-else-if="payload.verdict === 'pass'"
            variant="outline"
            size="sm"
            class="h-7 gap-1 px-3 text-xs"
            :disabled="writePending"
            title="人工放行（写入房间状态事件并落审计）"
            @click="writeState('release')"
          >
            放行
          </Button>
        </template>

        <span
          v-if="roomId && userLevel >= 3"
          class="ml-auto flex items-center gap-1.5 text-xs text-muted-foreground"
        >
          <Zap class="h-3 w-3" aria-hidden="true" />
          自动放行
          <Switch
            :checked="autoRelease"
            :disabled="writePending"
            aria-label="自动放行（按空间，管理员）"
            @update:checked="writeState('toggle-auto')"
          />
        </span>
      </div>

      <p
        v-if="writeFailed"
        role="alert"
        class="text-xs text-red-600 dark:text-red-400"
      >
        {{ writeErrorMessage }}
      </p>

      <p
        v-if="autoReleaseHint && userLevel >= 2"
        class="rounded bg-emerald-500/10 px-2 py-1.5 text-xs text-emerald-700 dark:text-emerald-400"
      >
        自动放行已开启且本轮审查通过 ——
        点击上方「放行」确认（同一轮次幂等，不会重复放行）。
      </p>
    </CardContent>
  </Card>
</template>
