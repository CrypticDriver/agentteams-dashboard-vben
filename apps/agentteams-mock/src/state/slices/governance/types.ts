import type { JsonObject } from '../../../types';

export type AuditEntityType =
  | 'human'
  | 'manager'
  | 'system'
  | 'team'
  | 'worker';
export type AuditSeverity = 'error' | 'info' | 'warning';

/** 源工程 `lib/audit-log.ts` 的 `AuditEventRecord`。 */
export interface AuditEventRecord {
  id: string;
  timestamp: number;
  actor?: string;
  actor_level?: number;
  entity_type: AuditEntityType;
  entity_name: string;
  action: string;
  details?: string;
  severity: AuditSeverity;
  source_ip?: string;
}

/** `appendAudit()` 的入参：`id` / `timestamp` 由 slice 填，`severity` 缺省 `info`。 */
export interface AuditInput {
  actor?: string;
  actor_level?: number;
  entity_type: AuditEntityType;
  entity_name: string;
  action: string;
  details?: string;
  severity?: AuditSeverity;
}

/** Controller `/api/v1/audit` 返回的原始事件（#61 归一化之前）。 */
export interface ControllerAuditEvent {
  ts: string;
  kind: string;
  actor?: string;
  target?: string;
  targetTeam?: string;
  action: string;
  capability?: string;
  before?: string[];
  after?: string[];
  detail?: string;
}

/**
 * #61 走 Controller 时上游的表现：
 * - `unsupported`（缺省）：404 → 回落本地日志并带 note；
 * - `ok`：200，返回 `controllerEvents`；
 * - `unparseable`：200 但体不是事件数组 → 回落本地；
 * - `error`：500 → BFF 回 502。
 */
export type ControllerAuditMode =
  | 'error'
  | 'ok'
  | 'unparseable'
  | 'unsupported';

export interface AuditState {
  /** 运行期 id 计数器：`audit-000001` 起。 */
  counter: number;
  controller: ControllerAuditMode;
  controllerEvents: ControllerAuditEvent[];
  /** 本地审计日志，旧 → 新（查询时倒序）。 */
  events: AuditEventRecord[];
}

export interface ReplayBundle {
  replayId: string;
  createdAt: string;
  room: string;
  exportedBy: string;
  messages: number;
  files: Record<string, string>;
  auditEvents: AuditEventRecord[];
}

export interface ReplayState {
  /** 按生成顺序；#64 `?room=` 取 `createdAt` 最新的一份（并列取后者）。 */
  bundles: ReplayBundle[];
  /** 运行期回放 id 计数器（id 是确定性的 32 位十六进制）。 */
  counter: number;
}

export interface ObservabilityConfig {
  backend: 'agentloop' | 'langfuse';
  agentloop: {
    logstore: string;
    project: string;
    region: string;
    workspace: string;
  };
  enabled: boolean;
  captureContent: boolean;
  mode: string;
  langfuseUrl: string;
  publicUrl: string;
  projectId: string;
  publicKey: string;
  collectorEndpoint: string;
  revision: string;
  /** 不回显：视图里只给 `secretKeyConfigured`。 */
  secretKey: string;
  /** 不回显：视图里只给 `collectorHeadersConfigured`。 */
  collectorHeaders: string;
}

export interface ObservabilityState {
  /** `apply` 记下的「Worker → 已下发的 revision」。 */
  applied: Record<string, string>;
  config: ObservabilityConfig;
  /** `apply` 时这些 Worker 报「未运行」（缺省空）。 */
  offlineWorkers: string[];
  /** `test` 成功时回的项目名。 */
  projectName: string;
}

export interface TraceObservation {
  id: string;
  parentObservationId: null | string;
  name: null | string;
  type: string;
  startTime: string;
  endTime: null | string;
  level: string;
  statusMessage?: null | string;
  model?: null | string;
  usage?: { input?: number; output?: number; total?: number };
  calculatedTotalCost?: null | number;
  /** 分项计价（源 `lib/tracing-types.ts`）；页面要它非空才把费用当作「已计价」。 */
  costDetails?: Record<string, number>;
  metadata?: JsonObject;
  input?: unknown;
  output?: unknown;
}

export interface TraceRecord {
  id: string;
  name: null | string;
  timestamp: string;
  userId: null | string;
  sessionId: null | string;
  tags: string[];
  metadata: JsonObject;
  latency: null | number;
  totalCost: null | number;
  observations: TraceObservation[];
}

export interface LogLine {
  timestamp: string;
  level: string;
  component: string;
  message: string;
}

export interface DiagnosticsState {
  /** 问天分析的完整回答（按 20–40 字切成 chunk 下发）。 */
  answer: string;
  /** chunk 之间的间隔（毫秒）。 */
  chunkIntervalMs: number;
  containerLog: string;
  containers: string[];
  /** #72 请求体没带 `model` 时用的模型名（源里是 `AGENTTEAMS_LLM_MODEL`）。 */
  defaultModel: string;
  /** false = 未配置 `AGENTTEAMS_LLM_API_KEY`：#72 在 summary 之后发 error 事件。 */
  llmConfigured: boolean;
  summary: { fileCount: number; totalBytes: number };
}

/** #74 上游失败的模拟：对应源里的四种错误文案。 */
export type SpeechFailure =
  | 'empty'
  | 'rate-limit'
  | 'timeout'
  | 'upstream'
  | null;

export interface SpeechState {
  apiKey: string;
  baseUrl: string;
  failure: SpeechFailure;
  fixedTranscript: string;
  model: string;
}

export interface GovernanceSlice {
  audit: AuditState;
  diagnostics: DiagnosticsState;
  logs: Record<string, LogLine[]>;
  observability: ObservabilityState;
  replay: ReplayState;
  speech: SpeechState;
  traces: TraceRecord[];
}
