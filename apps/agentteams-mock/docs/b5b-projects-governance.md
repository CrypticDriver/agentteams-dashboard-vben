# B5b：项目与任务、编码执行记录、审计 / 回放、Tracing / 可观测、日志诊断、语音（盘点 04 E–J 组，#40–#76）

37 条 route+method，路径都在 `/api/agentteams` 之下；另含全局的审计管线。

- 状态：`src/state/slices/projects.ts` + `projects/{types,seed}.ts`（E、F 组）；`src/state/slices/governance.ts` + `governance/{types,seed,audit,matrix-export}.ts`（G–J 组与审计）
- 路由：`src/routes/platform/projects-governance.ts` + `projects-governance/{shared,project-views,projects,project-meta,coding-runs,audit,replay,matrix-collect,tracing,diagnostics,speech}.ts`
- 测试：`test/b5b-*.test.ts`（8 个文件 194 条），跑法 `pnpm exec vitest run test/b5b-`

## 1. 端点

权限列：`-` 只要登录；`L3 <action>/<resourceType>` 是等级门（1、2 级得到源的 `权限等级 <n> 不允许 …` 403 体，并留一条 `rbac.deny.<action>` 审计）；其余写明的是路由自己的判定。

| # | 方法 路径 | 路由名 | 权限 | 测试文件 |
| --- | --- | --- | --- | --- |
| 40 | GET `/projects` | `projects.list` | - | b5b-projects |
| 41 | GET `/projects/:id/workflow` | `projects.workflow` | - | b5b-projects |
| 42 | GET `/projects/:id/attention` | `projects.attention` | - | b5b-projects |
| 43 | GET `/projects/:id/events` | `projects.events` | - | b5b-projects |
| 44 | GET `/projects/:id/history` | `projects.history.list` | - | b5b-projects |
| 45 | GET `/projects/:id/history/:ts` | `projects.history.get` | - | b5b-projects |
| 46 | GET `/projects/:id/meta` | `projects.meta.get` | - | b5b-meta-coding-runs |
| 47 | PUT `/projects/:id/meta` | `projects.meta.put` | 见 §5.1 | b5b-meta-coding-runs |
| 48 | POST `/projects/:id/pause` | `projects.pause` | L3 update/`project` | b5b-projects |
| 49 | POST `/projects/:id/resume` | `projects.resume` | L3 update/`project` | b5b-projects |
| 50 | POST `/projects/:id/replan` | `projects.replan` | L3 update/`project` | b5b-projects |
| 51 | POST `/projects/:id/tasks/:taskId/cancel` | `projects.tasks.cancel` | L3 update/`project.task` | b5b-projects |
| 52 | GET `/projects/:id/tasks/:taskId/artifact` | `projects.tasks.artifact` | - | b5b-projects |
| 53 | GET `/projects/:id/signal-events` | `projects.signal-events` | - | b5b-projects |
| 54 | GET `/projects/:id/spawns` | `projects.spawns.list` | - | b5b-projects |
| 55 | GET `/projects/:id/spawns/:sessionId/messages` | `projects.spawns.messages` | - | b5b-projects |
| 56 | GET `/tasks/:id/meta` | `tasks.meta.get` | - | b5b-meta-coding-runs |
| 57 | PUT `/tasks/:id/meta` | `tasks.meta.put` | 见 §5.1 | b5b-meta-coding-runs |
| 58 | GET `/coding-runs` | `coding-runs.list` | - | b5b-meta-coding-runs |
| 59 | GET `/coding-runs/:taskID/runs/:run` | `coding-runs.get` | - | b5b-meta-coding-runs |
| 60 | POST `/hitl/audit` | `hitl.audit` | -（不看等级） | b5b-audit |
| 61 | GET `/audit` | `audit.list` | 等级 ≥2；L2 只见自己 / 自己团队 | b5b-audit |
| 62 | POST `/audit` | `audit.append` | L3 manage/`audit` | b5b-audit |
| 63 | POST `/replay/export` | `replay.export` | - + Matrix Bearer | b5b-replay |
| 64 | GET `/replay/export` | `replay.get` | `?room=` 等级 ≥2；`?id=` 不看等级 | b5b-replay |
| 65 | GET `/traces` | `traces.list` | -（按团队收窄范围） | b5b-tracing |
| 66 | GET `/traces/:traceId` | `traces.get` | 同上；深链仅 L3 | b5b-tracing |
| 67 | GET `/observability` | `observability.get` | 仅 L3（GET 也拦） | b5b-tracing |
| 68 | PUT `/observability` | `observability.put` | 仅 L3 | b5b-tracing |
| 69 | POST `/observability` | `observability.action` | 仅 L3 | b5b-tracing |
| 70 | GET `/logs/:component` | `logs.get` | L3 manage/`container-log` | b5b-diagnostics |
| 71 | POST `/debug-log` | `debug-log.collect` | L3 manage/`debug-log` | b5b-diagnostics |
| 72 | POST `/wen-tian/logs` | `wen-tian.logs` | L3 manage/`wen-tian` | b5b-diagnostics |
| 73 | GET `/speech` | `speech.status` | - | b5b-speech |
| 74 | POST `/speech` | `speech.transcribe` | 等级 ≥2 | b5b-speech |
| 75 | GET `/speech/config` | `speech.config.get` | 仅 L3 | b5b-speech |
| 76 | PUT `/speech/config` | `speech.config.put` | 仅 L3 | b5b-speech |

