/** 盘点 03 §9.2–9.5：agentspecs（Nacos 目录）与 millforge（发布索引 + connector 域）。 */

export interface AgentSpecSummary {
  description: string;
  from: string;
  name: string;
  scope: string;
  version: string;
}

export interface AgentSpecMapping {
  description: string;
  from: string;
  image?: string;
  name: string;
  runtime: string;
  soul?: string;
  version: string;
}

export interface MillforgeArtifact {
  name: string;
  sha256: string;
}

export interface MillforgeVersion {
  artifacts?: MillforgeArtifact[];
  deprecated?: boolean;
}

export interface MillforgeModuleEntry {
  kind?: string;
  latest?: null | string;
  note?: string;
  pluginId?: string;
  versions?: Record<string, MillforgeVersion>;
}

export interface MillforgeSource {
  custom_url: string;
  kind: string;
  repo: string;
  resolved_url: string;
}

export interface MillforgePackEntry {
  applies_to?: string;
  budget?: string;
  file: string;
  id: string;
  industry?: string;
  source?: string;
}

export interface MillforgeTeamCombo {
  domains: string;
  experimental: string;
  id: string;
  industry: string;
  members: { critic: string; leader: string; workers: string };
  name: string;
  source: string;
}

export interface MillforgePackIndex {
  domain: MillforgePackEntry[];
  fragments: MillforgePackEntry[];
  industry: MillforgePackEntry[];
  skeletons: MillforgePackEntry[];
  teams: MillforgeTeamCombo[];
}

export interface MillforgePack {
  index: MillforgePackIndex | null;
  meta: null | {
    commit: string;
    imported_at: string;
    ref: string;
    url: string;
  };
  pack: string;
  parse_error: null | string;
}

export interface MillforgeRole {
  budget: number;
  budget_ok: boolean;
  kind: string;
  lines: number;
  role: string;
  soul: string;
  soul_sha256: string;
}

export interface MillforgeBuild {
  build_id: string;
  fragments: string[];
  lang: string;
  ok: boolean;
  pack: string;
  provenance: Record<string, unknown>;
  roles: MillforgeRole[];
  source: string;
  spawn_specs: string[];
  team: string;
}

export interface MillforgeInjectEntry {
  error?: string;
  mode?: string;
  name?: string;
  prev_sha256?: string;
  role_id: string;
  status: string;
  verified?: boolean;
  worker?: string;
}

export interface MillforgeInjection {
  at: string;
  build_id: string;
  core_skill: { status: string };
  created: MillforgeInjectEntry[];
  id: string;
  partial: boolean;
  souls: MillforgeInjectEntry[];
  team: string;
}

export interface CatalogSlice {
  agentspecs: {
    /** 键 = `<name>@<version>`；查不到 → 502「AgentSpec 获取失败」。 */
    detail: Record<string, AgentSpecMapping>;
    items: AgentSpecSummary[];
    /** false → list / detail 回 400「Nacos 未配置」。 */
    nacosConfigured: boolean;
    /** 非空时 list 仍回 200，带上这句 `note`（上游失败的形态）。 */
    note: string;
  };
  millforge: {
    /** 键 = build_id。 */
    builds: Record<string, MillforgeBuild>;
    /** false → connector 域全部回 503。 */
    connectorReachable: boolean;
    /** 发布索引：键 = 通道（alpha / beta / stable）→ 模块表。 */
    index: Record<string, Record<string, MillforgeModuleEntry>>;
    /** false → `GET /millforge/index` 回 404（旧 Controller）。 */
    indexSupported: boolean;
    /** 最新在前，最多 50 条。 */
    injections: MillforgeInjection[];
    nextBuildId: number;
    nextInjectionId: number;
    /** 键 = 包名 → 包内相对路径 → 文本内容。 */
    packFiles: Record<string, Record<string, string>>;
    packs: MillforgePack[];
    source: MillforgeSource;
  };
}
