import type { JsonObject } from '../../../types';

/** 任务状态流转（源 `TaskTransition`；`from` 为空串 = 新建）。 */
export interface TaskTransition {
  ts: string;
  from: string;
  to: string;
  action: string;
  actor: string;
  note?: string;
  seq: number;
}

/** 任务表的一行。`status` 是原始状态（`planned` / `assigned` / `in_progress` …）。 */
export interface ProjectTask {
  task_id: string;
  title: string;
  status: string;
  assigned_to?: string;
  depends_on: string[];
  summary?: string;
  result_status?: string;
  spec_path?: string;
  result_path?: string;
  deliverables: string[];
  cancel_reason?: string;
  history: TaskTransition[];
}

export interface ProjectLoop {
  goal: string;
  stop_condition: string;
  iteration_template: string;
  current_iteration: number;
  max_iterations: number;
  status: string;
  pause_sources: string[];
  history: unknown[];
}

/** mock 内部只存「项目 + 任务表」；#40 / #41 / #43 的响应都由它派生。 */
export interface ProjectRecord {
  project_id: string;
  title: string;
  status: string;
  pause_reason?: string;
  plan_type: 'dag' | 'loop';
  team_id: string;
  mode: 'project' | 'quick';
  created_at: string;
  updated_at: string;
  updated_by: string;
  requester: string;
  source_room_id?: string;
  loop?: ProjectLoop;
  tasks: ProjectTask[];
}

/** 产物字节：`text` 与 `base64` 二选一。 */
export interface ArtifactRecord {
  project_id: string;
  task_id: string;
  path: string;
  contentType: string;
  text?: string;
  base64?: string;
}

export interface SnapshotRecord {
  /** 19 位 Unix 纳秒字符串。 */
  timestamp: string;
  detail: JsonObject;
}

export interface SignalEvent {
  event_id: string;
  task_id: string;
  loop_id?: string;
  event_type: string;
  is_signal: boolean;
  source_event: { origin: string; request_id?: string };
  iteration_index?: number;
  occurred_at: string;
  payload?: JsonObject;
}

export interface AttentionItem {
  task_id: string;
  task_title: string;
  task_status: string;
  room_id?: string;
  kind: string;
  question: string;
  attempt: number;
  requested_at: string;
  resolved: boolean;
  event_id?: string;
  options?: { id: string; label: string }[];
  suggested?: string;
  expires_at?: string;
}

/** #54 的线上原始形状（客户端自己归一化）。 */
export interface SpawnRecord {
  session_id: string;
  name?: string;
  status?: string;
  updated_at?: string;
  created_at?: string;
  root_session_id?: null | string;
  subagent_allowed_tools?: string[];
  subagent_skills?: string[];
}

export interface WorkerSpawns {
  worker: string;
  spawns: SpawnRecord[];
}

export interface SpawnMessage {
  seq: number;
  kind: string;
  role: string;
  name?: string;
  content?: string;
  tool_state?: string;
  headline?: string;
  created_at: string;
}

export interface SpawnMessages {
  session_id: string;
  task: string;
  has_more: boolean;
  messages: SpawnMessage[];
}

/** meta.json：`raw` 逐字返回（不重排），`etag` 末尾的版本号保存一次加 1。 */
export interface MetaRecord {
  etag: string;
  raw: string;
}

export interface TaskMetaRecord extends MetaRecord {
  team: string;
  task_id: string;
}

/** 编码执行记录。`legacy` 的只有 `task_id` / `run` / `team` + 日志文本。 */
export interface CodingRunRecord {
  task_id: string;
  run: string;
  team: string;
  legacy?: boolean;
  cli?: string;
  worker?: string;
  status?: string;
  exit_code?: number;
  started_at?: string;
  ended_at?: string;
  runner?: string;
  timeoutSecs?: number;
  reason?: string;
  promptFile?: string;
  promptSummary?: string;
  prompt?: string;
  /** false = 提示词不可用（`input` 里不带 prompt 相关字段）。缺省 true。 */
  promptAvailable?: boolean;
  transcript: string;
}

/**
 * 运行期开关（`PATCH /__mock/state/projects { "config": { … } }`）：
 * - `api`：Controller 项目 API 的状态。`not-deployed` = 旧 Controller（404 纯文本），
 *   `error` = 端点存在但失败（500）。#40 因此走降级体，其余项目接口原样透传。
 * - `metaUnsupported`：四条 meta 路由统一回 405（旧 Controller）。
 * - `metaWriteMinLevel`：meta 写入的最低等级。缺省 2（盘点 04 #47 的建议：L1 → 403）；
 *   0 = 不设门槛（源 BFF 的实际行为：原样转发）。
 * - `signalPageCap`：#53 每页条数上限，0 = 只按 `limit`。
 * - `extraListRows`：追加到 #40 上游列表里的原始行（验证 BFF 的按 `project_id` 去重合并）。
 */
export interface ProjectsConfig {
  api: 'error' | 'not-deployed' | 'ok';
  extraListRows: JsonObject[];
  metaUnsupported: boolean;
  metaWriteMinLevel: number;
  signalPageCap: number;
}

export interface ProjectsSlice {
  artifacts: ArtifactRecord[];
  /** 按项目；只读种子。 */
  attention: Record<string, AttentionItem[]>;
  /** 新 → 旧。 */
  codingRuns: CodingRunRecord[];
  config: ProjectsConfig;
  /** 运行期 id 计数器：信号事件 `sig-rt-0001` 起；快照时间戳的低 6 位。 */
  counters: { signal: number; snapshot: number };
  projectMeta: Record<string, MetaRecord>;
  projects: ProjectRecord[];
  /** 按项目，新 → 旧。 */
  signalEvents: Record<string, SignalEvent[]>;
  /** 按项目，新 → 旧。 */
  snapshots: Record<string, SnapshotRecord[]>;
  spawnMessages: Record<string, SpawnMessages>;
  spawns: Record<string, WorkerSpawns[]>;
  taskMeta: TaskMetaRecord[];
}