审计管线本身的测试在 `b5b-audit-pipeline`（用测试里临时注册的路由，不依赖别人的路由）。

无状态部署（`authMode: 'stateless'`）下 #70–#72 由守卫统一回 501 `STATIC_MODE_UNAVAILABLE` / `capability: 'logs'`。

## 2. 种子

时间都相对启动时刻平移（盘点里的「现在」2026-11-30T02:00Z 对齐到 `bootMs`），先后次序与间隔不变；`seed: 'empty'` 下全部集合为空、配置回缺省。

**projects**

- 项目 4 个：`proj-login`（active / dag / alpha，与 Matrix 夹具 `!proj-login` 对应）、`scifi-drama-20260825`（paused / loop / beta）、`quick-20261115-080000`（completed / quick / alpha）、`proj-20261129-090000`（planning / alpha）。
- 产物 15 份；`proj-login` 待关注 4 条、信号事件 3 条、快照 2 份、子会话树 2 个 Worker（会话 `sub-root` / `sub-child` / `sub-qa` 有消息）；`scifi-drama` 信号 1 条、快照 1 份。
- 项目 meta 4 份；任务 meta 3 份：`alpha/t2`、`alpha/t-shared`、`beta/t-shared`（后两份用来测 409 `ambiguous_task`）。
- 编码执行记录 5 条：`t2` ×3（其中 `run-20261120-070000.log` 是只有三字段的旧形状）、`t4`、`t5`。

**governance**

- 本地审计 12 条 `audit-seed-0000..0011`（盘点写 10 条，多出的两条是 operator 的代理审计，用来测 L2 的 self 范围）；admin 见 12 条、operator 见 `0008` / `0009`、viewer 403。运行期 id 从 `audit-000001` 起。
- Controller 审计 4 条（`audit.controller: 'ok'` 时才返回）；缺省 `unsupported`（回落本地并带 note）。
- 回放包 1 份：`9f2c4a7e1b3d5f60718293a4b5c6d7e8`，房间 `!alpha-lead-dm`，9 条消息，附该房间 5 条 HITL 审计。
- 可观测配置：langfuse、`revision: "7"`、`projectId: "p-1"`、secretKey 已配、collectorHeaders 为空串；trace 4 条 `tr-0001..0004`（alpha ×3、beta ×1），其中 `tr-0001` / `tr-0003` 的模型调用带 `costDetails`（详情页显示金额），`tr-0002` 不带（显示「未计价」）。`tr-0001` 的 `agentteams.upstream.trace_id` 指向一条不存在的 trace。
- 日志：controller 3 行、manager 1、matrix 1、minio 1、higress 2；诊断容器 `agentteams-controller` / `agentteams-manager` / `coder`。
- 语音：默认百炼地址与 `qwen3-asr-flash`，未配 Key（#73 为 false，#74 为 503）。

## 3. 审计

### 3.1 显式追加（给其他切片的路由用）

