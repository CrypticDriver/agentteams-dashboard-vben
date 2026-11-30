# 04 · 平台类 BFF 接口契约（模型/网关/MCP/技能/存储/项目/任务/编码执行/HITL/审计/Tracing/可观测/回放/日志/语音/问天）

> 来源：`<源端仓库>`（AgentTeams Dashboard v1.4.1，Next.js）。
> 本文是「浏览器 → BFF」契约的规格说明，供实现**有状态 mock server** 使用。只读调研，未改动源码。
> 约定：路径、标识符、JSON 字段保持源码原样；凡源码中无法确认的内容标注「未确定」，不做推测。
> 文中「L1/L2/L3」指 Dashboard 会话权限等级（1=只读，2=操作，3=管理员），见 §1.2。

## 0. 范围与索引

### 0.1 覆盖范围

`src/app/api/agentteams/` 下以下目录的全部 `route.ts`（共 **58 个路由文件、76 个 route+method**，已用脚本对 `export async function GET|POST|PUT|DELETE` 逐文件核数）：

`models/**`、`sglang-models/**`、`model-access-tables/**`、`gateway/**`、`mcps/**`、`mcp-catalog/**`、`skills/**`、`storage/**`、`projects/**`、`tasks/**`、`coding-runs/**`、`hitl/**`、`audit/**`、`traces/**`、`observability/**`、`replay/**`、`logs/**`、`debug-log/**`、`speech/**`、`wen-tian/**`。

`src/app/api/agentteams/` 根目录下的非路由文件：

| 文件 | 作用 | 是否有浏览器契约 |
|---|---|---|
| `proxy-helper.ts` | 所有「纯代理」路由的公共转发器（§1.3） | 间接（决定响应头/错误体） |
| `external-model-binding-guard.ts` | worker/manager 写路由用的守卫：外部 Higress 模式下模型别名未绑定 → `409 {error}`；绑定信息不可用 → `503` | 属 workers/managers 文档范围，此处仅登记 |
| `*.test.ts` | 测试 | 否 |

不在本文范围（另有文档）：`workers`、`teams`、`team-tasks`、`humans`、`managers`、`members`、`runtimes`、`packages`、`agentspecs`、`millforge`、`status`、`cluster-status`、`infrastructure`、`version`、`healthz`、`mode`、`setup`。

与本文 UI 强相关但**不在本目录**的接口（仅交叉引用，不展开）：

- 模型提供商 / AI 路由的 CRUD 走 `/api/higress/ai-providers`、`/api/higress/ai-routes`（客户端 `src/lib/higress-api.ts`，hook `src/hooks/use-agentteams-models.ts`）。本文的 `models/probe`、`sglang-models`、`gateway/*` 只是模型页的辅助接口。
- 「文件 / 回收站 / 配额」页面走 `/api/agentteams/humans/[name]/{files, files/[...path], quota, trash, trash/[id], trash/[id]/restore, sync/*}`（客户端 `src/lib/human-files-api.ts`）。本文的 `storage/**` 是桶级对象存储接口。
- HITL 待办项（`HitlConfirmation`）与循环定义（`LoopDefinition`）来自 Matrix 房间事件，不是 BFF 接口；本文只有 `hitl/audit` 这一条写审计的路由。

### 0.2 路由总表（76 条）

| # | METHOD 路径（前缀 `/api/agentteams`） | 实现方式 | BFF 权限门槛 |
|---|---|---|---|
| 1 | POST `/models/probe` | BFF 直连外部 LLM | 无（仅登录） |
| 2 | GET `/sglang-models` | BFF 直连 SGLang | 无 |
| 3 | GET `/model-access-tables` | 代理 Controller | 无 |
| 4 | GET `/gateway/ai-routes` | 代理 Controller | 无（Controller 可能 403） |
| 5 | GET `/gateway/consumers` | 代理 Controller | 无 |
| 6 | POST `/gateway/consumers` | 代理 Controller | L3 (`create`) |
| 7 | DELETE `/gateway/consumers/[id]` | 代理 Controller | L3 (`delete`) |
| 8 | POST `/gateway/consumers/[id]/bind` | 代理 Controller | L3 (`update`) |
| 9 | GET `/mcp-catalog` | 代理 Controller | 无 |
| 10 | GET `/mcps` | MinIO | 无 |
| 11 | POST `/mcps` | MinIO | L3 (`create`) |
| 12 | GET `/mcps/[name]` | MinIO | 无 |
| 13 | PUT `/mcps/[name]` | MinIO | L3 (`update`) |
| 14 | DELETE `/mcps/[name]` | MinIO | L3 (`delete`) |
| 15 | POST `/mcps/test` | BFF 直连 MCP Server | L1 (`view`) |
| 16 | GET `/skills` | MinIO | 无 |
| 17 | POST `/skills` | MinIO（multipart） | L3 (`create`) |
| 18 | GET `/skills/[name]` | MinIO | 无 |
| 19 | PUT `/skills/[name]` | MinIO | L3 (`update`) |
| 20 | DELETE `/skills/[name]` | MinIO | L3 (`delete`) |
| 21 | GET `/skills/[name]/download` | MinIO → ZIP | 无 |
| 22 | GET `/skills/nacos/[name]/download` | Nacos/MinIO → ZIP | 无 |
| 23 | GET `/skills/nacos/config` | MinIO | L1 (`view`) |
| 24 | PUT `/skills/nacos/config` | MinIO | L3 (`update`) |
| 25 | GET `/skills/nacos/events` | SSE | 无 |
| 26 | POST `/skills/nacos/full-sync` | Nacos → MinIO | L3 (`update`) |
| 27 | GET `/skills/nacos/status` | 内存状态 | 无 |
| 28 | POST `/skills/nacos/sync` | Nacos → MinIO | L3 (`update`) |
| 29 | GET `/storage/buckets` | MinIO | L1 (`view`) |
| 30 | POST `/storage/buckets` | MinIO | L3 (`create`) |
| 31 | DELETE `/storage/buckets/[bucket]` | MinIO | L3 (`delete`) |
| 32 | POST `/storage/buckets/[bucket]/bulk-delete` | MinIO | L3 (`delete`) |
| 33 | GET `/storage/buckets/[bucket]/objects` | MinIO | L1 (`view`) |
| 34 | DELETE `/storage/buckets/[bucket]/objects/[...key]` | MinIO | L3 (`delete`) |
| 35 | GET `/storage/buckets/[bucket]/stats` | MinIO | 无 |
| 36 | GET `/storage/download` | MinIO → 二进制流 | L1 (`view`) |
| 37 | GET `/storage/presign` | MinIO | L1 (`view`) |
| 38 | POST `/storage/presign` | MinIO | L3 (`create`) |
| 39 | POST `/storage/upload` | MinIO（原始字节体） | L3 (`create`) |
| 40 | GET `/projects` | 代理 Controller（降级为 200） | 无 |
| 41 | GET `/projects/[id]/workflow` | 代理 | 无 |
| 42 | GET `/projects/[id]/attention` | 代理 | 无 |
| 43 | GET `/projects/[id]/events` | 代理 | 无 |
| 44 | GET `/projects/[id]/history` | 代理 | 无 |
| 45 | GET `/projects/[id]/history/[ts]` | 代理 | 无 |
| 46 | GET `/projects/[id]/meta` | 代理（透传 ETag） | 无 |
| 47 | PUT `/projects/[id]/meta` | 代理（If-Match） | 无（BFF 不设门槛） |
| 48 | POST `/projects/[id]/pause` | 代理 | L3 (`update`) |
| 49 | POST `/projects/[id]/resume` | 代理 | L3 (`update`) |
| 50 | POST `/projects/[id]/replan` | 代理 | L3 (`update`) |
| 51 | POST `/projects/[id]/tasks/[taskId]/cancel` | 代理 | L3 (`update`) |
| 52 | GET `/projects/[id]/tasks/[taskId]/artifact` | 代理（流式二进制） | 无 |
| 53 | GET `/projects/[id]/signal-events` | 代理 | 无 |
| 54 | GET `/projects/[id]/spawns` | 代理 | 无 |
| 55 | GET `/projects/[id]/spawns/[sessionId]/messages` | 代理 | 无 |
| 56 | GET `/tasks/[id]/meta` | 代理（透传 ETag） | 无 |
| 57 | PUT `/tasks/[id]/meta` | 代理（If-Match） | 无（BFF 不设门槛） |
| 58 | GET `/coding-runs` | 代理 | 无 |
| 59 | GET `/coding-runs/[taskID]/runs/[run]` | 代理（text 或 JSON） | 无 |
| 60 | POST `/hitl/audit` | BFF 本地审计日志 | 无 |
| 61 | GET `/audit` | Controller 优先，回落本地 | L2 |
| 62 | POST `/audit` | BFF 本地审计日志 | L3 (`manage`) |
| 63 | POST `/replay/export` | Matrix 导出 → 本地文件 | 登录 + Matrix token |
| 64 | GET `/replay/export` | 本地文件 | `?room=` 需 L2；`?id=` 无 |
| 65 | GET `/traces` | Controller / AgentLoop | 登录（按资源范围过滤） |
| 66 | GET `/traces/[traceId]` | Controller / AgentLoop | 登录 |
| 67 | GET `/observability` | 代理 Controller | L3 |
| 68 | PUT `/observability` | 代理 Controller | L3 |
| 69 | POST `/observability` | 代理 Controller | L3 |
| 70 | GET `/logs/[component]` | Docker API | L3 (`manage`) |
| 71 | POST `/debug-log` | 生成 ZIP | L3 (`manage`) |
| 72 | POST `/wen-tian/logs` | SSE over POST | L3 (`manage`) |
| 73 | GET `/speech` | 本地配置 | 登录 |
| 74 | POST `/speech` | 外部 ASR（原始 WAV 体） | L2 |
| 75 | GET `/speech/config` | 本地配置 | L3 |
| 76 | PUT `/speech/config` | 本地配置 | L3 |

---

## 1. 通用约定（mock 必须统一实现）

### 1.1 登录态与身份头

- `middleware` 对所有 `/api/agentteams/*` 做登录校验，未登录一律 **401** `{"error":"Unauthorized"}`。公开路径只有 `setup/ensure-ai`、`setup/backends`、`mode`、`healthz`（均不在本文范围）。
- 通过后中间件向路由注入 `x-agentteams-user`（用户名）与 `x-agentteams-user-level`（`1|2|3`）。路由内的 401 分支（如 `{"error":"请先登录"}`）只在身份头缺失时触发，正常浏览器流量先被中间件的 401 拦下。
- `AGENTTEAMS_AUTH_DISABLED=true` 时注入合成身份 `local-admin` / level 3，并在响应加 `x-agentteams-auth-mode: disabled`。
- mock 建议：会话 → `{name, level}`；本文所有「L1/L2/L3」判断都基于这个 level。

### 1.2 等级权限（`enforceLevelOnlyRbac`）

等级 → 允许动作（`rbac-engine`）：

| level | 允许的 action |
|---|---|
| 1 | `view` |
| 2 | `view`、`wake`、`sleep`、`ensure-ready` |
| 3 | 全部（含 `create`、`update`、`delete`、`manage`） |

因此本文中标注 `create/update/delete/manage` 的门槛**实际都要求 L3**；标注 `view` 的门槛 L1 即可通过。

拒绝时统一返回 **403**：

```json
{
  "success": false,
  "error": "权限等级 1 不允许 \"create\" mcp 操作",
  "action": "create",
  "resourceType": "mcp",
  "resourceName": "github-mcp"
}
```

格式：`error = 权限等级 {level} 不允许 "{action}" {resourceType} 操作`。拒绝同时写一条本地审计（`entity_type:'system'`、`action:'rbac.deny.{action}'`、`severity:'warning'`）。请求没有身份头时该函数直接放行（mock 中不会出现，因为中间件已拦）。

个别路由不走该函数而是自己判断等级，403 体不同（见 `audit`、`observability`、`speech`、`replay/export` 各条目）。

### 1.3 纯代理路由（`proxyToAgentTeams`）的公共行为

- 上游是 AgentTeams Controller（`/api/v1/...`）。BFF 超时 10s（个别 30s），多地址故障转移。
- 成功响应统一附加：`cache-control: no-store, no-cache, must-revalidate, proxy-revalidate`、`pragma: no-cache`、`expires: 0`。
- 上游 204 → BFF 也回 204 无体。
- 上游非 2xx：**状态码与 JSON 体原样透传**。Controller 错误体形如 `{"message":"..."}` 或 `{"error":"..."}`；meta 冲突为 `{"code":"conflict"|"ambiguous_task","message":"..."}`。
- 全部地址不可达 → **502** `{"error":"后端地址全部不可达 (all N backend address(es) unreachable)","details":[{"url":"...","error":"..."}]}`。
- 上游返回 HTML → **502** `{"message":"上游返回了 HTML 页面而非 API 数据（…）","upstream_status":<n>}`。
- 条件 GET：对上游 `/api/v1/version`、`/api/v1/skills`、`/api/v1/mcp-servers`、`/api/v1/gateway/ai-routes`、`/api/v1/workers?fields=spec`，BFF 生成弱 ETag `W/"<32hex>.<base64url>"`、`Vary: Authorization, Cookie`，命中 `If-None-Match` 回 304。本文涉及 #4、#9 两条；浏览器端均用 `cache:'no-store'` 的裸 `fetch`，mock **可以不实现 304**。
- `?controllerUrl=` 查询参数只对 L3/登录前有效，转发前一律剥离。mock 忽略即可。
- **写操作自动审计**：经代理的 POST/PUT/PATCH/DELETE，在拿到上游响应后追加一条本地审计（无身份头不记）。路径片段含 `/probe`、`/presign`、`/test`、`/ensure-ai`、`/login`、`/status` 的不记。派生规则（`auditMutationFromPath`）：
  - `entity_type`：上游路径里出现 `workers|teams|managers|humans` 段则为对应单数，否则 `system`；
  - `entity_name`：实体段后的第一段；没有实体段时为**整条上游路径**；
  - `action`：实体段后多于 1 段时取最后一段，否则 `POST→create`、`PUT/PATCH→update`、`DELETE→delete`；
  - `details`：`"{METHOD} {上游路径} → upstream {status}"`；`severity`：`<400` 为 `info`，否则 `warning`。
  - 例：项目暂停产生 `{"entity_type":"system","entity_name":"/api/v1/projects/proj-20260820-121657/pause","action":"create","details":"POST /api/v1/projects/proj-20260820-121657/pause → upstream 200","severity":"info"}`（`entity_name`/`details` 中是否带查询串：未确定）。

### 1.4 无状态部署降级（501）

仅当 `DASHBOARD_STATELESS=1` 且未配置 `AGENTTEAMS_AUTH_TOKEN[_FILE]` 时，下列前缀直接返回 **501**：

```json
{
  "success": false,
  "error": "「对象存储（MinIO）」需要服务端凭据，当前为无状态部署（服务端零凭据），该功能不可用",
  "code": "STATIC_MODE_UNAVAILABLE",
  "capability": "storage"
}
```

| 路径前缀 | capability | label |
|---|---|---|
| `/api/agentteams/storage/` | `storage` | 对象存储（MinIO） |
| `/api/agentteams/wen-tian/logs` | `logs` | 节点日志 |
| `/api/agentteams/logs/` | `logs` | 组件日志 |
| `/api/agentteams/debug-log` | `logs` | 调试日志 |
| `/api/agentteams/skills/nacos` | `nacos` | Nacos 技能目录 |
| `/api/agentteams/models/probe` | `sglang` | SGLang 模型探测 |

（另有 `/api/higress/ai-routes`、`/api/higress/ai-providers` → `gateway`，`/api/agentteams/agentspecs/` → `nacos`，`/api/agentteams/infrastructure` → `infrastructure`，不在本文范围。）mock 默认不启用，建议留一个开关用于验证降级 UI。

### 1.5 客户端的错误解析约定（决定 mock 错误体必须长什么样）

- `proxyRequest<T>(path)`（`src/lib/agentteams-api.ts`）：`fetch('/api/agentteams' + path)`；非 2xx 抛 `ApiError("API Error {status}: {响应文本}")`；204 → `undefined`；成功响应必须是 JSON content-type。
- `requestJson` / `extractErrorDetail`（`src/lib/api-base.ts`）：从错误体取 `message`，其次 `error`。
- 多个裸 `fetch` 调用方在非 2xx 时先 `res.json()`（如 `createSkill`、`testMcpServer`、`tracing-section`、`tracing-settings-dialog`）。**mock 的所有错误响应都必须是 JSON 体**，否则前端抛解析异常而不是业务提示。

### 1.6 mock 实现总则

1. 所有 GET 必须反映此前写操作的结果（验收关注「配置保存后确实生效」）。
2. 每个带门槛的写路由，用 L1/L2 会话调用必须返回 §1.2 的 403 体且**不改状态**。
3. 上传/下载必须是真实字节往返：上传的字节，下载时逐字节取回，响应头按各条目给出。
4. 本文「状态效果」一栏给出的是 mock 的建议实现；凡属建议而非源码事实处会明确写「建议」。

---

## 2. 路由条目

条目格式：调用方 → 请求 → 响应 → 权限 → 状态效果。响应示例中标「取自测试」的来自源码测试夹具，标「按类型构造」的是依据源码类型拼出的合法样例。

### A. 模型与网关

#### 1. `POST /api/agentteams/models/probe`

- **调用方**：`src/components/dashboard/sections/models-section.tsx:216`（模型页「测试连接」，裸 fetch）。
- **请求**：`Content-Type: application/json`

  | 字段 | 类型 | 必填 | 说明 |
  |---|---|---|---|
  | `type` | string | 否，默认 `'openai'` | 提供商类型，决定默认 Base URL |
  | `protocol` | string | 否，默认 `'openai/v1'` | |
  | `token` | string | **是** | API Key |
  | `baseUrl` | string | 否 | 自定义地址，经 SSRF 校验 |

  校验（均为 400，体 `{"success":false,"message":"..."}`）：
  - 体不是 JSON → `请求体格式错误`
  - 无 `token` → `请先输入 API Key`
  - `baseUrl` SSRF 校验失败 → 对应提示（具体文案未确定）
  - `type` 不在内置表且无 `baseUrl` → `不支持的提供商类型: {type}，请提供自定义 Base URL`

  内置 `type`：`openai, azure, claude, qwen, deepseek, gemini, groq, grok, openrouter, ollama, vllm, moonshot, baichuan, yi, zhipuai, baidu, hunyuan, stepfun, minimax, spark, mistral, cohere, doubao, together-ai, github, bedrock, vertex, cloudflare, coze`。
- **响应**：校验通过后**恒为 200**，探测结果在体里：

  ```ts
  { success: boolean; message: string; latencyMs: number }
  ```

  `message` 取值：`连接成功 (HTTP 200)` / `认证失败 (HTTP 401)，请检查 API Key 是否正确` / `请求失败 HTTP {status}: {上游体前 120 字}` / `连接超时 (15s)，请检查网络或 API 端点地址` / `连接失败: {原因}`。

  ```json
  { "success": false, "message": "认证失败 (HTTP 401)，请检查 API Key 是否正确", "latencyMs": 212 }
  ```
- **权限**：无等级门槛。无状态降级时 501（§1.4）。
- **状态效果**：无状态变更，不写审计。mock 建议按 token 规则出结果：`sk-bad*` → 认证失败；`sk-timeout*` → 超时；其余成功。

#### 2. `GET /api/agentteams/sglang-models`

- **调用方**：`useSglangModels()`，`src/hooks/use-agentteams-models.ts:90`（60s 轮询；被 `src/hooks/use-model-selection.ts:54` 用于模型选择器）。
- **请求**：无参数。
- **响应**：

  ```ts
  interface SglangModelsResponse { enabled: boolean; models: string[]; error?: string }
  ```

  - 未配置 `AGENTTEAMS_SGLANG_URL` → 200 `{"enabled":false,"models":[]}`
  - SGLang 不可达 → 503（带 `error`）；SGLang 非 2xx → 502，`error: "SGLang responded with HTTP {status}"`
  - 客户端对任何非 2xx 都按 `{enabled:true, models:[]}` 处理。

  ```json
  { "enabled": true, "models": ["glm-5.2", "qwen3-coder-plus"] }
  ```
- **权限**：无。
- **状态效果**：只读，返回 seed。

#### 3. `GET /api/agentteams/model-access-tables`

- **调用方**：`listModelAccessTables()`，`src/lib/agentteams-api.ts:1265`；UI `src/components/dashboard/sections/humans/human-model-access-dialog.tsx:389`。
- **请求**：无参数。纯代理 → `/api/v1/model-access-tables`。
- **响应**：客户端兼容多种形状：字符串数组、对象数组、或 `{items|tables|names: [...]}`。上游 404，或 500 且文本含 `no matches for kind…ModelAccessTable` 时客户端降级为 `{supported:false, tables:[]}`。对象元素的字段集合：未确定（Controller 侧定义）。

  ```json
  ["default", "restricted"]
  ```
- **权限**：BFF 无门槛。
- **状态效果**：只读，返回 seed。

#### 4. `GET /api/agentteams/gateway/ai-routes`

- **调用方**：`useGatewayRouteCatalog()`，`src/hooks/use-gateway-route-catalog.ts:51`；UI `models-section.tsx`（Higress Console 会话失效时的只读兜底面板）。
- **请求**：无参数。纯代理 → `/api/v1/gateway/ai-routes`（带 §1.3 的条件 GET）。
- **响应**：

  ```ts
  interface GatewayRouteUpstream { provider: string; weight?: number }
  interface GatewayRouteInfo { name: string; upstreams?: GatewayRouteUpstream[]; allowedConsumers?: string[] }
  // 200
  { routes?: GatewayRouteInfo[] }
  ```

  客户端分支：404 → 面板隐藏（`off`）；403 → 显示无权限提示（`noAccess`）；其他非 2xx → 空列表。

  ```json
  {
    "routes": [
      { "name": "default-ai-route", "upstreams": [{ "provider": "qwen", "weight": 80 }, { "provider": "deepseek", "weight": 20 }], "allowedConsumers": ["manager", "worker-sysdev-coder"] }
    ]
  }
  ```
- **权限**：BFF 无门槛。hook 注释称该端点「L1-only」、低权限调用方得到 403；注释里的 L1/L2 与 Dashboard 等级 1/2/3 的对应关系：未确定。mock 建议默认对所有登录用户返回 200，并提供返回 403/404 的开关以覆盖两个分支。
- **状态效果**：只读。建议由 Higress 路由 seed 派生，保证与模型页一致。

#### 5. `GET /api/agentteams/gateway/consumers`

- **调用方**：`agentteamsApi.listConsumers()`（`agentteams-api.ts:1695`）→ `useConsumers()`，`src/hooks/use-agentteams-consumers.ts:9`；UI `models-section.tsx`。
- **请求**：无。纯代理 → `/api/v1/gateway/consumers`。
- **响应**：客户端接受数组或 `{consumers: [...]}`。

  ```ts
  interface ConsumerResponse { name: string; consumer_id?: string; api_key?: string; status?: string }
  ```

  ```json
  [
    { "name": "manager", "consumer_id": "c-manager", "status": "bound" },
    { "name": "worker-sysdev-coder", "consumer_id": "c-sysdev-coder", "status": "bound" }
  ]
  ```

  （`status` 的取值集合：未确定。）
- **权限**：无。
- **状态效果**：返回当前 consumer 集合。

#### 6. `POST /api/agentteams/gateway/consumers`

- **调用方**：`agentteamsApi.createConsumer()`（`agentteams-api.ts:1701`）→ `src/hooks/use-agentteams-mutations.ts:376`。
- **请求**：JSON

  ```ts
  interface CreateConsumerRequest { name: string; credential_key?: string }
  ```

  BFF 不校验，原样转发 `/api/v1/gateway/consumers`。
- **响应**：`ConsumerResponse`（Controller 返回的状态码是 200 还是 201：未确定）。

  ```json
  { "name": "ci-bot", "consumer_id": "c-ci-bot", "api_key": "sk-mock-7f3a…", "status": "created" }
  ```
- **权限**：`enforceLevelOnlyRbac('create','gateway.consumer','new')` → 需 L3；否则 §1.2 的 403。
- **状态效果**：新增 consumer；后续 #5 可见。追加代理审计（`system` / `create`）。重名时的上游行为：未确定（mock 建议 409 `{"message":"consumer already exists"}`）。

#### 7. `DELETE /api/agentteams/gateway/consumers/[id]`

- **调用方**：`agentteamsApi.deleteConsumer(id)`（`agentteams-api.ts:1707`）→ `use-agentteams-mutations.ts:401`。
- **请求**：无体。转发 `DELETE /api/v1/gateway/consumers/{id}`。
- **响应**：透传（204 或 JSON；具体：未确定）。mock 建议 204。
- **权限**：`('delete','gateway.consumer',id)` → L3。
- **状态效果**：删除 consumer；不存在时建议 404 `{"message":"consumer not found"}`。追加代理审计（`delete`）。

#### 8. `POST /api/agentteams/gateway/consumers/[id]/bind`

- **调用方**：`agentteamsApi.bindConsumer(id)`（`agentteams-api.ts:1704`）→ `use-agentteams-mutations.ts:418`；`src/lib/configure-manager-model.ts:33`（固定调用 `bindConsumer('manager')`）。
- **请求**：无体（BFF `forwardBody:false`）。转发 `POST /api/v1/gateway/consumers/{id}/bind`。
- **响应**：透传；形状未确定。mock 建议返回更新后的 `ConsumerResponse`。
- **权限**：`('update','gateway.consumer',id)` → L3。
- **状态效果**：把该 consumer 标记为已绑定（建议 `status:"bound"`），并加入各 AI 路由的 `allowedConsumers`（#4 可见）。追加代理审计。

### B. MCP

两套数据源，UI 把它们按 `name` 拼接：

- **登记表**（#10–#14）：BFF 直接读写 MinIO 对象 `mcp-servers/{name}.json`，可 CRUD。
- **部署目录**（#9）：Controller 只读目录，带「哪些 Worker 接入了该 Server」与 `trusted` 标记。

#### 9. `GET /api/agentteams/mcp-catalog`

- **调用方**：`useMcpCatalog()`，`src/hooks/use-mcp-catalog.ts:51`；UI `sections/mcps/mcp-servers-section.tsx:23`（「接入 Worker」列）、`sections/workers/worker-create-dialog.tsx:6`（`trusted` 的 Server 在新建 Worker 时默认勾选）。
- **请求**：无。纯代理 → `/api/v1/mcp-servers`（条件 GET）。
- **响应**：

  ```ts
  interface MCPWorkerRef { name: string; team?: string }
  interface MCPCatalogServer {
    name: string;
    source?: string;      // 'registry' | 'worker-spec' | 'both'
    transport?: string;
    url?: string;
    timeout?: number;
    trusted?: boolean;
    workers?: MCPWorkerRef[];
  }
  // 200
  { servers?: MCPCatalogServer[] }
  ```

  404（旧 Controller）→ 客户端隐藏该列；其他非 2xx → 空。

  ```json
  {
    "servers": [
      { "name": "github-mcp", "source": "both", "transport": "streaminghttp", "url": "https://mcp.example.com/github", "trusted": true, "workers": [{ "name": "sysdev-coder", "team": "sysdev" }] },
      { "name": "legacy-search", "source": "worker-spec", "transport": "sse", "url": "http://search.internal:8080/sse", "workers": [{ "name": "alice" }] }
    ]
  }
  ```
- **权限**：BFF 无门槛。
- **状态效果**：建议由「登记表 ∪ Worker spec 中引用的 Server」实时派生：登记表新增/删除后此处同步变化；`trusted` 为 seed 固定属性（Controller 如何判定 `trusted`：未确定）。

#### 10. `GET /api/agentteams/mcps`

- **调用方**：`agentteamsApi.listMcpServers()`（`agentteams-api.ts:1920`）→ `useMcpServers()`（`src/hooks/use-agentteams-mcps.ts:10`）；UI `mcps/mcp-servers-section.tsx:22`、`mcps/mcp-selector.tsx:16`、`resource-center-section.tsx:5`。
- **请求**：无。
- **响应**：200 `{ servers: McpServerConfig[] }`，按 `name` 升序。MinIO 未配置 → 503 `{"error":"MinIO 未配置"}`；MinIO 异常 → 502 `{"error":"..."}`。

  ```json
  {
    "servers": [
      { "name": "filesystem-sse", "url": "http://mcp-fs.internal:9000/sse", "transport": "sse", "type": "sse-proxy", "timeout": 30, "headers": { "Authorization": "Bearer fs-token" }, "description": "团队共享盘只读访问", "createdAt": "2026-10-02T03:10:00.000Z", "updatedAt": "2026-10-20T08:00:00.000Z" },
      { "name": "github-mcp", "url": "https://mcp.example.com/github", "transport": "streaminghttp", "description": "GitHub 代码与 PR", "createdAt": "2026-09-18T06:00:00.000Z", "updatedAt": "2026-09-18T06:00:00.000Z" }
    ]
  }
  ```
- **权限**：无。
- **状态效果**：返回登记表当前内容。

#### 11. `POST /api/agentteams/mcps`

