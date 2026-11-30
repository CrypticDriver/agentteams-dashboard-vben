# B5a：模型与网关、MCP、技能中心、对象存储（盘点 04 A–D 组，#1–#39）

39 条 route+method，路径都在 `/api/agentteams` 之下。

- 状态：`src/state/slices/models.ts`（A 组）、`src/state/slices/assets.ts` + `assets/{types,seed,object-store}.ts`（B–D 组）
- 路由：`src/routes/platform/models-assets.ts` + `models-assets/{shared,models,mcps,skill-store,skills,skills-nacos,storage}.ts`
- 测试：`test/b5a-*.test.ts`（5 个文件 104 条）；与别的域的联动在 `test/integration-{bucket,delete,lifecycle}.test.ts`，跑法 `pnpm exec vitest run test/b5a-`

## 1. 端点

写权限列：`-` 只要登录；`L3 <action>/<resourceType>` 表示等级门（1、2 级得到源的 403 体）；`view` 表示走了等级门但 1 级即可。

| # | 方法 路径 | 路由名 | 权限 | 测试文件 |
| --- | --- | --- | --- | --- |
| 1 | POST `/models/probe` | `models.probe` | 见 §5.1 | b5a-models-gateway |
| 2 | GET `/sglang-models` | `models.sglang.list` | - | b5a-models-gateway |
| 3 | GET `/model-access-tables` | `models.accessTables.list` | 见 §5.1 | b5a-models-gateway |
| 4 | GET `/gateway/ai-routes` | `gateway.aiRoutes.list` | - | b5a-models-gateway |
| 5 | GET `/gateway/consumers` | `gateway.consumers.list` | - | b5a-models-gateway |
| 6 | POST `/gateway/consumers` | `gateway.consumers.create` | L3 create/`gateway.consumer` | b5a-models-gateway |
| 7 | DELETE `/gateway/consumers/:id` | `gateway.consumers.delete` | L3 delete/`gateway.consumer` | b5a-models-gateway |
| 8 | POST `/gateway/consumers/:id/bind` | `gateway.consumers.bind` | L3 update/`gateway.consumer` | b5a-models-gateway |
| 9 | GET `/mcp-catalog` | `mcp.catalog.list` | - | b5a-mcp |
| 10 | GET `/mcps` | `mcp.servers.list` | - | b5a-mcp |
| 11 | POST `/mcps` | `mcp.servers.create` | L3 create/`mcp` | b5a-mcp |
| 12 | GET `/mcps/:name` | `mcp.servers.get` | - | b5a-mcp |
| 13 | PUT `/mcps/:name` | `mcp.servers.update` | L3 update/`mcp` | b5a-mcp |
| 14 | DELETE `/mcps/:name` | `mcp.servers.delete` | L3 delete/`mcp` | b5a-mcp |
| 15 | POST `/mcps/test` | `mcp.servers.test` | view/`mcp` | b5a-mcp |
| 16 | GET `/skills` | `skills.list` | - | b5a-skills |
| 17 | POST `/skills`（multipart） | `skills.upload` | L3 create/`skill` | b5a-skills |
| 18 | GET `/skills/:name` | `skills.get` | - | b5a-skills |
| 19 | PUT `/skills/:name` | `skills.update` | L3 update/`skill` | b5a-skills |
| 20 | DELETE `/skills/:name` | `skills.delete` | L3 delete/`skill` | b5a-skills |
| 21 | GET `/skills/:name/download` | `skills.download` | - | b5a-skills |
| 22 | GET `/skills/nacos/:name/download` | `skills.nacos.download` | - | b5a-skills-nacos |
| 23 | GET `/skills/nacos/config` | `skills.nacos.config.get` | view/`skill.nacos.config` | b5a-skills-nacos |
| 24 | PUT `/skills/nacos/config` | `skills.nacos.config.update` | L3 update/`skill.nacos.config` | b5a-skills-nacos |
| 25 | GET `/skills/nacos/events`（SSE） | `skills.nacos.events` | - | b5a-skills-nacos |
| 26 | POST `/skills/nacos/full-sync` | `skills.nacos.fullSync` | L3 update/`skill.nacos` | b5a-skills-nacos |
| 27 | GET `/skills/nacos/status` | `skills.nacos.status` | - | b5a-skills-nacos |
| 28 | POST `/skills/nacos/sync` | `skills.nacos.sync` | L3 update/`skill.nacos` | b5a-skills-nacos |
| 29 | GET `/storage/buckets` | `storage.buckets.list` | view/`storage` | b5a-storage |
| 30 | POST `/storage/buckets` | `storage.buckets.create` | L3 create/`storage.bucket` | b5a-storage |
| 31 | DELETE `/storage/buckets/:bucket` | `storage.buckets.delete` | L3 delete/`storage.bucket` | b5a-storage |
| 32 | POST `/storage/buckets/:bucket/bulk-delete` | `storage.objects.bulkDelete` | L3 delete/`storage.bucket` | b5a-storage |
| 33 | GET `/storage/buckets/:bucket/objects` | `storage.objects.list` | view/`storage` | b5a-storage |
| 34 | DELETE `/storage/buckets/:bucket/objects/*key` | `storage.objects.delete` | L3 delete/`storage.object` | b5a-storage |
| 35 | GET `/storage/buckets/:bucket/stats` | `storage.buckets.stats` | - | b5a-storage |
| 36 | GET `/storage/download` | `storage.objects.download` | view/`storage` | b5a-storage |
| 37 | GET `/storage/presign` | `storage.presign.get` | view/`storage` | b5a-storage |
| 38 | POST `/storage/presign` | `storage.presign.put` | L3 create/`storage` | b5a-storage |
| 39 | POST `/storage/upload`（请求体即文件字节） | `storage.objects.upload` | L3 create/`storage` | b5a-storage |