```ts
import { actorOf, appendAudit } from '../../state/slices/governance';

appendAudit(ctx.state, ctx.clock.now(), {
  ...actorOf(ctx.identity(c)),
  entity_type: 'worker', // human | manager | system | team | worker
  entity_name: 'coder',
  action: 'credential.rotate',
  details: '…', // 可选
  severity: 'warning', // 可选，缺省 info
});
```

同文件还导出 `listAudit(state, { actor, entityType, from, to, limit })`（新 → 旧，缺省 100 条）、`auditForRoom`、`recordProxyAudit` 与类型。

### 3.2 代理写请求自动审计

注册时带 `{ audit: 'proxy' }`，管线在拿到响应后记一条（等价源的 `auditProxiedMutation`）：

- 只记 POST / PUT / PATCH / DELETE；上游任何状态码都记，`<400` 为 info，否则 warning；`details` 为 `<METHOD> <上游路径> → upstream <status>`。
- 上游路径缺省是把 `/api/agentteams/` 换成 `/api/v1/`（不带查询串）。实体段 `workers|teams|managers|humans` 决定 `entity_type`，否则 `system`；实体段后只有名字时 action 按方法取 `create|update|delete`，多于一段取末段；没有名字时 `entity_name` 是整条路径。
- 不记：路径含 `/probe`、`/presign`、`/test`、`/ensure-ai`、`/login`、`/status`；没有身份；被等级权限拒绝；Controller 不可达（没有上游响应）；故障注入直接回了状态码。
- `import { proxyAuditPath } from '../../http/registrar'`：`proxyAuditPath(c, '<实际上游路径>')` 改写记录的路径（源里路径不同或带查询串时）；`proxyAuditPath(c, null)` 声明这次请求在 BFF 本地就结束了（校验 400 等），不记。**带标记的路由凡是有「BFF 本地返回」的分支都要调后者**，否则会多记一条。
- 路由抛 `HttpError` 时按其状态码记。

### 3.3 权限拒绝

`ctx.rbac.levelOnly` 与 `serverSide` 拒绝时各追加一条 `rbac.deny.<action>`（warning；前者 `entity_type: 'system'`，后者 `worker` / `team`，`details` 是拒绝原因），并给请求打标记，管线据此不再记代理审计。403 体不变。

## 4. 开关

`PATCH /__mock/state/projects`

| 键 | 作用 |
| --- | --- |
| `config.api` | `ok` / `not-deployed`（旧 Controller：404 纯文本，#40 走降级体）/ `error`（500） |
| `config.metaUnsupported` | 四条 meta 路由统一 405 |
| `config.metaWriteMinLevel` | meta 写入最低等级，缺省 2；0 = 不设门槛（见 §5.1） |
| `config.signalPageCap` | #53 每页上限，0 = 只按 `limit` |
| `config.extraListRows` | 追加到 #40 上游列表的原始行（测按 `project_id` 去重合并） |

`PATCH /__mock/state/governance`

| 键 | 作用 |
| --- | --- |
| `audit.controller` | #61 上游：`unsupported`（缺省）/ `ok` / `unparseable` / `error`（→ 502） |
| `audit.controllerEvents` | `ok` 时返回的原始事件（数组整体替换） |
| `observability.offlineWorkers` | #69 apply 时这些 Worker **强制**报「未运行」；缺省按主表 phase 判断（不属于 Running / Ready / Active 即未运行） |
| `observability.projectName` | #69 test 成功时回的项目名；回的 `projectId` 依次取草稿、已保存配置、兜底 `p-mock`（兜底值是自定的） |
| `logs.<component>` | #70 各组件的日志行 |
| `diagnostics.containers` / `containerLog` | #71 / #72 的容器名单与日志原文 |
| `diagnostics.llmConfigured` | false → #72 在 summary 后发 error 事件 |
| `diagnostics.defaultModel` / `answer` / `summary` / `chunkIntervalMs` | #72 的模型名、回答全文、文件计数、chunk 间隔（缺省 20 ms） |
| `speech.apiKey` | 非空 = 已配置付费识别（也可经 #76 保存） |
| `speech.failure` | `rate-limit` 429 / `upstream` 502 / `timeout` 504 / `empty` 422 / `null` |
| `speech.fixedTranscript` | #74 返回的文本；空白 → 422 |