- **调用方**：`agentteamsApi.createMcpServer()`（`agentteams-api.ts:1926`）→ `useCreateMcpServer()`（`use-agentteams-mcps.ts:32`）；UI `mcps/mcp-server-dialog.tsx:24`。
- **请求**：JSON

  | 字段 | 类型 | 必填 | 校验 |
  |---|---|---|---|
  | `name` | string | 是 | `/^[A-Za-z0-9][A-Za-z0-9._-]*$/` |
  | `url` | string | 是 | 合法 `http(s)://` |
  | `transport` | `'sse' \| 'streaminghttp'` | 是 | |
  | `type` | `'streamable-http-proxy' \| 'sse-proxy' \| 'rest-to-mcp'` | 否 | |
  | `timeout` | number | 否 | |
  | `headers` | `Record<string,string>` | 否 | |
  | `description` | string | 否 | |

  处理顺序与错误（体均为 `{"error":"..."}`）：
  1. 体不是 JSON → 400 `请求体格式错误`
  2. 权限门槛（见下）
  3. 名称不合法 → 400 `MCP 服务器名称不合法（仅允许字母、数字、点、下划线、连字符）`
  4. URL 不合法 → 400 `MCP 服务器 URL 须为有效的 HTTP(S) 地址`
  5. transport 不合法 → 400 `transport 须为 "sse" 或 "streaminghttp"`
- **响应**：**201** `{ success: true, ...McpServerConfig }`（`createdAt = updatedAt = now` ISO）。

  ```json
  { "success": true, "name": "jira-mcp", "url": "https://mcp.example.com/jira", "transport": "streaminghttp", "description": "工单查询", "createdAt": "2026-11-30T02:00:00.000Z", "updatedAt": "2026-11-30T02:00:00.000Z" }
  ```
- **权限**：`('create','mcp',name)` → L3。
- **状态效果**：写入 `mcp-servers/{name}.json`。**源码没有重名检查——同名直接覆盖，不返回 409**；mock 必须保持该行为（覆盖时 `createdAt` 也被重置为 now）。不经过代理，无自动审计。

#### 12. `GET /api/agentteams/mcps/[name]`

- **调用方**：`agentteamsApi.getMcpServer(name)`（`agentteams-api.ts:1923`）→ `useMcpServer()`（`use-agentteams-mcps.ts:21`，失败吞为 `null`）。
- **请求**：路径参数 `name`。
- **响应**：200 `McpServerConfig`；名称不合法 → 400 `{"error":"Invalid MCP server name"}`；不存在 → 404 `{"error":"MCP 服务器不存在"}`。
- **权限**：无。
- **状态效果**：只读。

#### 13. `PUT /api/agentteams/mcps/[name]`

- **调用方**：`agentteamsApi.updateMcpServer()`（`agentteams-api.ts:1941`）→ `useUpdateMcpServer()`（`use-agentteams-mcps.ts:43`）；UI `mcps/mcp-server-dialog.tsx`。
- **请求**：JSON，部分更新（`url?`、`transport?`、`type?`、`timeout?`、`headers?`、`description?`）；`name` 不可改。`url` 存在但不合法 → 400 `{"error":"URL 须为有效的 HTTP(S) 地址"}`；不存在 → 404 `{"error":"MCP 服务器不存在"}`。
- **响应**：200 `{ success: true, ...合并后的 McpServerConfig }`，`updatedAt = now`，`createdAt` 保留。
- **权限**：`('update','mcp',name)` → L3。
- **状态效果**：合并写回；#10/#12 立即可见。

#### 14. `DELETE /api/agentteams/mcps/[name]`

- **调用方**：`agentteamsApi.deleteMcpServer()`（`agentteams-api.ts:1956`）→ `useDeleteMcpServer()`（`use-agentteams-mcps.ts:53`）；UI `mcps/mcp-servers-section.tsx:22`。
- **请求**：无体。
- **响应**：200 `{"success":true}`（客户端会 `await r.json()`，**必须有 JSON 体**）。名称不合法 → 400 `{"error":"Invalid MCP server name"}`。源码只在 MinIO 抛出 `NoSuchKey` 时回 404 `{"error":"MCP 服务器不存在"}`；MinIO 删除不存在的对象是否抛该错：未确定（mock 建议不存在时仍回 200）。
- **权限**：`('delete','mcp',name)` → L3。
- **状态效果**：删除登记项。

#### 15. `POST /api/agentteams/mcps/test`

- **调用方**：`agentteamsApi.testMcpServer()`（`agentteams-api.ts:1970`）；UI `mcps/mcp-servers-section.tsx:66`（列表行「测试」）、`mcps/mcp-server-dialog.tsx:24`（`useTestMcpServer`）。
- **请求**：JSON `{ url: string; transport: string; headers?: Record<string,string>; timeout?: number }`。`timeout` 默认 10000ms，上限 30000ms。
  - 体不是 JSON → 400 `{"success":false,"message":"请求体不是合法 JSON"}`
  - URL 不合法 → 400 `{"success":false,"message":"MCP Server 地址不合法（需以 http:// 或 https:// 开头）"}`
- **响应**：200

  ```ts
  interface McpTestResult { success: boolean; message: string; statusCode?: number; latencyMs?: number }
  ```

  `message` 样式：`连接成功: {serverName} (协议 {version})`、`SSE 通道已打开…`、`连接成功但 MCP 握手失败: …`、`鉴权失败 (401)：请检查登记配置中的 Authorization 等请求头`、`端点不存在 (404)：…`、`连接超时（{ms}ms）`、`无法连接: {原因}`。

  ```json
  { "success": true, "message": "连接成功: github-mcp (协议 2026-03-26)", "statusCode": 200, "latencyMs": 143 }
  ```
- **权限**：`('view','mcp','test')` → L1 即可。
- **状态效果**：无。mock 建议规则：URL 主机含 `unreachable` → `无法连接: ECONNREFUSED`；含 `unauthorized` 且未带 `Authorization` 头 → 401 文案；其余成功。

### C. 技能中心

存储模型：元数据在桶 `skills` 的 `skills/{name}.json`（`source` 为 `custom`/`nacos`），技能文件在同桶的 `{name}/` 前缀下；内置技能（`builtin`）来自主桶（桶名取环境变量 `AGENTTEAMS_FS_BUCKET` / `AGENTTEAMS_MINIO_BUCKET`）的 `agents/global/skills/{name}/` 一级目录，**没有元数据对象**：`description` 取该目录下 `SKILL.md` 的 frontmatter，`fileCount` 为目录下对象数，`createdAt`/`updatedAt` 都是**请求当时的时间**；目录下若有标记文件 `.agentteams-custom`，该条目的 `source` 记为 `custom` 而不是 `builtin`。同名时元数据技能覆盖内置技能。因此内置技能只出现在列表（#16）里，对它调用 #18/#19/#20 都得到 404 `{"error":"技能不存在"}`。所有技能路由在 MinIO 未配置时回 503 `{"error":"MinIO 未配置"}`，MinIO 异常回 502 `{"error":"<message>"}`。

#### 16. `GET /api/agentteams/skills`

- **调用方**：`agentteamsApi.listSkills(query)`（`agentteams-api.ts:1984`）→ `useSkills()`（`src/hooks/use-skill-center.ts:15`）；UI `skills/skill-center.tsx:20`、`skills/skill-selector.tsx:15`、`teams/team-skills-panel.tsx:50`、`managers/manager-detail-panel.tsx:57`、`workers/worker-skill-assign.tsx:23`。
- **请求**：查询参数

  | 参数 | 默认 | 说明 |
  |---|---|---|
  | `search` | `''` | 对 `name`、`description` 做不区分大小写的子串匹配 |
  | `source` | 无 | 精确匹配 `custom`/`nacos`/`builtin` |
  | `page` | `1` | |
  | `pageSize` | `50` | |

  顺序：合并 → 按 `name` 排序 → `source` 过滤 → `search` 过滤 → 分页。
- **响应**：200 `{ skills: SkillEntry[]; total: number }`（`total` 是过滤后、分页前的数量）。MinIO 未配置 → 503 `{"error":"MinIO 未配置"}`；异常 → 502 `{"error":"..."}`。

  ```json
  {
    "skills": [
      { "name": "deploy-checklist", "description": "上线前检查清单", "source": "custom", "version": "1.2.0", "createdAt": "2026-10-01T02:00:00.000Z", "updatedAt": "2026-11-12T09:30:00.000Z", "fileCount": 3 },
      { "name": "nacos-code-review", "description": "代码审查规范（Nacos 同步）", "source": "nacos", "sourceAlias": "corp-nacos", "nacosVersion": "0.4.1", "createdAt": "2026-11-01T00:00:00.000Z", "updatedAt": "2026-11-20T00:00:00.000Z", "fileCount": 2 }
    ],
    "total": 2
  }
  ```
- **权限**：无。
- **状态效果**：返回当前技能集合。

#### 17. `POST /api/agentteams/skills`（上传技能包）

- **调用方**：`agentteamsApi.createSkill(file, overwrite)`（`agentteams-api.ts:2016`）→ `useCreateSkill()`（`use-skill-center.ts:35`）；UI `skills/skill-upload-dialog.tsx:24`。
- **请求**：`multipart/form-data`

  | 表单字段 | 类型 | 必填 | 说明 |
  |---|---|---|---|
  | `file` | File（`.zip`） | 是 | 技能包，≤ 64 MB |
  | `overwrite` | 字符串 `'true'` | 否 | 仅在确认覆盖时附带 |

  处理顺序与错误（体 `{"error":"..."}`）：
  1. 非 multipart → 400 `需要 multipart/form-data 请求`
  2. 权限门槛
  3. 无 `file` → 400 `缺少技能包文件`
  4. 文件名不以 `.zip` 结尾 → 400 `技能包须为 .zip 文件`
  5. 超过 64 MB → 400 `技能包超过 64 MB 大小限制`
  6. ZIP 解析失败 → 400 `技能包不是合法的 ZIP 文件：…`
  7. 包内没有 `SKILL.md` → 400 `技能包缺少 SKILL.md 文件。`
  8. `SKILL.md` 不以 `---` 开头 → 400 `SKILL.md 缺少 frontmatter（文件须以 "---" 开头）。`
  9. 技能名取自 `SKILL.md` frontmatter 的 `name`（`description` 同理）。
  10. 已存在同名且未带 `overwrite=true` → **409**

      ```json
      { "error": "技能 \"deploy-checklist\" 已存在", "conflict": true, "existing": { "name": "deploy-checklist", "description": "上线前检查清单", "source": "custom", "createdAt": "2026-10-01T02:00:00.000Z", "updatedAt": "2026-11-12T09:30:00.000Z", "fileCount": 3 } }
      ```

  11. 已存在的是 `nacos` 来源且带了 `overwrite` → **403** `{"error":"Nacos 来源的技能不可覆盖"}`
- **响应**：**201**

  ```json
  { "success": true, "name": "deploy-checklist", "description": "上线前检查清单", "source": "custom", "createdAt": "2026-10-01T02:00:00.000Z", "updatedAt": "2026-11-30T02:10:00.000Z", "fileCount": 4 }
  ```

  覆盖时 `createdAt` 保留旧值。客户端把 409+`conflict` 转成 `{success:false, conflict:true, ...existing}` 以弹出覆盖确认，再带 `overwrite` 重发。
- **权限**：`('create','skill','upload')` → L3。
- **状态效果**：写入元数据与包内全部文件（覆盖时先清旧文件）；#16、#18、#21 立即可见，且 #21 下载到的 ZIP 应包含上传包中的全部文件。mock 需要真正解 ZIP 并解析 frontmatter（最低要求：读 `name:`、`description:` 两行）。

#### 18. `GET /api/agentteams/skills/[name]`

- **调用方**：`agentteamsApi.getSkill(name)`（`agentteams-api.ts:1989`）→ `useSkill()`（`use-skill-center.ts:24`，失败吞为 `null`）。
- **请求**：路径参数 `name`。
- **响应**：200 `{ skill: SkillEntry; files: string[] }`。`files` 是 `{name}/` 前缀下的**非递归**列举结果（去掉前缀后排序），所以只含包根目录下的文件，子目录里的文件不出现。名称非法 → 400 `{"error":"非法技能名称"}`；无元数据（含内置技能）→ 404 `{"error":"技能不存在"}`。

  ```json
  { "skill": { "name": "deploy-checklist", "description": "上线前检查清单", "source": "custom", "version": "1.2.0", "createdAt": "2026-10-01T02:00:00.000Z", "updatedAt": "2026-11-12T09:30:00.000Z", "fileCount": 3 }, "files": ["README.md", "SKILL.md"] }
  ```

  注意：客户端把返回类型标成了 `SkillEntry`，与路由实际返回的 `{skill, files}` 不一致（§5）。mock 按路由实现。
- **权限**：无。
- **状态效果**：只读。

#### 19. `PUT /api/agentteams/skills/[name]`

- **调用方**：`agentteamsApi.updateSkill()`（`agentteams-api.ts:2050`）→ `useUpdateSkill()`（`use-skill-center.ts:46`）；UI `skills/skill-edit-dialog.tsx:14`。
- **请求**：JSON `{ description?: string; version?: string }`。字段缺省 → 保留原值；显式传空串 → 置为空串。体不是 JSON → 400 `{"error":"请求体格式错误"}`（在权限判断之后）。
- **响应**：200 `{ success: true, ...更新后的 SkillEntry }`（`updatedAt = now`）。名称非法 → 400 `{"error":"非法技能名称"}`；无元数据（含内置技能）→ 404 `{"error":"技能不存在"}`；`nacos` 来源 → **403** `{"error":"Nacos 来源的技能不可编辑"}`。
- **权限**：`('update','skill',name)` → L3。
- **状态效果**：更新元数据；#16/#18 可见。

#### 20. `DELETE /api/agentteams/skills/[name]`

- **调用方**：`agentteamsApi.deleteSkill()`（`agentteams-api.ts:2065`）→ `useDeleteSkill()`（`use-skill-center.ts:56`）；UI `skills/skill-center.tsx:20`。
- **请求**：无体。
- **响应**：200 `{"success":true}`（客户端会解析 JSON）。名称非法 → 400 `{"error":"非法技能名称"}`；`nacos` 来源 → **403** `{"error":"Nacos 来源的技能不可删除"}`；无元数据（含内置技能）→ 404 `{"error":"技能不存在"}`。
- **权限**：`('delete','skill',name)` → L3。
- **状态效果**：删除元数据，并删除 `{name}/` 前缀下非递归列举到的文件（源码不递归，子目录内的对象会残留；mock 直接整体删除即可）。删除后，若主桶存在同名内置技能，按 #16 的合并规则它会以 `builtin` 身份重新出现在列表里。

#### 21. `GET /api/agentteams/skills/[name]/download`

- **调用方**：`agentteamsApi.downloadSkill(name)`（`agentteams-api.ts:1992`，`res.blob()` 后包成 `File`）；UI `workers-section.tsx:378`、`teams/team-skills-panel.tsx:181`、`skills/skill-distribute-to-worker-dialog.tsx:86`（下载后再上传分发给 Worker/团队）。
- **请求**：路径参数 `name`。
- **响应**：200 二进制 ZIP

  ```
  Content-Type: application/zip
  Content-Disposition: attachment; filename="{name}.zip"
  Content-Length: <字节数>
  ```

  错误：404 `{"error":"技能不存在"}` / `{"error":"技能文件不存在"}`；`nacos` 来源且本地无缓存时：400 `{"error":"Nacos 未配置，无法自动拉取技能内容"}` 或 502。
- **权限**：无。
- **状态效果**：只读。mock 需即时打包该技能的全部文件（至少含 `SKILL.md`），ZIP 必须能被标准解压工具打开，因为前端会把它原样再上传到 Worker 技能接口。

#### 22. `GET /api/agentteams/skills/nacos/[name]/download`

- **调用方**：`agentteamsApi.downloadNacosSkill(name)`（`agentteams-api.ts:2004`）；UI `workers-section.tsx:380`、`teams/team-skills-panel.tsx:180`、`skills/skill-distribute-to-worker-dialog.tsx:88`。
- **请求**：路径参数 `name`。
- **响应**：同 #21 的 ZIP 头。错误：400 `{"error":"Nacos 未配置"}`；404（技能不存在）；400 `{"error":"此接口仅用于下载 Nacos 来源的技能"}`；502 `{"error":"从 Nacos 获取的技能包为空"}`。
- **权限**：无（无状态降级时 501）。
- **状态效果**：源码会把从 Nacos 拉到的内容缓存回 MinIO；mock 直接返回 seed 的 ZIP 即可。

#### 23. `GET /api/agentteams/skills/nacos/config`

- **调用方**：`agentteamsApi.getNacosConfig()`（`agentteams-api.ts:2080`）→ `useNacosConfig()`（`src/hooks/use-nacos-config.ts:8`）；UI `skills/nacos-config-dialog.tsx:23`。
- **请求**：无。
- **响应**：200 `{ config: NacosConfig | null }`。已保存密码时 `password` 字段固定回显占位符 `"__nacos-saved__"`。

  ```json
  { "config": { "registryUrl": "nacos://nacos.corp.example:8848/public", "namespace": "public", "alias": "corp-nacos", "protocol": "http", "apiPrefix": "/nacos", "mode": "skills", "username": "reader", "password": "__nacos-saved__", "lastSyncAt": "2026-11-20T00:00:00.000Z", "lastSyncStatus": "success" } }
  ```
- **权限**：`('view','skill.nacos.config')` → L1。
- **状态效果**：只读。

#### 24. `PUT /api/agentteams/skills/nacos/config`

- **调用方**：`agentteamsApi.updateNacosConfig()`（`agentteams-api.ts:2083`）→ `useUpdateNacosConfig()`（`use-nacos-config.ts:16`）；UI `skills/nacos-config-dialog.tsx`。
- **请求**：JSON `{ registryUrl: string; namespace?; alias?; protocol?: 'http'|'https'; apiPrefix?; mode?: 'services'|'skills'; username?; password? }`。
  - `registryUrl` 必须匹配 `/^nacos:\/\/[a-zA-Z0-9._-]+(:[0-9]+)?\/[a-zA-Z0-9._-]+$/`，否则 400 `{"error":"Nacos 注册中心 URL 格式无效（须为 nacos://host[:port]/namespace 格式）"}`。
  - 默认值：`namespace='public'`、`protocol='http'`、`apiPrefix='/nacos'`、`mode='services'`。
  - `password`：回传占位符 `"__nacos-saved__"` → 保留已存密码；传新值 → 替换；空串或省略 → **清除密码**（`password || undefined`）。
  - 每次保存都会把 `lastSyncAt`、`lastSyncStatus`、`lastSyncError` 清空。
- **响应**：200 `{ success: true, config: NacosConfig }`（`password` 已掩码）。客户端把返回类型标成了 `NacosConfig`（§5）。
- **权限**：`('update','skill.nacos.config')` → L3。
- **状态效果**：保存配置；#23 回读一致，#27 的 `nacosConfigured` 变为 `true`。

#### 25. `GET /api/agentteams/skills/nacos/events`（SSE）

- **调用方**：`useNacosEvents()`，`src/hooks/use-nacos-events.ts:21`（`EventSource`）。
- **请求**：无参数。
- **响应**：

  ```
  Content-Type: text/event-stream
  Cache-Control: no-cache, no-transform
  Connection: keep-alive
  X-Accel-Buffering: no
  ```

  - 只有**未命名事件**（无 `event:` 行）：`data: {SyncEvent JSON}\n\n`
  - 每 15s 一条注释心跳：`: heartbeat\n\n`

  ```ts
  interface SyncEvent {
    type: 'skill-updated' | 'skill-unchanged' | 'skill-failed' | 'full-sync-start' | 'full-sync-end' | 'error';
    skillName?: string;
    version?: string;
    timestamp: number;      // epoch ms
    message: string;
    synced?: number;
    failed?: number;
    skipped?: number;
  }
  ```

  ```
  data: {"type":"full-sync-start","timestamp":1796004000000,"message":"开始全量同步"}

  data: {"type":"skill-updated","skillName":"nacos-code-review","version":"0.4.2","timestamp":1796004001200,"message":"技能 nacos-code-review 已更新到 0.4.2"}

  data: {"type":"full-sync-end","timestamp":1796004002500,"message":"全量同步完成","synced":1,"failed":0,"skipped":1}
  ```

  （除 `全量同步完成` 外，其余 `message` 的确切文案：未确定。）
- **权限**：无（无状态降级时 501）。
- **状态效果**：长连接；mock 在 #26/#28 被调用时向所有已连接客户端广播事件，空闲时只发心跳。

#### 26. `POST /api/agentteams/skills/nacos/full-sync`

- **调用方**：`agentteamsApi.fullSyncNacosSkills()`（`agentteams-api.ts:2111`）。v1.4.1 中没有 UI 组件调用它（仅 API 暴露）。
- **请求**：无体。
- **响应**：200 `{ success: true, downloaded: number, skipped: number, failed: number }`；未配置 → 400 `{"error":"Nacos 未配置"}`。
- **权限**：`('update','skill.nacos','full-sync')` → L3。
- **状态效果**：逐个下载 Nacos 技能内容；向 #25 依次广播 `full-sync-start` → 每个技能一条 `skill-updated`/`skill-unchanged`/`skill-failed` → `full-sync-end`（`message:'全量同步完成'`，带 `synced/failed/skipped`）；更新 #27 的 `lastSyncAt/lastSyncStatus/versionCache`。

#### 27. `GET /api/agentteams/skills/nacos/status`

- **调用方**：`agentteamsApi.getNacosSyncStatus()`（`agentteams-api.ts:2124`）。v1.4.1 中没有 UI 组件调用。
- **响应**：

  ```ts
  { nacosConfigured: boolean; lastSyncAt: string | null; lastSyncStatus: string | null; versionCacheSize: number; versionCache: Record<string, string> }
  ```

  ```json
  { "nacosConfigured": true, "lastSyncAt": "2026-11-20T00:00:00.000Z", "lastSyncStatus": "success", "versionCacheSize": 1, "versionCache": { "nacos-code-review": "0.4.1" } }
  ```
- **权限**：无。
- **状态效果**：只读，反映 #24/#26/#28 的结果。

#### 28. `POST /api/agentteams/skills/nacos/sync`

- **调用方**：`agentteamsApi.syncNacosSkills()`（`agentteams-api.ts:2098`）→ `useNacosSync()`（`use-nacos-config.ts:26`）；UI `skills/nacos-config-dialog.tsx`（「立即同步」）。
- **请求**：无体。
- **响应**：200 `{ success: true, synced: number, totalNacos: number }`；400 `{"error":"Nacos 未配置"}` / `{"error":"Nacos 注册中心地址未配置"}`；抛异常 → 502 `{"error":"<message>"}`。
  - `synced` = 本次**新写入或有变化**的 Nacos 技能数（远端新增的 + 版本或描述变了的；未变化的不计）。
  - `totalNacos` = 同步前配置里已有 `lastSyncAt` 时等于 `synced`，否则为 `0`（源码如此）。
  - 拉取 Nacos 失败（URL 格式不对、列表请求非 2xx、连接失败、MinIO 未配置）**不报错**，仍回 200 `{"success":true,"synced":0,"totalNacos":0}`，失败原因写进配置的 `lastSyncStatus:'error'` / `lastSyncError`，由 #23 读到。
- **权限**：`('update','skill.nacos','sync')` → L3。
- **状态效果**：逐个处理 Nacos 远端目录里的技能：
  - 本地没有同名技能 → 新建元数据（`source:'nacos'`、`fileCount:0`、`createdAt=updatedAt=now`、`nacosVersion` 取远端版本）；
  - 本地同名且是 `nacos` 来源 → 仅当版本或描述有变化时更新（`description`、`nacosVersion`、`sourceAlias`、`updatedAt`）；
  - 本地同名但不是 `nacos` 来源（自定义技能）→ 只刷新它的 `sourceAlias` 与 `updatedAt`，来源不变，不计入 `synced`。

  `sourceAlias` = 配置的 `alias`，没有则取 `namespace`。完成后把配置的 `lastSyncAt` 置为 now、`lastSyncStatus:'success'`、清空 `lastSyncError`。#16 立即可见。mock 准备一份「Nacos 远端目录」seed（§4.4），首次同步后列表新增技能，以验证「同步生效」。

### D. 对象存储（桶级）

说明：v1.4.1 中这些路由**没有页面组件直接使用**——对应 hooks（`src/hooks/use-agentteams-storage.ts` 的 `useBuckets/useObjects/useDeleteObject/useUploadObject/useCreateBucket/useDeleteBucket/useBucketStats/useBulkDeleteObjects/useDownloadObjectUrl`）未被任何 section 引用，只通过插件 API（`src/lib/plugins/api.ts:121-126` 的 `dashboard.listBuckets/listObjects/uploadObject/getDownloadUrl/presignDownloadUrl/presignUploadUrl`）暴露。Vue 版若有存储浏览页面，按下述契约实现即可。

所有 `storage/**` 在无状态降级时返回 501（§1.4）。MinIO 异常统一 502 `{"error":"<message>"}`。

**敏感对象规则**（`src/lib/sensitive-files.ts`）：key 的 basename、完整 key 或任一后缀路径命中下列任一正则即视为敏感——列表中隐藏，下载/预签名一律 404 `{"error":"文件不存在"}`：

```
/^\.hermes\/config\.yaml$/   /^\.ssh\//   /^credentials$/   /^credentials\//
/^credentials\.ya?ml$/   /^(?:worker|service-account)\.token$/   /^openclaw\.json$/   /\.lock$/
```

#### 29. `GET /api/agentteams/storage/buckets`

- **调用方**：`agentteamsApi.listBuckets()`（`agentteams-api.ts:1729`）→ `useBuckets()`；插件 API `dashboard.listBuckets`。
- **响应**：200 `{ buckets: [{ name: string; creationDate?: string }] }`。客户端类型 `BucketResponse` 写的是 `createdAt`，路由实际字段是 `creationDate`（§5）。

  ```json
  { "buckets": [{ "name": "agentteams-fs", "creationDate": "2026-08-01T00:00:00.000Z" }, { "name": "skills", "creationDate": "2026-08-01T00:00:05.000Z" }] }
  ```
- **权限**：`('view','storage')` → L1。
- **状态效果**：返回当前桶集合。

#### 30. `POST /api/agentteams/storage/buckets`

- **调用方**：`agentteamsApi.createBucket(name)`（`agentteams-api.ts:1802`）→ `useCreateBucket()`。
- **请求**：JSON `{ name: string }`（也接受 `bucket` 字段）。体不是 JSON → 400 `{"error":"Invalid JSON body"}`；无名称 → 400 `{"error":"Bucket name is required"}`；已存在 → **409** `{"error":"Bucket \"{name}\" already exists"}`。
- **响应**：**201** `{"success":true,"name":"scratch"}`。
- **权限**：`('create','storage.bucket')` → L3。
- **状态效果**：新增空桶。

#### 31. `DELETE /api/agentteams/storage/buckets/[bucket]`

- **调用方**：`agentteamsApi.deleteBucket(name)`（`agentteams-api.ts:1808`）→ `useDeleteBucket()`。
- **响应**：200 `{"success":true}`；不存在 → 404 `{"error":"Bucket \"{name}\" does not exist"}`。非空桶的处理：未确定（MinIO 原生会拒绝删除非空桶，此时走 502 分支）。
- **权限**：`('delete','storage.bucket')` → L3。
- **状态效果**：删除桶。

#### 32. `POST /api/agentteams/storage/buckets/[bucket]/bulk-delete`

- **调用方**：`agentteamsApi.bulkDeleteObjects(bucket, keys)`（`agentteams-api.ts:1819`）→ `useBulkDeleteObjects()`。
- **请求**：JSON `{ keys: string[] }`；缺失或非数组 → 400 `{"error":"keys array is required"}`。
- **响应**：200

  ```json
  { "success": true, "deleted": 2, "failed": 0, "results": [{ "key": "tmp/a.txt", "success": true }, { "key": "tmp/b.bin", "success": true }] }
  ```

  `results[i]` 失败时带 `error: string`。客户端类型写的是 `{deleted: string[]; errors?: string[]}`，与路由不符（§5），按路由实现。
- **权限**：`('delete','storage.bucket')` → L3。
- **状态效果**：逐个删除；#33、#35 立即反映。

#### 33. `GET /api/agentteams/storage/buckets/[bucket]/objects`

- **调用方**：`agentteamsApi.listObjects(bucket, prefix)`（`agentteams-api.ts:1735`）→ `useObjects()`；插件 API `dashboard.listObjects`。
- **请求**：`?prefix=`（可选，目录前缀，通常以 `/` 结尾）。**非递归**：只返回该前缀下一层。
- **响应**：200 `{ objects: StorageObject[] }`。目录项：`{ key: "docs/", size: 0, isPrefix: true }`；文件项：`{ key, size, lastModified, etag }`。敏感对象被过滤。

  ```json
  {
    "objects": [
      { "key": "shared/docs/", "size": 0, "isPrefix": true },
      { "key": "shared/README.md", "size": 412, "lastModified": "2026-11-10T08:00:00.000Z", "etag": "9b2cf535f27731c974343645a3985328" }
    ]
  }
  ```
- **权限**：`('view','storage','objects')` → L1。
- **状态效果**：按当前对象集合计算。

#### 34. `DELETE /api/agentteams/storage/buckets/[bucket]/objects/[...key]`

- **调用方**：`agentteamsApi.deleteObject(bucket, key)`（`agentteams-api.ts:1797`）→ `useDeleteObject()`。客户端对整个 key 做一次 `encodeURIComponent`（`/` 变 `%2F`），路由是 catch-all 段——mock 要同时接受 `a%2Fb.txt` 与 `a/b.txt` 两种写法并还原为同一 key。
- **响应**：200 `{"success":true}`。
- **权限**：`('delete','storage.object')` → L3。
- **状态效果**：删除对象。

#### 35. `GET /api/agentteams/storage/buckets/[bucket]/stats`

- **调用方**：`agentteamsApi.getBucketStats(bucket)`（`agentteams-api.ts:1813`）→ `useBucketStats()`（30s 轮询）。
- **响应**：200 `{ bucket: string; objectCount: number; totalSize: number }`（递归统计）。

  ```json
  { "bucket": "agentteams-fs", "objectCount": 9, "totalSize": 184532 }
  ```
