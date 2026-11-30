# B4d：Worker 运行面（盘点 03 §5、§6 部分、§9.1）

channels / chats / checkpoints / mcp / approval / workspace-files / MinIO 文件 / skills / plugins / gateway-probe，以及 Team 的 files / modules 和全局技能包上传，共 36 条 route+method。以下路径都在 `/api/agentteams` 之下；路由名统一前缀 `workerRuntime.`。

- 状态：`src/state/slices/worker-runtime.ts` + `worker-runtime/{types,fixtures,store,png}.ts`
- 路由：`src/routes/resources/worker-runtime.ts` + `worker-runtime/{shared,channels,sessions,approval,workspace-files,object-files,skill-package,skills,plugins}.ts`
- 测试：`test/b4d-*.test.ts`（8 个文件 111 条）；跨域联动在 `test/integration-*.test.ts`，跑法 `pnpm exec vitest run test/b4d-`

## 1. 端点

「代理」= 源走 `proxyToAgentTeams`（应答带代理固定头，写方法记审计）；「本地」= BFF 自己处理（不记审计）。

| 方法 路径 | 路由名 | 类型 | 写权限 | 测试文件 |
| --- | --- | --- | --- | --- |
| GET `/workers/:name/channels` | `channels.list` | 代理 | - | b4d-channels |
| GET `/workers/:name/channels/types` | `channels.types` | 代理 | - | b4d-channels |
| GET `/workers/:name/channels/schemas` | `channels.schemas` | 代理 | - | b4d-channels |
| GET `/workers/:name/channels/:ch` | `channels.get` | 代理 | - | b4d-channels |
| PUT `/workers/:name/channels/:ch` | `channels.update` | 代理+审计 | update | b4d-channels |
| POST `/workers/:name/channels/:ch/conflict-check` | `channels.conflictCheck` | 代理+审计 | update | b4d-channels |
| POST `/workers/:name/channels/:ch/restart` | `channels.restart` | 代理+审计 | update | b4d-channels |
| GET `/workers/:name/channels/:ch/health` | `channels.health` | 代理 | - | b4d-channels |
| GET `/workers/:name/channels/:ch/qrcode` | `channels.qrcode` | 代理 | - | b4d-channels |
| GET `/workers/:name/channels/:ch/qrcode/status` | `channels.qrcodeStatus` | 代理 | - | b4d-channels |
| GET `/workers/:name/chats` | `chats.list` | 代理 | - | b4d-sessions |
| GET `/workers/:name/chats/:chatId` | `chats.get` | 代理 | - | b4d-sessions |
| GET `/workers/:name/chats/:chatId/status` | `chats.status` | 代理 | - | b4d-sessions |
| GET `/workers/:name/checkpoints/status` | `checkpoints.status` | 代理 | - | b4d-sessions |
| GET `/workers/:name/checkpoints/graph` | `checkpoints.graph` | 代理 | - | b4d-sessions |
| GET `/workers/:name/mcp` | `mcp.list` | 本地拼装 | - | b4d-sessions |
| GET `/workers/:name/approval` | `approval.get` | 本地 | - | b4d-approval |
| PUT `/workers/:name/approval` | `approval.update` | 本地+审计 | Controller 判 | b4d-approval |
| GET `/workers/:name/workspace-files/tree` | `workspaceFiles.tree` | 本地（Docker） | - | b4d-workspace |
| GET `/workers/:name/workspace-files/file-content` | `workspaceFiles.content` | 本地（Docker） | - | b4d-workspace |
| GET `/workers/:name/workspace-files/file-metadata` | `workspaceFiles.metadata` | 本地（Docker） | - | b4d-workspace |
| PUT `/workers/:name/workspace-files/file-content` | `workspaceFiles.write` | 本地 | update | b4d-workspace |
| GET `/workers/:name/files` | `files.list` | 本地（MinIO） | - | b4d-files |
| GET `/workers/:name/files/download` | `files.download` | 本地（MinIO） | - | b4d-files |
| POST `/workers/:name/files/upload` | `files.upload` | 本地（MinIO） | update | b4d-files |
| GET `/workers/:name/skills` | `skills.list` | 本地（MinIO） | - | b4d-skills |
| POST `/workers/:name/skills` | `skills.upload` | 本地（MinIO） | update | b4d-skills |
| GET `/workers/:name/plugins` | `plugins.list` | 代理 | - | b4d-plugins |
| POST `/workers/:name/plugins/install` | `plugins.install` | 代理+审计 | update | b4d-plugins |
| POST `/workers/:name/gateway-probe` | `gatewayProbe.run` | 代理+审计 | 仅等级 update | b4d-plugins |
| GET `/teams/:name/files` | `teamFiles.list` | 本地（MinIO） | - | b4d-files |
| GET `/teams/:name/files/download` | `teamFiles.download` | 本地（MinIO） | - | b4d-files |
| POST `/teams/:name/files/upload` | `teamFiles.upload` | 本地（MinIO） | update(team) | b4d-files |
| GET `/teams/:name/modules` | `teamModules.list` | 代理 | - | b4d-plugins |
| POST `/teams/:name/modules/:module/install` | `teamModules.install` | 代理+审计 | update(team) | b4d-plugins |
| POST `/packages` | `packages.upload` | 本地（MinIO） | 仅等级 create | b4d-skills |

