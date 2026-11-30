<script setup lang="ts">
import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/core/toast';
import {
  commentAnchorLabel,
  parseArtifactComments,
  resolveCommentThreads,
  sendArtifactComment,
  sendCommentDispatch,
} from '@/lib/artifact-comment';
import { useMatrixStore } from '@/lib/matrix-store';
import { matrixProxyFetch } from '@/lib/matrix-write';
import { CheckCheck, MessageSquareText, Send } from '@lucide/vue';
import { useQuery, useQueryClient } from '@tanstack/vue-query';

/**
 * 工件锚点评论（PRD F6.2/F6.3）：
 * - 列表（作者/时间/行锚/解决状态）+ 新增（文本工件按行锚点）；
 * - 评论即房间消息（正文进时间线），解决状态以追加事件回溯；
 * - 批量派发（G2 降级）：勾选评论生成结构化修复指令发回房间。
 */
const props = defineProps<{
  /** 当前坐标锚点（预览区点击图片时设置，E-1）。 */
  anchorCoordinate?: null | { x: number; y: number };
  /** 当前锚点行（预览区点击行号时设置）。 */
  anchorLine: null | number;
  artifact: string;
  /** 任务维度指派目标（F6.3 派单消息 @ 对象，如责任 Agent）。 */
  defaultAssignee?: string;
  roomId?: string;
}>();

// 注：评论读取走 /messages chunk（含自定义 content key），15s 轮询口径。
async function fetchRoomMessages(roomId: string): Promise<unknown> {
  const res = await matrixProxyFetch(
    `/api/matrix/rooms/${encodeURIComponent(roomId)}/messages?dir=b&limit=200`,
    { method: 'GET' },
  );
  if (!res.ok) throw new Error(`messages failed (${res.status})`);
  return res.json();
}

const queryClient = useQueryClient();
const storeUserId = useMatrixStore((s) => s.userId);
const currentUserId = computed(() => storeUserId.value ?? 'unknown');
const text = ref('');
const checked = ref(new Set<number>());
const assignee = ref(props.defaultAssignee ?? '');

const commentsQuery = useQuery({
  queryKey: computed(() => ['artifact-comments', props.roomId]),
  queryFn: () => fetchRoomMessages(props.roomId as string),
  enabled: computed(() => Boolean(props.roomId)),
  refetchInterval: 15_000,
  staleTime: 5000,
  retry: false,
});

const mine = computed(() => {
  const threads = resolveCommentThreads(
    parseArtifactComments(commentsQuery.data.value),
  );
  return threads.filter((t) => t.artifact === props.artifact);
});

const placeholder = computed(() => {
  const coordinate = props.anchorCoordinate;
  if (coordinate) {
    return `评论 (${Math.round(coordinate.x * 100)}%, ${Math.round(coordinate.y * 100)}%)…`;
  }
  return props.anchorLine === null
    ? '评论整份工件…'
    : `评论 L${props.anchorLine}…`;
});

function toggleChecked(ts: number) {
  const next = new Set(checked.value);
  if (next.has(ts)) next.delete(ts);
  else next.add(ts);
  checked.value = next;
}

async function post(action: 'comment' | 'resolve', resolvesTs?: number) {
  const roomId = props.roomId;
  if (!roomId) {
    toast.error('当前任务未绑定空间，暂无法评论');
    return;
  }
  try {
    await sendArtifactComment({
      roomId,
      artifact: props.artifact,
      body: action === 'resolve' ? '' : text.value.trim(),
      author: currentUserId.value,
      ...(props.anchorLine === null ? {} : { line: props.anchorLine }),
      ...(props.anchorCoordinate ? { coordinate: props.anchorCoordinate } : {}),
      action,
      resolvesTs,
    });
    if (action === 'comment') text.value = '';
    await queryClient.invalidateQueries({
      queryKey: ['artifact-comments', roomId],
    });
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '评论失败');
  }
}