- **权限**：路由内无等级门槛。
- **状态效果**：实时计算；上传/删除后变化。

#### 36. `GET /api/agentteams/storage/download`

- **调用方**：`agentteamsApi.downloadObjectUrl(bucket, key)`（`agentteams-api.ts:1837`，只拼 URL）→ `useDownloadObjectUrl()`；插件 API `dashboard.getDownloadUrl`。作为 `<a href>` / `window.open` 直链使用。
- **请求**：`?bucket=&key=`（均必填，否则 400 `{"error":"bucket and key are required"}`）。路由对已解码的值再做一次 `decodeURIComponent`。
- **响应**：200 二进制流

  ```
  Content-Type: <上传时保存的 content-type，缺省 application/octet-stream>
  Content-Length: <对象大小>
  Content-Disposition: attachment; filename="<encodeURIComponent(basename)>"
  ```

  注意文件名是 **`filename="..."` 内放百分号编码**（如 `filename="%E6%96%B9%E6%A1%88.pdf"`），不是 RFC 5987 的 `filename*=`。敏感 key 或不存在 → 404 `{"error":"文件不存在"}`。
- **权限**：`('view','storage','download')` → L1。
- **状态效果**：只读；返回的字节必须与 #39 上传的完全一致，`Content-Type` 为上传时 `contentType` 查询参数的值。

#### 37. `GET /api/agentteams/storage/presign`

- **调用方**：`agentteamsApi.presignDownload(bucket, key)`（`agentteams-api.ts:1831`）；插件 API `dashboard.presignDownloadUrl`。
- **请求**：`?bucket=&key=`；缺失 → 400 `{"error":"bucket and key are required"}`；敏感 key → 404 `{"error":"文件不存在"}`。
- **响应**：200 `{ "url": "<MinIO 预签名 GET URL，15 分钟有效>" }`。
- **权限**：`('view','storage','presign')` → L1。
- **状态效果**：无。mock 建议返回指向自身的一次性地址（如 `/__mock/presigned/get/{token}`），该地址支持 GET 返回对象字节。

#### 38. `POST /api/agentteams/storage/presign`

- **调用方**：`agentteamsApi.presignUpload(bucket, key, contentType)`（`agentteams-api.ts:1825`）；插件 API `dashboard.presignUploadUrl`。
- **请求**：JSON `{ bucket: string; key: string; contentType?: string }`。体不是 JSON → 400 `{"error":"Invalid JSON body"}`；缺 bucket/key → 400 `{"error":"bucket and key are required"}`；敏感 key → 404 `{"error":"文件不存在"}`。
- **响应**：200 `{ url: string; fields: Record<string,string> }`，`fields` 在传了 `contentType` 时为 `{"Content-Type": contentType}`，否则 `{}`。URL 是预签名 **PUT** 地址（15 分钟）。

  ```json
  { "url": "http://minio.local:9000/agentteams-fs/shared/uploads/a.png?X-Amz-Signature=…", "fields": { "Content-Type": "image/png" } }
  ```
- **权限**：`('create','storage','presign')` → L3。
- **状态效果**：无直接变更；mock 建议返回自身的 PUT 地址，对该地址 PUT 原始字节即落盘（请求头取 `fields`）。路径含 `/presign`，不记审计。

#### 39. `POST /api/agentteams/storage/upload`

- **调用方**：`agentteamsApi.uploadObject(bucket, key, file)`（`agentteams-api.ts:1849`）→ `useUploadObject()`；插件 API `dashboard.uploadObject`。
- **请求**：
  - 查询参数：`bucket`（必填）、`key`（必填）、`contentType`（可选，默认 `application/octet-stream`）
  - 请求体：**文件原始字节**（不是 multipart）；请求头 `Content-Type` 为文件 MIME（路由不读它，只读查询参数里的 `contentType`）；`Content-Length` 用于流式写入。
  - 缺 bucket/key → 400 `{"error":"bucket and key are required"}`。
- **响应**：200 `{"success":true,"key":"shared/uploads/a.png"}`。
- **权限**：`('create','storage','upload')` → L3。
- **状态效果**：创建/覆盖对象，保存字节、大小、`contentType`、`lastModified=now`、`etag`（建议取 MD5）。#33/#35/#36 立即反映。该路由不校验敏感 key（上传后列表里看不到，下载 404）。

### E. 项目与任务

客户端集中在 `src/lib/agentteams-projects-api.ts`（下称 projects-api）与 `src/lib/meta-api.ts`；hooks 在 `src/hooks/use-projects.ts`。除 #40 外都是纯代理，上游非 2xx 原样透传（§1.3）。多数接口接受 `?team=`（团队消歧），BFF 原样转发。

两套状态词必须区分（UI 都会用到）：

- **原始任务状态**（`tasks_detail[].status`、`loop.tasks[].status`、事件 `from/to`）：`planned`、`assigned`、`in_progress`、`submitted`、`completed`、`revision`、`blocked`、`cancelled`。
- **节点状态**（`nodes[].status`，Controller 已归一化）：`pending`、`delegated`、`in-progress`、`completed`、`revision`、`blocked`。

归一化与看板列映射见 §3.4。

#### 40. `GET /api/agentteams/projects`

- **调用方**：`listProjects()`（projects-api:198）→ `useProjects()`（`src/hooks/use-projects.ts:52`，15s 轮询）；UI `tasks-section.tsx`（任务看板）、`artifacts-section.tsx:192`、`loops-section.tsx:23`、`hitl-inbox-card.tsx:7`。
- **请求**：查询参数原样转发到 `/api/v1/projects`（剥离 `controllerUrl`）。前端不带参数。
- **响应**：
  - 上游 2xx：BFF 按 `project_id` 去重（同 id 多条时逐字段取第一个非空值），返回 `{ ...上游体, projects, total }`。
  - 上游非 2xx：**BFF 恒回 200**，体为降级结构：

    ```json
    { "projects": [], "total": 0, "error": "<上游错误文本>", "degraded": true, "degradedReason": "api-not-deployed" }
    ```

    `degradedReason`：上游 `>=500` → `controller-error`（横幅「Controller 端点存在但调用失败（可能 MinIO 不可达）」），否则 `api-not-deployed`（横幅「Controller 项目 API 不可用（Controller 未升级到含项目 API 的版本）」）。

  ```ts
  interface ProjectListResponse { projects: ProjectSummary[]; total: number; error?: string; degraded?: boolean; degradedReason?: string }
  ```

  示例（项目条目取自测试，时间字段按类型构造）：

  ```json
  {
    "projects": [
      { "project_id": "proj-20260820-121657", "title": "赛博女儿智能体调用报告", "status": "active", "plan_type": "dag", "team_id": "sysdev", "mode": "project", "created_at": "2026-08-20T12:16:57Z", "updated_at": "2026-11-28T09:40:00Z" },
      { "project_id": "scifi-drama-20260825", "title": "科幻短剧剧情创作", "status": "paused", "plan_type": "loop", "team_id": "videomake", "mode": "project", "created_at": "2026-08-25T03:00:00Z", "updated_at": "2026-11-27T02:00:00Z" }
    ],
    "total": 2
  }
  ```
- **权限**：BFF 无门槛。Controller 是否按调用者团队过滤列表：未确定。
- **状态效果**：返回项目集合摘要；`status` 必须随 #48/#49 变化，`title`/`status` 建议随 #47 的 meta 修改变化（建议，见 #47）。看板只取前 20 个项目逐个拉 workflow。

#### 41. `GET /api/agentteams/projects/[id]/workflow`

- **调用方**：`getProjectWorkflow(projectId, {includeTasks, teamId})`（projects-api:204）；`use-projects.ts:73,327`（看板与详情）、`loops-section.tsx:261`、`artifacts-section.tsx:239`、`chat/agent-presence-card.tsx:443`、`chat/components/RoomTasksPanel.tsx:61`、`chat/views/workflow-card.tsx:187`、`hooks/use-assistant-task-feed.ts:15`。
- **请求**：`?includeTasks=true`（要 `tasks_detail` 时带）、`?team=`。
- **响应**：200 `WorkflowResponse`（完整类型见 §3.4）。404/403/409 透传。

  ```json
  {
    "project_id": "proj-20260820-121657",
    "title": "赛博女儿智能体调用报告",
    "status": "active",
    "plan_type": "dag",
    "team_id": "sysdev",
    "mode": "project",
    "nodes": [
      { "id": "t1", "name": "需求梳理", "status": "completed", "assignee": "sysdev-pm" },
      { "id": "t2", "name": "实现登录", "status": "in-progress", "assignee": "sysdev-coder" },
      { "id": "t3", "name": "生成报告", "status": "pending" }
    ],
    "edges": [{ "source": "t1", "target": "t2" }, { "source": "t2", "target": "t3" }],
    "next": [],
    "interrupts": [],
    "values": { "project_id": "proj-20260820-121657", "title": "赛博女儿智能体调用报告", "status": "active", "task_count": { "completed": 1, "in_progress": 1, "planned": 1 } },
    "tasks_detail": [
      { "task_id": "t1", "project_id": "proj-20260820-121657", "status": "completed", "assigned_to": "sysdev-pm", "summary": "需求文档已确认", "result_status": "SUCCESS", "deliverables": ["docs/report.md", "img/pic.png", "data.json"], "result_path": "result.md", "spec_path": "spec.md",
        "history": [{ "ts": "2026-11-20T02:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 }, { "ts": "2026-11-20T02:05:00Z", "from": "planned", "to": "assigned", "action": "assign", "actor": "manager", "seq": 2 }] }
    ],
    "updated_by": "manager",
    "updated_at": "2026-11-28T09:40:00Z"
  }
  ```

  （`tasks_detail[0]` 的 `deliverables`/`result_path` 取自测试 `artifacts-section.test`；`task_count` 的 key 是原始状态还是归一化状态：未确定。）
- **权限**：BFF 无门槛。
- **状态效果**：mock 应由「项目 + 任务表」实时生成：`nodes[].status` = 归一化(任务原始状态)，`edges` = 任务依赖，`next` = 依赖全部完成、当前可执行的任务 id（判定规则见 §4.7），`interrupts` = 暂停时放一条 resume 中断（见 #48），`tasks_detail` 仅在 `includeTasks=true` 时返回。

#### 42. `GET /api/agentteams/projects/[id]/attention`

- **调用方**：`getProjectAttention(projectId, teamId)`（projects-api:562）；UI `sections/project-attention-panel.tsx:121`。
- **请求**：`?include_resolved=`、`?limit=`（1..500，默认 200）、`?team=`，原样转发。
- **响应**：200 `ProjectAttentionResponse`；404 → 面板显示「需升级 Controller」占位。示例（取自测试）：

  ```json
  {
    "project_id": "p1",
    "count": 2,
    "items": [
      { "task_id": "t1", "task_title": "实现登录", "task_status": "in_progress", "room_id": "!task-t1:example.org", "kind": "approval", "question": "是否允许部署到生产？", "attempt": 1, "requested_at": "2026-11-04T09:00:00Z", "resolved": false, "expires_at": "2026-11-04T09:30:00Z" },
      { "task_id": "t2", "task_title": "生成报告", "task_status": "in_progress", "kind": "decision", "question": "选哪个方案？", "attempt": 0, "requested_at": "2026-11-04T09:10:00Z", "resolved": false }
    ]
  }
  ```

  UI 行为：有 `room_id` 的条目可跳转聊天房间；`expires_at` 已过期显示「超时」。`kind` 的完整取值集合：未确定（测试中出现 `approval`、`decision`）。
- **权限**：无。
- **状态效果**：只读 seed。默认只返回 `resolved:false`；`include_resolved=true` 时一并返回已解决项（由参数名推断）。

#### 43. `GET /api/agentteams/projects/[id]/events`

- **调用方**：`getProjectEvents()`（projects-api:427，按 `next_cursor` 循环翻页，最多 10 页 × 200）；UI `sections/project-events-panel.tsx:67`。
- **请求**：`?limit=`（1..200，默认 50）、`?cursor=`、`?team=`。
- **响应**：200

  ```ts
  interface ProjectEvent { ts: string; task_id: string; from: string; to: string; actor?: string; action: string; note?: string; seq?: number }
  interface ProjectEventsResponse { project_id: string; events: ProjectEvent[]; next_cursor?: string; cursor_expired?: boolean }
  ```

  ```json
  {
    "project_id": "proj-20260820-121657",
    "events": [
      { "ts": "2026-11-28T09:40:00Z", "task_id": "t2", "from": "assigned", "to": "in_progress", "actor": "sysdev-coder", "action": "start", "seq": 7 },
      { "ts": "2026-11-20T02:05:00Z", "task_id": "t1", "from": "planned", "to": "assigned", "actor": "manager", "action": "assign", "seq": 2 }
    ]
  }
  ```

  （`action` 的取值集合、事件排序方向：未确定；示例按新→旧。）
- **权限**：无。
- **状态效果**：建议 mock 把所有任务的 `history` 合并成事件流；#51 取消任务后追加一条 `to:"cancelled"` 事件。

#### 44. `GET /api/agentteams/projects/[id]/history`

- **调用方**：`getProjectHistory()`（projects-api:352）；UI `sections/project-timeline-panel.tsx:48`。
- **请求**：`?team=`。
- **响应**：200 `{ project_id: string; snapshots: [{ timestamp: string }] }`，新 → 旧。`timestamp` 是 19 位 Unix 纳秒字符串。

  ```json
  { "project_id": "proj-20260820-121657", "snapshots": [{ "timestamp": "1795858800000000000" }, { "timestamp": "1795140000000000000" }] }
  ```
- **权限**：无。
- **状态效果**：建议每次项目写操作（#47–#51）前把当时的 meta 存为一份快照并插到列表头部。

#### 45. `GET /api/agentteams/projects/[id]/history/[ts]`

- **调用方**：`getProjectHistorySnapshot()`（projects-api:365）；UI `project-timeline-panel.tsx:67`。
- **请求**：`ts` 为 #44 返回的时间戳；`?team=`。
- **响应**：200 该时刻的 meta JSON 原文：

  ```ts
  interface ProjectHistorySnapshotDetail { status?: string; title?: string; updated_by?: string; updated_at?: string; pause_reason?: string; tasks?: unknown[] }
  ```

  ```json
  { "title": "赛博女儿智能体调用报告", "status": "active", "updated_by": "manager", "updated_at": "2026-11-20T02:00:00Z", "tasks": [{ "task_id": "t1", "title": "需求梳理", "status": "planned" }] }
  ```

  不存在 → 404（透传）。
- **权限**：无。
- **状态效果**：只读。

#### 46. `GET /api/agentteams/projects/[id]/meta`

- **调用方**：`getProjectMeta(id)`（`src/lib/meta-api.ts:179`，裸 fetch 于 :139）；UI `sections/projects/meta-editor.tsx:110`（项目详情里的「meta」入口）。
- **请求**：无参数。
- **响应**：200，体是 **meta.json 原文文本**（客户端用 `res.text()` 逐字显示，不重排），响应头 **`ETag`** 必须透传。错误：404（项目不存在/无权）、405（老 Controller）→ 入口静默隐藏；401/403 → 无权限提示。

  ```
  HTTP/1.1 200
  Content-Type: application/json
  ETag: "m-proj-20260820-121657-3"

  {"title":"赛博女儿智能体调用报告","status":"active","plan_type":"dag","owner":"manager","labels":["report"]}
  ```

  （meta.json 的字段集合由 Controller 定义：未确定；示例为合法 JSON 对象。）
- **权限**：BFF 无门槛。
- **状态效果**：返回当前 meta 文本与当前 ETag。

#### 47. `PUT /api/agentteams/projects/[id]/meta`

- **调用方**：`saveProjectMeta(id, raw, etag)`（meta-api:184）；UI `meta-editor.tsx:168`。
- **请求**：`Content-Type: application/json`；请求头 `If-Match: <上次 GET 的 ETag>`；体 = 编辑器里的原文字符串（BFF 用 `rawBody` 原样转发）。客户端保存前校验：非空、合法 JSON、必须是对象（`{}` 合法）、≤ 256 KiB（`META_MAX_BYTES`）。
- **响应**：
  - 200：体 = 新 meta 原文，头 = 新 `ETag`。
  - 缺 `If-Match` → **428**
  - ETag 不匹配 → **409** `{"code":"conflict"}`（UI 提示内容已被他人修改，需重新加载）
  - 404 / 405 → 入口隐藏；401/403 → 无权限
  - 错误详情客户端依次读 `message`、`detail`、`error`。
- **权限**：**BFF 没有等级门槛**（L1 的请求也会被转发）；Controller 侧是否拒绝低权限写入：未确定。mock 建议保守实现为 L1 返回 403 `{"message":"forbidden"}`，并在实现说明里标注这是建议而非源码行为。
- **状态效果**：替换 meta 文本，ETag 换新（建议版本号自增）；随后的 #46 返回新文本 + 新 ETag，用旧 ETag 再 PUT 必须 409。Controller 是否把 meta 中的 `title`/`status` 反映到 #40/#41：未确定；mock 建议反映 `title`（便于验证「保存生效」）。追加代理审计（`system`/`update`）。

#### 48. `POST /api/agentteams/projects/[id]/pause`

- **调用方**：`pauseProject(projectId, reason, teamId)`（projects-api:270）→ `usePauseProject()`（`use-projects.ts:111`）；UI `sections/projects/workflow-detail.tsx`（按钮仅在 `status` 为 `active` 或 `planning` 时显示）。
- **请求**：JSON `{ reason?: string }`（客户端恒发 `{reason: reason ?? ''}`）；`?team=`。
- **响应**：200 → 刷新后的 `WorkflowResponse`（`status:"paused"`，带 `pause_reason`）。错误透传：409 `{"message":"project is already paused"}` / `{"message":"cannot pause a completed project"}`；404 `{"message":"project not found"}`；403。
- **权限**：`('update','project',id)` → L3。
- **状态效果**：项目 `status → paused`，记录 `pause_reason`、`updated_by`、`updated_at`；`interrupts` 中出现一条可恢复中断（UI 用 `interrupts.find(it => it.action_request?.action === 'resume' && it.config?.allow_accept)` 判定是否显示「恢复」）：

  ```json
  { "id": "int-resume-1", "value": "项目已暂停", "action_request": { "action": "resume" }, "config": { "allow_ignore": false, "allow_respond": false, "allow_edit": false, "allow_accept": true }, "description": "人工暂停：等待确认" }
  ```

  #40 列表里的 `status` 同步变化。追加代理审计（§1.3 例）。

#### 49. `POST /api/agentteams/projects/[id]/resume`

- **调用方**：`resumeProject()`（projects-api:281）→ `useResumeProject()`（`use-projects.ts:131`）；UI `workflow-detail.tsx`。
- **请求**：JSON `{}`；`?team=`。
- **响应**：200 → `WorkflowResponse`（`status:"active"`）。409 `{"message":"project is not paused"}`；404；403。
- **权限**：`('update','project',id)` → L3。
- **状态效果**：`status → active`，清空 `pause_reason`，移除 resume 中断。

#### 50. `POST /api/agentteams/projects/[id]/replan`

- **调用方**：`replanProject(projectId, tasks, teamId)`（projects-api:295）→ `useReplanProject()`（`use-projects.ts:148`）；UI `sections/projects/workflow-detail.tsx:97-148`（重规划编辑器；仅 `status==='active'` 且 `(plan_type ?? 'dag')==='dag'` 时可用）。
- **请求**：JSON

  ```ts
  { tasks: Array<{ taskId: string; title: string; assignedTo?: string; dependsOn?: string[] }> }
  ```

  编辑器初值由当前 workflow 的节点与边生成，不带 `status`（Controller 对已有 id 保留原状态，新 id 默认 `planned`）。
- **响应**：200 → `WorkflowResponse`。Controller 校验：重复 id、依赖未知 id、有环 → 400；`plan_type`/项目状态不允许或有任务在执行 → 409（如 `{"error":"cannot replan while tasks are running"}`）。UI 提示：成功「项目已重规划」，失败「项目{动作}失败（HTTP {status}）」。
- **权限**：`('update','project',id)` → L3。
- **状态效果**：任务集合被整体替换：已有 `taskId` 保留状态/产物，新 `taskId` 以 `planned` 加入，未出现的任务移除；`nodes`/`edges` 重建。mock 至少实现三类 400 校验。

#### 51. `POST /api/agentteams/projects/[id]/tasks/[taskId]/cancel`

- **调用方**：`cancelProjectTask(projectId, taskId, reason, replacementTaskId, teamId)`（projects-api:309）→ `useCancelProjectTask()`（`use-projects.ts:170`）；UI `sections/projects/task-detail.tsx` 的 CancelTaskButton（原始状态属于 `{'completed','revision','blocked','cancelled'}` 时不显示）。
- **请求**：JSON `{ reason: string; replacementTaskId?: string }`；`?team=`。
- **响应**：200 → `WorkflowResponse`。错误透传：400 `{"message":"reason is required"}`；404 `{"message":"task not found in project"}`；409 `{"message":"cannot cancel terminal task: completed"}`。
- **权限**：`('update','project.task','{id}/{taskId}')` → L3。
- **状态效果**：任务原始状态 → `cancelled`（节点状态归一化为 `blocked`），写入 `cancel_reason`，`history` 追加 `{to:"cancelled", action:"cancel", actor, note: reason}`（`action` 文案为建议值）。`replacementTaskId` 的上游语义：未确定（mock 仅校验该 id 存在）。

#### 52. `GET /api/agentteams/projects/[id]/tasks/[taskId]/artifact`

- **调用方**：`getTaskArtifactUrl(projectId, taskId, path?)`（projects-api:227，只拼 URL），作为 `<a href>` / `<img src>` / `fetch` 目标：`artifacts-section.tsx:356`（预览）、`:719,765,775,783`（下载/打开）、`sections/projects/task-detail.tsx:181,237,246`、`chat/views/workflow-card.tsx:153`。
- **请求**：`?path=`（可选）——`deliverables` 中的某个相对路径或 `spec_path`；不带时返回结果文件（`result_path`）。`?team=` 可选。
- **响应**：200 **流式二进制**。`Content-Type` 取上游值（按文件类型）；`Content-Disposition` 透传，中文名采用 RFC 5987：

  ```
  Content-Type: application/pdf
  Content-Disposition: attachment; filename*=UTF-8''%E6%96%B9%E6%A1%88.pdf
  ```

  错误（JSON 体，透传）：400 非法 path；404 产物不存在；403 跨团队。预览逻辑会在非 2xx 时读 JSON 的 `message`/`error`。

  预览端行为（决定 mock 要返回什么头/字节）：
  - `Content-Type` 以 `image/` 开头或扩展名是图片 → 直接 `<img src=url>`；
  - 否则读 blob：超过 5 MB（`NEXT_PUBLIC_ARTIFACT_PREVIEW_MAX_BYTES` 可改）或内容含 NUL 字节 → 视为二进制，只给下载；其余按文本渲染。
  - 产物分类按扩展名：图片 `png jpg jpeg gif svg webp bmp`；文档 `md markdown txt rst pdf doc docx html`；数据 `json csv tsv yaml yml xml sql`；代码 `py ts tsx js jsx go rs java c cpp sh toml ini`；其余为「其他」。
- **权限**：无。
- **状态效果**：只读。mock 维护 `(project_id, task_id, path) → {contentType, bytes}` 表，`path` 缺省时取 `result_path`；seed 至少含一个文本（md）、一个图片（png）、一个 JSON、一个二进制（pdf，带中文文件名）。

#### 53. `GET /api/agentteams/projects/[id]/signal-events`

- **调用方**：`getProjectSignalEvents(projectId, teamId, {limit:50, cursor})`（projects-api:488）；UI `sections/project-signal-events-panel.tsx:129`（首屏）、`:166`（「加载更早」）。
- **请求**：`?type=`（可重复或逗号分隔）、`?task=`/`?taskId=`、`?since=`、`?limit=`（1..200，默认 50）、`?cursor=`、`?team=`。
- **响应**：200 `ProjectSignalEventsResponse`。示例（取自测试，第一页与更早一页）：

  ```json
  {
    "project_id": "p1", "count": 2, "next_cursor": "cursor-1",
    "events": [
      { "event_id": "e1", "task_id": "", "event_type": "SIG_PAUSE", "is_signal": true, "source_event": { "origin": "controller" }, "occurred_at": "2026-11-04T09:00:00Z", "payload": { "source": "user" } },
      { "event_id": "e2", "task_id": "t1", "event_type": "SIG_ESCALATE", "is_signal": true, "source_event": { "origin": "teamharness", "request_id": "r1" }, "occurred_at": "2026-11-04T09:05:00Z" }
    ]
  }
  ```

  ```json
  { "project_id": "p1", "count": 1, "events": [{ "event_id": "e0", "task_id": "", "event_type": "SIG_RESUME", "is_signal": false, "source_event": { "origin": "controller" }, "occurred_at": "2026-11-04T08:55:00Z" }] }
  ```

  UI 按 `event_id` 去重、按时间新 → 旧渲染，有 `next_cursor` 时显示「加载更早」。`event_type` 的完整集合：未确定（已见 `SIG_PAUSE`、`SIG_RESUME`、`SIG_ESCALATE`）。
- **权限**：无。
- **状态效果**：建议 #48/#49 分别追加 `SIG_PAUSE`/`SIG_RESUME` 事件（`origin:"controller"`、`payload.source:"user"`）；支持 `cursor` 两页分页。

#### 54. `GET /api/agentteams/projects/[id]/spawns`

- **调用方**：`getProjectSpawns(projectId, teamId)`（projects-api:684）；UI `sections/project-spawns-panel.tsx:443`。
- **请求**：`?team=`。
- **响应**：200。**BFF 返回的是 Controller 原始形状**，由客户端归一化：

  ```ts
  // 线上形状（mock 必须按此返回）
  {
    project_id: string;
    workers: Array<{
      worker: string;
      spawns: Array<{
        session_id: string; name?: string; status?: string;
        updated_at?: string; created_at?: string; root_session_id?: string | null;
        subagent_allowed_tools?: string[]; subagent_skills?: string[];
      }>;
    }>;
  }
  ```

  客户端映射：`updated_at → last_activity`、`subagent_allowed_tools → allowedTools`、`subagent_skills → skills`；`status` 不是 `running`/`done` 的一律当 `idle`；用 `root_session_id` 组树（`src/lib/spawns.ts` 的 `buildSpawnForest`）。

  ```json
  {
    "project_id": "proj-20260820-121657",
    "workers": [
      { "worker": "alice", "spawns": [
        { "session_id": "sub-root", "name": "实现登录", "status": "running", "updated_at": "2026-11-08T10:20:00Z", "created_at": "2026-11-08T09:00:00Z", "root_session_id": null, "subagent_allowed_tools": ["read_file"], "subagent_skills": ["deploy"] },
        { "session_id": "sub-child", "name": "补测试", "status": "done", "root_session_id": "sub-root" }
      ] },
      { "worker": "bob", "spawns": [{ "session_id": "sub-bob", "name": "巡检日志", "status": "idle", "root_session_id": null }] }
    ]
  }
  ```

  （字段值取自测试中归一化后的夹具，按原始字段名还原。）404/405 → 该区块隐藏。
- **权限**：无。
- **状态效果**：只读 seed。

#### 55. `GET /api/agentteams/projects/[id]/spawns/[sessionId]/messages`

- **调用方**：`getSpawnMessages(projectId, sessionId)`（projects-api:737，恒带 `?limit=50`，不带 `team`）；UI `project-spawns-panel.tsx:159`（展开子会话）。
- **请求**：`?limit=`（1..50）。
- **响应**：200

  ```ts
  interface SpawnMessage { seq?: number; kind?: string; role?: string; name?: string; content?: string; tool_state?: string; headline?: string; created_at?: string }
  interface SpawnMessagesResponse { session_id?: string; task?: string; messages: SpawnMessage[]; has_more: boolean }
  ```

  ```json
  {
    "session_id": "sub-root", "task": "实现登录", "has_more": false,
    "messages": [
      { "seq": 1, "kind": "message", "role": "user", "content": "实现 /login 接口并补单测", "created_at": "2026-11-08T09:00:05Z" },
      { "seq": 2, "kind": "tool", "role": "assistant", "name": "read_file", "tool_state": "completed", "headline": "read_file src/auth/login.ts", "created_at": "2026-11-08T09:00:20Z" },
      { "seq": 3, "kind": "message", "role": "assistant", "content": "已完成登录接口，新增 6 条单测全部通过。", "created_at": "2026-11-08T10:20:00Z" }
    ]
  }
  ```

  （`kind`、`tool_state` 的取值集合：未确定；示例按类型构造。）404 → 空状态；403 → 无权限；其他错误可重试。UI 对超过 6 行的消息折叠。
- **权限**：无。
- **状态效果**：只读 seed。

#### 56. `GET /api/agentteams/tasks/[id]/meta`

- **调用方**：`getTaskMeta(id, team?)`（meta-api:193）；UI `meta-editor.tsx:111`（任务详情里的 meta 入口；`task-detail.tsx` 以 `kind="task"` 挂载）、`tasks-section.tsx:1159`。
- **请求**：`?team=`（可选，消歧）。
- **响应**：与 #46 相同（原文文本 + `ETag`）。额外错误：同一 task id 存在于多个团队且未带 `team` → **409** `{"code":"ambiguous_task"}`，UI 带 `?team=` 重试。

  ```
  ETag: "m-task-t2-1"

  {"task_id":"t2","title":"实现登录","priority":"high","labels":["auth"]}
  ```
- **权限**：BFF 无门槛。
- **状态效果**：返回任务 meta 文本与 ETag。

