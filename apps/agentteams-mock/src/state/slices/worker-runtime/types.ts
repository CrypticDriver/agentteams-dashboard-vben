import type { JsonObject } from '../../../types';

/**
 * 对象表的一项（MinIO 对象）。内容一律 base64，`size` / `etag` 每次现算。
 * 形状与 B5a 的内存 MinIO（`slices/assets/object-store.ts` 的 `StoredObject`）相同：
 * 本域的对象最终都放在那边的主桶里（见 `store.ts` 的 `objectTable()`）。
 */
export interface StoredObject {
  base64: string;
  contentType: string;
  /** ISO 时间。 */
  lastModified: string;
}

export interface ChannelHealth {
  channel: string;
  detail: string;
  status: string;
}

/** 一个 qwenpaw Worker 的频道面（盘点 03 §5.1 / §11.8）。 */
export interface ChannelsRecord {
  /** 列表里带 `isBuiltin: true` 的频道 key（单频道读回不带这个标记）。 */
  builtin: string[];
  /** 频道 key → 扁平配置（密钥原文，不打码；不含 `isBuiltin`）。 */
  configs: Record<string, JsonObject>;
  /** 命中则 health 返回它；对该频道 PUT / restart 后清除。 */
  healthOverride: Record<string, ChannelHealth>;
  schemas: Record<string, JsonObject>;
  types: string[];
}

export interface ChatsRecord {
  /** chatId → `{ messages, status }`。 */
  detail: Record<string, JsonObject>;
  list: JsonObject[];
}

export interface CheckpointsRecord {
  graph: { nodes: JsonObject[]; summary: JsonObject };
  status: JsonObject;
}

export type ApprovalMode = 'conflict' | 'endpoint-missing' | 'ok';

export interface ApprovalRecord {
  /** `STRICT` / `SMART` / `AUTO` / `OFF`。 */
  level: string;
  /**
   * `ok`：正常；`conflict`：PUT 回 409（Worker 更新中）；
   * `endpoint-missing`：Controller 没有审批端点（GET 403 提示 / PUT 404）。
   */
  mode: ApprovalMode;
  /** true：PUT 成功但 `verified: null`（客户端 800ms 后重读）。 */
  verifiedNull: boolean;
}

export interface WorkspaceFile {
  content: string;
  /** 初值空串；每次 PUT 后变成 `e<n>`。 */
  etag: string;
  modifiedMs: number;
}

export type WorkspaceState = 'missing' | 'ready' | 'starting';
export type WorkspaceWriteMode = 'conflict' | 'ok' | 'unsupported';

export interface WorkspaceRecord {
  etagSeq: number;
  /** 相对工作区根的路径 → 文件。目录由路径推出。 */
  files: Record<string, WorkspaceFile>;
  /** `missing`：容器不存在（404）；`starting`：容器在但工作区还没出现（404）。 */
  state: WorkspaceState;
  /** `unsupported`：Controller 没有写端点（404）；`conflict`：ETag 冲突（409）。 */
  writeMode: WorkspaceWriteMode;
}

/** 源 `PluginMetadataEntry`（`src/lib/agentteams-api.ts`）里 mock 用到的字段。 */
export interface PluginEntry {
  enabled: boolean;
  id: string;
  loaded: boolean;
  name?: string;
  plugin_type?: string;
  version: string;
}

/** 一个 Worker 的运行面数据。按名字索引；Worker 被删时整条丢弃。 */
export interface WorkerRuntimeRecord {
  approval: ApprovalRecord;
  /** 非 qwenpaw 为 null。 */
  channels: ChannelsRecord | null;
  chats: ChatsRecord;
  checkpoints: CheckpointsRecord;
  /** Worker 自注册的 MCP（已归一成 `WorkerMcpItem`）。 */
  mcp: JsonObject[];
  /** null = 该 Worker 没有插件端点（GET plugins 回 404，Team modules 里进 `errors`）。 */
  plugins: null | PluginEntry[];
  /** 建这条记录时 Worker 的 runtime（仅供查看；路由判断一律现查 resource-lookup）。 */
  runtime: string;
  workspace: WorkspaceRecord;
}

export interface QrSession {
  channel: string;
  polls: number;
  worker: string;
}

export interface WorkerRuntimeToggles {
  /** false：直连 MinIO 的路由（files / skills / packages）回 503 `MinIO 未配置`。 */
  minioConfigured: boolean;
  /** 扫码成功时给出的凭据。 */
  qrCredentials: Record<string, string>;
  /** 等够轮询次数后的终态。 */
  qrOutcome: 'expired' | 'fail' | 'success';
  /** 前几次轮询回 `waiting`。 */
  qrWaitingPolls: number;
  /** false：上传技能后「通知 Worker 重启」失败（note 变成 5 分钟自动发现那句）。 */
  skillRestartOk: boolean;
}

export interface WorkerRuntimeState {
  /** 种子时间基准；懒创建的缺省记录也用它，保证可复现。 */
  bootMs: number;
  counters: { qrToken: number };
  /**
   * 「待入桶」收件箱：`{worker}/…`、`agents/{worker}/skills/…`、`teams/{team}/…` 的种子对象。
   * 第一次访问文件 / 技能路由时整体搬进 B5a 的主桶，之后这里是空的。
   */
  objects: Record<string, StoredObject>;
  /** Worker 名 → true 表示「没在运行」（resource-lookup 不暴露 phase，这里用开关表达）。 */
  offline: Record<string, boolean>;
  /** Worker 名 → gateway-probe 的失败原因（非空即 502 `probe failed: <原因>`）。 */
  probeFailures: Record<string, string>;
  qrSessions: Record<string, QrSession>;
  toggles: WorkerRuntimeToggles;
  workers: Record<string, WorkerRuntimeRecord>;
}
