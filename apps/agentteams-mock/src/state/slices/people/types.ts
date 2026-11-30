import type { JsonObject } from '../../../types';

/** `GET /humans/[name]` 的记录（列表行 = 去掉 modelAccess / workspaceAccess、initialPassword 置空）。 */
export interface HumanRecord {
  name: string;
  displayName: string;
  phase: 'Active' | 'Failed' | 'Pending';
  /** Controller CR 标尺：1 管理员 / 2 成员 / 3 只读；缺省 = 旧版记录（客户端按 2 显示）。 */
  permissionLevel?: number;
  matrixUserID: string;
  /** 只在详情里返回；空串 = 详情不渲染密码块。 */
  initialPassword: string;
  rooms: string[];
  message: string;
  accessibleTeams?: string[];
  accessibleWorkers?: string[];
  groupAllowFrom?: string[];
  email?: string;
  note?: string;
  systemAdmin?: boolean;
  modelAccess?: JsonObject;
  workspaceAccess?: JsonObject;
}

/** 文件区对象。键（`FileArea.objects` 的 key）是不带 `files/` 前缀的相对路径。 */
export interface FileObject {
  size: number;
  etag: string;
  updatedAt: string;
  /** base64；缺省 = 按 `size` 生成确定性字节（第 i 个字节 = i % 251）。 */
  content?: string;
}

export interface TrashRecord extends FileObject {
  id: string;
  /** 原相对路径（不带 `files/`）。 */
  path: string;
  deletedAt: string;
  caller?: string;
  role?: string;
}

export interface HumanSyncRecord {
  status: JsonObject;
  manifest: JsonObject;
  etag: string;
}

/** 一个 Human 的文件区；Human 被删除后保留，同名重建时接着用。 */
export interface FileArea {
  objects: Record<string, FileObject>;
  trash: TrashRecord[];
  /** null = 无限制；0 = 零额度。 */
  quotaBytes: null | number;
  /** Controller 尚未实现，只存取、不校验；undefined = 响应里不带这个键。 */
  quotaFiles?: null | number;
  /** null = 还没有 manifest（见 `switches.syncMissing`）。 */
  sync: HumanSyncRecord | null;
}

/** `GET /managers` 的一行。 */
export interface ManagerRow {
  name: string;
  phase: 'Failed' | 'Pending' | 'Running';
  /** 期望态：Running / Sleeping / Stopped（PUT 原样写入）。 */
  state: string;
  model: string;
  modelProvider?: string;
  runtime: string;
  image: string;
  matrixUserID: string;
  roomID: string;
  leaderDMRoomID?: string;
  version: string;
  message: string;
  welcomeSent: boolean;
}

/** 只存给过的非空键（详情里原样回显，不补默认值）。 */
export interface ManagerConfig {
  heartbeatInterval?: string;
  workerIdleTimeout?: string;
  notifyChannel?: string;
}

/** `GET /managers/[name]` 在列表行之上回显的六个字段。 */
export interface ManagerSpec {
  soul: string;
  agents: string;
  skills: string[];
  mcpServers: JsonObject[];
  env: Record<string, string>;
  config: ManagerConfig;
}

export interface ManagerLogLine {
  /** Docker 风格的纳秒时间戳（`2026-01-15T08:00:00.000000000Z`）。 */
  timestamp: string;
  level: string;
  component: string;
  message: string;
}

export interface PeopleSwitches {
  /** 200 = 正常；404 / 405 时 `PUT /humans/[name]` 直接回这个状态码（验证客户端的 PATCH 回落）。 */
  humanPutStatus: number;
  /**
   * 没有同步记录的 Human：`zero` = status 回 200 零摘要、manifest 回 404（源注释的现行 Controller）；
   * `not_found` = 两个都 404；`unsupported` = 两个都 405（旧 Controller）。
   */
  syncMissing: 'not_found' | 'unsupported' | 'zero';
  /** Human / Manager 的 Pending → Active / Running 延迟（真实毫秒）。 */
  transitionDelayMs: number;
  /** 改 Manager 模型之后，gateway-probe 先失败几次（HTTP 503）再成功。 */
  probeFailuresAfterModelChange: number;
  /** true 时文件区 / 回收站 / 配额接口一律 503 `storage_unavailable`。 */
  storageUnavailable: boolean;
  /** 单文件上限（字节）；超过回 413 `size_exceeded`。 */
  maxFileBytes: number;
}

export interface PeopleSlice {
  /** 以名字为键；`cluster-status.totalHumans` 数它的键。 */
  humans: Record<string, HumanRecord>;
  /** 以 Human 名为键。 */
  fileAreas: Record<string, FileArea>;
  managers: Record<string, ManagerRow>;
  /** 没有键 = Controller 不回显 spec 字段（PUT 也不保存它们）。 */
  managerSpecs: Record<string, ManagerSpec>;
  /** 没有键 = 容器不存在（logs 回 404）。 */
  managerLogs: Record<string, ManagerLogLine[]>;
  /** 没有键 = Controller 不支持读端点（plugins 回 404）。 */
  managerPlugins: Record<string, JsonObject[]>;
  /** gateway-probe 还要失败几次。 */
  probeFailuresLeft: Record<string, number>;
  counters: { etag: number; human: number; trash: number };
  switches: PeopleSwitches;
}