#### 57. `PUT /api/agentteams/tasks/[id]/meta`

- **调用方**：`saveTaskMeta(id, raw, etag, team?)`（meta-api:199）；UI `meta-editor.tsx:169`。
- **请求/响应**：同 #47（`If-Match` 必填 → 428；不匹配 → 409 `{"code":"conflict"}`；歧义 → 409 `{"code":"ambiguous_task"}`）。
- **权限**：BFF 无门槛（同 #47 的说明）。
- **状态效果**：同 #47；seed 建议放一个在两个团队都存在的 task id（如 `t-shared`）以覆盖 `ambiguous_task` 分支。追加代理审计。

### F. 编码执行记录

#### 58. `GET /api/agentteams/coding-runs`

- **调用方**：`agentteamsApi.listCodingRuns()`（`agentteams-api.ts:1454`）→ `useCodingRuns()`（`src/hooks/use-coding-runs.ts:7`，30s 轮询）；UI `sections/coding-runs-section.tsx:50`。
- **请求**：无。纯代理 → `/api/v1/coding-runs`。
- **响应**：200 `CodingRun[]`（上游最多 200 条）。新旧两种形状都要支持（取自测试）：

  ```json
  [
    { "task_id": "t1", "run": "run-20261015-131415.log", "team": "alpha", "cli": "qwen", "worker": "sysdev-coder", "status": "ok", "exit_code": 0, "started_at": "2026-10-15T05:14:15Z", "log_bytes": 2048 },
    { "task_id": "t1", "run": "run-20261014-090000.log", "team": "alpha" }
  ]
  ```

  旧形状（只有 `task_id/run/team`）时，UI 从文件名 `run-YYYYMMDD-HHMMSS.log` 解析出时间（显示为 `2026-10-15 13:14:15`）。`status` 标签：`ok` 成功 / `failed` 失败 / `timeout` 超时 / `blocked` 受阻。
- **权限**：无。
- **状态效果**：只读 seed。

#### 59. `GET /api/agentteams/coding-runs/[taskID]/runs/[run]`

- **调用方**：`agentteamsApi.getCodingRunView(taskID, run, team)`（`agentteams-api.ts:1462`）；UI `coding-runs-section.tsx:73`。另有 `getCodingRunLog()`（:1457，取纯文本）。
- **请求**：
  - `taskID`：长度 ≤128 且匹配 `/^[A-Za-z0-9][A-Za-z0-9._-]*$/`，否则 400 `{"error":"非法任务 ID"}`
  - `run`：匹配 `/^run-\d{8}-\d{6}\.log$/`，否则 400 `{"error":"非法执行记录 ID"}`
  - 查询参数只转发 `team` 与 `format`。
- **响应**：
  - 不带 `format`：200 `text/plain`，原始日志文本。
  - `?format=json`：200 `application/json`，`CodingRunDetail`：

    ```json
    {
      "task_id": "t1", "run": "run-20261015-131415.log", "team": "alpha",
      "meta": { "cli": "qwen", "worker": "sysdev-coder", "runner": "coding-cli", "status": "ok", "exit_code": 0, "timeout_secs": 1800, "started_at": "2026-10-15T05:14:15Z", "ended_at": "2026-10-15T05:19:40Z", "log_bytes": 2048, "prompt_file": "prompt.md", "prompt_sha256": "3b1f…" },
      "input": { "prompt_summary": "实现 /login 接口并补单测", "prompt_sha256": "3b1f…", "prompt": "请在 src/auth 下实现…", "prompt_available": true },
      "output": { "transcript": "$ qwen --task t1\n[plan] 读取 src/auth…\n[done] 6 tests passed\n", "status": "ok", "exit_code": 0 }
    }
    ```

  客户端恒请求 `format=json`：响应 `Content-Type` 含 `application/json` 且对象有 `output` 字段 → 用结构化视图（正文取 `output.transcript`）；否则把响应当纯文本（兼容不识别 `format` 的老 Controller）。不存在 → 404（透传）。
- **权限**：无。
- **状态效果**：只读 seed。mock 建议：新形状的 run 支持 JSON；旧形状的 run 忽略 `format` 恒回 `text/plain`，以覆盖回退分支。

### G. HITL 审计 / 审计日志 / 会话回放

本地审计日志是 BFF 进程自己维护的一份追加日志（JSONL 文件）。它有四个写入来源：`hitl/audit`（#60）、`POST /audit`（#62）、代理写操作自动审计（§1.3）、权限拒绝（§1.2）以及个别路由的显式记录（#68）。`GET /audit`（#61）优先读 Controller 的审计，读不到才回落到这份本地日志。

#### 60. `POST /api/agentteams/hitl/audit`

- **调用方**：`recordHitlAudit()`（`src/lib/hitl-audit.ts:22`，发出后不等待结果）；触发点 `chat/intervention-card.tsx:201,284`（用户在聊天里批准/拒绝人工确认卡片）、`src/lib/hitl-inbox.ts:107`（收件箱收到新确认 / 确认过期）。
- **请求**：JSON

  | 字段 | 类型 | 必填 | 说明 |
  |---|---|---|---|
  | `action` | `'request' \| 'answer' \| 'expire'` | 是 | |
  | `confirmation_id` | string | 是 | |
  | `room_id` | string | 否 | Matrix 房间 |
  | `tool_name` | string | 否 | |
  | `question` | string | 否 | |
  | `answer` | string | 否 | |
  | `elapsed_ms` | number | 否 | 从请求到回答的耗时 |
  | `actor` | string | 否 | |

  错误：体不是 JSON → 400 `{"error":"Invalid JSON body"}`；`action` 非法或缺 `confirmation_id` → 400 `{"error":"action must be one of request/answer/expire and confirmation_id is required"}`。
- **响应**：200 `{"ok":true}`。
- **权限**：无等级门槛（L1 也可写）。
- **状态效果**：向本地审计追加一条：

  ```json
  { "entity_type": "system", "entity_name": "conf-demo-db-migrate-01", "action": "hitl.answer", "details": "{\"confirmation_id\":\"conf-demo-db-migrate-01\",\"room_id\":\"!ops:example.org\",\"tool_name\":\"apply_database_migration\",\"answer\":\"approve\",\"elapsed_ms\":8420}", "severity": "info" }
  ```

  `details` 是 JSON 字符串（只含传入的可选字段）；`action:'expire'` 时 `severity:'warning'`，其余 `info`。`actor` 的取值优先级：Dashboard 会话用户 → 中间件注入的身份头 → 请求体 `actor`（仅当前两者都没有时）；都没有则为 `'unknown'`。`actor_level` 同源。之后 #61 的本地来源可查到该条。

#### 61. `GET /api/agentteams/audit`

- **调用方**：`useAuditEvents(filters)`（`src/hooks/use-audit-events.ts:64`，15s 轮询）；UI `sections/audit-section.tsx:135`、`command-palette.tsx:160`（`{limit:100}`）。
- **请求**：查询参数

  | 参数 | 说明 | 校验失败（400，体 `{"success":false,"error":"..."}`） |
  |---|---|---|
  | `from` / `to` | epoch 毫秒 | `from 不是合法时间戳` / `to 不是合法时间戳` |
  | `entityType` | `worker\|team\|manager\|human\|system` | `entityType 非法` |
  | `limit` | 正整数，默认 200 | `limit 必须为正整数` |
  | `team` | 团队名 | — |

- **权限**：自行判断，**需 L2 及以上**。无身份或 L1 → **403**：

  ```json
  { "success": false, "error": "需要审计权限", "observedLevel": 1, "requiredLevel": 2 }
  ```

  （前端 hook 把任何 403 显示为「需要管理员权限」，与 `requiredLevel:2` 不一致，§5。）
- **响应**（200）：

  ```ts
  interface AuditEventsResponse {
    success: boolean;
    events?: NormalizedAuditEvent[];
    error?: string; observedLevel?: number; requiredLevel?: number;
    scope?: 'all' | 'self' | 'team';
    source?: 'controller' | 'local';
    team?: string;
    note?: string;
    upstreamStatus?: number;
  }
  ```

  取数逻辑：
  1. 先查 Controller `/api/v1/audit`。L3 → `scope:'all'`；L2 → 限定到其第一个可访问团队（`scope:'team'`，带 `team`）。成功：

     ```json
     {
       "success": true, "source": "controller", "scope": "all",
       "events": [
         { "id": "ctrl-0-1795858800000", "timestamp": 1795858800000, "actor": "admin", "entity_type": "human", "entity_name": "ops-li", "action": "grant", "details": "worker.manage | ∅ → sysdev-coder | team: sysdev", "severity": "info", "kind": "capability", "team": "sysdev" }
       ]
     }
     ```

     Controller 事件到统一结构的映射：`kind` 为 `capability`/`approval_level` → `entity_type:'human'`；`channel` → `'worker'`；其他 → `'system'`。`id = ctrl-{序号}-{timestamp}`；`entity_name = target || targetTeam || '—'`；`details = detail`；没有 `detail` 时把存在的部分用 ` | ` 连起来：`capability`、`"{before 用 ', ' 连接} → {after 用 ', ' 连接}"`（空数组显示为 `∅`；`before`/`after` 都没有则省略这一段）、`team: {targetTeam}`，全都没有时为 `—`；`kind:'source'` 也映射为 `'system'`；`severity` 恒 `info`；`team = targetTeam`。缺 `ts`（字符串）或 `action`（字符串）的事件被丢弃。
  2. 回落到本地日志（仍是 200），并带 `note`：

     | 触发 | `note` |
     |---|---|
     | Controller 404 | `Controller 版本暂不支持审计查询，显示本实例本地日志` |
     | Controller 不可达（502） | `Controller 不可达，显示本实例本地日志` |
     | 响应无法解析 | `Controller 审计响应无法解析，显示本实例本地日志` |
     | 查询抛异常 | `Controller 审计查询异常，显示本实例本地日志` |
     | L2 且解析不出可访问团队 | `无法解析你可访问的团队，显示本实例本地日志` |

     ```json
     {
       "success": true, "source": "local", "scope": "self",
       "note": "Controller 版本暂不支持审计查询，显示本实例本地日志",
       "events": [
         { "id": "audit-mi3k2f9a-1-x7q2", "timestamp": 1796004300000, "actor": "ops-li", "actor_level": 2, "entity_type": "system", "entity_name": "conf-demo-db-migrate-01", "action": "hitl.answer", "details": "{\"confirmation_id\":\"conf-demo-db-migrate-01\",\"answer\":\"approve\"}", "severity": "info" }
       ]
     }
     ```

     本地来源：L3 → `scope:'all'`；非 L3 → `scope:'self'`，只返回 `actor` 等于本人的记录。本地来源**不使用 `limit` 参数**，固定最多 100 条，新 → 旧。
  3. Controller 返回其他错误状态 → **502** `{"success":false,"source":"controller","error":"...","upstreamStatus":<n>}`。
- **状态效果**：只读。mock 建议提供开关在「controller 来源」与「local 回落」之间切换（默认 local，这样 #60/#62 及所有写操作产生的审计能立刻在审计页看到，便于验证）；两种来源都要应用 `from/to/entityType` 过滤。

#### 62. `POST /api/agentteams/audit`

- **调用方**：v1.4.1 前端没有调用方（仅服务端能力）。
- **请求**：JSON `{ entity_type, entity_name, action, details?, severity? }`。错误（体 `{"success":false,"error":"..."}`）：
  - 无身份头 → 403 `无身份头，禁止写入审计`
  - 400：`请求体不是合法 JSON` / `请求体必须为对象` / `entity_type 非法` / `entity_name 必填` / `action 必填` / `severity 非法（仅 info/warning/error）`
  - 500：`审计写入失败`
- **响应**：200 `{"success":true,"id":"audit-mi3k2f9a-2-k1p0"}`。
- **权限**：`('manage','audit','write')` → L3，否则 §1.2 的 403。
- **状态效果**：追加一条本地审计（`actor`、`actor_level`、`source_ip` 取自会话/请求），返回其 `id`。

#### 63. `POST /api/agentteams/replay/export`

- **调用方**：在 `src/` 中检索 `replay/export`，没有任何浏览器端代码发起 POST（只有 #64 的 GET 调用）；生成的回放由 `src/app/replay/[id]/page.tsx` 展示（该页面是服务端组件，直接从磁盘读回放目录，不经 HTTP）。
- **请求**：JSON `{ homeserver: string; room: string; sinceEpochSec?: number }`；请求头 `Authorization: Bearer <Matrix access token>`。
  - 无身份 → 401 `{"error":"登录后才能导出会话回放"}`
  - 体不是 JSON → 400 `{"error":"Invalid JSON body"}`
  - 缺字段 → 400 `{"error":"homeserver and room are required"}`
  - 无 Bearer → 401 `{"error":"Missing Matrix access token"}`
  - 导出为空/失败 → 502 `{"error":"no messages exported for the given room filter"}`（或上游错误文本）
- **响应**：200

  ```json
  { "replayId": "9f2c4a7e1b3d5f60718293a4b5c6d7e8", "url": "/replay/9f2c4a7e1b3d5f60718293a4b5c6d7e8", "messages": 42 }
  ```
- **权限**：登录即可（无等级门槛）。
- **状态效果**：生成并保存回放包（类型取自 `src/app/replay/[id]/page.tsx`）：

  ```ts
  interface ReplayBundle {
    replayId: string;          // 32 位小写十六进制
    createdAt: string;
    room: string;
    exportedBy?: string;
    messages?: number;
    files: Record<string, string | { path: string; content?: string }>;   // 导出的 JSONL 文件，key 为文件名
    auditEvents?: AuditEventRecord[];
  }
  ```

  之后 #64 可按 `room` 或 `id` 查到。`files` 的每个值（字符串，或对象的 `content`）是 JSONL 文本，每行一条扁平化的 Matrix 事件（`ExportedJsonlRecord`，见 §3.6）；回放页按 key 排序读取所有文件、逐行解析（缺 `event_id`/`type`/`sender` 的行被丢弃）、再按 `origin_server_ts`（缺省取 `timestamp`）升序排列。`auditEvents` 为空时，回放页改从本地审计里挑出 `details` 解析出的 `roomId` 等于 `room`、或 `entity_name` 等于 `room` 的记录。`files` 的 key 命名规则：未确定（回放页不依赖 key 名）。mock 建议不真正访问 Matrix，直接用固定消息集生成。

#### 64. `GET /api/agentteams/replay/export`

- **调用方**：`sections/audit-section.tsx:48`（审计行「查看回放」，用 `?room=` 查找，拿到 `url` 后跳转 `/replay/{id}`）。`?id=` 模式在 v1.4.1 没有浏览器端调用方（回放页是服务端组件，直接读磁盘）；Vue 版的回放页需要通过它取包。
- **请求与响应**：两种模式
  - `?room=<roomId>`：需 **L2+**，否则 403 `{"success":false,"error":"需要审计权限","requiredLevel":2}`。找到 → 200 `{"found":true,"replayId":"…","url":"/replay/…"}`；找不到 → **404** `{"found":false,"room":"<roomId>"}`。
  - `?id=<replayId>`：无等级门槛。`id` 不匹配 `/^[a-f0-9]{32}$/` → 400 `{"error":"invalid replay id"}`；不存在 → 404 `{"error":"replay not found"}`；存在 → 200 回放包 JSON 原文。
- **状态效果**：只读。审计行里的引用由 `src/lib/replay/audit-ref.ts` 的 `parseAuditRef` 从 `details` 解析出 `{roomId?, eventId?, confirmationId?, taskId?, replayId?}`，所以 seed 的 HITL 审计 `details` 里应带 `room_id`，且存在一个该房间的回放包。

### H. Tracing 与可观测配置

#### 65. `GET /api/agentteams/traces`

- **调用方**：`sections/tracing-section.tsx:14-19` 的 `read(path)`（裸 fetch，恒解析 JSON；非 2xx 取 `data.error ?? '读取 Tracing 失败'`）。两个查询都 10s 轮询。
- **请求**：两种模式
  1. `?options=resources` → 返回筛选器选项与配置状态。
  2. 列表：`?worker=&runtime=&task=&hours=&session=&team=&room=&page=`——前端**每次都带齐全部 8 个 key**，未选的为空串；`hours ∈ '1'|'24'|'168'`（默认 `'24'`）；`page` 从 1 开始。`runtime` 选项：`qwenpaw`、`copaw`、`hermes`、`openclaw`、`deepseek-harness`、`openhuman`。
- **响应**：
  - 模式 1：200

    ```ts
    interface TraceScope {
      teams: Array<{ name: string; label: string }>;
      workers: Array<{ name: string; team: string; runtime?: string }>;
      canConfigure?: boolean;        // 路由恒返回；= (level === 3)
      tracingConfigured?: boolean;   // 路由恒返回
      tracingEnabled?: boolean;      // 路由恒返回
    }
    ```

    ```json
    { "teams": [{ "name": "sysdev", "label": "系统研发" }], "workers": [{ "name": "sysdev-coder", "team": "sysdev", "runtime": "qwenpaw" }, { "name": "own", "team": "" }], "canConfigure": true, "tracingConfigured": true, "tracingEnabled": true }
    ```

    `tracingConfigured === false` → 空状态「Tracing 未配置」；`tracingEnabled === false` →「Tracing 未启用」；两者任一为 false 时前端不发列表请求。
  - 模式 2：200

    ```ts
    interface TraceList { data: TraceSummary[]; meta: { page: number; totalPages: number; totalItems: number } }
    ```

    ```json
    {
      "data": [
        { "id": "tr-0001", "name": "worker-turn", "timestamp": "2026-11-30T01:20:00.000Z", "userId": "sysdev-coder", "sessionId": "sess-login-01", "tags": ["agentteams", "worker-turn", "team:sysdev"], "metadata": { "agentteams.task.id": "t2", "agentteams.project.id": "proj-20260820-121657", "agentteams.upstream.trace_id": "4bf92f3577b34da6a3ce929d0e0e4736" }, "latency": 12.4, "totalCost": 0.0183 }
      ],
      "meta": { "page": 1, "totalPages": 1, "totalItems": 1 }
    }
    ```

    （`metadata` 的 key 中，`agentteams.upstream.trace_id` 在 UI 中被读取；`agentteams.task.id`/`agentteams.project.id` 来自任务详情里的追踪提示文案；其他 key：未确定。`latency` 的单位是秒——列表里显示为 `{latency.toFixed(2)} s`，为空显示 `—`；`totalCost` 显示为 `${totalCost.toFixed(6)}`，任一观测缺费用时显示「未计价」。）分页：`backend:'agentloop'` 时 BFF 固定每页 20 条；`langfuse` 后端由 Controller 分页，页大小未确定。
  - 错误（体 `{"error":"..."}`）：401 `请先登录`；资源范围解析失败 → 401/403/503 `无法确认当前账号的资源访问范围`、401 `请重新登录以确认资源访问范围`、503 `资源访问范围响应无效`；读配置失败 → `无法读取 Controller 可观测配置`；后端查询失败 → 502 `Tracing 查询失败`。
- **权限**：登录即可；结果按调用者可访问的团队/Worker 过滤（过滤依据：trace 的 `userId` = Worker 名，`tags` 含 `team:{id}`）。L3 看全部。
- **状态效果**：只读 seed，但两个开关必须跟随 #68 保存的配置变化：`tracingConfigured = Boolean(collectorEndpoint && (backend === 'agentloop' ? agentloop.project : langfuseUrl))`，`tracingEnabled = (enabled === true)`。mock 列表过滤：`worker` 比对 `userId`；`team` 比对 `team:{id}` 标签；`session` 比对 `sessionId`；`hours` 按 `timestamp` 截断；`task`/`room`/`runtime` 的精确比对字段：未确定（建议分别比对 `metadata['agentteams.task.id']`、`metadata` 中的房间 id、Worker 的 runtime）。
- **附带的前端行为**：「导出会话」会循环请求 `?session={id}&page={n}` 直到取完，再逐条请求 #66，最后在浏览器端生成 `worker-session-traces.json`（`{schemaVersion:1, sessionId, exportedAt, traces}`）——不需要服务端下载接口。

#### 66. `GET /api/agentteams/traces/[traceId]`

- **调用方**：`tracing-section.tsx` 的 `read('/' + traceId)`（点开某条 trace、以及导出会话时）。
- **响应**：200 `TraceDetail`（= `TraceSummary` + `observations` 等）：

  ```json
  {
    "id": "tr-0001", "name": "worker-turn", "timestamp": "2026-11-30T01:20:00.000Z", "userId": "sysdev-coder", "sessionId": "sess-login-01",
    "tags": ["agentteams", "worker-turn", "team:sysdev"], "metadata": { "agentteams.upstream.trace_id": "4bf92f3577b34da6a3ce929d0e0e4736" }, "latency": 12.4, "totalCost": 0.0183,
    "backend": "langfuse", "backendUrl": "https://langfuse.example.com/project/p-1/traces/tr-0001", "langfuseUrl": "https://langfuse.example.com/project/p-1/traces/tr-0001",
    "observations": [
      { "id": "ob-1", "parentObservationId": null, "name": "turn", "type": "SPAN", "startTime": "2026-11-30T01:20:00.000Z", "endTime": "2026-11-30T01:20:12.400Z", "level": "DEFAULT" },
      { "id": "ob-2", "parentObservationId": "ob-1", "name": "chat glm-5.2", "type": "GENERATION", "startTime": "2026-11-30T01:20:00.200Z", "endTime": "2026-11-30T01:20:05.000Z", "level": "DEFAULT", "model": "glm-5.2", "usage": { "input": 1820, "output": 412, "total": 2232 }, "calculatedTotalCost": 0.0183, "input": [{ "role": "user", "content": "实现 /login 接口" }], "output": { "role": "assistant", "content": "先读取现有鉴权代码。" } },
      { "id": "ob-3", "parentObservationId": "ob-1", "name": "read_file", "type": "TOOL", "startTime": "2026-11-30T01:20:05.100Z", "endTime": "2026-11-30T01:20:05.400Z", "level": "DEFAULT", "metadata": { "gen_ai.operation.name": "execute_tool" }, "input": { "path": "src/auth/login.ts" }, "output": "export async function login() {…}" },
      { "id": "ob-4", "parentObservationId": "ob-1", "name": "http POST /deploy", "type": "SPAN", "startTime": "2026-11-30T01:20:06.000Z", "endTime": "2026-11-30T01:20:06.300Z", "level": "ERROR", "statusMessage": "upstream 502", "metadata": { "http.response.status_code": 502 } }
    ]
  }
  ```

  `backendUrl`/`langfuseUrl` 仅 L3 返回，其他等级为 `null`。UI 分支依据：`type==='GENERATION'`（模型调用）、`type==='TOOL'` 或 `metadata['gen_ai.operation.name']==='execute_tool'`（工具调用）、`level==='ERROR'`、`metadata['http.response.status_code'] >= 400`。（`type`/`level` 的其他取值如 `SPAN`、`DEFAULT` 沿用 Langfuse 约定，完整集合：未确定。）
  错误：401 `{"error":"请先登录"}`；不存在或越权 → 404 `{"error":"Trace 不存在或无权访问"}`。
- **权限**：登录；范围同 #65。
- **状态效果**：只读 seed。

#### 67. `GET /api/agentteams/observability`

- **调用方**：`sections/tracing-settings-dialog.tsx:15-21` 的 `configuration('GET')`（Tracing 页「设置」对话框）；`sections/workers/worker-detail-panel.tsx:244`。错误统一读 `data.error ?? '可观测操作失败'`。
- **响应**：200 `ObservabilityView`（密钥类字段不回显，只给是否已配置）：

  ```json
  {
    "backend": "langfuse",
    "agentloop": { "region": "", "workspace": "", "project": "", "logstore": "" },
    "enabled": true, "captureContent": false, "mode": "collector",
    "langfuseUrl": "http://langfuse.internal:3000", "publicUrl": "https://langfuse.example.com",
    "projectId": "p-1", "publicKey": "pk-lf-1234",
    "collectorEndpoint": "http://otel-collector.internal:4318",
    "revision": "7",
    "secretKeyConfigured": true, "collectorHeadersConfigured": false
  }
  ```

  `revision === 'environment'` 表示「尚未保存过配置（当前值来自环境变量）」，此时「下发到 Worker」不可用。
- **权限**：自行判断：无身份 → 401 `{"error":"请先登录"}`；**非 L3 → 403 `{"error":"仅管理员可以配置可观测"}`（GET 也拦）**。
- **状态效果**：返回当前配置视图。

#### 68. `PUT /api/agentteams/observability`

- **调用方**：`tracing-settings-dialog.tsx` 的 `configuration('PUT', draft)`（「保存」）。
- **请求**：JSON 对象（否则 400 `{"error":"请求须为 JSON 对象"}`）。体 = 完整草稿：`{ ...ObservabilityView, secretKey: string, collectorHeaders: string }`。**`secretKey`、`collectorHeaders` 为空串表示「保留已保存的值」**；`revision` 回传上次读到的值用于并发控制。
- **响应**：200 → 新的 `ObservabilityView`（`revision` 变化）。`revision` 过期 → 409 `{"error":"configuration changed"}`（取自测试）。
- **权限**：L3（同 #67）。
- **状态效果**：保存配置并递增 `revision`；`secretKey`/`collectorHeaders` 非空时更新并把对应 `*Configured` 置 `true`；#67 回读一致；#65 的 `tracingEnabled` 跟随 `enabled`。BFF 显式追加审计 `{"entity_type":"system","entity_name":"observability","action":"observability.configure","details":"Controller 可观测配置已保存"}`。

#### 69. `POST /api/agentteams/observability`

- **调用方**：`tracing-settings-dialog.tsx` 的 `configuration('POST', …)`：「测试连接」与「下发到 Worker」。
- **请求**：JSON 对象，`action` 必须是 `'test'` 或 `'apply'`，否则 400 `{"error":"未知可观测操作"}`。BFF 转发到 `/api/v1/observability/{action}`（超时 30s）。
  - 测试：`{ "action": "test", "settings": <与 #68 相同的草稿> }`
  - 下发：`{ "action": "apply", "workers": ["sysdev-coder"], "revision": "7" }`（UI 只列出 runtime 为 `qwenpaw`/`hermes` 的 Worker）
- **响应**：
  - `test` → 200 `{ "projectId": "p-1", "projectName": "agentteams-prod", "message": "连接成功" }`（UI 提示 `"{projectName}：{message}"`，langfuse 后端时把 `projectId` 回填到表单）。`backend:'agentloop'` 时的返回细节：未确定。失败 → 非 2xx `{"error":"..."}`。
  - `apply` → 200 `{ "results": [{ "name": "sysdev-coder", "success": true, "message": "已下发" }, { "name": "ops-hermes", "success": false, "message": "worker not running" }] }`（`message` 文案：未确定）。
- **权限**：L3。
- **状态效果**：`test` 无状态变更（mock 规则建议：`langfuseUrl` 含 `invalid` → 502 `{"error":"连接失败"}`）；`apply` 把 revision 记到各 Worker 上（Worker 侧如何体现：属 workers 文档范围）。

### I. 日志与诊断

三条路由都要求 L3，且在无状态降级时返回 501（§1.4）。

#### 70. `GET /api/agentteams/logs/[component]`

- **调用方**：`agentteamsApi.getLogs(component, options)`（`agentteams-api.ts:1906`）→ `useLogs()`（`src/hooks/use-agentteams-logs.ts:5`）。v1.4.1 中没有页面组件使用该 hook。
- **请求**：`component ∈ {controller, manager, matrix, minio, higress}`，否则 404 `{"error":"Unknown log component \"{c}\". Known: controller, manager, matrix, minio, higress"}`。`?tail=`（默认 500，夹到 1..10000）。客户端还会发 `since`、`level`，路由不读取。
- **响应**：200 `LogLine[]`：

  ```json
  [
    { "timestamp": "2026-11-30T01:00:00.123Z", "level": "info", "component": "controller", "message": "reconcile worker sysdev-coder: ready" },
    { "timestamp": "2026-11-30T01:00:02.456Z", "level": "error", "component": "controller", "message": "failed to list projects: minio timeout" }
  ]
  ```

  `level`：来自 stderr 的行为 `error`，其余 `info`。上游失败 → `{"error":"Docker API returned {status}: {text}"}`（状态码透传）或 502。
- **权限**：`('manage','container-log',component)` → L3。
- **状态效果**：只读 seed（每个组件若干行，取末尾 `tail` 行）。

#### 71. `POST /api/agentteams/debug-log`（下载调试包 ZIP）

- **调用方**：`src/plugins/wen-tian/diagnostics-page.tsx:349`（`handleDownloadZip`，问天诊断页「下载日志包」）。
- **请求**：JSON

  | 字段 | 类型 | 默认 | 说明 |
  |---|---|---|---|
  | `range` | string | `'1h'` | `<正整数><m\|h\|d>`，上限 30d |
  | `redact` | boolean | — | 只能为 `true` 或省略 |
  | `container` | string | — | 只收集某容器 |
  | `room` | string | — | 只导出某房间 |
  | `messagesOnly` | boolean | — | |
  | `homeserver` | string | — | Matrix 地址 |

  可选请求头 `Authorization: Bearer <Matrix token>`（带了才导出 Matrix 消息）。
  400（体 `{"error":"..."}`）：`Invalid JSON body`、`Field '{key}' must be a string`、`Field '{key}' must be a boolean`、`PII redaction cannot be disabled: debug bundles are always redacted`、`Invalid range format: '{r}'. Use e.g. 10m, 1h, 1d`、`Range must be a positive number`、`Range too large: maximum is 30d`。
