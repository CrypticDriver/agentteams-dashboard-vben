<script setup lang="ts">
import type {
  AgentPresenceCardProps,
  PresenceNode,
} from './agent-presence-card';

import { computed, ref } from 'vue';

import { Badge } from '@/components/ui/badge';
import { PopoverContent } from '@/components/ui/popover';
import { hashHref, setHash } from '@/core/router-bridge';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import {
  useSessionTick,
  useWorkerAgentStatusMap,
} from '@/hooks/use-worker-session-state';
import { getProjectWorkflow } from '@/lib/agentteams-projects-api';
import {
  isProjectMiss,
  workflowLiveFromProject,
} from '@/lib/chat-workflow-live';
import { selectConfirmationList, useHitlInboxStore } from '@/lib/hitl-inbox';
import { roomHash, tasksHash } from '@/lib/nav-hash';
import { statusBadgeClass } from '@/lib/status-tokens';
import { selectTaskList, useTaskStore } from '@/lib/task-store';
import { Bot, ExternalLink } from '@lucide/vue';
import { useQuery } from '@tanstack/vue-query';

import {
  assignedToMatches,
  buildHeaderChip,
  buildPresenceRows,
  pickAgentNode,
} from './agent-presence-card';

/**
 * 卡片内容层：数据全部自取，不要求 MessageBubble/ChatRoom 多传任何 prop。
 * 只有外壳把卡打开时才挂载，所以这里的心跳表、任务表与项目 overlay 订阅
 * 都是「用户真的看了这一眼」之后才存在。
 */
const props = defineProps<{
  /**
   * 键盘打开时把焦点交给卡内链接，鼠标 hover 不抢焦点。
   * 同原版：原版把它写成 `<a autoFocus>`，而 React 只对 button/input/select/
   * textarea 执行 autoFocus，链接上不生效——所以这里同样不移动焦点。
   */
  autoFocusLink: boolean;
  sender: string;
  senderLabel: string;
  senderStatus?: AgentPresenceCardProps['senderStatus'];
  workerName: string;
}>();

const emit = defineEmits<{
  /** 指针移进卡片：取消待关闭计时。 */
  arrive: [];
  close: [];
  /** 指针移出 / 焦点离开卡片：延后关闭（留出从头像走到卡上的余量）。 */
  depart: [];
}>();

const popoverRef = ref<InstanceType<typeof PopoverContent> | null>(null);
defineExpose({
  /** 面板 DOM（外壳判断「焦点是不是进了卡片」用）。 */
  el: computed<HTMLElement | null>(() => popoverRef.value?.el ?? null),
});

// 共享 60s 时钟（与状态点同一口径）：时长/「X 分钟前」随它一起走，
// 卡片不自己开定时器。
const now = useSessionTick();
// 心跳状态表按 MXID 归人；老 Controller 的条目字段全 undefined。
const statusMap = useWorkerAgentStatusMap();
const status = computed(() => statusMap.value[props.sender]);
const activeRoomId = useRoomMetaStore((s) => s.activeRoomId);
const roomId = computed(() => activeRoomId.value ?? undefined);
const tasks = useTaskStore((s) => s.tasks);
const confirmations = useHitlInboxStore((s) => s.confirmations);

// 本房间最近一次更新的工作流消息（TaskStore 由全局 /sync 写入）。房间级：
// 底座没有「按 Agent 查任务」的服务端接口，能归属的只有节点上的 assignedTo。
const roomTask = computed(() => {
  if (!roomId.value) return undefined;
  return selectTaskList(tasks.value).find(
    (task) => task.roomId === roomId.value,
  );
});

// 项目正源 overlay（节点名 / 责任人 / 节点状态）。queryKey 与接力卡和
// RoomTasksPanel 完全一致 → 同房间命中同一份缓存，不新增一轮轮询；
// runId 不是项目（404/409/400）→ isProjectMiss 停探，回退消息快照。
const { data: project } = useQuery({
  queryKey: computed(() => [
    'chat-workflow-live',
    String(roomTask.value?.runId ?? ''),
  ]),
  queryFn: () =>
    getProjectWorkflow(String(roomTask.value?.runId), { includeTasks: true }),
  enabled: () => !!roomTask.value?.runId,
  retry: false,
  staleTime: 5000,
  refetchInterval: (query) =>
    isProjectMiss(query.state.error) ? false : 15_000,
});

// 待确认工具：只认「这个 Agent 引起」的那些（事件发送者就是它，或
// triggeredBy 写了它的名字）；别人的待确认不该出现在它的卡上。
const pendingToolName = computed(() => {
  if (!roomId.value) return null;
  const mine = selectConfirmationList(confirmations.value).find(
    (item) =>
      item.roomId === roomId.value &&
      (item.sender === props.sender ||
        assignedToMatches(item.triggeredBy, props.workerName)),
  );
  return mine?.toolName ?? null;
});