另有兜底路由承接源里「一条通配路由 + 白名单」的行为：`channels.unsupported*`（400 `不支持的端点` / `非法路径段`）、 `checkpoints.unsupported`、`workspaceFiles.unsupportedGet|Put`（400 `不支持的子路径：<x>` / `仅 file-content 支持写入`）。路由齐全、无 501、未登录 401、生命周期、空种子在 `b4d-cross.test.ts`。

各组的校验顺序按源逐条照搬（都有测试）：

- channels：名称 → 路径段 → 端点白名单 → 等级门 → 上游。本地 400 结束的写请求不记审计。
- workspace PUT：名称 → 子路径 → 路径 → 等级门 → body → 1MB → Controller。
- worker 文件上传：**等级门先于名称校验**；team 文件上传：名称先于等级门。
- worker 技能上传：名称 → 等级门 → multipart → MinIO → 包校验。
- approval PUT：名称 → JSON → 级别枚举（都是本地 400，不记审计）→ Controller。

## 2. 「存了真的生效」的几条主线

- **频道**：PUT 整对象替换（剥掉 `isBuiltin`），单读与列表立即读到新值，密钥原文不打码（源如此）；保存 / 重启会清掉预置的不健康状态。conflict-check 真的去比别的 qwenpaw Worker 的同名频道。
- **扫码**：取码给 `poll_token`（`qr-<n>` 递增）与一张真 PNG 的 base64；轮询先回若干次 `waiting` 再回终态。
- **审批级别**：PUT 后 GET 读回；L1 写被拒、L2 不能设 `OFF`、L3 全部。
- **工作区**：PUT 返回新 etag（`e<n>`），之后 content / metadata / tree 都是新内容、新大小、新时间；`If-Match` 过期 409。
- **MinIO 文件**：上传的字节原样存取（sha256 一致），列表立即可见，`Content-Type` 取上传时的类型， `Content-Disposition: attachment; filename="<encodeURIComponent(文件名)>"`。文件名里的中文、空格、`#`、`%`、`+` 原样进 key，只有 `<>:"/\|?*` 换成 `_`。
- **技能**：zip 用与源相同的 fflate 解包、相同的校验文案；解出的文件落到 `agents/{worker}/skills/<技能>/`（`POST /packages` 落到 `agents/global/skills/<技能>/` 并写 `.agentteams-custom` 标记），技能列表立即多出一项。
- **插件 / 模块**：Worker 装插件后 `GET plugins` 读回（版本变化时带 `previous_version`）；Team 的模块视图不单独存，每次由成员的插件清单现算，所以任何一侧的安装都立即反映到另一侧。
- **生命周期**：`worker.deleted` 丢掉该 Worker 的运行面记录、扫码会话、开关项，以及主桶里 `{name}/`、`agents/{name}/` 下的对象； `team.deleted` 丢掉 `teams/{name}/` 下的对象；`worker.runtime-changed` 丢掉旧 runtime 的运行面记录（配置面那边同样重来）。回调每次现取 `ctx.state`，reset 之后仍然有效。
- **「没在运行」跟主表走**：Worker 的 phase 不是 Running / Ready / Active 时，会话为空、检查点 / 插件安装 / 网关探测 502、工作区写 503；sleep / wake / restart 之后立刻跟上。
- **技能上传后的重启**是真的：不带 `?restart=false` 时走与 `POST /workers/:name/restart` 相同的编排，Worker 的 phase 跟着变，每一步各记一条代理审计。