- **响应**：200 二进制 ZIP

  ```
  Content-Type: application/zip
  Content-Disposition: attachment; filename="agentteams-debug-log-{YYYYMMDD-HHMMSS}.zip"
  Cache-Control: no-store
  ```

  包内结构：`summary.txt`、`matrix-messages/<Room>_<id>.jsonl`、`agent-sessions/<container>/<session>.jsonl`、`container-logs/<container>.log` 与 `container-logs/<container>.state.json`。`summary.txt` 内容：

  ```
  AgentTeams Debug Log
  Exported at: 2026-11-30T02:00:00.000Z
  Range: last 1h (since 2026-11-30T01:00:00.000Z)
  PII redaction: on

  Matrix messages: 0 messages from 0 rooms
  Agent sessions: 12 events from 2 sessions
  Container diagnostics: 3 containers
  ```

  前端：非 2xx 时读 JSON 的 `error`；成功则取 blob，文件名从 `Content-Disposition` 解析，解析不到用 `agentteams-debug-log-{Date.now()}.zip`。
- **权限**：`('manage','debug-log','collect')` → L3。
- **状态效果**：无状态变更。mock 需返回一个**真实可解压**的 ZIP（至少含 `summary.txt` 与一个 `container-logs/*.log`），`range` 回显在 summary 里。

#### 72. `POST /api/agentteams/wen-tian/logs`（SSE over POST）

- **调用方**：`src/plugins/wen-tian/diagnostics-page.tsx:300`（`handleDiagnose` → `collectSSE(url, body, headers, signal)`，用 `fetch` 读流，可中止）。
- **请求**：JSON

  | 字段 | 类型 | 说明 |
  |---|---|---|
  | `range` | string，默认 `'1h'` | 同 #71 |
  | `redact` | boolean | 只能 `true`/省略 |
  | `symptom` | string（≤4000） | 故障现象；UI 要求必填 |
  | `model` | string | 匹配 `/^[\w:.\-/]{1,128}$/` |
  | `snapshot` | string（≤8192） | 前端采集的集群快照文本 |
  | `container` / `room` / `homeserver` | string | 可选 |

  400（体 `{"error":"..."}`）：`Invalid JSON body`、`'range' must be a string`、`'redact' must be a boolean`、`PII redaction cannot be disabled: log bundles are always redacted`、`'symptom' must be a string`、`'model' must be a string`、`'snapshot' must be a string`、`'model' contains invalid characters`，以及与 #71 相同的 range 错误。
- **响应**：200 流

  ```
  Content-Type: text/event-stream
  Cache-Control: no-cache
  X-Accel-Buffering: no
  ```

  帧格式 `event: {name}\ndata: {json}\n\n`，**有命名事件**。事件顺序：

  | 顺序 | event | data |
  |---|---|---|
  | 1 | `progress` | `{"phase":"listing","pct":5,"message":"正在扫描容器…"}` |
  | 2..n | `progress` | `{"phase":"collecting","pct":15..55,"message":"正在收集 {容器名} 的日志…"}`（每个容器一条） |
  | 3 | `progress` | `{"phase":"sessions","pct":60,"message":"正在导出 Agent 会话记录…"}` |
  | 4 | `progress` | `{"phase":"matrix","pct":75,"message":"正在导出 Matrix 消息…"}`（仅当带了 Matrix token 与 homeserver） |
  | 5 | `progress` | `{"phase":"bundling","pct":90,"message":"日志收集完成，正在提交 AI 分析…"}` |
  | 6 | `summary` | `{"summary":"<summary.txt 文本>","fileCount":7,"totalBytes":48213}`（前端忽略） |
  | 7 | `progress` | `{"phase":"analyzing","pct":95,"message":"AI（{model}）正在分析日志…"}` |
  | 8 | `chunk` ×N | `{"content":"<Markdown 增量>"}` |
  | 9 | `progress` | `{"phase":"done","pct":100,"message":"分析完成"}` |
  | 10 | `result` | `{"answer":"<完整 Markdown>"}` |

  失败路径：未配置 LLM Key 时在第 6 步后发 `event: error` / `{"error":"LLM API key is not configured. Set AGENTTEAMS_LLM_API_KEY."}`；LLM 返回错误 → `error` / `{"error":"LLM returned {status}: {text}"}`。HTTP 状态仍是 200。

  前端处理：`progress` 更新进度条（`pct`、`message`）；`chunk` 追加到正文；`result` 用 `answer` 覆盖正文并提示「AI 日志分析诊断完成」；`error` 抛出并显示。

  `answer` 的 Markdown 约定章节：`## 🩺 诊断结论`（含 `严重程度：🔴 紧急 | 🟠 严重 | 🟡 注意 | 🟢 健康` 之一）、`## 📋 诊断概要`、`## 🕐 关键事件时间线`、`## 🔍 根因分析`、`## 🛠️ 修复建议`、`## 🛡️ 预防措施`、`## ❓ 需要补充的信息`。
- **权限**：`('manage','wen-tian','logs')` → L3（校验失败返回普通 JSON 403，不是 SSE）。
- **状态效果**：无状态变更。mock 需真正分帧流式输出（帧间留 100–300ms 间隔以便进度条可见），并在客户端断开时停止；建议 `symptom` 含 `__error__` 时走 `error` 事件分支。

### J. 语音识别

#### 73. `GET /api/agentteams/speech`

- **调用方**：`chat/voice-input.tsx:64`（聊天输入框的语音按钮，决定是否提供「云端识别」）。
- **响应**：200 `{"dashscopeAvailable": true}`，头 `Cache-Control: no-store`。401 `{"error":"Unauthorized"}`；读配置失败 → 503 `{"error":"无法读取语音服务配置"}`。
- **权限**：登录即可。
- **状态效果**：`dashscopeAvailable` = 是否已保存 API Key（跟随 #76）。

#### 74. `POST /api/agentteams/speech`

- **调用方**：`chat/voice-input.tsx:145`（录音结束后提交）。
- **请求**：
  - 查询参数 `language ∈ zh|en|auto`（默认 `zh`；其他值 → 400 `{"error":"不支持的识别语言"}`）
  - 请求头 `Content-Type: audio/wav`（否则 415 `{"error":"请提交 WAV 录音"}`）
  - 请求体：**WAV 原始字节**（16 kHz 单声道 PCM，≤ 60 秒，即 ≤ 1,920,044 字节）
- **响应**：200 `{"text":"帮我看一下登录任务的进度"}`。错误（体 `{"error":"..."}`）：

  | 状态 | error |
  |---|---|
  | 403 | `当前账号无权使用付费语音识别`（L1） |
  | 503 | `管理员尚未配置百炼语音识别，请使用本地免费识别`（未配置 API Key） |
  | 413 | `录音超过 60 秒限制` |
  | 400 | `缺少录音` / `录音为空或超过 60 秒` / `录音格式必须为 16 kHz 单声道 PCM WAV` |
  | 429 | `语音服务限流，请稍后重试` |
  | 422 | `未识别到语音，请重试` |
  | 504 | `语音识别超时，请重试` |
  | 502 | `百炼语音识别失败，请管理员检查服务配置` / `语音识别服务连接失败，请重试` |
- **权限**：L2 及以上。
- **状态效果**：无。mock 建议：校验 `Content-Type` 与体积，校验 RIFF/WAVE 头后返回固定文本。

#### 75. `GET /api/agentteams/speech/config`

- **调用方**：`src/components/dashboard/settings/speech-settings.tsx:36`（设置页「语音服务」）。
- **响应**：200 `{ baseUrl: string; model: string; apiKeyConfigured: boolean }`。默认 `baseUrl = "https://dashscope.aliyuncs.com/compatible-mode/v1"`、`model = "qwen3-asr-flash"`。

  ```json
  { "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1", "model": "qwen3-asr-flash", "apiKeyConfigured": false }
  ```

  401；非 L3 → 403 `{"error":"仅管理员可配置语音服务"}`；503 `{"error":"无法读取语音配置，请检查服务端存储"}`。
- **权限**：L3（GET 也拦）。
- **状态效果**：只读。

#### 76. `PUT /api/agentteams/speech/config`

- **调用方**：`speech-settings.tsx:63`（「保存」）。
- **请求**：JSON `{ baseUrl: string; model: string (≤128); apiKey?: string (≤4096); clearApiKey?: boolean }`。错误（体 `{"error":"..."}`）：
  - 400 `请填写有效的服务地址、模型和 API Key`
  - 400 `服务地址须为 HTTPS，不能包含账号、密码或查询参数`
  - 400 `修改服务主机时，请重新填写对应的 API Key`（`baseUrl` 的主机变了但没带新的 `apiKey`）
  - 503 `语音配置保存失败，请检查服务端存储权限`
- **响应**：200 `{ baseUrl, model, apiKeyConfigured }`。
- **权限**：L3（403 同 #75）。
- **状态效果**：保存 `baseUrl`/`model`；`apiKey` 为空或省略 → 保留原 Key；`clearApiKey:true` → 清除；#75、#73 立即反映。

---

## 3. 核心数据模型

以下接口定义逐字取自源码（去掉注释），每块前标明出处。「服务端内部」表示该结构只在 BFF 内部使用、不直接出现在浏览器响应里，但 mock 需要按它存数据。

### 3.1 模型与网关

```ts
// src/hooks/use-agentteams-models.ts
export interface SglangModelsResponse { enabled: boolean; models: string[]; error?: string }

// src/hooks/use-gateway-route-catalog.ts
export interface GatewayRouteUpstream { provider: string; weight?: number }
export interface GatewayRouteInfo { name: string; upstreams?: GatewayRouteUpstream[]; allowedConsumers?: string[] }

// src/lib/agentteams-api.ts
export interface CreateConsumerRequest { name: string; credential_key?: string }
export interface ConsumerResponse { name: string; consumer_id?: string; api_key?: string; status?: string }
```

模型提供商 / AI 路由（交叉引用，接口在 `/api/higress/**`，类型在 `src/lib/higress-api.ts`）：

```ts
export interface LlmProvider {
  name: string;
  type: string;           // openai, claude, qwen, deepseek, gemini, ollama, ...
  protocol?: string;      // 'openai/v1' | 'original'
  tokens: string[];       // API keys (multiple for rotation)
  tokenFailoverConfig?: {
    enabled: boolean;
    failureThreshold: number;
    successThreshold: number;
    healthCheckInterval: number;
    healthCheckModel: string;
  };
  rawConfigs?: Record<string, unknown>;
}
export interface LlmProviderResponse {
  name: string;
  type: string;
  protocol?: string;
  tokenCount: number;     // masked: only show count, not actual keys
  tokenFailoverConfig?: LlmProvider['tokenFailoverConfig'];
  rawConfigs?: Record<string, unknown>;
}
export interface AiRouteAuthConfig {
  enabled: boolean;
  allowedCredentialTypes: string[];
  allowedConsumers?: string[];
}
export interface AiRoute {
  name: string;
  domains?: string[];
  pathPredicate: { matchType: string; matchValue: string };
  upstreams: { provider: string; weight: number; modelMapping?: Record<string, string> }[];
  modelPredicates?: { matchType: string; matchValue: string }[];
  authConfig?: AiRouteAuthConfig;
  fallbackConfig?: Record<string, unknown>;
  fallbackConfigWritable?: boolean;
  cors?: Record<string, unknown>;
  headerControl?: Record<string, unknown>;
}
export interface ModelMappingRule { pattern: string; targetModel: string }
```

### 3.2 MCP

```ts
// src/lib/agentteams-api.ts（与 src/app/api/agentteams/mcps/route.ts 内的同名接口一致）
export interface McpServerConfig {
  name: string;
  url: string;
  transport: 'sse' | 'streaminghttp';
  type?: 'streamable-http-proxy' | 'sse-proxy' | 'rest-to-mcp';
  timeout?: number;
  headers?: Record<string, string>;
  description?: string;
  createdAt: string;
  updatedAt: string;
}
export interface McpTestResult { success: boolean; message: string; statusCode?: number; latencyMs?: number }

// src/hooks/use-mcp-catalog.ts
export interface MCPWorkerRef { name: string; team?: string }
export interface MCPCatalogServer {
  name: string; source?: string; transport?: string; url?: string; timeout?: number; trusted?: boolean; workers?: MCPWorkerRef[];
}
```

UI 用到的枚举：`transport`（`sse`/`streaminghttp`）、`type`（三种代理类型）、目录 `source`（`registry`/`worker-spec`/`both`）、`trusted`（布尔）。

### 3.3 技能

```ts
// src/lib/skill-center-types.ts
export interface SkillEntry {
  name: string;
  description: string;
  source: 'custom' | 'nacos' | 'builtin';
  sourceAlias?: string;
  version?: string;
  nacosVersion?: string;
  createdAt: string;
  updatedAt: string;
  fileCount: number;
}
export interface SkillListResponse { skills: SkillEntry[]; total: number }
export interface SkillCreateResponse extends SkillEntry { success: boolean }
export interface SkillDetailResponse { skill: SkillEntry; files: string[] }
export interface NacosConfig {
  registryUrl: string;
  namespace: string;
  alias?: string;
  protocol?: 'http' | 'https';
  apiPrefix?: string;
  mode?: 'services' | 'skills';
  username?: string;
  password?: string;
  lastSyncAt?: string;
  lastSyncStatus?: 'success' | 'error';
  lastSyncError?: string;
}
export interface NacosConfigResponse { config: NacosConfig | null }
export interface NacosSyncResponse { success: boolean; synced: number; errors?: string[] }
export const SKILL_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
export const SKILL_PACKAGE_MAX_BYTES = 64 * 1024 * 1024;
export const SKILLS_BUCKET = 'skills';
export const SKILLS_METADATA_PREFIX = 'skills/';
export const GLOBAL_SKILLS_PREFIX = 'agents/global/skills/';

// src/lib/nacos-sync-engine.ts
export interface SyncEvent {
  type: 'skill-updated' | 'skill-unchanged' | 'skill-failed' | 'full-sync-start' | 'full-sync-end' | 'error';
  skillName?: string;
  version?: string;
  timestamp: number;
  message: string;
  synced?: number;
  failed?: number;
  skipped?: number;
}
```

UI 用到的枚举：`source`（决定徽标与是否可编辑/删除/覆盖）、`lastSyncStatus`、Nacos 密码占位符 `"__nacos-saved__"`。

### 3.4 项目 / 任务 / 产物 / 工作流 / 子会话 / 事件

```ts
// src/lib/agentteams-projects-api.ts
export type ProjectStatus = 'planning' | 'active' | 'paused' | 'completed' | 'unknown';
export type WorkflowNodeStatus = 'pending' | 'delegated' | 'in-progress' | 'completed' | 'revision' | 'blocked';

export interface ProjectSummary {
  project_id: string;
  title: string;
  status: ProjectStatus;
  plan_type?: 'dag' | 'loop';
  team_id?: string;
  mode?: 'project' | 'quick';
  created_at?: string | number;
  updated_at?: string | number;
}
export interface WorkflowNode { id: string; name: string; status: WorkflowNodeStatus; assignee?: string }
export interface WorkflowEdge { source: string; target: string; conditional?: boolean }
export interface InterruptActionRequest { action: string; args?: Record<string, unknown> }
export interface InterruptConfig { allow_ignore: boolean; allow_respond: boolean; allow_edit: boolean; allow_accept: boolean }
export interface WorkflowInterrupt {
  id: string;
  value: string;
  action_request?: InterruptActionRequest;
  config?: InterruptConfig;
  description?: string;
}
export interface WorkflowValues {
  project_id: string;
  title: string;
  status: ProjectStatus;
  plan_type?: 'dag' | 'loop';
  team_id?: string;
  mode?: 'project' | 'quick';
  task_count?: Record<string, number>;
}
export interface WorkflowLoopTask { task_id: string; title: string; assigned_to?: string; depends_on?: string[]; status?: string }
export interface WorkflowLoop {
  goal?: string;
  stop_condition?: string;
  iteration_template?: string;
  current_iteration?: number;
  max_iterations?: number;
  status?: string;
  pause_sources?: string[];
  tasks?: WorkflowLoopTask[];
  history?: unknown[];
}
export interface TaskTransition { ts: string; from?: string; to: string; action: string; actor?: string; note?: string; seq?: number }
export interface WorkflowTaskDetail {
  task_id: string;
  project_id?: string;
  status?: string;
  spec_path?: string;
  assigned_to?: string;
  summary?: string;
  result_status?: string;
  deliverables?: unknown[];
  result_path?: string;
  cancel_reason?: string;
  history?: TaskTransition[];
}
export interface WorkflowResponse {
  project_id: string;
  title: string;
  status: ProjectStatus;
  plan_type?: 'dag' | 'loop';
  team_id?: string;
  mode?: 'project' | 'quick';
  source?: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  next: string[];
  interrupts: WorkflowInterrupt[];
  values?: WorkflowValues;
  loop?: WorkflowLoop;
  requester?: string;
  requester_report?: Record<string, unknown>;
  reply_route?: Record<string, unknown>;
  source_room_id?: string;
  tasks_detail?: WorkflowTaskDetail[];
  updated_by?: string;
  updated_at?: string;
  pause_reason?: string;
}
export interface ProjectListResponse {
  projects: ProjectSummary[];
  total: number;
  error?: string;
  degraded?: boolean;
  degradedReason?: 'api-not-deployed' | 'controller-error';
}
export interface ProjectHistorySnapshot { timestamp: string }
export interface ProjectHistoryResponse { project_id: string; snapshots: ProjectHistorySnapshot[] }
export interface ProjectHistorySnapshotDetail {
  status?: string; title?: string; updated_by?: string; updated_at?: string; pause_reason?: string; tasks?: unknown[];
}
export interface ProjectEvent { ts: string; task_id: string; from: string; to: string; actor?: string; action: string; note?: string; seq?: number }
export interface ProjectEventsResponse { project_id: string; events: ProjectEvent[]; next_cursor?: string; cursor_expired?: boolean }
export interface ProjectSignalEvent {
  event_id: string;
  task_id: string;
  loop_id?: string | null;
  event_type: string;
  is_signal: boolean;
  source_event: { origin: string; request_id?: string | null };
  ref?: string;
  fingerprint?: string;
  iteration_index?: number | null;
  payload?: Record<string, unknown>;
  occurred_at: string;
}
export interface ProjectSignalEventsResponse { project_id: string; events: ProjectSignalEvent[]; count: number; next_cursor?: string }
export interface ProjectAttentionOption { id: string; label: string }
export interface ProjectAttentionItem {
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
  options?: ProjectAttentionOption[];
  suggested?: string;
  expires_at?: string;
}
export interface ProjectAttentionResponse { project_id: string; items: ProjectAttentionItem[]; count: number }
export type SpawnStatus = 'idle' | 'running' | 'done';
export interface SpawnNode {            // 客户端归一化后的形状；线上原始形状见 #54
  session_id: string;
  name?: string;
  status: SpawnStatus;
  last_activity?: string;
  created_at?: string;
  root_session_id?: string | null;
  allowedTools?: string[];
  skills?: string[];
  children?: SpawnNode[];
}
export interface ProjectWorkerSpawns { worker: string; spawns: SpawnNode[] }
export interface ProjectSpawnsResponse { project_id: string; workers: ProjectWorkerSpawns[] }
export interface SpawnMessage {
  seq?: number; kind?: string; role?: string; name?: string; content?: string; tool_state?: string; headline?: string; created_at?: string;
}
export interface SpawnMessagesResponse { session_id?: string; task?: string; messages: SpawnMessage[]; has_more: boolean }

// src/lib/meta-api.ts
export const META_MAX_BYTES = 256 * 1024;
export type MetaErrorKind = 'unsupported' | 'conflict' | 'ambiguous' | 'not_found' | 'forbidden' | 'other';
export type MetaValidationError = 'empty' | 'invalid_json' | 'not_object' | 'oversize';
export interface MetaReadResult { raw: string; etag: string }

// src/lib/artifact-state.ts（产物放行状态，前端由任务状态 + Matrix 房间状态推导，无 BFF 接口）
export type ArtifactState = 'draft' | 'pending_review' | 'released';
```

**UI 分支所依赖的状态字符串**

| 维度 | 取值 | 界面文案 / 行为 |
|---|---|---|
| 项目 `status` | `planning` / `active` / `paused` / `completed` / `unknown` | 规划中 / 进行中 / 已暂停 / 已完成 / 未知。`active`、`planning` 可暂停；`paused` 且有 resume 中断可恢复；`active` 且 `plan_type` 为 `dag`（或缺省）可重规划 |
| `plan_type` | `dag` / `loop` | `loop` 项目显示循环信息（`loop` 字段），并出现在「循环」页 |
| `mode` | `project` / `quick` | 徽标区分 |
| 节点 `status`（`nodes[]`） | `pending` / `delegated` / `in-progress` / `completed` / `revision` / `blocked` | 待办 / 已派发 / 执行中 / 已完成 / 需修订 / 阻塞 |
| 任务原始 `status`（`tasks_detail[]`、`loop.tasks[]`） | `planned` / `assigned` / `in_progress` / `submitted` / `completed` / `revision` / `blocked` / `cancelled` | 取消按钮在 `completed`/`revision`/`blocked`/`cancelled` 时隐藏 |
| `result_status` | `SUCCESS` / `SUCCESS_WITH_NOTES` / `REVISION_NEEDED` / `BLOCKED` | 任务详情显示「验收：{值}」 |
| 产物状态（前端推导） | `draft` / `pending_review` / `released` | 草稿 / 待审 / 已放行。任务状态为 `completed`/`success`/`done` 且 `result_status` 不是 `REVISION_NEEDED`/`BLOCKED` 才可能为已放行 |
| 子会话 `status` | `running` / `done` / 其他一律 `idle` | |
| 信号事件 `event_type` | 已见 `SIG_PAUSE` / `SIG_RESUME` / `SIG_ESCALATE` | UI 原样显示；完整集合未确定 |
| 关注项 `kind` | 已见 `approval` / `decision`（仅测试夹具里出现） | UI 原样显示，空串显示「提问」；完整集合未确定 |

**原始状态 → 节点状态**（`sections/projects/workflow-config.ts` 的 `normalizeNodeStatus`，mock 生成 `nodes[].status` 时照此转换）：

| 原始 | 节点 |
|---|---|
| `planned`、空串 | `pending` |
| `assigned` | `delegated` |
| `in_progress`、`submitted` | `in-progress` |
| `completed` | `completed` |
| `revision` | `revision` |
| `blocked`、`cancelled`、其他未知值 | `blocked` |

**任务看板列**（`src/hooks/use-projects.ts` 的 `workflowStatusToTaskStatus`；看板优先用 `tasks_detail` 的原始状态）：

| 输入 | 看板列 |
|---|---|
| `pending`、`planned`、空串 | `pending` |
| `delegated`、`assigned` | `assigned` |
| `in-progress`、`in_progress` | `in_progress` |
| `submitted` | `submitted` |
| `revision` | `revision` |
| `completed` | `completed` |
| `failed`、`error` | `failed` |
| `blocked`、`cancelled` | `blocked` |
| 其他 | `unknown` |

### 3.5 编码执行记录

```ts
// src/lib/agentteams-api.ts
export type CodingRunStatus = 'ok' | 'failed' | 'timeout' | 'blocked';
export interface CodingRun {
  task_id: string;
  run: string;                 // run-YYYYMMDD-HHMMSS.log
  team?: string;
  cli?: string;
  worker?: string;
  status?: CodingRunStatus;
  exit_code?: number;
  started_at?: string;
  ended_at?: string;
  log_bytes?: number;
}
export interface CodingRunMeta {
  cli?: string; worker?: string; runner?: string; status?: CodingRunStatus; reason?: string;
  exit_code?: number; timeout_secs?: number; started_at?: string; ended_at?: string;
  log_bytes?: number; prompt_file?: string; prompt_sha256?: string;
}
export interface CodingRunInput { prompt_summary?: string; prompt_sha256?: string; prompt?: string; prompt_available: boolean }
export interface CodingRunOutput { transcript: string; status?: CodingRunStatus; exit_code?: number }
export interface CodingRunDetail { task_id: string; run: string; team?: string; meta: CodingRunMeta; input: CodingRunInput; output: CodingRunOutput }
```

状态标签：`ok` 成功、`failed` 失败、`timeout` 超时、`blocked` 受阻。

### 3.6 审计 / HITL / 回放

```ts
// src/lib/audit-log.ts（服务端内部 + #61 本地来源的事件形状）
export type AuditSeverity = 'info' | 'warning' | 'error';
export interface AuditEventInput {
  actor?: string;
  actor_level?: number;
  entity_type: 'worker' | 'team' | 'manager' | 'human' | 'system';
  entity_name: string;
  action: string;
  details?: string;
  severity?: AuditSeverity;
  source_ip?: string;
}
export interface AuditEventRecord extends AuditEventInput {
  id: string;            // audit-{ts36}-{counter36}-{rand36}
  timestamp: number;     // epoch ms
  severity: AuditSeverity;
}
export interface AuditQuery { from?: number; to?: number; entityType?: AuditEventInput['entity_type']; actor?: string; limit?: number }

// src/lib/audit-normalize.ts
export interface ControllerAuditEvent {      // Controller GET /api/v1/audit 的元素（mock 的「controller 来源」按它存）
  ts: string;
  kind: string;
  actor: string;
  target?: string;
  targetTeam?: string;
  action: string;
  capability?: string;
  before?: string[];
  after?: string[];
  detail?: string;
}
export interface ControllerAuditResponse { events: ControllerAuditEvent[]; cursor?: string }
export type NormalizedAuditEvent = AuditEventRecord & { kind?: string; team?: string };

// src/hooks/use-audit-events.ts
export interface AuditEventsResponse {
  success: boolean;
  events?: AuditEvent[];                 // 即 NormalizedAuditEvent
  error?: string;
  observedLevel?: number | null;
  requiredLevel?: number;
  scope?: 'all' | 'self' | 'team';
  source?: 'controller' | 'local';
  team?: string;
  note?: string;
  upstreamStatus?: number;
}

// src/app/replay/[id]/page.tsx
interface ReplayBundle {
  replayId: string;
  createdAt: string;
  room: string;
  exportedBy?: string;
  messages?: number;
  files: Record<string, string | { path: string; content?: string }>;
  auditEvents?: AuditEventRecord[];
}

// src/lib/replay/parse-replay.ts —— 回放包 files 里 JSONL 的每一行
export interface ExportedJsonlRecord {
  event_id?: string;
  type?: string;
  sender?: string;
  timestamp?: number;
  origin_server_ts?: number;
  time?: string;
  msgtype?: string;
  body?: unknown;
  format?: string;
  url?: string;
  relates_to?: Record<string, unknown>;
  content?: Record<string, unknown>;
  [key: string]: unknown;
}
```

审计 `action` 命名（UI 以字符串展示、按前缀归类）：`hitl.request` / `hitl.answer` / `hitl.expire`、`rbac.deny.{action}`、`observability.configure`、以及代理自动审计的 `create` / `update` / `delete` / 路径末段（如 `wake`、`sleep`）。`severity`：`info` / `warning` / `error`。`entity_type`：`worker` / `team` / `manager` / `human` / `system`。

HITL 待办项（交叉引用：**不是 BFF 数据**，来自 Matrix 房间事件，前端存在 zustand store 里；`#60` 只负责把处理动作写进审计）：

```ts
// src/lib/hitl-inbox.ts
export interface HitlConfirmation {
  id: string;
  roomId: string;
  eventId: string;
  sender: string;
  toolName: string;
  triggeredBy?: string;
  parameters?: string;
  approveReply: string;
  rejectReply: string;
  question?: string;
  timestamp: number;
}
export interface HitlResolution { id: string; status: 'answered' | 'expired'; actor?: string; timestamp: number; answer?: string }
export interface PendingProjectKey { id: string; team?: string }
export interface PendingTally { interventions: number; approvals: number; invites: number; mentionRooms: number; total: number }
export type HitlResolutionKind = 'intervention' | 'verdict';
```

### 3.7 Tracing / 可观测

```ts
// src/lib/tracing-types.ts
export interface TraceSummary {
  id: string;
  name: string | null;
  timestamp: string;
  userId: string | null;
  sessionId: string | null;
  tags: string[];
  metadata: Record<string, unknown>;
  latency?: number | null;
  totalCost?: number | null;
}
export interface TraceObservation {
  id: string;
  parentObservationId: string | null;
  name: string | null;
  type: string;
  startTime: string;
  endTime: string | null;
  level: string;
  statusMessage?: string | null;
  model?: string | null;
  usage?: { input?: number; output?: number; total?: number };
  usageDetails?: Record<string, number>;
  calculatedTotalCost?: number | null;
  costDetails?: Record<string, number>;
  metadata?: Record<string, unknown>;
  input?: unknown;
  output?: unknown;
}
export interface TraceDetail extends TraceSummary {
  backend?: 'langfuse' | 'agentloop';
  backendUrl?: string | null;
  observations: TraceObservation[];
  langfuseUrl: string | null;
}
export interface TraceList { data: TraceSummary[]; meta: { page: number; totalPages: number; totalItems: number } }
export interface TraceScope {
  canConfigure?: boolean;
  tracingConfigured?: boolean;
  tracingEnabled?: boolean;
  teams: { name: string; label: string }[];
  workers: { name: string; team: string; runtime?: string }[];
}

// src/lib/observability-config.ts
export interface ObservabilityConfig {
  backend: 'langfuse' | 'agentloop';
  agentloop: { region: string; workspace: string; project: string; logstore: string };
  enabled: boolean;
  captureContent: boolean;
  mode: 'collector';
  langfuseUrl: string;
  publicUrl: string;
  projectId: string;
  publicKey: string;
  secretKey: string;
  collectorEndpoint: string;
  collectorHeaders: string;
  revision: string;
}
export type ObservabilityView = Omit<ObservabilityConfig, 'secretKey' | 'collectorHeaders'> & {
  secretKeyConfigured: boolean;
  collectorHeadersConfigured: boolean;
};
```