const enriched = computed(() => {
  const live = project.value ? workflowLiveFromProject(project.value) : null;
  const steps =
    live && live.steps.length > 0 ? live.steps : (roomTask.value?.steps ?? []);
  const owned = pickAgentNode(steps, props.workerName);
  if (owned) return { node: owned, projectId: live?.projectId };
  // 归属不上就老实给房间级，并让 buildPresenceRows 挂上「房间级」徽标。
  const roomNode: null | PresenceNode = roomTask.value
    ? {
        scope: 'room',
        title: roomTask.value.title,
        status: roomTask.value.status,
      }
    : null;
  return { node: roomNode, projectId: live?.projectId };
});

const rows = computed(() =>
  buildPresenceRows({
    status: status.value,
    node: enriched.value.node,
    pendingToolName: pendingToolName.value,
    now: now.value,
  }),
);

// 一条直达链接：项目 overlay 认出来的 project_id 最可信，其次用房间任务的
// runId（项目工作流卡的 runId 就是项目 id；workerflow 的 run-xxxx 认不出来时，
// 任务看板按 isStaleProjectSelection 忽略未知选中，落点是「打开看板」）。
const link = computed(() => {
  const projectTarget = enriched.value.projectId ?? roomTask.value?.runId;
  if (projectTarget)
    return { hash: tasksHash(projectTarget), label: '在任务看板打开' };
  if (roomId.value)
    return { hash: roomHash(roomId.value), label: '在本空间查看' };
  return null;
});

const chip = computed(() =>
  rows.value.length > 0
    ? buildHeaderChip(status.value, props.senderStatus)
    : null,
);

function onLinkClick(event: MouseEvent, hash: string) {
  // 单一导航路径约定（与 mobile-quick-bar / header 同一口径）：
  // 只写 hash，剩下的交给路由桥解析，卡片自己绝不调 setActiveSection。
  // href 仍然保留，右键拷贝链接时指向同一个落点。
  event.preventDefault();
  setHash(hash);
  emit('close');
}
</script>

<template>
  <!-- 焦点不交给面板：不让弹层在 hover 打开时抢走焦点——那会让每条消息的
       鼠标悬停都在跳焦点。 -->
  <PopoverContent
    ref="popoverRef"
    side="right"
    align="start"
    :side-offset="8"
    :collision-padding="12"
    class="w-72 max-w-[85vw] p-3"
    :data-presence-card="workerName"
    @mouseenter="emit('arrive')"
    @mouseleave="emit('depart')"
    @focusout="emit('depart')"
    @open-auto-focus="(event: Event) => event.preventDefault()"
  >
    <div class="flex items-center gap-1.5">
      <Bot
        class="h-3.5 w-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <p
        class="min-w-0 flex-1 truncate text-sm font-semibold"
        :title="workerName"
      >
        {{ senderLabel }}
      </p>
      <Badge
        v-if="chip"
        variant="outline"
        :class="statusBadgeClass(chip.token)"
        :title="chip.title"
      >
        {{ chip.label }}
      </Badge>
    </div>

    <p
      v-if="rows.length === 0"
      class="mt-2 text-xs text-muted-foreground"
      role="status"
    >
      这个服务端没有回报该 Agent 的运行状态
    </p>
    <template v-else>
      <dl class="mt-2 space-y-1.5">
        <div
          v-for="row in rows"
          :key="row.label"
          class="flex items-baseline justify-between gap-3"
        >
          <dt class="shrink-0 text-xs text-muted-foreground">
            {{ row.label }}
          </dt>
          <dd class="flex min-w-0 items-baseline justify-end gap-1.5">
            <span class="min-w-0 truncate text-sm" :title="row.value">
              {{ row.value }}
            </span>
            <Badge
              v-if="row.badge"
              variant="outline"
              :class="statusBadgeClass(row.token ?? 'info')"
            >
              {{ row.badge }}
            </Badge>
            <Badge
              v-if="row.scopeBadge"
              variant="outline"
              :class="statusBadgeClass('info')"
              :title="row.scopeBadge.title"
            >
              {{ row.scopeBadge.label }}
            </Badge>
          </dd>
        </div>
      </dl>
      <a
        v-if="link"
        :href="hashHref(link.hash) ?? link.hash"
        class="mt-2.5 inline-flex items-center gap-1.5 self-start rounded-md border border-border/60 px-2 py-1 text-xs text-muted-foreground transition-colors hover:border-border hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
        @click="onLinkClick($event, link.hash)"
      >
        <ExternalLink class="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{{ link.label }}</span>
      </a>
    </template>
  </PopoverContent>
</template>