## 3. 种子

Worker / Team 是否存在、runtime、成员关系只看 `resource-lookup`（主表归 B4a）。本切片按 Worker 名存记录； **没预置的 Worker 第一次被访问时按 runtime 懒创建缺省记录**（确定性，时间基准是启动时刻）。

| Worker | runtime | 预置内容 |
| --- | --- | --- |
| alpha-lead | qwenpaw | 5 个频道（console / matrix / dingtalk 为内置；qq 预置不健康）；会话 `c1`（running，挂在 Leader 私聊房间上）与子会话 `sub-7f3a`；3 个检查点；自注册 MCP `github-mcp`、`teamharness`；5 个插件（含一个未加载）；工作区 `MEMORY.md`、`agent.json`、`notes.txt`、`memory/{a,b}.md`、`digest/…`；审批 `AUTO` |
| coder | openclaw | 工作区 `MEMORY.md`（`# QA 记忆`）；无频道 / 会话 / 插件端点 |
| reviewer | copaw | 3 个插件（`inconsistent-mod` 与 alpha-lead 版本不同，供 Team 模块页出现「不一致」） |
| 其它 qwenpaw | - | 5 个频道的空白缺省、无会话、空检查点、空 MCP、空插件清单、审批 `AUTO`、工作区只有 `MEMORY.md` |
| 其它 runtime | - | 只有工作区 `MEMORY.md`；频道 / 会话 / 检查点 404，MCP 400，审批「端点未上线」，插件 404 |

对象（启动时就在平台域 B5a 的主桶 `agentteams-fs` 里，桶浏览器看到的是同一份）： `alpha-lead/{AGENTS.md,SOUL.md,logs/…,output/report.html,output/diagram.png}`、`coder/AGENTS.md`、 `agents/alpha-lead/skills/web-search/{SKILL.md,run.sh}`、`teams/alpha/{readme.md,shared/plan.md,shared/tasks/t-1001/spec.md}`。

`seed: 'empty'`：没有预置记录与对象；懒创建与上传照常可用。

## 4. 开关（`PATCH /__mock/state/workerRuntime`，深合并）

| 路径 | 缺省 | 作用 |
| --- | --- | --- |
| `toggles.minioConfigured` | `true` | `false`：files / skills / packages 回 503 `MinIO 未配置`（平台域的 `assets.storage.configured=false` 同样生效） |
| `toggles.qrWaitingPolls` | `2` | 扫码前几次轮询回 `waiting` |
| `toggles.qrOutcome` | `success` | 终态：`success` / `fail` / `expired` |
| `toggles.qrCredentials` | `{app_id:'newid'}` | 扫码成功给出的凭据 |
| `toggles.skillRestartOk` | `true` | `false`：技能上传后不重启 Worker、不记审计，note 变成「最长约 5 分钟内自动发现」 |
| `offline.<worker>` | 无 | 显式覆盖，优先于主表 phase：`true` 强制没在运行（会话为空、检查点 / 插件安装 / 探测 502、工作区写 503），`false` 强制在运行；不设 = 跟 phase 走 |
| `probeFailures.<worker>` | 无 | 非空：gateway-probe 回 502 `probe failed: <原因>` |
| `workers.<w>.approval.mode` | `ok` | `conflict`（PUT 409）/ `endpoint-missing`（GET 403 提示、PUT 404） |
| `workers.<w>.approval.verifiedNull` | `false` | PUT 成功但 `verified: null` |
| `workers.<w>.workspace.state` | `ready` | `missing`（容器不存在）/ `starting`（工作区未就绪） |
| `workers.<w>.workspace.writeMode` | `ok` | `conflict`（409）/ `unsupported`（旧 Controller，404） |
| `workers.<w>.channels.healthOverride.<ch>` | - | 指定某频道的 health 应答 |
| `workers.<w>.plugins` / `.chats` / `.mcp` / `.workspace.files` … | - | 直接改数据 |
| `objects.<key>` | - | 追加对象 `{base64, contentType, lastModified}`；PATCH 当场并入主桶（读回来的 `objects` 恒为空） |