UI 分支：`observation.type`（`GENERATION`、`TOOL`）、`observation.level === 'ERROR'`、`metadata['gen_ai.operation.name'] === 'execute_tool'`、`metadata['http.response.status_code'] >= 400`、`backend`（`langfuse`/`agentloop`）、`revision === 'environment'`。

### 3.8 对象存储、文件、回收站、配额

```ts
// src/lib/agentteams-api.ts —— 桶级存储（本文 D 组）
export interface BucketResponse { name: string; createdAt?: string }      // 路由实际返回 creationDate，见 §5
export interface StorageObject { key: string; size: number; lastModified?: string; etag?: string; isPrefix?: boolean }
export interface PresignUploadResponse { url: string; fields?: Record<string, string> }
export interface PresignDownloadResponse { url: string }
```

「文件」页用的类型（交叉引用：接口在 `/api/agentteams/humans/[name]/**`，由 humans 文档定义契约；此处只为让 seed 的文件树与之对齐）：

```ts
// src/lib/human-files-api.ts
export interface HumanFileEntry { name: string; type: 'file' | 'directory'; size: number; updatedAt?: string; path?: string; etag?: string }
export interface HumanFileListResponse { path: string; entries: HumanFileEntry[] }
export interface HumanFileRecursiveEntry { path: string; size: number; etag?: string; updatedAt?: string }
export interface HumanFileRecursiveResponse { entries: HumanFileRecursiveEntry[]; nextKey?: string | null }
export interface HumanTrashEntry { id: string; path: string; size: number; deletedAt: string; caller?: string; role?: string }
export type HumanFileErrorKind = 'forbidden' | 'hidden' | 'error';
export interface PresignDownloadTicket { url: string; etag?: string; size?: number; expiresAt?: string }

// src/lib/agentteams-api.ts
export interface HumanQuotaResponse { usedBytes: number; quotaBytes: number | null; quotaFiles?: number | null }
export interface SetHumanQuotaRequest { quotaBytes: number | null; quotaFiles?: number | null }
```

「知识库 / 工作区文件」页（`knowledge-section.tsx`）用的是 Worker 文件接口（`/workers/{name}/files*`），契约见 workers 文档，本文无对应路由。

### 3.9 循环定义（交叉引用）

循环定义存在 Matrix 房间状态里（事件类型 `com.agentteams.loop.definition`，stateKey `loop:<id>:v<version>`），**没有 BFF 接口**；「循环」页另外用 #40/#41 读取 `plan_type:'loop'` 的项目运行态。

```ts
// src/lib/loop-definition.ts
export type LoopNodeType = 'start' | 'agent' | 'human' | 'review' | 'condition' | 'end';
export interface LoopNode { id: string; type: LoopNodeType; label: string; assignee?: string; description?: string }
export interface LoopEdge { id: string; source: string; target: string; conditional?: boolean; label?: string }
export interface LoopDefinition {
  id: string;
  name: string;
  description?: string;
  version: number;
  status: 'draft' | 'published' | 'archived' | 'rolled_back';
  nodes: LoopNode[];
  edges: LoopEdge[];
  layout?: Record<string, { x: number; y: number }>;
  publishedBy?: string;
  publishedAt?: number;
  updatedBy?: string;
  updatedAt: number;
}
```

### 3.10 日志 / 语音

```ts
// src/lib/agentteams-api.ts
export interface LogLine { timestamp: string; level: string; component: string; message: string }

// 语音（路由内联类型）
// GET /speech           → { dashscopeAvailable: boolean }
// POST /speech          → { text: string }
// GET|PUT /speech/config → { baseUrl: string; model: string; apiKeyConfigured: boolean }
// 服务端内部存储：SpeechConfig { apiKey: string; baseUrl: string; model: string }
```

---

## 4. Seed 数据提案

约定：

- 「现在」取 `2026-11-30T02:00:00Z` 附近；所有时间为 UTC。Trace 的时间用 `_ageMinutes`（相对 mock 启动时刻往前推的分钟数）表示，mock 启动时换算成 ISO 时间，否则 `hours=1|24|168` 的筛选在几天后会全空。
- 以下划线开头的 key（`_tokens`、`_ageMinutes`、`_secretKey` 等）是 mock 内部字段，**不出现在任何响应里**。
- 文件内容用 `text`（UTF-8 文本）或 `base64`（二进制）给出；`size`、`etag`（建议取内容 MD5 的十六进制）由 mock 从内容算出，不在 seed 里手写。
- 本章每个代码块都是合法 JSON，可直接作为 fixture 文件。
- seed 覆盖的 UI 分支在每节末尾列出。

### 4.1 引用的外部实体（用户 / 团队 / Worker）

这些实体的契约属于其他文档（auth、teams、workers、humans）。本文 seed 里出现的名字集中列在这里；**若与其他文档的 seed 命名不同，以对方为准，把本章的名字整体替换即可**。

```json
{
  "users": [
    { "name": "admin", "level": 3 },
    { "name": "ops-li", "level": 2, "teams": ["sysdev"] },
    { "name": "viewer-wang", "level": 1, "teams": ["sysdev"] }
  ],
  "teams": [
    { "name": "sysdev", "label": "系统研发" },
    { "name": "videomake", "label": "视频制作" }
  ],
  "workers": [
    { "name": "sysdev-pm", "team": "sysdev", "runtime": "qwenpaw" },
    { "name": "sysdev-coder", "team": "sysdev", "runtime": "qwenpaw" },
    { "name": "sysdev-qa", "team": "sysdev", "runtime": "openclaw" },
    { "name": "video-writer", "team": "videomake", "runtime": "hermes" },
    { "name": "solo-helper", "team": "" }
  ],
  "matrix": { "serverName": "example.org", "opsRoom": "!ops:example.org", "projectRoom": "!proj-cyber:example.org" }
}
```

### 4.2 模型与网关

```json
{
  "sglang": { "enabled": true, "models": ["glm-5.2", "qwen3-coder-plus"] },
  "modelAccessTables": ["default", "restricted"],
  "probeRules": [
    { "match": "token 以 sk-bad 开头", "result": { "success": false, "message": "认证失败 (HTTP 401)，请检查 API Key 是否正确", "latencyMs": 212 } },
    { "match": "token 以 sk-timeout 开头", "result": { "success": false, "message": "连接超时 (15s)，请检查网络或 API 端点地址", "latencyMs": 15000 } },
    { "match": "baseUrl 主机名含 unreachable", "result": { "success": false, "message": "连接失败: connect ECONNREFUSED", "latencyMs": 35 } },
    { "match": "其余", "result": { "success": true, "message": "连接成功 (HTTP 200)", "latencyMs": 148 } }
  ],
  "higressProviders": [
    { "name": "qwen", "type": "qwen", "protocol": "openai/v1", "tokenCount": 2, "_tokens": ["sk-qwen-aaaa", "sk-qwen-bbbb"],
      "tokenFailoverConfig": { "enabled": true, "failureThreshold": 3, "successThreshold": 1, "healthCheckInterval": 5000, "healthCheckModel": "qwen-turbo" } },
    { "name": "deepseek", "type": "deepseek", "protocol": "openai/v1", "tokenCount": 1, "_tokens": ["sk-deepseek-aaaa"] },
    { "name": "claude", "type": "claude", "protocol": "original", "tokenCount": 1, "_tokens": ["sk-ant-aaaa"] },
    { "name": "openai-proxy", "type": "openai", "protocol": "openai/v1", "tokenCount": 1, "_tokens": ["sk-bad-openai"],
      "rawConfigs": { "openaiCustomUrl": "https://llm-unreachable.example.com/v1" } }
  ],
  "higressRoutes": [
    { "name": "default-ai-route", "domains": [], "pathPredicate": { "matchType": "PRE", "matchValue": "/v1" },
      "upstreams": [{ "provider": "qwen", "weight": 80, "modelMapping": {} }, { "provider": "deepseek", "weight": 20, "modelMapping": {} }],
      "modelPredicates": [{ "matchType": "PRE", "matchValue": "qwen" }],
      "authConfig": { "enabled": true, "allowedCredentialTypes": ["key-auth"], "allowedConsumers": ["manager", "worker-sysdev-coder"] },
      "fallbackConfig": { "enabled": false } },
    { "name": "claude-route", "domains": [], "pathPredicate": { "matchType": "PRE", "matchValue": "/v1" },
      "upstreams": [{ "provider": "claude", "weight": 100, "modelMapping": {} }],
      "modelPredicates": [{ "matchType": "PRE", "matchValue": "claude-" }],
      "authConfig": { "enabled": true, "allowedCredentialTypes": ["key-auth"], "allowedConsumers": ["manager"] },
      "fallbackConfig": { "enabled": false } }
  ],
  "consumers": [
    { "name": "manager", "consumer_id": "c-manager", "status": "bound" },
    { "name": "worker-sysdev-coder", "consumer_id": "c-sysdev-coder", "status": "bound" },
    { "name": "ci-bot", "consumer_id": "c-ci-bot", "status": "created" }
  ]
}
```

- `higressProviders` / `higressRoutes` 是 `/api/higress/**` 的数据（契约见 higress 文档），放在这里是因为 #4 要由它派生：`routes = higressRoutes.map(r => ({ name: r.name, upstreams: r.upstreams.map(u => ({ provider: u.provider, weight: u.weight })), allowedConsumers: r.authConfig.allowedConsumers }))`。
- 「探测失败」分支：在模型表单里填 `sk-bad-openai`（或把 Base URL 填成 `openai-proxy` 的地址）点「测试连接」。
- `consumers[].status` 的取值是占位（真实取值集合未确定）。
- 覆盖：多提供商、带故障转移配置、自定义 Base URL、探测成功/认证失败/超时/连接失败、路由多上游权重、已绑定与未绑定 consumer。

### 4.3 MCP

```json
{
  "registry": [
    { "name": "filesystem-sse", "url": "http://mcp-fs.internal:9000/sse", "transport": "sse", "type": "sse-proxy", "timeout": 30,
      "headers": { "Authorization": "Bearer fs-token" }, "description": "团队共享盘只读访问",
      "createdAt": "2026-10-02T03:10:00.000Z", "updatedAt": "2026-10-20T08:00:00.000Z" },
    { "name": "flaky-search", "url": "http://mcp-unreachable.internal:8080/mcp", "transport": "streaminghttp", "type": "rest-to-mcp", "timeout": 5,
      "description": "检索服务（用于演示连接失败）",
      "createdAt": "2026-11-05T01:00:00.000Z", "updatedAt": "2026-11-05T01:00:00.000Z" },
    { "name": "github-mcp", "url": "https://mcp.example.com/github", "transport": "streaminghttp", "type": "streamable-http-proxy",
      "description": "GitHub 代码与 PR",
      "createdAt": "2026-09-18T06:00:00.000Z", "updatedAt": "2026-09-18T06:00:00.000Z" }
  ],
  "catalog": {
    "trusted": ["github-mcp"],
    "workerRefs": {
      "github-mcp": [{ "name": "sysdev-coder", "team": "sysdev" }, { "name": "sysdev-qa", "team": "sysdev" }],
      "filesystem-sse": [{ "name": "video-writer", "team": "videomake" }],
      "legacy-search": [{ "name": "solo-helper" }]
    },
    "workerSpecOnly": [
      { "name": "legacy-search", "transport": "sse", "url": "http://search.internal:8080/sse", "timeout": 30 }
    ]
  }
}
```

#9 的派生结果（mock 每次请求实时计算）：

| name | source | trusted | workers |
|---|---|---|---|
| `filesystem-sse` | `both` | — | `video-writer` |
| `flaky-search` | `registry` | — | 无 |
| `github-mcp` | `both` | `true` | `sysdev-coder`、`sysdev-qa` |
| `legacy-search` | `worker-spec` | — | `solo-helper`（无 team） |

覆盖：两种 transport、三种 type、带 headers/timeout、trusted 默认勾选、只在 Worker spec 中出现的 Server、没有 Worker 接入的 Server、连接测试失败（`flaky-search` 主机名含 `unreachable`）。

### 4.4 技能

```json
{
  "metadataSkills": [
    {
      "meta": { "name": "deploy-checklist", "description": "上线前检查清单", "source": "custom", "version": "1.2.0",
                "createdAt": "2026-10-01T02:00:00.000Z", "updatedAt": "2026-11-12T09:30:00.000Z", "fileCount": 3 },
      "files": {
        "SKILL.md": { "text": "---\nname: deploy-checklist\ndescription: 上线前检查清单\n---\n\n# 上线前检查清单\n\n1. 确认变更单已审批\n2. 运行 scripts/check.sh\n3. 确认回滚方案\n" },
        "README.md": { "text": "# deploy-checklist\n\n发布前由 Worker 逐项执行。\n" },
        "scripts/check.sh": { "text": "#!/bin/sh\nset -e\necho \"preflight ok\"\n" }
      }
    },
    {
      "meta": { "name": "release-notes", "description": "", "source": "custom",
                "createdAt": "2026-11-15T06:00:00.000Z", "updatedAt": "2026-11-15T06:00:00.000Z", "fileCount": 2 },
      "files": {
        "SKILL.md": { "text": "---\nname: release-notes\n---\n\n# 生成发布说明\n\n按 templates/note.md 的结构汇总本次变更。\n" },
        "templates/note.md": { "text": "## 新增\n\n## 修复\n\n## 已知问题\n" }
      }
    },
    {
      "meta": { "name": "nacos-code-review", "description": "代码审查规范（Nacos 同步）", "source": "nacos", "sourceAlias": "corp-nacos", "nacosVersion": "0.4.1",
                "createdAt": "2026-11-01T00:00:00.000Z", "updatedAt": "2026-11-20T00:00:00.000Z", "fileCount": 2 },
      "files": {
        "SKILL.md": { "text": "---\nname: nacos-code-review\ndescription: 代码审查规范（Nacos 同步）\n---\n\n# 代码审查规范\n\n参见 rules.md。\n" },
        "rules.md": { "text": "- 禁止提交密钥\n- 公共接口必须有单测\n" }
      }
    }
  ],
  "globalSkills": [
    {
      "name": "web-search",
      "files": {
        "SKILL.md": { "text": "---\nname: web-search\ndescription: 联网检索并给出引用\n---\n\n# Web Search\n" },
        "run.sh": { "text": "#!/bin/sh\n" }
      }
    },
    {
      "name": "deploy-checklist",
      "files": {
        "SKILL.md": { "text": "---\nname: deploy-checklist\ndescription: 内置版上线检查（被同名自定义技能覆盖）\n---\n" }
      }
    }
  ],
  "nacosConfig": {
    "registryUrl": "nacos://nacos.corp.example:8848/public", "namespace": "public", "alias": "corp-nacos",
    "protocol": "http", "apiPrefix": "/nacos", "mode": "skills", "username": "reader", "_password": "s3cret",
    "lastSyncAt": "2026-11-20T00:00:00.000Z", "lastSyncStatus": "success"
  },
  "nacosRemoteCatalog": [
    { "name": "nacos-code-review", "description": "代码审查规范（Nacos 同步）", "version": "0.4.2",
      "files": { "SKILL.md": { "text": "---\nname: nacos-code-review\ndescription: 代码审查规范（Nacos 同步）\n---\n\n# 代码审查规范 v0.4.2\n" } } },
    { "name": "nacos-incident-report", "description": "故障复盘报告模板", "version": "1.0.0",
      "files": { "SKILL.md": { "text": "---\nname: nacos-incident-report\ndescription: 故障复盘报告模板\n---\n\n# 故障复盘\n" } } }
  ],
  "nacosVersionCache": { "nacos-code-review": "0.4.1" }
}
```

- `metadataSkills` 存在桶 `skills`（元数据 `skills/{name}.json` + 文件 `{name}/...`）；`globalSkills` 存在主桶 `agents/global/skills/{name}/...`。
- 初始列表（#16，无筛选）应为 4 条、按名字排序：`deploy-checklist`（custom，全局同名的被覆盖）、`nacos-code-review`（nacos）、`release-notes`（custom，描述为空、无版本）、`web-search`（builtin，`fileCount:2`，时间为请求时刻）。
- #18 对 `deploy-checklist` 返回 `files: ["README.md", "SKILL.md"]`（`scripts/check.sh` 在子目录，不出现）；#21 下载的 ZIP 则包含全部 3 个文件。
- 点「立即同步」（#28）后列表新增 `nacos-incident-report`（`fileCount:0`），`nacos-code-review` 的 `nacosVersion` 变为 `0.4.2`，返回 `{"success":true,"synced":2,"totalNacos":2}`；紧接着再同步一次返回 `{"success":true,"synced":0,"totalNacos":0}`。
- 删除自定义的 `deploy-checklist` 后，同名全局技能以 `builtin` 身份重新出现。
- 覆盖：三种来源徽标、空描述、Nacos 技能不可编辑/删除/覆盖（403）、上传同名 409 → 覆盖确认、内置技能 404、子目录文件。

### 4.5 对象存储（桶级，D 组）

```json
{
  "buckets": [
    { "name": "agentteams-fs", "creationDate": "2026-08-01T00:00:00.000Z" },
    { "name": "skills", "creationDate": "2026-08-01T00:00:05.000Z" },
    { "name": "scratch", "creationDate": "2026-11-10T00:00:00.000Z" }
  ],
  "objects": {
    "agentteams-fs": [
      { "key": "shared/README.md", "contentType": "text/markdown", "lastModified": "2026-11-10T08:00:00.000Z",
        "text": "# 团队共享盘\n\n- docs/ 设计文档\n- images/ 图片素材\n- bin/ 二进制产物\n" },
      { "key": "shared/docs/设计方案.md", "contentType": "text/markdown", "lastModified": "2026-11-12T03:00:00.000Z",
        "text": "# 设计方案\n\n## 背景\n\n登录链路改造。\n" },
      { "key": "shared/docs/api/openapi.json", "contentType": "application/json", "lastModified": "2026-11-13T03:00:00.000Z",
        "text": "{\"openapi\":\"3.0.0\",\"info\":{\"title\":\"login\",\"version\":\"1.0.0\"},\"paths\":{}}\n" },
      { "key": "shared/images/logo.png", "contentType": "image/png", "lastModified": "2026-11-14T03:00:00.000Z",
        "base64": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" },
      { "key": "shared/bin/model.bin", "contentType": "application/octet-stream", "lastModified": "2026-11-15T03:00:00.000Z",
        "base64": "AAECA/8AEAA=" },
      { "key": "shared/package.lock", "contentType": "text/plain", "lastModified": "2026-11-15T04:00:00.000Z", "text": "lock\n" },
      { "key": "agents/sysdev-coder/openclaw.json", "contentType": "application/json", "lastModified": "2026-11-16T04:00:00.000Z", "text": "{\"token\":\"secret\"}\n" },
      { "key": "agents/sysdev-coder/notes/todo.txt", "contentType": "text/plain", "lastModified": "2026-11-16T05:00:00.000Z", "text": "1. 补单测\n2. 更新文档\n" }
    ],
    "scratch": []
  }
}
```

- 桶 `skills` 的对象由 §4.4 的 `metadataSkills` 展开；主桶里 `agents/global/skills/**` 由 `globalSkills` 展开，一并计入 #33/#35。
- `shared/package.lock`（命中 `/\.lock$/`）与 `agents/sysdev-coder/openclaw.json`（basename 命中 `/^openclaw\.json$/`）是敏感对象：#33 列表里不出现，#36/#37 返回 404 `{"error":"文件不存在"}`。#35 的递归统计是否把它们计入：未确定（mock 建议计入）。
- `GET …/objects?prefix=shared/` 应返回 3 个目录项（`shared/bin/`、`shared/docs/`、`shared/images/`）+ 1 个文件（`shared/README.md`）。
- 覆盖：多级目录、中文文件名（下载头 `filename="%E8%AE%BE%E8%AE%A1%E6%96%B9%E6%A1%88.md"`）、文本/图片/二进制、空桶、敏感对象隐藏、上传后列表与统计变化。

### 4.6 「文件」页的文件树、回收站、配额（交叉引用）

「文件 / 回收站 / 配额」走 `/api/agentteams/humans/[name]/**`（不在本文范围）。为了让两份 mock 的文件数据一致，这里给出建议的内容，接口形状以 humans 文档为准；条目类型见 §3.8。

```json
{
  "human": "admin",
  "files": [
    { "path": "README.md", "updatedAt": "2026-11-10T08:00:00.000Z", "text": "# 我的文件\n" },
    { "path": "docs/设计方案.md", "updatedAt": "2026-11-12T03:00:00.000Z", "text": "# 设计方案\n\n登录链路改造。\n" },
    { "path": "docs/api/openapi.json", "updatedAt": "2026-11-13T03:00:00.000Z", "text": "{\"openapi\":\"3.0.0\"}\n" },
    { "path": "docs/api/v2/changes.txt", "updatedAt": "2026-11-13T04:00:00.000Z", "text": "v2: 新增 /login\n" },
    { "path": "images/logo.png", "updatedAt": "2026-11-14T03:00:00.000Z", "base64": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" },
    { "path": "bin/model.bin", "updatedAt": "2026-11-15T03:00:00.000Z", "base64": "AAECA/8AEAA=" }
  ],
  "emptyDirectories": ["drafts"],
  "trash": [
    { "id": "trash-0001", "path": "docs/旧方案.md", "size": 2048, "deletedAt": "2026-11-28T06:00:00.000Z", "caller": "admin", "role": "human" },
    { "id": "trash-0002", "path": "images/banner-old.png", "size": 70, "deletedAt": "2026-11-29T01:30:00.000Z", "caller": "sysdev-coder", "role": "worker" }
  ],
  "quota": { "usedBytes": 734003200, "quotaBytes": 1073741824, "quotaFiles": 1000 },
  "quotaUnlimitedExample": { "usedBytes": 1024, "quotaBytes": null, "quotaFiles": null }
}
```

（`trash[].role` 的取值集合：未确定，示例为占位。）覆盖：三层嵌套目录、空目录、文本/图片/二进制、回收站两条（不同删除者）、配额接近上限（约 68%）与无上限两种展示。

### 4.7 项目与任务（E 组）

mock 内部只存「项目 + 任务表」，#40/#41/#43 的响应都由它派生（规则在代码块之后）。4 个项目：A 进行中的 DAG、B 暂停中的循环、C 已完成的快速任务、D 规划中且无任务。

```json
{
  "projects": [
    {
      "project_id": "proj-20260820-121657",
      "title": "赛博女儿智能体调用报告",
      "status": "active",
      "plan_type": "dag",
      "team_id": "sysdev",
      "mode": "project",
      "created_at": "2026-08-20T12:16:57Z",
      "updated_at": "2026-11-28T09:40:00Z",
      "updated_by": "manager",
      "requester": "admin",
      "source_room_id": "!proj-cyber:example.org",
      "tasks": [
        {
          "task_id": "t1", "title": "需求梳理", "status": "completed", "assigned_to": "sysdev-pm", "depends_on": [],
          "summary": "需求文档已确认", "result_status": "SUCCESS",
          "spec_path": "spec.md", "result_path": "result.md", "deliverables": ["docs/report.md", "img/pic.png", "data.json"],
          "history": [
            { "ts": "2026-11-20T02:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 },
            { "ts": "2026-11-20T02:05:00Z", "from": "planned", "to": "assigned", "action": "assign", "actor": "manager", "seq": 2 },
            { "ts": "2026-11-20T02:10:00Z", "from": "assigned", "to": "in_progress", "action": "start", "actor": "sysdev-pm", "seq": 3 },
            { "ts": "2026-11-20T06:00:00Z", "from": "in_progress", "to": "submitted", "action": "submit", "actor": "sysdev-pm", "seq": 4 },
            { "ts": "2026-11-20T06:30:00Z", "from": "submitted", "to": "completed", "action": "complete", "actor": "manager", "note": "验收通过", "seq": 5 }
          ]
        },
        {
          "task_id": "t2", "title": "实现登录", "status": "in_progress", "assigned_to": "sysdev-coder", "depends_on": ["t1"],
          "summary": "登录接口返工中：补限流", "spec_path": "spec.md", "deliverables": [],
          "history": [
            { "ts": "2026-11-20T02:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 },
            { "ts": "2026-11-20T06:35:00Z", "from": "planned", "to": "assigned", "action": "assign", "actor": "manager", "seq": 2 },
            { "ts": "2026-11-20T06:40:00Z", "from": "assigned", "to": "in_progress", "action": "start", "actor": "sysdev-coder", "seq": 3 },
            { "ts": "2026-11-26T10:00:00Z", "from": "in_progress", "to": "submitted", "action": "submit", "actor": "sysdev-coder", "seq": 4 },
            { "ts": "2026-11-27T02:00:00Z", "from": "submitted", "to": "revision", "action": "request_revision", "actor": "manager", "note": "登录失败未做限流", "seq": 5 },
            { "ts": "2026-11-28T09:30:00Z", "from": "revision", "to": "assigned", "action": "assign", "actor": "manager", "seq": 6 },
            { "ts": "2026-11-28T09:40:00Z", "from": "assigned", "to": "in_progress", "action": "start", "actor": "sysdev-coder", "seq": 7 }
          ]
        },
        {
          "task_id": "t3", "title": "接口文档", "status": "submitted", "assigned_to": "sysdev-pm", "depends_on": ["t1"],
          "summary": "接口文档初稿已提交，待验收", "deliverables": ["docs/api.md", "scripts/gen_openapi.py"],
          "history": [
            { "ts": "2026-11-20T02:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 },
            { "ts": "2026-11-20T06:35:00Z", "from": "planned", "to": "assigned", "action": "assign", "actor": "manager", "seq": 2 },
            { "ts": "2026-11-22T01:00:00Z", "from": "assigned", "to": "in_progress", "action": "start", "actor": "sysdev-pm", "seq": 3 },
            { "ts": "2026-11-27T08:00:00Z", "from": "in_progress", "to": "submitted", "action": "submit", "actor": "sysdev-pm", "seq": 4 }
          ]
        },
        {
          "task_id": "t4", "title": "安全审查", "status": "revision", "assigned_to": "sysdev-qa", "depends_on": ["t1"],
          "summary": "审查报告被退回", "result_status": "REVISION_NEEDED", "result_path": "review.md", "deliverables": ["security/方案.pdf"],
          "history": [
            { "ts": "2026-11-20T02:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 },
            { "ts": "2026-11-20T06:35:00Z", "from": "planned", "to": "assigned", "action": "assign", "actor": "manager", "seq": 2 },
            { "ts": "2026-11-22T01:00:00Z", "from": "assigned", "to": "in_progress", "action": "start", "actor": "sysdev-qa", "seq": 3 },
            { "ts": "2026-11-26T06:30:00Z", "from": "in_progress", "to": "submitted", "action": "submit", "actor": "sysdev-qa", "seq": 4 },
            { "ts": "2026-11-26T07:00:00Z", "from": "submitted", "to": "revision", "action": "request_revision", "actor": "manager", "note": "缺少越权访问用例", "seq": 5 }
          ]
        },
        {
          "task_id": "t5", "title": "压测", "status": "blocked", "assigned_to": "sysdev-qa", "depends_on": ["t1"],
          "summary": "压测环境配额不足", "result_status": "BLOCKED", "deliverables": [],
          "history": [
            { "ts": "2026-11-20T02:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 },
            { "ts": "2026-11-20T06:35:00Z", "from": "planned", "to": "assigned", "action": "assign", "actor": "manager", "seq": 2 },
            { "ts": "2026-11-23T02:00:00Z", "from": "assigned", "to": "in_progress", "action": "start", "actor": "sysdev-qa", "seq": 3 },
            { "ts": "2026-11-25T03:10:00Z", "from": "in_progress", "to": "blocked", "action": "block", "actor": "sysdev-qa", "note": "压测环境配额不足", "seq": 4 }
          ]
        },
        {
          "task_id": "t6", "title": "部署预发环境", "status": "assigned", "assigned_to": "sysdev-coder", "depends_on": ["t1"], "deliverables": [],
          "history": [
            { "ts": "2026-11-20T02:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 },
            { "ts": "2026-11-28T09:30:00Z", "from": "planned", "to": "assigned", "action": "assign", "actor": "manager", "seq": 2 }
          ]
        },
        {
          "task_id": "t7", "title": "生成报告", "status": "planned", "depends_on": ["t2", "t3", "t4", "t5", "t6"], "deliverables": [],
          "history": [
            { "ts": "2026-11-20T02:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 }
          ]
        },
        {
          "task_id": "t8", "title": "旧版迁移脚本", "status": "cancelled", "assigned_to": "sysdev-coder", "depends_on": ["t1"],
          "cancel_reason": "方案变更，不再需要", "deliverables": [],
          "history": [
            { "ts": "2026-11-20T02:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 },
            { "ts": "2026-11-20T06:35:00Z", "from": "planned", "to": "assigned", "action": "assign", "actor": "manager", "seq": 2 },
            { "ts": "2026-11-24T02:00:00Z", "from": "assigned", "to": "cancelled", "action": "cancel", "actor": "admin", "note": "方案变更，不再需要", "seq": 3 }
          ]
        },
        {
          "task_id": "t9", "title": "回归测试", "status": "failed", "assigned_to": "sysdev-qa", "depends_on": ["t1"],
          "summary": "回归用例 3/20 失败", "deliverables": [],
          "history": [
            { "ts": "2026-11-20T02:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 },
            { "ts": "2026-11-20T06:35:00Z", "from": "planned", "to": "assigned", "action": "assign", "actor": "manager", "seq": 2 },
            { "ts": "2026-11-27T03:00:00Z", "from": "assigned", "to": "in_progress", "action": "start", "actor": "sysdev-qa", "seq": 3 },
            { "ts": "2026-11-27T09:00:00Z", "from": "in_progress", "to": "failed", "action": "fail", "actor": "sysdev-qa", "note": "回归用例 3/20 失败", "seq": 4 }
          ]
        },
        {
          "task_id": "t-shared", "title": "更新术语表", "status": "planned", "depends_on": [], "deliverables": [],
          "history": [
            { "ts": "2026-11-28T09:30:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 }
          ]
        }
      ]
    },
    {
      "project_id": "scifi-drama-20260825",
      "title": "科幻短剧剧情创作",
      "status": "paused",
      "pause_reason": "等待制片人确认第 3 集大纲",
      "plan_type": "loop",
      "team_id": "videomake",
      "mode": "project",
      "created_at": "2026-08-25T03:00:00Z",
      "updated_at": "2026-11-27T02:00:00Z",
      "updated_by": "admin",
      "requester": "admin",
      "loop": {
        "goal": "每轮产出一集 3 分钟短剧剧本，直到 12 集完成",
        "stop_condition": "12 集全部通过制片人审核",
        "iteration_template": "写大纲 → 写分镜 → 审核",
        "current_iteration": 3,
        "max_iterations": 12,
        "status": "paused",
        "pause_sources": ["user"],
        "history": []
      },
      "tasks": [
        {
          "task_id": "s1", "title": "第 3 集大纲", "status": "completed", "assigned_to": "video-writer", "depends_on": [],
          "summary": "大纲已提交", "result_status": "SUCCESS", "result_path": "result.md", "deliverables": ["scripts/ep03-outline.md"],
          "history": [
            { "ts": "2026-11-26T01:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 },
            { "ts": "2026-11-26T01:05:00Z", "from": "planned", "to": "in_progress", "action": "start", "actor": "video-writer", "seq": 2 },
            { "ts": "2026-11-26T09:00:00Z", "from": "in_progress", "to": "completed", "action": "complete", "actor": "manager", "seq": 3 }
          ]
        },
        {
          "task_id": "s2", "title": "第 3 集分镜", "status": "in_progress", "assigned_to": "video-writer", "depends_on": ["s1"], "deliverables": [],
          "history": [
            { "ts": "2026-11-26T01:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 },
            { "ts": "2026-11-26T09:10:00Z", "from": "planned", "to": "in_progress", "action": "start", "actor": "video-writer", "seq": 2 }
          ]
        },
        {
          "task_id": "t-shared", "title": "更新术语表", "status": "planned", "depends_on": ["s2"], "deliverables": [],
          "history": [
            { "ts": "2026-11-26T01:00:00Z", "from": "", "to": "planned", "action": "create", "actor": "manager", "seq": 1 }
          ]
        }
      ]
    },
    {
      "project_id": "quick-20261115-080000",
      "title": "本周周报摘要",
      "status": "completed",
      "plan_type": "dag",
      "team_id": "sysdev",
      "mode": "quick",
      "created_at": "2026-11-15T08:00:00Z",
      "updated_at": "2026-11-15T08:20:00Z",
      "updated_by": "manager",
      "requester": "ops-li",
      "tasks": [
        {
          "task_id": "q1", "title": "汇总周报", "status": "completed", "assigned_to": "sysdev-pm", "depends_on": [],
          "summary": "周报已生成，2 条数据缺失已标注", "result_status": "SUCCESS_WITH_NOTES",
          "result_path": "result.md", "deliverables": ["out/archive.bin", "summary.csv"],
          "history": [
            { "ts": "2026-11-15T08:00:00Z", "from": "", "to": "assigned", "action": "create", "actor": "manager", "seq": 1 },
            { "ts": "2026-11-15T08:01:00Z", "from": "assigned", "to": "in_progress", "action": "start", "actor": "sysdev-pm", "seq": 2 },
            { "ts": "2026-11-15T08:20:00Z", "from": "in_progress", "to": "completed", "action": "complete", "actor": "manager", "seq": 3 }
          ]
        }
      ]
    },
    {
      "project_id": "proj-20261129-090000",
      "title": "新官网改版",
      "status": "planning",
      "plan_type": "dag",
      "team_id": "sysdev",
      "mode": "project",
      "created_at": "2026-11-29T09:00:00Z",
      "updated_at": "2026-11-29T09:00:00Z",
      "updated_by": "manager",
      "requester": "admin",
      "tasks": []
    }
  ]
}
```

