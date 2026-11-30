import type { StorageState } from './object-store';

/** 源 `mcps/route.ts` 的 `McpServerConfig`（存成 `mcp-servers/<name>.json`）。 */
export interface McpServerConfig {
  createdAt: string;
  description?: string;
  headers?: Record<string, string>;
  name: string;
  timeout?: number;
  transport: string;
  type?: string;
  updatedAt: string;
  url: string;
}

/**
 * 一个被模拟的 MCP Server 端点（按 URL 精确匹配），决定 `POST /mcps/test` 的结果。
 * 没列出的 URL 走主机名规则（含 `unreachable` / `timeout` / `unauthorized`），其余握手成功。
 */
export interface McpEndpoint {
  /** HTTP 通了但 `initialize` 没成功时的说明（`连接成功但 MCP 握手失败: …`）。 */
  handshakeError?: string;
  latencyMs: number;
  /**
   * `ok` 正常握手；`status` 固定回某个 HTTP 状态；`timeout` 一直不响应；
   * `unreachable` 连不上（`fetch failed`）。
   */
  mode: 'ok' | 'status' | 'timeout' | 'unreachable';
  /** 握手响应里的 `protocolVersion`；缺省 `2025-03-26`。 */
  protocolVersion?: string;
  /** 端点要求的 `Authorization` 头；请求没带或不一致 → 401。 */
  requiredAuthorization?: string;
  /** 握手响应里的 `serverInfo.name`。 */
  serverName?: string;
  /** `mode: 'status'` 时回的状态码。 */
  status?: number;
  /** 端点实际讲的 transport；与请求的不一致 → 405。 */
  transport?: 'sse' | 'streaminghttp';
}

export interface McpState {
  /** `false` = 旧 Controller，没有 `/api/v1/mcp-servers` → `GET /mcp-catalog` 回 404。 */
  catalogSupported: boolean;
  endpoints: Record<string, McpEndpoint>;
  /** Controller 标成 `trusted` 的 Server（新建 Worker 时默认勾选）。 */
  trusted: string[];
  /** Server 名 → 接入它的 Worker 名（team 由 Worker 当前归属实时取）。 */
  workerRefs: Record<string, string[]>;
  /** 只出现在 Worker spec 里、登记表没有的 Server。 */
  workerSpecServers: Record<
    string,
    { timeout?: number; transport: string; url: string }
  >;
}

/** 源 `skill-center-types.ts` 的 `SkillEntry`（存成 skills 桶里的 `skills/<name>.json`）。 */
export interface SkillEntry {
  createdAt: string;
  description: string;
  fileCount: number;
  nacosVersion?: string;
  name: string;
  source: 'builtin' | 'custom' | 'nacos';
  sourceAlias?: string;
  updatedAt: string;
  version?: string;
}

/** 源 `skill-center-types.ts` 的 `NacosConfig`（存成主桶里的 `skills/config/nacos.json`）。 */
export interface NacosConfig {
  alias?: string;
  apiPrefix?: string;
  lastSyncAt?: string;
  lastSyncError?: string;
  lastSyncStatus?: string;
  mode?: string;
  namespace?: string;
  password?: string;
  protocol?: string;
  registryUrl: string;
  username?: string;
}

/** 远端 Nacos 注册中心里的一个技能。 */
export interface NacosRemoteSkill {
  description: string;
  /** 相对路径 → 文本内容；空对象 = 拉不到内容（同步该技能失败）。 */
  files: Record<string, string>;
  /** `labels.latest`；缺省时全量同步直接跳过它。 */
  version?: string;
}

export interface SkillsState {
  nacosRemote: {
    /** `reachable: false` 时请求 Nacos 抛的错误原文。 */
    error: string;
    reachable: boolean;
    skills: Record<string, NacosRemoteSkill>;
  };
  /** 源 `nacosSyncEngine.versionCache`：技能名 → 已下载的版本。 */
  versionCache: Record<string, string>;
}

export interface AssetsSlice {
  mcp: McpState;
  skills: SkillsState;
  storage: StorageState;
}

export const SKILLS_BUCKET = 'skills';
export const SKILLS_METADATA_PREFIX = 'skills/';
export const GLOBAL_SKILLS_PREFIX = 'agents/global/skills/';
export const CUSTOM_SKILL_MARKER = '.agentteams-custom';
export const NACOS_CONFIG_KEY = 'skills/config/nacos.json';
export const MCP_REGISTRY_PREFIX = 'mcp-servers/';