另有两条 mock 自有路由，是预签名 URL 的落点（真实环境里是 MinIO 自己的地址）： `GET|PUT /api/mock-storage/presigned/:token`（`mock.storage.presigned.get|put`），不需要登录，凭 token 访问，15 分钟（按 mock 时钟）过期。

「39 条都已注册、逐条请求后 `/__mock/unimplemented` 为 0」的检查在 `b5a-storage.test.ts` 末尾。

## 2. 数据是怎么连起来的

- **一份对象存储**。`state.assets.storage` 是内存版 MinIO。MCP 登记项（主桶 `mcp-servers/<name>.json`）、技能元数据与文件（`skills` 桶）、Nacos 配置（主桶 `skills/config/nacos.json`）、内置技能（主桶 `agents/global/skills/**`）都是里面的对象。所以业务接口写入的东西在桶浏览器里看得到、下载到同一份字节；在桶浏览器里删掉对象，业务接口也跟着没了。
- **AI 路由不存副本**。`GET /gateway/ai-routes` 每次从 `state.higress.routes` 派生；consumer 绑定 / 删除回写各路由的 `authConfig.allowedConsumers`。模型页（`/api/higress/**`）与这里读写的是同一份。
- **SGLang 地址**取 `state.system.backends`（setup 页保存的地址，按地址模式选内外网槽位）优先，其次 `state.models.sglang.envUrl`；都没有 → `{enabled:false}`。主机名含 `unreachable` → 503。
- **MCP 部署目录**：登记表 ∪ 只在 Worker spec 里的 Server。接入关系从主表 Worker 的 spec `mcpServers` **实时派生**（经 `resource-lookup`），再并上开关 `mcp.workerRefs` 里额外加的；所以在 Worker 详情里增删 MCP、删除 Worker，目录立刻跟着变。`mcp.workerSpecServers` 只给「只在 spec 里的 Server」补 / 覆盖元数据。`workers[].team` 实时取；`worker.deleted` 会把该 Worker 从 `mcp.workerRefs` 里摘掉。
- **Nacos**：`sync` 只写技能元数据与配置里的 `lastSync*`；`full-sync` 只下载内容、推进版本缓存、往 SSE 推事件；两者互不代替（源如此）。保存 Nacos 配置会清掉 `lastSync*`，之后的同步用新配置（如 `alias` 成为新技能的 `sourceAlias`）。
- **审计**不用本切片自己写：等级门拒绝由 `ctx.rbac` 自动记 `rbac.deny.<action>`；带 `audit:'proxy'` 的 7 条（#3–#9）由注册器自动记代理审计。源的 A–D 组路由里没有显式的 `appendAuditEvent`，所以 MCP / 技能 / 存储的写操作本身不进审计。