说明与派生规则（凡「建议」处均非源码事实）：

- `history[].action` 的词表（`create`/`assign`/`start`/`submit`/`complete`/`request_revision`/`block`/`fail`/`cancel`）是占位，Controller 的真实词表未确定；UI 原样显示。`seq` 是按任务编号还是按项目编号：未确定，seed 按任务从 1 起编。
- 任务 `t9` 的原始状态 `failed` 只为覆盖看板的 `failed` 列（§3.4 看板映射里有 `failed`/`error`）；Controller 是否真的产生该状态：未确定。它在 `nodes[]` 里归一化为 `blocked`。
- `t-shared` 同时存在于 `sysdev` 与 `videomake` 两个团队，用来触发 #56/#57 的 `409 {"code":"ambiguous_task"}`。
- **#40**：`projects[]` 取每个项目的 `project_id/title/status/plan_type/team_id/mode/created_at/updated_at`，`total` = 条数（4）。
- **#41**：
  - `nodes[] = { id: task_id, name: title, status: 归一化(status), assignee: assigned_to }`（归一化表见 §3.4；没有 `assigned_to` 就不带 `assignee`）；
  - `edges[]`：每个 `depends_on` 元素 `d` 生成 `{ source: d, target: task_id }`；
  - `next[]`：原始状态为 `planned` 或 `assigned`、且所有依赖都是 `completed` 的任务 id。依据：源码注释「依赖全完成、当前可执行」，测试夹具里出现在 `next` 的节点状态是 `delegated`；执行中的任务是否也算：未确定。项目 A 得到 `["t6","t-shared"]`；
  - `interrupts[]`：项目 `status === 'paused'` 时放 #48 给出的那条 resume 中断（`description` 取 `pause_reason`），否则为空数组；
  - `values = { project_id, title, status, plan_type, team_id, mode, task_count }`，`task_count` 建议按原始状态计数（项目 A：`{"completed":1,"in_progress":1,"submitted":1,"revision":1,"blocked":1,"assigned":1,"planned":2,"cancelled":1,"failed":1}`）。key 词表未确定；UI 对认识的节点状态 key 显示中文，其余原样显示；
  - `loop`（仅 B）：seed 里的 `loop` 对象 + `tasks: [{ task_id, title, assigned_to, depends_on, status }]`（由任务表生成）。`loop.status` 的词表、`loop.history` 的元素形状：未确定（UI 把 `status` 原样显示，不渲染 `history`）；`pause_sources` 取值 `user`（显示「人工」）/`project`（显示「项目」）；
  - `tasks_detail[]`（仅 `includeTasks=true`）：每个任务输出 `task_id, project_id, status, spec_path, assigned_to, summary, result_status, deliverables, result_path, cancel_reason, history`，seed 里没有的字段不输出；
  - 顶层再带 `requester`、`source_room_id`、`updated_by`、`updated_at`、`pause_reason`（有值才带）。`requester_report`、`reply_route` 的内部结构未确定，seed 不提供。
- **#43**：把项目内所有任务的 `history` 摊平成 `{ ts, task_id, from, to, actor, action, note, seq }`，按 `ts` 新 → 旧排序（排序方向为建议）；按 `limit` 切页，`next_cursor` 建议用下一页起始下标的字符串。项目 A 共 36 条，`limit=50` 一页取完，`limit=20` 可验证翻页。
- 项目 D 没有任务：#41 返回 `nodes:[]`、`edges:[]`、`next:[]`，#43 返回 `events:[]`，覆盖各面板的空状态。

**产物字节表（#52）**。key 为 `项目/任务/路径`；`path` 缺省时取该任务的 `result_path`，任务没有 `result_path` 则 404 `{"message":"artifact not found"}`（文案为建议）。

```json
{
  "artifacts": [
    { "project_id": "proj-20260820-121657", "task_id": "t1", "path": "result.md", "contentType": "text/markdown; charset=utf-8",
      "text": "# 需求梳理结果\n\n- 登录方式：账号密码 + 短信验证码\n- 交付物见 docs/report.md\n" },
    { "project_id": "proj-20260820-121657", "task_id": "t1", "path": "spec.md", "contentType": "text/markdown; charset=utf-8",
      "text": "# 任务说明\n\n梳理登录链路改造的需求边界。\n" },
    { "project_id": "proj-20260820-121657", "task_id": "t1", "path": "docs/report.md", "contentType": "text/markdown; charset=utf-8",
      "text": "# 调用报告\n\n| 接口 | 日调用量 |\n|---|---|\n| /login | 12000 |\n" },
    { "project_id": "proj-20260820-121657", "task_id": "t1", "path": "img/pic.png", "contentType": "image/png",
      "base64": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==" },
    { "project_id": "proj-20260820-121657", "task_id": "t1", "path": "data.json", "contentType": "application/json",
      "text": "{\"login\":{\"daily\":12000,\"p99_ms\":180}}\n" },
    { "project_id": "proj-20260820-121657", "task_id": "t2", "path": "spec.md", "contentType": "text/markdown; charset=utf-8",
      "text": "# 任务说明\n\n实现 /login 接口并补单测；失败 5 次后限流。\n" },
    { "project_id": "proj-20260820-121657", "task_id": "t3", "path": "docs/api.md", "contentType": "text/markdown; charset=utf-8",
      "text": "# 接口文档\n\n## POST /login\n\n请求体：`{ username, password }`\n" },
    { "project_id": "proj-20260820-121657", "task_id": "t3", "path": "scripts/gen_openapi.py", "contentType": "text/x-python; charset=utf-8",
      "text": "import json\n\nprint(json.dumps({\"openapi\": \"3.0.0\"}))\n" },
    { "project_id": "proj-20260820-121657", "task_id": "t4", "path": "review.md", "contentType": "text/markdown; charset=utf-8",
      "text": "# 安全审查结论\n\nREVISION_NEEDED：缺少越权访问用例。\n" },
    { "project_id": "proj-20260820-121657", "task_id": "t4", "path": "security/方案.pdf", "contentType": "application/pdf",
      "base64": "JVBERi0xLjQKAAECAw==" },
    { "project_id": "scifi-drama-20260825", "task_id": "s1", "path": "result.md", "contentType": "text/markdown; charset=utf-8",
      "text": "# 第 3 集大纲\n\n飞船在柯伊伯带失联。\n" },
    { "project_id": "scifi-drama-20260825", "task_id": "s1", "path": "scripts/ep03-outline.md", "contentType": "text/markdown; charset=utf-8",
      "text": "## 第一幕\n\n舰桥，警报响起。\n" },
    { "project_id": "quick-20261115-080000", "task_id": "q1", "path": "result.md", "contentType": "text/markdown; charset=utf-8",
      "text": "# 周报摘要\n\n本周完成 7 项，延期 1 项。\n" },
    { "project_id": "quick-20261115-080000", "task_id": "q1", "path": "out/archive.bin", "contentType": "application/octet-stream",
      "base64": "AAECA/8AEAA=" },
    { "project_id": "quick-20261115-080000", "task_id": "q1", "path": "summary.csv", "contentType": "text/csv; charset=utf-8",
      "text": "项目,完成,延期\n登录改造,7,1\n" }
  ]
}
```

- 响应头建议统一输出 `Content-Disposition: attachment; filename*=UTF-8''{encodeURIComponent(文件名)}`（`security/方案.pdf` → `filename*=UTF-8''%E6%96%B9%E6%A1%88.pdf`）。纯 ASCII 文件名时 Controller 用哪种写法：未确定。
- `security/方案.pdf`（13 字节，含 NUL）与 `out/archive.bin`（8 字节，含 NUL）会被预览逻辑判为二进制，只给下载；`img/pic.png` 走 `<img>`；其余按文本预览。
- 产物放行状态（前端推导，§3.4）：t1、s1、q1 → `released`；t4（`REVISION_NEEDED`）→ `draft` 带返工说明；t3 → `draft`。`pending_review` 只能由 Matrix 房间里的放行记录产生，不在本文 seed 范围。

**历史快照（#44/#45）**、**信号事件（#53）**、**关注项（#42）**、**子会话（#54/#55）**、**meta（#46/#47/#56/#57）**：

```json
{
  "historySnapshots": {
    "proj-20260820-121657": [
      { "timestamp": "1795858800000000000",
        "detail": { "title": "赛博女儿智能体调用报告", "status": "active", "updated_by": "manager", "updated_at": "2026-11-28T09:30:00Z",
          "tasks": [ { "task_id": "t1", "title": "需求梳理", "status": "completed" }, { "task_id": "t2", "title": "实现登录", "status": "assigned" } ] } },
      { "timestamp": "1795140000000000000",
        "detail": { "title": "赛博女儿智能体调用报告", "status": "active", "updated_by": "manager", "updated_at": "2026-11-20T02:00:00Z",
          "tasks": [ { "task_id": "t1", "title": "需求梳理", "status": "planned" } ] } }
    ],
    "scifi-drama-20260825": [
      { "timestamp": "1795744800000000000",
        "detail": { "title": "科幻短剧剧情创作", "status": "active", "updated_by": "manager", "updated_at": "2026-11-26T09:10:00Z", "tasks": [] } }
    ]
  },
  "signalEvents": {
    "proj-20260820-121657": [
      { "event_id": "sig-a-0003", "task_id": "t5", "event_type": "SIG_ESCALATE", "is_signal": true,
        "source_event": { "origin": "teamharness", "request_id": "req-7f3a" }, "occurred_at": "2026-11-25T03:10:05Z", "payload": { "reason": "压测环境配额不足" } },
      { "event_id": "sig-a-0002", "task_id": "", "event_type": "SIG_RESUME", "is_signal": false,
        "source_event": { "origin": "controller" }, "occurred_at": "2026-11-22T08:00:00Z", "payload": { "source": "user" } },
      { "event_id": "sig-a-0001", "task_id": "", "event_type": "SIG_PAUSE", "is_signal": true,
        "source_event": { "origin": "controller" }, "occurred_at": "2026-11-22T07:30:00Z", "payload": { "source": "user" } }
    ],
    "scifi-drama-20260825": [
      { "event_id": "sig-b-0001", "task_id": "", "loop_id": "scifi-drama-20260825", "event_type": "SIG_PAUSE", "is_signal": true,
        "source_event": { "origin": "controller" }, "iteration_index": 3, "occurred_at": "2026-11-27T02:00:00Z", "payload": { "source": "user" } }
    ]
  },
  "attention": {
    "proj-20260820-121657": [
      { "task_id": "t2", "task_title": "实现登录", "task_status": "in_progress", "room_id": "!proj-cyber:example.org", "kind": "approval",
        "question": "是否允许把登录服务部署到预发环境？", "attempt": 2, "requested_at": "2026-11-30T01:30:00Z", "resolved": false, "event_id": "$att-evt-0001",
        "options": [ { "id": "approve", "label": "允许" }, { "id": "reject", "label": "拒绝" } ], "suggested": "approve", "expires_at": "2026-11-30T01:50:00Z" },
      { "task_id": "t4", "task_title": "安全审查", "task_status": "revision", "room_id": "!proj-cyber:example.org", "kind": "approval",
        "question": "是否接受带 1 项已知风险上线？", "attempt": 1, "requested_at": "2026-11-30T01:55:00Z", "resolved": false, "event_id": "$att-evt-0002", "_expiresInMinutes": 1440 },
      { "task_id": "t5", "task_title": "压测", "task_status": "blocked", "kind": "decision",
        "question": "压测环境配额不足：等待扩容还是降低并发目标？", "attempt": 0, "requested_at": "2026-11-25T03:10:00Z", "resolved": false },
      { "task_id": "t1", "task_title": "需求梳理", "task_status": "completed", "kind": "approval",
        "question": "需求文档是否可以定稿？", "attempt": 1, "requested_at": "2026-11-20T05:50:00Z", "resolved": true }
    ]
  },
  "spawns": {
    "proj-20260820-121657": [
      { "worker": "sysdev-coder", "spawns": [
        { "session_id": "sub-root", "name": "实现登录", "status": "running", "updated_at": "2026-11-30T01:20:00Z", "created_at": "2026-11-28T09:40:00Z", "root_session_id": null,
          "subagent_allowed_tools": ["read_file", "write_file", "run_tests"], "subagent_skills": ["deploy-checklist"] },
        { "session_id": "sub-child", "name": "补测试", "status": "done", "updated_at": "2026-11-29T08:00:00Z", "created_at": "2026-11-29T07:30:00Z", "root_session_id": "sub-root" }
      ] },
      { "worker": "sysdev-qa", "spawns": [
        { "session_id": "sub-qa", "name": "巡检日志", "status": "idle", "created_at": "2026-11-27T03:00:00Z", "root_session_id": null }
      ] }
    ]
  },
  "spawnMessages": {
    "sub-root": { "session_id": "sub-root", "task": "实现登录", "has_more": false, "messages": [
      { "seq": 1, "kind": "message", "role": "user", "content": "实现 /login 接口并补单测；失败 5 次后限流。", "created_at": "2026-11-28T09:40:05Z" },
      { "seq": 2, "kind": "tool", "role": "assistant", "name": "read_file", "tool_state": "completed", "headline": "read_file src/auth/login.ts", "created_at": "2026-11-28T09:40:20Z" },
      { "seq": 3, "kind": "message", "role": "assistant", "content": "计划：\n1. 读取现有鉴权代码\n2. 新增限流中间件\n3. 接入 /login\n4. 补 6 条单测\n5. 跑全量测试\n6. 更新接口文档\n7. 提交结果", "created_at": "2026-11-28T09:41:00Z" }
    ] },
    "sub-child": { "session_id": "sub-child", "task": "补测试", "has_more": true, "messages": [
      { "seq": 51, "kind": "tool", "role": "assistant", "name": "run_tests", "tool_state": "completed", "headline": "run_tests auth/", "created_at": "2026-11-29T07:58:00Z" },
      { "seq": 52, "kind": "message", "role": "assistant", "content": "6 条单测全部通过。", "created_at": "2026-11-29T08:00:00Z" }
    ] },
    "sub-qa": { "session_id": "sub-qa", "task": "巡检日志", "has_more": false, "messages": [] }
  },
  "projectMeta": {
    "proj-20260820-121657": { "etag": "\"m-proj-20260820-121657-3\"",
      "raw": "{\"title\":\"赛博女儿智能体调用报告\",\"status\":\"active\",\"plan_type\":\"dag\",\"owner\":\"manager\",\"labels\":[\"report\"]}" },
    "scifi-drama-20260825": { "etag": "\"m-scifi-drama-20260825-1\"",
      "raw": "{\n  \"title\": \"科幻短剧剧情创作\",\n  \"plan_type\": \"loop\",\n  \"labels\": []\n}\n" },
    "quick-20261115-080000": { "etag": "\"m-quick-20261115-080000-1\"", "raw": "{}" },
    "proj-20261129-090000": { "etag": "\"m-proj-20261129-090000-1\"", "raw": "" }
  },
  "taskMeta": [
    { "team": "sysdev", "task_id": "t2", "etag": "\"m-task-t2-1\"", "raw": "{\"task_id\":\"t2\",\"title\":\"实现登录\",\"priority\":\"high\",\"labels\":[\"auth\"]}" },
    { "team": "sysdev", "task_id": "t-shared", "etag": "\"m-task-sysdev-t-shared-1\"", "raw": "{\"task_id\":\"t-shared\",\"title\":\"更新术语表\",\"scope\":\"sysdev\"}" },
    { "team": "videomake", "task_id": "t-shared", "etag": "\"m-task-videomake-t-shared-1\"", "raw": "{\"task_id\":\"t-shared\",\"title\":\"更新术语表\",\"scope\":\"videomake\"}" }
  ]
}
```

- 快照 `detail.tasks[]` 的元素形状、信号事件 `payload` 的 key、`loop_id` 的取值格式、子会话消息 `kind`/`tool_state` 的词表：未确定，示例为占位（UI 都是原样显示）。
- 关注项的 `_expiresInMinutes` 是 mock 内部字段：启动时换算成 `expires_at = 启动时刻 + N 分钟`，保证始终有一条「未超时」。第一条的 `expires_at` 是固定的过去时间 → 显示「超时」。#42 默认返回 3 条未解决项（`count:3`），`include_resolved=true` 返回 4 条。其余项目返回 `{"project_id":"…","items":[],"count":0}`。
- 信号事件：mock 建议提供「每页条数上限」配置（默认按 `limit`；设为 2 时项目 A 第一页返回 2 条 + `next_cursor`，第二页 1 条），用来验证「加载更早」。
- 子会话：项目 A 之外的项目返回 `{"project_id":"…","workers":[]}`。`sub-qa` 的 `status:"idle"` 覆盖「非 running/done」分支；`sub-root` 第 3 条消息 8 行，覆盖「超过 6 行折叠」；`sub-child` 覆盖 `has_more:true`；不存在的 `sessionId` → 404 `{"message":"session not found"}`（文案为建议）。
- meta：`raw` 逐字返回（B 的原文带缩进和结尾换行，用来验证「不重排」；D 的原文为空串，编辑器应显示 `{}`）。没有列在 `taskMeta` 里的任务，建议按 `{"task_id":"<id>","title":"<标题>"}` + ETag `"m-task-<team>-<id>-1"` 惰性生成。`GET /tasks/t-shared/meta` 不带 `team` → 409 `{"code":"ambiguous_task"}`；带 `?team=sysdev` → 200。保存后 ETag 末尾的版本号加 1。mock 另留一个开关让 4 条 meta 路由统一返回 405，以验证「入口静默隐藏」。

覆盖：项目状态 `active`/`paused`/`completed`/`planning`；`dag` 与 `loop`；`project` 与 `quick`；看板 8 列（`pending`、`assigned`、`in_progress`、`submitted`、`revision`、`completed`、`failed`、`blocked`）各至少 1 张卡；节点状态 6 种；多依赖汇聚（t7）；「下一步」非空；取消原因；验收结论 4 种；暂停项目的「恢复」按钮（B）与可暂停/可重规划项目（A）；空项目（D）；循环进度 3/12 与暂停来源；产物的文本/图片/JSON/代码/CSV/PDF（中文名）/二进制；事件翻页；信号事件分页；关注项的超时/未超时/无房间/已解决；子会话树与消息折叠；meta 的冲突、歧义、空 meta。

### 4.8 编码执行记录（F 组）

```json
{
  "codingRuns": [
    { "task_id": "t2", "run": "run-20261128-094000.log", "team": "sysdev", "cli": "qwen", "worker": "sysdev-coder",
      "status": "ok", "exit_code": 0, "started_at": "2026-11-28T09:40:00Z", "ended_at": "2026-11-28T09:46:30Z",
      "_runner": "coding-cli", "_timeoutSecs": 1800, "_promptFile": "prompt.md",
      "_promptSummary": "实现 /login 限流并补单测",
      "_prompt": "请在 src/auth 下为 /login 增加失败 5 次后的限流，并补齐单测。\n",
      "_transcript": "$ qwen --task t2\n[plan] 读取 src/auth/login.ts\n[edit] src/auth/rate-limit.ts (+48)\n[test] 6 passed\n[done] exit 0\n" },
    { "task_id": "t2", "run": "run-20261127-031500.log", "team": "sysdev", "cli": "qwen", "worker": "sysdev-coder",
      "status": "failed", "exit_code": 1, "started_at": "2026-11-27T03:15:00Z", "ended_at": "2026-11-27T03:17:12Z",
      "_runner": "coding-cli", "_timeoutSecs": 1800, "_promptFile": "prompt.md",
      "_promptSummary": "修复登录失败未限流的问题",
      "_prompt": "验收意见：登录失败未做限流。请修复。\n",
      "_transcript": "$ qwen --task t2\n[edit] src/auth/login.ts (+12 -3)\n[test] 5 passed, 1 failed\nFAIL auth/login.test.ts > locks after 5 failures\n[done] exit 1\n" },
    { "task_id": "t4", "run": "run-20261126-060000.log", "team": "sysdev", "cli": "qwen", "worker": "sysdev-qa",
      "status": "timeout", "started_at": "2026-11-26T06:00:00Z", "ended_at": "2026-11-26T06:30:00Z",
      "_runner": "coding-cli", "_timeoutSecs": 1800, "_reason": "timeout after 1800s", "_promptAvailable": false,
      "_transcript": "$ qwen --task t4\n[scan] 正在扫描依赖漏洞…\n[scan] 412/1800 packages\n" },
    { "task_id": "t5", "run": "run-20261125-030000.log", "team": "sysdev", "cli": "qwen", "worker": "sysdev-qa",
      "status": "blocked", "started_at": "2026-11-25T03:00:00Z", "ended_at": "2026-11-25T03:00:04Z",
      "_runner": "coding-cli", "_timeoutSecs": 1800, "_reason": "workspace not ready: git clone failed", "_promptFile": "prompt.md",
      "_promptSummary": "对 /login 做 500 并发压测",
      "_prompt": "对预发环境 /login 做 500 并发压测，输出 p99。\n",
      "_transcript": "" },
    { "task_id": "t2", "run": "run-20261120-070000.log", "team": "sysdev", "_legacy": true,
      "_transcript": "legacy runner output\nstep 1 ok\nstep 2 ok\n" }
  ]
}
```

- **#58** 按数组顺序返回（新 → 旧，排序方向为建议）。每条输出不带下划线的字段，再加 `log_bytes` = `_transcript` 的 UTF-8 字节数。`_legacy:true` 的那条只输出 `task_id`、`run`、`team`（旧形状，UI 从文件名解析时间）。
- **#59 `?format=json`**（非 legacy）：
  - `meta = { cli, worker, runner: _runner, status, reason: _reason, exit_code, timeout_secs: _timeoutSecs, started_at, ended_at, log_bytes, prompt_file: _promptFile, prompt_sha256 }`；
  - `input = { prompt_summary: _promptSummary, prompt_sha256, prompt: _prompt, prompt_available }`，`prompt_available` 默认 `true`，`_promptAvailable:false` 的那条不带 `prompt`/`prompt_summary`/`prompt_sha256`；`prompt_sha256` = `_prompt` 的 SHA-256 十六进制；
  - `output = { transcript: _transcript, status, exit_code }`；
  - seed 里没有的字段不输出。
- **#59 不带 `format`**，或 legacy 记录（无论带不带 `format`）：`text/plain`，体 = `_transcript`。
- `runner` 的取值（`coding-cli`）、`reason` 的文案、超时/受阻时是否有 `exit_code`：未确定，示例为占位。

覆盖：4 种状态标签；有/无退出码；旧形状回退到纯文本视图；提示词不可用（`prompt_available:false`）；空 transcript；同一任务多次执行。

### 4.9 审计、HITL 待办、回放（G 组）

**本地审计日志**（#61 的 `source:"local"`；新 → 旧）：

```json
{
  "localAudit": [
    { "id": "audit-seed-0009", "timestamp": 1796003460000, "actor": "viewer-wang", "actor_level": 1, "entity_type": "system", "entity_name": "github-mcp",
      "action": "rbac.deny.create", "details": "权限等级 1 不允许 \"create\" mcp 操作", "severity": "warning", "source_ip": "10.0.3.21" },
    { "id": "audit-seed-0008", "timestamp": 1796002210000, "actor": "admin", "actor_level": 3, "entity_type": "system", "entity_name": "conf-demo-db-migrate-01",
      "action": "hitl.request",
      "details": "{\"confirmation_id\":\"conf-demo-db-migrate-01\",\"room_id\":\"!ops:example.org\",\"tool_name\":\"apply_database_migration\",\"question\":\"即将向生产库执行变更操作：订单状态枚举扩展。是否确认放行？\"}",
      "severity": "info", "source_ip": "10.0.3.10" },
    { "id": "audit-seed-0007", "timestamp": 1796001600000, "actor": "ops-li", "actor_level": 2, "entity_type": "system", "entity_name": "conf-seed-restart-gw-01",
      "action": "hitl.answer",
      "details": "{\"confirmation_id\":\"conf-seed-restart-gw-01\",\"room_id\":\"!ops:example.org\",\"tool_name\":\"restart_gateway\",\"answer\":\"approve\",\"elapsed_ms\":8420}",
      "severity": "info", "source_ip": "10.0.3.15" },
    { "id": "audit-seed-0006", "timestamp": 1796001591580, "actor": "ops-li", "actor_level": 2, "entity_type": "system", "entity_name": "conf-seed-restart-gw-01",
      "action": "hitl.request",
      "details": "{\"confirmation_id\":\"conf-seed-restart-gw-01\",\"room_id\":\"!ops:example.org\",\"tool_name\":\"restart_gateway\",\"question\":\"是否重启预发网关？\"}",
      "severity": "info", "source_ip": "10.0.3.15" },
    { "id": "audit-seed-0005", "timestamp": 1795939200000, "actor": "admin", "actor_level": 3, "entity_type": "system", "entity_name": "conf-seed-drop-index-01",
      "action": "hitl.expire",
      "details": "{\"confirmation_id\":\"conf-seed-drop-index-01\",\"room_id\":\"!ops:example.org\",\"tool_name\":\"drop_index\"}",
      "severity": "warning", "source_ip": "10.0.3.10" },
    { "id": "audit-seed-0004", "timestamp": 1795937400000, "actor": "admin", "actor_level": 3, "entity_type": "system", "entity_name": "conf-seed-drop-index-01",
      "action": "hitl.request",
      "details": "{\"confirmation_id\":\"conf-seed-drop-index-01\",\"room_id\":\"!ops:example.org\",\"tool_name\":\"drop_index\",\"question\":\"是否删除 orders 表的旧索引？\"}",
      "severity": "info", "source_ip": "10.0.3.10" },
    { "id": "audit-seed-0003", "timestamp": 1795744800000, "actor": "admin", "actor_level": 3, "entity_type": "system",
      "entity_name": "/api/v1/projects/scifi-drama-20260825/pause", "action": "create",
      "details": "POST /api/v1/projects/scifi-drama-20260825/pause → upstream 200", "severity": "info", "source_ip": "10.0.3.10" },
    { "id": "audit-seed-0002", "timestamp": 1795672800000, "actor": "admin", "actor_level": 3, "entity_type": "worker", "entity_name": "sysdev-qa", "action": "wake",
      "details": "POST /api/v1/workers/sysdev-qa/wake → upstream 502", "severity": "warning", "source_ip": "10.0.3.10" },
    { "id": "audit-seed-0001", "timestamp": 1795575600000, "actor": "admin", "actor_level": 3, "entity_type": "system", "entity_name": "observability",
      "action": "observability.configure", "details": "Controller 可观测配置已保存", "severity": "info", "source_ip": "10.0.3.10" },
    { "id": "audit-seed-0000", "timestamp": 1795140000000, "actor": "admin", "actor_level": 3, "entity_type": "manager", "entity_name": "manager",
      "action": "restart.failed", "details": "manager 重启失败：容器退出码 137", "severity": "error", "source_ip": "10.0.3.10" }
  ]
}
```