async function dispatchSelected() {
  const roomId = props.roomId;
  if (!roomId) return;
  const picked = mine.value.filter((t) => checked.value.has(t.ts));
  if (picked.length === 0 || !assignee.value.trim()) {
    toast.error('请勾选评论并填写指派对象');
    return;
  }
  try {
    await sendCommentDispatch({
      roomId,
      artifact: props.artifact,
      assignee: assignee.value,
      comments: picked,
      dispatchedBy: currentUserId.value,
    });
    checked.value = new Set();
    toast.success(`已派发 ${picked.length} 条评论给 @${assignee.value.trim()}`);
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '派发失败');
  }
}
</script>

<template>
  <div
    class="rounded-md border bg-muted/20 p-2.5 space-y-2"
    data-testid="artifact-comments"
  >
    <p
      class="flex items-center gap-1.5 text-xs font-medium text-muted-foreground"
    >
      <MessageSquareText class="h-3.5 w-3.5" aria-hidden="true" />
      评论（{{ mine.length }}）
      <span v-if="!roomId" class="text-xs">· 未绑定空间，只读</span>
    </p>

    <div class="space-y-1 max-h-40 overflow-y-auto custom-scrollbar">
      <label
        v-for="t in mine"
        :key="t.ts"
        class="flex items-start gap-2 rounded border border-border/50 px-2 py-1 text-xs"
      >
        <input
          type="checkbox"
          class="mt-0.5 h-3 w-3 accent-sky-600"
          :checked="checked.has(t.ts)"
          :aria-label="`勾选评论 ${t.body.slice(0, 12)}`"
          @change="toggleChecked(t.ts)"
        />
        <span class="min-w-0 flex-1">
          <span class="flex items-center gap-1.5 flex-wrap">
            <Badge
              v-if="t.line !== undefined || t.coordinate"
              variant="outline"
              class="text-xs px-1"
            >
              {{ commentAnchorLabel(t) }}
            </Badge>
            <span>{{ t.body }}</span>
          </span>
          <span class="block text-xs text-muted-foreground">
            {{ t.author }} ·
            {{ new Date(t.ts).toLocaleTimeString('zh-CN', { hour12: false }) }}
            <Badge
              v-if="t.resolvedBy"
              variant="outline"
              class="ml-1 text-xs border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
            >
              已解决（{{ t.resolvedBy }}）
            </Badge>
          </span>
        </span>
        <Button
          v-if="!t.resolvedBy && roomId"
          variant="ghost"
          size="sm"
          class="h-4 px-1 text-xs text-muted-foreground"
          title="标记解决（追加事件，可回溯）"
          @click="void post('resolve', t.ts)"
        >
          <CheckCheck class="h-2.5 w-2.5" aria-hidden="true" />
          解决
        </Button>
      </label>
      <p v-if="mine.length === 0" class="text-xs text-muted-foreground">
        暂无评论。文本工件可点击行号定位锚点。
      </p>
    </div>

    <div v-if="roomId" class="flex items-center gap-1.5">
      <Input
        v-model:value="text"
        :placeholder="placeholder"
        class="h-7 flex-1 text-xs"
        aria-label="评论内容"
      />
      <Button
        size="sm"
        class="h-7 px-2.5 text-xs"
        :disabled="!text.trim()"
        @click="void post('comment')"
      >
        <Send class="h-3 w-3" aria-hidden="true" />
      </Button>
    </div>

    <div v-if="roomId && mine.length > 0" class="flex items-center gap-1.5">
      <Input
        v-model:value="assignee"
        placeholder="指派给 Agent（名字）"
        class="h-7 w-40 text-xs"
        aria-label="指派对象"
      />
      <Button
        variant="outline"
        size="sm"
        class="h-7 text-xs"
        :disabled="checked.size === 0 || !assignee.trim()"
        title="勾选评论批量派发（结构化指令消息，由 Manager 消费）"
        @click="void dispatchSelected()"
      >
        批量派发（{{ checked.size }}）
      </Button>
    </div>
  </div>
</template>