## 3. 种子（`seed: 'default'`）

时间戳按「盘点时刻 2026-11-21 → 启动时刻」整体平移，固定时钟下可复现。

| 域 | 内容 |
| --- | --- |
| SGLang | 地址 `http://sglang.internal:30000`，模型 `glm-5.2`、`qwen3-coder-plus` |
| 模型访问表 | `default`、`restricted` |
| consumer | `manager`（bound）、`worker-coder`（bound）、`ci-bot`（created）；id 为 `c-<名字>`（`worker-coder` 是 `c-coder`） |
| MCP 登记表 | `filesystem-sse`（sse，要 `Authorization: Bearer fs-token`）、`flaky-search`（连不上）、`github-mcp`（trusted） |
| MCP 目录 | 共 6 个名字。接入关系来自 Worker spec 种子：`github-mcp`←coder、reviewer；`filesystem-sse`←beta-lead；只在 spec 里的 `legacy-search`←night-owl、`ctx7` / `github`←alpha-lead（没有 Worker 引用时不列出）；种子 `mcp.workerRefs` 为空 |
| 技能 | 自定义 `deploy-checklist`（与同名内置技能并存）、`release-notes`；Nacos 来源 `nacos-code-review`（已缓存 0.4.1）；内置 `web-search` |
| Nacos | 配置 `nacos://nacos.corp.example:8848/public`、alias `corp-nacos`、上次同步成功；注册中心里有 `nacos-code-review` 0.4.2 与 `nacos-incident-report` 1.0.0 |
| 桶 | `agentteams-fs`（主桶 26 个对象：`shared/` 下文本、中文名、多级目录、PNG、二进制，两个敏感文件 `shared/package.lock`、`agents/coder/openclaw.json`，以及 Worker / Team 文件面的种子 `alpha-lead/`、`coder/`、`teams/alpha/`、`agents/…`）、`skills`（10 个对象）、`scratch`（空） |

`seed: 'empty'`：consumer、访问表、MCP、技能、Nacos 配置都为空，SGLang 未启用；桶只剩一个空的主桶（没有主桶时 MCP / 技能接口无法工作）。

## 4. 开关

`PATCH /__mock/state/models`

| 路径 | 作用 |
| --- | --- |
| `probe.allowHosts` / `probe.allowPrivateNetwork` | 模型探测的内网放行（对应源的两个环境变量） |
| `sglang.models` / `sglang.envUrl` | 模型列表；地址清空 = 未启用 |
| `sglang.failure`（`none`/`unreachable`/`http`）、`sglang.httpStatus` | 503 `fetch failed` / 502 `SGLang responded with HTTP N` |
| `modelAccessTables.tables` / `.supported` | 表名；`false` = 旧 Controller，纯文本 404 |
| `gateway.aiRoutesMode`（`ok`/`forbidden`/`unsupported`） | ai-routes 回 403 / 404 |
| `gateway.consumers` | 整表替换 |

`PATCH /__mock/state/assets`

| 路径 | 作用 |
| --- | --- |
| `storage.configured: false` | MinIO 未配置：存储接口 502、MCP / 技能接口 503、保存 Nacos 配置 500 |
| `storage.buckets.<桶>.objects.<键>` | 直接放 / 改对象（`base64`、`contentType`、`lastModified`） |
| `mcp.catalogSupported: false` | `/mcp-catalog` 纯文本 404 |
| `mcp.trusted`、`mcp.workerRefs`、`mcp.workerSpecServers` | 部署目录的内容：`workerRefs` 是在 Worker spec 之外**额外**加的接入关系（缺省空）；`workerSpecServers` 是只在 spec 里的 Server 的元数据 |
| `mcp.endpoints.<url>` | 连接测试的端点行为：`mode`（`ok`/`status`/`timeout`/`unreachable`）、`status`、`transport`、`requiredAuthorization`、`handshakeError`、`serverName`、`latencyMs` |
| `skills.nacosRemote.reachable` / `.error` | 注册中心连不上及报错原文 |
| `skills.nacosRemote.skills.<名字>` | 注册中心里的技能（`description`、`version`、`files`）；`files` 为空 = 拉取失败，没有 `version` = 全量同步跳过 |
| `skills.versionCache` | 全量同步的版本缓存 |

