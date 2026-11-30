# 03 · API 契约（资源类路由）— 有状态 Mock Server 规格

> 来源：AgentTeams Dashboard v1.4.1（React/Next.js），源码根 `<源端仓库>`。
> 本文所有相对路径均相对该根目录；`file:line` 为 v1.4.1 源码行号。
> 范围：`src/app/api/agentteams/` 下 `workers/**`、`teams/**`、`team-tasks/**`、`humans/**`、`managers/**`、`members/**`、`runtimes/**`、`packages/**`、`agentspecs/**`、`millforge/**`、`status/**`、`cluster-status/**`、`infrastructure/**`、`version/**`、`healthz/**`、`mode/**`、`setup/**` 共 **76 个 `route.ts`**，以及 `proxy-helper.ts`、`src/lib/server-auth.ts`、`src/lib/rbac-engine.ts`、`src/middleware.ts` 等共享逻辑。
> 约定：凡源码/测试/文档中找不到依据的内容一律标 「未确定」，不做推测。JSON 示例若取自测试夹具会注明出处；注明「示例（按类型构造）」的是按 TS 类型拼出的合法样例，不是抓包。

## 目录

- 0 读法与总览
- 1 横切行为（所有路由共用）
- 2 核心数据模型（TS 接口，源码原样）
- 3 路由条目：Workers 核心
- 4 路由条目：Worker 配置面（runtime-config / members config / surface / loops / tools / coding-cli）
- 5 路由条目：Worker 运行面（channels / chats / checkpoints / mcp / approval / workspace-files / files / skills / plugins / gateway-probe）
- 6 路由条目：Teams / team-tasks
- 7 路由条目：Humans
- 8 路由条目：Managers
- 9 路由条目：packages / agentspecs / millforge
- 10 路由条目：平台（status / cluster-status / version / healthz / mode / infrastructure / setup）
- 11 Seed 数据提案
- 12 Mock 状态机与实现清单
- 13 「未确定」汇总

---

## 0 读法与总览

每个条目的固定字段：

| 字段 | 含义 |
|---|---|
| **路由** | `METHOD /api/agentteams/...`，动态段用 Next 的 `[param]` 记法 |
| **上游** | BFF 转发到 Controller（或 MinIO / Docker / Nacos / connector）的路径，mock 不需要实现上游，只用于理解语义 |
| **调用方** | 客户端函数 + UI 位置 `file:line` |
| **请求** | query / body 字段、类型、必填性；BFF 自身的校验规则与失败状态码/响应体 |
| **响应** | TS 形状 + 字段含义 + JSON 示例 |
| **权限** | 最低会话等级（L1/L2/L3，见 1.3）与被拒响应 |
| **状态效应** | 有状态 mock 应如何改内存状态、后续读应返回什么 |

BFF（Next API route）绝大多数是「薄代理」：校验路径段 → 等级门 → 原样转发 → 原样回传状态码与 JSON。因此**成功响应体的形状由 Controller 决定**，本文从客户端 TS 类型、测试夹具与 `docs/` 反推；BFF 自己生成的响应体（校验失败、RBAC 拒绝、聚合类路由）则逐字照抄源码。

---

## 1 横切行为

### 1.1 URL、basePath 与尾斜杠

- 客户端统一经 `apiUrl()`（`src/lib/api-base.ts:11-18`）拼 URL：前缀 `NEXT_PUBLIC_BASE_PATH`（默认空），并**强制给 pathname 补尾斜杠**（query 不动）。例：`/api/agentteams/workers/?fields=spec`、`/api/agentteams/teams/alpha-team/`。原因：Next 配置 `trailingSlash: true`，无尾斜杠的 POST 会被 308。
- 少数直接 `fetch` 的调用点不经 `apiUrl()`，发的是**无尾斜杠**形式（如 `worker-detail-panel.tsx:218` 的 `/loops/status?session_id=`、`worker-tools-panel.tsx:46`）。
- **Mock 必须同时接受带/不带尾斜杠两种形式，且都直接应答（不要 308）**。
- 路径段由客户端 `encodeURIComponent` 编码（测试：`biz team` → `/teams/biz%20team/attention/`，`src/lib/agentteams-api.test.ts`）。

### 1.2 中间件与身份（`src/middleware.ts`）

- matcher：`/api/agentteams/:path*`。`OPTIONS` 直接放行。
- 免登录路径（前缀匹配）：`/api/agentteams/setup/ensure-ai`、`/api/agentteams/setup/backends`、`/api/agentteams/mode`、`/api/agentteams/healthz`。
- 其余路径无有效会话 → **401** `{"error":"Unauthorized"}`。
- 通过后中间件向下游 handler 注入可信头：`x-agentteams-user: <name>`、`x-agentteams-user-level: <1|2|3>`（浏览器自带的同名头会被删除后重写）。
- `AGENTTEAMS_AUTH_DISABLED=true`：身份固定为 `AGENTTEAMS_LOCAL_USER ?? 'local-admin'`、等级 `AGENTTEAMS_LOCAL_USER_LEVEL ?? 3`，响应头带 `x-agentteams-auth-mode: disabled`。
- 无状态部署（`DASHBOARD_STATELESS=1`）：身份由浏览器 Bearer 向 Controller 解析；失败 → 401 `{"error":"Unauthorized"}` 或 `{"error":"凭据无效或已失效，请重新登录","detail":...}`；后端不可达 → **503** `{"error":"无法解析身份（后端不可达）","detail":...}`；响应头 `x-agentteams-auth-mode: stateless`。
- Mock 建议：用 cookie 会话或一个调试头（如 `x-mock-level`）决定当前等级；默认 L3。

### 1.3 权限等级门

会话等级（Dashboard 标尺，`src/lib/rbac-engine.ts`）：

| 会话等级 | 中文称谓 | 允许的 Permission |
|---|---|---|
| 1 | 观察者 | `view` |
| 2 | 操作者 | `view`、`wake`、`sleep`、`ensure-ready` |
| 3 | 管理员 | `view`、`create`、`update`、`delete`、`wake`、`sleep`、`ensure-ready`、`manage` |

注意：Human CR 的 `permissionLevel` 标尺**相反**（1=管理员 > 2=团队成员 > 3=Worker）。登录时映射 `{1:3, 2:2, 3:1}`（CR→会话）。本文「L1/L2/L3」均指**会话等级**。

两种门（`src/lib/server-auth.ts`）：

1. `enforceServerSideRbac(request, action, 'worker'|'team', name)`。拒绝 → **403**：
   ```json
   { "success": false, "error": "权限等级 2 不允许 \"update\" 操作", "action": "update", "resourceType": "worker", "resourceName": "alice-dev" }
   ```
   `error` 文案来自 `rbac-engine.checkPermission` 的 `reason`（等级不足时为 `权限等级 N 不允许 "<action>" 操作`）。BFF 构造的身份不带 `accessibleTeams/accessibleWorkers`，因此 **BFF 层只做等级判断，不做资源范围过滤**（范围由 Controller 执行；mock 可不实现）。
2. `enforceLevelOnlyRbac(request, action, resourceType, resourceName)`（全局资源）。拒绝 → **403**：
   ```json
   { "success": false, "error": "权限等级 2 不允许 \"update\" gateway.consumer 操作", "action": "update", "resourceType": "gateway.consumer", "resourceName": "alice-dev" }
   ```
- 两者在请求**没有身份头**时返回 `null`（放行）。
- 拒绝时会写一条审计：`action: "rbac.deny.<action>"`、`severity: "warning"`。
- 没有调用这两个函数的路由 = **只要登录即可**（L1 即可访问），条目中写「无 BFF 等级门」。很多 GET 都属于此类；Controller 侧还可能再拒（403/404），mock 可不模拟。
- 额外的 env 门（仅 Worker 写）：见 1.8。

### 1.4 错误体形状（客户端如何取错误文案）

六种来源，形状不同，客户端都能解析：

| 来源 | 形状 | 例 |
|---|---|---|
| BFF 自身校验 / 中间件 | `{ "error": string }` | `{"error":"非法 Worker 名"}` |
| BFF RBAC | `{ "success": false, "error": string, "action", "resourceType", "resourceName" }` | 见 1.3 |
| Controller 原样透传 | `{ "message": string }`（`httputil.ErrorResponse`）；乐观锁冲突等带额外字段 | `{"message":"team not found"}` |
| BFF HTML 兜底 | `{ "message": string, "upstream_status": number }` | 见 1.5 |
| BFF 静态模式 | `{ "success": false, "error", "code": "STATIC_MODE_UNAVAILABLE", "capability" }` | 见 1.9 |
| member-config 面（Controller） | `{ "error": "<code>", ...detail }`，`error` 是机器码（`stale_rev` 等） | 见 4.2 |

客户端解析规则：
- `proxyRequest`（`src/lib/agentteams-api.ts:982-1038`）：非 2xx → 抛 `ApiError("API Error <status>: <响应体原文>", status, path)`。
- `formatErrorMessage`（`src/lib/api-error.ts`）从 `API Error NNN: {json}` 中依次取 `message` → `error` → `detail`；4xx 直接显示文案，5xx 显示 `服务器错误 (NNN): <文案>`；若体内 `upstream_status` 与 HTTP 状态不同则追加 `（upstream NNN）`。
- `extractErrorDetail` / `requestJson`（`src/lib/api-base.ts`）：`message` 优先于 `error`。
- `describeWorkerDeleteError`：Worker DELETE 返回 **409** 且文案匹配 `/member of team ([^;"\s]+)/` 时，提示「Worker "x" 属于团队 "y"，请先在团队详情中将其移出后再删除」。**Mock 删除仍属于某团队的 Worker 时应返回 409 `{"message":"worker alice-dev is a member of team alpha-team; remove it from the team first"}`**（文案中 `member of team <name>` 这一片段是客户端依赖点；其余措辞「未确定」）。
- `isUnsupportedEndpointError`：404/405 视为「该 Controller 版本不支持此端点」，多处 UI 用它做降级。

### 1.5 `proxyToAgentTeams` 通用行为（`src/app/api/agentteams/proxy-helper.ts`）

- 默认超时 **10000ms**（个别路由传 `timeoutMs`）；对候选 Controller 地址做 failover；同一地址传输层失败后 300ms 重试一次；**任何 HTTP 响应（含 4xx/5xx）原样返回，不重试**。
- 全部不可达 → **502** `{ "error": "后端地址全部不可达 (all N backend address(es) unreachable)", "details": [{ "url": "...", "error": "..." }] }`。读上游 body 失败 → 502 `{error}`。
- POST/PUT/PATCH 请求体按文本转发，`content-type: application/json`（multipart / rawBody 路由除外）。
- 上游 **204** → 空体 204。上游 **304** 仅在条件读（1.6）或 `allowUpstream304` 时允许，否则 502 `{"error":"Controller returned 304 without a matching validator"}`。
- HTML 兜底：上游 body 以 `<!doctype html` / `<html` 开头 → **502**
  ```json
  { "message": "上游返回了 HTML 页面而非 API 数据（常见原因：目标 Worker 不存在，请求被网关兜底到了控制台页面，或上游登录态失效）", "upstream_status": 200 }
  ```
- 响应头：只保留 `content-type` 与各路由声明的 passthrough 头；固定追加 `cache-control: no-store, no-cache, must-revalidate, proxy-revalidate`、`pragma: no-cache`、`expires: 0`。
- `?controllerUrl=` 查询参数：仅 L3 / 登录前会话且主机在 SSRF 白名单内时才生效（覆盖目标 Controller）；BFF 转发上游前会剥掉它。**Mock 应忽略该参数**（`healthz` 例外见 10 章）。
- 客户端硬要求（`proxyRequest`）：2xx 且非 204 的响应 **必须** `content-type: application/json`，否则抛 `API returned non-JSON response`（测试 `agentteams-api.test.ts`「200 non-JSON body」）。因此 mock 的 DELETE/动作类接口要么回 204，要么回 JSON。

### 1.6 条件读与 ETag（列表投影缓存）

- BFF 仅对以下上游 GET 做条件读：`/api/v1/version`、`/api/v1/skills`、`/api/v1/mcp-servers`、`/api/v1/gateway/ai-routes`、以及 **`/api/v1/workers?fields=spec`**。
- BFF 把上游 ETag 重新包装为 `W/"<32 位 hex 的 validatorScope>.<base64url(上游 ETag)>"`，并加 `Vary: Authorization, Cookie`。validatorScope 绑定（身份名、等级、上游凭据、目标地址），换任一项 → 旧 validator 失效、返回 200 全量（`worker-projection-cache.test.ts`）。
- 命中 → **304 空体**，带同一 `ETag` 与 `Cache-Control: private, no-store`。
- `fields=status`、无 `fields`、`fields=spec,status` 的响应**不带 ETag**，永不 304。
- 客户端 `conditionalFetch`（`src/lib/conditional-fetch.ts`）：仅对 `/api/agentteams/(version|skills|mcps)` 与 `/api/agentteams/workers?fields=spec` 缓存（内存，最多 64 条）并发 `If-None-Match`；收到 304 但本地无缓存/并发写过 → 去掉 `If-None-Match` 重发一次；**任何非 GET 请求前后都会清空该缓存**；`init.cache === 'reload'` 时不带 `If-None-Match`。
- Mock 实现：为 workers 的 spec 投影维护一个版本号，任一 Worker 的 spec 字段变更/增删时 +1；`ETag: W/"mock-spec-<ver>"`；`If-None-Match` 相等 → 304 空体；`/version` 同理（常量 ETag）。不实现 ETag 也合法（客户端在无 ETag 时退化为每次全量）。

### 1.7 审计副作用

`proxyToAgentTeams` 对 **POST/PUT/PATCH/DELETE** 追加一条 Dashboard 自持审计（JSONL，`AuditEventRecord{id,timestamp,severity,actor,actor_level,entity_type,entity_name,action,details,source_ip}`）：
- `entity_type`：上游路径中的 `workers|teams|managers|humans` → `worker|team|manager|human`，否则 `system`；`entity_name` = 其后一段。
- `action`：资源名后还有路径段 → 取最后一段（如 `wake`、`restart`）；否则 POST→`create`、PUT/PATCH→`update`、DELETE→`delete`。
- `details`：`"<METHOD> <path> → upstream <STATUS>"`；`severity`：<400 `info`，否则 `warning`。
- 路径含 `/probe`、`/presign`、`/test`、`/ensure-ai`、`/login`、`/status` 的不记；无身份头的不记。
- 另外前端 `auditMutation()`（`src/hooks/use-agentteams-mutations.ts`）会写浏览器侧审计 store（非本文范围）。
- Mock：若同时 mock 了审计列表接口（见其他清单文档），应在写操作成功/失败后追加记录；否则可忽略。

### 1.8 环境变量可见性（Worker 专属，`workers/environment-access.ts`）

- 写：`POST /workers`、`PUT /workers/[name]` 的 body **自身含 `env` 键**且会话等级 ≠ 3 → **403** `{"error":"环境变量仅允许管理员修改"}`（先于 RBAC 门执行）。
- 读：对非 L3 会话，成功响应中的每个 Worker 对象（数组、`{workers:[...]}`、单对象三种形状）执行 `delete worker.env; worker.envEditable = false`。测试夹具：L2 读 `{"workers":[{"name":"a","env":{"SECRET":"test-only"}}]}` → `{"workers":[{"name":"a","envEditable":false}]}`。
- L3 读：原样返回（Controller 给出 `env` 与 `envEditable`）。

### 1.9 无状态部署的 501

`DASHBOARD_STATELESS=1` 且服务端零凭据时，下列前缀直接 **501**（`src/lib/static-mode.ts`）：

```json
{ "success": false, "error": "「Nacos Agent 目录」需要服务端凭据，当前为无状态部署（服务端零凭据），该功能不可用", "code": "STATIC_MODE_UNAVAILABLE", "capability": "nacos" }
```

本文范围内涉及：`/api/agentteams/agentspecs/`（capability `nacos`，label `Nacos Agent 目录`）、`/api/agentteams/infrastructure`（capability `infrastructure`，label `基础设施健康探测`）。Mock 默认按有状态部署，不返回 501。

### 1.10 外部 Higress 模式守卫

`external-model-binding-guard.ts` 仅当 `AGENTTEAMS_HIGRESS_ADAPTER_MODE === 'external'` 时生效：Manager/Worker 创建与模型更新、Worker wake/ensure-ready 会检查模型别名绑定，不可用 → **409** `{error}`，配置错误 → **503** `{error}`。Mock 默认 `direct` 模式，不触发。

### 1.11 客户端轮询节奏（决定 mock 的「时间推进」粒度）

| 数据 | hook | queryKey | 间隔 | 备注 |
|---|---|---|---|---|
| Workers | `useWorkers`（`src/hooks/use-agentteams-workers.ts`） | `['agentteams-workers']` | 15000ms | `listWorkerSummaries`（双投影，见 3.1） |
| Teams | `useTeams` | `['agentteams-teams']` | 15000ms | |
| Humans | `useHumans` | `['agentteams-humans']` | 15000ms | 仅 `userLevel >= 3` 启用 |
| Managers | `useManagers` | `['agentteams-managers']` | 15000ms | 仅 `userLevel >= 3` 启用 |
| 健康 | `useAgentTeamsStatus` | — | 15000ms | `GET /healthz/` 读 text |
| 集群统计 | `useClusterStatus` | `['agentteams-cluster-status']` | 15000ms | 默认值 `{kubeMode:false,totalWorkers:0,totalTeams:0,totalHumans:0}` |
| 版本 | `useVersion` | — | 300000ms | ETag 条件读 |
| 基础设施 | `useInfrastructure` | — | 30000ms | |

react-query `retry: 1`。`usePhaseWatcher`（`src/hooks/use-phase-watcher.ts`）对比相邻两次轮询的 `phase`，变化时发站内通知（`Worker "x" 状态变更：Sleeping → Running`；目标为 `Failed` → error，`Running`/`Ready`（团队 `Active`）→ info，其余 warning；列表中消失 → 「已移除」）。**Mock 的 phase 迁移只要在下一次轮询可见即可**。

写操作后的失效：所有 Worker/Team/Human/Manager mutation 成功后 `invalidateQueries` 对应列表 + `['agentteams-cluster-status']`；因此 mock 的 `cluster-status` 计数必须与资源集合实时一致。

### 1.12 路径段校验（BFF 自身，先于等级门）

- `isValidNameSegment`（`src/lib/skill-package.ts:36-48`）：非空、不是 `.`/`..`、不含 `/` `\`，且匹配 `/^[A-Za-z0-9][A-Za-z0-9._-]*$/`。失败 → **400** `{"error":"非法 Worker 名"}`（各资源文案不同，条目中列出）。
- **不做名称校验**的 Worker 路由（直接 `encodeURIComponent` 后转发）：`/workers`、`/workers/[name]`、`wake`、`sleep`、`ensure-ready`、`plugins`、`plugins/install`、`gateway-probe`、`workspace-files/[sub]`。
- 客户端创建时的名称规则（`src/lib/resource-name.ts`）：Worker 名 trim 后长度 3–20（嵌入式模式下 Worker 名用作 MinIO access key；超限时 Controller provisioning 报 `access key length should be between 3 and 20`）。这是**前端**校验，BFF 不重复。

---

## 2 核心数据模型（源码原样）

以下接口全部照抄 `src/lib/agentteams-api.ts`（行号见注释），是 mock 响应体的权威形状。

### 2.1 枚举（UI 分支所依赖的全部字面量）

```ts
// src/lib/agentteams-api.ts:29-37
export type WorkerPhase = 'Pending' | 'Running' | 'Sleeping' | 'Updating' | 'Stopped' | 'Failed' | 'Ready';
export type WorkerState = 'Running' | 'Sleeping' | 'Stopped';
export type WorkerRuntime = 'openclaw' | 'copaw' | 'hermes' | 'openhuman' | 'qwenpaw' | 'deepseek-harness';
export type TeamPhase = 'Pending' | 'Active' | 'Degraded' | 'Failed';
export type HumanPhase = 'Pending' | 'Active' | 'Failed';
export type ManagerPhase = 'Running' | 'Pending' | 'Failed';
export type ManagerState = 'Running' | 'Sleeping' | 'Stopped';
export type RequestModelAlias = string;
```

UI 对这些值的分支（mock 的 seed 需逐一覆盖）：

| 字段 | 值 | UI 行为（出处） |
|---|---|---|
| `worker.phase` | `Running` / `Ready` | 卡片可「休眠」（`worker-card.tsx` `canSleep`）；健康分 100；会话态可为 running/done |
| | `Sleeping` / `Stopped` | 卡片可「唤醒」（`canWake`）；详情面板 `sleeping=true`；会话态恒 idle |
| | `Pending` / `Stopped` | 显示「Ensure Ready」（`worker-detail-panel.tsx` `showEnsureReady`、`worker-table.tsx`） |
| | `Pending` | 叙述「等待 Controller 派发镜像，预计 < 2 分钟」（`worker-activity.ts`）；wake/sleep 乐观态也置为它 |
| | `Updating` | 叙述「正在拉取新镜像」；健康分 50 |
| | `Failed` | 取 `message` 首行（≤40 字）作叙述；phase-watcher 发 error 通知；健康分 0 |
| `worker.state` | `Sleeping` | 表格菜单显示「唤醒」（`worker-table.tsx`） |
| | `Running` | 表格菜单显示「休眠」 |
| `worker.runtime` | `qwenpaw` | 详情走专用面板（runtime-config / tools / channels / approval / loops）；知识面（workspace-files）仅 qwenpaw |
| | `openclaw` / `hermes` | 走 member-config surface 面（4.2/4.3） |
| | `deepseek-harness` | 可创建，标签「DeepSeek Harness（实验）」（`runtime-options.ts`）；surface 404 → 降级视图 |
| | `copaw` | legacy：不可创建/不可切换到；卡片出现「升级到 QwenPaw」 |
| | `openhuman` | legacy（`isLegacyRuntime`） |
| `worker.containerState` | 小写比较：`running`/`created`/`paused`/`restarting`/`removing`/`exited`/`dead`/空串 | `agent-health.ts` 打分（100/60/40/30/10/10/0/80，未知 60） |
| `worker.agentStatus` | `idle` / `running` / `disabled` | `worker-session-state.ts`：`running`（或 `runningTaskCount > 0`）→ running；`lastFinishAt` 在 10 分钟内 → done；否则 idle |
| `worker.roomID` | 空串 | 聊天按钮禁用；不请求 `loops/status` |
| `worker.message` | 非空 | 卡片出现「有运行提示，查看详情」 |
| `worker.envEditable` | `true` | 编辑表单才回填/发送 `env` |
| `team.phase` | `Active` / `Degraded` / `Failed` / `Pending` | 颜色与通知等级（`phase-colors.ts`、`use-phase-watcher.ts`） |
| `human.permissionLevel` | 1 / 2 / 3 | 1=管理员、2=团队成员、3=Worker 级（CR 标尺） |
| `manager.phase` | `Running` / `Pending` / `Failed` | 同上 |

### 2.2 Worker

```ts
// :39-96
export interface ExposedPort { port: number; domain: string; }

// LLM 调优字段：空/缺省 = 未设置（回退团队默认，再回退 QwenPaw registry 默认）。Worker / Team 同构。
export interface LlmTuningFields {
  llmMaxRetries?: string;
  llmBackoffBase?: string;
  llmBackoffCap?: string;
  llmMaxConcurrent?: string;
  llmMaxQpm?: string;
  llmRateLimitPause?: string;
  llmRateLimitJitter?: string;
  llmAcquireTimeout?: string;
  llmStreamFirstContentTimeout?: string;
  llmStreamIdleTimeout?: string;
}

export interface WorkerResponse extends LlmTuningFields {
  env?: Record<string, string>;
  envEditable?: boolean;
  name: string;
  phase: WorkerPhase;
  state: WorkerState;
  containerManaged: boolean;
  model: RequestModelAlias;
  /** APIG Model API name（per-worker LLM provider）；列表投影可能缺省。 */
  modelProvider?: string;
  runtime: WorkerRuntime;
  image: string;
  containerState: string;
  matrixUserID: string;
  roomID: string;
  message: string;
  exposedPorts?: ExposedPort[];
  team: string;
  role: string;
  skills?: string[];
  agents?: string;
  mcpServers?: { name: string; url: string; transport: string }[];
  version?: string;
  /** ISO8601 time when the worker entered the current phase (optional, backend vNext). */
  stateStartedAt?: string;
  /** ISO8601 time of the worker's most recent Matrix activity (optional, backend vNext). */
  lastActivityAt?: string;
  /** Short summary of the most recent task (optional, <= 32 chars, backend vNext). */
  lastTaskSummary?: string;
  /** "idle" | "running" | "disabled"; empty/undefined = not reported (older controller). */
  agentStatus?: 'idle' | 'running' | 'disabled' | (string & {});
  runningTaskCount?: number;
  lastRunAt?: string;
  lastFinishAt?: string;
}

// :674-705
export interface CreateWorkerRequest {
  name: string;
  model?: RequestModelAlias;
  modelProvider?: string;
  runtime: WorkerRuntime;
  image?: string;
  soul?: string;
  agents?: string;
  skills?: string[];
  mcpServers?: { name: string; url: string; transport: string }[];
  package?: string;
  state?: WorkerState;
  containerManaged?: boolean;
}

// LLM 调优：空串 = 清除回默认；缺省 = 不改动。
export interface UpdateWorkerRequest extends LlmTuningFields {
  env?: Record<string, string>;
  model?: RequestModelAlias;
  /** 缺省 = 保持控制器现值（合并语义）。 */
  modelProvider?: string;
  runtime?: WorkerRuntime;
  image?: string;
  soul?: string;
  agents?: string;
  skills?: string[];
  mcpServers?: { name: string; url: string; transport: string }[];
  package?: string;
  state?: WorkerState;
  containerManaged?: boolean;
}
```

说明：
- `team`：所属 Team 的 CR 名（未入队为空串）；`role`：`team_leader` | `worker`（未入队时的取值「未确定」，seed 用空串）。
- `soul` 只出现在请求中，`WorkerResponse` 没有 `soul` 字段（UI 不回读）。
- LLM 调优 registry 默认值：重试 3 / 退避基数 1 / 退避上限 10 / 并发 10 / QPM 600 / 限流暂停 5 / 抖动 1 / 获取超时 300。

### 2.3 Team

```ts
// :98-122
export interface TeamResponse extends LlmTuningFields {
  name: string;
  teamName: string;
  phase: TeamPhase;
  description: string;
  admin: { name: string } | null;
  humanMembers: string[];
  leaderName: string;
  leaderHeartbeat: { enabled: boolean; every: string } | null;
  workerIdleTimeout: string;
  teamRoomID: string;
  leaderDMRoomID: string;
  leaderReady: boolean;
  readyWorkers: number;
  totalWorkers: number;
  message: string;
  /** 缺省 = 控制器默认 true；旧控制器不投影。 */
  peerMentions?: boolean;
  workerNames: string[];
  workerExposedPorts: Record<string, ExposedPort[]>;
  /** 如 "10m"；旧控制器不投影。 */
  heartbeatEvery?: string;
  /** 留空 = 继承各 Worker 主模型。 */
  subagentModel?: string;
}

// :707-750
export interface CreateTeamRequest extends LlmTuningFields {
  name: string;
  teamName?: string;
  description?: string;
  leader?: { name: string };
  admin?: { name: string };
  workerNames?: string[];
  humanMembers?: string[];
  defaultWorkerModel?: RequestModelAlias;
  defaultWorkerRuntime?: WorkerRuntime;
  heartbeatEvery?: string;
  subagentModel?: string;
  peerMentions?: boolean;
}

export interface UpdateTeamRequest extends LlmTuningFields {
  teamName?: string;
  description?: string;
  leader?: { name: string } | null;
  admin?: { name: string } | null;
  workerNames?: string[];
  humanMembers?: string[];
  defaultWorkerModel?: RequestModelAlias;
  defaultWorkerRuntime?: WorkerRuntime;
  /** controller v1.2.x 的 PUT 会忽略该字段——保存后回读不一致时抽屉明示「服务端未应用」。 */
  workerIdleTimeout?: string;
  peerMentions?: boolean;
  /** null = 清空回 Controller 默认。 */
  heartbeatEvery?: string | null;
  /** null = 清空（继承各 Worker 主模型）。 */
  subagentModel?: string | null;
}

export type TeamWorkerMember = { name: string; role: 'team_leader' | 'worker' };
```

**线上请求体与上面的 UI 类型不同**（重要，见 6.2/6.3）：`createTeam`/`updateTeam` 在发出前把 `leader + workerNames` 折叠为 `workerMembers: TeamWorkerMember[]`，并剥掉 `workerNames`/`leader`/`defaultWorkerModel`/`defaultWorkerRuntime`。

Team attention（只读收件箱）：

```ts
// :134-189
export interface TeamAttentionOption { id: string; label: string; description: string; }
export interface TeamAttentionNotified {
  sent: boolean; roomAccepted: boolean; channelAccepted: unknown;
  recipients: unknown[]; gaps: unknown[]; at: string;
}
export interface TeamAttentionItem {
  taskId: string;
  eventId: string | null;
  teamId: string;
  projectId: string;
  kind: string;
  question: string;
  options: TeamAttentionOption[];
  requestedAt: string;
  timeoutAt: string;
  overdue: boolean;
  resolved: boolean;
  resolvedVia: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  resolution: string | null;
  freeform: boolean;
  notified: TeamAttentionNotified | null;
  roomId: string;
  /** `/projects/{id}/tasks/{taskId}` */
  url: string;
}
export interface TeamAttentionResponse { team_id: string; items: TeamAttentionItem[]; count: number; truncated: boolean; }
```

Team 模块 / 插件元数据：

```ts
// :329-360
export interface PluginMetadataEntry {
  id?: string; name?: string; version?: string; description?: string; author?: string;
  enabled?: boolean; loaded?: boolean; plugin_type?: string; frontend_entry?: string;
}
export interface TeamModuleMember { worker: string; version?: string; loaded: boolean; }
export interface TeamModuleView {
  module: string; name?: string; kind?: string;
  versions: Record<string, number>; members: TeamModuleMember[]; consistent: boolean;
}
export interface TeamModulesResponse { team: string; modules: TeamModuleView[]; errors?: Array<{ worker: string; error: string }>; }

// :400-419
export interface ModuleInstallRequest {
  module: string;
  source: 'github' | 'gitcode';
  repo?: string; ref?: string;
  channel?: 'alpha' | 'beta' | 'stable';
  version?: string; artifact?: string; sha256?: string;
}
export interface ModuleInstallResult {
  installed?: boolean; loaded?: boolean; previous_version?: string;
  updated?: string[]; target_version?: string; failed?: Record<string, string>;
  [key: string]: unknown;
}
```

### 2.4 Human

```ts
// :191-249
export interface HumanResponse {
  systemAdmin?: boolean;
  name: string;
  phase: HumanPhase;
  displayName: string;
  matrixUserID: string;
  initialPassword: string;
  rooms: string[];
  message: string;
  permissionLevel?: number;
  accessibleTeams?: string[];
  accessibleWorkers?: string[];
  groupAllowFrom?: string[];
  email?: string;
  note?: string;
}
/** quotaBytes null = 无限制，0 = 零额度；quotaFiles 前向兼容（当前 Controller 未实现）。 */
export interface HumanQuotaResponse { usedBytes: number; quotaBytes: number | null; quotaFiles?: number | null; }
export interface SetHumanQuotaRequest { quotaBytes: number | null; quotaFiles?: number | null; }
export interface HumanConfigRecord extends HumanResponse {
  capabilities?: string[];
  modelAccess?: unknown;
  workspaceAccess?: unknown;
  spec?: Record<string, unknown>;
}
export interface SaveHumanConfigResult { method: 'PUT' | 'PATCH'; }

// :299-320
export interface HumanSyncStatus { entries: number; tombstones: number; generation: number; updatedAt: string; updatedBy: string; }
export interface HumanSyncManifest {
  version: number; generation: number; entries: Record<string, unknown>;
  tombstones: unknown[]; updatedAt: string; updatedBy: string;
}
export interface HumanSyncManifestRead { manifest: HumanSyncManifest; etag: string | null; }

// :802-819
export interface CreateHumanRequest {
  name: string; displayName: string; email?: string;
  permissionLevel?: 1 | 2 | 3;
  accessibleTeams?: string[]; accessibleWorkers?: string[]; note?: string;
}
export interface UpdateHumanRequest {
  displayName?: string; email?: string; permissionLevel?: 1 | 2 | 3;
  accessibleTeams?: string[]; accessibleWorkers?: string[]; note?: string;
}
```

列表响应**不带** `initialPassword`（上游 #1481，`docs/INTERFACES.md:229`）；只有 `GET /humans/[name]` 详情带。

### 2.5 Manager

```ts
// :254-291
/** PUT 的 config 是整对象替换；空串 = 回退 Controller 默认（15m / 720m / admin-dm）。 */
export interface ManagerConfigInfo { heartbeatInterval?: string; workerIdleTimeout?: string; notifyChannel?: string; }
export interface ManagerMcpServer { name: string; url: string; transport?: string; }
export interface ManagerResponse {
  name: string;
  phase: ManagerPhase;
  state: ManagerState;
  model: RequestModelAlias;
  modelProvider?: string;
  runtime: string;
  image: string;
  matrixUserID: string;
  roomID: string;
  leaderDMRoomID?: string;
  version: string;
  message: string;
  welcomeSent: boolean;
  /* controller 的 managerToResponse 目前只映射标量列，详情响应同样不带下列字段；缺省时抽屉降级为「未配置」。 */
  soul?: string;
  agents?: string;
  skills?: string[];
  mcpServers?: ManagerMcpServer[];
  env?: Record<string, string>;
  config?: ManagerConfigInfo;
}

// :821-851
export interface CreateManagerRequest { name: string; model?: RequestModelAlias; modelProvider?: string; runtime?: string; image?: string; }
export interface UpdateManagerRequest {
  model?: RequestModelAlias; modelProvider?: string; runtime?: string; image?: string;
  /** Controller 仅应用非空值——空串无法清除既有内容。 */
  soul?: string; agents?: string;
  /** 非 nil = 整表替换（空数组 = 清空）。 */
  skills?: string[]; mcpServers?: ManagerMcpServer[];
  /** controller 目前没有 env 字段，PUT 会静默忽略——抽屉保存后回读不一致会明示「未生效」。 */
  env?: Record<string, string>;
  /** 整对象替换；空串 = 回退默认。 */
  config?: ManagerConfigInfo;
  /** 期望生命周期状态（desired-state 语义）。 */
  state?: ManagerState;
}
```

### 2.6 平台 / 存储 / 杂项

```ts
// :867-978
export interface ClusterStatus { kubeMode: boolean; totalWorkers: number; totalTeams: number; totalHumans: number; }
export interface VersionInfo { controller: string; kubeMode: boolean; }
// v1.2.0+ kubeMode 为字符串 'embedded' | 'incluster'；旧版为 boolean。
export function normalizeKubeMode(value: unknown): boolean {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') return value === 'incluster' || value === 'k8s';
  return false;
}
export type ExternalServiceState = 'unconfigured' | 'reachable' | 'unreachable';
export interface ExternalServiceStatus { configured: boolean; endpoint?: string; state: ExternalServiceState; httpStatus?: number; error?: string; }
export interface HigressStatus { mode: 'direct' | 'external'; gateway: ExternalServiceStatus; console: ExternalServiceStatus; healthy: boolean; }
export interface InfrastructureInfo {
  minio?: { healthy: boolean; endpoint: string; buckets: string[] };
  higress?: HigressStatus;
  matrix?: { healthy: boolean; homeserver: string };
  kubernetes?: { healthy: boolean; version: string };
  controller?: { healthy: boolean; version: string };
  sglang?: { healthy: boolean; endpoint: string };
}
export interface StorageObject { key: string; size: number; lastModified?: string; etag?: string; isPrefix?: boolean; }
export interface WorkerSkillsListResponse { skills: string[]; }
export interface WorkerSkillUploadResponse { success: boolean; skillName: string; description: string; filesCount: number; prefix: string; note?: string; }
export interface LogLine { timestamp: string; level: string; component: string; message: string; }
```

### 2.7 Worker 配置面（member-config / surface / runtime-config / loops / tools / coding-cli）

```ts
// src/lib/runtime-surface.ts:18-82
export type SurfaceFieldType =
  | 'string' | 'number' | 'boolean' | 'secret' | 'array' | 'record' | 'object'
  | 'int' | 'float' | 'bool' | 'string-list' | 'enum';
export interface SurfaceField {
  key: string;                 // 点分路径；可含 `*` 模板段
  label?: string;
  type: SurfaceFieldType;
  default?: unknown;
  unit?: string;
  applies: 'hot' | 'next-turn' | 'restart';
  class?: 'selection' | 'definition' | 'policy';
  sensitive?: boolean;
  group?: string;
  enum?: string[];
  description?: string;
  tab?: string;
  section?: string;
  advanced?: boolean;
}
export interface SurfaceFace { id: string; label?: string; fields: SurfaceField[]; }
export interface RuntimeSurface { runtime: string; runtimeVersion?: string; surfaceVersion?: string; faces: SurfaceFace[]; }
export interface ConfigState {
  runtime: string;
  /** Disk sha256 hex — optimistic lock token for the next write. */
  rev: string;
  /** Nested document; sensitive leaves are masked as "***". */
  values: Record<string, unknown>;
  applied: 'applied' | 'pending' | (string & {});
  pendingRestart: string[];
  inactive?: string[];
}
export interface ConfigWriteResult {
  runtime: string;
  rev: string;
  applied: 'applied' | 'pending' | (string & {});
  pendingRestart: string[];
  inactive?: string[];
  unsupported?: Array<{ key: string; reason: string }>;
  snapshot: unknown;
}

// src/lib/worker-config-apply.ts:17-36
export type ConfigAppliedState = 'applied' | 'pending' | 'unapplied' | 'applied-but-inactive' | (string & {});
export interface RestartWorkerResult { name: string; phase: string; }

// src/lib/qwenpaw-runtime-config-model.ts:13 / qwenpaw-runtime-config.ts:25-28
export type Rc = Record<string, unknown>;
export interface QwenpawRuntimeConfigSnapshot { config: Rc; etag: string | null; }

// src/lib/qwenpaw-loops.ts:15-37
export interface WorkerLoopModeInfo { id: string; name: string; slash_command?: string; description?: string; source?: string; }
export interface WorkerLoopGate { id: string; type: string; enabled?: boolean; params?: Record<string, unknown>; }
export interface WorkerLoopCustomMode { id: string; name: string; description?: string; slash_command: string; enabled?: boolean; gates?: WorkerLoopGate[]; }

// src/components/dashboard/sections/workers/worker-tools-panel.tsx:20-29
interface ToolEntry { name: string; enabled: boolean; description?: string; asyncExecution?: boolean; requiresConfig?: boolean; }

// src/lib/coding-cli-presets/types.ts:1-44
export const CODING_CLI_IDS = ['qwen-code', 'opencode', 'qoder'] as const;
export type CodingCliId = (typeof CODING_CLI_IDS)[number];
export type Redacted = { redacted: true; has_value: boolean };
export type SettingsValue = string | number | boolean | null | Redacted | SettingsObject | SettingsValue[];
export interface SettingsObject { [key: string]: SettingsValue; }
export interface CodingCliProbeItem { id: CodingCliId; installed: boolean; version?: string; auth_configured?: boolean; }
export interface InstallRequest { action: 'install' | 'uninstall'; version?: string; }
export interface InstallTask {
  task_id: string;
  state?: 'running' | 'done' | 'failed';
  status?: 'running' | 'done' | 'failed';
  exit_code?: number;
  stderr_tail?: string;
  stderr?: string;
}

// src/hooks/use-worker-approval.ts:22-23
export const APPROVAL_LEVELS = ['STRICT', 'SMART', 'AUTO', 'OFF'] as const;
export type ApprovalLevel = (typeof APPROVAL_LEVELS)[number];
```

枚举补充：
- `ConfigState.applied` 标签：`applied`「已生效」、`pending`「待重启生效」、`unapplied`「未生效」、`applied-but-inactive`「已写入但未激活」。`restartRequired = pendingRestart.length > 0 || applied ∈ {pending, unapplied}`（`worker-config-apply.ts:60-63`）。
- `SurfaceField.applies` 徽标：`next-turn`「下一轮生效」、`restart`「需重启」、`hot` 无徽标。
- Loop gate `type`：`iteration` | `doom_loop` | `token_budget` | `timeout` | `tool_call_budget` | `qualitative_rubric` | `completion_rubric`（`qwenpaw-loops.ts:106-113`）。
- Approval 标签：`STRICT` 严格 / `SMART` 智能 / `AUTO` 自动 / `OFF` 关闭。

Millforge（千锻）、渠道、会话、检查点、知识面、任务看板等类型放在各自章节。

---

## 3 路由条目：Workers 核心

路由文件：`src/app/api/agentteams/workers/route.ts`、`workers/[name]/route.ts`、`workers/[name]/{wake,sleep,ensure-ready,restart}/route.ts`。

#### `GET /api/agentteams/workers`

- **上游**：`GET /api/v1/workers[?fields=..&team=..]`。BFF 只透传 `fields` 与 `team` 两个 query，其余丢弃。
- **调用方**：
  - `agentteamsApi.listWorkerSummaries()`（`src/lib/agentteams-api.ts:1331-1355`）← `useWorkers()`（15s 轮询），驱动 Workers 区（`workers-section.tsx:151`）、团队成员视图、总览等所有 Worker 列表。
  - `agentteamsApi.listWorkers()`（`:1324`，无 `fields`）← 导出（`workers-section.tsx:326`）、`ensureWorkersExist`（`:784`）、技能分发/团队技能面板（`teams/team-skills-panel.tsx:180`、`skills/skill-distribute-to-worker-dialog.tsx:86`）。
- **请求**：query `fields`（可选）：`spec` | `status` | `spec,status`；`team`（可选，按团队过滤，Dashboard 自身未见使用）。Controller 对非法 `fields` 值返回 400（客户端据此回退为不带 `fields` 的全量读）。
- **响应**：`WorkerResponse[]` **或** `{ workers: WorkerResponse[], total: number }`，客户端两种都接受（`Array.isArray(result) ? result : result.workers ?? []`）。Mock 建议统一返回 `{workers, total}`。
  - `fields=spec`：每行至少含 `name` + 规格字段；响应带 `ETag`，支持 `If-None-Match` → 304（1.6）。
  - `fields=status`：每行至少含 `name` + 状态字段；无 ETag。
  - 两个投影的精确字段划分「未确定」（Dashboard 侧无定义；测试夹具仅为 spec `{name, model, runtime}`、status `{name, phase}`）。客户端按 `name` 做 `{...specRow, ...statusRow}` 合并，**status 决定成员与顺序**，所以 mock 只需保证：两投影都带 `name`，并集覆盖 `WorkerResponse` 全字段。建议划分 —— spec：`name, model, modelProvider, runtime, image, containerManaged, team, role, skills, mcpServers, agents, version, llm*`；status：`name, phase, state, containerState, matrixUserID, roomID, message, exposedPorts, stateStartedAt, lastActivityAt, lastTaskSummary, agentStatus, runningTaskCount, lastRunAt, lastFinishAt`。
  - 非 L3 会话：每行去掉 `env` 并置 `envEditable:false`（1.8）。
  - 客户端一致性流程（`worker-list-compat.test.ts`）：若 status 中出现 spec 没有的名字 → 以 `cache:'reload'` 重读 `fields=spec`；仍不一致 → 读 `fields=spec,status` 并直接使用。
  ```json
  { "workers": [ { "name": "alice-dev", "phase": "Running", "state": "Running", "containerManaged": true,
      "model": "qwen3-coder-plus", "runtime": "qwenpaw", "image": "agentteams/qwenpaw-worker:1.4.1",
      "containerState": "running", "matrixUserID": "@alice-dev:matrix.local", "roomID": "!wAlice:matrix.local",
      "message": "", "team": "alpha-team", "role": "team_leader", "skills": ["coding-cli", "web-research"],
      "agentStatus": "running", "runningTaskCount": 1, "lastTaskSummary": "重构登录页表单校验" } ], "total": 1 }
  ```
  （示例按类型构造；完整 seed 见 11 章。）
- **权限**：无 BFF 等级门（L1 可读）。
- **状态效应**：只读。mock 应在每次读取时先推进「到期的 phase 迁移」（见 12 章）。

#### `POST /api/agentteams/workers`

- **上游**：`POST /api/v1/workers`。
- **调用方**：`agentteamsApi.createWorker`（`:1359`）← `useCreateWorker`（`use-agentteams-mutations.ts:46`）← `workers-section.tsx:442-458`（`worker-create-dialog.tsx`）；`ensureWorkersExist`（`:795`，团队创建/编辑时补建成员，载荷 `{name, runtime, model?}`）；Millforge 注入的 `create_workers` 由 connector 侧完成（不经此路由）。
- **请求**：body = `CreateWorkerRequest`。`name` 必填；`runtime` 必填（UI 默认 `openclaw`；UI 禁止创建 `copaw`，`rejectCopawCreate`）。BFF 校验顺序：
  1. body 含 `env` 且非 L3 → 403 `{"error":"环境变量仅允许管理员修改"}`；
  2. RBAC `create` worker `*`（L3）→ 403（1.3 形状）；
  3. external 模式守卫（默认不触发）。
  Controller 侧校验（mock 建议）：重名 → 409 `{"message":"worker <name> already exists"}`（文案「未确定」）；名称长度不在 3–20 → 嵌入式 provisioning 失败（表现为 phase `Failed` + `message` 含 `access key length should be between 3 and 20`，或 400；具体「未确定」）。
- **响应**：`WorkerResponse`（新建对象）。成功状态码「未确定」（200 或 201，客户端只看 `ok`；mock 用 201）。
- **权限**：L3。
- **状态效应**：新增 Worker：`phase:'Pending'`、`state: body.state ?? 'Running'`、`containerState:'created'`、`team:''`、`role:''`、`matrixUserID`/`roomID` 生成、`containerManaged: body.containerManaged ?? true`、`envEditable:true`、`env:{}`。数秒后（下一轮轮询前）迁移到 `Running`（`state` 为 `Sleeping`/`Stopped` 时迁到对应 phase）。`cluster-status.totalWorkers` +1；spec 投影 ETag 版本 +1。

#### `GET /api/agentteams/workers/[name]`

- **上游**：`GET /api/v1/workers/{name}`。
- **调用方**：`agentteamsApi.getWorker`（`:1357`）← `fetchWorkerDetail`（`src/lib/worker-detail.ts`，15s TTL + 并发去重）← 详情抽屉；`workers-section.tsx:526`（打开编辑框前必读，读失败则不开放编辑）、`:406`（技能同步）；`worker-llm-tuning-panel.tsx:32`；`restartWorkerForSkillReload` 的就绪轮询（服务端）。
- **请求**：无。
- **响应**：`WorkerResponse` 全量（含 `skills`、`agents`、`mcpServers`、`llm*`；L3 另含 `env`、`envEditable`）。不存在 → 404 `{"message":"worker not found"}`（文案「未确定」，形状为 `{message}`）。
- **权限**：无 BFF 等级门；非 L3 剥 `env`。
- **状态效应**：只读。

#### `PUT /api/agentteams/workers/[name]`

- **上游**：`PUT /api/v1/workers/{name}`。
- **调用方**：`agentteamsApi.updateWorker`（`:1362`）← `useUpdateWorker`（`use-agentteams-mutations.ts:85`），调用点：
  - 编辑对话框 `workers-section.tsx:569-615`（model/runtime/image/soul/agents/skills/mcpServers；`env` 仅在变更时带）；
  - 模型切换 `worker-model-dialog.tsx:153/205`（`{model, modelProvider?}`）；
  - 升级 `handleUpgradeToQwenPaw`：`{runtime:'qwenpaw'}`；
  - MCP 面板 `worker-mcp-panel.tsx:127`：`{mcpServers: draft}`（整表）；
  - 技能分配 `worker-skill-assign.tsx:42/104`、技能同步 `workers-section.tsx:411`：`{skills: merged}`（整表）；
  - 环境变量卡 `worker-env-card.tsx:12`：`{env: {...}}`（整表）；
  - LLM 调优 `worker-llm-tuning-panel.tsx:64`：仅发变更的 `llm*` 键，空串=清除。
- **请求**：body = `UpdateWorkerRequest`，**合并语义**：缺省键不改；`skills`/`mcpServers`/`env` 出现即整表替换；`llm*` 空串 = 清除。BFF 校验：env 门（403）→ RBAC `update`（L3）→ external 守卫。
- **响应**：`WorkerResponse`（更新后）。不存在 → 404 `{message}`；并发更新 → 409 `{message}`。
- **权限**：L3（L2 及以下 403；即使只改模型也需要 L3）。
- **状态效应**：把出现的键写入 Worker；后续 `GET /workers/[name]` 与列表返回新值；spec ETag 版本 +1。建议的副作用：
  - 改 `runtime` 或 `image`：`phase → 'Updating'`，数秒后回 `Running`（UI 文案：openclaw「重启后加载新模型」、qwenpaw「约 5 秒的轮询周期内加载新模型」）。
  - 改 `runtime`：`image` 换成该 runtime 默认镜像；runtime-config / member-config / tools 等按新 runtime 重新初始化。
  - 改 `state`：等价于 wake/sleep（desired-state）。
  - `soul` 只写不回读。

#### `DELETE /api/agentteams/workers/[name]`

- **上游**：`DELETE /api/v1/workers/{name}`。
- **调用方**：`agentteamsApi.deleteWorker`（`:1365`）← `useDeleteWorker`（`use-agentteams-mutations.ts:67`）← 卡片/表格/详情的删除按钮（仅 `userLevel >= 3` 渲染）、批量删除（`workers-section.tsx:257-311`）。
- **请求**：无 body。
- **响应**：204 空体，或 200 + JSON（如 `{"ok":true}`）。**不得**返回 200 + 非 JSON。
  - Worker 仍属于某团队 → **409** `{"message":"... member of team <team> ..."}`（1.4；客户端正则 `/member of team ([^;"\s]+)/`）。
  - 不存在 → 404 `{message}`。
- **权限**：L3；否则 403（1.3）。
- **状态效应**：删除是**异步可见**的 —— 客户端删除成功后每 2000ms 重拉列表，直到该 Worker 消失或 30000ms 超时（`DELETE_REFRESH_INTERVAL_MS` / `DELETE_REFRESH_TIMEOUT_MS`），期间卡片显示「删除中」遮罩。Mock 可立即移除，也可延迟 2–4s 后移除（后者能覆盖遮罩分支）。移除后 `totalWorkers` -1、spec ETag +1，并清理该 Worker 的全部子资源（config、tools、loops、chats、files 等）。

#### `POST /api/agentteams/workers/[name]/wake`

- **上游**：`POST /api/v1/workers/{name}/wake`（无 body）。
- **调用方**：`agentteamsApi.wakeWorker`（`:1368`）← `useWakeWorker`（`use-agentteams-mutations.ts:106`）← 卡片（phase ∈ Sleeping/Stopped）、表格菜单（`state === 'Sleeping'`）、详情面板、批量唤醒；服务端 `restartWorkerForSkillReload`。
- **请求**：无。
- **响应**：`{ "name": string, "phase": string }`。示例：`{"name":"carol-ops","phase":"Pending"}`。返回的 `phase` 值客户端不读（只做列表失效）；真实取值「未确定」。
- **权限**：L2+（RBAC `wake`）；L1 → 403 `{"success":false,"error":"权限等级 1 不允许 \"wake\" 操作","action":"wake","resourceType":"worker","resourceName":"carol-ops"}`。
- **状态效应**：客户端乐观地把缓存中的 `phase` 置为 `'Pending'`，失败回滚。Mock：`state → 'Running'`、`phase → 'Pending'`、`stateStartedAt = now`、`containerState → 'created'`；约 3–5s 后 `phase → 'Running'`、`containerState → 'running'`。已在运行时调用 → 幂等 200。

#### `POST /api/agentteams/workers/[name]/sleep`

- **上游**：`POST /api/v1/workers/{name}/sleep`。
- **调用方**：`agentteamsApi.sleepWorker`（`:1371`）← `useSleepWorker`（`use-agentteams-mutations.ts:135`）← 卡片（phase ∈ Running/Ready）、表格菜单（`state === 'Running'`）、批量休眠；`restartWorkerForSkillReload`。
- **请求/响应**：同 wake，`{name, phase}`。
- **权限**：L2+（RBAC `sleep`）。
- **状态效应**：`state → 'Sleeping'`；`phase` 经乐观 `Pending` 后落到 `'Sleeping'`；`containerState → 'exited'`；`agentStatus → 'idle'`、`runningTaskCount → 0`；`stateStartedAt = now`。

#### `POST /api/agentteams/workers/[name]/ensure-ready`

- **上游**：`POST /api/v1/workers/{name}/ensure-ready`。
- **调用方**：`agentteamsApi.ensureReadyWorker`（`:1374`）← `useEnsureReadyWorker`（`use-agentteams-mutations.ts:164`）← 详情面板与表格菜单（phase ∈ Pending/Stopped 时显示）；`restartWorkerForSkillReload`。
- **请求/响应**：`{name, phase}`。若返回 **404**，UI 记下 `ensureReadyUnsupported` 并隐藏该按钮（旧 Controller 兼容）。
- **权限**：L2+（RBAC `ensure-ready`）。
- **状态效应**：`Stopped`/`Pending` → `state:'Running'`，随后 `phase:'Running'`（或 `Ready`）。对已 Running 的 Worker 幂等。

#### `POST /api/agentteams/workers/[name]/restart`

- **上游**：非单一转发；BFF 内编排 `restartWorkerForSkillReload`（`src/lib/worker-restart.ts`）：POST sleep → 等 2000ms → 最多 3 次 POST wake（退避 1500ms×n）→ POST ensure-ready → 每 2000ms GET worker 直至 `phase ?? state`（大小写不敏感）∈ {running, ready, pending, updating}，最长 30000ms；遇到 `sleeping` 会再次 wake。
- **调用方**：`agentteamsApi.restartWorker`（`:1893`）← 卡片「重启」（`workers-section.tsx:556`）、技能同步后重启（`:432`）、技能分配（`worker-skill-assign.tsx:104`）。
- **请求**：无 body。名称不合法 → 400 `{"error":"非法 Worker 名"}`。
- **响应**：
  - 成功 200：`{ "success": true, "note": "Worker 已重启并确认就绪", "phase": "Running" }`（测试 `workers/[name]/restart/route.test.ts:29-35`）。
  - 失败 **502**：`{ "error": "Worker 重启后仍未就绪 (phase=Sleeping)", "phase": "Sleeping" }`（同测试 `:41-48`；`error` 缺省为 `Worker 重启失败`，`phase` 缺省为 `null`）。
- **权限**：L2+（RBAC `wake`）。
- **状态效应**：真实实现耗时数秒（≥2s）。Mock：延迟 1–2s 后直接置 `phase:'Running'`、`state:'Running'`、`stateStartedAt = now` 并返回成功；同时清空该 Worker member-config 的 `pendingRestart`（置 `applied:'applied'`）。Worker 不存在 → 502 `{"error":"Worker 重启失败","phase":null}`（编排中任一步失败的统一出口）。

> 不存在的路由：客户端有 `getWorkerStatus()`（`:1377`，`GET /workers/{name}/status`），但源码树中**没有** `workers/[name]/status/route.ts`，且未发现 UI 调用点。Mock 不必实现（实现则返回 `WorkerResponse`）。

---

## 4 路由条目：Worker 配置面

运行时分流（`worker-detail-panel.tsx`）：`runtime === 'qwenpaw'` → 4.1（runtime-config，ETag 锁）+ 4.4 loops + 4.5 tools，**绝不**请求 surface；其余 runtime → 4.2/4.3（member-config surface，rev 锁），详情面板的 runtime / mcp / tools / skills / channels / approval 六张卡都渲染同一个 `WorkerRuntimeConfigSurface`，按 face 归桶。各面板 `canWrite = userLevel >= 3`。

### 4.1 runtime-config（QwenPaw）

#### `GET /api/agentteams/workers/[name]/runtime-config`

- **上游**：`GET /api/v1/workers/{name}/runtime-config`；透传响应头 `etag`。
- **调用方**：`fetchQwenpawRuntimeConfig`（`src/lib/qwenpaw-runtime-config.ts:33-49`）← `QwenpawRuntimeConfigPanel.load`（`workers/qwenpaw-runtime-config-panel.tsx:206-222`）：卡片「运行配置」打开时、刷新、重试、每次 PUT 成功后。
- **请求**：无。名称不合法 → 400 `{"error":"非法 Worker 名"}`。
- **响应**：裸配置对象 `Rc`（非对象按 `{}` 处理）+ 响应头 `ETag`（客户端包成 `{config, etag}`，页脚显示 `配置版本 <etag 前 8 位>`）。夹具（`qwenpaw-runtime-config-panel.test.tsx:7-60`，`ETag: "rev-1"`）：
  ```json
  {"max_iters":40,"max_input_length":131072,
   "loop":{"iteration":{"enabled":true,"max_iterations":40},
    "doom_loop":{"enabled":false,"window_size":3,"similarity_threshold":1,"stages":[{"after":3,"action":"modify_prompt","prompt":"change strategy"}]},
    "rubric":{"enabled":false,"prompt":"","max_interventions":3},
    "goal":{"max_iterations":30,"max_tokens":100000},
    "mission":{"max_iterations":20,"max_retries_per_story":2}},
   "llm_retry_enabled":true,"llm_max_retries":3,"llm_backoff_base":1,"llm_backoff_cap":10,
   "llm_max_concurrent":10,"llm_max_qpm":600,"llm_rate_limit_pause":5,"llm_rate_limit_jitter":1,"llm_acquire_timeout":300,
   "shell_command_timeout":60,"shell_command_executable":"",
   "auto_title_config":{"enabled":true},
   "memory_manager_backend":"remelight","context_manager_backend":"light",
   "light_context_config":{"token_count_estimate_divisor":4,
    "context_compact_config":{"enabled":true,"compact_threshold_ratio":0.8,"reserve_threshold_ratio":0.3},
    "tool_result_pruning_config":{"enabled":true,"pruning_recent_n":10,"pruning_old_msg_max_bytes":1000,"pruning_recent_msg_max_bytes":2000,"offload_retention_days":7,"exempt_file_extensions":[".md"],"exempt_tool_names":["chat_with_agent"]}},
   "reme_light_memory_config":{"summarize_when_compact":true,"inbox_push_enabled":false,"auto_memory_interval":60,"dream_cron_enabled":false,"dream_cron":"0 23 * * *","embedding_model_config":{"api_key":"sk-secret"}},
   "adbpg_memory_config":{"password":"pg-secret"}}
  ```
  字面量：`memory_manager_backend ∈ {'remelight','adbpg'}`；`context_manager_backend ∈ {'light'}`；doom stage `action ∈ {'modify_prompt','stop'}`。`loop.mission` 还可有 `default_verification_instructions`、`default_verify_command`。
- **错误（客户端文案，`describeQwenpawLoadError`）**：404「运行配置不可用：Controller 未提供该端点，或当前账号无该 Worker 访问权」；400「该 Worker 不支持运行配置（仅 qwenpaw）：…」；403「无权限读取该 Worker 配置」；503「当前部署模式不支持运行配置（需嵌入式模式）」。
- **权限**：无 BFF 等级门。
- **状态效应**：只读。Mock：非 qwenpaw Worker → 400 `{"message":"runtime-config is only supported for qwenpaw workers"}`（文案「未确定」）；不存在 → 404。

#### `PUT /api/agentteams/workers/[name]/runtime-config`

- **上游**：`PUT /api/v1/workers/{name}/runtime-config`，原样转发 body 与 `If-Match`；透传 `etag`。
- **调用方**：`putQwenpawRuntimeConfig(workerName, patch, ifMatch)`（`qwenpaw-runtime-config.ts:53-76`）← `handleSave`（panel `:278-323`，「保存改动」）。
- **请求**：头 `If-Match: <GET 得到的 ETag>`（客户端仅在 etag 非空时发送）；body = **裸 diff 对象**（无信封），只含变更的顶层键，嵌套对象（`loop`、`light_context_config`、`reme_light_memory_config`、`auto_title_config`）在客户端合并后**整体**发送。可写键：`max_input_length`、`shell_command_timeout`、`shell_command_executable`、`auto_title_config`、`memory_manager_backend`、`context_manager_backend`、`llm_retry_enabled`、`llm_max_retries`、`llm_backoff_base`、`llm_backoff_cap`、`loop`（改 `loop.iteration.max_iterations` 时同时带镜像键 `max_iters`）、`llm_max_concurrent`、`llm_max_qpm`、`llm_rate_limit_pause`、`llm_rate_limit_jitter`、`llm_acquire_timeout`、`light_context_config`、`reme_light_memory_config`。夹具：`{"max_input_length":160000}` + `If-Match: "rev-1"`；路由测试 `{"max_iters":30}` + `If-Match: "revision-1"`。
- **响应**：客户端忽略 body，只看 `res.ok`，随后重新 GET 取新 ETag。夹具返回合并后的配置 + `ETag: "rev-2"`（或 `{"ok":true}`）。
- **错误**：
  - 缺 `If-Match` → **428**；`If-Match` 过期 → **409** `{ "code": "conflict", "message": "...", "etag": "<当前>", "current": { ...当前配置 } }`（`docs/INTERFACES.md` runtime-config 契约）。客户端把 409/412/428 统一视为过期（`STALE_CONFIG_STATUSES`），提示「配置已在别处更新，请重新加载后再保存」。
  - 400 `{"message":"approval_level is not writable via runtime-config"}`（夹具）→「保存被拒绝：…」；403 →「无权限保存该配置（需要 Controller 管理 token，或字段超出 L2 白名单）」；503 `{"error":"worker runtime-config requires embedded mode"}`；404。
- **权限**：L3（RBAC `update`）。
- **状态效应**：`If-Match` 等于当前 etag → 顶层键浅合并进配置、etag 换新值、200。成功后 UI 置本地 `needsRestart=true`（「已写入，重启后生效」），服务端没有可观测的 pending 标志。

#### `POST /api/agentteams/workers/[name]/runtime-config/restart`

- **上游**：`POST /api/v1/workers/{name}/restart`（无 body）。
- **调用方**：`restartWorkerForConfig`（`src/lib/worker-config-apply.ts:74-86`）← `QwenpawRuntimeConfigPanel.handleRestart`（`:330`）、`WorkerRuntimeConfigSurface.handleRestartNow`（`worker-runtime-config-surface.tsx:295`，随后重读 surface+config）、`WorkerRestartEffectivePanel.handleRestart`（挂载点「未确定」：非测试源码中无 import）。
- **请求**：无。
- **响应**：`RestartWorkerResult` `{ "name": "w1", "phase": "Running" }`，200 或 201 均可（测试两种都有）。
- **错误**：404 `{"message":"worker not found"}`→「Worker 不存在或已被删除，请刷新列表后重试」；409 `{"message":"conflict"}`→「Worker 正在被其他操作更新，请稍后重试」；503 →「当前部署模式不支持重启 Worker（需嵌入式模式）」；502 透传。
- **权限**：L2+（RBAC `wake`）。
- **状态效应**：同步重启：`phase` 可短暂 `Updating` 后回 `Running`；清空该 Worker member-config 的 `pendingRestart`、`applied → 'applied'`。

### 4.2 member-config（非 QwenPaw runtime）

#### `GET /api/agentteams/members/[name]/config`

- **上游**：`GET /api/members/{name}/config`（注意不是 `/api/v1`）。
- **调用方**：`fetchMemberConfig`（`src/lib/member-config-api.ts:81-83`）← `WorkerRuntimeConfigSurface.load`（`:100`，与 surface 并行 `Promise.allSettled`）、`afterWrite`（`:174`）、stale 处理（`:206`）；另一个同名函数 `worker-config-apply.ts:45-57` ← `WorkerRestartEffectivePanel`。
- **请求**：无。400 `{"error":"非法 Worker 名"}`。
- **响应**：`ConfigState`。夹具（`worker-runtime-config-surface.test.tsx:38-50`）：
  ```json
  {"runtime":"openclaw","rev":"rev-1","values":{"gateway":{"port":8080,"token":"***"},"models":{"default":"gpt"},"mcp":{"enabled":false}},"applied":"applied","pendingRestart":[]}
  ```
  待生效变体：`{"runtime":"openclaw","rev":"rev-1","values":{},"applied":"pending","pendingRestart":["gateway.port","channels.telegram.enabled"]}`。敏感叶子恒为 `"***"`。
- **错误**（`classifyLoadError`）：body `error === 'runtime_unknown'`（夹具 409 `{"error":"runtime_unknown","supported":["openclaw","hermes"]}`）→「当前控制器版本不支持该运行时配置面（控制器支持：…）」；404/405/501 →「当前 Controller 未提供 … 的运行时配置面」+ 重试；403 → 只读 +「当前账号无权限读取该 Worker 配置」；503 `{"error":"embedded only"}`。
- **权限**：RBAC `view` worker（L1 即可）。
- **状态效应**：只读。Mock：qwenpaw / deepseek-harness / copaw 等无 adapter 的 runtime → 409 `{"error":"runtime_unknown","runtime":"<rt>","supported":["openclaw","hermes"]}`。

#### `PUT /api/agentteams/members/[name]/config`

- **上游**：`PUT /api/members/{name}/config[?if-rev=<rev>]`。
- **调用方**：`putMemberConfig(name, patch, ifRev?)`（`member-config-api.ts:85-99`）← `handleSave`（surface `:269`）。
- **请求**：query `if-rev`（可选但客户端总是带当前 `rev`）；body `{ "patch": <嵌套对象> }`，仅含变更叶子（`diffNested`），**深合并**语义；数组/record 整值发送；未触碰的敏感字段不发送。夹具：`?if-rev=rev-1` + `{"patch":{"gateway":{"port":9090}}}`。
- **响应**：`ConfigWriteResult`。夹具：`{"runtime":"openclaw","rev":"rev-2","values":{...},"applied":"applied","pendingRestart":[],"unsupported":[],"snapshot":{}}`；路由测试最小形 `{"rev":"rev-2","applied":"applied","pendingRestart":[]}`。客户端读 `pendingRestart`、`applied`、`unsupported[]`（非空 → 警告「运行时不接受：key（reason）」），随后重新 GET；旧 rev 压入客户端 rev 栈（上限 5）供回滚。
- **错误**（`classifyWriteError`，先看 `body.error` 再看状态码）：

  | 状态 / `error` | 其余字段 | UI |
  |---|---|---|
  | 409 `stale_rev` | `current`, `expected` | 重读配置、保留草稿、提示「配置已被他人修改，已重新读取」 |
  | 422 `unknown_field` | `fields: string[]` | 「存在未知字段：…（请刷新后重试）」 |
  | 422 `no_writable_keys` | `unsupported: [{key, reason}]` | 「运行时不接受：…」 |
  | 422 `invalid_value` | `key`, `detail` | 字段内联错误 + 横幅 |
  | 409 `runtime_unknown` | `runtime`, `supported` | 支持列表视图 |
  | 403 | | 面板只读 +「只读：团队 Leader 或策略限制」 |
  | 404/405/501 | | 不支持视图 |
  | 502 | | 「保存失败（…）」可重试 |

- **权限**：L3（RBAC `update`）。
- **状态效应**：`if-rev` ≠ 当前 rev → 409 `{"error":"stale_rev","current":"<cur>","expected":"<sent>"}`。否则：把旧文档以旧 rev 存入历史 → 深合并 patch → 生成新 rev（真实为磁盘 sha256 hex，64 位；mock 可用递增串）→ 对每个变更键查 surface 字段：`applies:'restart'` 的加入 `pendingRestart` 并置 `applied:'pending'`，否则保持 `applied`。patch 中出现 surface 未声明的键 → 422 `unknown_field`。

#### `POST /api/agentteams/members/[name]/config/rollback`

- **上游**：`POST /api/members/{name}/config/rollback?rev=<rev>`（无 body）。
- **调用方**：`rollbackMemberConfig(name, rev)`（`member-config-api.ts:101-106`）← `handleRollback`（surface `:282`，「回滚到上次写入」；`rev = revStack[0]`，栈只在客户端内存里，关闭对话框即丢）。
- **请求**：query `rev` 必填，缺失 → 400 `{"error":"缺少 rev 参数"}`；400 `{"error":"非法 Worker 名"}`。
- **响应**：`ConfigWriteResult`。夹具：`{"rev":"rev-1","applied":"applied","pendingRestart":[]}`（路由测试）；面板测试 `{...config,"rev":"rev-rollback","applied":"applied","pendingRestart":[]}`。
- **权限**：L3（RBAC `update`）。
- **状态效应**：恢复该 rev 对应的快照为当前文档并签发新 rev。未知 rev 的状态码「未确定」（mock 建议 404 `{"error":"rev_not_found"}`）。

### 4.3 runtime surface

#### `GET /api/agentteams/runtimes/[runtime]/surface`

- **上游**：`GET /api/runtimes/{runtime}/surface`。
- **调用方**：`fetchRuntimeSurface(runtime)`（`member-config-api.ts:74-79`，经 `normalizeSurface`：`int|float→number`、`bool→boolean`、`string-list→array`、`enum→string` 并保留 `enum` 列表）← `WorkerRuntimeConfigSurface.load`（`:99`）。qwenpaw 永不调用。
- **请求**：无。runtime 段不合法 → 400 `{"error":"非法运行时名"}`。
- **响应**：`RuntimeSurface`。夹具（`worker-runtime-config-surface.test.tsx:6-28`）：
  ```json
  {"runtime":"openclaw","surfaceVersion":"1","faces":[
   {"id":"gateway","label":"Gateway","fields":[
     {"key":"gateway.port","type":"number","applies":"restart","label":"Gateway port"},
     {"key":"gateway.token","type":"secret","applies":"hot","sensitive":true,"label":"Gateway token"}]},
   {"id":"models","label":"Models","fields":[
     {"key":"models.default","type":"string","applies":"hot","label":"Default model"},
     {"key":"models.retry_max","type":"number","applies":"hot","label":"Retry max"}]},
   {"id":"mcp","label":"MCP","fields":[{"key":"mcp.enabled","type":"boolean","applies":"hot","label":"MCP enabled"}]}]}
  ```
  只有 `openclaw` 与 `hermes` 注册了 adapter；其余（含 `qwenpaw`）→ **404** `{"error":"unknown runtime"}`。
  face → 卡片桶映射（`src/lib/runtime-section-model.ts:206` `faceBucket`）：openclaw：`mcp`→mcp、`tools`→tools、`skills-plugins`→skills、`channels`/`messaging`/`voice`→channels、`security`→approval、其余→config；hermes：`mcp*`→mcp、`toolsets`/`tools`/`terminal`/`tool_output`/`tool_loop*`→tools、`skill*`→skills、`channels`/`messaging`/`voice`/`discord`→channels、`*approval*`→approval、其余→config。**Mock 的 surface 应让每个桶至少有一个 face**，否则对应卡片为空。
  字段渲染：`string`（有 `enum` → 下拉）、`number`、`boolean`、`secret`（密码框，占位「已设置，未修改时保持原值」）、`array`、`record`、`object`（JSON 文本域）；key 含 1 个 `*` → 按 `values` 中对象条目展开；≥2 个 `*` → 只读「复合结构，暂不支持编辑」；`advanced === true` 或 key 含 `retry`/`timeout`/`limit` → 折叠到「高级」。
- **权限**：无 BFF 等级门。
- **状态效应**：静态，每 runtime 一份。

### 4.4 Loops（QwenPaw）

#### `GET /api/agentteams/workers/[name]/loops`

- **上游**：`GET /api/v1/workers/{name}/loops`。
- **调用方**：`fetchWorkerLoopModes`（`src/lib/qwenpaw-loops.ts:65-68`）← `QwenpawRuntimeConfigPanel.loadLoops`（`:192`）：每次 runtime-config GET 成功后、「Loop 模式」卡刷新、每次自定义模式 CRUD 后。
- **响应**：`WorkerLoopModeInfo[]`（非数组按 `[]`）。读取 `id`、`name`、`slash_command`。唯一夹具为 `[]`；内置模式目录内容与 `source` 取值「未确定」。Mock 示例（按类型构造）：`[{"id":"goal","name":"Goal","slash_command":"goal","description":"目标驱动循环","source":"builtin"}]`。
- **错误**：本接口或 `loops/custom` 任一失败 → 两个列表都置空并显示「loop 模式不可用：…」，其余配置仍可用。
- **权限**：无 BFF 等级门。400 `{"error":"非法 Worker 名"}`。
- **状态效应**：只读。

#### `GET /api/agentteams/workers/[name]/loops/status`

- **上游**：`GET /api/v1/workers/{name}/loops/status?session_id=<id>`。
- **调用方**：内联 fetch，`worker-detail-panel.tsx:214-235`（**无尾斜杠**）；详情面板挂载或 `roomID` 变化时一次，不轮询，不区分 runtime；无 `roomID` 时不发。`session_id = "matrix:" + worker.roomID`。
- **请求**：query `session_id` 必填，缺失 → 400 `{"error":"session_id 必填"}`。
- **响应**：`{ state?: string; mode?: { name?: string } }`。夹具 `{"state":"idle"}`。UI 渲染为一行「loop 预算」：`<state>[ · <mode.name>]`。`state` 枚举「未确定」（仅见 `idle`）。
- **错误**：任何非 2xx / 无 `state` → 该行静默隐藏（夹具 404 `{"error":"not found"}`）。
- **权限**：无 BFF 等级门。
- **状态效应**：只读。Mock：qwenpaw Worker 返回 `{"state":"idle"}`，其余 404。

#### `GET /api/agentteams/workers/[name]/loops/custom`

- **上游**：`GET /api/v1/workers/{name}/loops/custom`。
- **调用方**：`fetchWorkerLoopCustoms`（`qwenpaw-loops.ts:70-73`）← 同 `loadLoops`（`:193`）。
- **响应**：`WorkerLoopCustomMode[]`。夹具：`[{"id":"mode-a","name":"模式 A","slash_command":"mode-a","enabled":true,"gates":[{"id":"g1","type":"iteration","enabled":true}]}]`。
- **权限**：无 BFF 等级门。

#### `POST /api/agentteams/workers/[name]/loops/custom`

- **上游**：`POST /api/v1/workers/{name}/loops/custom`。
- **调用方**：`createWorkerLoopCustom`（`qwenpaw-loops.ts:75-84`）← `createFromTemplate`（panel `:356`）、`createFromJson`（`:401`）。
- **请求**：body = 完整 `WorkerLoopCustomMode`。模板路径：`{ id: name, name, description, slash_command（去掉前导 '/'）, enabled: true, gates: [{ id: "<type>-<Date.now()>-<rand4>", type, enabled: true, params }] }`；模板 `safe`（iteration, token_budget, doom_loop, qualitative_rubric）、`research`（iteration, timeout, tool_call_budget, doom_loop）、`quality`（iteration, token_budget, doom_loop, completion_rubric）、`blank`（无 gate）。gate 默认 params：iteration `{max_iterations:40}`；doom_loop `{window_size:3, similarity_threshold:1, stages:[{after:3,action:'modify_prompt',prompt:'Change strategy instead of repeating the same action.'},{after:5,action:'stop',prompt:'Stopped after repeated actions did not make progress.'}]}`；token_budget `{max_total_tokens:120000}`；timeout `{max_seconds:1800}`；tool_call_budget `{max_calls:30, per_tool:{}}`；qualitative_rubric `{rubric:'Every explicit user requirement must be addressed.', max_evaluations:1}`；completion_rubric `{prompt, completion_signal:'COMPLETED', max_evaluations:3}`。
- **响应**：**201**，body 客户端不读（夹具 `{"id":"m1"}`）。UI 提示语给出的约束：「id 与 slash_command 须小写字母/数字/_/-；重名或 slash 冲突 409，管道校验失败 422」。
- **权限**：L3（RBAC `update`）；夹具 403 `{"error":"forbidden"}`。
- **状态效应**：追加到该 Worker 的 customs；`id` 或 `slash_command` 重复 → 409；`id`/`slash_command` 不匹配 `^[a-z0-9_-]+$` 或 gate `type` 不在枚举内 → 422。

#### `PUT /api/agentteams/workers/[name]/loops/custom/[mode]`

- **上游**：`PUT /api/v1/workers/{name}/loops/custom/{mode}`。
- **调用方**：`updateWorkerLoopCustom`（`qwenpaw-loops.ts:86-95`）← `toggleCustom`（panel `:419`，启用开关）。
- **请求**：body = `{...mode, enabled}`（整对象替换）。`[mode]` 段不合法 → 400 `{"error":"非法 loop 模式 ID"}`。
- **响应**：200，body 不读（夹具 `{"id":"m1"}` 或 `{}`）。
- **权限**：L3。
- **状态效应**：整体替换该 mode；不存在 → 404。

#### `DELETE /api/agentteams/workers/[name]/loops/custom/[mode]`

- **上游**：`DELETE /api/v1/workers/{name}/loops/custom/{mode}`。
- **调用方**：`deleteWorkerLoopCustom`（`qwenpaw-loops.ts:97-99`）← `removeCustom`（panel `:436`）。
- **响应**：**204** 空体（客户端显式处理 204；200 + 空体会在 `res.json()` 处抛错）。
- **权限**：L3。
- **状态效应**：移除该 mode。

### 4.5 Tools（QwenPaw）

#### `GET /api/agentteams/workers/[name]/tools`

- **上游**：`GET /api/v1/workers/{name}/tools`。
- **调用方**：`WorkerToolsPanel.load`（`workers/worker-tools-panel.tsx:48-76`，URL 常量在 `:46`，**无尾斜杠**）；挂载于 `worker-detail-panel.tsx:411`（卡片「工具」，仅 qwenpaw）。
- **响应**：`{ tools: ToolEntry[], total: number }`；每项 `{name, enabled, description, asyncExecution, icon, requiresConfig}`（`icon` 为 emoji，客户端不用，自带图标表）。夹具（`worker-tools-panel.test.tsx:6-23`）：
  ```json
  {"tools":[
   {"name":"execute_shell_command","enabled":true,"description":"Execute a shell command in the worker workspace","asyncExecution":false,"icon":"<emoji>","requiresConfig":false},
   {"name":"web_search","enabled":false,"description":"Search the web","asyncExecution":false,"icon":"<emoji>","requiresConfig":true}],
   "total":2}
  ```
  客户端图标表中的已知工具名：execute_shell_command, read_file, write_file, edit_file, append_file, grep_search, glob_search, ast_search, desktop_screenshot, view_image, view_video, enhance_and_generate_image, web_search, web_fetch, browser, list_agents, chat_with_agent, submit_to_agent, check_agent_task, spawn_subagent, delegate_external_agent, send_file_to_user, get_current_time, set_user_timezone, get_token_usage, materialize_skill, run_tool_batch, activate_f1_exploration_mode, migration_compat_inspect, migration_compat_read_file, migration_compat_write_file, migration_compat_update, migration_compat_finalize。
- **错误**：404 → 琥珀提示「当前无法加载工具设置（Controller 版本不支持或当前账号无该 Worker 访问权），升级后自动生效。」；其他 →「加载失败：…」+ 重试。夹具：400 `{"error":"unsupported runtime"}`、502 `{"error":"tools API unavailable"}`、503 `{"error":"not embedded"}`。
- **权限**：无 BFF 等级门。
- **状态效应**：只读。非 qwenpaw → 400。

#### `PATCH /api/agentteams/workers/[name]/tools/[tool]`

- **上游**：`PATCH /api/v1/workers/{name}/tools/{tool}`。
- **调用方**：`WorkerToolsPanel`（`:85-151`，fetch 在 `:94`）；启用开关 / 异步开关，乐观更新 + 失败回滚。
- **请求**：body 恰含一个字段：`{"enabled": boolean}` 或 `{"asyncExecution": boolean}`（Controller 也接受两者同传）。`[tool]` 不匹配 `/^[A-Za-z0-9_]+$/` → 400 `{"error":"非法工具名"}`。
- **响应**：更新后的条目。夹具：`{"name":"execute_shell_command","enabled":false}`；双字段 `{"name":"t1","enabled":true,"asyncExecution":true}`。客户端：body 有 `name` 则 `{...row, ...entry}` 合并。未知字段（`{"x":1}`）→ 400 `{"error":"unknown field"}`。
- **权限**：L3（RBAC `update`）。403（含 Controller 的 `{"error":"read only"}`）→ 回滚、整个面板只读、「当前角色仅可查看，不能修改工具设置」。
- **状态效应**：合并写入该工具；后续 GET 返回新值；未知工具 → 404。

### 4.6 Coding CLI

路由文件：`workers/[name]/coding-cli/route.ts`（探测）与 `workers/[name]/coding-cli/[...rest]/route.ts`（白名单 catch-all）。`{cli} ∈ {'qwen-code','opencode','qoder'}`；其余子路径 → 400 `{"error":"不支持的端点"}`；路径段非法 → 400 `{"error":"非法路径段"}`；任务 ID 非法 → 400 `{"error":"非法任务 ID"}`（`coding-cli/[...rest]/route.ts:54-112`）。面板 `workers/worker-coding-cli-panel.tsx`（`base` 在 `:232`，**无尾斜杠**），挂载于 `worker-detail-panel.tsx:472`，所有 runtime 都显示。统一错误文案 `httpDetail`：503 →「当前部署模式不支持容器内安装与配置（embedded 才可执行）」；502 →「无法在该 Worker 容器内执行管理命令」；其余取 `message` → `error` → `HTTP <status>`。

#### `GET /api/agentteams/workers/[name]/coding-cli`

- **上游**：`GET /api/v1/workers/{name}/coding-cli`。
- **调用方**：面板 `load`（`:249-270`）：挂载、刷新、重试、安装任务 `done` 后。
- **响应**：客户端容忍四种形状（`normalizeProbe`）：裸数组、`{clis:[...]}`、`{items:[...]}`、以 CLI id 为键的对象。每项读 `id`（或 `name`/键）、`installed`、`version`、鉴权标志（`auth.configured` | `auth_configured` | `authConfigured`）。输出恒为三行（按 `CODING_CLI_IDS` 顺序，缺失视为未安装）。
  - 夹具 A：`{"clis":[{"id":"qwen-code","installed":true,"version":"0.25.0","auth_configured":true},{"id":"opencode","installed":false,"auth_configured":false},{"id":"qoder","installed":true,"version":"1.2.3","auth_configured":true}]}`
  - 夹具 B（真实 Controller 形状）：`{"qwen-code":{"cli":"qwen-code","installed":false},"opencode":{"cli":"opencode","installed":false},"qoder":{"cli":"qoder","installed":true,"version":"1.1.71","auth":{"configured":true,"method":"env"}}}`
- **错误**：404（夹具 `{"detail":"not found"}`）→「该 Worker 的编码 CLI 管理暂不可用，升级 AgentTeams 后自动生效。」
- **权限**：无 BFF 等级门。

#### `GET /api/agentteams/workers/[name]/coding-cli/[cli]/settings`

- **上游**：`GET /api/v1/workers/{name}/coding-cli/{cli}/settings`。
- **调用方**：面板 `loadSettings(cli)`（`:277-325`）：点「编辑配置」、保存成功后、设置展开状态下套用预设后。
- **响应**：信封 `{ cli, path, exists, settings }` 或裸设置对象（客户端取 `json.settings ?? json`）。密钥叶子以 `Redacted` 表示。夹具：
  ```json
  {"cli":"qoder","path":"/root/.qoder/settings.json","exists":true,"settings":{"model":{"name":"qwen3-coder"},"security":{"auth":{"apiKey":{"redacted":true,"has_value":true}}}}}
  ```
  文件不存在：`{"cli":"qoder","path":"/root/.qoder/settings.json","exists":false,"settings":{}}`。读取点：`settings.model`（字符串或 `{name}`）、顶层 `voiceModel`（仅 qwen-code）、所有 `Redacted` 叶子（不递归数组）。
- **错误**：404 → 整面板不可用；403 → 只读 +「当前角色仅可查看，不能修改编码 CLI」。
- **权限**：无 BFF 等级门。

#### `PUT /api/agentteams/workers/[name]/coding-cli/[cli]/settings`

- **上游**：`PUT /api/v1/workers/{name}/coding-cli/{cli}/settings`。
- **调用方**：面板 `saveSettings`（`:327-394`）、`applyPreset`（`:515-553`；预设为客户端 JSON `src/lib/coding-cli-presets/p-*.json`，body = `preset.settings_patch`，如 `{"model":{"name":"qwen3.6-27b-fp8"}}`；空 patch 不发请求）。
- **请求**：body = 裸 diff 对象，**深合并、不删键**；值 `"***"` = 哨兵「保持原密钥」。断言过的 body：`{"model":{"name":"auto"},"security":{"auth":{"apiKey":"***"}}}`、`{"api_key":"***"}`、`{"mcp":{"enabled":true}}`、`{"voiceModel":"qwen-voice-tts-1"}`、`{"voiceModel":""}`。
- **响应**：body 不读（夹具 `{"ok":true}`）；随后重读 settings。
- **权限**：L3（RBAC `update`）；403 → 只读。
- **状态效应**：深合并进该 CLI 的设置文档（`exists → true`）；`"***"` 叶子保留原值；写入真实密钥后 GET 返回 `{redacted:true, has_value:true}`，探测的 `auth_configured → true`。

#### `POST /api/agentteams/workers/[name]/coding-cli/[cli]/install`

- **上游**：`POST /api/v1/workers/{name}/coding-cli/{cli}/install`。
- **调用方**：面板 `runInstall(cli, action)`（`:469-513`）：「安装」，或确认弹窗后的「卸载」。
- **请求**：body `InstallRequest`：`{"action":"install"|"uninstall","version"?: string}`（`version` 仅 install 且输入非空时带，占位「默认 latest」）。
- **响应**：状态码必须**恰为 202**（200 会被当作错误）；body `{ "task_id": "qoder-install", "state": "running" }`；缺 `task_id` →「安装请求未返回任务 ID」。
- **错误**：409 `{"error":"busy"}` →「该 CLI 已有安装任务进行中」；503 `{"error":"not embedded"}`（kube 模式恒 503）；502 `{"error":"unreachable"}`；403。
- **权限**：L3（RBAC `update`）。
- **状态效应**：创建任务 `{task_id, state:'running'}`；同一 CLI 已有 running 任务 → 409。

#### `GET /api/agentteams/workers/[name]/coding-cli/[cli]/install/[task_id]`

- **上游**：`GET /api/v1/workers/{name}/coding-cli/{cli}/install/{task_id}`。
- **调用方**：面板 `pollTask`（`:396-467`）：首次立即，之后每 **1500ms**，最长 **5 分钟**（超时提示「安装仍在进行，请稍后刷新」）。
- **请求**：`task_id` 须匹配 `/^[A-Za-z0-9._:+%=-]+$/` 且 ≤128 字符，否则 400 `{"error":"非法任务 ID"}`（可含 base64 字符，如 `abc%2Bdef%3D`）。
- **响应**：`InstallTask`。客户端读 `state ?? status`、`stderr_tail ?? stderr`、`exit_code`。夹具：`{"task_id":"qoder-install","state":"running"}` → `{"task_id":"qoder-install","state":"done","exit_code":0}`；失败 `{"task_id":"qoder-failed","state":"failed","stderr_tail":"npm ETARGET","exit_code":1}`；旧形 `{"task_id":"t1","status":"done"}`。
- **终止条件**：`done` → 提示「<CLI> 任务完成」并重新探测；`failed` → 显示 `stderr_tail` / 「退出码 N」/「安装失败」；其他值继续轮询。
- **权限**：无 BFF 等级门。
- **状态效应**：任务在第 2–3 次轮询（约 3–4s）后 `running → done`：install → `installed:true`、`version = 请求的 version ?? 默认版本`；uninstall → `installed:false`（鉴权保留，UI 显示「容器重建后需重新安装；已保存的鉴权可保留」）。可为某个 CLI/版本（如 `version:"0.0.0-fail"`）预置失败分支。

> 旁路调用：qwenpaw Worker 且选中 `qwen-code` 时，`WorkerQwenCodeBridgeCard`（`workers/worker-qwen-code-bridge-card.tsx`）还会调用 `GET /millforge/index`、`GET /workers/[name]/plugins`、`POST /workers/[name]/plugins/install`（见 5、9 章）。

---

## 5 路由条目：Worker 运行面

本章缩写：`W/` = `src/components/dashboard/sections/workers/`，`R/` = `src/app/api/agentteams/workers/[name]/`。本章面板多数用裸 `fetch`（URL **无尾斜杠**），错误文案自行从 `detail` → `message` → `error` 取。

### 5.1 Channels（频道，仅 qwenpaw）

路由文件只有一个：`R/channels/[...rest]/route.ts`（白名单 catch-all，10 个端点）。面板 `W/worker-channels-panel.tsx`，挂载于 `worker-detail-panel.tsx:453`（卡片「频道」）；`base = /api/agentteams/workers/{name}/channels`（`:79`）。

BFF 通用规则：Worker 名非法 → 400 `{"error":"非法 Worker 名"}`；任一路径段不过 `isValidNameSegment` → 400 `{"error":"非法路径段"}`；不在白名单的段组合或方法不符 → 400 `{"error":"不支持的端点"}`；响应头 `x-agentteams-minio-persisted` 透传。GET 无 BFF 等级门；PUT/POST 走 RBAC `update` worker（L3）。

类型（面板内定义，`:41-78`；字段模板在 `src/lib/channel-field-templates.ts`）：

```ts
type LocalizedText = string | Record<string, string>;   // 取值顺序 zh → zh-CN → en → en-US → 第一个
interface ChannelField { name: string; label?: LocalizedText; type: ChannelFieldType; required?: boolean; placeholder?: LocalizedText; help?: LocalizedText; options?: string[]; }
type ChannelFieldType = 'text' | 'password' | 'number' | 'switch' | 'select' | 'list' | 'json';
interface ChannelSchema { label: LocalizedText; description: LocalizedText; config_fields: ChannelField[]; }
type ChannelsMap = Record<string, Record<string, unknown>>;      // 频道 key → 扁平配置
interface HealthInfo { channel: string; status: 'healthy' | 'unhealthy' | 'disabled'; detail?: string; }
interface ConflictAgent { agent_id: string; agent_name: string; }
interface QrState { channel: string; img: string; token: string; status: 'waiting' | 'success' | 'fail' | 'expired'; credentials: Record<string, string>; }
const QR_CHANNELS = ['wechat', 'wecom', 'dingtalk', 'feishu', 'qq'];
const IS_BUILTIN_KEY = 'isBuiltin';                              // 列表项里的只读标记，PUT 前剥掉
const SECRET_HINTS = ['secret', 'token', 'password', '_key', 'auth'];  // 字段名含其一 → 按密码框渲染
```

内置频道 key（18 个，客户端自带字段模板，schemas 缺失时兜底）：`imessage, discord, dingtalk, feishu, qq, telegram, mattermost, mqtt, console, matrix, slack, voice, sip, wecom, xiaoyi, yuanbao, wechat, onebot`。公共字段：`enabled`(switch)、`bot_prefix`(text)；访问控制 `dm_policy`/`group_policy`（select `['open','allowlist']`）、`allow_from`(list)、`deny_message`、`require_mention`、`no_text_debounce`、`access_control_dm`、`access_control_group`、`dm_disabled`、`group_disabled`（switch）；展示 `show_tool_calls`、`show_tool_results`、`tool_call_max_length`、`tool_result_max_length`、`show_thinking`。例：qq 额外 `app_id`、`client_secret`(password)、`markdown_enabled`、`max_reconnect_attempts`、`ack_message`；feishu 额外 `app_id`、`app_secret`、`encrypt_key`、`verification_token`、`media_dir`、`domain`（select `['feishu','lark']`）、`streaming_enabled`、`share_session_in_group`；console 额外 `media_dir`。

#### `GET /api/agentteams/workers/[name]/channels`

- **上游**：`GET /api/v1/workers/{name}/channels`。
- **调用方**：面板 `load`（`:137-163`，与 types、schemas 三者 `Promise.all`）：挂载与「重试」。URL 恰为 `{base}`（`:140`，无尾斜杠）。
- **路由匹配注意**：源码是非可选 catch-all `[...rest]`，按 Next 规则不匹配裸 `/channels`；handler 内 `rest.length === 0` 分支在真实部署是否可达「未确定」（未做运行时验证）。**Mock 应在 `/channels` 与 `/channels/` 上直接返回列表**（否则整个面板落入不可用横幅）。
- **响应**：`ChannelsMap`。夹具（`worker-channels-panel.test.tsx`）：
  ```json
  {"qq":{"enabled":true,"app_id":"123","client_secret":"s3cret"},"matrix":{"enabled":false}}
  ```
  内置标记夹具：`{"dingtalk":{"enabled":false,"client_id":"cid1","client_secret":"cs","isBuiltin":true}}`。
- **错误**：三个请求任一 404（夹具 `{"detail":"not found"}`）→ 横幅「当前 Controller 未提供频道端点，或该 Worker 的 QwenPaw 版本过旧（无 channel 路由）。升级 AgentTeams / Worker 运行时后自动生效。」；其他非 2xx →「加载失败：HTTP a/b/c」（三个状态码）。
- **权限**：无 BFF 等级门。
- **状态效应**：只读。行顺序由客户端决定：`types.length > 0 ? types : Object.keys(schemas) ++ (channels 中不在 schemas 的 key)`。

#### `GET /api/agentteams/workers/[name]/channels/types`

- **上游**：`GET /api/v1/workers/{name}/channels/types`。**调用方**：同上 `load`。
- **响应**：`string[]`。夹具：`["qq","matrix"]`。
- **权限 / 状态效应**：无门；只读。

#### `GET /api/agentteams/workers/[name]/channels/schemas`

- **上游**：`GET /api/v1/workers/{name}/channels/schemas`。**调用方**：同上 `load`。
- **响应**：`Record<string, ChannelSchema>`（上游另带 `plugin_id`，客户端不读）。夹具：
  ```json
  {"qq":{"label":"QQ","description":"","plugin_id":"qq","config_fields":[
     {"name":"enabled","label":"启用","type":"switch"},
     {"name":"app_id","label":"App ID","type":"text","required":true},
     {"name":"client_secret","label":"Client Secret","type":"password"}]},
   "matrix":{"label":"Matrix","description":"","plugin_id":"matrix","config_fields":[{"name":"enabled","label":"启用","type":"switch"}]}}
  ```
- **权限 / 状态效应**：无门；只读（静态）。

#### `GET /api/agentteams/workers/[name]/channels/[ch]`

- **上游**：`GET /api/v1/workers/{name}/channels/{ch}`。
- **调用方**：`doPut`（`:202-255`）在 PUT 成功后做**读回校验**。
- **响应**：该频道的扁平配置对象。夹具：`{"enabled":true,"app_id":"999","client_secret":"s3cret"}`。
- **客户端行为**：把读回与刚 PUT 的 payload 逐 key 比较：全等 →「读回验证通过」；有差异 →「读回不一致（<keys>），请手动核对」；读回请求失败 →「读回验证不可用」。
- **权限**：无门。
- **状态效应**：**必须原样返回最近一次 PUT 的内容，且不带 `isBuiltin`**；密钥不要打码（打码会被判为读回不一致）。

#### `PUT /api/agentteams/workers/[name]/channels/[ch]`

- **上游**：`PUT /api/v1/workers/{name}/channels/{ch}`。
- **调用方**：`doPut`（保存按钮 `handleSave` `:257-287`；冲突确认后的「仍要保存」；扫码凭证回写 `writeBackCredentials` `:353-374`）。
- **请求**：body = 该频道**完整**配置对象（剥掉 `isBuiltin`；`console` 频道强制 `enabled:true`）。`rest.length !== 1` → 400 `{"error":"不支持的端点"}`。空 body 由 Controller 判 400。
- **响应**：body 不读。响应头 `x-agentteams-minio-persisted`：`true` →「MinIO 基线已收敛」，`false` →「MinIO 基线未收敛（参考值，非写失败）」，其他/缺省（上游可为 `skipped`）→「MinIO 读回跳过」。成功提示 `已保存 · {读回结论} · {持久化结论}`；凭证回写成功「扫码凭证已回写并热加载」。
- **错误**：非 2xx →「保存失败：<detail|message|error|HTTP n>」；凭证回写失败「凭证回写失败：HTTP n」。403（RBAC 或 Controller「Leader 写」）、404（跨团队）、503（kube 模式）由上游透传。
- **权限**：L3（RBAC `update`）。
- **状态效应**：**整对象替换**该频道配置；随后的 `GET /channels` 与 `GET /channels/[ch]` 返回新值；`enabled` 变化影响 health（`disabled` ↔ `healthy`）。Mock 返回头 `x-agentteams-minio-persisted: true`。

#### `POST /api/agentteams/workers/[name]/channels/[ch]/conflict-check`

- **上游**：`POST /api/v1/workers/{name}/channels/{ch}/conflict-check`。
- **调用方**：`handleSave`（`:257-287`），**仅当表单 `enabled === true`** 时在 PUT 之前调用。
- **请求**：body = 与 PUT 相同的 payload。
- **响应**：`{ conflict?: boolean; agents?: ConflictAgent[] }`。夹具：`{"conflict":true,"agents":[{"agent_id":"a1","agent_name":"Alpha"}]}`、`{"conflict":false,"agents":[]}`。（BFF 路由测试里的上游样例是 `{"conflicts":[]}`，与面板读取的形状不同；以面板为准。）
- **客户端行为**：`conflict` 为真 → 阻断并提示「Bot 冲突：<agent_name 列表> 正在使用相同的 Bot 凭据，保存后对方将被挤下线。」+「仍要保存 / 取消」；请求失败或非 2xx → 忽略并继续 PUT。
- **权限**：L3（RBAC `update`）。
- **状态效应**：无。Mock 可按「另一个 Worker 的同名频道已启用且凭据字段（如 `app_id`）相同」判定冲突，或恒返回 `conflict:false`。

#### `POST /api/agentteams/workers/[name]/channels/[ch]/restart`

- **上游**：`POST /api/v1/workers/{name}/channels/{ch}/restart`。
- **调用方**：`handleRestart`（`:298-315`），行内「重启」。
- **请求**：无 body（BFF 仍按文本转发）。
- **响应**：夹具 `{"channel":"qq","status":"restarted","detail":""}`；提示 `已重启频道（{status ?? 'restarted'}）`；失败「restart 失败：HTTP n」。
- **权限**：L3（RBAC `update`）。
- **状态效应**：无持久变化；随后客户端重拉该频道 health。

#### `GET /api/agentteams/workers/[name]/channels/[ch]/health`

- **上游**：`GET /api/v1/workers/{name}/channels/{ch}/health`。
- **调用方**：`loadHealth`（`:120-135`）：`load` 之后、PUT 之后、restart 之后，对每个 `enabled` 的频道各发一次。
- **响应**：`HealthInfo`。夹具：`{"channel":"qq","status":"healthy","detail":""}`。失败静默跳过。
- **权限 / 状态效应**：无门；只读。Mock：`enabled` → `healthy`；可为某频道预置 `unhealthy` + `detail`。

#### `GET /api/agentteams/workers/[name]/channels/[ch]/qrcode`

- **上游**：`GET /api/v1/workers/{name}/channels/{ch}/qrcode`。
- **调用方**：面板扫码登录（仅 `QR_CHANNELS` 中的频道显示入口）。
- **响应**：`{ qrcode_img: string /* base64 PNG，无 data: 前缀 */, poll_token: string }`。夹具：`{"qrcode_img":"BASE64PNG","poll_token":"tok1"}`。
- **错误**：404 →「该频道不支持二维码登录（或 qwenpaw 版本无此路由）」。
- **权限**：无门。
- **状态效应**：创建一个扫码会话 `{token, status:'waiting'}`。

#### `GET /api/agentteams/workers/[name]/channels/[ch]/qrcode/status`

- **上游**：`GET /api/v1/workers/{name}/channels/{ch}/qrcode/status?token=`（查询串原样转发；白名单仅 `token`，由 Controller 强制）。
- **调用方**：扫码轮询，每 **2000ms** 一次，直到 `status !== 'waiting'`。
- **请求**：query `token`（必填）。
- **响应**：`{ status: 'waiting'|'success'|'fail'|'expired', credentials: Record<string,string> }`。夹具：`{"status":"waiting","credentials":{}}` → `{"status":"success","credentials":{"app_id":"newid"}}`。状态文案：「等待扫码…」「扫码成功，可回写凭证。」「扫码失败，请重试。」「二维码已过期，请重新获取。」
- **权限**：无门。
- **状态效应**：Mock：同一 token 第 2–3 次轮询后 `waiting → success` 并给出 `credentials`；用户点「回写凭证」时客户端把 `credentials` 合并进表单并走 PUT。

### 5.2 Chats（会话，只读）

面板 `W/worker-chats-panel.tsx`；挂载于 `worker-detail-panel.tsx:522`（卡片「会话」，`showKindTabs`）与 `chat/ChatRoom.tsx:869`。三条路由都是薄代理、无 BFF 等级门、无审计。

```ts
// W/worker-chats-panel.tsx:19-50
interface ChatSpec {
  id: string; name?: string; session_id?: string; user_id?: string; channel?: string;
  created_at?: string; updated_at?: string; pinned?: boolean; archived?: boolean; source?: string;
  meta?: Record<string, unknown> | null; parent_session_id?: string; root_session_id?: string; status?: string;
}
interface ChatMessage { id?: string; type?: string; role?: string; content: unknown; status?: string; }
interface ChatDetail { messages?: ChatMessage[]; status?: string; }
type ChatStatus = '' | 'idle' | 'running';
```

#### `GET /api/agentteams/workers/[name]/chats`

- **上游**：`GET /api/v1/workers/{name}/chats{search}`（查询串原样转发；上游白名单 `user_id`、`channel`、`archived`、`include_app_owned`，未知参数上游 400）。
- **调用方**：面板 `load`（`:219-258`），不带任何 query。
- **响应**：`ChatSpec[]`，或 `{chats: [...]}` / `{items: [...]}`（客户端三种都认）。夹具：
  ```json
  [{"id":"c1","name":"matrix:!room1:matrix.local","channel":"matrix","updated_at":"2026-09-19T10:00:00Z","pinned":false,"archived":false}]
  ```
- **客户端分支**：`isSpawnChat` = `meta.spawn === true|'true'` 或 `source ∈ {'spawn','subagent'}` 或 `(session_id||id)` 以 `sub-` 开头 或 存在 `parent_session_id`/`root_session_id` → 归入「子代理会话 (n)」页签，其余归「智能体会话 (n)」。
- **错误**：404/403（夹具 `{"detail":"Not Found"}`）→ 琥珀提示「当前无可见会话——仅可查看你所加入房间内的会话；Controller 版本未含会话端点或无该 Worker 访问权时同样显示此提示。」；其他（夹具 502 `{"error":"worker unreachable"}`）→「会话加载失败：…」。名称非法 → 400 `{"error":"非法 Worker 名"}`。
- **权限**：无 BFF 等级门（Controller 对 L2 做团队边界，越界 404）。
- **状态效应**：只读。

#### `GET /api/agentteams/workers/[name]/chats/[chatId]`

- **上游**：`GET /api/v1/workers/{name}/chats/{chatId}`。
- **调用方**：`openChat`（`:285-327`），点开某会话。
- **请求**：`chatId` 须匹配 `/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/`，否则 400 `{"error":"非法会话 ID"}`。ID 例：`3f0e6a32-9b1c-4d5e-8f2a-1c2d3e4f5a6b`。
- **响应**：`ChatDetail`。夹具：
  ```json
  {"messages":[
    {"id":"m1","role":"user","content":[{"type":"text","text":"hello"}]},
    {"id":"m2","role":"assistant","content":[{"type":"text","text":"running…"},{"type":"tool_call","name":"execute_shell_command"}]}],
   "status":"idle"}
  ```
- **错误**：403/404（夹具 `{"detail":"Chat not found: c1"}`）→「该会话不可见（不在你的访问范围内，或 Controller 不再持有它）。」；503 `{"error":"not embedded"}`。
- **权限 / 状态效应**：无门；只读。`content` 的块类型除 `text`、`tool_call` 外的取值「未确定」。

#### `GET /api/agentteams/workers/[name]/chats/[chatId]/status`

- **上游**：`GET /api/v1/workers/{name}/chats/{chatId}/status`。
- **调用方**：`loadStatus`（`:265-283`），打开会话时。
- **响应**：`{ status: string }`；`'running'` → running，其余 → idle。夹具：`{"status":"running"}`、`{"status":"idle"}`。
- **权限 / 状态效应**：无门；只读。Mock：Worker `agentStatus === 'running'` 时其最新会话返回 `running`。

### 5.3 Checkpoints（检查点，只读）

路由文件 `R/checkpoints/[sub]/route.ts`；`sub ∉ {graph, status}` → 400 `{"error":"不支持的子路径：<sub>"}`。卡片 `W/worker-checkpoints-card.tsx`（挂载 `worker-detail-panel.tsx:556`，「检查点」），`load`（`:49-84`）同时请求两者。

```ts
interface CheckpointNode { ref: string; kind: string; name: string; subject: string; timestamp_ms: number; is_head: boolean; }
interface CheckpointGraph { nodes: CheckpointNode[]; summary: { total: number; auto: number; snapshots: number; safety: number; heads: number }; truncated?: boolean; }
interface CheckpointStatus { auto_enabled: boolean; has_checkpoints: boolean; workspace_dir: string; }
```

错误分支（任一请求命中即生效）：状态 ∈ {403,404,405} →「该 Controller 不支持检查点读取（需 QwenPaw ≥ 2.1）。」；∈ {502,503} →「检查点暂不可用（Worker 未运行或运行时不支持）。」；其他 →「检查点读取失败：…」。

#### `GET /api/agentteams/workers/[name]/checkpoints/status`

- **上游**：`GET /api/v1/workers/{name}/checkpoints/status`。
- **响应**：`CheckpointStatus`。夹具：`{"auto_enabled":true,"has_checkpoints":true,"workspace_dir":"/w"}`。
- **权限 / 状态效应**：无门；只读。

#### `GET /api/agentteams/workers/[name]/checkpoints/graph`

- **上游**：`GET /api/v1/workers/{name}/checkpoints/graph?limit=`。
- **请求**：query `limit`（客户端固定 `20`）。
- **响应**：`CheckpointGraph`。夹具：
  ```json
  {"nodes":[{"ref":"r1","kind":"auto","name":"a","subject":"处理工单","timestamp_ms":1700000000000,"is_head":true}],
   "summary":{"total":1,"auto":1,"snapshots":0,"safety":0,"heads":1}}
  ```
  失败夹具：502 `{"error":"requires QwenPaw 2.1"}`。`kind` 除 `auto` 外的字面量「未确定」（由 `summary` 键推测为 `snapshot` / `safety`，未在源码中出现）。
- **权限 / 状态效应**：无门；只读。Mock 建议：qwenpaw 且运行中 → 200；休眠 → 502；非 qwenpaw → 404。

### 5.4 MCP（Worker 自注册 MCP，只读）

```ts
// src/lib/worker-mcp.ts
interface WorkerMcpItem { name: string; displayName?: string; enabled?: boolean; transport?: string; command?: string; args?: string[]; url?: string; envKeys?: string[]; headerKeys?: string[]; source?: string; }
interface WorkerMcpResult { available: boolean; reason?: string; items: WorkerMcpItem[]; }
interface DeclaredMcpServer { name: string; url: string; transport: string; }          // = worker.mcpServers 的元素
interface MergedWorkerMcpRow { name: string; declared?: DeclaredMcpServer; self?: WorkerMcpItem; }
const WRAPPER_KEYS = ['items', 'mcpServers', 'servers', 'mcp', 'clients', 'mcp_servers'];  // 上游包裹键，BFF 归一
```

#### `GET /api/agentteams/workers/[name]/mcp`

- **上游**：`GET /api/v1/workers/{name}/mcp`（Controller 再转 Worker 内 `GET /api/mcp`；仅 embedded，否则 503）。
- **调用方**：`fetchWorkerMcp`（`src/lib/agentteams-api.ts:2180-2218`）← `W/worker-mcp-panel.tsx`（`load` `:91`、「刷新」、保存后；挂载 `worker-detail-panel.tsx:389`，`canEdit={userLevel >= 2}`）。
- **响应**：BFF 把上游归一化为 `{ available: true, worker: <name>, items: WorkerMcpItem[] }`（密钥值已被剥成 `envKeys`/`headerKeys` 键名列表）。夹具：
  ```json
  {"available":true,"worker":"worker-1","items":[{"name":"teamharness","displayName":"Team Harness","transport":"stdio","command":"~/bin/mcp-server","args":["~/data"],"url":"https://mcp.example.com/sse","envKeys":["AGENTTEAMS_WORKER_MATRIX_TOKEN"],"headerKeys":["Authorization"]}]}
  ```
  已见 `transport`：`stdio`、`sse`、`http`、`streaminghttp`。
- **错误 → 客户端 `reason`**（不抛错，降级为只显示 CRD 声明）：404 → `controller_too_old`「当前 controller 不支持读取 worker 自注册 MCP（需升级 controller）」；401 → `no_token`「未配置 controller 凭据，暂不能读取 worker 自注册 MCP」；403 → `forbidden`「当前账号无权限读取 worker 自注册 MCP，仅显示 CRD 声明」；400/503 → `unsupported`「当前部署或运行时不支持读取 worker 自注册 MCP，仅显示 CRD 声明」。BFF 自身：名称非法 400 `{"error":"非法 Worker 名"}`；上游非 JSON → 502 `{"error":"worker MCP 响应不是合法 JSON"}`。
- **权限**：无 BFF 等级门。
- **状态效应**：只读。面板把 `worker.mcpServers`（声明）与本接口 `items`（自注册）按 `name` 合并为 `MergedWorkerMcpRow`。**写路径不在此路由**：「编辑分配」保存 = `PUT /workers/[name]` `{mcpServers: [...]}`（L3；失败夹具 `ApiError('forbidden: 需要团队管理员才能修改 mcpServers', 403)`）。Mock 建议：自注册项 = 该 Worker 声明项的子集 + 1 个仅自注册项（如 `teamharness`），以覆盖「仅声明 / 仅自注册 / 两者皆有」三种行。

### 5.5 Approval（工具执行安全级别，仅 qwenpaw）

路由 `R/approval/route.ts`（Controller 端点为主，BFF 内另有 Docker 兜底读写；mock 无需区分）。hook `src/hooks/use-worker-approval.ts`；控件 `W/worker-approval-control.tsx`（挂载 `worker-detail-panel.tsx:464`，卡片「审批模式」）。URL 无尾斜杠。

```ts
interface ApprovalGetResp { approval_level?: string; source?: string; error?: string; l2_hint?: string; }
interface ApprovalPutResp { ok?: boolean; level?: string; verified?: string | null; source?: string; error?: string; }
```

#### `GET /api/agentteams/workers/[name]/approval`

- **上游**：`GET /api/v1/workers/{name}/approval`。
- **调用方**：`useWorkerApproval.load`（`:79-126`）：挂载；PUT 后 `verified` 为 null 时 800ms 后再读。
- **响应**：`{ approval_level: 'STRICT'|'SMART'|'AUTO'|'OFF', source: string }`。夹具：`{"approval_level":"AUTO","source":"controller"}`；路由测试 `{"approval_level":"SMART","source":"controller"}`、`{"approval_level":"STRICT","source":"docker-archive"}`。
- **错误**：**404** → 整个区块隐藏（夹具 `{"error":"no such worker"}`；BFF 文案 `{"error":"Worker 不存在或无权限访问"}` / `{"error":"审批端点不可用"}`）；**403** → 琥珀提示 `l2_hint ?? error ?? '工具执行安全级别当前不可读（Controller 升级后自动开放）'`（夹具 `{"error":"l2","l2_hint":"L2 账号无权限读取"}`；BFF 在端点未上线时回 403 `{"error":"审批端点未上线（Controller 升级含 #1216 审批端点后自动开放）","l2_hint":"<同文案>"}`）；其他 →「加载失败（<status>）」。
- **权限**：无 BFF 等级门。
- **状态效应**：只读；返回该 Worker 当前级别（mock 默认 `AUTO`）。

#### `PUT /api/agentteams/workers/[name]/approval`

- **上游**：`PUT /api/v1/workers/{name}/approval`。
- **调用方**：`useWorkerApproval.setLevel`（`:145-190`）← 四档单选（OFF「关闭模式」/ AUTO「自动模式」/ SMART「智能模式」/ STRICT「严格模式」）。
- **请求**：body `{"approval_level":"STRICT"}`。BFF 校验：非 JSON → 400 `{"error":"请求体需为 JSON"}`；值不在四档 → 400 `{"error":"approval_level 必须是 STRICT / SMART / AUTO / OFF 之一"}`。
- **响应**：`{"ok":true,"level":"STRICT","verified":"STRICT","source":"controller"}`。客户端显示值 = `verified ?? level`；`verified === null` → 800ms 后重新 GET。`source` 已见 `controller`、`docker-exec`。
- **错误**：403 `{"error":"无权限设置该级别（L2 不能设 OFF；team leader 只读）"}`；409 `{"error":"Worker 更新中（并发冲突），请稍后重试[：detail]"}`；404 `{error}`。
- **权限**：**无 Dashboard RBAC 门**（由 Controller 决定：L2 不能设 `OFF`）。BFF 手工追加一条审计（`PUT /api/agentteams/workers/<name>/approval (<source>) → <level>`）。
- **状态效应**：写入该 Worker 的级别；后续 GET 返回新值。Mock 建议：会话 L2 设 `OFF` → 403；L1 → 403。

### 5.6 Workspace files（容器内工作区 / 知识面）

路由 `R/workspace-files/[sub]/route.ts`（re-export `handlers.ts`）；`sub ∈ {tree, file-metadata, file-content}`，否则 400 `{"error":"不支持的子路径：<sub>"}`。读走 Controller 的 Docker 代理（tar），写走 Controller `PUT /api/v1/workers/{name}/workspace-files/file-content`。BFF 自生错误一律 `{"error": string}`。

调用方两处：
1. `W/worker-workspace-files-panel.tsx`（挂载 `worker-detail-panel.tsx:486`，所有 runtime）；
2. 知识面 `sections/knowledge/api.ts` + `knowledge-section.tsx`（仅列 qwenpaw Worker）。

```ts
// worker-workspace-files-panel.tsx
interface WorkspaceTreeEntry { kind: 'file' | 'directory'; name: string; path: string; size?: number | null; modified_at?: string; preview_kind?: string; }
interface FileContent { content: string; etag?: string; preview_kind?: string; }
// sections/knowledge/api.ts
interface TreeResponse { directory: string; entries: TreeEntry[]; has_more: boolean; next_cursor: string | null; }
interface FileContentResponse { content: string; eof: boolean; offset: number; next_offset: number; etag: string; }
```

`preview_kind`：`.md`/`.markdown` → `markdown`；`.txt`/`.log` → `text`；其余 → `binary`；目录为空串。敏感路径（`src/lib/sensitive-files.ts` `SENSITIVE_PATTERNS`）：`/^\.hermes\/config\.yaml$/`、`/^\.ssh\//`、`/^credentials$/`、`/^credentials\//`、`/^credentials\.ya?ml$/`、`/^(?:worker|service-account)\.token$/`、`/^openclaw\.json$/`、`/\.lock$/`。

GET 公共前置：名称 400 → `sub` 400 → RBAC `view` worker（L1 即过）→ 无服务端凭据 401 `{"error":"未配置 Controller 服务账号 token，知识库 Docker 代理不可用"}` → 容器不存在 404 `{"error":"容器 agentteams-worker-<name> 不存在"}` / 未找到工作区 404 `{"error":"未找到工作区目录（容器 … 可能仍在启动中）"}`。

#### `GET /api/agentteams/workers/[name]/workspace-files/tree`

- **调用方**：面板 `loadDir(path)`（挂载时 `path=''`，点目录时传其 `path`）；知识面 `listTree`。
- **请求**：query `path`（可空）。BFF 只允许 `''`、`memory/**`、`digest/**`，其余 → 400 `{"error":"仅 memory/** 与 digest/** 支持展开"}`；目录不存在 → 404 `{"error":"路径不存在：<dir|(工作区根)>"}`。
- **响应**：`{ directory: <path 或 'workspace'>, entries: WorkspaceTreeEntry[], has_more: false, next_cursor: null }`（非递归，一层）。夹具（knowledge 测试）：
  ```json
  {"directory":"workspace","entries":[
    {"kind":"directory","name":"memory","path":"memory","size":null,"modified_at":"","preview_kind":""},
    {"kind":"file","name":"MEMORY.md","path":"MEMORY.md","size":10,"modified_at":"","preview_kind":"markdown"},
    {"kind":"file","name":"agent.json","path":"agent.json","size":20,"modified_at":"","preview_kind":"binary"}],
   "has_more":false,"next_cursor":null}
  ```
  面板夹具：`{"entries":[{"kind":"file","name":"MEMORY.md","path":"MEMORY.md","size":5,"preview_kind":"markdown"}]}`。知识面夹具中还出现目录 `digest`、`nm-protocol` 与文件 `memory/a.md`、`memory/b.md`。
- **错误（面板）**：404/403 →「该 Worker 暂不支持工作区文件（Controller 未开放端点或无权限）。」；其他 → `body.error ?? HTTP n`（夹具 502 `{"message":"worker workspace API unreachable"}`）。
- **权限**：RBAC `view`（L1+）。
- **状态效应**：只读；敏感文件不出现在列表中。

#### `GET /api/agentteams/workers/[name]/workspace-files/file-content`

- **调用方**：面板 `openFile`；知识面 `readFile`（带 `&offset=&limit=200000`，循环到 `eof`，最多 8 块）；`&raw=1` 用于下载。
- **请求**：query `path`（必填）；`raw=1` → 返回 `application/octet-stream` 附件（200，带 `content-disposition`）。校验：含 `..` 或以 `/` 开头 → 400 `{"error":"非法路径"}`；命中敏感模式 → 400 `{"error":"敏感文件不可读取"}`；不存在 → 404 `{"error":"文件不存在：<path>"}`；超过 1MB（`MAX_FILE_BYTES = 1024*1024`）→ 502 `{"error":"文件超出 1MB 预览上限（X.XMB）"}`。
- **响应**：BFF 形状 `{ content: string, encoding: 'utf8', eof: true, etag: '', limit: 0, next_offset: 0, offset: 0 }`（BFF 的 Docker 读路径给不出 ETag，恒为空串；`offset/limit` 被忽略，一次读完）。夹具：`{"content":"hello","etag":"e1","preview_kind":"markdown"}`（面板测试）、`{"content":"# 总索引","eof":true,"offset":0,"next_offset":0,"etag":"x"}`（知识面测试）。
- **权限**：RBAC `view`。
- **状态效应**：只读；返回最近一次 PUT 写入的内容。

#### `GET /api/agentteams/workers/[name]/workspace-files/file-metadata`

- **调用方**：**未发现客户端调用点**（路由存在）。
- **请求**：query `path`，校验同 file-content。
- **响应**：`{ etag: '', modified_at: string, path: string, preview_kind: string, size: number }`。
- **权限 / 状态效应**：RBAC `view`；只读。

#### `PUT /api/agentteams/workers/[name]/workspace-files/file-content`

- **上游**：`PUT /api/v1/workers/{name}/workspace-files/file-content?path=`，body `{"content": string}`。客户端不带 `If-Match` 时，BFF 先 GET 一次取 `etag` 再带 `If-Match` 写（已存在文件必须带、新建必须不带）。上游状态码与 body 原样回传。
- **调用方**：面板 `save`（`worker-workspace-files-panel.tsx:113-145`）；**客户端不发 `If-Match`**。
- **请求**：query `path`（必填；空、含 `..`、以 `/` 开头 → 400 `{"error":"非法路径"}`）；body `{"content": string}`（否则 400 `{"error":"请求体须为 {\"content\": string}"}`）；`content.length > 1048576` → 400 `{"error":"内容超出 1MB 写入上限"}`；`sub !== 'file-content'` → 400 `{"error":"仅 file-content 支持写入"}`。校验顺序：名称 → sub → path → RBAC → body。
- **响应**：夹具 `{"etag":"e2","path":"MEMORY.md","size":5}`；客户端只读 `etag`，提示「已保存」。
- **错误**：404/403 → 面板转只读 +「该 Controller 暂不支持在线编辑工作区文件，可下载后离线修改。」（注意：**RBAC 的 403 也落入此分支**）；409 →「文件在编辑期间被修改（ETag 冲突），请重新载入后再保存。」；其他 → `error ?? message ?? 保存失败（HTTP n）`；BFF 异常 502 `{"error":"工作区文件写入失败"}`。
- **权限**：L3（RBAC `update`）。
- **状态效应**：覆盖/新建该路径文件，`etag` 递增，`size` 更新；后续 tree / file-content 可见。

### 5.7 MinIO files（Worker 对象存储目录）

BFF 直连 MinIO（不经 Controller）。UI：`FilesBrowserPanel`（`chat/views/worker-files-panel.tsx:74`，由 `chat/components/WorkersFilesSidebar.tsx:59` 打开）与 `chat/components/FileRefPickerDialog.tsx:65`。公共错误：400 `{"error":"非法 Worker 名"}`；503 `{"error":"MinIO 未配置"}`。

#### `GET /api/agentteams/workers/[name]/files`

- **调用方**：`agentteamsApi.listWorkerFiles`（`:1745-1753`）← `useWorkerFiles(name, prefix)`（`src/hooks/use-agentteams-storage.ts:26-35`，key `['agentteams-worker-files', name, prefix ?? '']`，无轮询）。
- **请求**：query `prefix`（可选；相对路径或完整 key）。
- **响应**：`{ objects: StorageObject[], prefix: string }`（客户端也接受裸数组）；`key` 为完整对象键，目录项 `isPrefix:true` 且以 `/` 结尾；非递归。夹具：
  ```json
  {"objects":[{"key":"manager/AGENTS.md","size":120},{"key":"manager/logs/","size":0,"isPrefix":true}],"prefix":""}
  ```
- **错误**：502 `{"error":"无法读取 Worker 文件"}`；UI 统一「加载失败」，空目录「该目录为空」。
- **权限**：RBAC `view`（L1+）。
- **状态效应**：只读；敏感 key 服务端过滤。**返回的 key 一律以 `{name}/` 开头**：BFF 先列 `{name}/`，为空再列 `agents/{name}/` 并把 `agents/` 前缀剥掉（`files/route.ts` `stripAgentsPrefix`）；`prefix` 入参若不以 `{name}/` 开头会被补成 `{name}/{prefix}`。Mock 直接以 `{name}/...` 为键存储即可。

#### `GET /api/agentteams/workers/[name]/files/download`

- **调用方**：`agentteamsApi.downloadWorkerFileUrl`（`:1841`，只拼 URL）← `<a download>`、`<img src>`、沙箱 iframe、`fetch(url).then(res.text())` 文本预览。
- **请求**：query `key`（必填）。缺失 → 404 `{"error":"文件不存在"}`；不在 `{name}/` 下 → 400 `{"error":"非法 Worker 文件路径"}`；敏感 → 404。
- **响应**：原始字节；`Content-Type`（存储类型或 `application/octet-stream`）、`Content-Length`、`Content-Disposition: attachment; filename="<encodeURIComponent(basename)>"`。
- **错误**：404 `{"error":"文件不存在"}`；502 `{"error":"无法读取 Worker 文件"}`；预览失败文案「加载失败: HTTP <status>」。
- **权限**：RBAC `view`。
- **状态效应**：只读。

#### `POST /api/agentteams/workers/[name]/files/upload`

- **调用方**：`agentteamsApi.uploadWorkerFile`（`:1782-1795`，裸 fetch + FormData）← `useUploadWorkerFile` ← FilesBrowserPanel 的隐藏文件输入。
- **请求**：query `prefix`（可选）；multipart 字段 `file`。校验顺序：RBAC → 名称 → MinIO → 文件。缺文件 → 400 `{"error":"请选择要上传的文件"}`；落入敏感路径 → 403 `{"error":"禁止写入敏感文件路径"}`。文件名净化：`/[<>:"/\\|?*]/g → _`。
- **响应**：`{ "success": true, "key": "<完整 key>", "size": 123, "name": "<净化后的文件名>" }`（客户端类型只声明 `{key, size}`）。
- **错误**：502 `{"error":"文件上传失败: <原因>"}`；客户端文案「文件上传失败: <status> <text>」。
- **权限**：L3（RBAC `update`）。
- **状态效应**：写入对象；成功后客户端失效 `['agentteams-worker-files', name]`，下一次列表须包含新对象。

### 5.8 Skills（Worker 技能目录）

BFF 直连 MinIO。**两套存储要分清**：本路由管的是「磁盘上的技能包」（`agents/{name}/skills/<skill>/`）；`worker.skills`（`WorkerResponse.skills`）是「声明式分配」，经 `PUT /workers/[name]` 写。

#### `GET /api/agentteams/workers/[name]/skills`

- **调用方**：`agentteamsApi.listWorkerSkills`（`:1863`）← `useWorkerSkills`（详情面板 `worker-detail-panel.tsx:181`；`skills/skill-distribute-dialog.tsx:29`）、`workers-section.tsx:358`（技能同步）。
- **请求**：query `runtime`（可选，决定扫描的目录约定）。
- **响应**：`{ "skills": string[] }`（技能目录名列表）。示例（按类型构造）：`{"skills":["coding-cli","web-research"]}`。
- **错误**：400 `{"error":"非法 Worker 名"}`；503 `{"error":"MinIO 未配置"}`；502 `{"error":"<存储错误>"}`。
- **权限**：无 BFF 等级门。
- **状态效应**：只读。

#### `POST /api/agentteams/workers/[name]/skills`

- **调用方**：`agentteamsApi.uploadWorkerSkill`（`:1870-1891`；所有调用点都传 `restart:false` → URL 带 `?restart=false`）← `useUploadWorkerSkill`（`src/hooks/use-agentteams-worker-skills.ts`；`W/worker-skill-upload-dialog.tsx`）、`workers-section.tsx:382`、`skills/skill-distribute-to-worker-dialog.tsx:129`。
- **请求**：multipart：`file`（`.zip`，≤ 64MB，包内须有 `SKILL.md` 且 frontmatter 含 `name`）+ 可选 `runtime`；query `restart`（`false` = 不由 BFF 触发重启）。校验与文案：400「需要 multipart/form-data 请求」「缺少技能包文件」「技能包须为 .zip 文件」「技能包超过 64 MB 大小限制」「技能包缺少 SKILL.md 文件。」「SKILL.md frontmatter 缺少必填字段 name。」；502「技能包已上传但 SKILL.md 验证失败，请重试或检查对象存储」；全部为 `{"error": string}`。
- **响应**：`{ success, skillName, description, filesCount, prefix: 'agents/{name}/skills/', runtime: <runtime ?? 'openclaw'>, note }`。`note` 三种：「已通知 Worker 加载新技能」｜「技能已上传，Worker 最长约 5 分钟内自动发现」｜「技能文件已写入，等待批量重启」（`restart=false` 时）。hook 夹具：
  ```json
  {"success":true,"skillName":"my-skill","description":"desc","filesCount":2,"prefix":"agents/worker-1/skills/my-skill/","note":"已写入"}
  ```
- **权限**：L3（RBAC `update`）。
- **状态效应**：把 `skillName` 加入该 Worker 的磁盘技能集合（`GET /skills` 可见）。**客户端随后自行编排**：`GET /workers/[name]` → `PUT /workers/[name]` `{skills:[...current, skillName]}`（失败 → 结果态 `spec-failed`「技能文件已上传，但声明式分配更新失败」）→ `POST /workers/[name]/restart`（失败 → `reload-failed`「技能已就位，但 Worker 重启未确认」）。Mock 不必解析 zip：可取上传文件名去 `.zip` 作为 `skillName`，`filesCount` 固定值。

### 5.9 Plugins（Worker 插件）

#### `GET /api/agentteams/workers/[name]/plugins`

- **上游**：`GET /api/v1/workers/{name}/plugins`（Controller 转 Worker 内 `GET /api/plugins`）。
- **调用方**：`agentteamsApi.getWorkerPlugins`（`:1660`）← `W/worker-plugins-card.tsx`（挂载 `worker-detail-panel.tsx:515`，「Worker 插件」）、`W/worker-qwen-code-bridge-card.tsx:103/:184`、`teams/millforge/millforge-modules-tab.tsx`（target=worker）。
- **响应**：`PluginMetadataEntry[]` 或 `{plugins: [...]}`。夹具：`[{"id":"qwen-code-bridge","version":"0.3.0"}]`。
- **错误**：404/403 →「该 Worker 未提供插件信息。」。
- **权限**：无 BFF 等级门；BFF 不校验名称。
- **状态效应**：只读；反映 install 的结果。

#### `POST /api/agentteams/workers/[name]/plugins/install`

- **上游**：`POST /api/v1/workers/{name}/plugins/install`。
- **调用方**：`agentteamsApi.installWorkerPlugin`（`:1682`）← `worker-qwen-code-bridge-card.tsx`（安装/更新桥接插件）、`millforge-modules-tab.tsx`（target=worker）。
- **请求**：body `ModuleInstallRequest`（2.3）。桥接卡夹具：`{"module":"qwenpaw-qwencode-bridge","source":"github","repo":"LUOSENGWA/Millforge","ref":"main","channel":"stable","version":"0.3.0","artifact":"<未确定>","sha256":"sha-0.3.0"}`（`artifact` 取自索引 `versions[v].artifacts[].name`，夹具具体值「未确定」）。
- **响应**：`ModuleInstallResult`。夹具：`{"installed":true,"loaded":true}`。
- **错误文案**（`bridgeInstallErrorText`，`src/lib/qwen-code-bridge.ts:346-363`，按状态码；有 detail 时追加 `（detail）`）：409「版本校验失败（sha256 不匹配）——索引与制品不一致，请刷新后重试」；502「目标离线或不可达，稍后重试」；404「版本在索引中不存在，请刷新索引」；400「该模块不可安装（runner 类型或非 zip 制品）」；503「当前部署形态不支持安装该模块（需本地 docker 模式）」；403「当前角色无权在该 Worker 安装插件」；其他「安装失败」。
- **权限**：L3（RBAC `update`）。
- **状态效应**：按插件 id upsert `{id, version, loaded:true, enabled:true}`；模块名与插件 id 的映射：`qwenpaw-qwencode-bridge` ↔ `qwen-code-bridge`（其余模块取索引条目的 `pluginId ?? 模块名`）。同时应反映到 `GET /teams/[team]/modules` 中该成员的版本。

### 5.10 Gateway probe

#### `POST /api/agentteams/workers/[name]/gateway-probe`

- **上游**：`POST /api/v1/workers/{name}/gateway-probe`。
- **调用方**：`W/worker-gateway-probe.tsx` `verify(kind)`（挂载于 `W/worker-env-card.tsx:46`、`W/worker-edit-dialog.tsx:197`）。
- **请求**：body `{"kind":"model"}` 或 `{"kind":"mcp","server":"github"}`（`server` 仅 `kind:'mcp'`）。
- **响应**：`{ success?: boolean, message?: string, error?: string }`。夹具：`{"success":true,"message":"verified"}`。
- **错误**：404/405 →「Controller 暂不支持此验证，请升级后重试。」；403 `{"error":"forbidden"}`；502 `{"error":"probe failed: 409 consumer missing"}`。
- **权限**：L3，等级门 `enforceLevelOnlyRbac('update','gateway.consumer',name)`（403 形状见 1.3 第 2 种）。路径含 `/probe`，不写审计。
- **状态效应**：无。Mock：Worker 运行中 → `success:true`；休眠 → 502；`kind:'mcp'` 且 `server` 不在 `worker.mcpServers` → `{"success":false,"message":"mcp server <server> not found"}`（此文案为 mock 自拟）。

---

## 6 路由条目：Teams / team-tasks

路由文件：`teams/route.ts`、`teams/[name]/route.ts`（**只有 PUT、DELETE，没有 GET**）、`teams/[name]/attention/route.ts`、`teams/[name]/files/{route,download/route,upload/route}.ts`、`teams/[name]/modules/route.ts`、`teams/[name]/modules/[module]/install/route.ts`、`team-tasks/route.ts`（re-export `handlers.ts`）。

> 不存在的路由：客户端有 `agentteamsApi.getTeam`（`src/lib/agentteams-api.ts:1387`，`GET /teams/{name}`），但 BFF 无对应 handler，且 **UI 无调用点**。Mock 不必实现。

### 6.0 团队成员关系的推导规则（seed 与写操作必须保持一致）

UI 同时从两处读成员关系，mock 必须让两者一致：

- 从 `team.leaderName` + `team.workerNames`：`teamMemberWorkers`（`team-agents/team-agents-logic.ts:69-90`：`workerNames` 非空则用它，leader 恒置首位，名字只在 Workers 列表里解析，查不到的丢弃）；`teams/team-drawer-logic.ts`（`buildMemberRows`、`standaloneWorkers`）；`teams-section.tsx:221,246`；`chat/room-builders.ts:114-121`（`memberCount = workerNames.length + 1`）；团队行 `memberTotal = team.workerNames?.length || team.totalWorkers`。
- 从 `worker.team`：`workerNames` 为空时回退 `worker.team === team.name`（`team-agents-logic.ts:78`）；`getAvailableWorkers` = 不在当前名单且 `!w.team`；`getWorkersForTeam` = `w.team === teamName`（`teams/team-selectors.ts`）；`computeTeamAnalytics`（`src/lib/team-analytics.ts:23`：`w.team === team.teamName || w.team === team.name`）；Worker 分组「未分组」（`worker-selectors.ts:63`）等。
- 缺失引用检查：`workerNames` 中有 Workers 列表里不存在的名字 → 标红并阻止保存；没有 leader →「团队缺少 Leader（workerMembers 必须恰好包含一个 team_leader）」。

**不变量**：对 `leaderName ∪ workerNames` 中每个名字，存在 Worker 且 `worker.team === team.name`；leader 的 `worker.role === 'team_leader'`，其余 `'worker'`；未入队 Worker `team: ''`。`readyWorkers`/`totalWorkers` 为数值（`readinessPct = round(readyWorkers / totalWorkers * 100)`）。夹具里 `workerNames` 是否包含 leader 两种都有（`team-drawer.test.tsx`：leader `lead`、`workerNames:['w1','w2']`；`team-agents-section.test.tsx`：leader `lead`、`workerNames:['lead','w1']`）；mock 统一用「不含 leader」。

UI 用到的团队枚举：`READY_PHASES {'Running','Ready','Active'}`、`SLEEPING_PHASES {'Sleeping','Stopped'}`、`ABNORMAL_PHASES {'Failed','Degraded','Error'}`；健康标签「健康 / 降级 / 异常 / 休眠」；`TeamMemberRole 'leader'|'critic'|'worker'`（`CRITIC_ROLES {'critic','reviewer','review','评审'}`，标签 负责人 / 评审 / 成员）；teams-section 排序键 `'name'|'phase'|'readiness'`，每页 12。

#### `GET /api/agentteams/teams`

- **上游**：`GET /api/v1/teams`。
- **调用方**：`agentteamsApi.listTeams`（`:1381-1385`）← `useTeams`（`src/hooks/use-agentteams-teams.ts:8`；key `['agentteams-teams']`，15000ms 轮询，retry 1），消费者：`team-agents-section.tsx`、`teams-section.tsx`、`overview-section.tsx:347`、`agent-teams-dashboard.tsx`、`artifacts-section.tsx:207`、插件 API `src/lib/plugins/api.ts:118`。
- **请求**：无。
- **响应**：`TeamResponse[]` 或 `{ teams: TeamResponse[] }`。夹具（`teams/team-drawer.test.tsx:204-223`）：
  ```json
  { "name":"alpha","teamName":"Alpha","phase":"Active","description":"原描述","admin":null,"humanMembers":[],
    "leaderName":"lead","leaderHeartbeat":null,"workerIdleTimeout":"720m","teamRoomID":"!team:server","leaderDMRoomID":"!dm:server",
    "leaderReady":true,"readyWorkers":3,"totalWorkers":3,"message":"","peerMentions":true,"workerNames":["w1","w2"],"workerExposedPorts":{} }
  ```
  其他夹具：`admin:{name:'boss'}`（`team-agents-section.test.tsx:8-86`）；`workerIdleTimeout:'30m'`、4 总 / 3 就绪（`team-selectors.test.ts:11-30`）。
- **错误**：`isError && !isConnected` → `ApiErrorState`；空 →「暂无团队」；选中的团队在新数据中消失 →「所选团队已不在最新数据中」。
- **权限**：无 BFF 等级门。
- **状态效应**：只读；`readyWorkers`/`totalWorkers`/`leaderReady` 应由 mock 从成员 Worker 的 phase 实时派生（`READY_PHASES`）。

#### `POST /api/agentteams/teams`

- **上游**：`POST /api/v1/teams`。
- **调用方**：`agentteamsApi.createTeam`（`:1411-1429`）← `useCreateTeam`（`src/hooks/use-agentteams-mutations.ts:189`）← `team-agents-section.tsx` `handleCreateTeam`、`teams-section.tsx` 创建对话框、删除后的「撤销」（用快照重建）。
- **客户端前置（发 POST 之前）**：`ensureWorkersExist`（`:780-800`）：先 `GET /workers`，对 leader + workerNames 中缺失的每个名字**顺序** `POST /workers` `{name, runtime: defaultWorkerRuntime ?? 'openclaw', model?: defaultWorkerModel}`。`admin` 有值而 `leader` 缺省时代码会把 `payload.leader = payload.admin`，但随后 `delete payload.leader`，且 `workerMembers` 在此之前已按原 `leader` 构造，所以该回退**对线上 body 无效果**（`:1411-1428`）。
- **请求（线上 body）**：`{ name, teamName?, description?, admin?, humanMembers?, heartbeatEvery?, subagentModel?, peerMentions?, llm*?, workerMembers }`；`leader`、`workerNames`、`defaultWorkerModel`、`defaultWorkerRuntime` 已被客户端删除。`workerMembers = [{name: leader, role:'team_leader'}, ...workerNames.map(n => ({name:n, role:'worker'}))]`（trim、去重、leader 在首；`buildWorkerMembers` `:755-771`）。契约（`docs/INTERFACES.md:17`）：**恰好一个 `role=team_leader`**；引用的 Worker 必须已存在，否则 400，文案含 `referenced Worker <name> does not exist`。表单提交条件：`name && leader.name`。
- **响应**：新建的 `TeamResponse`；客户端读 `created?.name` 用于选中新团队，**响应必须含 `name`**。成功状态码「未确定」（mock 用 201）；新团队初始 `phase`「未确定」（mock 用 `Pending`，下一轮轮询前转 `Active`）。
- **错误**：toast `团队 "<name>" 创建失败: <formatErrorMessage>`；重名时的状态码与文案「未确定」（mock 建议 409 `{"message":"team <name> already exists"}`）。
- **权限**：L3（RBAC `create` team `*`）；403 形状见 1.3。
- **状态效应**：插入团队；由 `workerMembers` 派生 `leaderName`/`workerNames`；成员 `worker.team = name`、leader `role='team_leader'`、其余 `role='worker'`；生成 `teamRoomID`/`leaderDMRoomID`；重算计数；`cluster-status.totalTeams` +1。客户端成功后失效 `['agentteams-teams']` 与 `['agentteams-cluster-status']`，toast `团队 "<name>" 创建成功`。

#### `PUT /api/agentteams/teams/[name]`

- **上游**：`PUT /api/v1/teams/{name}`。
- **调用方**：`agentteamsApi.updateTeam`（`:1431-1448`）← `useUpdateTeam`（`use-agentteams-mutations.ts:237`）← 团队设置面板（基础信息 / LLM 调优）、成员面板、`teams-section.tsx` `handleUpdate` / `handleAddWorker`。
- **请求（线上 body）**：`UpdateTeamRequest` 去掉 `leader`/`workerNames`；**仅当 `workerNames !== undefined` 时附带 `workerMembers`**（由 `leader + workerNames` 构造；同样会先跑 `ensureWorkersExist`）；`admin` 有定义时透传。各调用点载荷：
  - 基础信息差量（`buildBasicUpdate`）：`teamName`（非空且变化）、`description`、`workerIdleTimeout`、`peerMentions`（两侧都是 boolean 时）、`heartbeatEvery`/`subagentModel`（`value || null`）、LLM 调优差量。断言：`{description:'新描述'}`、`{llmMaxRetries:'5'}`。
  - 成员（`buildMemberUpdate`）：UI 层 `{leader:{name}|null, workerNames}` → 线上 `{workerMembers:[...]}`。断言（UI 层）：`{workerNames:['w1','w2','w9'], leader:{name:'lead'}}`。
  - 追加成员（teams-section）：`{workerNames:[...team.workerNames, workerName], leader: leaderName ? {name} : null}`。
- **响应**：**必须是完整的更新后 `TeamResponse`**。设置面板把 `updated.description`、`updated.workerIdleTimeout`、`updated.teamName` 与发送值逐一比较，不一致时显示提示（「描述未生效：上游 PUT 忽略空描述…」「空闲超时未确认…」「团队名称未生效…」），并执行 `setLlm(pickLlmTuning(updated ?? team))`。
- **错误**：toast + `formatErrorMessage`；404 `{"message":"team not found"}`；引用不存在的 Worker → 400。
- **权限**：L3（RBAC `update` team）。
- **状态效应**：合并语义（缺省键不改）；`heartbeatEvery`/`subagentModel` 为 `null` → 清除字段；`llm*` 空串 → 清除。带 `workerMembers` 时**整表替换**成员：更新 `leaderName`/`workerNames`，新成员 `worker.team = name`，被移除成员 `worker.team = ''`、`role = ''`，重算计数。可选的真实怪癖（UI 两种结果都能处理）：忽略 `workerIdleTimeout`、忽略空 `description`。客户端成功后只失效 teams，toast `团队 "<name>" 更新成功`。

#### `DELETE /api/agentteams/teams/[name]`

- **上游**：`DELETE /api/v1/teams/{name}`。
- **调用方**：`agentteamsApi.deleteTeam`（`:1450`）← `useDeleteTeam`（`use-agentteams-mutations.ts:210`）← 团队设置面板（须键入团队名且 `userLevel >= 3`；文案「删除团队需要管理员（L1）权限。」）、`teams-section.tsx` `handleDelete`。
- **响应**：204，或 200 + JSON（如 `{"ok":true}`）；body 不读。
- **客户端行为**：乐观地从 `['agentteams-teams']` 缓存移除，再失效 teams + cluster-status；toast `团队 "<name>" 已删除`。teams-section 等 2000ms 后重拉，若团队仍在 → 警告「接口返回成功但团队仍存在，可能未完全删除」。撤销 toast（6000ms）「撤销（按快照重建）」→ `POST /teams`，快照形状 `{name, teamName?, description?, leader?, workerNames, heartbeatEvery?, peerMentions?, subagentModel?}`。文案「成员 Worker 保留（变为未归属）」。
- **权限**：L3（RBAC `delete` team）。
- **状态效应**：**立即**真实移除团队（2s 后仍在会触发警告）；成员 Worker 保留并置 `team:''`、`role:''`；`totalTeams` -1；清理该团队的 attention / files / modules 状态。

#### `GET /api/agentteams/teams/[name]/attention`

- **上游**：`GET /api/v1/teams/{name}/attention[?status=&limit=]`（除 `controllerUrl` 外的 query 全部转发）；透传响应头 `x-attention-skipped`、`x-attention-truncated`（客户端不读）。
- **调用方**：`agentteamsApi.getTeamAttention`（`:1398-1409`）。
  - **在用**：`useTeamAttentionCount`（`team-agents/team-agents-section.tsx:94-104`）；key `['agentteams-team-attention', teamName]`，**不带参数**，`staleTime` 30000，retry 1，无轮询；每个团队行一个查询；只读 `data?.count ?? 0` → 徽标「待决策 {count}」。
  - **死代码**：`TeamAttentionPanel`（`teams/team-attention-panel.tsx:148-149`，打开时 + 15s 轮询）只能经 `TeamDetailDialog` 到达，后者无非测试引用。
- **请求**：query `status ∈ open|overdue|resolved|all`（缺省 `open`，非法 → Controller 400）；`limit` 1..1000（缺省 200）。
- **响应**：`TeamAttentionResponse`。空夹具（`attention/route.test.ts:18-23`）：`{"team_id":"biz-team","items":[],"count":0,"truncated":false}`。完整夹具（`teams/team-attention-panel.test.tsx:56-135`，3 项；第 1 项）：
  ```json
  { "team_id":"biz-team","count":3,"truncated":false,"items":[
    {"taskId":"t1","eventId":"$evt-1","teamId":"biz-team","projectId":"p1","kind":"approval","question":"是否允许部署到生产？",
     "options":[{"id":"yes","label":"允许","description":""},{"id":"no","label":"拒绝","description":""}],
     "requestedAt":"2026-11-04T09:00:00Z","timeoutAt":"2026-11-04T09:30:00Z","overdue":true,"resolved":false,
     "resolvedVia":null,"resolvedBy":null,"resolvedAt":null,"resolution":null,"freeform":false,"notified":null,
     "roomId":"!task-t1:example.org","url":"/projects/p1/tasks/t1"} ]}
  ```
  第 2 项：`kind:'decision'`、`eventId:null`、`freeform:true`、`notified:{sent:true, roomAccepted:true, channelAccepted:null, recipients:[], gaps:['dm'], at:'2026-11-04T09:10:01Z'}`；第 3 项：`kind:'escalation'`、`resolved:true`、`resolvedVia:'matrix'`、`resolvedBy:'alice'`、`resolvedAt:'2026-11-04T08:20:00Z'`、`resolution:'approved'`。已见 `kind`：`approval | decision | escalation`。
- **错误**：404 `{"message":"team not found"}` 或任何错误 → 不显示徽标。
- **权限**：RBAC `view` team（L1+）。
- **状态效应**：只读（本范围内无写接口）。`count` 应等于当前过滤条件下的条目数（缺省 = 未解决项）。

#### `GET /api/agentteams/teams/[name]/files`

- **上游**：BFF 直连 MinIO。
- **调用方**：`agentteamsApi.listTeamFiles`（`:1757-1765`）← `useTeamFiles(teamName, prefix?)`（`src/hooks/use-agentteams-storage.ts:40`；key `['agentteams-team-files', teamName, prefix ?? '']`，无轮询）← `FilesBrowserPanel`（`chat/views/worker-files-panel.tsx:83`）、`chat/components/FileRefPickerDialog.tsx:66`。
- **请求**：query `prefix`（相对路径，或完整的 `teams/{name}/…` key；UI 进入子目录时传目录项的完整 key）。
- **响应**：`{ objects: StorageObject[], prefix: string, root: 'teams/{name}/' }`（客户端也接受裸数组）；key 为**完整对象键**，非递归。夹具（`teams/[name]/files/route.test.ts:31-35`）：
  ```json
  { "root":"teams/sysdev/","objects":[{"key":"teams/sysdev/shared/","size":0,"isPrefix":true},{"key":"teams/sysdev/readme.md","size":12}] }
  ```
  `?prefix=teams%2Fsysdev%2Fshared%2F` → `objects[0].key === "teams/sysdev/shared/tasks/"`。
- **错误**：400 `{"error":"非法 Team 名"}`；503 `{"error":"MinIO 未配置"}`；502 `{"error":"无法读取 Team 文件"}`；UI「加载失败」；空 →「该目录为空」+「团队协作产物将生成于 teams/{name}/shared/」。
- **权限**：RBAC `view` team。
- **状态效应**：只读。

#### `GET /api/agentteams/teams/[name]/files/download`

- **调用方**：`agentteamsApi.downloadTeamFileUrl`（`:1845-1847`，只拼 URL）← `<a download>`、`<img>`、iframe、`fetch().text()` 预览（text / html / md / mermaid / json）。
- **请求**：query `key`，须以 `teams/{name}/` 开头，否则 400 `{"error":"非法 Team 文件路径"}`。
- **响应**：原始字节 + `Content-Type`、`Content-Length`、`Content-Disposition: attachment; filename="<encodeURIComponent(basename)>"`。
- **错误**：400 `{"error":"非法 Team 名"}`；404 `{"error":"文件不存在"}`；503；502 `{"error":"无法读取 Team 文件"}`。
- **权限**：RBAC `view` team。
- **状态效应**：只读。

#### `POST /api/agentteams/teams/[name]/files/upload`

- **调用方**：`agentteamsApi.uploadTeamFile`（`:1767-1780`）← `useUploadTeamFile`（`use-agentteams-storage.ts:52`）← FilesBrowserPanel 文件输入。
- **请求**：query `prefix`；multipart 字段 `file`。缺文件 → 400 `{"error":"请选择要上传的文件"}`。
- **响应**：`{ "success": true, "key": "teams/{name}/{dir}{safeFileName}", "size": n, "name": "<safeFileName>" }`（文件名字符 `<>:"/\|?*` → `_`）。
- **错误**：400 `{"error":"非法 Team 名"}`；503；502 `{"error":"文件上传失败: …"}`。
- **权限**：L3（RBAC `update` team）。
- **状态效应**：写入对象；客户端成功后失效 `['agentteams-team-files', teamName]`。

#### `GET /api/agentteams/teams/[name]/modules`

- **上游**：`GET /api/v1/teams/{name}/modules`。
- **调用方**：`agentteamsApi.getTeamModules`（`:1657`）← `teams/millforge/millforge-modules-tab.tsx:100`（key `['module-installed','team',target]`；挂载于 `millforge-dialog.tsx:123`）。
- **响应**：`TeamModulesResponse`。夹具（`teams/millforge/millforge-dialog.test.tsx:223-255`）：
  ```json
  { "team":"alpha","modules":[
    {"module":"teamharness","versions":{"0.1.0":1},"consistent":true,"members":[{"worker":"w1","version":"0.1.0","loaded":true}]},
    {"module":"up-to-date-mod","versions":{"1.0.0":1},"consistent":true,"members":[]},
    {"module":"inconsistent-mod","versions":{"0.1.0":1,"0.2.0":1},"consistent":false,"members":[{"worker":"w1","version":"0.1.0","loaded":true},{"worker":"w2","version":"0.2.0","loaded":true}]},
    {"module":"qwenpaw-qwencode-bridge","versions":{"0.2.0":1},"consistent":true,"members":[{"worker":"w1","version":"0.2.0","loaded":true}]} ]}
  ```
  `versions` 是「版本 → 成员数」计数表。
- **客户端分支**：`consistent === false` →「版本不一致」；否则与索引（9.3）比较得 `ModuleUpdateState = 'update-available'|'uptodate'|'not-installed'|'unknown'`（可更新 / 已是最新 / 未安装 / 未知）；索引条目 `kind === 'runner'` →「runner（不可安装）」；桥接模块（`qwenpaw-qwencode-bridge`）在表中被过滤；已安装但不在索引 →「索引外的已安装模块（只读）」。
- **错误**：404/405 →「当前 Controller 未提供 团队 模块读端点（404/405）——升级 Controller 后可用。」
- **权限**：无 BFF 等级门（范围由 Controller 执行，越界 404）。
- **状态效应**：只读；由各成员 Worker 的插件状态聚合。

#### `POST /api/agentteams/teams/[name]/modules/[module]/install`

- **上游**：`POST /api/v1/teams/{name}/modules/{module}/install`。
- **调用方**：`agentteamsApi.installTeamModule`（`:1676-1680`）← `millforge-modules-tab.tsx:386`（「确认更新」；UI 要求 `canInstall = userLevel >= 3`，否则「更新需要管理员（L1）权限。」）。
- **请求**：body `{ module, source: 'github', channel, version }`。断言：`('alpha','teamharness',{"module":"teamharness","source":"github","channel":"beta","version":"0.2.0"})`。
- **响应**：`ModuleInstallResult`；客户端读 `updated?.length` → toast `模块「<module>」已更新（N 个成员）`，失效 `['module-installed']`。夹具（`millforge-dialog.test.tsx:343`）：`{"updated":["w1","w2"]}`。
- **错误**：toast `模块更新失败：…`。
- **权限**：L3（RBAC `update` team）。
- **状态效应**：把该团队所有成员的该模块版本置为 `version`，`consistent:true`，`versions = {[version]: 成员数}`；返回成员名列表；同步到各成员的 `GET /workers/[name]/plugins`。

#### `GET /api/agentteams/team-tasks`

- **上游**：BFF 直读 MinIO（扫描 `shared/tasks/`、`shared/projects/`、`teams/*/shared/{tasks,projects}/`、`agents/` 历史）；**恒 HTTP 200**，失败信息放在 `error` 字段。
- **调用方**：`useTaskBoard`（`src/hooks/use-task-board.ts:98`；`fetch('/api/agentteams/team-tasks/', {cache:'no-store'})`，key `['team-tasks']`），经 `useMergedTaskBoard({refetchInterval: 8000, enabled: apiBoard.degraded})`（`tasks-section.tsx:587-590`）使用 —— **只有当 Controller 的 projects API 降级（`degraded === true` 或出错）时才启用并每 8s 轮询**。
- **响应**（类型照抄 `src/hooks/use-task-board.ts`）：
  ```ts
  export interface PlanItem { marker: string; taskId?: string; owner?: string; text: string; inProgress: boolean; done: boolean; blocked: boolean; }
  export interface PhasePlan { heading: string; items: PlanItem[]; }
  export type TaskStatus = 'pending'|'assigned'|'in_progress'|'submitted'|'revision'|'completed'|'failed'|'blocked'|'unknown';
  export type ProjectStatus = 'planning'|'active'|'paused'|'completed'|'unknown';
  export type TaskOutcome = 'SUCCESS'|'SUCCESS_WITH_NOTES'|'REVISION_NEEDED'|'BLOCKED'|null;
  export interface BoardTask { runId: string; title: string; status: TaskStatus; assignedTo: string; projectId?: string; roomId: string; dependsOn: string[]; createdAt: number; completedAt?: number; outcome: TaskOutcome; spec?: string; source: string; }
  export interface BoardProject { runId: string; name: string; status: ProjectStatus; roomId: string; teamId?: string; leader?: string; workers: string[]; phases: PhasePlan[]; createdAt: number; completedAt?: number; source: string; }
  export interface TeamTasksResponse { tasks: BoardTask[]; projects: BoardProject[]; scannedKeys: string[]; matchedPrefixes: string[]; bucket: string | null; scannedAt: number; error?: string; }
  ```
  服务端（`team-tasks/handlers.ts`，类型名 `TaskBoardTask`/`TaskBoardProject`）不会产出 `'submitted'`（归一为 `in_progress`）。`createdAt`/`completedAt`/`scannedAt` 为毫秒时间戳。计划项 `marker` 字面量：`[ ]`、`[~]`、`[x]`、`[!]`、`[→]`。`matchedPrefixes` 取值：`teams/*/shared/tasks/ (team-scoped)`、`shared/tasks/`、`teams/*/shared/projects/ (team-scoped)`、`shared/projects/`、`agents/ (worker-history)`。
  元素夹具：任务（`team-tasks/route.test.ts:349-362`）`{"runId":"x","title":"x","status":"in_progress","assignedTo":"alice","roomId":"!room","dependsOn":[],"createdAt":1700000000000,"outcome":null,"source":"shared/tasks/x"}`；项目（`tasks-section.test.tsx:10-19`）`{"runId":"proj-1","name":"测试项目","status":"in_progress","roomId":"!room:example.org","workers":["w1"],"phases":[],"createdAt":1,"source":"minio"}`。无完整响应夹具。
- **错误 / 分支**：未配置 bucket → 全空数组、`bucket:null`、`error:'No bucket configured (AGENTTEAMS_FS_BUCKET or AGENTTEAMS_MINIO_BUCKET)'`；客户端 `!res.ok` → 空载荷 + `error:'HTTP <status>'`（不抛）；降级且有 `error` →「暂时无法读取任务」/「请刷新重试。」；降级且 `bucket` 有值、`scannedKeys.length === 0` → 横幅「MinIO 暂未发现任务数据（Controller API 已降级）」并列出 bucket 与 `matchedPrefixes`；否则空 →「暂无任务」。列标签：待办 / 已派发 / 进行中 / 待验收 / 已完成 / 需修订 / 失败 / 阻塞 / 未知；结果标签：成功 / 成功 (附注) / 需修订 / 阻塞。
- **权限**：无 BFF 等级门。
- **状态效应**：只读快照，按 `createdAt` 降序。仅当 mock 模拟「projects API 降级」时才会被请求。

---

## 7 路由条目：Humans

路由文件：`humans/route.ts`、`humans/[name]/route.ts`、`humans/[name]/files/route.ts`、`humans/[name]/files/[...path]/route.ts`、`humans/[name]/quota/route.ts`、`humans/[name]/sync/{manifest,status}/route.ts`、`humans/[name]/trash/route.ts`、`humans/[name]/trash/[id]/route.ts`、`humans/[name]/trash/[id]/restore/route.ts`。全部是 Controller 透传（`/api/v1/humans/...`），BFF 自身只做 RBAC 与两处 `path is required` 校验。

**等级标度提醒**：Human CR 的 `permissionLevel`（1=管理员、2=团队成员、3=Worker；缺省按 2）与会话等级（1 只读 / 2 操作 / 3 全部）方向相反，见 1.3。`human-detail-dialog.tsx:237-260` 把 CR 等级直接喂给会话标度的权限表（CR 等级 1 显示成「观察者」）——这是源码现状，mock 不需要修正，只需保证字段值原样返回。Human phase 标签：`Pending`「等待中」、`Active`「活跃」、`Failed`「失败」。

`useHumans()`（`src/hooks/use-agentteams-humans.ts:6-17`）只在 `userLevel >= 3` 时启用，因此 L1/L2 会话**不会**请求 `/humans`。

### 7.1 Human CRUD

#### `GET /api/agentteams/humans`

- **上游**：`GET /api/v1/humans`。
- **调用方**：`agentteamsApi.listHumans`（`:1484`）← `useHumans()`（key `['agentteams-humans']`，15000ms 轮询，`enabled: userLevel >= 3`）于 `agent-teams-dashboard.tsx:142`、`sections/humans-section.tsx:66`、`sections/files-section.tsx:183`、`chat/ChatSection.tsx:89`、`chat/human-panel.tsx:12`；一次性调用：`chat/components/PersonalFilePicker.tsx:25`、`chat/save-to-human-files.tsx:30`。
- **响应**：`HumanResponse[]` 或 `{ humans: HumanResponse[] }`；列表**不带** `initialPassword`（可为空串）。夹具：
  ```json
  [ {"name":"alice","displayName":"Alice","phase":"Active","permissionLevel":2,"matrixUserID":"@alice:owned.test","initialPassword":"","rooms":[],"message":"","accessibleTeams":["team-a"],"accessibleWorkers":[]},
    {"name":"admin","displayName":"System Admin","phase":"Active","permissionLevel":1,"matrixUserID":"@admin:test","rooms":[],"systemAdmin":true} ]
  ```
- **客户端分支**：`systemAdmin === true` 的行在 humans-section 列表中被过滤（不可编辑 / 删除）；`permissionLevel` 缺省按 2 显示。
- **权限**：无 BFF 等级门（客户端 L3 才发）。
- **状态效应**：只读。

#### `POST /api/agentteams/humans`

- **上游**：`POST /api/v1/humans`。
- **调用方**：`agentteamsApi.createHuman`（`:1492`）← `useCreateHuman`（`src/hooks/use-agentteams-mutations.ts:251`）← `humans-section.tsx:120`。
- **请求**：`CreateHumanRequest`（2.4）；表单默认 `permissionLevel: 2`；空的可选项不出现在 body 里。示例：`{"name":"bob","displayName":"Bob","permissionLevel":2,"accessibleTeams":["alpha-team"]}`。
- **响应**：新建的 Human（客户端不读 body）；状态码「未确定」（mock 用 201）。
- **错误**：`accessibleTeams`/`accessibleWorkers` 引用不存在的资源 → 400 `{message}`（确切文案「未确定」）；toast 用 `formatErrorMessage`。
- **权限**：L3（RBAC `create` team `*`）。
- **状态效应**：插入 Human（`phase` 初值「未确定」，mock 用 `Pending` → 下一轮轮询 `Active`）；生成 `matrixUserID = @<name>:<server>` 与 `initialPassword`（仅详情可见）；`cluster-status.totalHumans` +1。客户端成功后失效 humans + cluster-status，toast `人类用户 "<displayName>" 创建成功`。

#### `GET /api/agentteams/humans/[name]`

- **上游**：`GET /api/v1/humans/{name}`。
- **调用方**：`agentteamsApi.getHuman`（`:1490`）← `humans/human-detail-dialog.tsx:89-95`；`agentteamsApi.getHumanConfig`（`:1502`）← `humans/human-drawer.tsx:151-156`；`writeHumanConfig`（`:1185-1207`）保存前的内部读。
- **响应**：`HumanConfigRecord`（2.4）；`modelAccess`/`workspaceAccess` 可在顶层或 `spec` 下（客户端两处都读）。`initialPassword` 仅在 truthy 时渲染。夹具：
  ```json
  { "name":"alice","displayName":"Alice","phase":"Active","permissionLevel":2,"matrixUserID":"@alice:owned.test",
    "initialPassword":"owned-detail-fixture","rooms":[],"message":"","accessibleTeams":["team-a"],"accessibleWorkers":[],
    "modelAccess":{"scopes":[{"role":"","main":{"entries":[{"provider":"higress","model":"gpt-5"}]}}]},
    "workspaceAccess":{"grants":[{"team":"team-b","paths":["files/shared/**"],"mode":"read"}]} }
  ```
- **相关类型**：
  ```ts
  // src/lib/workspace-access.ts:16-27（上限：每表 32 条规则、每条 16 个 path；path 以 files/ 开头）
  export interface WorkspaceAccessRule { team: string; paths: string[]; mode: 'read' | 'readwrite' | 'none'; }
  export interface WorkspaceAccess { grants?: WorkspaceAccessRule[]; restrictions?: WorkspaceAccessRule[]; }
  ```
  `modelAccess`（`src/lib/model-access.ts`）：`{ scopes: Array<{role?: string; table: string} | {role?: string; main?: {entries: {provider; model}[]}; spawn?: {inherit: true} | {entries}; codingCli?: Array<{cli; inherit: true} | {cli; entries}>}>, capabilities?: {main?: {canEdit; inherit?; inheritedFrom?; reason?}; spawn?; codingCli?} }`；`role` 取值 `''`、`'*'`、`'team_leader'`、`'worker'`。夹具：`{"main":{"entries":[{"provider":"higress","model":"gpt-5"}]},"spawn":{"entries":[{"provider":"higress","model":"gpt-5-mini"}]},"codingCli":[{"cli":"qwen-code","inherit":true}]}`、`{"table":"shared-grants"}`。
- **错误**：404 `{message}`。
- **权限**：无 BFF 等级门。
- **状态效应**：只读；必须回显之前 PUT/PATCH 写入的 `modelAccess`/`workspaceAccess`（见下条的回读校验）。

#### `PUT /api/agentteams/humans/[name]`

- **上游**：`PUT /api/v1/humans/{name}`。
- **调用方**：
  - `agentteamsApi.updateHuman`（`:1498`）← `useUpdateHuman`（`use-agentteams-mutations.ts:270`）← `humans/human-access-dialog.tsx:88-95`，body `{permissionLevel, accessibleTeams, accessibleWorkers}`（断言：`{"permissionLevel":2,"accessibleTeams":["team-a","team-b"],"accessibleWorkers":[]}`）。
  - `writeHumanConfig`（`:1185-1207`）← `saveHumanModelAccess`（`humans/human-model-access-dialog.tsx:425`）、`saveHumanWorkspaceAccess`（`humans/human-workspace-access-dialog.tsx:367`）：先 GET，再把**完整记录**（含只读键如 `phase`、`matrixUserID`、`rooms`）替换一个字段后整体 PUT。
- **请求语义**：合并——缺省键不变、出现的键整体替换、`[]` 清空。Mock 必须**忽略只读键**（`name`、`phase`、`matrixUserID`、`initialPassword`、`rooms`、`message`、`systemAdmin`、`capabilities`），不能因为它们报 400。
- **响应**：更新后的 Human（200 JSON）或 204。
- **客户端行为**：PUT 返回 404/405 → 自动回落 `PATCH`（下条）。工作区访问保存后再次 GET 校验回读，未回显 →「已提交保存，但控制器未回读 workspaceAccess（旧版本不支持或新版本不回显），请核对控制器版本。」；403 → 文案加「403 无权限：」前缀。
- **权限**：L3（RBAC `update` team）。
- **状态效应**：按合并语义写入；`permissionLevel` 改动不影响当前 dashboard 会话等级（会话等级在登录时确定，见 1.3）；后续 `GET /humans` 与 `GET /humans/[name]` 返回新值。

#### `PATCH /api/agentteams/humans/[name]`

- **上游**：`PATCH /api/v1/humans/{name}`。
- **调用方**：仅 `writeHumanConfig` 在 PUT 得到 404/405 时的回落；body `{ modelAccess: v }` / `{ workspaceAccess: v }`，或嵌套形式 `{ spec: { modelAccess: v } }`。`agentteamsApi.patchHuman`（`:1522`）无 UI 调用点。
- **响应**：同 PUT。
- **权限**：L3（RBAC `update` team）。
- **状态效应**：同 PUT 的合并语义（`spec.*` 与顶层等价）。Mock 让 PUT 正常工作即可，本条只在想验证回落分支时才会被触发（让 PUT 返回 405）。

#### `DELETE /api/agentteams/humans/[name]`

- **上游**：`DELETE /api/v1/humans/{name}`。
- **调用方**：`agentteamsApi.deleteHuman`（`:1495`）← `useDeleteHuman`（`use-agentteams-mutations.ts:289`）← `humans-section.tsx:129`（`humans/human-delete-dialog.tsx`，文案「删除 Human CR：Matrix 账号停用并离开全部房间；文件区对象保留。此操作不可撤销。」）。
- **响应**：204 或 JSON。
- **权限**：L3（RBAC `delete` team）。
- **状态效应**：移除 Human；`totalHumans` -1；其文件区 / 回收站 / 配额对象**保留**（文案如此；再次访问已删 Human 的文件接口的返回码「未确定」，mock 用 404）。

### 7.2 文件区（`src/lib/human-files-api.ts`）

UI：`sections/files-section.tsx`、`humans/human-files-panel.tsx`、`humans/directory-picker-dialog.tsx`、`files/**`。BFF 约定（`humans/[name]/files/[...path]/route.ts`）：

- GET 在 query 含 `list`、`presign=1` 或 `recursive=1` 时按 JSON 处理，否则按**字节流**处理。
- 字节读 / HEAD / PUT 向上游转发请求头 `range`、`if-range`、`if-none-match`、`if-match`；字节读 / HEAD 透传响应头 `content-disposition`、`content-length`、`etag`、`last-modified`、`accept-ranges`、`content-range`，并允许上游 304。
- 客户端 URL 的尾斜杠不统一：字节读写 / HEAD / DELETE **不带**；`POST …/files/<path>/?presign=1`、`POST …/files/<path>/commit/`、`POST …/trash/<id>/restore/`、`DELETE …/trash/<id>/` **带**。Mock 路由必须两种都接受，并在解析 `<path>` 时丢弃空段。
- 错误体：客户端 `readError` 读 `code` 以及 `message → error → detail`。文案映射（`src/lib/files-model.ts:40-68`）：403「无权限」；404「无权限或不存在」；409「目标路径已存在」；412「内容冲突（etag 不匹配）——刷新后重试」；413 + `code:'size_exceeded'`「大小超限（单文件 ≤ 64MiB）」；413 + `code:'quota_exceeded'`「配额已满」；503 或 `code:'storage_unavailable'`「存储暂不可用，请稍后重试」。Mock 错误体统一用 `{"code":"<code>","message":"<text>"}`。
- 客户端类型（`:34-106, 268-281`）：
  ```ts
  export interface HumanFileEntry { name: string; type: 'file' | 'directory'; size: number; updatedAt?: string; path?: string; etag?: string; }
  export interface HumanFileListResponse { path: string; entries: HumanFileEntry[]; }
  export interface HumanFileRecursiveEntry { path: string; size: number; etag?: string; updatedAt?: string; }
  export interface HumanFileRecursiveResponse { entries: HumanFileRecursiveEntry[]; nextKey?: string | null; }
  export interface HumanTrashEntry { id: string; path: string; size: number; deletedAt: string; caller?: string; role?: string; }
  export interface PresignDownloadTicket { url: string; etag?: string; size?: number; expiresAt?: string; }
  export class HumanFilesError extends ApiError { code?: string }
  export const PRESIGN_THRESHOLD_BYTES = 8 * 1024 * 1024;
  ```

#### `GET /api/agentteams/humans/[name]/files`

- **上游**：`GET /api/v1/humans/{name}/files[?recursive=1&limit=&cursor=]`（query 原样转发，去掉 `controllerUrl`）。
- **调用方**：`humanFilesApi.listDirectory(name, '')`（`:395`；根目录，不带 `?list=1`）；`humanFilesApi.listRecursive`（`:413`；`?recursive=1[&cursor=][&limit=]`，文件区搜索 / 统计用）。
- **响应**：
  - 目录形状 `{ path?: string, entries?: [...] }`。夹具：`{"path":"files/","entries":[{"name":"docs","type":"directory","size":0},{"name":"readme.md","type":"file","size":2048}]}`。`normalizeEntry`（`:218-245`）会去掉 `files/` 前缀、按尾斜杠 / `type` 推断目录、**隐藏 `.keep`**。
  - 递归形状 `{ entries: [{path, size, etag?, updatedAt?}], nextKey?: string }`；`nextKey` 非字符串视为结束；下一页把它作为 `cursor` 传回。
- **权限**：无 BFF 等级门（Controller 终裁；非本人且非管理员 → 403/404）。
- **状态效应**：只读。

#### `GET /api/agentteams/humans/[name]/files/[...path]`

- **上游**：`GET /api/v1/humans/{name}/files/{path}[?…]`。
- **调用方与三种模式**：
  - `?list=1` → 子目录列表：`humanFilesApi.listDirectory(name, dir)`（`:395`）；响应同上一条的目录形状。
  - `?presign=1` → 下载票：`humanFilesApi.presignDownload`（`:535`；仅当文件 `size >= 8MiB` 时由 `download` 先调）；响应 `{ url, etag?, size?, expiresAt? }`；无 `url` 或非 2xx → 客户端回落直下。Mock 最简实现：返回 404/501。
  - 无上述参数 → 字节：`humanFilesApi.download`（`:467`；带 `If-None-Match` 命中 → 304 复用缓存 Blob；断流后带 `Range` + `If-Range` 续传，206 续、416 重来）、`humanFilesApi.readText`（`:567`；在线编辑打开，读响应头 `etag` 作为后续 `If-Match`）。
- **响应头（字节模式）**：`Content-Type`、`Content-Length`、`ETag`、`Last-Modified`、`Accept-Ranges: bytes`、`Content-Disposition`。
- **错误**：404（映射「无权限或不存在」）；403。
- **权限**：无 BFF 等级门。
- **状态效应**：只读。Mock 至少要实现 `ETag` + `If-None-Match → 304`；Range 可选（不支持时返回 200 全量，客户端可处理）。

#### `HEAD /api/agentteams/humans/[name]/files/[...path]`

- **上游**：`HEAD /api/v1/humans/{name}/files/{path}`。
- **调用方**：`humanFilesApi.stat`（`:449`）——**无 UI 调用点**；失败返回 `{}`。
- **响应**：无 body；头 `etag`、`content-length`。
- **权限**：无。
- **状态效应**：只读。

#### `PUT /api/agentteams/humans/[name]/files/[...path]`

- **上游**：`PUT /api/v1/humans/{name}/files/{path}`（`rawBody` 原样转发，带 `if-match`）。
- **调用方**：`humanFilesApi.writeFile`（`:575`；在线编辑保存、小文件直传、预签名不可用时的回落）；`humanFilesApi.makeDirectory`（`:601`；向 `<dir>/.keep` PUT 空 body）。
- **请求**：原始字节，`Content-Type: application/octet-stream`；可选 `If-Match: <etag>`（带 = 乐观并发；不带 = 覆盖）。BFF 校验：路径为空 → 400 `{"message":"path is required"}`。
- **响应**：可选 JSON `{ path, size, etag }`（空 body 也可；客户端缺省用请求值，`etag` 缺省为 `''`）。
- **错误**：412（etag 不匹配）；413 `code:'size_exceeded'`（> 64MiB）/ `code:'quota_exceeded'`；503 `code:'storage_unavailable'`。
- **权限**：无 BFF 等级门（Controller 终裁）。
- **状态效应**：创建 / 覆盖对象，生成新 ETag；`usedBytes` 按差值更新；父目录隐式存在；`.keep` 使空目录出现在列表中但自身被客户端隐藏。

#### `POST /api/agentteams/humans/[name]/files/[...path]`

- **上游**：末段为 `commit` → `POST /api/v1/humans/{name}/files/{path}/commit`；否则 `POST /api/v1/humans/{name}/files/{path}[?presign=1]`。两者都不转发请求体。
- **调用方**：`humanFilesApi.uploadFile`（`:658`）：
  1. `POST …/files/<path>/?presign=1` → 上传票 `{ url, method?: 'PUT'|'POST', fields?: Record<string,string>, maxBytes?: number }`。
  2. 浏览器直接向 `url` 上传（PUT 原始体，不带 Content-Type；或 POST multipart：`fields` + `file`）；`file.size > maxBytes` → 本地抛 413 `max_bytes`。
  3. `POST …/files/<path>/commit/` → 可选 JSON `{ path, size, etag }`。
- **回落**：预签名这一步失败且状态 ∈ {404, 405, 501, 502, 503}（`presignUnavailable`）或网络错误 → 改走上一条的直传 PUT。
- **权限**：无 BFF 等级门。
- **状态效应**：**Mock 最简实现：`?presign=1` 返回 404**，让客户端回落到 PUT（`commit` 无需实现）。若实现预签名，需要 mock 自己提供接收字节的 `url`，并在 commit 时落账（更新对象与 `usedBytes`）。

#### `DELETE /api/agentteams/humans/[name]/files/[...path]`

- **上游**：`DELETE /api/v1/humans/{name}/files/{path}`。
- **调用方**：`humanFilesApi.deleteFile`（`:607`）；成功后 toast「已移入回收站」（8s）+「撤销」（调用 restore）。
- **请求**：BFF 校验路径为空 → 400 `{"message":"path is required"}`。
- **响应**：`{ "trashId": "20260101T100000Z-aaaa" }`（缺省视为 `''`，此时「撤销」不可用）。
- **权限**：无 BFF 等级门。
- **状态效应**：**软删**：对象移出文件区、进入回收站（新条目 `{id, path:'files/<path>', size, deletedAt, caller, role}`）；对目录路径的删除语义「未确定」（mock 建议递归移入，每个对象一条）；`usedBytes` 是否随软删减少「未确定」。

### 7.3 配额 / 同步 / 回收站

#### `GET /api/agentteams/humans/[name]/quota`

- **上游**：`GET /api/v1/humans/{name}/quota`。
- **调用方**：`agentteamsApi.getHumanQuota`（`:1505`）← `humans/human-drawer.tsx:157-162`；`humanFilesApi.getQuota`（`:632`）← `files-section.tsx:304`。
- **响应**：`HumanQuotaResponse`。夹具：`{"usedBytes":12000000,"quotaBytes":1000000000}`；`quotaBytes: null` = 无限制，`0` = 零额度。
- **权限**：无 BFF 等级门。
- **状态效应**：只读；`usedBytes` 由文件区对象大小累计。

#### `PUT /api/agentteams/humans/[name]/quota`

- **上游**：`PUT /api/v1/humans/{name}/quota`。
- **调用方**：`agentteamsApi.setHumanQuota`（`:1516`）← `humans/human-quota-dialog.tsx:72`（`{quotaBytes, quotaFiles}`）与 `:94`（清除：`{"quotaBytes":null,"quotaFiles":null}`）；`humanFilesApi.setQuota`（`:647`）← `files-section.tsx:1793`（`{quotaBytes}`）。
- **响应**：204 或 JSON（不读）。
- **权限**：L3（RBAC `update` team）；Controller 侧亦为 admin-only（403）。
- **状态效应**：写 `quotaBytes`（`quotaFiles` 当前 Controller 未实现，mock 可存可忽略）；之后写文件超额 → 413 `quota_exceeded`。

#### `GET /api/agentteams/humans/[name]/sync/status`

- **上游**：`GET /api/v1/humans/{name}/sync/status`。
- **调用方**：`agentteamsApi.getHumanSyncStatus`（`:1533`）← `humans/human-sync-panel.tsx:25`。
- **响应**：`HumanSyncStatus`。夹具：`{"entries":12,"tombstones":2,"generation":7,"updatedAt":"2026-11-06T09:30:00Z","updatedBy":"alice"}`。
- **错误**：404 →「暂无同步记录（客户端尚未写入 manifest）」；405 →「当前 Controller 不支持同步状态接口（405），请升级后再查看」。
- **权限**：无 BFF 等级门。
- **状态效应**：只读（manifest 由桌面同步客户端写，不在本范围）。Seed：一个 Human 有记录、其余 404。

#### `GET /api/agentteams/humans/[name]/sync/manifest`

- **上游**：`GET /api/v1/humans/{name}/sync/manifest`；透传响应头 `etag`。
- **调用方**：`fetchHumanSyncManifest`（`:1147-1165`，裸 fetch）← `human-sync-panel.tsx:28`；返回 `{manifest, etag}`；404/405 被吞（返回 null）。
- **响应**：`HumanSyncManifest`：`{"version":1,"generation":7,"entries":{},"tombstones":[],"updatedAt":"2026-11-06T09:30:00Z","updatedBy":"alice"}` + 头 `ETag: W/"etag-1"`。
- **权限**：无 BFF 等级门。
- **状态效应**：只读；`generation`、`updatedAt`、`updatedBy` 应与 sync/status 一致。

#### `GET /api/agentteams/humans/[name]/trash`

- **上游**：`GET /api/v1/humans/{name}/trash`。
- **调用方**：`humanFilesApi.listTrash`（`:443`）← `files-section.tsx:293`、`humans/human-files-panel.tsx:115-120`。
- **响应**：`{ entries: HumanTrashEntry[] }` 或裸数组。夹具：
  ```json
  { "entries":[
    {"id":"20260101T100000Z-aaaa","path":"files/docs/a.md","size":2048,"deletedAt":"2026-01-01T10:00:00Z","caller":"alice","role":"admin"},
    {"id":"20260202T100000Z-bbbb","path":"files/b.md","size":10,"deletedAt":"2026-02-02T10:00:00Z"} ]}
  ```
- **权限**：无 BFF 等级门。
- **状态效应**：只读。

#### `DELETE /api/agentteams/humans/[name]/trash/[id]`

- **上游**：`DELETE /api/v1/humans/{name}/trash/{id}`。
- **调用方**：`humanFilesApi.purgeTrash`（`:626`；「彻底删除」）。
- **响应**：2xx（body 不读）。
- **错误**：非管理员 → 403（「无权限」）；不存在 → 404。
- **权限**：无 BFF 等级门（Controller 终裁，admin-only）。
- **状态效应**：永久移除该回收站条目。

#### `POST /api/agentteams/humans/[name]/trash/[id]/restore`

- **上游**：`POST /api/v1/humans/{name}/trash/{id}/restore[?overwrite=1]`。
- **调用方**：`humanFilesApi.restoreTrash(name, id, overwrite=false)`（`:620`；回收站「恢复」、删除 toast 的「撤销」）。
- **请求**：query `overwrite=1` 可选；无 body。
- **响应**：2xx（body 不读）。
- **错误**：目标路径已存在 → 409 →「目标路径已存在」+「覆盖恢复」按钮（管理员；带 `overwrite=1` 重发）。
- **权限**：无 BFF 等级门。
- **状态效应**：条目移出回收站，对象恢复到原 `path`（`overwrite=1` 时覆盖现有对象）。

---

## 8 路由条目：Managers

路由文件：`managers/route.ts`、`managers/[name]/route.ts`、`managers/[name]/{gateway-probe,logs,model-status,plugins,plugins/install,restart}/route.ts`。

`useManagers()`（`src/hooks/use-agentteams-managers.ts`；key `['agentteams-managers']`，15000ms 轮询）同样只在 `userLevel >= 3` 时启用。Manager phase 标签：`Running`「运行中」、`Pending`「等待中」、`Failed`「失败」。可创建的 runtime：`openclaw`、`qwenpaw`；`copaw` 的行显示「升级」按钮（PUT `{runtime:'qwenpaw'}`）。

`managerActionErrorText`（`managers/manager-drawer-logic.ts:174-187`）对所有 Manager 写操作的状态码映射：403「无权限：Manager 配置需要 L1 管理员权限（Controller 管理员 token）」；404「Manager 不存在，或当前 Controller 不支持该操作（404）」；409「操作冲突（409）：Manager 正在调谐或已有并发修改，请稍后重试」。

#### `GET /api/agentteams/managers`

- **上游**：`GET /api/v1/managers`。
- **调用方**：`agentteamsApi.listManagers`（`:1539`）← `useManagers()` 于 `agent-teams-dashboard.tsx:141`、`sections/managers-section.tsx:97`、`models-section.tsx:382`、`overview-section.tsx:348`、`tasks-section.tsx:633`、`team-agents/team-agents-section.tsx:422`、`use-phase-watcher.ts:71`。
- **响应**：`ManagerResponse[]` 或 `{ managers: ManagerResponse[] }`。夹具：
  ```json
  { "name":"manager-a","phase":"Running","state":"Running","model":"team-chat","modelProvider":"apig-team","runtime":"qwenpaw",
    "image":"registry.example.com/agentteams/manager:2.2.2","matrixUserID":"@manager-a:hs","roomID":"!dm-manager-a:hs",
    "version":"2.2.2","message":"ready","welcomeSent":true }
  ```
- **权限**：无 BFF 等级门（客户端 L3 才发）。
- **状态效应**：只读。

#### `POST /api/agentteams/managers`

- **上游**：`POST /api/v1/managers`。
- **调用方**：`agentteamsApi.createManager`（`:1547`）← `useCreateManager`（`use-agentteams-mutations.ts:309`）← `managers-section.tsx:151`。
- **请求**：`CreateManagerRequest`（2.5）：`{name, model?, modelProvider?, runtime?, image?}`。
- **响应**：新建的 Manager（body 不读）；toast `Manager "<name>" 创建成功`。
- **错误**：外部 Higress 模式守卫（1.10）可返回 409/503 `{error}`；重名状态码「未确定」。
- **权限**：L3（RBAC `create` team `*`）。
- **状态效应**：插入 Manager（mock：`phase:'Pending'`、`state:'Running'` → 下一轮轮询 `phase:'Running'`）；生成 `matrixUserID`/`roomID`；未给 `model` 时 `model:''`，对应 `model-status.configured = false`。

#### `GET /api/agentteams/managers/[name]`

- **上游**：`GET /api/v1/managers/{name}`。
- **调用方**：`agentteamsApi.getManager`（`:1545`）← `fetchManagerFull`（`src/lib/manager-detail.ts:23`，15s TTL 缓存）← `managers/manager-detail-panel.tsx:192-207`。
- **响应**：`ManagerResponse`，可带 spec 回显字段。夹具：`{...列表行, "soul":"old soul","agents":"rules","skills":["old-skill"],"mcpServers":[{"name":"ctx7","url":"http://mcp","transport":"http"}],"env":{"A":"1"},"config":{"heartbeatInterval":"15m"}}`。
- **客户端分支**：六个 spec 字段全部 `undefined` → 抽屉显示「Controller 未回显」；`env` 保存后回读不一致 →「Env 未生效：Controller 的 Manager 更新接口尚无 env 字段」；`config` 未回显 →「配置未回读确认：Controller 详情响应未回显 config」。
- **权限**：无 BFF 等级门。
- **状态效应**：只读。**Mock 建议回显全部六个字段**（`soul`、`agents`、`skills`、`mcpServers`、`env`、`config`），这样编辑流程可完整验证；若要覆盖「未回显」分支，seed 第二个 Manager 时不带这些字段且 PUT 不保存 `env`。

#### `PUT /api/agentteams/managers/[name]`

- **上游**：`PUT /api/v1/managers/{name}`。
- **调用方**：`agentteamsApi.updateManager`（`:1550`）← `useUpdateManager`（`use-agentteams-mutations.ts:351`）；`agentteamsApi.updateManagerModel`（`:1556`）。各调用点 body：
  | 位置 | body |
  |---|---|
  | `managers-section.tsx:209` 编辑对话框 | `{model, runtime, image[, modelProvider]}` |
  | `managers-section.tsx:184-186` 升级 | `{"runtime":"qwenpaw"}` |
  | `manager-detail-panel.tsx:220` 唤醒 / 休眠 | `{"state":"Running"}` / `{"state":"Sleeping"}` |
  | `manager-detail-panel.tsx:254` 模型 | `{model[, modelProvider]}` |
  | `:277` | `{soul}` 或 `{agents}` |
  | `:302` | `{skills: string[]}` |
  | `:321` | `{"mcpServers":[{"name":"ctx7","url":"http://mcp","transport":"http"},{"name":"only-name","url":"http://other-mcp"}]}` |
  | `:340` | `{env: Record<string,string>}` |
  | `:362` | `{"config":{"heartbeatInterval":"30m","workerIdleTimeout":"","notifyChannel":""}}` |
  | `src/lib/configure-manager-model.ts:32` | `{model[, modelProvider]}`（之后调 gateway-probe） |
- **请求语义**（2.5 注释）：`soul`/`agents` 仅非空值生效（空串不能清除）；`skills`/`mcpServers` 非 nil = 整表替换（`[]` 清空）；`config` 整对象替换，空串 = 回退默认（15m / 720m / admin-dm）；`state` 为期望态。
- **响应**：更新后的 Manager（200 JSON）。
- **错误**：见本章开头的 403/404/409 映射；外部 Higress 守卫 409/503 `{error}`。
- **权限**：L3（RBAC `update` team）。
- **状态效应**：合并写入；`state` 原样写入并在后续 GET 回显（`ManagerState = 'Running'|'Sleeping'|'Stopped'`）；`phase` 是否随 `state` 变化「未确定」（`ManagerPhase` 类型只有 `Running|Pending|Failed`，mock 保持 `phase` 不变）；改 `model` 后 `model-status` 返回 `{configured: model !== '', model}`；改 `runtime` 立即反映在列表上。

#### `DELETE /api/agentteams/managers/[name]`

- **上游**：`DELETE /api/v1/managers/{name}`。
- **调用方**：`agentteamsApi.deleteManager`（`:1576`）← `useDeleteManager`（`use-agentteams-mutations.ts:330`）← `managers-section.tsx:161`。
- **响应**：204 或 JSON。
- **权限**：L3（RBAC `delete` team）。
- **状态效应**：移除 Manager；以其为 leader 的团队如何变化「未确定」（mock 不联动）。

#### `POST /api/agentteams/managers/[name]/gateway-probe`

- **上游**：`POST /api/v1/managers/{name}/gateway-probe`。
- **调用方**：`configureManagerModel`（`src/lib/configure-manager-model.ts:37-46`）← `sections/manager-model-setup.tsx:47`（先 PUT 模型，再探测）。
- **请求**：`{"kind":"model"}`。
- **响应**：`{ success: boolean, message?: string }`；成功条件 `res.ok && result.success`。夹具：`{"success":true}`、`{"success":false,"message":"gateway returned HTTP 429"}`、`{"success":false,"message":"gateway returned HTTP 401"}`。
- **客户端重试**：仅当 `message` 匹配 `/HTTP (401|403|404|503)|credentials unavailable/` 时，每 3000ms 重试，最长 90000ms；其他失败（如 429）立即报错。成功后失效 `['manager-model-status', name]`。
- **权限**：L3（level-only：`update` `gateway.consumer`；403 形状为 level-only 那一族，见 1.3）。
- **状态效应**：无持久状态。Mock 可选的时间行为：模型刚修改后的前 1–2 次返回 `{success:false, message:'gateway returned HTTP 503'}`，随后 `{success:true}`，以覆盖重试分支。

#### `GET /api/agentteams/managers/[name]/model-status`

- **上游**：`GET /api/v1/managers/{name}/model-status`。
- **调用方**：裸 fetch `chat/manager-model-gate.tsx:13`（key `['manager-model-status', name]`，15s 轮询）。
- **响应**：`{ configured: boolean, model: string }`，如 `{"configured":true,"model":"team-chat"}`。
- **客户端分支**：`configured === false` → 聊天面板顶部横幅「配置模型后，就可以开始和 Manager 对话。」+ 按钮「配置模型」（跳到 models 分区，hash 带 `?manager=<name>&returnTo=<当前 hash>`），子组件收到 `configured=false`（发送禁用）；403/404 → 返回 null，不显示横幅；其他非 2xx →「暂时无法检查模型配置，请稍后重试。」+「重试」；查询 pending 期间子组件同样收到 `false`。
- **权限**：无 BFF 等级门。
- **状态效应**：只读，派生自 `manager.model`。

#### `GET /api/agentteams/managers/[name]/plugins`

- **上游**：`GET /api/v1/managers/{name}/plugins`。
- **调用方**：`agentteamsApi.getManagerPlugins`（`:1668`）← `teams/millforge/millforge-modules-tab.tsx:111`（模块更新页签选择 Manager 目标时）。
- **响应**：`PluginMetadataEntry[]`（2.3）；夹具 `[]`。
- **错误**：404/405 → 标题「控制器不支持」+「当前 Controller 未提供 Manager 模块读端点（404/405）——升级 Controller 后可用。」；其他错误 → 标题「已安装模块读取失败」。客户端把每条映射为 `{module: entry.id || entry.name, versions: entry.version ? [entry.version] : [], loaded: entry.loaded}`。
- **权限**：无 BFF 等级门。
- **状态效应**：只读。

#### `POST /api/agentteams/managers/[name]/plugins/install`

- **上游**：`POST /api/v1/managers/{name}/plugins/install`。
- **调用方**：`agentteamsApi.installManagerPlugin`（`:1688`）← `millforge-modules-tab.tsx:389`。
- **请求**：`ModuleInstallRequest`：`{ module, source: 'github', channel, version }`。
- **响应**：`ModuleInstallResult`；客户端读 `updated?.length`（mock 返回 `{"updated":["<manager>"]}`）。
- **权限**：L3（RBAC `update` team）。
- **状态效应**：把该模块写入 Manager 的插件列表（`GET plugins` 返回对应条目，版本 = `version`）。

#### `POST /api/agentteams/managers/[name]/restart`

- **上游**：`POST /api/v1/managers/{name}/restart`（不转发 body）。
- **调用方**：`agentteamsApi.restartManager`（`:1566`）← `manager-detail-panel.tsx:237`；toast「已发送重启」。
- **请求**：无 body。BFF 校验名字（`isValidNameSegment`）→ 400 `{"error":"非法 Manager 名"}`。
- **响应**：`{ success?: boolean, note?: string }`；夹具 `{"success":true}`。
- **权限**：L3（RBAC `update` team）。
- **状态效应**：Mock：`phase` → `Pending`，下一轮轮询回到 `Running`（真实时序「未确定」）。

#### `GET /api/agentteams/managers/[name]/logs`

- **上游**：Controller 的 Docker 透传 `GET /docker/v1.41/containers/{container}/logs?stdout=1&stderr=1&timestamps=1&tail={n}`；容器名 `default` → `agentteams-manager`，其余 → `agentteams-manager-<name>`；超时 10000ms。
- **调用方**：`agentteamsApi.getManagerLogs(name, tail = 300)`（`:1573`）← `managers/manager-logs-card.tsx:29`（卡片仅 `userLevel >= 3` 时渲染）。
- **请求**：query `tail`（缺省 / 非法 → 300，上限 2000）。
- **响应**：`LogLine[]`（2.6）。夹具：`[{"timestamp":"2026-11-08T10:00:00.000000001Z","level":"info","component":"default","message":"manager booted"}]`（`component` = Manager 名）。
- **错误**：400 `{"error":"非法 Manager 名"}`；上游 404/403 原样状态码 + `{"error":"Docker API <status>: <text 前 500 字>"}`；其他上游失败 / 异常 → 502 `{error}`。客户端：404/405「该 Manager 暂无容器日志（未起容器 / 已删除 / Controller 未提供 Docker 代理）」；403「无权限查看日志：需要 L1 管理员权限」；其他「加载失败 · 重试」。
- **权限**：L3（level-only：`manage` `container-log`）。
- **状态效应**：只读。Mock：每个 Manager 一段固定日志，可随 restart / 状态切换追加一行。

---

## 9 路由条目：packages / agentspecs / millforge

路由文件：`packages/route.ts`、`agentspecs/nacos/{list,detail}/route.ts`、`millforge/index/route.ts`、`millforge/[...path]/route.ts`（一个文件承载 12 个白名单端点）。

### 9.1 packages

#### `POST /api/agentteams/packages`

- **上游**：BFF 直写 MinIO（`agents/global/skills/<skillName>/…`）。
- **调用方**：`agentteamsApi.uploadPackage`（`:1711-1723`）← `workers-section.tsx:503` `handleUpload`（失败静默 catch）。
- **请求**：multipart 字段 `file`（`.zip`，≤ 64MB，包内须有 `SKILL.md`，其 front-matter 提供 `name`、`description`）。
- **响应**：
  ```json
  { "success": true, "skillName": "test-package", "description": "A test package.", "filesCount": 1,
    "packageUri": "global:test-package", "note": "技能包已上传，可在 Worker 详情对话框中分发" }
  ```
- **错误**（均 `{error}`）：400「需要 multipart/form-data 请求」；503「MinIO 未配置」；400「缺少技能包文件」；400「技能包须为 .zip 文件」；400「技能包超过 64 MB 大小限制」；400 + 解析器文案（zip / SKILL.md 不合法）；502 + 存储异常文案。
- **权限**：L3（level-only：`create` `skill` `upload`）。
- **状态效应**：全局技能目录新增 `skillName`（同名覆盖）。Mock 不必真正解 zip：可按文件名（去 `.zip`）生成 `skillName`，`filesCount: 1`。

### 9.2 agentspecs（Nacos Agent 目录）

无状态部署下整个前缀返回 501（1.9）。

#### `GET /api/agentteams/agentspecs/nacos/list`

- **上游**：Nacos `GET {protocol}://{host}/v3/console/ai/agentspecs/list?namespaceId=…&pageNo=&pageSize=500`（最多 20 页，单请求超时 15s）；配置来自 `getNacosConfig()`（`src/lib/skill-center-config.ts`）。
- **调用方**：`agentteamsApi.listAgentSpecs`（`:2135-2137`）← `workers-section.tsx:463`（打开「创建 Worker」对话框时；失败静默）。
- **请求**：无参数。
- **响应**：`{ items: AgentSpecSummary[], note?: string }`，`AgentSpecSummary { name: string; description: string; version: string; from: string; scope: string }`（`scope` 缺省 `'PUBLIC'`；`version` 取 `labels.latest`）。上游失败时**仍是 200**：`{ items: [...已取到的], note: 'AgentSpecs API 返回 HTTP <status>: <前 200 字>' }` 或 `note: 'AgentSpecs API 不可用: <msg>'`。无源码夹具；示例（按类型构造）：`{"items":[{"name":"zk-steward","description":"知识库管家","version":"0.0.1","from":"github.com/example/repo","scope":"PUBLIC"}]}`。
- **错误**：400 `{"error":"Nacos 未配置"}`；400 `{"error":"Nacos URL 格式无效"}`（`registryUrl` 须匹配 `nacos://<host>/<namespace>`）。
- **权限**：无 BFF 等级门。
- **状态效应**：只读静态目录。Seed 两种形态：有条目（模板下拉可用）或 400「Nacos 未配置」（对话框无模板区）。

#### `GET /api/agentteams/agentspecs/nacos/detail`

- **调用方**：`agentteamsApi.getAgentSpecDetail`（`:2139-2153`）← `workers/worker-create-dialog.tsx:121`（选中模板后预填表单）。
- **请求**：query `name`、`version`（均必填；须匹配 `/^[A-Za-z0-9][A-Za-z0-9._-]*$/`）。
- **响应**：`AgentSpecMapping`（`src/lib/agentspec-fetcher.ts:34-42`）：
  ```ts
  export interface AgentSpecMapping { name: string; image?: string; runtime: 'openclaw'; soul?: string; description: string; version: string; from: string; }
  ```
  夹具（`?name=zk-steward&version=0.0.1`；`soul` 的确切全文「未确定」）：
  ```json
  { "name":"zk-steward","image":"hiclaw/worker-agent:latest","runtime":"openclaw","soul":"## 你的身份\n结构优先","description":"知识库管家","version":"0.0.1","from":"github.com/example/repo" }
  ```
- **错误**：400 `{"error":"缺少 name 或 version 参数"}`；400 `{"error":"非法 AgentSpec 名称"}`；400 `{"error":"非法版本号"}`；502 `{"error":"<fetcher 文案>"}`（缺省「AgentSpec 获取失败」）。
- **客户端分支**：成功 → 预填 name / image / runtime / soul，提示 `<description> · 来源 <from>`；失败 →「模板解析失败，可手动填写」；列表项无 `version` →「该模板缺少版本信息，仅预填名称」（不发请求）。
- **权限**：无 BFF 等级门。
- **状态效应**：只读。

### 9.3 Millforge 发布索引（Controller）

#### `GET /api/agentteams/millforge/index`

- **上游**：`GET /api/v1/millforge/index?source=&repo=&ref=&channel=`（query 原样转发；非法组合由 Controller 400）。
- **调用方**：`agentteamsApi.getMillforgeIndex`（`:1584-1591`）←
  - `teams/millforge/millforge-modules-tab.tsx:333`（key `['millforge-index', channel]`，参数 `{source:'github', channel}`，retry 1，staleTime 60000）；
  - `workers/worker-qwen-code-bridge-card.tsx:124`（参数 `{source:'github', repo:'LUOSENGWA/Millforge', ref:'main', channel}`，常量在 `src/lib/qwen-code-bridge.ts:39-44`；切换通道时重取）。
- **响应**：`MillforgeIndex`（类型见 9.5）。夹具（`millforge-dialog.test.tsx:181-221`）：
  ```json
  { "schema":1,"channel":"beta","source":"github","repo":"LUOSENGWA/millforge","fetched_at":"2026-11-08T00:00:00Z","modules":{
    "teamharness":{"kind":"plugin","latest":"0.2.0","versions":{"0.1.0":{"artifacts":[{"name":"a.zip","sha256":"a"}]},"0.2.0":{"artifacts":[{"name":"b.zip","sha256":"b"}]}}},
    "up-to-date-mod":{"kind":"plugin","latest":"1.0.0","versions":{"1.0.0":{"artifacts":[{"name":"c.zip","sha256":"c"}]}}},
    "qwenpaw-qwencode-bridge":{"kind":"plugin","pluginId":"qwen-code-bridge","latest":"0.3.0","versions":{"0.3.0":{"artifacts":[{"name":"qwenpaw-qwencode-bridge-0.3.0.zip","sha256":"f"}]}}} }}
  ```
  另（`src/lib/module-updates.test.ts:38-53`）：`"looprunner":{"kind":"runner","latest":null,"note":"reserved"}`、`"agentteams-matrix":{"kind":"bundle","pluginId":"agentteams-matrix-channel","latest":"0.1.0"}`。
- **枚举**：通道——模块页签 `['alpha','beta','stable']`（默认 `beta`）；桥接卡片 `['stable','beta','alpha']`。`kind`：`plugin | runner | bundle`（已见值）。
- **错误**：404/405 → 标题「控制器不支持」+「当前 Controller 未提供 /millforge/index（404/405）——升级 Controller 后可用。」；其他 →「发布索引读取失败」；桥接卡片回落「索引获取失败」。
- **权限**：无 BFF 等级门。
- **状态效应**：只读；每个 `channel` 一份静态索引（响应里的 `channel` 应回显请求值）。

### 9.4 Millforge 编译 / 注入域（connector，catch-all）

`millforge/[...path]/route.ts` 把白名单路径转发到工作台插件 connector：`{AGENTTEAMS_MILLFORGE_URL || 'http://host.docker.internal:8088'}/api/agentteams-proxy/millforge/{rest}`，只附带身份头 `x-agentteams-user`、`x-agentteams-user-level`（**不带任何凭据**），响应加 no-store 头，上游状态码与 body 原样返回（204 → 204）。

- 白名单（方法 + 路径；其余一律 400 `{"error":"不支持的千锻端点"}`）及上游超时：`GET source`、`GET packs`、`GET injections`、`GET packs/{pack}/file`（30s）；`PUT source`（30s，写）；`POST import`（300s，写）；`POST compile`（180s）；`POST inject`（300s，写）；`POST rollback`（60s，写）；`POST prompt`、`POST parse-team-json`、`POST inject/preflight`（60s）。
- `packs/{pack}/…` 的 `pack` 须匹配 `/^(?!\.+$)[A-Za-z0-9._-]+$/`，否则 400 `{"error":"非法模板包名"}`。
- **写端点**（`PUT source`、`POST import`、`POST inject`、`POST rollback`）先过 `enforceLevelOnlyRbac(request,'update','millforge', rest.join('/'))` → L3；403 为 level-only 族（1.3）。
- connector 不可达 / 超时 → 503 `{"error":"工作台插件 connector 不可达（AGENTTEAMS_MILLFORGE_URL）","detail":"timeout after <n>ms" | "<err.message>"}`。
- 客户端 `millforgeErrorText`：404/405 →「控制器不支持该千锻端点（404/405）——需升级 Controller 后可用」。
- UI 入口：`MillforgeDialog`（`team-agents/team-agents-section.tsx:876`，`canInstall={userLevel >= 3}`，`onInjected={refresh}`），由 `MillforgeEntryCard`（`interactive-team-topology.tsx:191`）打开；`userLevel < 3` 时入口禁用，原因「千锻注入需管理员（L1）权限」。页签：注入 / 自定义团队 / 模块更新 / 注入历史。核心调用全部在 `teams/millforge/use-millforge-core.ts:192-633`；对话框打开时发 `GET source` + `GET packs` + `GET injections`；无轮询。

#### `GET /api/agentteams/millforge/source`

- **调用方**：`agentteamsApi.getMillforgeSource`（`:1594`）← use-millforge-core（打开时）。
- **响应**：`MillforgeSource`。夹具（`millforge-dialog.test.tsx:307-312`）：`{"kind":"github","repo":"LUOSENGWA/millforge","custom_url":"","resolved_url":"https://github.com/LUOSENGWA/millforge.git"}`。UI 分段 `MillforgeSourceSeg = 'github'|'gitcode'|'custom'`（`custom_url` 非空即 custom）。
- **权限**：无等级门。
- **状态效应**：只读单例。

#### `PUT /api/agentteams/millforge/source`

- **调用方**：`agentteamsApi.putMillforgeSource`（`:1596-1600`）← 切换分段、repo / 自定义 URL 输入框失焦。
- **请求**：`MillforgeSourcePatch`；三种 body：`{kind: next, custom_url: ''}`、`{kind, repo, custom_url: ''}`、`{kind, repo, custom_url: url}`。
- **响应**：**完整的 `MillforgeSource`**（响应直接替换本地 state；`resolved_url` 显示为「派生 URL：…」）。
- **错误**：「源配置失败」。
- **权限**：L3。
- **状态效应**：合并写入并重算 `resolved_url`：`custom_url` 非空 → 取它；否则 github → `https://github.com/<repo>.git`；gitcode 的派生 URL 模板「未确定」（mock 用 `https://gitcode.com/<repo>.git`）。

#### `GET /api/agentteams/millforge/packs`

- **调用方**：`agentteamsApi.getMillforgePacks`（`:1609`）← 打开时、导入后。
- **响应**：`MillforgePacksResponse`。夹具（`millforge-dialog.test.tsx:131-147`）：
  ```json
  { "packs":[{ "pack":"millforge","meta":{"url":"https://github.com/LUOSENGWA/millforge.git","ref":"main","commit":"abcdef1234567","imported_at":"2026-11-08T00:00:00Z"},
    "index":{"skeletons":[],"industry":[],"domain":[],"fragments":[],"teams":[]},"parse_error":null }] }
  ```
- **客户端分支**：自动选中第一个 `index && !parse_error` 的包；选项标签 `<pack> · <commit 前 7 位>[（INDEX 解析失败）]`；模板选择器读 `index.teams[].{id,name,industry,members.{leader,workers,critic},experimental,source}`、`index.industry[].id`、`index.domain[].{id,industry}`（按行业级联过滤）及各段条目 `{id,file}`；空 →「尚未导入模板包——选择源（GitHub / GitCode / 自定义）后点「导入」。」；错误「模板包列表加载失败」。
- **权限**：无等级门。
- **状态效应**：只读；`POST import` 之后内容更新。Seed 应在 `index.teams`/`industry`/`domain` 放入非空条目以覆盖级联（字段形状见 9.5 `MillforgeTeamCombo`、`MillforgePackEntry`；注意 `members.*`、`experimental` 是**字符串**）。

#### `GET /api/agentteams/millforge/packs/[pack]/file`

- **调用方**：`agentteamsApi.getMillforgePackFile`（`:1611-1614`）← `teams/millforge/millforge-template-picker.tsx:60-61`（点击条目预览）。
- **请求**：query `path`（包内相对路径，取自条目的 `file`）。
- **响应**：`MillforgePackFile { pack, path, size, content }`；客户端读 `path`、`content`。无夹具；示例：`{"pack":"millforge","path":"skeletons/leader.md","size":24,"content":"# Leader skeleton\n..."}`。
- **错误**：`读取模板文件失败：…`；包名非法 400（见上）。
- **权限**：无等级门。
- **状态效应**：只读。

#### `POST /api/agentteams/millforge/import`

- **调用方**：`agentteamsApi.importMillforgePack(ref = 'main')`（`:1603-1607`）← 按钮「导入」/「更新」。
- **请求**：`{ "ref": "main" }`（`ref.trim() || 'main'`）。
- **响应**：`MillforgeImportResult`；客户端读 `pack`、`files`、`commit`、`has_compiler` → `导入成功：<pack>（<files> 个文件，commit <前 7 位>[，未含编译器]）`，随后重取 packs。无夹具；示例：`{"ok":true,"pack":"millforge","url":"https://github.com/LUOSENGWA/millforge.git","ref":"main","commit":"abcdef1234567","files":42,"has_compiler":true,"has_core":true}`。
- **权限**：L3。
- **状态效应**：按当前 source 新增 / 整包覆盖 pack（更新 `meta.commit`、`meta.imported_at`、`meta.ref`）。真实为长作业（最长 300s）；mock 同步返回即可。

#### `POST /api/agentteams/millforge/compile`

- **调用方**：`agentteamsApi.compileMillforge`（`:1617-1621`）← 按钮 `data-testid="millforge-compile"`。
- **请求**：`MillforgeCompileRequest`，`template` 与 `team_json` 恰好给一个。模板模式断言：`{"pack":"millforge","team":"alpha","lang":"zh","template":{"domains":[],"members":{"leader":1,"workers":2,"critic":0}}}`（`team_combo`、`industry` 为 undefined 时不出现）；自定义模式 `{pack, team, lang, team_json}`。`lang ∈ 'zh'|'en'`；members 各 0..8、合计 2–8（客户端钳制）。
- **响应**：`MillforgeBuildResult`。夹具（`millforge-dialog.test.tsx:149-179`）：
  ```json
  { "ok":true,"build_id":"b-1","pack":"millforge","team":"alpha","lang":"zh","source":"template",
    "roles":[{"role":"lead-role","kind":"leader","lines":100,"budget":200,"budget_ok":true,"soul_sha256":"<64 个 a>","soul":"# LEAD SOUL"},
             {"role":"worker-role","kind":"worker","lines":90,"budget":200,"budget_ok":true,"soul_sha256":"<64 个 b>","soul":"# WORKER SOUL"}],
    "fragments":["core/baseline"],"spawn_specs":[],"provenance":{"millforge":true} }
  ```
- **错误**：`formatCompileError` 解析 `API Error NNN:` 之后的 JSON，读 `stage`、`error || detail`、`stderr_tail` → `编译失败（<stage>）：<message>\n<tail>`。夹具：422 `{"stage":"compile","error":"boom","stderr_tail":"line1"}`。
- **客户端分支**：任一 `budget_ok === false` → 注入按钮禁用（「预算未全绿——后端将拒绝注入…」）。
- **权限**：无等级门（非写端点）。
- **状态效应**：生成 `build_id` 并记住 build（供 preflight / inject 引用）；角色数应与 members 请求相符（leader×1 + workers×n + critic×m）。

#### `POST /api/agentteams/millforge/inject/preflight`

- **调用方**：`agentteamsApi.preflightMillforgeSouls`（`:1623-1627`）← 映射模式注入前。
- **请求**：`{ build_id, mapping: { [role_id]: workerName } }`。
- **响应**：`MillforgePreflightResult`。夹具（`millforge-dialog.test.tsx:419-431`）：`{"build_id":"b-1","conflict_count":1,"targets":[{"worker":"lead","role_id":"lead-role","state":"differs","prev_len":10,"prev_head":"old soul"}]}`；无冲突：`{"build_id":"b-1","targets":[],"conflict_count":0}`。`state ∈ 'empty'|'same'|'differs'|'error'`。
- **客户端分支**：`conflict_count > 0` → 冲突对话框（列出 `state === 'differs'` 的 `worker`、`role_id`、`prev_len`、`prev_head`、`prev_provenance?.millforge`）：「现有 SOUL 将被覆盖」/「覆盖并注入」→ 以 `overwrite:true` 调 inject。
- **权限**：无等级门（只读）。
- **状态效应**：只读；mock 判定：目标 Worker 当前 `soul` 为空 → `empty`，等于 build 的 soul → `same`，否则 `differs`（`prev_len = soul.length`，`prev_head` = 前若干字符）。

#### `POST /api/agentteams/millforge/inject`

- **调用方**：`agentteamsApi.injectMillforge`（`:1630-1634`）。
- **请求**：`MillforgeInjectRequest`。映射模式断言：`{"build_id":"b-1","team":"alpha","mapping":{"lead-role":"lead","worker-role":"w1"},"create_workers":[],"core_skill":false,"apply_soul":true,"overwrite":false}`；新建模式：`mapping:{}`、`create_workers:[{name, role_id, role:'team_leader'|'worker', model?, runtime:'qwenpaw'}]`（name 匹配 `/^[a-z0-9][a-z0-9-]{0,63}$/`）。
- **响应**：`MillforgeInjectResult`（**HTTP 200 + `partial` 如实回报逐项成败**）。夹具（`millforge-dialog.test.tsx:331-342`）：
  ```json
  { "ok":true,"partial":false,"build_id":"b-1","team":"alpha",
    "souls":[{"worker":"lead","role_id":"lead-role","status":"ok","verified":true,"mode":"apply"},{"worker":"w1","role_id":"worker-role","status":"ok","verified":true,"mode":"apply"}],
    "created":[],"core_skill":{"status":"skipped"} }
  ```
- **错误**：目标已有不同 SOUL 且 `overwrite` 非 true → 409（类型注释 `MillforgeInjectRequest.overwrite`；body 形状「未确定」）。
- **客户端分支**：`partial` →「注入结果（部分失败）」/「注入结果（全部成功）」；逐项 `status`：`unchanged`「无变化（已跳过）」、`ok`「成功」（`verified` 时加「（读回验证）」）、其他「失败」+ `error`；`mode` 标签 `{overwrite:'覆盖', unchanged:'跳过', rollback:'回滚', apply:'写入'}`；`core_skill.status` 标签 `{ok:'成功', skipped:'跳过', partial:'部分失败', error:'失败'}`；`prev_sha256 && mode === 'overwrite'` 的行显示「回滚」按钮；完成后调用 `onInjected()`（重取 teams / workers）。
- **权限**：L3。
- **状态效应**：`apply_soul` 时把 build 中各角色的 soul 写入映射到的 Worker（`worker.soul`，同时影响 `GET /workers/[name]` 与 runtime-config / member-config 的 SOUL 字段）；覆盖时记录 `prev_sha256` 并保存备份供回滚；新建模式下创建 Worker 并加入 `team`（按 `role` 设 leader / worker，团队不存在时是否自动建队「未确定」）；在注入历史头部追加一条记录（上限 50）。

#### `POST /api/agentteams/millforge/rollback`

- **调用方**：`agentteamsApi.rollbackMillforgeSoul`（`:1636-1640`）← use-millforge-core（注入结果行的「回滚」）。
- **请求**：`{ "worker": "<name>" }`。
- **响应**：`MillforgeRollbackResult { ok, worker, restored_sha256, backup_at?, verified }`；客户端读 `verified`，随后重取 injections。无夹具；示例：`{"ok":true,"worker":"lead","restored_sha256":"<64 hex>","backup_at":"2026-11-08T10:00:00Z","verified":true}`。
- **错误**：无备份时的状态码「未确定」（mock 用 404 `{"error":"no backup"}`）。
- **权限**：L3。
- **状态效应**：把 Worker 的 soul 恢复为最近一次覆盖前的备份；追加一条 `mode:'rollback'` 的历史记录。

#### `POST /api/agentteams/millforge/prompt`

- **调用方**：`agentteamsApi.promptMillforge`（`:1642-1646`）← use-millforge-core（「自定义团队」页签生成 LLM 提示词）。
- **请求**：`{ pack, form: MillforgePromptForm }`。断言：`{"pack":"millforge","form":{"members":"","task_types":"","runtime":"","pains":"联调环境不稳","team_name":""}}`。
- **响应**：`MillforgePromptResult`。夹具（`millforge-dialog.test.tsx:478-482`）：`{"ok":true,"pack":"millforge","prompt":"PROMPT-BODY"}`。
- **权限**：无等级门。
- **状态效应**：无。

#### `POST /api/agentteams/millforge/parse-team-json`

- **调用方**：`agentteamsApi.parseMillforgeTeamJson`（`:1648-1652`）← use-millforge-core（粘贴 team.json 后校验）。
- **请求**：`{ pack, text }`（`text` 为用户粘贴的原文，可含 LLM 回复包裹）。
- **响应**：`MillforgeParseResult`。夹具：成功（`:483-486`）`{"ok":true,"team":{"name":"custom","roles":[{"role":"a"},{"role":"b"}]}}` →「校验通过（N 个角色）」（`team.roles.length`）；失败（`:524-527`）`{"ok":false,"errors":[{"path":"roles.0.role","message":"required"}]}` → 每行 `<path> — <message>`。
- **权限**：无等级门。
- **状态效应**：无；成功的 `team` 作为后续 compile 的 `team_json`。

#### `GET /api/agentteams/millforge/injections`

- **调用方**：`agentteamsApi.getMillforgeInjections`（`:1654`）← 打开时、注入 / 回滚后。
- **响应**：`MillforgeInjectionsResponse`。夹具：
  ```json
  { "injections":[{"id":"i-1","at":"2026-11-08T10:00:00Z","build_id":"b-1","team":"alpha","partial":true,
    "souls":[{"role_id":"r","status":"ok"}],"created":[],"core_skill":{"status":"skipped"}}] }
  ```
- **客户端分支**：标题「注入历史（最近 50 条）」；空 →「暂无注入记录」；每行显示 `at`、`team`、`build_id` 前 10 位、`partial`、souls / created 的「成功数 / 总数」、`core_skill.status`；错误「注入历史读取失败」。
- **权限**：无等级门。
- **状态效应**：只读；最新在前，保留 50 条。

### 9.5 Millforge 类型（`src/lib/agentteams-api.ts:362-672`，原样）

```ts
export interface MillforgeArtifact { name: string; sha256: string; }
export interface MillforgeVersion { artifacts?: MillforgeArtifact[]; requires?: Record<string, string>; commit?: string; published_at?: string; deprecated?: boolean; }
export interface MillforgeModuleEntry { kind?: string; pluginId?: string; latest?: string | null; versions?: Record<string, MillforgeVersion>; note?: string; }
export interface MillforgeIndex { schema: number; channel: string; modules: Record<string, MillforgeModuleEntry>; source: string; repo: string; fetched_at: string; }
export interface MillforgeIndexQuery { source?: 'github' | 'gitcode'; repo?: string; ref?: string; channel?: 'alpha' | 'beta' | 'stable'; }

/** GET/PUT /millforge/source（custom_url 空 = 按 kind+repo 派生 URL）。 */
export interface MillforgeSource { kind: 'github' | 'gitcode'; repo: string; custom_url: string; resolved_url: string; updated_at?: string; }
export interface MillforgeSourcePatch { kind?: string; repo?: string; custom_url?: string; }

/** POST /millforge/import（整包覆盖导入）。 */
export interface MillforgeImportResult { ok: boolean; pack: string; url: string; ref: string; commit: string; files: number; has_compiler: boolean; has_core: boolean; }

/** INDEX.yaml 单条目（skeletons/industry/domain/fragments 同构）。 */
export interface MillforgePackEntry { id: string; file: string; source?: string; applies_to?: string; industry?: string; budget?: string; }
/** INDEX 整队组合（teams 段；选中自动填 members/domains）。 */
export interface MillforgeTeamCombo { id: string; name: string; industry: string; members: { leader: string; workers: string; critic: string }; domains: string; source: string; experimental: string; }
/** 解析后的 pack INDEX（null = 该包 INDEX 解析失败）。 */
export interface MillforgePackIndex { skeletons: MillforgePackEntry[]; industry: MillforgePackEntry[]; domain: MillforgePackEntry[]; fragments: MillforgePackEntry[]; teams: MillforgeTeamCombo[]; }
export interface MillforgePack {
  pack: string;
  meta: { url: string; ref: string; commit: string; imported_at: string; files?: string[] } | null;
  index: MillforgePackIndex | null;
  parse_error?: string | null;
}
export interface MillforgePacksResponse { packs: MillforgePack[]; }
/** GET /millforge/packs/{pack}/file（.md/.yaml/.json/.py/.sh/.txt 只读预览）。 */
export interface MillforgePackFile { pack: string; path: string; size: number; content: string; }

export interface MillforgeTemplateSpec { team_combo?: string; industry?: string; domains?: string[]; members?: { leader?: number; workers?: number; critic?: number }; }
/** 编译请求：template 与 team_json 恰好给一个。 */
export interface MillforgeCompileRequest { pack: string; team: string; lang: 'zh' | 'en'; template?: MillforgeTemplateSpec; team_json?: Record<string, unknown>; }
export interface MillforgeRoleOut { role: string; kind: 'coordinator' | 'leader' | 'worker' | 'critic'; lines: number; budget: number; budget_ok: boolean; soul_sha256: string; soul: string; }
export interface MillforgeBuildResult { ok: boolean; build_id: string; pack: string; team: string; lang: string; source: 'template' | 'custom'; roles: MillforgeRoleOut[]; fragments: string[]; spawn_specs: string[]; provenance: Record<string, unknown>; }

export interface MillforgeCreateWorker { name: string; role_id: string; role?: string; model?: string; runtime?: string; }
export interface MillforgeInjectRequest {
  build_id: string; team: string; mapping: Record<string, string>; create_workers: MillforgeCreateWorker[];
  core_skill: boolean; apply_soul: boolean;
  /** 目标已有内容不同的 SOUL 时 true = 确认覆盖（未确认 → 后端 409）。 */
  overwrite?: boolean;
}
export interface MillforgeInjectEntry {
  worker?: string; name?: string; role_id: string;
  status: 'ok' | 'unchanged' | 'error';
  error?: string; verified?: boolean;
  mode?: 'apply' | 'overwrite' | 'unchanged' | 'rollback';
  prev_sha256?: string; prev_provenance?: Record<string, string | boolean>;
}
export interface MillforgePreflightTarget {
  worker: string; role_id: string; state: 'empty' | 'same' | 'differs' | 'error';
  prev_sha256?: string; new_sha256?: string; prev_provenance?: Record<string, string | boolean>;
  prev_head?: string; prev_len?: number; error?: string;
}
export interface MillforgePreflightResult { build_id: string; targets: MillforgePreflightTarget[]; conflict_count: number; }
export interface MillforgeInjectResult {
  ok: boolean; partial: boolean; build_id: string; team: string;
  souls: MillforgeInjectEntry[]; created: MillforgeInjectEntry[];
  core_skill: { status: 'ok' | 'partial' | 'error' | 'skipped'; skill?: string; assigned?: string[]; detail?: string };
}
export interface MillforgeInjectionRec { id: string; at: string; build_id: string; team: string; partial: boolean; souls: MillforgeInjectEntry[]; created: MillforgeInjectEntry[]; core_skill: MillforgeInjectResult['core_skill']; }
export interface MillforgeInjectionsResponse { injections: MillforgeInjectionRec[]; }
export interface MillforgePromptForm { members: string; task_types: string; runtime: string; pains: string; team_name: string; }
export interface MillforgePromptResult { ok: boolean; pack: string; prompt: string; }
export interface MillforgeParseError { path: string; message: string; }
export interface MillforgeParseResult { ok: boolean; team?: Record<string, unknown>; errors?: MillforgeParseError[]; }
export interface MillforgeRollbackResult { ok: boolean; worker: string; restored_sha256: string; backup_at?: string; verified: boolean; }
```

---

## 10 路由条目：平台（status / cluster-status / version / healthz / mode / infrastructure / setup）

路由文件：`status/route.ts`、`cluster-status/route.ts`、`version/route.ts`、`healthz/route.ts`、`mode/route.ts`、`infrastructure/route.ts`、`setup/route.ts`、`setup/status/route.ts`、`setup/backends/route.ts`、`setup/backends/test/route.ts`。

> 不存在的路由：客户端有 `agentteamsApi.ensureAiGateway`（`src/lib/agentteams-api.ts:1916`）指向 `/setup/ensure-ai`，中间件也把它列为公开路径，但**没有对应的 route.ts**。Mock 不必实现（请求会 404）。

### 10.1 健康 / 版本 / 模式

#### `GET /api/agentteams/status`

- **上游**：Controller `GET /healthz`。
- **调用方**：**无客户端调用**（k8s readinessProbe 用）。
- **响应**：上游 ok → 200 `text/plain`，body 为上游文本（`ok`）；否则 502 `{"status":"unhealthy","controllerUrl":"<url>"}`。
- **权限**：无。
- **状态效应**：只读；随 mock 的「健康开关」变化。

#### `GET /api/agentteams/healthz`

- **上游**：Controller `GET /healthz`；BFF 追加 `cache-control: no-store, no-cache, must-revalidate, proxy-revalidate`、`pragma: no-cache`、`expires: 0`。中间件公开路径（未登录可访问）。
- **调用方**：
  - `agentteamsApi.checkHealth`（`:1311`，经 `healthRequest` `:1040-1047`）← `useAgentTeamsStatus`（`src/hooks/use-agentteams-status.ts`；key `['agentteams-health']`，15s，retry 1）。
  - Store `checkConnection`（`src/lib/agentteams-store.ts:97-125`）：dashboard 挂载时、`connection-banner.tsx:42`「重试」时调用；store 的周期复查间隔「未确定」。
  - `settings-dialog.tsx:127-145` `handleTest`（「测试连接」）。
- **请求**：可选 query `controllerUrl`（仅当 store 中 `controllerUrl` 非空；设置页仅在 `userLevel >= 3 && tempUrl.trim()` 时带）。Mock 忽略该参数。
- **响应**：**纯文本** `ok`。成功判定：`res.ok && text.trim() === 'ok'`（返回 JSON 会被判为失败）。
- **错误**：设置页：2xx 但文本不是 `ok` →「响应异常」；非 2xx → `HTTP <status>`；`healthRequest` 非 2xx → `ApiError("Health check failed: <status>")`。Controller 宕机时 BFF 返回的确切状态码 / body「未确定」（客户端只需要「非 ok」）。
- **权限**：无。
- **状态效应**：只读。Mock 提供一个健康开关：关闭后返回 503，驱动连接横幅与概览页 `isConnected` 门控（概览健康卡只在 `isConnected && infrastructure` 时渲染）。

#### `GET /api/agentteams/cluster-status`

- **上游**：`GET /api/v1/status`。
- **调用方**：`agentteamsApi.getStatus`（`:1313-1316`；注意客户端路径是 `/cluster-status` 而非 `/status`）← `useClusterStatus`（key `['agentteams-cluster-status']`，15s；占位 `{kubeMode:false,totalWorkers:0,totalTeams:0,totalHumans:0}`）← `overview-section.tsx:344`、`useDeploymentMode`、插件 API `src/lib/plugins/api.ts:115`。创建 / 删除 team、创建 worker、创建 human 后被失效。
- **响应**：`ClusterStatus`（2.6）。无夹具；示例：`{"kubeMode":"embedded","totalWorkers":8,"totalTeams":3,"totalHumans":5}`（与 11 章 seed 一致；Controller 的 `totalHumans` 是否把 `systemAdmin` 行计入「未确定」，mock 按全部 Human 计）。`kubeMode` 经 `normalizeKubeMode`：boolean 原样；字符串 `'incluster'|'k8s'` → true；其他 → false。
- **权限**：无 BFF 等级门。
- **状态效应**：三个计数**必须由 mock 状态实时派生**（workers / teams / humans 的长度）。

#### `GET /api/agentteams/version`

- **上游**：`GET /api/v1/version`。
- **调用方**：`agentteamsApi.getVersion`（`:1318-1321`）← `useVersion`（key `['agentteams-version']`，300s）← `agent-teams-dashboard.tsx:131`（`versionString={versionData?.controller}`，`:405`）、`overview-section.tsx:345`（徽标 `v<controller>`）、插件 API。
- **响应**：`VersionInfo`（2.6）。无夹具；示例：`{"controller":"1.4.1","kubeMode":"embedded"}`。概览页在 `clusterStatus?.kubeMode || versionData?.kubeMode` 为 true 时显示「K8s 模式」徽标（`overview-section.tsx:458`）。
- **权限**：无。
- **状态效应**：静态。

#### `GET /api/agentteams/mode`

- **上游**：无（BFF 读环境变量 / 文件系统）。中间件公开路径。
- **调用方**：`src/app/page.tsx:61`（首屏决策）；`settings-dialog.tsx:91`（`isStateless = data?.authMode === 'stateless'`）；`useDeploymentMode`（`src/hooks/use-deployment-mode.ts:15`，key `['agentteams-mode']`，无轮询）。
- **响应**：
  ```ts
  { mode: 'embedded' | 'k8s'; source: 'env' | 'filesystem'; authMode: 'stateless' | 'stateful'; defaultHomeservers?: string[] /* 仅 stateless */ }
  ```
  判定顺序：`AGENTTEAMS_DEPLOYMENT_MODE ∈ {embedded,k8s}` → `source:'env'`；`AGENTTEAMS_KUBE_MODE ∈ {incluster,k8s}` → `k8s`/`env`，`embedded` → `embedded`/`env`；否则看 `/var/run/secrets/kubernetes.io/serviceaccount/token` 是否存在 → `source:'filesystem'`。Mock 默认：`{"mode":"embedded","source":"filesystem","authMode":"stateful"}`。
- **客户端分支**：`useDeploymentMode` 的有效模式：`source === 'env'` → 用其 `mode`；否则用 Controller 的 `version?.kubeMode ?? clusterStatus?.kubeMode`（true → `k8s`，false → `embedded`）；再否则用本接口的 `mode`。有效模式决定概览页显示哪些健康卡（见 infrastructure）。
- **权限**：无。
- **状态效应**：静态（mock 可用配置项切换 `mode` / `authMode` 以覆盖 UI 分支）。

#### `GET /api/agentteams/infrastructure`

- **上游**：BFF 并行探测各后端（单项超时 5000ms）；**恒 200**。无状态部署 → 501（1.9）。
- **调用方**：`agentteamsApi.getInfrastructure`（`:1726`）← `useInfrastructure`（key `['agentteams-infrastructure']`，30s，retry 1）← `overview-section.tsx:349, 676-720`；`settings-dialog.tsx:83`（`matrix.homeserver`）；`models-section.tsx:379, 407`（`<RuntimeStatusCard higress={infrastructure?.higress}>`）；`chat/matrix-login-form.tsx:16, 53`（`matrix.homeserver`）；`src/plugins/wen-tian/diagnostics-page.tsx:101-106` 与 `src/lib/diagnostics.ts`（各项 `healthy`）。后端配置保存后被失效。
- **响应**：`InfrastructureInfo`（2.6）。服务端取值规则：`controller {healthy, version || 'unknown'}`；`kubernetes` 不在集群内 → `{healthy:false, version:'unknown'}`；`minio {healthy, endpoint, buckets: []}`（`buckets` 恒空）；`matrix {healthy, homeserver}`；`higress {mode, gateway, console, healthy: gateway.state === 'reachable'}`，网关探测为 `POST /v1/chat/completions`（404 → `state:'unreachable'`、`error:'AI route /v1/chat/completions not proxied (HTTP 404)'`；其他任何 HTTP 响应含 5xx 都算 `reachable`）；未配置 → `{configured:false, state:'unconfigured'}`；`sglang` 未配置 → `{healthy:false, endpoint:''}`。部分夹具（`infrastructure/route.test.ts:109-124`）：
  ```json
  "higress": { "mode":"external",
    "gateway":{"configured":true,"endpoint":"https://gateway.example.test/v1","state":"reachable","httpStatus":503},
    "console":{"configured":true,"endpoint":"https://console.example.test/admin","state":"reachable","httpStatus":503},
    "healthy":true }
  ```
  无完整响应夹具；完整示例见 11 章 seed。
- **客户端分支**（概览健康卡，仅 `isConnected && infrastructure`）：MinIO 仅 `mode !== 'k8s'`；Higress Gateway / Console 与 Kubernetes 仅 `mode !== 'embedded'`；Matrix、Controller 恒显示；SGLang 仅 `sglang.endpoint !== ''`。
- **权限**：无 RBAC。
- **状态效应**：由 mock 的后端配置（10.3）与健康开关派生：`matrix.homeserver` = matrix 的生效地址，`minio.endpoint` = minio 的生效地址。

### 10.2 首次配置向导（LLM）

#### `GET /api/agentteams/setup/status`

- **上游**：`GET /api/v1/setup/status`。
- **调用方**：`src/app/page.tsx:84` 与 `:154`（会话建立后；`/setup/status/`；无轮询）。
- **响应**：上游 JSON 原样；客户端只读 `setupRequired`（truthy → 渲染 `SetupWizard`）。上游 404/405/501 → 200 `{"setupRequired":false,"degraded":true}`。夹具（`setup/status/route.test.ts`）：`{"setupRequired":false,"degraded":true}`、`{"setupRequired":true}`。
- **错误**：其他非 2xx → 上游状态码 + `{"error":"<上游文本>"}`（夹具：500 `{"error":"{\"message\":\"controller exploded\"}"}`）；客户端把请求 / 解析失败当作「已完成配置」。
- **权限**：无等级门（需会话）。
- **状态效应**：返回 mock 的 `setupRequired` 布尔值；`POST /setup` 成功后变 false。

#### `POST /api/agentteams/setup`

- **上游**：`POST /api/v1/setup`。
- **调用方**：`src/components/setup/setup-wizard.tsx:52`（`/api/agentteams/setup/`）。
- **请求**：`{ llmProvider: 'qwen' | 'openai', llmApiKey: string, openaiBaseUrl?: string }`（`openaiBaseUrl` 仅 `openai` 且非空时带）。提供方选项：`通义千问 (Qwen)`、`OpenAI / 兼容接口`。
- **响应**：上游 JSON；上游 body 不是 JSON 时 BFF 返回 `{"success":true}`。**成功判定 `res.ok && data.success`**——mock 必须返回 `{"success":true}`。
- **错误**：非 2xx → 上游状态码 + `{"error":"<上游文本>"}`；客户端显示 `data.error || "保存失败 (HTTP <status>)"`。
- **权限**：BFF 无等级门。
- **状态效应**：`setupRequired = false`；客户端进入第 3 步「配置完成」后 `onComplete()`（整页重载）。

### 10.3 后端地址配置（`setup/backends`）

共享定义：

```ts
// src/lib/backend-names.ts
export type BackendName = 'controller' | 'matrix' | 'minio' | 'higress-gateway' | 'higress-console' | 'sglang';
// BACKEND_NAMES 顺序同上；REQUIRED_BACKENDS = ['controller', 'matrix']
// EMBEDDED_DEFAULTS = { controller:'http://agentteams-controller:8090', matrix:'http://agentteams-controller:6167',
//   minio:'http://agentteams-controller:9000', 'higress-gateway':'http://aigw-local.agentteams.io:8080',
//   'higress-console':'http://agentteams-controller:8001', sglang: undefined }
// BACKEND_LABELS = { controller:'AgentTeams Controller', matrix:'Matrix 服务器', minio:'MinIO 文件存储',
//   'higress-gateway':'Higress AI 网关', 'higress-console':'Higress Console', sglang:'SGLang 推理服务（可选）' }

// src/lib/backend-config.ts
export type BackendAuth = { type: 'basic'; username: string; password: string } | { type: 'bearer'; token: string };   // :70-72
export type AddressEntry = string | { url: string; auth?: BackendAuth };   // :76
export const REDACTED_SECRET = '***';   // :80
export interface BackendAddrs { internal?: AddressEntry; external?: AddressEntry; }   // :82-85
export type AddressMode = 'auto' | 'lan' | 'wan';   // :214
export interface DashboardConfig { version: number; backends: Partial<Record<BackendName, BackendAddrs>>; addressMode?: AddressMode; }   // :217-221
export interface ProbeRow { url: string; ok: boolean; httpOk: boolean; ms: number | null; detail: string; resolvedFrom?: string; }   // :792-801

// src/components/setup/backend-setup-page.tsx:83-103（客户端视图）
interface BackendStatus { configured: boolean; candidates: string[]; }
interface SetupStatusResponse {
  configured: boolean;
  setupTokenRequired?: boolean;
  addressMode?: 'auto' | 'lan' | 'wan';
  backends?: Record<BackendName, BackendStatus>;
  entries?: Record<BackendName, ServerAddrs>;
  config?: Record<string, { internal?: string; external?: string }>;
  effective?: Partial<Record<BackendName, string>>;
  embedded: { defaults: Record<BackendName, string | undefined>; healthy: Record<BackendName, boolean> | null; };
}
type ServerAuth = { type: 'basic'; username: string; password: string } | { type: 'bearer'; token: string };
type ServerEntry = string | { url: string; auth?: ServerAuth };
type ServerAddrs = { internal?: ServerEntry; external?: ServerEntry };
```

- 脱敏（`redactAddressEntry` `backend-config.ts:182-193`）：字符串原样；无 auth 的对象 → `{url}`；basic → `{url, auth:{type:'basic', username, password:'***'}}`；bearer → `{url, auth:{type:'bearer', token:'***'}}`。
- 候选顺序（`:513-525`）：`addressMode !== 'wan'` 时加入 internal；`!== 'lan'` 时加入 external；去重。
- `configured` = 每个 REQUIRED 后端（controller、matrix）至少有一个候选。

#### `GET /api/agentteams/setup/backends`

- **上游**：无（BFF 读本地 backend-config 文件）；恒 200。中间件公开路径。
- **调用方**：
  - `src/app/page.tsx:133`（有状态且未登录；无尾斜杠；只读 `configured`）。
  - `src/components/setup/backend-setup-page.tsx:263`（挂载时匿名；重配置模式下输入 / 从 sessionStorage `agentteams.setupToken` 恢复 token 后，400ms 防抖带 `Authorization: Bearer <token>` 重取，`:319-322`）。
  - `src/components/dashboard/settings/backend-tab.tsx:271`（`/setup/backends/`，`cache:'no-store'`，会话；保存后重取）。
- **请求**：鉴权三选一——会话 cookie；`Authorization: Bearer <setup token>`；`?token=<setup token>`。
- **响应**（三档，`setup/backends/route.ts:201-296`）：
  | 调用者 | 字段 |
  |---|---|
  | 匿名 | `{ configured, setupTokenRequired, embedded: { defaults: EMBEDDED_DEFAULTS, healthy: Record<name, boolean> \| null } }`（`healthy` 仅在 `!configured` 时探测，否则 null） |
  | 已授权（会话 / 有效 token / `DASHBOARD_SETUP_TOKEN_ENFORCE=0`） | 另加 `backends: { [六个名字]: { configured, candidates } }`、`entries`（脱敏）、`effective: { [name]: url }` |
  | 仅会话 | 再加 `config: { [name]: { internal?: string, external?: string } }`、`addressMode` |
  夹具（已授权，`backend-setup-page.test.tsx:22-33`）：
  ```json
  { "configured":true,"setupTokenRequired":true,
    "backends":{"controller":{"configured":true,"candidates":["http://10.0.0.5:8090"]}},
    "entries":{"controller":{"internal":"http://10.0.0.5:8090"}},
    "effective":{"controller":"http://10.0.0.5:8090"},
    "embedded":{"defaults":{},"healthy":null} }
  ```
  匿名门形状：`{"configured":true,"setupTokenRequired":true,"embedded":{"defaults":{},"healthy":null}}`。
- **客户端分支**：
  - 配置页：`setupTokenRequired ?? true`（false 隐藏 token 输入）；`embedded.healthy` 中两个 REQUIRED 均为 true → 横幅「检测到嵌入式部署（内置地址可用）」+「使用内置默认地址」，并用 `EMBEDDED_DEFAULTS` 自动填 internal；预填只动空槽：先 `entries[slot]`，否则 `config[name][slot]`，否则按位置取 `candidates[idx]`；带 auth 的条目只回填类型与用户名（`'***'` 永不进输入框）；带 token 重取的响应既无 `backends` 也无 `entries` → 视为 token 无效并清除存储；请求 / 解析失败 →「读取后端配置状态失败，请刷新重试」。
  - 设置页签：读 `backends[name].candidates`（`当前候选顺序：a → b` + ` · 生效：<effective>`）、`entries ?? config`、`effective[name] === row.url` →「在生效」徽标；GET 非 2xx → 一直停在「加载后端配置…」。
- **权限**：无等级门（分档见上）。
- **状态效应**：只读。Mock 需保存：配置 `{version:1, backends, addressMode}`、setup token（及是否强制）、`effective` 映射、嵌入式健康映射；并按调用者是否有会话 / token 裁剪字段。

#### `POST /api/agentteams/setup/backends`

- **调用方**：`backend-setup-page.tsx:521`（按钮「保存并进入登录」；body `{ token, backends }`）；`backend-tab.tsx:401`（`/setup/backends/`，会话；body `{ backends }`）。两处保存都**不发送** `addressMode`（服务端接受 `'lan'|'wan'|'auto'`）。
- **请求**：`backends: { [BackendName]: { internal?: AddressEntry, external?: AddressEntry } }`；只包含至少填了一个槽的后端，服务端按后端合并（未发送的保留）。槽 = URL 字符串，或 `{ url, auth }`；密钥为空串 / `'***'` 且已存有同类型凭据 → 沿用已存密钥；纯字符串 → 清除该槽凭据。夹具：`{"token":"test-token-123","backends":{"controller":{"internal":"http://a:8090"},"matrix":{"external":"http://mx:6167"}}}`。
- **响应**：
  ```ts
  { ok: true; mode: 'first-launch' | 'update'; effective: Record<string, string>; switched: Record<string, boolean>;
    resolved: { [name]: { internal?: string; external?: string } };
    warnings?: Array<{ backend: string; slot: 'internal' | 'external'; input: string; url: string; warning: 'scheme_unresolved' }> }
  ```
  夹具：首次 → `{ok:true, mode:'first-launch'}`，再次 → `mode:'update'`；警告：`[{"backend":"controller","slot":"internal","input":"127.0.0.1:1","url":"https://127.0.0.1:1","warning":"scheme_unresolved"}]`。（`effective`/`switched` 的值类型按客户端用法推断：`switched[name]` 作布尔、`effective[name]` 作 URL。）
- **错误**：
  - 403 `{"error":"token-required"}` / `{"error":"invalid-token"}`（未登录且强制 token）。
  - 403 `{"error":"shared-mode: only admin (L1) may save backend config"}`（有会话、`DASHBOARD_SHARED_MODE=1`、level < 3）。
  - 400 `{error}`：`backends must be an object`、`unknown backend "<key>"`、`backend "<key>" must be an object`、`backend "<key>" <slot> must be an http(s) URL`、`backend "<key>" <slot> must be a string or { url, auth }`、`… url must be an http(s) URL`、`… auth must be an object`、`… auth.username is required for basic auth`、`… auth.type must be "basic" or "bearer"`、`at least one address is required`、`invalid payload`、写盘失败时的 `result.error`。
  - 客户端映射（配置页）：`token-required` →「缺少首次启动 token」；`invalid-token` →「首次启动 token 不正确（见服务器日志 docker logs <容器>，或 env DASHBOARD_SETUP_TOKEN）」；`already-configured` →「后端已配置过；请刷新页面（或让管理员在设置里修改）」（服务端何时返回该值「未确定」，当前路由源码中未见）；其他 → 原文或 `保存失败（HTTP <status>）`。设置页签：`data?.error ?? 保存失败（HTTP <status>）`；网络异常「保存请求失败」。
- **客户端成功分支**：配置页把 `resolved` 回填输入框、保存 token 到 sessionStorage；`warnings.length > 0` → 留在页面并提示「未探测到服务，已按 https 保存；若只支持 http，请显式写 http://」；否则去掉 `?setup=1` 并 `onDone()`（重载）。设置页签：重取 GET、失效 `['agentteams-infrastructure']`、自动对已保存列表跑一次测试；逐后端横幅 `switched[name]` → `<label>：已切换到最快可达地址`，否则 `effective[name]` → `<label>：当前生效地址已是最快，保持不变`。
- **权限**：未登录 → setup token；有会话 → 默认任意等级可写，共享模式下仅 L3。
- **审计**：每次保存写审计（`entity_type:'system'`、`entity_name:'backend-config'`、`action:'config.write'`，severity warning；未登录保存的 actor 为 `pre-login`、level 0）。
- **状态效应**：合并进配置；无 scheme 的 `host:port` 先探 https 再探 http，都不通 → 存为 `https://…` 并返回 warning；重算 `configured`、`candidates`、`effective`、`switched`。REQUIRED 配齐后，`page.tsx` 下次加载走 `LoginPage` 而非配置页。

#### `POST /api/agentteams/setup/backends/test`

- **调用方**：`backend-setup-page.tsx:397`（逐后端「测试」；body `{ token?, backends, addressMode }`，路由不读 `addressMode`）；`backend-tab.tsx:341`（`/setup/backends/test/`；body `{ backends }`；逐后端按钮与保存后自动触发）。`backends` 为空 → 测试已保存的候选。
- **响应**：
  ```ts
  { ok: true; results: { [name]: ProbeRow[] }; effective: Record<string, string>; applied: boolean; switched: Record<string, boolean> }
  ```
  行夹具：`{"url":"http://10.0.0.5:8090","ok":true,"httpOk":true,"ms":12,"detail":"HTTP 200，正常"}`；无 scheme 输入 → 行里 `url` 为解析后的地址、`resolvedFrom` 为原输入。客户端只读 `results[name]`。
- **`detail` 取值**：`HTTP <status>，正常`；`已连通，HTTP <status>（需鉴权）`（401/403；`ok:true, httpOk:false`）；`已连通，HTTP <status>（状态异常）`；`不可达`；`网关在线，AI 路由缺失（HTTP 404）`（higress-gateway 404）；分类错误：「连接超时（网络慢或地址不可达）」「DNS 解析失败 — 检查域名拼写或内网 IP」「连接被拒绝 — …」「TLS 证书校验失败 — …」「TLS 握手失败（加密协商被中断）— …」「连接被重置(RST) — …」`连接失败: …`。探测路径：controller `/healthz`；matrix `/_matrix/client/versions`；minio `/minio/health/live`；higress-gateway `POST /v1/chat/completions`；higress-console `/`；sglang `/v1/models`；超时 6000ms。
- **错误**：400 `{"ok":false,"error":"invalid-request"}`；403 `{"ok":false,"error":"token-required"}` / `"invalid-token"`；403 `{"ok":false,"error":"host-not-allowed","url":"<url>"}`（`DASHBOARD_ALLOWED_HOSTS` 白名单）；400 `{"ok":false,"error":"nothing-to-test","message":"no addresses provided or configured"}`。
- **客户端分支**：配置页按 `r.url === url || r.resolvedFrom === url` 找行（`row.url !== url` 时把解析后的地址回填输入框）；`ok && httpOk` → 成功 `<ms ?? '-'>ms · <detail>`；仅 `ok` → `detail` 含「需鉴权」则为鉴权态，否则失败；无行 →「无测试结果」（配置页**不检查 `res.ok`**，所以 403 也显示「无测试结果」）。设置页签：`测试失败（HTTP <status>）`、「测试无结果返回」、「测试请求失败（网络错误）」、空草稿「请先在内部或外部地址栏填写地址，再点「测试」。」。
- **权限**：同保存（未登录需 token；有会话即可）。
- **状态效应**：草稿测试**不改** `effective`；`applied: true` 仅当被测列表与已保存列表一致（此时可切换生效地址并在 `switched` 中标出）。Mock 探测规则建议：URL 主机名含 `unreachable` → `不可达`；含 `auth` → 401 需鉴权；其余 `HTTP 200，正常`、`ms` 取 5–30。

### 10.4 首屏决策表（`src/app/page.tsx`；决定 mock 首次被请求的顺序）

| 步骤 | 条件 | 请求 | 结果 |
|---|---|---|---|
| 1 | 总是 | `GET /api/agentteams/mode` | 取 `authMode` |
| 2a | `authMode === 'stateless'` | （本地会话）→ `GET /setup/status/` | `setupRequired` → SetupWizard，否则 Dashboard |
| 2b | stateful、未登录 | `GET /setup/backends` | `configured === false` 或 URL 带 `?setup=1` → BackendSetupPage；否则 LoginPage |
| 2c | stateful、已登录（`userLevel = data.level ?? 3`） | `GET /setup/status/` | `setupRequired` → SetupWizard，否则 Dashboard |

会话 / 登录接口本身不在本文范围（见认证清单文档）。

---

## 11 Seed 数据提案

规模：3 个 Team、8 个 Worker（覆盖 5 种 runtime、全部 7 种 phase）、5 个 Human（含 1 条隐藏的 `systemAdmin` 行，CR 等级 1/2/3 与缺省各一）、2 个 Manager。全部 JSON 块均可直接 `JSON.parse`。

### 11.1 约定

- **相对时间占位符**：字符串 `"@now-<n><s|m|h|d>"` / `"@now+<n><unit>"` 表示相对当前时间的 ISO8601 字符串；带后缀 `:ms`（如 `"@now-2h:ms"`）表示毫秒时间戳（number）。建议**读时解析**（每次响应前按当前时间换算），这样「10 分钟内完成 → done」「已超时」之类的分支不会随 mock 运行时长漂移；字段一旦被写操作覆盖就变成真实时间戳。
- **Matrix 域名**：`matrix.local`（`matrixUserID = @<name>:matrix.local`）。
- **mock 自拟项**（源码中无对应常量，取值只为让 UI 有内容）：各 runtime 的镜像名、`exposedPorts[].domain` 格式、loop 内置目录、openclaw surface 中夹具以外的 face、hermes surface 全部字段、coding-cli 的 `path`、pack 条目的 `applies_to`/`budget` 值、各类文件内容。条目旁标注「自拟」。
- **seed 里的过渡态是静态的**：`gina-new`（Pending）、`henry-upd`（Updating）没有到期时间，不会自动迁移，专门用来停住这两个分支；只有写操作触发的迁移才带到期时间（12.2）。
- **成员关系不变量**（6.0）：`team.leaderName ∪ team.workerNames` 中每个名字都有同名 Worker 且 `worker.team === team.name`；`workerNames` 不含 leader。
- **以下划线开头的键是 mock 内部状态**，不出现在任何响应里。

### 11.2 平台与会话

```json
{
  "platform": {
    "healthy": true,
    "setupRequired": false,
    "matrixServerName": "matrix.local",
    "mode": { "mode": "embedded", "source": "filesystem", "authMode": "stateful" },
    "version": { "controller": "1.4.1", "kubeMode": "embedded" },
    "toggles": {
      "stateless": false,
      "higressAdapterMode": "direct",
      "sharedMode": false,
      "nacosConfigured": true,
      "minioConfigured": true,
      "projectsApiDegraded": false
    }
  },
  "sessions": {
    "admin":       { "level": 3 },
    "zhang-admin": { "level": 3 },
    "li-member":   { "level": 2 },
    "wang-viewer": { "level": 1 },
    "zhao-legacy": { "level": 2 }
  }
}
```

- `sessions` 是「登录名 → 会话等级」的映射（按 1.3 的 `{1:3, 2:2, 3:1}` 由 Human CR 等级换算；缺省 CR 等级按 2）。登录接口本身见认证清单文档；本文只要求 mock 能据此得出当前请求的等级（或用 `x-mock-level` 头覆盖）。
- `toggles` 是 mock 的配置开关：`stateless`（1.9 的 501）、`higressAdapterMode`（1.10）、`sharedMode`（10.3 保存的 L3 限制）、`nacosConfigured`（false → agentspecs 400「Nacos 未配置」）、`minioConfigured`（false → 文件类 503「MinIO 未配置」）、`projectsApiDegraded`（true 时客户端才会请求 team-tasks；该判定来自 projects API，不在本文范围）。

### 11.3 Workers（8 个）

`GET /workers`（L3 视角，全字段）。`fields=spec` / `fields=status` 按 3 章建议的划分投影。

```json
{
  "workers": [
    {
      "name": "alice-dev", "phase": "Running", "state": "Running", "containerManaged": true,
      "model": "qwen3-coder-plus", "modelProvider": "apig-team", "runtime": "qwenpaw",
      "image": "agentteams/qwenpaw-worker:1.4.1", "containerState": "running",
      "matrixUserID": "@alice-dev:matrix.local", "roomID": "!wAlice:matrix.local", "message": "",
      "exposedPorts": [ { "port": 3000, "domain": "alice-dev-3000.local.agentteams.io" } ],
      "team": "alpha-team", "role": "team_leader",
      "skills": ["coding-cli", "web-research"],
      "agents": "# AGENTS\n- 先读 MEMORY.md 再开工\n- 提交前跑一遍单测",
      "mcpServers": [
        { "name": "github", "url": "https://mcp.example.com/github/sse", "transport": "sse" },
        { "name": "ctx7", "url": "http://mcp", "transport": "http" }
      ],
      "version": "1.4.1",
      "stateStartedAt": "@now-2h", "lastActivityAt": "@now-1m",
      "lastTaskSummary": "重构登录页表单校验",
      "agentStatus": "running", "runningTaskCount": 1, "lastRunAt": "@now-4m", "lastFinishAt": "@now-40m",
      "llmMaxRetries": "5",
      "env": { "HTTP_PROXY": "http://proxy.internal:3128", "FEATURE_FLAG": "on" }, "envEditable": true
    },
    {
      "name": "bob-qa", "phase": "Ready", "state": "Running", "containerManaged": true,
      "model": "qwen3-max", "modelProvider": "apig-team", "runtime": "openclaw",
      "image": "agentteams/openclaw-worker:1.4.1", "containerState": "running",
      "matrixUserID": "@bob-qa:matrix.local", "roomID": "!wBob:matrix.local", "message": "",
      "team": "alpha-team", "role": "worker",
      "skills": [], "agents": "", "mcpServers": [], "version": "1.4.1",
      "stateStartedAt": "@now-5h", "lastActivityAt": "@now-3m",
      "lastTaskSummary": "回归测试登录流程",
      "agentStatus": "idle", "runningTaskCount": 0, "lastRunAt": "@now-12m", "lastFinishAt": "@now-3m",
      "env": {}, "envEditable": true
    },
    {
      "name": "carol-ops", "phase": "Sleeping", "state": "Sleeping", "containerManaged": true,
      "model": "qwen3-coder-plus", "runtime": "qwenpaw",
      "image": "agentteams/qwenpaw-worker:1.4.1", "containerState": "exited",
      "matrixUserID": "@carol-ops:matrix.local", "roomID": "!wCarol:matrix.local", "message": "",
      "team": "alpha-team", "role": "worker",
      "skills": ["coding-cli"], "agents": "", "mcpServers": [], "version": "1.4.1",
      "stateStartedAt": "@now-6h", "lastActivityAt": "@now-6h",
      "lastTaskSummary": "巡检告警规则",
      "agentStatus": "idle", "runningTaskCount": 0, "lastRunAt": "@now-7h", "lastFinishAt": "@now-6h",
      "env": {}, "envEditable": true
    },
    {
      "name": "dave-lead", "phase": "Running", "state": "Running", "containerManaged": true,
      "model": "qwen3-max", "runtime": "hermes",
      "image": "agentteams/hermes-worker:1.4.1", "containerState": "running",
      "matrixUserID": "@dave-lead:matrix.local", "roomID": "!wDave:matrix.local", "message": "",
      "team": "beta-team", "role": "team_leader",
      "skills": [], "agents": "", "mcpServers": [], "version": "1.4.1",
      "stateStartedAt": "@now-1d", "lastActivityAt": "@now-2h",
      "agentStatus": "disabled", "runningTaskCount": 0,
      "env": {}, "envEditable": true
    },
    {
      "name": "erin-fail", "phase": "Failed", "state": "Running", "containerManaged": true,
      "model": "qwen3-max", "runtime": "openclaw",
      "image": "agentteams/openclaw-worker:9.9.9", "containerState": "dead",
      "matrixUserID": "@erin-fail:matrix.local", "roomID": "!wErin:matrix.local",
      "message": "ImagePullBackOff: 拉取镜像 agentteams/openclaw-worker:9.9.9 失败\nmanifest unknown: manifest tagged by \"9.9.9\" is not found\n已重试 5 次",
      "team": "beta-team", "role": "worker",
      "skills": [], "agents": "", "mcpServers": [], "version": "",
      "stateStartedAt": "@now-25m", "lastActivityAt": "@now-3h",
      "agentStatus": "idle", "runningTaskCount": 0,
      "env": {}, "envEditable": true
    },
    {
      "name": "frank-old", "phase": "Stopped", "state": "Stopped", "containerManaged": false,
      "model": "qwen-plus", "runtime": "copaw",
      "image": "agentteams/copaw-worker:1.2.0", "containerState": "",
      "matrixUserID": "@frank-old:matrix.local", "roomID": "!wFrank:matrix.local", "message": "",
      "team": "", "role": "",
      "skills": [], "agents": "", "mcpServers": [], "version": "1.2.0",
      "envEditable": false
    },
    {
      "name": "gina-new", "phase": "Pending", "state": "Running", "containerManaged": true,
      "model": "deepseek-chat", "runtime": "deepseek-harness",
      "image": "agentteams/deepseek-harness-worker:1.4.1", "containerState": "created",
      "matrixUserID": "@gina-new:matrix.local", "roomID": "", "message": "",
      "team": "", "role": "",
      "skills": [], "agents": "", "mcpServers": [], "version": "1.4.1",
      "stateStartedAt": "@now-30s",
      "env": {}, "envEditable": true
    },
    {
      "name": "henry-upd", "phase": "Updating", "state": "Running", "containerManaged": true,
      "model": "qwen3-coder-plus", "runtime": "qwenpaw",
      "image": "agentteams/qwenpaw-worker:1.4.2-rc1", "containerState": "restarting",
      "matrixUserID": "@henry-upd:matrix.local", "roomID": "!wHenry:matrix.local",
      "message": "pulling image agentteams/qwenpaw-worker:1.4.2-rc1 (layer 3/7)",
      "team": "gamma-team", "role": "team_leader",
      "skills": [], "agents": "", "mcpServers": [], "version": "1.4.1",
      "stateStartedAt": "@now-90s", "lastActivityAt": "@now-10m",
      "agentStatus": "idle", "runningTaskCount": 0, "lastFinishAt": "@now-2h",
      "env": {}, "envEditable": true
    }
  ],
  "total": 8,
  "_souls": {
    "alice-dev": "# LEAD SOUL (seed)\n你是 alpha-team 的负责人，负责拆解任务并验收。",
    "bob-qa": "",
    "carol-ops": "# OPS SOUL\n负责巡检与告警。",
    "dave-lead": "# LEAD SOUL\nbeta-team 负责人。",
    "erin-fail": "", "frank-old": "", "gina-new": "", "henry-upd": ""
  },
  "_soulBackups": {
    "alice-dev": { "soul": "old soul", "at": "@now-1d" }
  }
}
```

要点：
- `frank-old` 模拟旧 Controller 行：不带 `agentStatus`/`runningTaskCount`/`stateStartedAt` 等 vNext 字段、不带 `env`、`envEditable:false`、`containerManaged:false`、`containerState` 为空串。
- `bob-qa` 的 `lastFinishAt` 在 10 分钟内 → 会话态 `done`；`alice-dev` → `running`；`dave-lead` 的 `agentStatus:'disabled'`。
- `gina-new` 的 `roomID` 为空串 → 聊天按钮禁用、不请求 `loops/status`。
- `_souls` 供 Millforge preflight / inject 使用（9.4）：`alice-dev` 非空 → `differs`，`bob-qa` 为空 → `empty`；`_soulBackups` 让 `POST /millforge/rollback {"worker":"alice-dev"}` 一开始就可用，其余 Worker 回滚 → 404。
- 镜像名均为自拟。

### 11.4 Teams（3 个）

`GET /teams` 的响应。`readyWorkers` / `totalWorkers` / `leaderReady` / `phase` / `workerExposedPorts` 是派生值（12.3），这里写出的是按 11.3 算出来的初值。

```json
[
  {
    "name": "alpha-team", "teamName": "Alpha 研发组", "phase": "Active",
    "description": "前端与后端交付小队",
    "admin": { "name": "zhang-admin" }, "humanMembers": ["li-member"],
    "leaderName": "alice-dev", "leaderHeartbeat": { "enabled": true, "every": "10m" },
    "workerIdleTimeout": "720m",
    "teamRoomID": "!tAlpha:matrix.local", "leaderDMRoomID": "!dmAlpha:matrix.local",
    "leaderReady": true, "readyWorkers": 2, "totalWorkers": 3, "message": "",
    "peerMentions": true,
    "workerNames": ["bob-qa", "carol-ops"],
    "workerExposedPorts": { "alice-dev": [ { "port": 3000, "domain": "alice-dev-3000.local.agentteams.io" } ] },
    "heartbeatEvery": "10m", "subagentModel": "qwen3-max", "llmMaxConcurrent": "8"
  },
  {
    "name": "beta-team", "teamName": "Beta 运维组", "phase": "Degraded",
    "description": "",
    "admin": null, "humanMembers": [],
    "leaderName": "dave-lead", "leaderHeartbeat": null,
    "workerIdleTimeout": "30m",
    "teamRoomID": "!tBeta:matrix.local", "leaderDMRoomID": "!dmBeta:matrix.local",
    "leaderReady": true, "readyWorkers": 1, "totalWorkers": 2,
    "message": "worker erin-fail is not ready: ImagePullBackOff",
    "peerMentions": false,
    "workerNames": ["erin-fail"],
    "workerExposedPorts": {}
  },
  {
    "name": "gamma-team", "teamName": "Gamma 实验组", "phase": "Failed",
    "description": "只有负责人的实验团队",
    "admin": null, "humanMembers": [],
    "leaderName": "henry-upd", "leaderHeartbeat": null,
    "workerIdleTimeout": "720m",
    "teamRoomID": "", "leaderDMRoomID": "",
    "leaderReady": false, "readyWorkers": 0, "totalWorkers": 1,
    "message": "leader henry-upd is not ready",
    "workerNames": [],
    "workerExposedPorts": {}
  }
]
```

要点：
- `alpha-team`：带 `admin`、`humanMembers`、`leaderHeartbeat`、`heartbeatEvery`、`subagentModel`、一个 LLM 调优字段；3 成员 2 就绪（`carol-ops` 休眠）→ 就绪率 67%。
- `beta-team`：`admin:null`、`peerMentions:false`、不带 `heartbeatEvery`/`subagentModel`（旧控制器投影）、`description` 为空串（可验证「描述未生效」提示）。
- `gamma-team`：不带 `peerMentions`（缺省 = true）、`workerNames:[]`（走 `worker.team === team.name` 回退）、两个房间 ID 为空串。
- `Pending` 由 `POST /teams` 动态产生（12.2）。
- 团队 `phase` 的真实推导规则「未确定」；mock 规则见 12.3，上面三个初值与该规则一致。

### 11.5 Humans（5 个）

`GET /humans` 的响应（列表不带 `initialPassword`）：

```json
[
  {
    "name": "admin", "displayName": "System Admin", "phase": "Active", "permissionLevel": 1,
    "matrixUserID": "@admin:matrix.local", "rooms": [], "message": "", "systemAdmin": true
  },
  {
    "name": "zhang-admin", "displayName": "张管理", "phase": "Active", "permissionLevel": 1,
    "matrixUserID": "@zhang-admin:matrix.local", "initialPassword": "",
    "rooms": ["!tAlpha:matrix.local", "!dmAlpha:matrix.local"], "message": "",
    "accessibleTeams": [], "accessibleWorkers": [], "email": "zhang@example.test"
  },
  {
    "name": "li-member", "displayName": "李成员", "phase": "Active", "permissionLevel": 2,
    "matrixUserID": "@li-member:matrix.local", "initialPassword": "",
    "rooms": ["!tAlpha:matrix.local"], "message": "",
    "accessibleTeams": ["alpha-team"], "accessibleWorkers": ["gina-new"],
    "email": "li@example.test", "note": "alpha-team 业务对接人"
  },
  {
    "name": "wang-viewer", "displayName": "王观察", "phase": "Pending", "permissionLevel": 3,
    "matrixUserID": "@wang-viewer:matrix.local", "initialPassword": "",
    "rooms": [], "message": "",
    "accessibleTeams": [], "accessibleWorkers": ["bob-qa"]
  },
  {
    "name": "zhao-legacy", "displayName": "赵旧版", "phase": "Failed",
    "matrixUserID": "@zhao-legacy:matrix.local", "initialPassword": "",
    "rooms": [], "message": "matrix account provisioning failed: M_USER_IN_USE"
  }
]
```

`GET /humans/[name]` 在列表行之上叠加的字段（`_humanDetailExtras`，按名字合并；未列出的人只多一个 `initialPassword`）：

```json
{
  "zhang-admin": { "initialPassword": "Zh4ng-Init-0001" },
  "li-member": {
    "initialPassword": "L1-Init-7f3a9c",
    "modelAccess": {
      "scopes": [
        {
          "role": "",
          "main": { "entries": [ { "provider": "higress", "model": "gpt-5" } ] },
          "spawn": { "entries": [ { "provider": "higress", "model": "gpt-5-mini" } ] },
          "codingCli": [ { "cli": "qwen-code", "inherit": true } ]
        },
        { "role": "team_leader", "table": "shared-grants" }
      ]
    },
    "workspaceAccess": {
      "grants": [ { "team": "alpha-team", "paths": ["files/shared/**"], "mode": "read" } ],
      "restrictions": [ { "team": "beta-team", "paths": ["files/private/**"], "mode": "none" } ]
    }
  },
  "wang-viewer": { "initialPassword": "W4ng-Init-22b1" },
  "zhao-legacy": { "initialPassword": "" },
  "admin": { "initialPassword": "" }
}
```

要点：
- `admin` 行 `systemAdmin:true`：humans-section 过滤掉它，但 `cluster-status.totalHumans` 按 5 计（是否计入「未确定」，10.1）。
- CR 等级 1/2/3 各一，`zhao-legacy` 不带 `permissionLevel`（显示为 2），同时覆盖 `phase:'Failed'` + 非空 `message`；`wang-viewer` 覆盖 `Pending`。
- `zhao-legacy`、`admin` 的 `initialPassword` 为空 → 详情不渲染密码块。
- `li-member` 是文件区 / 回收站 / 配额 / 同步的主测对象（11.10）。

### 11.6 Managers（2 个）

`GET /managers` 的响应：

```json
[
  {
    "name": "default", "phase": "Running", "state": "Running",
    "model": "qwen3-max", "modelProvider": "apig-team", "runtime": "qwenpaw",
    "image": "agentteams/manager:1.4.1",
    "matrixUserID": "@manager:matrix.local", "roomID": "!mDefault:matrix.local",
    "leaderDMRoomID": "!mDefaultDM:matrix.local",
    "version": "1.4.1", "message": "ready", "welcomeSent": true
  },
  {
    "name": "legacy-mgr", "phase": "Failed", "state": "Stopped",
    "model": "", "runtime": "copaw",
    "image": "agentteams/manager-copaw:1.2.0",
    "matrixUserID": "@manager-legacy-mgr:matrix.local", "roomID": "",
    "version": "1.2.0", "message": "container exited with code 137", "welcomeSent": false
  }
]
```

`GET /managers/[name]` 的回显字段（`_managerSpec`）：`default` 叠加下面的对象；`legacy-mgr` 不叠加任何字段（详情 = 列表行），且对它的 PUT 不保存 `env`。

```json
{
  "default": {
    "soul": "你是 AgentTeams 的 Manager，负责把人类的需求派发给合适的团队。",
    "agents": "# AGENTS\n- 每 15 分钟巡检一次空闲 Worker",
    "skills": ["team-dispatch"],
    "mcpServers": [ { "name": "ctx7", "url": "http://mcp", "transport": "http" } ],
    "env": { "A": "1" },
    "config": { "heartbeatInterval": "15m", "workerIdleTimeout": "720m", "notifyChannel": "admin-dm" }
  }
}
```

要点：
- `default`：容器名 `agentteams-manager`（日志）、`model-status` → `{"configured":true,"model":"qwen3-max"}`。
- `legacy-mgr`：`runtime:'copaw'` →「升级」按钮；`model:''` → `model-status.configured=false` → 聊天横幅「配置模型」；`phase:'Failed'`；无回显字段 →「Controller 未回显」；`GET plugins` → 404 →「控制器不支持」；`GET logs` → 404 →「该 Manager 暂无容器日志」。
- `Pending` 由 `POST /managers` 与 `POST restart` 动态产生。`matrixUserID` 的命名规则为自拟。

### 11.7 Worker 配置面

按 runtime 的可用性总表（「—」表示 mock 按该行返回的错误）：

| Worker | runtime | runtime-config / loops / tools | member-config | surface |
|---|---|---|---|---|
| alice-dev、carol-ops、henry-upd | qwenpaw | 有（下） | 409 `runtime_unknown` | 404（UI 不请求） |
| bob-qa、erin-fail | openclaw | 400（4.1 / 4.5） | 有（下） | openclaw |
| dave-lead | hermes | 400 | 有（下） | hermes |
| gina-new | deepseek-harness | 400 | 409 `runtime_unknown` | 404 `unknown runtime` |
| frank-old | copaw | 400 | 409 `runtime_unknown` | 404 `unknown runtime` |

**runtime-config**：三个 qwenpaw Worker 各持一份 4.1 夹具文档的独立副本，初始 `ETag: "rev-1"`（每个 Worker 独立计数）。

**member-config**（`_memberConfig`，键 = Worker 名）：

```json
{
  "bob-qa": {
    "runtime": "openclaw", "rev": "rev-1",
    "values": {
      "gateway": { "port": 8080, "token": "***" },
      "models": { "default": "gpt", "retry_max": 3 },
      "mcp": { "enabled": false },
      "tools": { "profile": "standard", "deny": ["browser"] },
      "skills": { "autoload": true },
      "channels": { "telegram": { "enabled": false, "allow_from": [] } },
      "security": { "approval": "smart" }
    },
    "applied": "applied", "pendingRestart": []
  },
  "erin-fail": {
    "runtime": "openclaw", "rev": "rev-1",
    "values": {
      "gateway": { "port": 9090, "token": "***" },
      "models": { "default": "gpt", "retry_max": 3 },
      "mcp": { "enabled": true },
      "tools": { "profile": "minimal", "deny": [] },
      "skills": { "autoload": false },
      "channels": { "telegram": { "enabled": true, "allow_from": ["@ops"] } },
      "security": { "approval": "manual" }
    },
    "applied": "pending", "pendingRestart": ["gateway.port", "channels.telegram.enabled"]
  },
  "dave-lead": {
    "runtime": "hermes", "rev": "rev-1",
    "values": {
      "model": { "default": "qwen3-max", "provider": "higress" },
      "mcp_servers": { "enabled": true },
      "toolsets": { "enabled": ["terminal", "file", "web"] },
      "terminal": { "timeout": 120 },
      "skills": { "auto_load": true },
      "messaging": { "matrix": { "enabled": true } },
      "approvals": { "mode": "smart" }
    },
    "applied": "applied", "pendingRestart": []
  }
}
```

`erin-fail` 覆盖「待重启生效」横幅（`applied:'pending'` + 非空 `pendingRestart`）；对它调用 `runtime-config/restart` 后应清空。

**surface**（`_surfaces`，键 = runtime）。openclaw 的 `gateway` / `models` / `mcp` 三个 face 来自夹具，其余 face 与 hermes 全部字段为自拟（只为让六个桶都有内容，并用原始类型 `int`/`bool`/`string-list`/`enum` 触发 `normalizeSurface`）：

```json
{
  "openclaw": {
    "runtime": "openclaw", "runtimeVersion": "1.4.1", "surfaceVersion": "1",
    "faces": [
      { "id": "gateway", "label": "Gateway", "fields": [
        { "key": "gateway.port", "type": "number", "applies": "restart", "label": "Gateway port" },
        { "key": "gateway.token", "type": "secret", "applies": "hot", "sensitive": true, "label": "Gateway token" } ] },
      { "id": "models", "label": "Models", "fields": [
        { "key": "models.default", "type": "string", "applies": "hot", "label": "Default model" },
        { "key": "models.retry_max", "type": "number", "applies": "hot", "label": "Retry max" } ] },
      { "id": "mcp", "label": "MCP", "fields": [
        { "key": "mcp.enabled", "type": "boolean", "applies": "hot", "label": "MCP enabled" } ] },
      { "id": "tools", "label": "Tools", "fields": [
        { "key": "tools.profile", "type": "enum", "enum": ["minimal", "standard", "full"], "applies": "next-turn", "label": "Tool profile" },
        { "key": "tools.deny", "type": "string-list", "applies": "next-turn", "label": "Denied tools" } ] },
      { "id": "skills-plugins", "label": "Skills & Plugins", "fields": [
        { "key": "skills.autoload", "type": "bool", "applies": "restart", "label": "Autoload skills" } ] },
      { "id": "channels", "label": "Channels", "fields": [
        { "key": "channels.*.enabled", "type": "boolean", "applies": "restart", "label": "Enabled" },
        { "key": "channels.*.allow_from", "type": "array", "applies": "hot", "label": "Allow from" } ] },
      { "id": "security", "label": "Security", "fields": [
        { "key": "security.approval", "type": "enum", "enum": ["manual", "smart", "off"], "applies": "hot", "label": "Approval mode" } ] }
    ]
  },
  "hermes": {
    "runtime": "hermes", "runtimeVersion": "1.4.1", "surfaceVersion": "1",
    "faces": [
      { "id": "model", "label": "Model", "fields": [
        { "key": "model.default", "type": "string", "applies": "next-turn", "label": "Default model" },
        { "key": "model.provider", "type": "enum", "enum": ["higress", "openai-compatible"], "applies": "restart", "label": "Provider" } ] },
      { "id": "mcp_servers", "label": "MCP Servers", "fields": [
        { "key": "mcp_servers.enabled", "type": "bool", "applies": "hot", "label": "Enabled" } ] },
      { "id": "toolsets", "label": "Toolsets", "fields": [
        { "key": "toolsets.enabled", "type": "string-list", "applies": "next-turn", "label": "Enabled toolsets" } ] },
      { "id": "terminal", "label": "Terminal", "fields": [
        { "key": "terminal.timeout", "type": "int", "unit": "s", "applies": "hot", "advanced": true, "label": "Command timeout" } ] },
      { "id": "skills", "label": "Skills", "fields": [
        { "key": "skills.auto_load", "type": "bool", "applies": "restart", "label": "Auto load" } ] },
      { "id": "messaging", "label": "Messaging", "fields": [
        { "key": "messaging.matrix.enabled", "type": "bool", "applies": "restart", "label": "Matrix enabled" } ] },
      { "id": "approvals", "label": "Approvals", "fields": [
        { "key": "approvals.mode", "type": "enum", "enum": ["manual", "smart", "off"], "applies": "hot", "label": "Approval mode" } ] }
    ]
  }
}
```

`unknown_field` 校验要按通配匹配：patch 叶子路径 `channels.telegram.enabled` 与字段 key `channels.*.enabled` 视为已声明。

**tools**（三个 qwenpaw Worker 各一份副本；省略 `icon`，客户端不读）：

```json
{
  "tools": [
    { "name": "execute_shell_command", "enabled": true, "description": "Execute a shell command in the worker workspace", "asyncExecution": false, "requiresConfig": false },
    { "name": "read_file", "enabled": true, "description": "Read a file from the workspace", "asyncExecution": false, "requiresConfig": false },
    { "name": "write_file", "enabled": true, "description": "Write a file to the workspace", "asyncExecution": false, "requiresConfig": false },
    { "name": "web_search", "enabled": false, "description": "Search the web", "asyncExecution": false, "requiresConfig": true },
    { "name": "spawn_subagent", "enabled": true, "description": "Spawn a sub-agent for a delegated task", "asyncExecution": true, "requiresConfig": false },
    { "name": "browser", "enabled": false, "description": "Drive a headless browser", "asyncExecution": false, "requiresConfig": false }
  ],
  "total": 6
}
```

**loops**（内置目录为自拟，真实目录「未确定」；`_loopCustoms` 仅 `alice-dev` 非空）：

```json
{
  "_loopModes": [
    { "id": "goal", "name": "Goal", "slash_command": "goal", "description": "目标驱动循环", "source": "builtin" },
    { "id": "mission", "name": "Mission", "slash_command": "mission", "description": "多故事任务循环", "source": "builtin" }
  ],
  "_loopCustoms": {
    "alice-dev": [
      { "id": "mode-a", "name": "模式 A", "slash_command": "mode-a", "enabled": true,
        "gates": [ { "id": "g1", "type": "iteration", "enabled": true, "params": { "max_iterations": 40 } } ] }
    ],
    "carol-ops": [],
    "henry-upd": []
  },
  "_loopStatus": {
    "alice-dev": { "state": "idle", "mode": { "name": "goal" } },
    "carol-ops": { "state": "idle" },
    "henry-upd": { "state": "idle" }
  }
}
```

`GET /workers/[name]/loops` 对 qwenpaw Worker 返回 `_loopModes` 加上该 Worker 的 customs（`source:"custom"`，自拟）；非 qwenpaw → `loops`、`loops/custom` 400，`loops/status` 404。

**coding-cli**（`_codingCli`；未列出的 Worker = 三个 CLI 均未安装、settings 均 `exists:false`）：

```json
{
  "alice-dev": {
    "probe": { "clis": [
      { "id": "qwen-code", "installed": true, "version": "0.25.0", "auth_configured": true },
      { "id": "opencode", "installed": false, "auth_configured": false },
      { "id": "qoder", "installed": true, "version": "1.2.3", "auth_configured": true } ] },
    "settings": {
      "qwen-code": { "cli": "qwen-code", "path": "/root/.qwen/settings.json", "exists": true,
        "settings": { "model": { "name": "qwen3-coder-plus" }, "voiceModel": "",
                      "security": { "auth": { "apiKey": { "redacted": true, "has_value": true } } } } },
      "opencode": { "cli": "opencode", "path": "/root/.config/opencode/opencode.json", "exists": false, "settings": {} },
      "qoder": { "cli": "qoder", "path": "/root/.qoder/settings.json", "exists": true,
        "settings": { "model": { "name": "qwen3-coder" },
                      "security": { "auth": { "apiKey": { "redacted": true, "has_value": true } } } } }
    }
  },
  "bob-qa": {
    "probe": {
      "qwen-code": { "cli": "qwen-code", "installed": false },
      "opencode": { "cli": "opencode", "installed": false },
      "qoder": { "cli": "qoder", "installed": true, "version": "1.1.71", "auth": { "configured": true, "method": "env" } }
    },
    "settings": {
      "qoder": { "cli": "qoder", "path": "/root/.qoder/settings.json", "exists": true, "settings": { "model": "qwen3-coder" } }
    }
  }
}
```

`alice-dev` 用夹具 A 的形状、`bob-qa` 用夹具 B（真实 Controller 形状，且 `settings.model` 为字符串形态），两种 `normalizeProbe` 分支都覆盖。`path` 中 qwen-code / opencode 的路径为自拟。安装默认版本（自拟）：qwen-code `0.25.0`、opencode `0.9.0`、qoder `1.2.3`；`version:"0.0.0-fail"` → 任务 `failed`。`frank-old`（无容器）可选返回 404 以覆盖「编码 CLI 管理暂不可用」。

### 11.8 Worker 运行面

非 qwenpaw Worker 上各端点的返回是 mock 的选择（真实行为取决于 Controller / Worker 运行时，「未确定」），目的是让对应的降级分支都能出现：

| 端点 | qwenpaw 运行中（alice-dev） | qwenpaw 未就绪（carol-ops 休眠 / henry-upd 更新中） | 非 qwenpaw |
|---|---|---|---|
| channels（三个加载请求） | 200（下） | 200（同一份副本） | 404 `{"detail":"not found"}` →「未提供频道端点」横幅 |
| chats | 200，2 条 | 200 `[]` | 404 `{"detail":"Not Found"}` → 琥珀提示 |
| checkpoints | 200 | 502 `{"error":"worker not running"}` | 404 |
| mcp（自注册） | 200，2 项 | 200，`items:[]` | 400 → `unsupported` |
| approval | AUTO | carol-ops `STRICT`、henry-upd `SMART` | 404 `{"error":"审批端点不可用"}` → 区块隐藏 |
| plugins | 200（下） | carol-ops 200；henry-upd 200 `[]` | 404 →「该 Worker 未提供插件信息。」 |
| gateway-probe | `{"success":true,"message":"verified"}` | 502 `{"error":"probe failed: worker not running"}` | 按 phase：运行中成功，否则 502 |
| workspace-files | 200（下） | 200（只有 `MEMORY.md`） | bob-qa / dave-lead / erin-fail 200（只有 `MEMORY.md`）；gina-new 404「未找到工作区目录（容器 agentteams-worker-gina-new 可能仍在启动中）」；frank-old 404「容器 agentteams-worker-frank-old 不存在」 |

**channels**（qwenpaw Worker 各一份副本）：

```json
{
  "types": ["console", "matrix", "qq", "feishu", "dingtalk"],
  "schemas": {
    "qq": { "label": "QQ", "description": "", "plugin_id": "qq", "config_fields": [
      { "name": "enabled", "label": "启用", "type": "switch" },
      { "name": "app_id", "label": "App ID", "type": "text", "required": true },
      { "name": "client_secret", "label": "Client Secret", "type": "password" } ] },
    "matrix": { "label": "Matrix", "description": "", "plugin_id": "matrix", "config_fields": [
      { "name": "enabled", "label": "启用", "type": "switch" } ] }
  },
  "channels": {
    "console": { "enabled": true, "isBuiltin": true },
    "matrix": { "enabled": true, "isBuiltin": true },
    "qq": { "enabled": true, "app_id": "123", "client_secret": "s3cret" },
    "feishu": { "enabled": false, "app_id": "", "app_secret": "", "domain": "feishu" },
    "dingtalk": { "enabled": false, "client_id": "cid1", "client_secret": "cs", "isBuiltin": true }
  },
  "_healthOverride": {
    "qq": { "channel": "qq", "status": "unhealthy", "detail": "websocket closed: 4004 invalid token" }
  }
}
```

- `schemas` 只给 `qq` / `matrix`，其余三个频道走客户端内置字段模板（5.1）。
- health：`_healthOverride` 命中则返回它；否则 `enabled` → `healthy`，未启用 → `disabled`。对 `qq` 执行 PUT 或 restart 后清除 override（→ `healthy`）。
- `feishu`、`dingtalk`、`qq` 属于 `QR_CHANNELS`，可走扫码流程；mock 的 `credentials`：`{"app_id":"newid"}`（夹具）。
- conflict-check：`alice-dev` 与 `carol-ops` 的 `qq` 初值同为 `app_id:"123"`；在 `carol-ops` 上启用并保存 `qq` → `{"conflict":true,"agents":[{"agent_id":"alice-dev","agent_name":"alice-dev"}]}`（判定规则见 5.1；`agent_id` 取值为自拟）。

**chats**（`alice-dev`）：

```json
{
  "list": [
    { "id": "c1", "name": "matrix:!wAlice:matrix.local", "session_id": "matrix:!wAlice:matrix.local",
      "channel": "matrix", "created_at": "@now-2h", "updated_at": "@now-1m", "pinned": false, "archived": false },
    { "id": "sub-7f3a", "name": "子任务：补充表单单测", "session_id": "sub-7f3a", "channel": "matrix",
      "source": "spawn", "parent_session_id": "matrix:!wAlice:matrix.local",
      "created_at": "@now-30m", "updated_at": "@now-5m", "pinned": false, "archived": false }
  ],
  "detail": {
    "c1": {
      "messages": [
        { "id": "m1", "role": "user", "content": [ { "type": "text", "text": "把登录页的表单校验重构一下" } ] },
        { "id": "m2", "role": "assistant", "content": [
          { "type": "text", "text": "正在重构，先跑一遍现有测试…" },
          { "type": "tool_call", "name": "execute_shell_command" } ] }
      ],
      "status": "running"
    },
    "sub-7f3a": {
      "messages": [
        { "id": "m1", "role": "user", "content": [ { "type": "text", "text": "为 LoginForm 补充校验单测" } ] },
        { "id": "m2", "role": "assistant", "content": [ { "type": "text", "text": "已新增 6 条用例，全部通过。" } ] }
      ],
      "status": "idle"
    }
  }
}
```

`chats/c1/status` → `{"status":"running"}`（与 `alice-dev.agentStatus` 一致；Worker 休眠后变 `idle`），`chats/sub-7f3a/status` → `{"status":"idle"}`；未知 `chatId` → 404 `{"detail":"Chat not found: <id>"}`。

**checkpoints**（`alice-dev`；`snapshot` / `safety` 两个 `kind` 字面量是按 `summary` 键推测的，「未确定」）：

```json
{
  "status": { "auto_enabled": true, "has_checkpoints": true, "workspace_dir": "/root/.qwenpaw/workspace" },
  "graph": {
    "nodes": [
      { "ref": "r3", "kind": "auto", "name": "auto-3", "subject": "重构登录页表单校验", "timestamp_ms": "@now-4m:ms", "is_head": true },
      { "ref": "r2", "kind": "snapshot", "name": "before-refactor", "subject": "重构前手动快照", "timestamp_ms": "@now-1h:ms", "is_head": false },
      { "ref": "r1", "kind": "safety", "name": "safety-1", "subject": "危险命令前自动保护", "timestamp_ms": "@now-2h:ms", "is_head": false }
    ],
    "summary": { "total": 3, "auto": 1, "snapshots": 1, "safety": 1, "heads": 1 }
  }
}
```

**MCP 自注册**（`alice-dev`；与声明的 `github`、`ctx7` 合并后三种行都有：`github` 两者皆有、`ctx7` 仅声明、`teamharness` 仅自注册）：

```json
{
  "available": true, "worker": "alice-dev",
  "items": [
    { "name": "github", "displayName": "GitHub", "enabled": true, "transport": "sse",
      "url": "https://mcp.example.com/github/sse", "headerKeys": ["Authorization"] },
    { "name": "teamharness", "displayName": "Team Harness", "enabled": true, "transport": "stdio",
      "command": "~/bin/mcp-server", "args": ["~/data"], "envKeys": ["AGENTTEAMS_WORKER_MATRIX_TOKEN"] }
  ]
}
```

**workspace files**（`_workspace`，键 = Worker 名 → 路径 → 内容；未列出的可用 Worker 只有 `MEMORY.md`）：

```json
{
  "alice-dev": {
    "MEMORY.md": "# 总索引\n- memory/a.md 登录页约定\n- memory/b.md 发布流程\n",
    "agent.json": "{\"name\":\"alice-dev\",\"runtime\":\"qwenpaw\"}",
    "memory/a.md": "# 登录页约定\n表单校验统一用 zod。\n",
    "memory/b.md": "# 发布流程\n周四发版，先灰度 10%。\n",
    "digest/2026-11-29.md": "# 2026-11-29 摘要\n完成表单拆分，遗留 2 个单测。\n",
    "notes.txt": "todo: 清理旧的校验工具函数\n",
    "credentials/minio.json": "{\"accessKey\":\"SHOULD-NEVER-BE-LISTED\"}"
  },
  "bob-qa": { "MEMORY.md": "# QA 记忆\n" }
}
```

`credentials/minio.json` 命中敏感模式：tree 不列出、file-content → 400「敏感文件不可读取」。`alice-dev` 根目录 tree 只返回一层：目录 `memory`、`digest` 与根文件 `MEMORY.md`、`agent.json`、`notes.txt`（`credentials` 目录不列出）；三种 `preview_kind`（`markdown` / `binary` / `text`）都有。`etag` 初值为空串，PUT 后递增（`e1`、`e2`…）。

**MinIO files**（`_objects`，全局对象表，键 = 完整 key；内容按需生成）：

```json
{
  "alice-dev/AGENTS.md": { "size": 120, "contentType": "text/markdown", "lastModified": "@now-2d" },
  "alice-dev/SOUL.md": { "size": 86, "contentType": "text/markdown", "lastModified": "@now-1d" },
  "alice-dev/logs/2026-11-30.log": { "size": 4096, "contentType": "text/plain", "lastModified": "@now-10m" },
  "alice-dev/output/report.html": { "size": 2310, "contentType": "text/html", "lastModified": "@now-40m" },
  "alice-dev/output/diagram.png": { "size": 18220, "contentType": "image/png", "lastModified": "@now-40m" },
  "bob-qa/AGENTS.md": { "size": 64, "contentType": "text/markdown", "lastModified": "@now-5h" },
  "teams/alpha-team/readme.md": { "size": 12, "contentType": "text/markdown", "lastModified": "@now-3d" },
  "teams/alpha-team/shared/plan.md": { "size": 640, "contentType": "text/markdown", "lastModified": "@now-1h" },
  "teams/alpha-team/shared/tasks/t-1001/spec.md": { "size": 300, "contentType": "text/markdown", "lastModified": "@now-2h" }
}
```

其他 Worker / Team 的目录为空（→「该目录为空」）。

**磁盘技能**（`_diskSkills`）与 **插件**（`_plugins`）：

```json
{
  "_diskSkills": {
    "alice-dev": ["coding-cli"],
    "carol-ops": ["coding-cli"]
  },
  "_plugins": {
    "alice-dev": [
      { "id": "teamharness", "name": "Team Harness", "version": "0.1.0", "enabled": true, "loaded": true, "plugin_type": "module" },
      { "id": "up-to-date-mod", "version": "1.0.0", "enabled": true, "loaded": true },
      { "id": "inconsistent-mod", "version": "0.1.0", "enabled": true, "loaded": true },
      { "id": "qwen-code-bridge", "version": "0.2.0", "enabled": true, "loaded": true },
      { "id": "legacy-local-mod", "version": "0.0.9", "enabled": true, "loaded": false }
    ],
    "carol-ops": [
      { "id": "teamharness", "version": "0.1.0", "enabled": true, "loaded": true },
      { "id": "up-to-date-mod", "version": "1.0.0", "enabled": true, "loaded": true },
      { "id": "inconsistent-mod", "version": "0.2.0", "enabled": true, "loaded": true }
    ],
    "henry-upd": []
  }
}
```

- `alice-dev` 声明了 `["coding-cli","web-research"]` 而磁盘只有 `coding-cli` → 技能同步流程（`workers-section.tsx` 的 `syncWorkerSkills`：列磁盘技能 → 对缺失项下载技能包 → `POST skills?restart=false` → `GET` + `PUT /workers/[name]` → `POST restart`）会补传 `web-research`；未列出的 Worker 磁盘技能为 `[]`。
- `qwen-code-bridge` 0.2.0 低于索引的 0.3.0（11.12）→ 桥接卡「可更新」；`legacy-local-mod` 不在索引 →「索引外的已安装模块（只读）」。`plugin_type` 取值为自拟。

### 11.9 Team 子资源

**attention**（`_attention["alpha-team"]`，全量条目；其余团队为空）。按 `status` 过滤后的 `count`：缺省 / `open` → 2，`overdue` → 1，`resolved` → 1，`all` → 3（`overdue` 由 `timeoutAt < now && !resolved` 实时算）。

```json
[
  {
    "taskId": "t1", "eventId": "$evt-1", "teamId": "alpha-team", "projectId": "p1", "kind": "approval",
    "question": "是否允许部署到生产？",
    "options": [ { "id": "yes", "label": "允许", "description": "" }, { "id": "no", "label": "拒绝", "description": "" } ],
    "requestedAt": "@now-50m", "timeoutAt": "@now-20m", "overdue": true, "resolved": false,
    "resolvedVia": null, "resolvedBy": null, "resolvedAt": null, "resolution": null,
    "freeform": false, "notified": null,
    "roomId": "!task-t1:matrix.local", "url": "/projects/p1/tasks/t1"
  },
  {
    "taskId": "t2", "eventId": null, "teamId": "alpha-team", "projectId": "p1", "kind": "decision",
    "question": "登录失败次数上限取 5 还是 10？",
    "options": [],
    "requestedAt": "@now-10m", "timeoutAt": "@now+20m", "overdue": false, "resolved": false,
    "resolvedVia": null, "resolvedBy": null, "resolvedAt": null, "resolution": null,
    "freeform": true,
    "notified": { "sent": true, "roomAccepted": true, "channelAccepted": null, "recipients": [], "gaps": ["dm"], "at": "@now-9m" },
    "roomId": "!task-t2:matrix.local", "url": "/projects/p1/tasks/t2"
  },
  {
    "taskId": "t3", "eventId": "$evt-3", "teamId": "alpha-team", "projectId": "p1", "kind": "escalation",
    "question": "回归测试连续失败，是否回滚上一版本？",
    "options": [ { "id": "rollback", "label": "回滚", "description": "回到 v1.4.0" }, { "id": "wait", "label": "继续排查", "description": "" } ],
    "requestedAt": "@now-3h", "timeoutAt": "@now-150m", "overdue": false, "resolved": true,
    "resolvedVia": "matrix", "resolvedBy": "zhang-admin", "resolvedAt": "@now-160m", "resolution": "approved",
    "freeform": false, "notified": null,
    "roomId": "!task-t3:matrix.local", "url": "/projects/p1/tasks/t3"
  }
]
```

团队行徽标：`alpha-team`「待决策 2」，`beta-team` / `gamma-team` 无徽标（`count:0`）。

**files**：见 11.8 的 `_objects`（`teams/alpha-team/readme.md`、`teams/alpha-team/shared/plan.md`、`teams/alpha-team/shared/tasks/t-1001/spec.md`）；`GET /teams/alpha-team/files` → `root:"teams/alpha-team/"`，一层：`teams/alpha-team/shared/`（`isPrefix`）+ `teams/alpha-team/readme.md`。`beta-team`、`gamma-team` 为空目录。

**modules**：由成员 Worker 的 `_plugins`（11.8）聚合，不单独存储。按 seed 算出的 `GET /teams/alpha-team/modules`：

```json
{
  "team": "alpha-team",
  "modules": [
    { "module": "teamharness", "versions": { "0.1.0": 2 }, "consistent": true,
      "members": [ { "worker": "alice-dev", "version": "0.1.0", "loaded": true }, { "worker": "carol-ops", "version": "0.1.0", "loaded": true } ] },
    { "module": "up-to-date-mod", "versions": { "1.0.0": 2 }, "consistent": true,
      "members": [ { "worker": "alice-dev", "version": "1.0.0", "loaded": true }, { "worker": "carol-ops", "version": "1.0.0", "loaded": true } ] },
    { "module": "inconsistent-mod", "versions": { "0.1.0": 1, "0.2.0": 1 }, "consistent": false,
      "members": [ { "worker": "alice-dev", "version": "0.1.0", "loaded": true }, { "worker": "carol-ops", "version": "0.2.0", "loaded": true } ] },
    { "module": "qwenpaw-qwencode-bridge", "versions": { "0.2.0": 1 }, "consistent": true,
      "members": [ { "worker": "alice-dev", "version": "0.2.0", "loaded": true } ] },
    { "module": "legacy-local-mod", "versions": { "0.0.9": 1 }, "consistent": true,
      "members": [ { "worker": "alice-dev", "version": "0.0.9", "loaded": false } ] }
  ],
  "errors": [ { "worker": "bob-qa", "error": "plugins endpoint not available (runtime openclaw)" } ]
}
```

聚合规则（自拟，真实 Controller 的口径「未确定」）：遍历 `leaderName ∪ workerNames`；有 `_plugins` 键的成员逐条计入（不看 phase，休眠的 `carol-ops` 也算），没有键的成员进 `errors`；插件 id → 模块键的换算用索引条目的 `pluginId`（`qwen-code-bridge` → `qwenpaw-qwencode-bridge`，`agentteams-matrix-channel` → `agentteams-matrix`），索引里找不到的 id 原样作模块键。

与 beta 通道索引（11.12）对照后的五种 UI 状态：`teamharness` 可更新（0.1.0 < 0.2.0）、`up-to-date-mod` 已是最新、`inconsistent-mod` 版本不一致、`agentteams-matrix` 未安装、`no-latest-mod` 未知；另有 `looprunner`「runner（不可安装）」、`legacy-local-mod`「索引外的已安装模块（只读）」、桥接模块被过滤。`beta-team` → `modules:[]` + 两条 `errors`；`gamma-team` → `modules:[]`。`errors[].error` 文案为自拟。

**team-tasks**（仅当 `toggles.projectsApiDegraded` 为 true 时才会被请求）：

```json
{
  "tasks": [
    { "runId": "t-1001", "title": "重构登录页表单校验", "status": "in_progress", "assignedTo": "alice-dev", "projectId": "proj-login",
      "roomId": "!tAlpha:matrix.local", "dependsOn": [], "createdAt": "@now-2h:ms", "outcome": null,
      "spec": "把校验逻辑迁到 zod schema。", "source": "teams/alpha-team/shared/tasks/t-1001" },
    { "runId": "t-1002", "title": "回归测试登录流程", "status": "completed", "assignedTo": "bob-qa", "projectId": "proj-login",
      "roomId": "!tAlpha:matrix.local", "dependsOn": ["t-1001"], "createdAt": "@now-5h:ms", "completedAt": "@now-3m:ms",
      "outcome": "SUCCESS", "source": "teams/alpha-team/shared/tasks/t-1002" },
    { "runId": "t-1003", "title": "补充告警规则", "status": "blocked", "assignedTo": "carol-ops",
      "roomId": "!tAlpha:matrix.local", "dependsOn": [], "createdAt": "@now-1d:ms", "outcome": "BLOCKED",
      "source": "teams/alpha-team/shared/tasks/t-1003" },
    { "runId": "t-1004", "title": "整理发布说明", "status": "pending", "assignedTo": "",
      "roomId": "", "dependsOn": ["t-1002"], "createdAt": "@now-30m:ms", "outcome": null, "source": "shared/tasks/t-1004" },
    { "runId": "t-1005", "title": "修复镜像拉取失败", "status": "failed", "assignedTo": "erin-fail",
      "roomId": "!tBeta:matrix.local", "dependsOn": [], "createdAt": "@now-3h:ms", "completedAt": "@now-25m:ms",
      "outcome": null, "source": "teams/beta-team/shared/tasks/t-1005" },
    { "runId": "t-1006", "title": "告警规则评审意见修订", "status": "revision", "assignedTo": "dave-lead",
      "roomId": "!tBeta:matrix.local", "dependsOn": [], "createdAt": "@now-4h:ms",
      "outcome": "REVISION_NEEDED", "source": "teams/beta-team/shared/tasks/t-1006" },
    { "runId": "t-1007", "title": "更新接口文档", "status": "assigned", "assignedTo": "bob-qa", "projectId": "proj-login",
      "roomId": "!tAlpha:matrix.local", "dependsOn": [], "createdAt": "@now-20m:ms",
      "outcome": "SUCCESS_WITH_NOTES", "source": "teams/alpha-team/shared/tasks/t-1007" }
  ],
  "projects": [
    { "runId": "proj-login", "name": "登录页改版", "status": "active", "roomId": "!tAlpha:matrix.local",
      "teamId": "alpha-team", "leader": "alice-dev", "workers": ["bob-qa", "carol-ops"],
      "phases": [
        { "heading": "阶段一：重构", "items": [
          { "marker": "[x]", "taskId": "t-1000", "owner": "alice-dev", "text": "拆分表单组件", "inProgress": false, "done": true, "blocked": false },
          { "marker": "[~]", "taskId": "t-1001", "owner": "alice-dev", "text": "重构表单校验", "inProgress": true, "done": false, "blocked": false } ] },
        { "heading": "阶段二：验证与发布", "items": [
          { "marker": "[→]", "taskId": "t-1002", "owner": "bob-qa", "text": "回归测试", "inProgress": false, "done": false, "blocked": false },
          { "marker": "[!]", "taskId": "t-1003", "owner": "carol-ops", "text": "补充告警规则", "inProgress": false, "done": false, "blocked": true },
          { "marker": "[ ]", "text": "整理发布说明", "inProgress": false, "done": false, "blocked": false } ] }
      ],
      "createdAt": "@now-2d:ms", "source": "teams/alpha-team/shared/projects/proj-login" }
  ],
  "scannedKeys": [
    "teams/alpha-team/shared/tasks/t-1001/meta.json",
    "teams/alpha-team/shared/tasks/t-1002/meta.json",
    "teams/alpha-team/shared/tasks/t-1003/meta.json",
    "shared/tasks/t-1004/meta.json",
    "teams/beta-team/shared/tasks/t-1005/meta.json",
    "teams/beta-team/shared/tasks/t-1006/meta.json",
    "teams/alpha-team/shared/tasks/t-1007/meta.json",
    "teams/alpha-team/shared/projects/proj-login/plan.md"
  ],
  "matchedPrefixes": ["teams/*/shared/tasks/ (team-scoped)", "shared/tasks/", "teams/*/shared/projects/ (team-scoped)"],
  "bucket": "agentteams",
  "scannedAt": "@now-0s:ms"
}
```

响应时 `tasks` / `projects` 按 `createdAt` 降序输出（上面按编号排列只为便于阅读）。七个任务覆盖 `in_progress` / `completed` / `blocked` / `pending` / `failed` / `revision` / `assigned` 七列与四种非空 `outcome`（`t-1007` 的「已派发 + SUCCESS_WITH_NOTES」组合只为覆盖标签，语义上不自然）；`submitted` 服务端不产出，`unknown` 未覆盖。`scannedKeys` 中的对象文件名（`meta.json`、`plan.md`）为自拟，客户端只看数组长度。`[→]` 项的三个布尔值按 6 章 handler 规则均为 false（只有 `~` 置 `inProgress`、`!` 置 `blocked`、`x` 置 `done`）。

### 11.10 Human 子资源

`_humanFiles`（键 = Human 名 → 以 `files/` 开头的对象路径；内容按需生成，ETag 取 `"h<序号>"` 这类不透明串即可）：

```json
{
  "li-member": {
    "objects": {
      "files/readme.md": { "size": 2048, "etag": "\"h1\"", "updatedAt": "@now-3d" },
      "files/docs/guide.md": { "size": 5120, "etag": "\"h2\"", "updatedAt": "@now-1d" },
      "files/docs/.keep": { "size": 0, "etag": "\"h3\"", "updatedAt": "@now-3d" },
      "files/empty-dir/.keep": { "size": 0, "etag": "\"h4\"", "updatedAt": "@now-2d" },
      "files/big/dataset.bin": { "size": 9437184, "etag": "\"h5\"", "updatedAt": "@now-6h" }
    },
    "trash": [
      { "id": "20260101T100000Z-aaaa", "path": "files/docs/a.md", "size": 2048, "deletedAt": "2026-01-01T10:00:00Z", "caller": "li-member", "role": "admin" },
      { "id": "20260202T100000Z-bbbb", "path": "files/readme.md", "size": 10, "deletedAt": "2026-02-02T10:00:00Z" }
    ],
    "quotaBytes": 1000000000,
    "sync": {
      "status": { "entries": 12, "tombstones": 2, "generation": 7, "updatedAt": "2026-11-06T09:30:00Z", "updatedBy": "li-member" },
      "manifest": { "version": 1, "generation": 7, "entries": {}, "tombstones": [], "updatedAt": "2026-11-06T09:30:00Z", "updatedBy": "li-member" },
      "etag": "W/\"etag-1\""
    }
  },
  "zhang-admin": { "objects": {}, "trash": [], "quotaBytes": null, "sync": null },
  "wang-viewer": { "objects": {}, "trash": [], "quotaBytes": 0, "sync": null },
  "zhao-legacy": { "objects": {}, "trash": [], "quotaBytes": null, "sync": null },
  "admin": { "objects": {}, "trash": [], "quotaBytes": null, "sync": null }
}
```

- `GET /humans/li-member/files` → `{"path":"files/","entries":[{"name":"big","type":"directory","size":0},{"name":"docs","type":"directory","size":0},{"name":"empty-dir","type":"directory","size":0},{"name":"readme.md","type":"file","size":2048,"etag":"\"h1\"","updatedAt":"…"}]}`；`?recursive=1` → 5 个对象（含 `.keep`，客户端自行隐藏）。
- `GET /humans/li-member/quota` → `{"usedBytes":9444352,"quotaBytes":1000000000}`（`usedBytes` = `objects` 大小之和；回收站不计入，是 mock 的选择）。
- `files/big/dataset.bin` ≥ 8MiB → 客户端先发 `?presign=1`（mock 回 404）再回落直下；字节可按需生成（如全零）。
- 回收站第 2 条的原路径 `files/readme.md` 现已存在 → 恢复时 409 →「覆盖恢复」分支；第 1 条可直接恢复。
- `wang-viewer` `quotaBytes:0` → 任何非空写入 413 `quota_exceeded`；`zhang-admin` `quotaBytes:null` → 无限制。
- `sync:null` → `sync/status`、`sync/manifest` 404（「暂无同步记录」）。

### 11.11 Manager 子资源

```json
{
  "_managerLogs": {
    "default": [
      { "timestamp": "@now-2h", "level": "info", "component": "default", "message": "manager booted" },
      { "timestamp": "@now-119m", "level": "info", "component": "default", "message": "matrix sync started as @manager:matrix.local" },
      { "timestamp": "@now-40m", "level": "warn", "component": "default", "message": "worker erin-fail not ready: ImagePullBackOff" },
      { "timestamp": "@now-12m", "level": "error", "component": "default", "message": "dispatch failed: team gamma-team has no ready leader" },
      { "timestamp": "@now-1m", "level": "info", "component": "default", "message": "heartbeat ok (3 teams, 8 workers)" }
    ]
  },
  "_managerPlugins": {
    "default": [ { "id": "teamharness", "version": "0.1.0", "enabled": true, "loaded": true } ]
  }
}
```

`legacy-mgr` 在两个表里都没有键 → `logs`、`plugins` 返回 404（logs 的 body：`{"error":"Docker API 404: No such container: agentteams-manager-legacy-mgr"}`）。`level` 的取值集合「未确定」（夹具仅见 `info`），`warn` / `error` 为自拟。

### 11.12 目录类（agentspecs / packages / millforge）

**agentspecs**（`toggles.nacosConfigured` 为 true 时）：

```json
{
  "_agentSpecs": {
    "list": {
      "items": [
        { "name": "zk-steward", "description": "知识库管家", "version": "0.0.1", "from": "github.com/example/repo", "scope": "PUBLIC" },
        { "name": "draft-agent", "description": "尚未发布版本的模板", "version": "", "from": "github.com/example/repo", "scope": "PUBLIC" }
      ]
    },
    "detail": {
      "zk-steward@0.0.1": {
        "name": "zk-steward", "image": "hiclaw/worker-agent:latest", "runtime": "openclaw",
        "soul": "## 你的身份\n结构优先", "description": "知识库管家", "version": "0.0.1", "from": "github.com/example/repo"
      }
    }
  }
}
```

`draft-agent` 的 `version` 为空串 →「该模板缺少版本信息，仅预填名称」（不发 detail 请求）；`detail` 表里查不到的 `name@version` → 502 `{"error":"AgentSpec 获取失败"}` →「模板解析失败，可手动填写」。

**packages**：全局技能目录 `_globalSkills` 初值 `["coding-cli", "web-research"]`（与 `alice-dev.skills` 对应，使技能同步流程能取到包）。`POST /packages` 成功后把 `skillName` 追加进去（同名不重复）。全局技能的列表 / 下载端点在 `/api/agentteams/skills/**`，不属于本文范围，其契约见对应清单文档；两份文档的 mock 应共用这一个状态切片。

**millforge 源与模板包**：

```json
{
  "_millforge": {
    "source": { "kind": "github", "repo": "LUOSENGWA/millforge", "custom_url": "", "resolved_url": "https://github.com/LUOSENGWA/millforge.git" },
    "packs": [
      {
        "pack": "millforge",
        "meta": { "url": "https://github.com/LUOSENGWA/millforge.git", "ref": "main", "commit": "abcdef1234567", "imported_at": "@now-7d" },
        "index": {
          "skeletons": [
            { "id": "leader", "file": "skeletons/leader.md", "budget": "200" },
            { "id": "worker", "file": "skeletons/worker.md", "budget": "200" },
            { "id": "critic", "file": "skeletons/critic.md", "budget": "150" }
          ],
          "industry": [
            { "id": "software", "file": "industry/software.md" },
            { "id": "finance", "file": "industry/finance.md" }
          ],
          "domain": [
            { "id": "frontend", "file": "domain/frontend.md", "industry": "software" },
            { "id": "backend", "file": "domain/backend.md", "industry": "software" },
            { "id": "risk-control", "file": "domain/risk-control.md", "industry": "finance" }
          ],
          "fragments": [
            { "id": "core/baseline", "file": "fragments/core/baseline.md", "applies_to": "all" }
          ],
          "teams": [
            { "id": "web-squad", "name": "Web 交付小队", "industry": "software",
              "members": { "leader": "1", "workers": "2", "critic": "1" },
              "domains": "frontend,backend", "source": "curated", "experimental": "false" },
            { "id": "risk-lab", "name": "风控实验组", "industry": "finance",
              "members": { "leader": "1", "workers": "1", "critic": "0" },
              "domains": "risk-control", "source": "llm", "experimental": "true" },
            { "id": "mismatch-squad", "name": "领域不匹配示例", "industry": "finance",
              "members": { "leader": "1", "workers": "3", "critic": "0" },
              "domains": "frontend", "source": "curated", "experimental": "false" }
          ]
        },
        "parse_error": null
      },
      {
        "pack": "broken-pack",
        "meta": { "url": "https://example.test/broken-pack.git", "ref": "main", "commit": "0123456789abc", "imported_at": "@now-30d" },
        "index": null,
        "parse_error": "INDEX.yaml: line 12: mapping values are not allowed here"
      }
    ],
    "packFiles": {
      "millforge": {
        "skeletons/leader.md": "# Leader skeleton\n你是团队负责人，负责拆解与验收。\n",
        "skeletons/worker.md": "# Worker skeleton\n你是执行成员，按任务卡交付。\n",
        "skeletons/critic.md": "# Critic skeleton\n你是评审，只提问题不改代码。\n",
        "industry/software.md": "# 软件行业\n",
        "industry/finance.md": "# 金融行业\n",
        "domain/frontend.md": "# 前端领域\n",
        "domain/backend.md": "# 后端领域\n",
        "domain/risk-control.md": "# 风控领域\n",
        "fragments/core/baseline.md": "# 基线片段\n"
      }
    },
    "builds": {},
    "injections": [
      {
        "id": "i-1", "at": "@now-1d", "build_id": "b-seed-0001", "team": "alpha-team", "partial": true,
        "souls": [
          { "worker": "alice-dev", "role_id": "lead-role", "status": "ok", "verified": true, "mode": "overwrite",
            "prev_sha256": "46c046dddcfdaae8d38b767494e69551956d83d26305fd55f8a60703d2429a04" },
          { "worker": "bob-qa", "role_id": "worker-role", "status": "error", "error": "soul write failed: worker bob-qa returned HTTP 502", "mode": "apply" }
        ],
        "created": [],
        "core_skill": { "status": "skipped" }
      }
    ]
  }
}
```

- 模板选择器分支：`web-squad` 普通组合；`risk-lab`（`experimental:"true"` 且 `source:"llm"`）→ 选项后缀「 · 实验」；`mismatch-squad` 的 `domains` 不属于其 `industry` → 警告「整队组合的领域不属于所选行业——已清空 domains（可手动补选）」；选 `software` 后领域只剩 `frontend`、`backend`（行业级联）。`members.*` 与 `experimental` 是字符串（9.5）。`budget`、`applies_to`、`source:"curated"` 的取值为自拟。
- `broken-pack`：`index:null` + `parse_error` → 选项标签带「（INDEX 解析失败）」且不会被自动选中。
- `packFiles` 里没有的 `path` → 404（客户端显示 `读取模板文件失败：…`；状态码为 mock 选择）；`size` 用内容的 UTF-8 字节数。
- `injections[0]`：`partial:true`、一成一败 → 历史行「1 / 2」；`prev_sha256` 是 `"old soul"` 的 SHA-256，与 11.3 的 `_soulBackups["alice-dev"]` 对应。`builds` 由 `POST compile` 填充（`build_id` 建议 `b-<自增>`）。
- compile 的 mock 产物：按请求的 members 生成角色（`lead-role` ×1、`worker-role-<n>`、`critic-role-<n>`；只有 1 个 worker 时用 `worker-role`），`soul` 取 `"# LEAD SOUL"` / `"# WORKER SOUL"` / `"# CRITIC SOUL"`，`lines:100`、`budget:200`、`budget_ok:true`；`team` 以 `-overbudget` 结尾时把第一个角色置为 `lines:260`、`budget_ok:false`（覆盖「预算未全绿」）；`team` 以 `-fail` 结尾 → 422 `{"stage":"compile","error":"boom","stderr_tail":"line1"}`。两个后缀约定为自拟。

**millforge 发布索引**（`_millforgeIndex`，键 = 通道；响应 = `{schema:1, channel:<请求值>, source:<请求值或 "github">, repo:<请求值或 "LUOSENGWA/millforge">, fetched_at:"@now-0s", modules:<下表>}`；`channel` 缺省按 `beta`）：

```json
{
  "beta": {
    "teamharness": { "kind": "plugin", "latest": "0.2.0", "versions": {
      "0.1.0": { "artifacts": [ { "name": "a.zip", "sha256": "a" } ] },
      "0.2.0": { "artifacts": [ { "name": "b.zip", "sha256": "b" } ] } } },
    "up-to-date-mod": { "kind": "plugin", "latest": "1.0.0", "versions": {
      "1.0.0": { "artifacts": [ { "name": "c.zip", "sha256": "c" } ] } } },
    "inconsistent-mod": { "kind": "plugin", "latest": "0.2.0", "versions": {
      "0.1.0": { "artifacts": [ { "name": "d1.zip", "sha256": "d1" } ] },
      "0.2.0": { "artifacts": [ { "name": "d2.zip", "sha256": "d2" } ] } } },
    "agentteams-matrix": { "kind": "bundle", "pluginId": "agentteams-matrix-channel", "latest": "0.1.0", "versions": {
      "0.1.0": { "artifacts": [ { "name": "e.zip", "sha256": "e" } ] } } },
    "no-latest-mod": { "kind": "plugin", "latest": null },
    "looprunner": { "kind": "runner", "latest": null, "note": "reserved" },
    "qwenpaw-qwencode-bridge": { "kind": "plugin", "pluginId": "qwen-code-bridge", "latest": "0.2.0", "versions": {
      "0.2.0": { "artifacts": [ { "name": "qwenpaw-qwencode-bridge-0.2.0.zip", "sha256": "f2" } ] } } }
  },
  "stable": {
    "teamharness": { "kind": "plugin", "latest": "0.1.0", "versions": {
      "0.1.0": { "artifacts": [ { "name": "a.zip", "sha256": "a" } ] } } },
    "up-to-date-mod": { "kind": "plugin", "latest": "1.0.0", "versions": {
      "1.0.0": { "artifacts": [ { "name": "c.zip", "sha256": "c" } ] } } },
    "qwenpaw-qwencode-bridge": { "kind": "plugin", "pluginId": "qwen-code-bridge", "latest": "0.3.0", "versions": {
      "0.3.0": { "artifacts": [ { "name": "qwenpaw-qwencode-bridge-0.3.0.zip", "sha256": "f" } ] },
      "0.2.5": {},
      "0.2.0": { "artifacts": [ { "name": "qwenpaw-qwencode-bridge-0.2.0.zip", "sha256": "f2" } ] },
      "0.1.0": { "artifacts": [ { "name": "qwenpaw-qwencode-bridge-0.1.0.zip", "sha256": "f1" } ], "deprecated": true } } }
  },
  "alpha": {
    "teamharness": { "kind": "plugin", "latest": "0.3.0-alpha.1", "versions": {
      "0.3.0-alpha.1": { "artifacts": [ { "name": "a3.zip", "sha256": "a3" } ] } } },
    "qwenpaw-qwencode-bridge": { "kind": "plugin", "pluginId": "qwen-code-bridge", "latest": null }
  }
}
```

- 模块页签（默认通道 `beta`，11.9 的五种状态都在这一份里）；切到 `stable` → `teamharness` 已是最新。
- 桥接卡（默认通道 `stable`，`src/lib/qwen-code-bridge.ts` 的 `bridgeState`）：`alice-dev` 已装 0.2.0 —— `stable` →「可更新」（下拉里 `0.2.5` 缺制品 →「不可用」，`0.2.0`「当前」，`0.1.0` 已弃用不列出）；`beta` →「已是最新」；`alpha`（`latest:null`）→「该频道暂无版本」。`carol-ops` 未装 → `stable` / `beta` 下「未装」。装到 0.3.0 后切 `beta` →「该频道无更新」（`ahead`）。
- 与夹具的差异：夹具的 beta 索引里桥接模块 `latest` 是 0.3.0；这里把 0.3.0 放到 `stable`、beta 降为 0.2.0，只为在三个通道上分出不同状态。

### 11.13 平台

**后端配置**（`_backendConfig`；`setup/backends` 三个接口的状态源）：

```json
{
  "config": {
    "version": 1,
    "addressMode": "auto",
    "backends": {
      "controller": { "internal": "http://agentteams-controller:8090", "external": "https://controller.example.test" },
      "matrix": { "internal": "http://agentteams-controller:6167", "external": "https://matrix.example.test" },
      "minio": { "internal": "http://agentteams-controller:9000" },
      "higress-gateway": { "internal": { "url": "http://aigw-local.agentteams.io:8080", "auth": { "type": "bearer", "token": "gw-secret-token" } } },
      "higress-console": { "internal": { "url": "http://agentteams-controller:8001", "auth": { "type": "basic", "username": "admin", "password": "console-secret" } } }
    }
  },
  "effective": {
    "controller": "http://agentteams-controller:8090",
    "matrix": "http://agentteams-controller:6167",
    "minio": "http://agentteams-controller:9000",
    "higress-gateway": "http://aigw-local.agentteams.io:8080",
    "higress-console": "http://agentteams-controller:8001"
  },
  "setupToken": "test-token-123",
  "setupTokenEnforced": true,
  "savedOnce": true,
  "embeddedHealthy": { "controller": true, "matrix": true, "minio": true, "higress-gateway": true, "higress-console": true, "sglang": false }
}
```

- `sglang` 未配置 → `backends.sglang = {configured:false, candidates:[]}`，`effective` 中无该键。
- 由此派生的 `GET /setup/backends`：匿名 → `{"configured":true,"setupTokenRequired":true,"embedded":{"defaults":<EMBEDDED_DEFAULTS>,"healthy":null}}`；带 token / 会话 → 另有 `backends`（如 `controller.candidates = ["http://agentteams-controller:8090","https://controller.example.test"]`）、`entries`（两个 Higress 条目脱敏为 `token:"***"` / `password:"***"`）、`effective`；仅会话 → 再加 `config`（纯 URL 字符串）与 `addressMode:"auto"`。
- `savedOnce:true` → 下一次 `POST /setup/backends` 返回 `mode:"update"`。要走「首次配置」流程：把 `config.backends` 清空、`savedOnce:false`；此时 `configured:false`，匿名 GET 的 `embedded.healthy` 返回 `embeddedHealthy`（两个 REQUIRED 为 true →「检测到嵌入式部署」横幅）。
- 探测规则见 10.3（主机名含 `unreachable` / `auth` 的约定）。

**infrastructure**（按上面配置与 `platform.healthy:true` 派生的完整响应）：

```json
{
  "controller": { "healthy": true, "version": "1.4.1" },
  "kubernetes": { "healthy": false, "version": "unknown" },
  "minio": { "healthy": true, "endpoint": "http://agentteams-controller:9000", "buckets": [] },
  "matrix": { "healthy": true, "homeserver": "http://agentteams-controller:6167" },
  "higress": {
    "mode": "direct",
    "gateway": { "configured": true, "endpoint": "http://aigw-local.agentteams.io:8080", "state": "reachable", "httpStatus": 401 },
    "console": { "configured": true, "endpoint": "http://agentteams-controller:8001", "state": "reachable", "httpStatus": 200 },
    "healthy": true
  },
  "sglang": { "healthy": false, "endpoint": "" }
}
```

- seed 的有效模式是 `embedded`（`mode.source:"filesystem"` + `version.kubeMode:"embedded"`）→ 概览只显示 Controller / Matrix / MinIO 三张卡；把 `platform.mode` 改成 `{"mode":"k8s","source":"env",…}` 可看到 Higress Gateway / Console 与 Kubernetes 卡（此时建议 `kubernetes` 返回 `{"healthy":true,"version":"v1.31.0"}`，版本号为自拟）；给 `sglang` 配一个地址 → `{"healthy":true,"endpoint":"<url>"}` 并出现 SGLang 卡。
- `platform.healthy:false` 时：`healthz` 503、`status` 502、`controller.healthy:false`、`version:"unknown"`；其余项是否联动由 mock 自定（建议不联动，便于单独验证连接横幅）。

**cluster-status**：`{"kubeMode":"embedded","totalWorkers":8,"totalTeams":3,"totalHumans":5}`（三个计数实时派生）。**version**：`{"controller":"1.4.1","kubeMode":"embedded"}`。**mode**：`{"mode":"embedded","source":"filesystem","authMode":"stateful"}`。**setup/status**：`{"setupRequired":false}`。

### 11.14 UI 分支覆盖表

| 分支维度 | 取值 | 覆盖它的 seed |
|---|---|---|
| `worker.phase` | Running / Ready / Sleeping / Stopped / Failed / Pending / Updating | alice-dev、dave-lead / bob-qa / carol-ops / frank-old / erin-fail / gina-new / henry-upd |
| `worker.state` | Running / Sleeping / Stopped | 多数 / carol-ops / frank-old |
| `worker.runtime` | qwenpaw / openclaw / hermes / deepseek-harness / copaw | alice-dev、carol-ops、henry-upd / bob-qa、erin-fail / dave-lead / gina-new / frank-old |
| `worker.containerState` | running / exited / dead / created / restarting / 空串 | alice-dev / carol-ops / erin-fail / gina-new / henry-upd / frank-old |
| 会话态（派生） | running / done / idle；输入值 `agentStatus:'disabled'` | alice-dev / bob-qa（`lastFinishAt` 3 分钟前）/ carol-ops；dave-lead |
| `worker.roomID` 空串 | 聊天禁用 | gina-new |
| `worker.message` 非空 | 「有运行提示」、Failed 首行叙述 | erin-fail（多行）、henry-upd |
| `envEditable:false`、无 vNext 字段、`containerManaged:false` | 旧控制器行 | frank-old |
| 入队关系 | leader / worker / 未入队 | alice-dev、dave-lead、henry-upd / bob-qa、carol-ops、erin-fail / frank-old、gina-new |
| `exposedPorts`、声明式 `mcpServers`、`skills` 与磁盘不一致 | 有 | alice-dev |
| `team.phase` | Active / Degraded / Failed | alpha-team / beta-team / gamma-team |
| 团队字段 | `admin` 对象 / null；`peerMentions` true / false / 缺省；`workerNames` 空；房间 ID 空；`description` 空 | alpha / beta / gamma |
| attention 徽标 | 有（2）/ 无 | alpha-team / 其余 |
| attention 条目 | 超时未决 / 自由作答 + `notified` / 已解决 | t1 / t2 / t3 |
| 团队模块 | 可更新 / 已是最新 / 版本不一致 / 未安装 / 未知 / runner / 索引外 / `errors` | 11.9 + 11.12（beta 通道） |
| 桥接卡 | 可更新 / 已是最新 / 暂无版本 / 未装 / 版本「不可用」 | alice-dev 在 stable / beta / alpha；carol-ops；stable 的 0.2.5 |
| `human.permissionLevel` | 1 / 2 / 3 / 缺省 | zhang-admin / li-member / wang-viewer / zhao-legacy |
| `human.phase` | Active / Pending / Failed | zhang-admin、li-member / wang-viewer / zhao-legacy |
| `systemAdmin` 行 | 列表中隐藏 | admin |
| Human 详情 | `modelAccess` 两种 scope 形态、`workspaceAccess` grants + restrictions、无 `initialPassword` | li-member / zhao-legacy |
| Human 文件区 | 子目录、空目录（`.keep`）、≥ 8MiB 预签名回落、回收站恢复冲突 / 直接恢复 | li-member |
| 配额 | 有限 / `null` / `0` | li-member / zhang-admin / wang-viewer |
| 同步状态 | 有记录 / 404 | li-member / 其余 |
| `manager.phase` / `state` | Running+Running / Failed+Stopped | default / legacy-mgr |
| Manager 详情 | 六字段回显 / 「Controller 未回显」；模型已配 / 未配；`copaw`「升级」；日志有 / 404；插件有 / 404 | default / legacy-mgr |
| member-config | `applied` / `pending` + `pendingRestart`；openclaw / hermes surface；surface 404 降级；`runtime_unknown` | bob-qa / erin-fail；bob-qa / dave-lead；gina-new；frank-old |
| coding-cli | 探测形状 A / B；已装 / 未装；settings `exists` true / false；`model` 对象 / 字符串 | alice-dev / bob-qa |
| channels | healthy / unhealthy / disabled；内置 / 非内置；有 schema / 走内置模板；冲突检测 | alice-dev 的 console、qq、feishu；qq + carol-ops |
| approval | AUTO / STRICT / SMART / 端点不可用 | alice-dev / carol-ops / henry-upd / 非 qwenpaw |
| MCP 合并行 | 两者皆有 / 仅声明 / 仅自注册 / `unsupported` | alice-dev 的 github / ctx7 / teamharness；非 qwenpaw |
| checkpoints | 三种 `kind`；502；404 | alice-dev；carol-ops；非 qwenpaw |
| workspace-files | markdown / text / binary 预览、敏感文件拒读、404 两种文案 | alice-dev；gina-new、frank-old |
| MinIO 文件预览 | md / log / html / png | alice-dev 的四个对象 |
| team-tasks | 七种 `status`、四种 `outcome`、五种计划标记 | 11.9 |
| millforge 模板 | 普通 / 实验 / 领域不匹配组合、行业级联、INDEX 解析失败 | 11.12 |
| millforge 注入 | preflight `differs` / `empty`、历史 `partial`、回滚可用 / 不可用 | alice-dev / bob-qa；i-1；alice-dev / 其余 |
| agentspecs | 可预填 / 缺版本 / 解析失败 / Nacos 未配置 | zk-steward / draft-agent / 未知名 / `toggles.nacosConfigured:false` |
| 后端配置 | 字符串槽 / bearer / basic 脱敏；未配置后端；候选两条 | 11.13 |

**seed 未覆盖、只能靠写操作或开关到达的取值**：

- `team.phase:'Pending'`、`manager.phase:'Pending'`、`human` 新建后的 `Pending` → 对应的 POST / restart（12.2）。
- `worker.runtime:'openhuman'`、`containerState:'paused'` / `'removing'`：seed 不放（需要时手工加一行）；`groupAllowFrom` 等 UI 不读的字段不放。
- 桥接卡「该频道无更新」：先在 `stable` 装到 0.3.0 再切 `beta`。
- team-tasks 的 `unknown` 状态、`error` 字段与「MinIO 暂未发现任务数据」横幅：用开关清空 board 或注入 `error`（12.8）。
- 无状态 501、外部 Higress 守卫、共享模式、首次配置向导（`setupRequired:true`）、首次后端配置：`toggles` 与 11.13 的开关。

---

## 12 Mock 状态机与实现清单

本章把 3–10 章各条目的「状态效应」收拢成实现视角：有哪些状态切片、哪些迁移带时间、哪些字段必须派生、哪些并发 / 异步语义不能省。凡标「自拟」的规则是 mock 的选择，不是对真实 Controller 的断言。

### 12.1 状态切片

| 切片（键） | 内容 | 读 | 写 |
|---|---|---|---|
| `workers`（name） | `WorkerResponse` 全字段 + 待执行迁移 | 3 章全部 GET、teams 派生、cluster-status | POST / PUT / DELETE workers、wake / sleep / ensure-ready / restart、runtime-config/restart、millforge inject（新建模式） |
| `_souls`、`_soulBackups`（name） | 当前 SOUL、覆盖前备份 | millforge preflight | PUT workers（`soul`）、millforge inject / rollback |
| spec 版本号 | `GET /workers?fields=spec` 的 ETag | workers 列表 | 任一 Worker 的 spec 字段变更或增删时 +1 |
| `teams`（name） | `TeamResponse` 的存储字段（派生字段不存） | GET teams | POST / PUT / DELETE teams、DELETE workers（清成员引用时）、millforge inject |
| `humans`（name）、`_humanDetailExtras` | Human 行、仅详情可见的字段 | GET humans、GET humans/[name] | POST / PUT / PATCH / DELETE humans |
| `_humanFiles`（name） | `objects`、`trash`、`quotaBytes`、`sync` | 7.2 / 7.3 全部 GET、HEAD | PUT / DELETE files、trash restore / purge、PUT quota |
| `managers`（name）、`_managerSpec` | Manager 行、六个回显字段 | GET managers、GET managers/[name]、model-status | POST / PUT / DELETE managers、restart |
| `_managerLogs`、`_managerPlugins`（name） | 日志行、插件列表 | logs、plugins | restart（追加日志）、plugins/install |
| runtime-config 文档 + etag（qwenpaw Worker） | 4.1 配置对象 | GET runtime-config | PUT runtime-config |
| `_memberConfig`（Worker）+ rev 历史 | `ConfigState` 与旧 rev 快照 | GET members/[name]/config | PUT config、rollback、两个 restart（清 `pendingRestart`） |
| `_surfaces`（runtime） | `RuntimeSurface` | GET runtimes/[runtime]/surface | 静态 |
| tools（qwenpaw Worker） | `ToolEntry[]` | GET tools | PATCH tools/[tool] |
| `_loopModes`、`_loopCustoms`、`_loopStatus` | 内置目录、自定义模式、状态 | loops、loops/custom、loops/status | POST / PUT / DELETE loops/custom |
| `_codingCli`（Worker → cli）+ 任务表 | 探测行、settings 文档、安装任务 | coding-cli、settings、install/[task_id] | PUT settings、POST install、任务到期 |
| channels（qwenpaw Worker → 频道）+ `_healthOverride` + 扫码会话 | 扁平配置、健康覆盖、`{token,status,polls}` | 5.1 全部 GET | PUT channels/[ch]、GET qrcode（建会话）、qrcode/status（计数） |
| chats、checkpoints、MCP 自注册 | 只读内容 | 5.2–5.4 | 静态 |
| approval（Worker） | 当前级别 | GET approval | PUT approval |
| `_workspace`（Worker → path） | 文件内容 + etag | workspace-files 三个 GET | PUT file-content |
| `_objects`（完整 key） | MinIO 对象（Worker 与 Team 共用一张表） | workers/[name]/files、teams/[name]/files 及两个 download | 两个 upload |
| `_diskSkills`（Worker）、`_globalSkills` | 磁盘技能目录名、全局技能目录 | GET workers/[name]/skills | POST workers/[name]/skills、POST packages |
| `_plugins`（Worker） | `PluginMetadataEntry[]` | GET plugins、GET teams/[name]/modules（聚合） | plugins/install、teams/[name]/modules/[module]/install |
| `_attention`（team） | 全量条目 | GET attention | 无（只读） |
| team-tasks board | `TeamTasksResponse` | GET team-tasks | 无（开关可清空 / 注入 `error`） |
| `_agentSpecs` | list / detail | agentspecs 两个 GET | 静态 |
| `_millforge` | `source`、`packs`、`packFiles`、`builds`、`injections` | millforge 五个 GET、preflight | PUT source、import、compile（存 build）、inject、rollback |
| `_millforgeIndex`（channel） | 发布索引 | GET millforge/index | 静态 |
| `_backendConfig` | 配置、`effective`、setup token、`savedOnce`、`embeddedHealthy` | GET setup/backends、infrastructure | POST setup/backends |
| `platform`、`sessions` | 健康开关、`setupRequired`、mode、version、toggles、登录名 → 等级 | status、healthz、mode、version、setup/status、所有等级门 | POST setup（`setupRequired=false`）、调试开关 |

删除联动（把 3–8 章分散的要求列在一起）：

- 删 Worker：清掉它名下的 runtime-config、`_memberConfig`、tools、loops、`_codingCli`、channels、approval、`_workspace`、`_diskSkills`、`_plugins`、`_souls`、`_soulBackups`，以及 `_objects` 中 `{name}/` 前缀的对象；仍在团队里 → 409，不执行（3 章）。
- 删 Team：成员 Worker 置 `team:''`、`role:''`（Worker 保留）；清 `_attention[team]` 与 `_objects` 中 `teams/{name}/` 前缀的对象；团队立即从列表消失。
- 删 Human：`_humanFiles[name]` 保留，但文件类接口对已删 Human 返回 404（7.1，自拟）。
- 删 Manager：不联动团队（8 章，自拟）。

### 12.2 时间推进与 phase 迁移

实现建议：每个资源可挂一条待执行迁移 `{at: <毫秒时间戳>, set: {...字段}}`；**每个请求进入 handler 前**先执行一次「把所有到期迁移落地」，再算派生字段（12.3）。客户端列表轮询 15s（1.11），所以迁移延迟只要 < 15s 就能在下一轮被 `usePhaseWatcher` 看到；写操作后的即时 refetch 通常看到的是中间态。seed 里的 `gina-new`（Pending）、`henry-upd`（Updating）不带迁移，保持静止（11.1）。

| 触发 | 立即写入 | 延迟 | 到期写入 |
|---|---|---|---|
| `POST /workers` | `phase:'Pending'`、`state: body.state ?? 'Running'`、`containerState:'created'`、`stateStartedAt=now` | 3–5s | `state` 为 `Running` → `phase:'Running'`、`containerState:'running'`；为 `Sleeping` / `Stopped` → 同名 phase、`containerState:'exited'` |
| `POST …/wake`（phase ∈ Sleeping / Stopped / Pending） | `state:'Running'`、`phase:'Pending'`、`containerState:'created'`、`stateStartedAt=now` | 3–5s | `phase:'Running'`、`containerState:'running'` |
| `POST …/wake`（已 Running / Ready） | 无 | — | 幂等 200 |
| `POST …/sleep` | `state:'Sleeping'`、`phase:'Sleeping'`、`containerState:'exited'`、`agentStatus:'idle'`、`runningTaskCount:0`、`stateStartedAt=now`；取消该 Worker 未到期的迁移 | — | — |
| `POST …/ensure-ready`（phase ∈ Stopped / Sleeping / Pending） | 同 wake | 3–5s | `phase:'Running'` |
| `POST …/restart`（BFF 编排） | 响应延迟 1–2s 后直接置 `state:'Running'`、`phase:'Running'`、`containerState:'running'`、`stateStartedAt=now`；清 `pendingRestart` | — | 返回 200 `{success:true,note:"Worker 已重启并确认就绪",phase:"Running"}` |
| `POST …/runtime-config/restart` | `phase:'Updating'`、清 `pendingRestart`（`applied:'applied'`） | 2–3s | `phase:'Running'`；响应立即 `{name, phase:'Running'}` |
| `PUT /workers/[name]` 改 `runtime` 或 `image` | `phase:'Updating'`、`containerState:'restarting'`；改 `runtime` 时换默认镜像并按新 runtime 重建配置面（见下） | 3–5s | `phase:'Running'`、`containerState:'running'`、`message:''`、`version` = 镜像 tag |
| `PUT /workers/[name]` 改 `state` | 等价 wake / sleep | 同上 | 同上 |
| `DELETE /workers/[name]` | 标记删除中（列表仍返回） | 2–4s（或 0） | 真正移除 + 12.1 的联动清理 |
| `POST /teams` | 团队入表，`phase:'Pending'` 覆盖派生值 | 3–5s | 取消覆盖，回到派生规则（12.3） |
| `POST /humans` | `phase:'Pending'` | 3–5s | `phase:'Active'` |
| `POST /managers` | `phase:'Pending'`、`state:'Running'` | 3–5s | `phase:'Running'` |
| `POST /managers/[name]/restart` | `phase:'Pending'`、`_managerLogs` 追加一行 | 3–5s | `phase:'Running'` |

补充规则（均为自拟）：

- **`Failed` 是粘性的**：对 `phase:'Failed'` 的 Worker（seed 的 `erin-fail`）调 wake / ensure-ready → 200 `{name, phase:'Failed'}`、状态不变；调 `restart` → 延迟后 **502** `{"error":"Worker 重启后仍未就绪 (phase=Failed)","phase":"Failed"}`（覆盖重启失败分支）；只有 `PUT` 改 `image` / `runtime` 才走 Updating → Running 并清空 `message`（随之 `beta-team` 由 Degraded 变 Active）。
- `Updating` 中再收到 wake / sleep：按上表覆盖（后写者赢）。
- 改 `runtime` 时的配置面重建：新 runtime 为 qwenpaw → 建 runtime-config（4.1 夹具、`ETag: "rev-1"`）、tools、channels、approval `AUTO`，删 `_memberConfig`；新 runtime 为 openclaw / hermes → 建 `_memberConfig`（`rev-1`、`applied:'applied'`），删 qwenpaw 各面；其他 runtime → 两类都删。
- 新建 Worker 的初始子资源：按 runtime 走同一套重建逻辑；`_workspace` 只放 `MEMORY.md`；`_plugins`（qwenpaw）为 `[]`；`_codingCli` 三个 CLI 均未安装。
- 生成字段：`matrixUserID = @<name>:<platform.matrixServerName>`；`roomID` / `teamRoomID` / `leaderDMRoomID` 用任意唯一串 `!<rand>:<server>`；Human 的 `initialPassword` 用随机串。

### 12.3 派生字段（只算不存）

| 字段 | 规则 | 依据 |
|---|---|---|
| `team.totalWorkers` | 集合 `{leaderName} ∪ workerNames` 的元素个数（只计存在的 Worker） | 6.0；seed 的 3 / 2 / 1 |
| `team.readyWorkers` | 上述成员中 `phase ∈ READY_PHASES` 的个数（含 leader） | 6.0 |
| `team.leaderReady` | leader 的 `phase ∈ READY_PHASES` | 夹具 |
| `team.phase` | **自拟**（真实规则「未确定」）：令 active = `phase ∉ SLEEPING_PHASES` 的成员；active 非空且无一就绪 → `Failed`；active 中有未就绪者 → `Degraded`；否则 `Active`；创建窗口内固定 `Pending` | seed 三个初值与之相符 |
| `team.message` | **自拟**：`Active` → `''`；leader 未就绪 → `leader <name> is not ready`；否则取第一个未就绪成员 → `worker <name> is not ready[: <其 message 首个冒号前的部分>]` | seed |
| `team.workerExposedPorts` | `{[成员名]: worker.exposedPorts}`，只收非空的 | seed |
| `cluster-status.total*` | 三张表的长度；`totalHumans` 含 `systemAdmin` 行（自拟） | 10.1 |
| `model-status` | `{configured: manager.model !== '', model: manager.model}` | 8 章 |
| `GET /teams/[name]/modules` | 由成员 `_plugins` 聚合（规则见 11.9） | 6 章 |
| `infrastructure` | 由 `_backendConfig.effective`、`platform.healthy`、`toggles.higressAdapterMode` 拼出（11.13） | 10.1 |
| `quota.usedBytes` | `_humanFiles[name].objects` 大小之和，回收站不计（自拟） | 7.3 |
| channel `health` | `_healthOverride` 有值 → 用它；否则 `enabled` → `healthy`，未启用 → `disabled` | 5.1 |
| attention `count` / `overdue` | `overdue = !resolved && now > timeoutAt`；`count` = 过滤后的条数 | 6 章 |
| coding-cli `auth_configured` | settings 中存在已写入的密钥叶子 | 4.6 |
| chat `status` | Worker `agentStatus === 'running'` 且为其最新会话 → `running`，否则 `idle` | 5.2 |
| Worker 列表的 `env` / `envEditable` | 会话等级 ≠ 3 → 删 `env`、`envEditable:false` | 1.8 |

Worker 的「会话态」（running / done / idle）是**客户端**按 `agentStatus`、`runningTaskCount`、`lastFinishAt` 算的，mock 只需保证这些输入字段在 sleep / wake 后合理（sleep 清零，见 12.2）。

### 12.4 乐观并发与版本

| 资源 | 版本载体 | 读 | 写时校验 | 冲突响应 |
|---|---|---|---|---|
| runtime-config（qwenpaw） | 响应头 `ETag`（`"rev-<n>"`） | GET 带 `ETag` | PUT 必须带 `If-Match`；缺失 → **428**；不等于当前 → **409** | `{"code":"conflict","message":"runtime config changed","etag":"<当前>","current":{…}}`（`message` 文案自拟）；成功 → 200 + 新 `ETag` |
| member-config | body `rev` | GET | PUT `?if-rev=`（带了才校验） | 409 `{"error":"stale_rev","current":"<cur>","expected":"<sent>"}`；另有 422 `unknown_field` / `no_writable_keys` / `invalid_value`（4.2） |
| member-config 回滚 | rev 历史（旧 rev → 快照） | — | `?rev=` 必填（缺失 400） | 未知 rev → 404 `{"error":"rev_not_found"}`（自拟） |
| Human 文件 | 响应头 `ETag` | GET / HEAD；`If-None-Match` 命中 → **304** | PUT 带 `If-Match` 才校验 | **412** `{"code":"precondition_failed","message":"etag mismatch"}`（`code` / 文案自拟，客户端只看状态码） |
| workspace-files | body `etag`（BFF 读路径恒为空串） | GET file-content | 客户端不发 `If-Match`，BFF 代取；mock 可直接放行 | 409（仅在想覆盖「ETag 冲突」分支时由开关触发） |
| Workers spec 投影 | `ETag: W/"mock-spec-<ver>"` | `GET /workers?fields=spec`；`If-None-Match` 相等 → **304 空体** | — | — |
| `/version` | 常量 ETag | 同上 | — | — |
| sync manifest | 响应头 `ETag: W/"etag-1"` | GET | 无写接口 | — |

注意：

- runtime-config 的 PUT body 是**裸 diff**、顶层键浅合并；member-config 的 body 是 `{patch}`、深合并；coding-cli settings 是裸 diff、深合并且 `"***"` 保留原值。三者不要共用一个合并函数。
- member-config 每次成功写入都要先把旧文档按旧 rev 存入历史（客户端 rev 栈最多 5 层，mock 保留 ≥ 5 个即可）；回滚本身也签发新 rev。
- 304 响应不得带 body；带 `ETag` 的 200 响应里 ETag 字符串要与 `If-None-Match` 做**整串**比较（含 `W/` 前缀与引号）。

### 12.5 异步任务与轮询计数

| 场景 | 客户端节奏 | mock 行为 |
|---|---|---|
| coding-cli 安装 / 卸载 | POST 必须 **202** `{task_id, state:'running'}`；随后立即 + 每 1500ms 轮询，最长 5 分钟 | 任务记 `polls`；第 2–3 次轮询返回 `done`（`exit_code:0`）并落地 `installed` / `version`；`version:"0.0.0-fail"` → `failed` + `stderr_tail:"npm ETARGET"`、`exit_code:1`；同一 CLI 有 running 任务再 POST → 409 `{"error":"busy"}` |
| 频道扫码 | `GET qrcode` 后每 2000ms 轮询 `qrcode/status?token=` | 同一 token 第 2–3 次返回 `success` + `credentials`；未知 token → `expired` |
| Manager 模型探测 | PUT 模型后 POST gateway-probe；`message` 含 `HTTP 401` / `HTTP 403` / `HTTP 404` / `HTTP 503` 或 `credentials unavailable`（正则见 8 章）时每 3000ms 重试，最长 90000ms | 模型刚改过后的前 1–2 次返回 `{success:false,message:"gateway returned HTTP 503"}`，之后 `{success:true}` |
| approval 回读 | PUT 返回 `verified:null` → 800ms 后再 GET | 默认 `verified = level`；想覆盖回读分支时返回 `null`，GET 仍返回新值 |
| Worker 删除可见性 | DELETE 成功后每 2000ms 重拉列表，最长 30000ms | 延迟 2–4s 再移除即可覆盖「删除中」遮罩 |
| Team 删除复查 | 2000ms 后重拉，仍在 → 警告 | **必须立即移除** |
| Worker restart（BFF） | 单次请求，真实耗时 ≥ 2s | 响应延迟 1–2s；`Failed` Worker → 502（12.2） |
| 技能上传后的编排 | 客户端自行 `GET worker` → `PUT {skills}` → `POST restart` | 三步都走既有路由，无需特殊处理 |
| millforge import / compile / inject | 单次长请求（真实上限 300s / 180s / 300s） | 同步返回；可加 300–800ms 延迟让 loading 态可见 |
| setup/backends/test | 单次请求（真实探测超时 6000ms） | 同步按主机名规则给结果（10.3） |
| team-tasks | 仅在 projects API 降级时每 8000ms | 静态快照 |

### 12.6 权限矩阵

等级判定只看会话等级（1.3）；下表之外的路由都是「登录即可」。校验顺序固定为：路径段校验（1.12，400）→ env 门（1.8，仅 `POST /workers`、`PUT /workers/[name]`）→ 等级门 → 其余 body 校验 → 业务逻辑。个别路由顺序不同，以条目为准（如 `PUT workspace-files/file-content` 先校验 `path`，`POST files/upload` 先过 RBAC）。

**L3，`enforceServerSideRbac`**（403 形状 1：`权限等级 N 不允许 "<action>" 操作`）：

| resourceType | action | 路由 |
|---|---|---|
| worker | `create` | `POST /workers` |
| worker | `update` | `PUT /workers/[name]`；`PUT runtime-config`；`PUT members/[name]/config`；`POST members/[name]/config/rollback`；`POST loops/custom`；`PUT loops/custom/[mode]`；`PATCH tools/[tool]`；`PUT coding-cli/[cli]/settings`；`POST coding-cli/[cli]/install`；`PUT channels/[ch]`；`POST channels/[ch]/conflict-check`；`POST channels/[ch]/restart`；`PUT workspace-files/file-content`；`POST files/upload`；`POST skills`；`POST plugins/install` |
| worker | `delete` | `DELETE /workers/[name]`；`DELETE loops/custom/[mode]` |
| team | `create` | `POST /teams`；`POST /humans`；`POST /managers` |
| team | `update` | `PUT /teams/[name]`；`POST teams/[name]/files/upload`；`POST teams/[name]/modules/[module]/install`；`PUT` / `PATCH /humans/[name]`；`PUT humans/[name]/quota`；`PUT /managers/[name]`；`POST managers/[name]/plugins/install`；`POST managers/[name]/restart` |
| team | `delete` | `DELETE /teams/[name]`；`DELETE /humans/[name]`；`DELETE /managers/[name]` |

（`DELETE loops/custom/[mode]` 的 action 字面量未逐字核对，条目只记为 L3；mock 对 L3 以下一律 403 即可。）

**L3，`enforceLevelOnlyRbac`**（403 形状 2：`权限等级 N 不允许 "<action>" <resourceType> 操作`）：

| action / resourceType | 路由 |
|---|---|
| `update` / `gateway.consumer` | `POST workers/[name]/gateway-probe`；`POST managers/[name]/gateway-probe` |
| `manage` / `container-log` | `GET managers/[name]/logs` |
| `create` / `skill`（resourceName `upload`） | `POST /packages` |
| `update` / `millforge` | `PUT millforge/source`；`POST millforge/import`；`POST millforge/inject`；`POST millforge/rollback` |

**L2+**（RBAC，L1 → 403 形状 1）：`POST …/wake`（`wake`）；`POST …/sleep`（`sleep`）；`POST …/ensure-ready`（`ensure-ready`）；`POST …/restart`（`wake`）；`POST …/runtime-config/restart`（`wake`）。

**L1+，显式 `view` 门**（有会话即通过，列出只为与「无门」区分）：`GET members/[name]/config`；`GET workspace-files/{tree,file-content,file-metadata}`；`GET workers/[name]/files`、`files/download`；`GET teams/[name]/attention`、`files`、`files/download`。

**无 BFF 门但 mock 仍应按等级拒绝的三处**（模拟 Controller 终裁）：

- `PUT workers/[name]/approval`：L2 设 `OFF` → 403 `{"error":"无权限设置该级别（L2 不能设 OFF；team leader 只读）"}`；L1 → 同一 403。
- `DELETE humans/[name]/trash/[id]`：非 L3 → 403 `{"code":"forbidden","message":"admin only"}`（body 自拟）。
- `POST setup/backends`：`toggles.sharedMode` 为 true 且等级 < 3 → 403 `{"error":"shared-mode: only admin (L1) may save backend config"}`。

**未登录可达**（中间件公开路径）：`GET /mode`、`GET /healthz`、`setup/backends` 三个接口（匿名 / setup token / 会话三档，10.3）。其余路由无会话 → 401 `{"error":"Unauthorized"}`。

客户端自己还有一层门（`userLevel >= 3` 才渲染按钮、才启用 humans / managers 查询），所以 L1 / L2 会话下多数 403 分支只有手工发请求或 UI 门有遗漏时才会出现；mock 仍需实现，移植后的 Vue 端要靠它验证两层门一致。

### 12.7 路由匹配与传输细节

- **尾斜杠**：每条路由同时接受带 / 不带尾斜杠，直接应答，不发 308（1.1）。实现上先把 pathname 的尾斜杠去掉再匹配最省事。
- **路径段**：先按 `/` 切分再逐段 `decodeURIComponent`（Human 文件路径、对象 key 可含编码后的 `/` 与中文）；catch-all（human files、channels、coding-cli、millforge）解析时丢弃空段。
- **同一前缀下的多形态 GET**：
  - `humans/[name]/files[/…path]`：query 含 `list` / `recursive=1` / `presign=1` → JSON；否则字节流（7.2）。末段为 `commit` 的 POST 是提交，不是文件名。
  - `workers/[name]/channels[/…]`：`''` → 列表；`types`、`schemas` 是保留字；`<ch>`、`<ch>/health`、`<ch>/qrcode`、`<ch>/qrcode/status`、`<ch>/conflict-check`、`<ch>/restart`；其余 400 `{"error":"不支持的端点"}`。
  - `coding-cli/<cli>/settings`、`<cli>/install`、`<cli>/install/<task_id>`；`<cli>` 不在三者之内或其他形状 → 400 `{"error":"不支持的端点"}`。
  - `millforge/index` 是独立路由，优先于 catch-all；catch-all 只认 9.4 的 12 个「方法 + 路径」，其余 400 `{"error":"不支持的千锻端点"}`。
  - `checkpoints/<sub>`、`workspace-files/<sub>` 的 `sub` 白名单见 5.3、5.6。
- **不存在的路由**（应返回 404，客户端无调用点）：`GET /teams/[name]`、`GET /workers/[name]/status`、`/setup/ensure-ai`。
- **非 JSON 响应**：`GET /healthz`、`GET /status` 返回 `text/plain` 的 `ok`；两个 `files/download`、`workspace-files/file-content?raw=1`、Human 文件字节读返回原始字节并带 `Content-Disposition`（Worker / Team 下载为 `attachment; filename="<encodeURIComponent(basename)>"`）。
- **状态码**：`POST coding-cli/…/install` 恰为 202；`POST loops/custom` 为 201；`DELETE loops/custom/[mode]` 恰为 204；其余 DELETE 为 204 或 200 + JSON；任何 2xx 非 204 的 JSON 接口都要带 `content-type: application/json`（1.5）。创建类 POST（workers / teams / humans / managers）用 201（自拟，客户端只看 `ok`）。
- **响应头**：代理类接口统一带 `cache-control: no-store, no-cache, must-revalidate, proxy-revalidate`、`pragma: no-cache`、`expires: 0`；需要透传的头：`etag`（runtime-config、sync/manifest、Human 文件、workers spec、version）、`x-agentteams-minio-persisted`（`PUT channels/[ch]`，mock 固定 `true`）、`x-attention-skipped` / `x-attention-truncated`（可不发）。
- **请求体**：JSON 为主；multipart（字段 `file`）用于两个 `files/upload`、`POST workers/[name]/skills`、`POST /packages`；`PUT humans/[name]/files/…` 是原始字节（`application/octet-stream`，可为空体，如 `.keep`）。
- **query 透传**：`controllerUrl` 一律忽略；`GET /workers` 只认 `fields`、`team`，`fields` 取值非法 → 400（客户端据此回退全量读）。
- **列表信封**：workers 用 `{workers, total}`；teams / humans / managers 返回裸数组或 `{teams}` / `{humans}` / `{managers}` 均可，建议与真实夹具一致用裸数组。

### 12.8 开关与错误注入

| 开关 / 约定 | 效果 | 覆盖的 UI 分支 |
|---|---|---|
| 请求头 `x-mock-level`（取 1 / 2 / 3；或 `sessions` 映射） | 决定当前会话等级 | 12.6 全部 403；env 剥离 |
| `platform.healthy = false` | `healthz` → 503 文本；`status` → 502 `{"status":"unhealthy","controllerUrl":"…"}`；`infrastructure.controller.healthy:false` | 连接横幅、概览门控 |
| `platform.setupRequired = true` | `setup/status` → `{"setupRequired":true}` | SetupWizard |
| `platform.mode` / `version.kubeMode` | 切 `k8s`：`mode` 返回 `{"mode":"k8s","source":"env",…}`、`kubeMode:"incluster"` | 概览卡组合、「K8s 模式」徽标 |
| `toggles.stateless` | `agentspecs/*`、`infrastructure` → 501（1.9）；`mode.authMode:'stateless'` | 无状态降级 |
| `toggles.higressAdapterMode = 'external'` | Manager / Worker 创建与模型更新、wake / ensure-ready 可返回 409 / 503 `{error}`（1.10）；`infrastructure.higress.mode:'external'` | 外部 Higress 守卫 |
| `toggles.sharedMode` | 非 L3 保存后端配置 → 403 | 共享模式 |
| `toggles.nacosConfigured = false` | agentspecs → 400 `{"error":"Nacos 未配置"}` | 创建对话框无模板区 |
| `toggles.minioConfigured = false` | Worker / Team 文件、skills、packages → 503 `{"error":"MinIO 未配置"}`；team-tasks → 200 + `bucket:null` + `error` | 文件面板加载失败 |
| `toggles.projectsApiDegraded` | 由 projects API 的 mock 消费（不在本文范围）；为 true 时 team-tasks 才会被请求 | 任务看板降级路径 |
| team-tasks 清空 / 注入 | 把 board 置为空数组且 `scannedKeys:[]` →「MinIO 暂未发现任务数据」；设 `error` 字段 →「暂时无法读取任务」；把某任务 `status` 改为 `unknown` | 11.14 未覆盖项 |
| `_backendConfig` 清空 + `savedOnce:false` | `configured:false`、`mode:'first-launch'` | BackendSetupPage、嵌入式横幅 |
| 主机名含 `unreachable` / `auth` | `setup/backends/test` 返回「不可达」/「需鉴权」行 | 测试结果三态 |
| 无 scheme 的 `host:port` | 保存时返回 `warnings[{warning:'scheme_unresolved'}]` 并存为 `https://…` | 配置页警告 |
| compile 的 `team` 以 `-fail` / `-overbudget` 结尾 | 422 编译错误 / 首个角色 `budget_ok:false` | 编译失败、注入按钮禁用 |
| coding-cli `version:"0.0.0-fail"` | 任务 `failed` | 安装失败 |
| `PUT /humans/[name]` 返回 405（开关） | 客户端回退到 PATCH（7.1） | PUT→PATCH 兼容路径 |
| `ensure-ready` 返回 404（开关） | UI 隐藏该按钮 | 旧 Controller 兼容 |
| Worker 名单级降级 | 11.8 的「按 runtime / phase」表：非 qwenpaw → 各端点 404 / 400；休眠 → checkpoints 502、gateway-probe 502 | 各卡片的不可用提示 |

所有开关建议集中在一个调试端点或启动参数里（形式不在本文范围）；默认值见 11.2，默认状态下不出现任何 501 / 503。

### 12.9 实现优先级

1. **骨架**：会话等级解析、尾斜杠归一、三种 403 / 401 形状、`healthz` / `mode` / `setup/status` / `setup/backends`（10.4 首屏链路走通）。
2. **四张主表 + 派生**：workers（含 `fields` 投影、env 剥离）、teams（成员不变量与派生计数）、humans、managers、cluster-status、version、infrastructure。
3. **Worker 生命周期**：12.2 的迁移引擎、wake / sleep / ensure-ready / restart、删除 409 与延迟可见。
4. **配置面**：runtime-config（428 / 409）、member-config + surface（rev、`pendingRestart`、回滚）、tools、loops、coding-cli（202 任务）。
5. **运行面**：channels（读回一致、扫码）、approval、workspace-files、MinIO files / skills / plugins、chats / checkpoints / mcp（只读）。
6. **Team / Human 子资源**：attention、team files、modules 聚合与安装、Human 文件区（ETag、软删、回收站、配额）、sync。
7. **目录与 Millforge**：agentspecs、packages、millforge index、source / packs / compile / preflight / inject / rollback / injections。
8. **开关与错误注入**（12.8）、spec ETag 304、审计联动（1.7，若审计列表也被 mock）。

---

## 13 「未确定」汇总

下面是正文中所有标了「未确定」的点。它们的共同原因是：Dashboard 仓库里只有 BFF 与客户端，Controller / Worker 运行时 / Millforge connector 的实现不在源码树内，夹具与测试也没有覆盖。「mock 取值」一列是为了让 mock 可实现而做的选择，接入真实后端后应以实测为准。

### 13.1 Controller 行为（状态码、文案、初值）

| 位置 | 未确定的内容 | mock 取值 | 客户端是否依赖 |
|---|---|---|---|
| 1.4、3 章 `DELETE /workers/[name]` | 409 文案中 `member of team <name>` 以外的措辞 | `worker <w> is a member of team <t>; remove it from the team first` | 只依赖 `member of team <name>` 片段 |
| 2.2 | Worker 未入队时 `role` 的取值 | `''` | 否（只判 `team_leader`） |
| 3 章 `GET /workers` | `fields=spec` 与 `fields=status` 两个投影的精确字段划分 | 条目内的建议划分；两投影都带 `name` | 只依赖「按 name 合并、status 决定成员」 |
| 3 章 `POST /workers` | 重名时的状态码与文案；名称长度不合法时是 400 还是落到 `Failed` | 409 `{"message":"worker <name> already exists"}`；长度不合法 → 400 | 否（toast 原样显示） |
| 3 章 `POST /workers`、6 章 `POST /teams`、7.1 `POST /humans` | 创建成功的状态码（200 / 201） | 201 | 否（只看 `ok`） |
| 3 章 `GET /workers/[name]` | 404 的文案 | `{"message":"worker not found"}` | 否（错误映射按状态码 404，不按文案） |
| 3 章 wake / sleep / ensure-ready | 响应里 `phase` 的真实取值 | wake / ensure-ready → `Pending`，sleep → `Sleeping` | 否 |
| 4.1 `GET runtime-config` | 非 qwenpaw Worker 的状态码与文案 | 400 `{"message":"runtime-config is only supported for qwenpaw workers"}` | 否（非 qwenpaw 不渲染该面板） |
| 4.2 rollback | 未知 rev 的状态码 | 404 `{"error":"rev_not_found"}` | 否 |
| 4.4 loops | 内置模式目录的内容、`source` 取值 | 11.7 的自拟目录 | 只读 `id`、`name`、`slash_command` |
| 4.4 loops/status | `state` 的枚举（夹具仅 `idle`） | 只用 `idle` | 原样显示 |
| 5.2 chats | `content` 块类型中 `text`、`tool_call` 以外的取值 | 只用这两种 | 其他类型的渲染分支未覆盖 |
| 5.3 checkpoints | `kind` 中 `auto` 以外的字面量 | `snapshot`、`safety`（由 `summary` 键名反推） | 仅用于分组计数显示 |
| 5.9 plugins/install | 桥接安装请求里 `artifact` 的夹具值 | 取索引 `versions[v].artifacts[0].name` | 否（请求方向） |
| 6 章 `POST /teams` | 新团队的初始 `phase`；重名的状态码与文案 | `Pending` → 派生值；409 `{"message":"team <name> already exists"}` | 否 |
| 7.1 `POST /humans` | `accessibleTeams` / `accessibleWorkers` 引用不存在资源时的 400 文案；初始 `phase` | `{"message":"team <x> not found"}` / `{"message":"worker <x> not found"}`；`Pending` → `Active` | 否 |
| 7.1 `DELETE /humans/[name]` | 已删 Human 的文件接口返回码 | 404 | 否 |
| 7.2 `DELETE files` | 对目录路径的删除语义；`usedBytes` 是否随软删下降 | 递归移入回收站、每对象一条；下降（回收站不计配额） | 配额条会随之变化 |
| 8 章 `POST /managers` | 重名的状态码 | 409 `{"message":"manager <name> already exists"}` | 否 |
| 8 章 `PUT /managers/[name]` | `phase` 是否随 `state` 变化 | 不变 | 列表徽标取 `phase` |
| 8 章 `DELETE /managers/[name]` | 以其为 leader 的团队如何变化 | 不联动 | 否 |
| 8 章 restart | 重启的真实时序 | `Pending` 3–5s → `Running` | 否 |
| 9.4 `PUT source` | gitcode 的 `resolved_url` 模板 | `https://gitcode.com/<repo>.git` | 原样显示 |
| 9.4 inject | 409 的 body 形状；新建模式下团队不存在时是否自动建队 | `{"error":"soul differs; overwrite required"}`；不建队，新 Worker 以未入队状态创建 | 409 只取文案 |
| 9.4 rollback | 无备份时的状态码 | 404 `{"error":"no backup"}` | 否 |
| 10.1 healthz | Controller 宕机时 BFF 的确切状态码 / body | 503 + 文本 `unhealthy` | 只需「非 ok」 |
| 10.1 cluster-status | `totalHumans` 是否计入 `systemAdmin` 行 | 计入（seed 为 5） | 概览数字 |
| 6 章 / 11.4 / 12.3 | 团队 `phase` 的推导规则、`message` 的生成规则 | 12.3 的自拟规则 | 徽标与提示文案 |
| 6 章 modules / 11.9 | 团队模块读端点的聚合口径 | 11.9 的自拟规则 | 表格行与 `errors` 提示 |
| 11.8 | 非 qwenpaw / 未就绪 Worker 上各运行面端点的真实返回 | 11.8 的表 | 决定显示哪种降级提示 |
| 8 章 logs / 11.11 | `LogLine.level` 的取值集合（夹具仅 `info`） | 另用 `warn`、`error` | 着色 |

### 13.2 Dashboard 源码内未能确认的点

| 位置 | 未确定的内容 | 对移植 / mock 的影响 |
|---|---|---|
| 4.1 runtime-config/restart | `WorkerRestartEffectivePanel` 的挂载点（非测试源码中无 import） | 该组件可能是死代码；路由仍被另外两个调用方使用，mock 照常实现 |
| 5.1 channels | 非可选 catch-all `[...rest]` 在真实部署下是否匹配裸 `/channels`（未做运行时验证） | mock 必须在 `/channels` 与 `/channels/` 上返回列表 |
| 9.2 agentspecs/detail | 夹具中 `soul` 的确切全文 | 用任意 Markdown 文本 |
| 10.1 healthz | store `checkConnection` 的周期复查间隔 | 无；15s 的 `useAgentTeamsStatus` 轮询已足够驱动健康开关的可见性 |
| 10.3 `POST setup/backends` | 服务端何时返回 `already-configured`（客户端有映射，当前路由源码未见该分支） | mock 不返回该值 |

### 13.3 mock 自行构造的内容（不是「未确定」，但不可当作真实契约）

- seed 中各 runtime 的镜像名、`exposedPorts[].domain` 的格式、Manager `matrixUserID` 的命名、coding-cli 的 `path` 与默认安装版本、hermes surface 的全部字段、openclaw surface 中夹具以外的 face、pack 条目的 `applies_to` / `budget`、各类文件内容（11.1 已逐条标注「自拟」）。
- `setup/backends` 响应里 `effective` / `switched` 的值类型（按客户端用法定为 URL 字符串 / 布尔，10.3）。
- 12.2 的全部延迟数值（3–5s 等）、`Failed` 粘性规则、`Updating` 期间的覆盖规则；12.4 中 409 / 412 的 `message` 与 `code` 文案；12.6 中回收站彻底删除的 403 body。
- 12.8 的全部开关与触发约定（`-fail` / `-overbudget` 后缀、`0.0.0-fail` 版本、主机名关键字、`x-mock-level` 头）。

这些内容只服务于「让每个 UI 分支可达」，Vue 端代码不应对其中任何字面量做判断。

