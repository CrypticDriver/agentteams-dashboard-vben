import type { JsonObject } from '../../../types';

/** 盘点 03 §2.7 `SurfaceField`（member-config 面的字段声明）。 */
export interface SurfaceField {
  advanced?: boolean;
  applies: 'hot' | 'next-turn' | 'restart';
  enum?: string[];
  /** 点分路径；可含 `*` 模板段。 */
  key: string;
  label?: string;
  sensitive?: boolean;
  type: string;
  unit?: string;
}

export interface SurfaceFace {
  fields: SurfaceField[];
  id: string;
  label?: string;
}

export interface RuntimeSurface {
  faces: SurfaceFace[];
  runtime: string;
  runtimeVersion?: string;
  surfaceVersion?: string;
}

/** QwenPaw runtime-config：一份文档 + 版本号（ETag = `"rev-<rev>"`，含引号）。 */
export interface RuntimeConfigEntry {
  config: JsonObject;
  rev: number;
}

export interface MemberConfigSnapshot {
  rev: string;
  values: JsonObject;
}

/**
 * member-config（openclaw / hermes）。`values` 存真实值（密钥不打码，读接口再打码）；
 * `running` 是上次重启时的快照，`pendingRestart` 由两者之差算出。
 */
export interface MemberConfigEntry {
  applied: string;
  /** 每次写入 / 回滚前的文档，按被替换的 rev 索引（旧 → 新）。 */
  history: MemberConfigSnapshot[];
  pendingRestart: string[];
  rev: string;
  revSeq: number;
  running: JsonObject;
  runtime: string;
  values: JsonObject;
}

export interface ToolEntry {
  asyncExecution: boolean;
  description: string;
  enabled: boolean;
  name: string;
  requiresConfig: boolean;
}

export interface LoopModeInfo {
  description?: string;
  id: string;
  name: string;
  slash_command?: string;
  source?: string;
}

/** 自定义 loop 模式：整对象存取（PUT 是整体替换），只对必填字段做类型约束。 */
export interface LoopCustomMode {
  [key: string]: unknown;
  id: string;
  name: string;
  slash_command: string;
}

export interface LoopStatus {
  mode?: { name: string };
  state: string;
}

export interface CodingCliState {
  /** 非空 = 通过环境变量等方式已鉴权（与 settings 里有没有密钥无关）。 */
  authMethod?: string;
  installed: boolean;
  version?: string;
}

export interface CodingCliSettingsDoc {
  exists: boolean;
  /** 真实文档（密钥明文）；读接口把密钥叶子换成 `{redacted, has_value}`。 */
  settings: JsonObject;
}

export interface CodingCliEntry {
  clis: Record<string, CodingCliState>;
  settings: Record<string, CodingCliSettingsDoc>;
  /** 探测响应的形状：`list` = `{clis:[…]}`（夹具 A），`map` = 以 CLI id 为键（真实 Controller）。 */
  shape: 'list' | 'map';
}

export interface InstallTaskEntry {
  action: 'install' | 'uninstall';
  cli: string;
  exitCode?: number;
  polls: number;
  startedAt: number;
  state: 'done' | 'failed' | 'running';
  stderrTail?: string;
  taskId: string;
  version?: string;
  worker: string;
}

export interface WorkerConfigSwitches {
  /** 这些 Worker 的 coding-cli 全部端点回 404 `{"detail":"not found"}`。 */
  codingCliUnavailable: string[];
  /** member-config 保留的历史快照数。 */
  historyLimit: number;
  /** 安装任务按时钟（`ctx.clock`）经过这么久后也算完成。 */
  installDurationMs: number;
  /** 请求安装这个版本时任务以 failed 结束。 */
  installFailVersion: string;
  /** 第几次轮询起返回终态（缺省 2：第一次 running，第二次 done）。 */
  installPollsToDone: number;
  /** 这些 Worker 的 `runtime-config/restart` 回 409 `{"message":"conflict"}`。 */
  restartConflict: string[];
  /** runtime → 字段 key → 原因：member-config 写入时这些键被拒收并出现在 `unsupported[]`。 */
  unsupportedKeys: Record<string, Record<string, string>>;
}

export interface WorkerConfigSlice {
  codingCli: Record<string, CodingCliEntry>;
  installTasks: Record<string, InstallTaskEntry>;
  loopCustoms: Record<string, LoopCustomMode[]>;
  /** 内置 loop 模式目录（所有 qwenpaw Worker 共用）。 */
  loopModes: LoopModeInfo[];
  loopStatus: Record<string, LoopStatus>;
  memberConfig: Record<string, MemberConfigEntry>;
  nextTaskId: number;
  runtimeConfig: Record<string, RuntimeConfigEntry>;
  /** `empty` 时懒创建的 Worker 数据一律用通用缺省，不套具名夹具。 */
  seedMode: 'default' | 'empty';
  /** runtime → surface；有 surface 的 runtime 才支持 member-config。 */
  surfaces: Record<string, RuntimeSurface>;
  switches: WorkerConfigSwitches;
  tools: Record<string, ToolEntry[]>;
}