不靠开关的固定规则：模型探测按 token 前缀（`sk-bad*` 认证失败、`sk-timeout*` 超时）与主机名（含 `unreachable` 连接失败）出结果；连接测试对没登记行为的 URL 按主机名关键字（`unreachable` / `timeout` / `unauthorized`），其余握手成功。其它相关开关：`POST /__mock/deployment {controllerHealthy:false}`（#3–#9 回 502；MCP 登记表、技能、存储不受影响）、`{authMode:'stateless'}`（`/storage/*` 与 `/skills/nacos*` 回 501）。

## 5. 与源 / 盘点的出入，以及自定的简化

### 5.1 照搬源的怪行为（不是 bug）

- 源 middleware 的公开前缀是 `startsWith('/api/agentteams/mode')`，于是 `/models/probe` 与 `/model-access-tables` **未登录也能访问**，无状态部署下也不会 501。守卫在 `src/http/guards.ts`（非本切片），这里只是如实记录并有测试。
- `POST /storage/buckets` 先解析 JSON 再过等级门：只读账号发非法 JSON 得到 400 而不是 403。
- `POST /storage/buckets/:bucket/bulk-delete` 的非法 JSON 落到兜底分支 → 502；桶不存在时整体 200、逐个键失败。
- 对象删除不查存在性，键不存在也 200；`POST /mcps` 同名直接覆盖、`DELETE /mcps/:name` 重复删仍 200。
- 对象列表的 `lastModified` 是 `String(Date)` 格式而非 ISO；mock 固定按 UTC 渲染，不随机器时区变。
- `POST /skills/nacos/sync` 连不上注册中心仍回 200，失败只体现在 `lastSyncStatus:'error'`；配置里没有 `lastSyncAt`（首次同步）时 `totalNacos` 恒为 0。
- `/storage/upload` 不做敏感文件检查；下载、预签名对敏感文件统一 404；列表隐藏敏感文件但统计把它们算在内。

### 5.2 自定的简化

- 预签名 URL 指向 `/api/mock-storage/presigned/:token`（盘点里写的是 `/__mock/presigned/...`；放在 `/__mock` 之外是为了走业务路由的日志与故障注入）。
- `storage.configured` 一个开关合并了源的两种未配置（没有桶名 → MCP / 技能 503；没有 endpoint → 存储 502、保存 Nacos 配置 500）。
- Nacos 拉取失败的错误信息只保留 `诊断: {"mode":…}`，源里是一整段含 URL 的诊断 JSON。
- 对象列表的顺序固定为「先文件后目录、各自字典序」；MinIO 流式返回的真实顺序未还原。
- 技能详情 / 删除 / 覆盖上传按源的非递归逻辑处理文件，子目录里的旧文件会留在桶里（与源一致，但未在真实环境核对）。
- 连接测试握手成功时的协议版本固定 `2025-03-26`（可用端点的 `protocolVersion` 改）。
- `POST /skills` 的等级门在 multipart 检查之前。
- 没有模拟大文件、分片上传、Range 下载；ZIP 用 fflate 生成，条目的 mtime 取对象的 `lastModified`（没有则取 mock 时钟），同一状态下逐字节一致；压缩字节不保证与源逐字节相同。（早先没传 mtime，fflate 缺省取 `Date.now()`、DOS 时间 2 秒一格，两次打包跨格就不相等——`b5a-skills` 那条偶发失败的根因。）

## 6. 未定项

- **consumer 接口的上游契约没有源码可对**（Controller 侧）：创建 201 + `api_key`、删除 204 空体、绑定 200、409 / 404 的 `{message}` 体、`consumer_id = c-<name>` 都是按盘点描述和前端用法定的假设。
- `GET /gateway/ai-routes` 的 403 体 `{message:'forbidden: insufficient permission'}` 是假设；前端只看状态码。
- 别的域往桶里写对象都走 `src/state/slices/assets/object-store.ts` 的 `putObject` / `getObject` / `listKeys`：Worker / Team 文件面（B4d）直接读写主桶，种子对象启动时就在桶里； `POST /packages` 写的 `agents/global/skills/<name>/**`（带 `.agentteams-custom` 标记）会出现在技能中心列表里（`source: 'custom'`）；Worker 自己名下的技能不出现。这些联动在 `test/integration-bucket.test.ts` 里验证。
