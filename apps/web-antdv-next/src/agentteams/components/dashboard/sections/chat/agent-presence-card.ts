/**
 * Agent「此刻在做什么」悬浮卡（方案 v3 C-5）。
 *
 * 为什么单独成文件：MessageBubble 只管一条消息怎么摆，这张卡的内容全是
 * 「这个 Agent 此刻的运行事实」——Controller 心跳状态、本房间工作流节点、
 * HITL 待确认。让它自己订阅 store/hook，就不必给 MessageBubble 加 prop：
 * 加 prop 就得改 ChatRoom 的传参，而 C-3 刚交付的答复契约（onSendConfirmation
 * 四参签名）正挂在那条链上。
 *
 * 挂载条件：只有带 workerName 的头像（= 某个 Worker 发的消息）才挂。人类发送者
 * 和「我自己」的消息本来就没有运行时可报、头像也不可点，多包一层只会造出
 * 按不到的焦点位。
 *
 * 诚实性（本卡最重要的一条）：老版本 Controller 不回报 agentStatus /
 * runningTaskCount / lastRunAt / lastFinishAt（`useWorkerAgentStatusMap` 的
 * 注释写明「all fields undefined → falls back to typing + message age」）。
 * 因此：哪一项没有数据就少渲染那一行，绝不写「未知工具」这类填充话术；四项
 * 全缺时整张卡退化成一句「这个服务端没有回报该 Agent 的运行状态」。
 * 任务名同理：TaskEntry 没有「按 Agent 归属」的字段，能归属的只有
 * `steps[].assignedTo`（WorkflowItem）；对不上就退回房间级任务，并在标签上
 * 明写「本房间当前」，不假装那是这个 Agent 的节点。
 *
 * 交互：hover 或键盘聚焦头像打开，Esc / 移出 / 点到别处关闭。卡挂在
 * `PopoverAnchor` 上而不是 `PopoverTrigger` 上 —— Trigger 会在按钮的 click 上
 * 叠一层「开合卡片」，触屏下点头像就得两下才生效；Anchor 只负责定位，头像
 * 原有的「打开该 Worker 的只读会话」这一点没动。
 */

import type { WorkflowItem } from '@/lib/a2ui/workflow';
import type { StatusToken } from '@/lib/status-tokens';
import type {
  WorkerAgentStatusInfo,
  WorkerSessionState,
} from '@/lib/worker-session-state';

import { PHASE_STATUS_TOKEN } from '@/lib/status-tokens';
import { formatAgoZh, formatDurationZh } from '@/lib/worker-activity';

/** 指针从头像移到卡片之间留一点余量，否则鼠标一走到卡上就关了。 */
export const HOVER_CLOSE_GRACE_MS = 150;

/** 卡片里的一行（标签 + 已组好中文措辞的值）；没有数据的行不会进数组。 */
export interface PresenceRow {
  label: string;
  value: string;
  /** 行尾徽章文字（可选）。 */
  badge?: string;
  /** 徽章用语义状态 token 配色，缺省按 info。 */
  token?: StatusToken;
  /**
   * 归属降级标记（可选，固定 info 配色）：这一行的数据不是按 Agent 归属来的。
   * 波二出口判据是「降级全部有徽标」，所以只写「本房间当前」的文案不算过关——
   * 扫一眼行尾就得能看出这是房间的数据、不是这个 Agent 的。
   */
  scopeBadge?: { label: string; title: string };
}

const ROOM_SCOPE_BADGE = {
  label: '房间级',
  title:
    '这个任务没有按 Agent 归属的字段（TaskEntry 只有 steps[].assignedTo / subagents[].assignedTo 能对上），对不上时只能给房间级数据',
};

/** 当前节点/任务名。scope 决定标签措辞，不骗用户。 */
export interface PresenceNode {
  scope: 'agent' | 'room';
  title: string;
  status?: string;
}

const ACTIVE_NODE_STATUSES = new Set(['active', 'in_progress', 'running']);
const DONE_NODE_STATUSES = new Set([
  'completed',
  'done',
  'succeeded',
  'success',
]);
const FAILED_NODE_STATUSES = new Set([
  'aborted',
  'canceled',
  'cancelled',
  'error',
  'failed',
]);
const BLOCKED_NODE_STATUSES = new Set(['blocked', 'on_hold', 'paused']);

const NODE_STATUS_ZH: Record<string, string> = {
  running: '进行中',
  in_progress: '进行中',
  active: '进行中',
  done: '已完成',
  completed: '已完成',
  success: '已完成',
  succeeded: '已完成',
  failed: '失败',
  error: '失败',
  cancelled: '已取消',
  canceled: '已取消',
  aborted: '已中止',
  blocked: '已阻塞',
  paused: '已暂停',
  on_hold: '挂起',
  pending: '等待中',
  queued: '排队中',
};

/** Controller 心跳的 agentStatus 取值（idle/running/disabled）。 */
const AGENT_STATUS_ZH: Record<string, string> = {
  running: '运行中',
  idle: '空闲',
  disabled: '已停用',
};

const SESSION_STATE_ZH: Record<WorkerSessionState, string> = {
  running: '运行中',
  done: '刚完成',
  idle: '空闲',
};

const SESSION_STATE_TOKEN: Record<WorkerSessionState, StatusToken> = {
  running: 'running',
  done: 'done',
  idle: 'info',
};