Controller 整体不可达用公共开关 `POST /__mock/deployment {controllerHealthy:false}`。

## 5. 与源 / 盘点的出入和简化

1. **对象就在 B5a 的主桶里**：本切片的种子对象由 B5a 的桶种子在启动时直接带上（`assets/seed.ts` 合并 `seedObjectList()`），文件 / 技能路由读写的也是同一个桶，所以桶浏览器、技能中心与 Worker / Team 文件区互相可见（`test/integration-bucket.test.ts`）。
2. **「没在运行」跟主表 phase 走**（自定的推导：phase 不属于 Running / Ready / Active 即没在运行），`offline.<worker>` 只是覆盖项；频道面不受影响。工作区的读不看 phase（源走 Docker 读，容器在不在由 `workspace.state` 决定），写在没运行时回 503。
3. **审批**：非 qwenpaw 一律按「审批端点未上线」处理。源的审批没有 BFF 等级门，L1 的 403 是模拟的 Controller 返回的。Controller 不可达时源仍会记一条审计（upstream 502），mock 同样记（审批 PUT 是源里唯一「连不上也记」的路由；本地校验 400 不记）。只模拟了 Controller 这一侧的审计，Docker 面（源另有一条直连容器的写）没有模拟。
4. **worker 文件下载**：key 不在 `{name}/` 下回 400 `非法 Worker 文件路径`（按源；`agents/{name}/…` 会先去掉 `agents/`）。上传应答的 `name` 是原始文件名（按源；盘点写的是「净化后」）。`lastModified` 是 `String(Date)` 形式（源就是 `String(obj.lastModified)`），mock 固定按 UTC 输出，不随进程时区变。
5. **team 文件上传没有敏感路径检查**（按源）：能传 `credentials.yaml`，但列表过滤、下载 404。
6. **上传大小**：技能包 64MB 上限按源；worker / team 文件源里没有上限，mock 也不设。
7. **自拟的上游错误体**（源只透传，盘点没给原文）：频道 `Channel not found: <ch>`、`QR code login is not supported for channel: <ch>`、`token is required`、 `request body is required`；MCP 非 qwenpaw 的 400；工作区写的 `{message}` 系列；插件 / 模块安装与探测的 `module|version is required`、 `kind must be "model" or "mcp"`、`plugins endpoint not available (runtime <rt>)`、`worker not running`。状态码按盘点，文案是合理推断。
8. **频道冲突判定**是简化规则：同名频道在另一个 qwenpaw Worker 上已启用，且以 `_id` / `token` 结尾的字段值相同。
9. **模块名 ↔ 插件 id**：只内置两条映射（`agentteams-matrix` ↔ `agentteams-matrix-channel`、`qwenpaw-qwencode-bridge` ↔ `qwen-code-bridge`），其余同名。Team 批量安装的应答是 `{updated, target_version, failed?}`，`failed` 为「Worker 名 → 原因」。
10. **工作区**：`If-Match` 只在显式带头时校验（不带时源会先读一次再写，等价于不冲突）；GET 的 `etag` 恒为空串（源的 Docker 读路径不产生 etag）。只有文本文件，没有分页（`has_more` 恒 `false`）。

## 6. 未确定 / 未实现

- gateway-probe 的「MCP server 不存在」分支：`kind=mcp` 且 `server` 既不在 Worker spec 的 `mcpServers` 里、也不在它自注册的 MCP 里时，回 200 `{success:false, message:'mcp server <server> not found'}`。应答形状是自定的（Controller 侧没有源码）；前端只看 `ok && success`。
- gateway-probe 记一条代理审计：源 `proxy-helper.ts` 的免审计名单按子串匹配 `/probe`，而这条路径是 `/gateway-probe`（`-probe` 前面不是斜杠，匹配不上），所以源是记的。Manager 的 gateway-probe 同理（`test/integration-audit.test.ts`）。
- 审计条目的 `entity_type` / `action` 由公共管线从路径推出（如 `worker:alpha-lead:qq`），未与真实 Controller 的审计字段逐项核对。
- 扫码二维码是一张固定花纹的小 PNG（每个 token 不同），不是可扫的真二维码。
- 上面第 7 条的错误文案待拿到真实 Controller / qwenpaw 的应答后替换。
