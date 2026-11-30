/** 盘点 03 §3 / §6：Worker 与 Team 两张主表的行结构，以及 attention / team-tasks 的快照。 */

export interface ExposedPort {
  domain: string;
  port: number;
}

export interface McpServerRef {
  name: string;
  transport: string;
  url: string;
}

/** `LlmTuningFields`（Worker / Team 同构；值一律是字符串，空串 = 未设置）。 */
export const LLM_FIELDS = [
  'llmMaxRetries',
  'llmBackoffBase',
  'llmBackoffCap',
  'llmMaxConcurrent',
  'llmMaxQpm',
  'llmRateLimitPause',
  'llmRateLimitJitter',
  'llmAcquireTimeout',
  'llmStreamFirstContentTimeout',
  'llmStreamIdleTimeout',
] as const;
export type LlmField = (typeof LLM_FIELDS)[number];
export type LlmTuning = Partial<Record<LlmField, string>>;

/** `WorkerResponse`（源 `src/lib/agentteams-api.ts`）。SOUL 不在行里，单独放 `souls`。 */
export interface WorkerRow extends LlmTuning {
  agents?: string;
  agentStatus?: string;
  containerManaged: boolean;
  containerState: string;
  env?: Record<string, string>;
  envEditable?: boolean;
  exposedPorts?: ExposedPort[];
  image: string;
  lastActivityAt?: string;
  lastFinishAt?: string;
  lastRunAt?: string;
  lastTaskSummary?: string;
  matrixUserID: string;
  mcpServers?: McpServerRef[];
  message: string;
  model: string;
  modelProvider?: string;
  name: string;
  phase: string;
  role: string;
  roomID: string;
  runningTaskCount?: number;
  runtime: string;
  skills?: string[];
  state: string;
  stateStartedAt?: string;
  team: string;
  version?: string;
}

/**
 * Team 行只存 spec；`leaderName` / `workerNames` / 计数 / `phase` / `message` /
 * `workerExposedPorts` 都从 Worker 行实时派生（盘点 03 §6.0、§12.3）。
 */
export interface TeamRow extends LlmTuning {
  admin: null | { name: string };
  description: string;
  heartbeatEvery?: string;
  humanMembers: string[];
  leaderDMRoomID: string;
  leaderHeartbeat: null | { enabled: boolean; every: string };
  name: string;
  peerMentions?: boolean;
  /** 创建后的短暂窗口：`phase` 报 `Pending`，到点由迁移清掉。 */
  pending?: boolean;
  subagentModel?: string;
  teamName: string;
  teamRoomID: string;
  workerIdleTimeout: string;
}

/** 延迟生效的状态变化；`at` 是模拟时钟的毫秒值。 */
export interface Transition {
  at: number;
  id: number;
  /** `start` 起容器；`update` 换镜像后就绪；`remove` 真正删掉 Worker；`unpend` 团队转正。 */
  kind: 'remove' | 'start' | 'unpend' | 'update';
  name: string;
  target: 'team' | 'worker';
}

export interface ResourceTiming {
  createMs: number;
  deleteMs: number;
  restartMs: number;
  teamPendingMs: number;
  updateMs: number;
  wakeMs: number;
}

export interface AttentionOption {
  description: string;
  id: string;
  label: string;
}

export interface AttentionNotified {
  at: string;
  channelAccepted: unknown;
  gaps: unknown[];
  recipients: unknown[];
  roomAccepted: boolean;
  sent: boolean;
}

/** `TeamAttentionItem` 去掉 `overdue`（读的时候按时钟算）。 */
export interface AttentionRecord {
  eventId: null | string;
  freeform: boolean;
  kind: string;
  notified: AttentionNotified | null;
  options: AttentionOption[];
  projectId: string;
  question: string;
  requestedAt: string;
  resolution: null | string;
  resolved: boolean;
  resolvedAt: null | string;
  resolvedBy: null | string;
  resolvedVia: null | string;
  roomId: string;
  taskId: string;
  teamId: string;
  timeoutAt: string;
  url: string;
}

export interface PlanItem {
  blocked: boolean;
  done: boolean;
  inProgress: boolean;
  marker: string;
  owner?: string;
  taskId?: string;
  text: string;
}

export interface BoardTask {
  assignedTo: string;
  completedAt?: number;
  createdAt: number;
  dependsOn: string[];
  outcome: null | string;
  projectId?: string;
  roomId: string;
  runId: string;
  source: string;
  spec?: string;
  status: string;
  title: string;
}

export interface BoardProject {
  completedAt?: number;
  createdAt: number;
  leader?: string;
  name: string;
  phases: { heading: string; items: PlanItem[] }[];
  roomId: string;
  runId: string;
  source: string;
  status: string;
  teamId?: string;
  workers: string[];
}

/** `GET /team-tasks` 的快照（`scannedAt` 读的时候填）。 */
export interface TaskBoard {
  bucket: null | string;
  /** 非空时原样放进响应的 `error` 字段。 */
  error: string;
  matchedPrefixes: string[];
  projects: BoardProject[];
  scannedKeys: string[];
  tasks: BoardTask[];
}

export interface ResourcesSlice {
  /** 键 = 团队名。 */
  attention: Record<string, AttentionRecord[]>;
  /** 迁移 id 与新建房间 id 共用的计数器。 */
  nextSeq: number;
  /** Millforge 覆盖 SOUL 前留的备份（rollback 用）。 */
  soulBackups: Record<string, { at: string; soul: string }>;
  /** Worker 名 → SOUL.md 原文（只写字段，不出现在 Worker 响应里）。 */
  souls: Record<string, string>;
  /** `GET /workers?fields=spec` 的 ETag 版本号；任何 spec 变更 +1。 */
  specVersion: number;
  taskBoard: TaskBoard;
  /** 键 = 团队名（CR 名）。 */
  teams: Record<string, TeamRow>;
  /** 各类延迟（毫秒）。测试里用 `PATCH /__mock/state/resources` 调小，或拨模拟时钟。 */
  timing: ResourceTiming;
  toggles: {
    /** true = 旧 Controller：`POST /workers/:name/ensure-ready` 回 404。 */
    ensureReadyUnsupported: boolean;
  };
  transitions: Transition[];
  /** 键 = Worker 名。 */
  workers: Record<string, WorkerRow>;
}