其他：`PATCH /__mock/state/system { controller: { healthy: false } }` 让代理类路由回 502（#61 回落本地、#71 / #72 改为在 Notes 里说明）。

写在请求里的 mock 规则：#69 test 的地址含 `invalid` → 连接失败；#72 的 `symptom` 含 `__error__` → 模型网关 500；Matrix homeserver 为 `http://down` → `fetch failed`。

## 5. 偏差与简化

### 5.1 与源 / 盘点不一致

- **meta 写入的等级门（#47 / #57）**：源 BFF 原样转发、不看等级；盘点建议 L1 → 403。mock 缺省按盘点（`metaWriteMinLevel: 2`，回上游形状的 403 `{message:'forbidden'}`），置 0 即源行为。
- **trace 范围**：不要求 `worker-turn` 标签（种子 `tr-0004` 没有，而盘点要求管理员能看到它），也不校验 trace id 是十六进制。
- **审计种子 12 条**，盘点 10 条（见 §2）。
- **#67–#69 没用 `{ audit: 'proxy' }`**，而是在路由里直接调 `recordProxyAudit`，为了保住源的先后顺序（先代理审计，后显式审计）。
- **#70 `tail` 不是数字**：源会把 NaN 透给 Docker API，mock 当作没传（500 行）。

### 5.2 自己做的简化

- 回放 id：源是 16 字节随机数，mock 用计数器的 md5（同一串操作得到同一个 id，reset 后归零）。
- #71：每个容器一份状态 JSON + 同一段日志原文；除 Controller 外每个容器一份 6 条事件的会话文件；ZIP 的 mtime 取时钟，同状态下逐字节一致。脱敏规则照搬源 `debug-log/redact.ts`。
- #72：文件数与字节数是开关里的固定值，不是真打包算出来的；chunk 按 30 个码点切。
- #74：不解析音频内容，只做与源相同的 WAV 头校验，文本取 `fixedTranscript`。
- #61 Controller 数据面只模拟了四种表现（见 §4），不模拟分页。
- 可观测 apply 只记「Worker → revision」，不影响 Worker 运行态；Worker 是否在运行取主表 phase（`offlineWorkers` 可强制）；`worker.deleted` 事件会清掉对应记录并把它从 `offlineWorkers` 里摘掉。
- #43 事件流按**旧 → 新**排（第 1 页是最早的事件，新事件追加在末尾）：依据是前端 lib 的注释 `oldest first (page 1 = the beginning)`，上游没有源码可对。
- #41 `values.task_count` 的键是归一化后的节点状态（与 `nodes[].status` 同一套），依据同样是前端类型注释。
- #65 `?options=resources` 的团队 `label` 取 `teamName || name`（源 `lib/tracing-access.ts`）。
- 删除 Team 不动它名下的项目、任务看板与 trace。

## 6. 未确定 / 未验证

- 「没有身份」的三个分支保留了源的代码但 HTTP 上到不了，没有测试：#60 取 `body.actor`、#62 的 403「无身份头，禁止写入审计」、#63 的 401。原因：匿名请求先被守卫 401；`authDisabled` 部署下身份恒为 `local-admin`（等级 3）。
- #61 等级 2 且不属于任何团队的 note 只经「Controller 不可达」这条路径测到（种子里没有无团队的 L2 账号）。
- #72 客户端中途断开后的清理只测了 `reset` 关流，没有测真实 socket 断开。
- 盘点 04 §5.2 里 E–H 组的上游未确定项没有新的依据，mock 里定的口径：
  - 代理自动审计的路径带转发的查询串（#48–#51）；
  - 保存项目 meta 后 `title` 反映到 #40 列表与 #41 workflow，`status` 不反映；
  - 回放包 `files` 的 key 形如 `matrix-messages/_alpha-lead-dm_agentteams.local.jsonl`（房间 id 里的 `!`、`:` 换成 `_`）；
  - 其余（各词表、`agentloop` 后端的测试返回、Controller 是否按团队过滤 #40）按盘点种子里出现的取值处理；#40 不按调用者团队过滤，只认 `?team=`。