function normalize(value: string | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/**
 * 节点责任人是否就是这个 Worker。上游有两种写法：显示名（`designer`）和
 * Matrix 形态（`@designer:server`），后者取 localpart 再比。
 */
export function assignedToMatches(
  assignedTo: string | undefined,
  workerName: string,
): boolean {
  const a = normalize(assignedTo);
  if (!a) return false;
  const w = normalize(workerName);
  if (!w) return false;
  if (a === w) return true;
  if (!a.startsWith('@')) return false;
  return a.slice(1).split(':')[0] === w;
}

function nodeTitle(step: WorkflowItem): string {
  return step.title || step.name || step.id || '未命名节点';
}

function nodeToken(status: string | undefined): StatusToken {
  const s = normalize(status);
  if (ACTIVE_NODE_STATUSES.has(s)) return 'running';
  if (DONE_NODE_STATUSES.has(s)) return 'done';
  if (FAILED_NODE_STATUSES.has(s)) return 'failed';
  if (BLOCKED_NODE_STATUSES.has(s)) return 'blocked';
  return 'waiting';
}

function nodeBadge(status: string | undefined): string {
  const s = normalize(status);
  return NODE_STATUS_ZH[s] ?? (s || '未知');
}

/** 这个 Agent 名下的节点：优先仍在执行的那一个，其次它名下第一条。 */
export function pickAgentNode(
  steps: readonly WorkflowItem[],
  workerName: string,
): null | PresenceNode {
  const owned = steps.filter((step) =>
    assignedToMatches(step.assignedTo, workerName),
  );
  if (owned.length === 0) return null;
  const active = owned.find((step) =>
    ACTIVE_NODE_STATUSES.has(normalize(step.status)),
  );
  const picked = active ?? owned[0]!;
  return { scope: 'agent', title: nodeTitle(picked), status: picked.status };
}

export interface PresenceRowInput {
  /** Controller 心跳里的该 Agent 状态；老服务端整片缺失。 */
  status?: WorkerAgentStatusInfo & { phase?: string };
  node?: null | PresenceNode;
  /** 这个 Agent 引起的待确认工具名。 */
  pendingToolName?: null | string;
  now: number;
}

/**
 * 四行数据的装配规则：缺项即少一行。
 * 「当前工具」这一位只在真的有工具名（HITL 待确认）时才叫工具；
 * 否则退成心跳回报的运行时信息，两者都没有就不出现这一行。
 */
export function buildPresenceRows({
  status,
  node,
  pendingToolName,
  now,
}: PresenceRowInput): PresenceRow[] {
  const rows: PresenceRow[] = [];

  if (node) {
    rows.push({
      label: node.scope === 'agent' ? '当前节点' : '本房间当前',
      value: node.title,
      ...(node.status
        ? { badge: nodeBadge(node.status), token: nodeToken(node.status) }
        : {}),
      ...(node.scope === 'room' ? { scopeBadge: ROOM_SCOPE_BADGE } : {}),
    });
  }

  if (pendingToolName) {
    rows.push({
      label: '等待确认',
      value: pendingToolName,
      badge: 'HITL',
      token: 'waiting',
    });
  } else if (status) {
    const parts: string[] = [];
    if (status.agentStatus) {
      parts.push(
        AGENT_STATUS_ZH[normalize(status.agentStatus)] ?? status.agentStatus,
      );
    }
    if (
      typeof status.runningTaskCount === 'number' &&
      status.runningTaskCount > 0
    ) {
      parts.push(`${status.runningTaskCount} 个任务在跑`);
    }
    if (parts.length > 0)
      rows.push({ label: '运行时', value: parts.join(' · ') });
  }

  const running = status?.lastRunAt
    ? formatDurationZh(status.lastRunAt, now)
    : null;
  if (running) rows.push({ label: '已运行', value: `运行了 ${running}` });

  const finished = status?.lastFinishAt
    ? formatAgoZh(status.lastFinishAt, now)
    : null;
  if (finished) rows.push({ label: '最近状态变更', value: `${finished}完成` });

  return rows;
}

export interface AgentPresenceCardProps {
  /** 该条消息发送者的 MXID：心跳状态表与 HITL 都按它归人。 */
  sender: string;
  /** 拥有这条消息的 Worker 名；空 = 人类/未知发送者，不挂卡。 */
  workerName?: string;
  /** 头像旁的显示名，卡片标题沿用，避免两处不同叫法。 */
  senderLabel: string;
  /** ChatRoom 已算好的三态会话点；仅在服务端没回报阶段时作补充说明。 */
  senderStatus?: null | WorkerSessionState;
}

/**
 * 标题旁的阶段 chip：优先 Controller 回报的容器阶段；老服务端没有阶段字段时
 * 退成 ChatRoom 已算好的三态会话点，并在 title 里写明这是「按输入状态与最近
 * 消息推断」，不冒充服务端回报。四项数据全缺时（见下面的降级）整张卡不渲染它，
 * 免得「运行中」和「服务端没回报状态」同屏自相矛盾。
 */
export function buildHeaderChip(
  status: undefined | (WorkerAgentStatusInfo & { phase?: string }),
  senderStatus?: AgentPresenceCardProps['senderStatus'],
): null | { label: string; title: string; token: StatusToken } {
  if (status?.phase) {
    return {
      label: status.phase,
      token: PHASE_STATUS_TOKEN[status.phase] ?? 'info',
      title: '容器阶段（Controller 回报）',
    };
  }
  if (senderStatus) {
    return {
      label: SESSION_STATE_ZH[senderStatus],
      token: SESSION_STATE_TOKEN[senderStatus],
      title: '按输入状态与最近消息推断（服务端未回报阶段）',
    };
  }
  return null;
}