- 每条的来源：`0009` 权限拒绝（§1.2）；`0004`–`0008` 由 #60 写入；`0002`、`0003` 代理自动审计（§1.3）；`0001` 由 #68 显式写入；`0000` 模拟经 #62 写入的一条（`severity:"error"` 只有 #62 能产生，`action` 文案为占位）。
- 本地来源的可见范围：`admin` 看到全部 10 条；`ops-li`（L2）只看到 `actor` 为自己的 2 条；`viewer-wang`（L1）得到 403。
- 6 条 HITL 记录的 `details` 都带 `room_id:"!ops:example.org"`，审计页据此显示「查看回放」，并通过 #64 `?room=!ops:example.org` 找到下面的回放包。

**Controller 审计**（#61 的 `source:"controller"`；mock 切到该来源时用它，并按 #61 的映射规则归一化）：

```json
{
  "controllerAudit": {
    "events": [
      { "ts": "2026-11-28T09:40:00Z", "kind": "capability", "actor": "admin", "target": "ops-li", "targetTeam": "sysdev", "action": "grant",
        "capability": "worker.manage", "before": [], "after": ["sysdev-coder"] },
      { "ts": "2026-11-27T02:00:00Z", "kind": "approval_level", "actor": "admin", "target": "viewer-wang", "targetTeam": "sysdev", "action": "set",
        "before": ["2"], "after": ["1"] },
      { "ts": "2026-11-26T06:00:00Z", "kind": "channel", "actor": "admin", "target": "video-writer", "targetTeam": "videomake", "action": "update",
        "detail": "channel credential rotated: feishu" },
      { "ts": "2026-11-25T03:00:00Z", "kind": "source", "actor": "admin", "action": "add", "detail": "external source added: nacos" }
    ]
  }
}
```

归一化后的四条依次为：`{id:"ctrl-0-1795858800000", entity_type:"human", entity_name:"ops-li", details:"worker.manage | ∅ → sysdev-coder | team: sysdev", kind:"capability", team:"sysdev"}`、`{id:"ctrl-1-1795744800000", entity_type:"human", entity_name:"viewer-wang", details:"2 → 1 | team: sysdev", kind:"approval_level", team:"sysdev"}`、`{id:"ctrl-2-1795672800000", entity_type:"worker", entity_name:"video-writer", details:"channel credential rotated: feishu", kind:"channel", team:"videomake"}`、`{id:"ctrl-3-1795575600000", entity_type:"system", entity_name:"—", details:"external source added: nacos", kind:"source"}`，`severity` 均为 `info`。L2 的 `ops-li` 走 `scope:"team"`、`team:"sysdev"`，只返回 `targetTeam` 为 `sysdev` 的前两条（团队过滤由 Controller 完成，过滤字段为建议）。事件的 `action`/`capability`/`detail` 取值为占位：Controller 的真实词表未确定。

**HITL 待办**（交叉引用：数据来自 Matrix 房间事件，由 matrix 文档的 mock 提供；这里只给内容，保证与上面的审计、回放对得上）：

```json
{
  "hitlPending": {
    "roomId": "!ops:example.org",
    "eventId": "$hitl-evt-0001",
    "sender": "@sysdev-coder:example.org",
    "payload": {
      "confirmation_id": "conf-demo-db-migrate-01",
      "tool_name": "apply_database_migration",
      "question": "即将向生产库执行变更操作：订单状态枚举扩展。是否确认放行？",
      "options": [
        { "id": "approve", "label": "确认执行迁移 (Approve)", "recommended": true },
        { "id": "backup_first", "label": "先备份数据快照 (Backup First)" },
        { "id": "reject", "label": "拒绝此次操作 (Reject)" }
      ],
      "multi_select": false
    },
    "inboxItem": {
      "id": "conf-demo-db-migrate-01",
      "roomId": "!ops:example.org",
      "eventId": "$hitl-evt-0001",
      "sender": "@sysdev-coder:example.org",
      "toolName": "apply_database_migration",
      "approveReply": "/approve",
      "rejectReply": "拒绝",
      "question": "即将向生产库执行变更操作：订单状态枚举扩展。是否确认放行？",
      "timestamp": 1796002200000
    }
  }
}
```

`payload` 逐字取自 `src/lib/demo-space-fixtures.ts` 的 `DEMO_INTERVENTION_PAYLOAD`；`inboxItem` 是前端收件箱里 `HitlConfirmation` 的形状（`approveReply`/`rejectReply` 为源码默认值）。用户在聊天里点「确认」后，前端调 #60 写入 `hitl.answer`，审计页应立刻多出一条。项目侧的待处理项见 §4.7 的 `attention`。

**回放包**（#63 生成的结果；#64 读取）：

```json
{
  "replayBundles": [
    {
      "replayId": "9f2c4a7e1b3d5f60718293a4b5c6d7e8",
      "createdAt": "2026-11-30T01:45:00.000Z",
      "room": "!ops:example.org",
      "exportedBy": "admin",
      "messages": 4,
      "files": {
        "matrix-messages/ops_ops.jsonl": "{\"event_id\":\"$m1\",\"type\":\"m.room.message\",\"sender\":\"@ops-li:example.org\",\"origin_server_ts\":1796001580000,\"msgtype\":\"m.text\",\"body\":\"@sysdev-coder 预发网关需要重启一下\"}\n{\"event_id\":\"$m2\",\"type\":\"m.room.message\",\"sender\":\"@sysdev-coder:example.org\",\"origin_server_ts\":1796001591000,\"msgtype\":\"m.text\",\"body\":\"需要确认：是否重启预发网关？\"}\n{\"event_id\":\"$m3\",\"type\":\"m.room.message\",\"sender\":\"@ops-li:example.org\",\"origin_server_ts\":1796001600000,\"msgtype\":\"m.text\",\"body\":\"/approve\"}\n{\"event_id\":\"$m4\",\"type\":\"m.room.message\",\"sender\":\"@sysdev-coder:example.org\",\"origin_server_ts\":1796001660000,\"msgtype\":\"m.text\",\"body\":\"预发网关已重启，健康检查通过。\"}\n"
      },
      "auditEvents": [
        { "id": "audit-seed-0006", "timestamp": 1796001591580, "actor": "ops-li", "actor_level": 2, "entity_type": "system", "entity_name": "conf-seed-restart-gw-01",
          "action": "hitl.request",
          "details": "{\"confirmation_id\":\"conf-seed-restart-gw-01\",\"room_id\":\"!ops:example.org\",\"tool_name\":\"restart_gateway\",\"question\":\"是否重启预发网关？\"}",
          "severity": "info" },
        { "id": "audit-seed-0007", "timestamp": 1796001600000, "actor": "ops-li", "actor_level": 2, "entity_type": "system", "entity_name": "conf-seed-restart-gw-01",
          "action": "hitl.answer",
          "details": "{\"confirmation_id\":\"conf-seed-restart-gw-01\",\"room_id\":\"!ops:example.org\",\"tool_name\":\"restart_gateway\",\"answer\":\"approve\",\"elapsed_ms\":8420}",
          "severity": "info" }
      ]
    }
  ]
}
```

- `files` 的 key 名是占位（命名规则未确定）；值是 JSONL，每行一条 `ExportedJsonlRecord`（§3.6）。
- #64：`?room=!ops:example.org` → `{"found":true,"replayId":"9f2c4a7e1b3d5f60718293a4b5c6d7e8","url":"/replay/9f2c4a7e1b3d5f60718293a4b5c6d7e8"}`；`?room=!proj-cyber:example.org` → 404 `{"found":false,"room":"!proj-cyber:example.org"}`；`?id=9f2c…d7e8` → 整个对象。
- #63：mock 建议对任意 `room` 生成新包——`replayId` 取 32 位随机十六进制，`files` 用上面 4 行作模板，`auditEvents` 取本地审计里 `details.room_id` 等于该房间的记录，返回 `messages:4`；`room` 为 `!empty:example.org` 时返回 502 `{"error":"no messages exported for the given room filter"}`，用来覆盖失败分支。

覆盖：审计三种 `severity`、五种 `entity_type` 中的三种（`system`/`worker`/`manager`；`human` 由 controller 来源覆盖）、HITL 三种动作、权限拒绝、代理自动审计、L2 只见本人、L1 403、controller/local 两种来源与 `note` 横幅、「查看回放」找到/找不到、待处理确认卡片的三个选项。

### 4.10 Tracing 与可观测配置（H 组）

```json
{
  "observability": {
    "backend": "langfuse",
    "agentloop": { "region": "", "workspace": "", "project": "", "logstore": "" },
    "enabled": true,
    "captureContent": false,
    "mode": "collector",
    "langfuseUrl": "http://langfuse.internal:3000",
    "publicUrl": "https://langfuse.example.com",
    "projectId": "p-1",
    "publicKey": "pk-lf-1234",
    "collectorEndpoint": "http://otel-collector.internal:4318",
    "revision": "7",
    "_secretKey": "sk-lf-seed-secret",
    "_collectorHeaders": ""
  },
  "traces": [
    {
      "id": "tr-0001", "name": "worker-turn", "_ageMinutes": 40, "userId": "sysdev-coder", "sessionId": "sess-login-01",
      "tags": ["agentteams", "worker-turn", "team:sysdev"],
      "metadata": { "agentteams.task.id": "t2", "agentteams.project.id": "proj-20260820-121657", "agentteams.upstream.trace_id": "4bf92f3577b34da6a3ce929d0e0e4736" },
      "latency": 12.4, "totalCost": 0.0183,
      "observations": [
        { "id": "ob-1-1", "parentObservationId": null, "name": "turn", "type": "SPAN", "_startOffsetMs": 0, "_endOffsetMs": 12400, "level": "DEFAULT" },
        { "id": "ob-1-2", "parentObservationId": "ob-1-1", "name": "chat glm-5.2", "type": "GENERATION", "_startOffsetMs": 200, "_endOffsetMs": 5000, "level": "DEFAULT",
          "model": "glm-5.2", "usage": { "input": 1820, "output": 412, "total": 2232 }, "calculatedTotalCost": 0.0183,
          "input": [ { "role": "user", "content": "实现 /login 限流" } ], "output": { "role": "assistant", "content": "先读取现有鉴权代码。" } },
        { "id": "ob-1-3", "parentObservationId": "ob-1-1", "name": "read_file", "type": "TOOL", "_startOffsetMs": 5100, "_endOffsetMs": 5400, "level": "DEFAULT",
          "input": { "path": "src/auth/login.ts" }, "output": "export async function login() { /* … */ }" }
      ]
    },
    {
      "id": "tr-0002", "name": "worker-turn", "_ageMinutes": 35, "userId": "sysdev-coder", "sessionId": "sess-login-01",
      "tags": ["agentteams", "worker-turn", "team:sysdev"],
      "metadata": { "agentteams.task.id": "t2", "agentteams.project.id": "proj-20260820-121657" },
      "latency": 3.05, "totalCost": null,
      "observations": [
        { "id": "ob-2-1", "parentObservationId": null, "name": "turn", "type": "SPAN", "_startOffsetMs": 0, "_endOffsetMs": 3050, "level": "DEFAULT" },
        { "id": "ob-2-2", "parentObservationId": "ob-2-1", "name": "chat glm-5.2", "type": "GENERATION", "_startOffsetMs": 100, "_endOffsetMs": 1900, "level": "DEFAULT",
          "model": "glm-5.2", "usage": { "input": 2400, "output": 96, "total": 2496 }, "calculatedTotalCost": null },
        { "id": "ob-2-3", "parentObservationId": "ob-2-1", "name": "deploy_preview", "type": "SPAN", "_startOffsetMs": 2000, "_endOffsetMs": 2300, "level": "DEFAULT",
          "metadata": { "gen_ai.operation.name": "execute_tool" }, "input": { "env": "staging" } },
        { "id": "ob-2-4", "parentObservationId": "ob-2-3", "name": "http POST /deploy", "type": "SPAN", "_startOffsetMs": 2050, "_endOffsetMs": 2300, "level": "ERROR",
          "statusMessage": "upstream 502", "metadata": { "http.response.status_code": 502 } }
      ]
    },
    {
      "id": "tr-0003", "name": "worker-turn", "_ageMinutes": 300, "userId": "sysdev-qa", "sessionId": "sess-qa-01",
      "tags": ["agentteams", "worker-turn", "team:sysdev"],
      "metadata": { "agentteams.task.id": "t9", "agentteams.project.id": "proj-20260820-121657" },
      "latency": 0.82, "totalCost": 0.0021,
      "observations": [
        { "id": "ob-3-1", "parentObservationId": null, "name": "chat qwen-max", "type": "GENERATION", "_startOffsetMs": 0, "_endOffsetMs": 820, "level": "DEFAULT",
          "model": "qwen-max", "usage": { "input": 310, "output": 44, "total": 354 }, "calculatedTotalCost": 0.0021 }
      ]
    },
    {
      "id": "tr-0004", "name": null, "_ageMinutes": 2880, "userId": "video-writer", "sessionId": null,
      "tags": ["agentteams", "team:videomake"],
      "metadata": {},
      "latency": null, "totalCost": null,
      "observations": []
    }
  ]
}
```

- **时间换算**：`timestamp = mock 启动时刻 − _ageMinutes`；观测的 `startTime`/`endTime` = `timestamp + 偏移`。
- **#67 视图**：去掉 `_secretKey`/`_collectorHeaders`，加 `secretKeyConfigured = _secretKey !== ''`（`true`）、`collectorHeadersConfigured = _collectorHeaders !== ''`（`false`）。
- **#65 `?options=resources`**：`teams`/`workers` 来自 §4.1（按调用者可见范围裁剪）；`canConfigure = level === 3`；`tracingConfigured = Boolean(collectorEndpoint && (backend === 'agentloop' ? agentloop.project : langfuseUrl))`；`tracingEnabled = enabled === true`。把 `enabled` 改成 `false` 保存后，Tracing 页应变为「Tracing 未启用」；把 `langfuseUrl` 清空保存后应变为「Tracing 未配置」。
- **#65 列表**：`data[]` 只输出 `TraceSummary` 字段（不含 `observations`）。每页 20 条（`agentloop` 后端在源码里固定 20；`langfuse` 后端的页大小由 Controller 决定，未确定，mock 统一用 20）。按时间新 → 旧。预期：`hours=1` → tr-0001、tr-0002；`hours=24` → 再加 tr-0003；`hours=168` → 4 条全有；`session=sess-login-01` → 2 条（用于「导出会话」）；`team=videomake` → tr-0004；`worker=sysdev-qa` → tr-0003。
- **可见范围**：`admin` 看全部；`ops-li`、`viewer-wang` 只看到带 `team:sysdev` 的 3 条，请求 `tr-0004` 详情 → 404 `{"error":"Trace 不存在或无权访问"}`。
- **#66**：`TraceSummary` + `observations` + `backend:"langfuse"` + `backendUrl`/`langfuseUrl`（L3 为 `{publicUrl}/project/{projectId}/traces/{id}`，URL 拼法为建议；非 L3 为 `null`）。
- `usageDetails`、`costDetails` 的 key，以及 trace `metadata` 的其他 key：未确定，seed 不提供。

覆盖：三档时间窗；按 Worker/团队/会话筛选；模型调用、工具调用（`type:"TOOL"` 与 `execute_tool` 元数据两种判定）、错误节点（`level:"ERROR"` + HTTP 502）；费用「未计价」（tr-0002 有一条 `calculatedTotalCost:null`）；`name`/`sessionId`/`latency` 为空；无观测的 trace；越权 404；保存配置后 `revision` 变化、旧 `revision` 409、密钥留空保留。

### 4.11 日志、诊断、语音（I、J 组）

```json
{
  "logs": {
    "controller": [
      { "timestamp": "2026-11-30T01:00:00.123Z", "level": "info", "component": "controller", "message": "reconcile worker sysdev-coder: ready" },
      { "timestamp": "2026-11-30T01:00:02.456Z", "level": "error", "component": "controller", "message": "failed to list projects: minio timeout" },
      { "timestamp": "2026-11-30T01:00:05.000Z", "level": "info", "component": "controller", "message": "project proj-20260820-121657: task t2 in_progress" }
    ],
    "manager": [
      { "timestamp": "2026-11-30T01:10:00.000Z", "level": "info", "component": "manager", "message": "dispatch t6 -> sysdev-coder" }
    ],
    "matrix": [
      { "timestamp": "2026-11-30T01:12:00.000Z", "level": "info", "component": "matrix", "message": "PUT /_matrix/client/v3/rooms/!ops:example.org/send 200" }
    ],
    "minio": [
      { "timestamp": "2026-11-30T01:15:00.000Z", "level": "info", "component": "minio", "message": "PutObject agentteams-fs/shared/README.md 200" }
    ],
    "higress": [
      { "timestamp": "2026-11-30T01:20:00.000Z", "level": "info", "component": "higress", "message": "POST /v1/chat/completions 200 route=default-ai-route" },
      { "timestamp": "2026-11-30T01:20:03.000Z", "level": "error", "component": "higress", "message": "upstream connect error: flaky-search" }
    ]
  },
  "diagnostics": {
    "containers": ["agentteams-controller", "agentteams-manager", "sysdev-coder"],
    "containerLog": "2026-11-30T01:00:00.123Z reconcile worker sysdev-coder: ready\n2026-11-30T01:00:02.456Z failed to list projects: minio timeout\n",
    "summary": { "fileCount": 7, "totalBytes": 48213 },
    "answer": "## 🩺 诊断结论\n\n严重程度：🟠 严重\n\nController 访问对象存储超时，导致项目列表间歇性不可用。\n\n## 📋 诊断概要\n\n- 01:00:02 起出现 `minio timeout`\n\n## 🕐 关键事件时间线\n\n| 时间 | 事件 |\n|---|---|\n| 01:00:02 | failed to list projects |\n\n## 🔍 根因分析\n\nMinIO 响应慢。\n\n## 🛠️ 修复建议\n\n1. 检查 MinIO 磁盘与网络。\n\n## 🛡️ 预防措施\n\n- 为对象存储加监控告警。\n\n## ❓ 需要补充的信息\n\n- MinIO 节点的磁盘使用率。\n"
  },
  "speech": {
    "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1",
    "model": "qwen3-asr-flash",
    "_apiKey": "",
    "_fixedTranscript": "帮我看一下登录任务的进度"
  }
}
```

- **#70**：返回对应组件数组的末尾 `tail` 行。
- **#71**：ZIP 内放 `summary.txt`（格式见 #71，`Range` 行回显请求的 `range`）和每个容器一份 `container-logs/{容器名}.log`（内容取 `containerLog`）。
- **#72**：按 #72 的事件表依次输出；`collecting` 阶段每个容器一条（`pct` 在 15–55 之间均分）；`summary` 事件用 `diagnostics.summary`；把 `answer` 按 20–40 字切成多条 `chunk`，最后发 `result`（`answer` 全文）。请求没带 Matrix token 时跳过 `matrix` 阶段。
- **语音**：#73 → `{"dashscopeAvailable": _apiKey !== ''}`（初始 `false`，语音按钮只提供本地识别）；#74 在 `_apiKey` 为空时返回 503，配置后对合法 WAV 返回 `{"text": _fixedTranscript}`；#75 → `apiKeyConfigured:false`；经 #76 保存 `apiKey` 后三者同时变化。

覆盖：五个日志组件、`info`/`error` 两种级别、`tail` 截断；调试包下载；诊断 SSE 的进度/增量/结果/错误；语音「未配置 → 已配置 → 清除」三态与 L1 403。

### 4.12 循环定义样例（交叉引用）

循环定义存在 Matrix 房间状态里（§3.9），由 matrix 文档的 mock 提供；这里给一份与项目 B 对应的内容，保证「循环」页的定义与运行态能对上。

```json
{
  "loopDefinitions": [
    {
      "stateKey": "loop:scifi-drama:v2",
      "content": {
        "id": "scifi-drama", "name": "科幻短剧单集循环", "description": "写大纲 → 写分镜 → 审核，不通过则回到大纲", "version": 2, "status": "published",
        "nodes": [
          { "id": "start", "type": "start", "label": "开始" },
          { "id": "outline", "type": "agent", "label": "写大纲", "assignee": "video-writer" },
          { "id": "storyboard", "type": "agent", "label": "写分镜", "assignee": "video-writer" },
          { "id": "confirm", "type": "human", "label": "制片人确认", "assignee": "admin" },
          { "id": "review", "type": "review", "label": "审核" },
          { "id": "gate", "type": "condition", "label": "是否通过" },
          { "id": "end", "type": "end", "label": "结束" }
        ],
        "edges": [
          { "id": "e1", "source": "start", "target": "outline" },
          { "id": "e2", "source": "outline", "target": "storyboard" },
          { "id": "e3", "source": "storyboard", "target": "confirm" },
          { "id": "e4", "source": "confirm", "target": "review" },
          { "id": "e5", "source": "review", "target": "gate" },
          { "id": "e6", "source": "gate", "target": "end", "conditional": true, "label": "通过" },
          { "id": "e7", "source": "gate", "target": "outline", "conditional": true, "label": "不通过" }
        ],
        "layout": { "start": { "x": 0, "y": 0 }, "outline": { "x": 180, "y": 0 }, "storyboard": { "x": 360, "y": 0 }, "confirm": { "x": 540, "y": 0 },
          "review": { "x": 720, "y": 0 }, "gate": { "x": 900, "y": 0 }, "end": { "x": 1080, "y": 0 } },
        "publishedBy": "admin", "publishedAt": 1795140000000, "updatedBy": "admin", "updatedAt": 1795140000000
      }
    },
    {
      "stateKey": "loop:scifi-drama:v3",
      "content": {
        "id": "scifi-drama", "name": "科幻短剧单集循环", "version": 3, "status": "draft",
        "nodes": [ { "id": "start", "type": "start", "label": "开始" }, { "id": "end", "type": "end", "label": "结束" } ],
        "edges": [ { "id": "e1", "source": "start", "target": "end" } ],
        "updatedBy": "admin", "updatedAt": 1795858800000
      }
    }
  ]
}
```

覆盖：六种节点类型、条件边、已发布与草稿两个版本。

---

## 5. 源码与客户端不一致清单、未确定项汇总

### 5.1 路由实际行为与客户端类型/调用不一致（mock 以路由为准）

| # | 位置 | 路由实际行为 | 客户端的假设 | 对移植的影响 |
|---|---|---|---|---|
| 1 | #32 `POST /storage/buckets/[bucket]/bulk-delete` | `{ success, deleted: number, failed: number, results }` | 类型写的是 `{ deleted: string[], errors? }` | v1.4.1 无页面调用；Vue 版按路由形状写类型 |
| 2 | #29 `GET /storage/buckets` | 元素字段 `creationDate` | `BucketResponse.createdAt` | 同上 |
| 3 | #18 `GET /skills/[name]` | `{ skill, files }` | `getSkill` 标注返回 `SkillEntry` | 调用方实际按 `{skill, files}` 取值 |
| 4 | #19 `PUT /skills/[name]` | `{ success, … }` | 标注返回 `SkillEntry` | 调用方只看成功与否 |
| 5 | #24 `PUT /skills/nacos/config` | `{ success, config }` | 标注返回 `NacosConfig` | 保存后以重新 GET 为准 |
| 6 | #28 `POST /skills/nacos/sync` | `{ success, synced, totalNacos }`；拉取失败也回 200（`synced:0`），错误只写进配置的 `lastSyncStatus`/`lastSyncError` | `NacosSyncResponse { success, synced, errors? }` | UI 要靠随后的配置读取判断同步是否失败 |
| 7 | #28 | `totalNacos = lastSyncAt ? synced : 0`，不是 Nacos 侧技能总数 | 字段名暗示总数 | 不要把它当总数显示 |
| 8 | #11 `POST /mcps` | 同名直接覆盖，不返回 409，`createdAt` 被重置 | 界面按「新增」处理 | mock 照此实现；Vue 版如需防覆盖得自己先查 |
| 9 | #61 `GET /audit` | 本地来源忽略 `limit`，固定最多 100 条 | 调用方传 `limit` | 回落到本地时条数上限不受控 |
| 10 | #61 | 403 体 `requiredLevel: 2`（L2 即可） | hook 把任何 403 显示为「需要管理员权限」 | 文案与门槛不符 |
| 11 | #70 `GET /logs/[component]` | 只读 `tail` | 客户端还发 `since`、`level` | 两个参数无效 |
| 12 | #47/#57 meta PUT | BFF 无等级门槛，直接转发 | 其他项目写操作（#48–#51）都要求 L3 | 只读账号能否改 meta 取决于 Controller（未确定） |
| 13 | #36 `GET /storage/download` | 对 `key` 多做了一次 URL 解码 | — | 文件名含 `%` 的对象可能取不到；mock 照此实现 |
| 14 | #39 `POST /storage/upload` | 不检查敏感文件名 | #33/#36/#37 会隐藏敏感对象 | 可以传上去但列表里看不到、也下载不了 |
| 15 | #18/#20 技能详情与删除 | 只列一层对象（非递归） | 技能可含子目录（`scripts/…`） | 子目录里的文件在详情里不出现、删除后残留 |
| 16 | #17 `POST /skills`（上传） | — | `createSkill` 在非 2xx 时先 `res.json()` | 错误体必须是 JSON |
| 17 | #67、#75 | GET 也要求 L3 | — | L1/L2 打开对应设置页会直接 403 |
| 18 | 无页面调用方的路由 | #29–#39 的桶级存储 hooks、#70（`useLogs`）、#62、#63、#64 的 `?id=` 模式、#26 Nacos 全量同步、#27 同步状态 | — | 仍需按契约实现，但 v1.4.1 界面里没有入口 |

### 5.2 未确定项汇总

以下各点源码（BFF 与前端）里没有足够信息，mock 采用的是文中标注的建议值；接入真实 Controller 前需要逐项核对。

**模型与网关**

- `gateway/ai-routes` 路由注释里 L1/L2 的可见范围如何映射。
- 消费者 `status` 的取值集合；创建/删除/绑定接口的响应体形状。
- `model-access-tables` 元素的字段集合。
- 模型探测的 SSRF 拦截文案。

**MCP 与技能**

- MCP 目录里 `trusted` 的判定依据。
- 删除不存在的 MCP 时 MinIO 的行为。
- Nacos SSE 事件里 `message` 的具体文案。

**对象存储**

- 删除非空桶的行为。
- #35 的统计是否把敏感对象计入。

**项目与任务**

- Controller 是否按调用者团队过滤 #40 的列表；纯代理 GET 与 meta PUT 在 Controller 侧的权限。
- `values.task_count` 的 key 词表（原始状态还是节点状态）。
- `next` 是否包含执行中的任务。
- Controller 是否会产生原始状态 `failed`。
- 关注项 `kind`、信号事件 `event_type`、事件/历史 `action` 的完整词表；事件排序方向；`seq` 的编号范围。
- 子会话消息 `kind`、`tool_state` 的词表。
- `replacementTaskId` 的语义。
- `loop.status` 的词表、`loop.history` 的元素形状、信号事件 `loop_id` 的格式。
- `requester_report`、`reply_route` 的内部结构；历史快照 `tasks[]` 的元素形状。
- meta.json 的字段集合；修改 meta 后 Controller 是否把 `title`/`status` 反映到列表与工作流。
- 产物下载在纯 ASCII 文件名时的 `Content-Disposition` 写法。

**编码执行记录**

- `meta.runner`、`meta.reason` 的取值；超时/受阻时是否带 `exit_code`。

**审计与回放**

- 代理自动审计的 `entity_name`/`details` 是否带查询串。
- Controller 审计事件 `action`、`capability`、`detail` 的词表；按团队过滤的依据字段。
- 回放包 `files` 的 key 命名规则。

**Tracing 与可观测**

- trace `metadata` 的完整 key；`usageDetails`、`costDetails` 的 key；观测 `type`/`level` 的完整集合。
- 列表筛选里 `task`、`room`、`runtime` 比对的字段；`langfuse` 后端的分页大小。
- `backend:"agentloop"` 时「测试连接」的返回；「下发到 Worker」结果里 `message` 的文案。

**文件页（交叉引用）**

- 回收站条目 `role` 的取值集合。

