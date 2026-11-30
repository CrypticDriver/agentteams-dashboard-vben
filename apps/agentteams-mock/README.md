# @vben/agentteams-mock

AgentTeams Dashboard v1.4.1 的 BFF HTTP 契约的**有状态模拟服务**（hono + @hono/node-server，纯内存）。新前端（Vue 3 / Vben 5）继续按原 Next.js BFF 的契约发请求，开发与验收时把请求打到这个服务即可，不需要 Controller / Matrix / Higress / MinIO / Nacos。

这份 README 写给**拿它跑前端和做验收的人**：怎么起、用什么账号、里面有什么数据、怎么造场景、哪些行为和原版不一样、哪些事情它不保证。要往里加路由的人看 [CONTRIBUTING-ROUTES.md](./CONTRIBUTING-ROUTES.md)。

- 契约的最终依据是源工程 `ref/dashboard/src/app/api/**`；盘点文档（`agentteams-docs/inventory/0{1..6}-*.md`）与源冲突时以源为准，冲突点记在 8.1。
- 已实现：登录 / 会话 / setup、Matrix、dashboard / higress / self-update / dashboard-build、资源域（workers / teams / humans / managers 及其配置面、运行面）、平台域（models / gateway / MCP / skills / storage / projects / tasks / coding-runs / audit / replay / tracing / 日志诊断 / speech），外加 `/__mock/*` 控制面。共 244 条业务路由，清单见第 6 节。
- 各域的细节（逐端点的行为、种子明细、开关全表、偏差）在 `docs/` 下的六份域文档里，本文只收要点，索引见第 12 节。
- **它是按源码和盘点文档写出来的模拟，不是真实后端的录制回放。** Controller、千锻（millforge）connector、真实 homeserver 的行为没有源码可对的地方是自定的，见 8.2；不保证的事集中写在第 9 节，验收前请先读那一节。

---

## 1. 启动

```bash
pnpm -C apps/agentteams-mock start       # tsx src/server.ts
pnpm -C apps/agentteams-mock dev         # tsx watch src/server.ts（改代码自动重启，内存状态随之重置）
pnpm -C apps/agentteams-mock typecheck   # tsc --noEmit
pnpm -C apps/agentteams-mock test        # vitest run
```

启动后输出：

```
[agentteams-mock] listening on http://127.0.0.1:8787
[agentteams-mock] 244 routes, base path "", clock real, auto-reply on
[agentteams-mock] control plane: http://127.0.0.1:8787/__mock
```

| 环境变量 | 缺省 | 说明 |
| --- | --- | --- |
| `AT_MOCK_HOST` | `127.0.0.1` | 监听地址 |
| `AT_MOCK_PORT` | `8787` | 监听端口（非法值直接报错退出） |
| `AT_MOCK_BASE_PATH` | 空 | 等价源工程的 `NEXT_PUBLIC_BASE_PATH`，如 `/dashboard`。设了之后 `/dashboard/api/...` 与 `/api/...` 都能访问；`/__mock/*` 永远不带前缀 |
| `AT_MOCK_CLOCK` | `real` | `fixed` = 时间冻结在 `2026-01-15T08:00:00Z`，响应可逐字节复现（单测用这个） |
| `AT_MOCK_AUTOREPLY` | 开 | 设为 `0` 关闭机器人自动回复 |

收到 `SIGINT` / `SIGTERM` 后进程自行退出（挂起的长轮询、被 hang 住的请求、定时器都会放掉）。进程重启 = 状态清零，没有任何落盘。

### 前端如何接入

- 浏览器会话靠 `at_dash_sess` cookie（`HttpOnly; SameSite=Lax`）。**建议让前端 dev server 把 `/api`、`/plugins` 同源代理到本服务**（需要脚本化控制时再加 `/__mock`）。跨域直连也支持（CORS 回显 Origin、允许凭据、预检时原样放行浏览器要求的请求头，暴露 `etag`、`x-agentteams-minio-persisted` 等响应头），但 `SameSite=Lax` 的 cookie 在跨站 XHR 上不会带。
- 路径带不带尾斜杠都直接应答，不做 308 跳转。
- 路径参数按 `encodeURIComponent` 编码即可（`!room:server` → `%21room%3Aserver`）。
- 预装的示例插件入口在 `/plugins/mock-sample/index.js`，不在 `/api` 之下，所以代理一定要带上 `/plugins`。

---

## 2. 账号表

### 2.1 有状态登录（缺省部署形态）：`POST /api/auth/login`

| 用户名 / 密码 | 级别 | 轨 | 登录结果与用途 |
| --- | --- | --- | --- |
| `admin` / `admin123` | 3（管理员） | Console | `mode: "higress"`，同时下发 `_hi_sess`；响应带 `matrix` 字段（聊天 token） |
| `operator` / `operator123` | 2（可操作） | Matrix | `mode: "matrix"` |
| `viewer` / `viewer123` | 1（只读） | Matrix | `mode: "matrix"` |
| `alice` / `alice123` | 2 | Matrix | 种子夹具里的 Human，有自己的房间、未读和文件区 |
| `observer` / `observer123` | 1 | Matrix | 种子夹具里的 Human |
| `l1` / `l1pass` | 3 | Matrix | 级别 3 的 Matrix 账号；登录时附带 `adminUsername` / `adminPassword`（= `admin` / `admin123`）则绑定 Console 会话，附带了但不对 → 401 |
| `l2` / `l2pass` | 2 | Matrix |  |
| `l3` / `l3pass` | 1 | Matrix |  |
| `legacy` / `legacy123` | 3 | Matrix | 场景：旧版 Controller（没有 `/me`）。必须附带管理员账号密码背书，否则 401 |
| `nolevel` / `nolevel123` | 无 | Matrix | 场景：身份里没有级别。登录成功但 `user` 与 session 都不带 `level` |
| `timeout` / `timeout123` | 2 | Matrix | 场景：Matrix 登录超时 → `503 { retryable: true }` |

另一种登录：只带 `{ "controllerToken": "mock-controller-token" }` → `mode: "controller-token"`，用户名 `controller-admin`，级别 3。

级别的权限（源 `rbac-engine.ts`）：1 = `view`；2 = `view / wake / sleep / ensure-ready`；3 = 全部（另有 `create / update / delete / manage`）。注意 Controller 的 Human CR 上 `permissionLevel` 的方向相反（1 = 管理员，3 = 只读）。

### 2.2 Matrix 凭据

| 来源 | access token | device id |
| --- | --- | --- |
| `/api/auth/login` 或 `/api/matrix/login`、`/api/matrix/static-login` 签发 | `mx-<用户名>`（如 `mx-admin`） | `D-<用户名>` |
| 种子 token（盘点 05 §8.5.1，reset 后恒有效） | `mock_tok_admin_0001` / `mock_tok_alice_0001` / `mock_tok_observer_0001` | `MOCKDEVADMIN1` / `MOCKDEVALICE1` / `MOCKDEVOBSRV1` |

- homeserver：`http://agentteams-controller:6167`，server name：`agentteams.local`。
- 所有 `/api/matrix/*`（登录与媒体除外）都要 `?homeserver=<url>` + `Authorization: Bearer <token>`。
- 同一账号反复登录得到同一个 token（确定性）。密码同上表。

### 2.3 无状态部署（`POST /__mock/deployment { "authMode": "stateless" }`）

服务端不存会话，浏览器自带 `Authorization: Bearer <token>` + `x-agentteams-homeserver: <url>`。

| Bearer | 结果 |
| --- | --- |
| 任一有效 Matrix token（先 `POST /api/matrix/static-login` 换取） | 身份 = 该账号；`teams`：operator / viewer / alice / l2 / l3 为 `["alpha"]`，其余为空 |
| `mock-controller-token` | `controller-admin`，级别 3 |
| `mx-expired`、未知 token、已吊销 token | 凭据失效：数据面 `401 { error: "凭据无效或已失效，请重新登录", detail }`；session `reason: "invalid"` |
| `mx-unreachable`，或 `x-agentteams-homeserver: http://down` | 后端不可达：数据面 503；session `reason: "unreachable"` |
| 不带 | 数据面 `401 { error: "Unauthorized" }`；session `reason: "no-credential"` |

`http://down` 同时是「Matrix 上游不可达」的开关：`/api/matrix/*` 的 `?homeserver=http://down` 回 `502 { error: "fetch failed" }`。

无状态部署下，8 个路径前缀回 `501 { code: "STATIC_MODE_UNAVAILABLE", capability }`（源 middleware 的降级表）：`/storage/`（storage）、`/wen-tian/logs`、`/logs/`、`/debug-log`（logs）、`/agentspecs/`、`/skills/nacos`（nacos）、`/models/probe`（sglang）、`/infrastructure`（infrastructure）。其中 `/models/probe` 因为同时是免登录路径（见 8.2「免登录路径」），实际到不了这条 501。

### 2.4 其它固定值

| 名称 | 值 |
| --- | --- |
| Controller 管理员 token | `mock-controller-token` |
| setup token（未登录时读写后端地址用：`GET` 走 `Authorization: Bearer` 或 `?token=`，`POST` 与 `/test` 走请求体字段 `token`） | `mock-setup-token` |
| Dashboard / Controller 版本 | `1.4.1`，buildId `mock-build-1.4.1` |
| 会话 cookie | `at_dash_sess`（值形如 `mock-sess-0001`）；Console 会话 `_hi_sess` |

---

## 3. 种子概览

缺省种子（`seed: 'default'`，启动与 `POST /__mock/reset` 都装载它）由三部分拼成：

- `src/state/seed/matrix-fixture.json`：盘点 05 §8.5 的夹具原样抽出（`scripts/extract-matrix-fixture.mjs` 生成），包含房间、事件、媒体。
- `src/state/seed/directory.ts`：账号表 + `SEED_DIRECTORY`（Controller 侧必须与 Matrix 夹具逐字相等的字段）。资源域的种子从这里取 MXID / 房间 ID / runtime。
- 各域 slice 自己的种子（`src/state/slices/**`）：3.5 的那些 Worker / Team / Human / 项目 / 审计 / 对象等。

`POST /__mock/reset { "seed": "empty" }` 装载**空种子**：账号、Matrix 用户与 token 仍在，资源域 / 平台域的集合全空（见 3.6）。空种子只能经这个端点切换，没有对应的环境变量。

### 3.1 Matrix 用户（17 个，MXID = `@<名字>:agentteams.local`）

| MXID | 类型 | 说明 |
| --- | --- | --- |
| `@admin:agentteams.local` | human | Dashboard 级别 3 |
| `@alice:agentteams.local` | human | 级别 2 |
| `@observer:agentteams.local` | human | 级别 1 |
| `@manager:agentteams.local` | manager | runtime `openclaw`；Controller 侧的 Manager CR 名是 `default` |
| `@alpha-lead:agentteams.local` | worker | runtime `qwenpaw`，alpha 团队负责人 |
| `@coder:agentteams.local` | worker | runtime `openclaw`，alpha |
| `@reviewer:agentteams.local` | worker | runtime `copaw`，alpha |
| `@tester:agentteams.local` | worker | runtime `hermes`，alpha |
| `@beta-lead:agentteams.local` | worker | runtime `openclaw`，beta 团队负责人 |
| `@operator` / `@viewer` / `@l1` / `@l2` / `@l3` `:agentteams.local` | human | 账号表里的额外账号，只加入了 `!lobby` |
| `@legacy` / `@nolevel` / `@timeout` `:agentteams.local` | human | 错误场景账号，不在任何房间 |

其余种子 Worker（`gamma-lead`、`deployer`、`delta-lead`、`night-owl`、`legacy-bot`、`newbie`、`scout`）在种子里没有 Matrix 用户；运行期新建的 Worker 会自动得到一个（见第 7 节）。

### 3.2 房间（8 个，顺序即 `/joined-rooms` 与 sync 的顺序）

| 房间 ID | 名称 | 成员（已加入） | 事件数 | 备注 |
| --- | --- | --- | --- | --- |
| `!ops:agentteams.local` | 无（私聊） | admin、manager | 14 | admin 与 Manager 的私聊；admin 未读 1 |
| `!alpha-lead-dm:agentteams.local` | 无（私聊） | admin、alpha-lead | 9 | alpha 团队的 `leaderDMRoomID`；admin 未读 1 |
| `!alpha-team:agentteams.local` | alpha 团队房间 | admin、alice、manager、alpha-lead、coder、reviewer、tester | 9 | alpha 团队的 `teamRoomID`；admin 未读 2、alice 未读 1 |
| `!proj-login:agentteams.local` | 登录页重构 | admin、alice、alpha-lead、coder、reviewer、tester | 25 | 项目房间（workflow `proj-login` 的 `source_room_id`）；admin 未读 3（其中高亮 1）、alice 未读 2 |
| `!coder:agentteams.local` | 无（私聊） | admin、coder | 7 | worker `coder` 的 `roomID`。自动回复最直观的房间 |
| `!alice-notes:agentteams.local` | 无（私聊） | alice、admin | 2 | Human `alice` 的 `rooms[0]` |
| `!lobby:agentteams.local` | 公共大厅 | admin、alice、observer、operator、viewer、l1、l2、l3 | 124 | 历史分页用的长房间；含一条 redaction（`$lobby_redaction_1`） |
| `!beta-team:agentteams.local` | beta 团队房间 | manager、beta-lead；**admin 为被邀请** | 1 | beta 团队的 `teamRoomID`；用来测接受 / 拒绝邀请 |

admin 的初始 sync：`rooms.join` 7 个 + `rooms.invite` 1 个（`!beta-team`），`next_batch: "s255"`。

种子事件 ID 是夹具里的固定值（`$ops_0013`、`$proj_0021`、`$lobby_last` …）；运行期新事件是 `$ev_<全局序号>`。

### 3.3 媒体

| mxc | 文件名 | 类型 |
| --- | --- | --- |
| `mxc://agentteams.local/seedImgLogin01` | `login-after.png` | `image/png` |
| `mxc://agentteams.local/seedPdfReport01` | `验收报告.pdf` | `application/pdf` |
| `mxc://agentteams.local/seedHtmlPreview01` | `preview.html` | `text/html` |
| `mxc://agentteams.local/seedLongMsg01` | `full-reply.md` | `text/markdown` |
| `mxc://agentteams.local/seedLogTxt01` | `full-log.txt` | `text/plain` |

运行期上传的文件是 `mxc://agentteams.local/up_<n>`。下载：`GET /api/matrix/media/<server>/<mediaId>?homeserver=…`（不带 token 也能取）。

### 3.4 Controller 侧交叉引用（`SEED_DIRECTORY`）

资源域种子里必须与 Matrix 夹具逐字相等的那一部分。3.5 的种子是它的超集。

| 资源 | 名称 | 关键字段 |
| --- | --- | --- |
| Manager | `default` | runtime `openclaw`，`matrixUserID: @manager:…`，`roomID: !ops:…` |
| Worker | `alpha-lead` | runtime `qwenpaw`，team `alpha`，role `team_leader`，`roomID: ""` |
| Worker | `coder` | runtime `openclaw`，team `alpha`，role `worker`，`roomID: !coder:…` |
| Worker | `reviewer` | runtime `copaw`，team `alpha`，role `worker`，`roomID: ""` |
| Worker | `tester` | runtime `hermes`，team `alpha`，role `worker`，`roomID: ""` |
| Worker | `beta-lead` | runtime `openclaw`，team `beta`，role `team_leader`，`roomID: ""` |
| Team | `alpha` | `teamName: "Alpha 团队"`，leader `alpha-lead`，workers `coder / reviewer / tester`，`admin: { name: "admin" }`，`teamRoomID: !alpha-team:…`，`leaderDMRoomID: !alpha-lead-dm:…` |
| Team | `beta` | `teamName: "Beta 团队"`，leader `beta-lead`，无 worker，`admin: null`，`teamRoomID: !beta-team:…`，`leaderDMRoomID: ""` |
| Human | `admin` | `permissionLevel: 1`，`rooms: []` |
| Human | `alice` | `permissionLevel: 2`，`rooms: [!alice-notes:…]` |
| Human | `observer` | `permissionLevel: 3`，`rooms: []` |
| Workflow | `proj-login` | `title: "登录页重构"`，`team_id: "alpha"`，`source_room_id: !proj-login:…` |

每个 Worker 的 `matrixUserID` 都是 `@<name>:agentteams.local`。

### 3.5 资源域与平台域的种子

`GET /api/agentteams/cluster-status` 按实际表计数：缺省种子下 `{ kubeMode: "embedded", totalWorkers: 12, totalTeams: 4, totalHumans: 13 }`。

**Worker（12 个）**——每种 phase 和每种 runtime 至少一个：

| 名称 | phase | runtime | 团队 / 角色 | 用途 |
| --- | --- | --- | --- | --- |
| `alpha-lead` | Running | qwenpaw | alpha / team_leader | 配置面、运行面数据最全的一个（runtime-config、loops、渠道、审批、会话、MCP…） |
| `coder` | Ready | openclaw | alpha / worker | 唯一带房间的种子 Worker（`!coder`） |
| `reviewer` | Sleeping | copaw | alpha / worker | 「未运行」分支；coding-cli 不可用 |
| `tester` | Running | hermes | alpha / worker |  |
| `beta-lead` | Running | openclaw | beta / team_leader |  |
| `gamma-lead` | Running | qwenpaw | gamma / team_leader |  |
| `deployer` | Failed | openclaw | gamma / worker | 失败态 |
| `delta-lead` | Updating | qwenpaw | delta / team_leader | 更新中 |
| `night-owl` | Sleeping | qwenpaw | 无团队 | 休眠的 qwenpaw |
| `legacy-bot` | Stopped | copaw | 无团队 |  |
| `newbie` | Pending | deepseek-harness | 无团队 | 创建中 |
| `scout` | Running | openhuman | 无团队 | 可拿来建新团队的空闲 Worker |

**Team（4 个）**：`alpha`（「Alpha 团队」，Active，管理员 `admin`，有团队房间与负责人私聊，3 条 attention）、`beta`（「Beta 团队」，有团队房间、没有私聊）、`gamma`（「Gamma 运维组」，Degraded，没有房间）、`delta`（「Delta 实验组」，Failed，没有房间）。任务看板 7 个任务 + 1 个项目；AgentSpec 2 条 + 1 份详情；千锻 2 个包（`millforge`、`broken-pack`）。明细见 [docs/b4a-entities.md](./docs/b4a-entities.md) §2。

**Human（13 个）**：与 2.1 的账号一一对应（`admin`、`alice`、`observer`、`operator`、`viewer`、`l1`、`l2`、`l3`、`legacy`、`nolevel`、`timeout`），外加两个没有账号的场景行 `wang-pending`（Pending）与 `zhao-failed`（Failed）。文件区：`admin`（多层目录、中文文件名、二进制、空目录，回收站 2 条，配额 1 GiB）、`alice`（含一个 9 MiB 的大文件，回收站 2 条，有同步记录）、`observer`（配额 0，任何非空写入 413）；其余人文件区为空、无配额限制。

**Manager（2 个）**：`default`（Running，`qwen3-max` / qwen，openclaw，config `{ heartbeatInterval: "15m", workerIdleTimeout: "720m", notifyChannel: "admin-dm" }`）与 `legacy-mgr`（Failed，copaw）。明细见 [docs/b4c-people.md](./docs/b4c-people.md) §2。

**Worker 配置面 / 运行面**：预置数据集中在 `alpha-lead`（runtime-config `"rev-1"`、6 个工具、自定义 loop、coding-cli；5 个渠道、会话与子会话、3 个检查点、自注册 MCP、5 个插件、工作区文件、审批 `AUTO`）、`coder` / `beta-lead` / `tester`（member-config，其中 `beta-lead` 是「已写盘、待重启」）、`reviewer`（coding-cli 不可用；3 个插件，其中一个与 `alpha-lead` 版本不一致）。其余 Worker 第一次被访问时按 runtime 给一份通用缺省数据。明细见 [docs/b4b-worker-config.md](./docs/b4b-worker-config.md) §3、[docs/b4d-worker-runtime.md](./docs/b4d-worker-runtime.md) §3。

**模型与资产**：SGLang `http://sglang.internal:30000`（`glm-5.2`、`qwen3-coder-plus`）；模型访问表 `default` / `restricted`；网关消费者 `manager` / `worker-coder` / `ci-bot`；MCP 登记表 `filesystem-sse` / `flaky-search` / `github-mcp`（目录里共 6 个名字，另 3 个只出现在 Worker 的 spec 里）；技能 4 个（`deploy-checklist`、`release-notes`、`nacos-code-review`、`web-search`）；桶 `agentteams-fs`（主桶，26 个对象，Worker 文件、团队文件、Worker 技能都在里面；Human 的文件区不在桶里，单独存在 `people` slice）、`skills`（10）、`scratch`（0）。明细见 [docs/b5a-models-assets.md](./docs/b5a-models-assets.md) §3。

**项目与治理**：项目 4 个（`proj-login`、`scifi-drama-20260825`、`quick-20261115-080000`、`proj-20261129-090000`）；本地审计 12 条（`audit-seed-0000`…`0011`）+ Controller 审计 4 条；回放包 1 个；可观测配置 langfuse（revision `"7"`，projectId `p-1`）；调用链 `tr-0001`…`tr-0004`。明细见 [docs/b5b-projects-governance.md](./docs/b5b-projects-governance.md) §2。

### 3.6 其它 slice 的种子，以及空种子

- **higress**：1 个 provider `onboarding-manager`（openai）+ 1 条同名路由（权重 100）。
- **dashboard**：预装 1 个示例插件 `mock-sample`（「Mock 示例插件」1.0.0，见下）；无主题（`GET /api/dashboard/theme` → 404）；self-update 脚本为 `uptodate`；最新版本 = 当前版本。
- **system**：`mode: embedded`、`authMode: stateful`、Controller 健康、setup 已完成、后端地址未保存（用内置缺省）。

**示例插件 `mock-sample`**：按移植后的 Vue 插件契约写的（`agentteams-docs/parity/B2c-plugins.md` 第 2 节）。清单 `/plugins/mock-sample/plugin.json`，入口 `/plugins/mock-sample/index.js`——一个不用构建、浏览器可直接 `import()` 的 ES 模块，Vue 运行时从 `window.__AGENTTEAMS_DASHBOARD_HOST__.Vue` 取。五个扩展点各登记一项：页面 `hello`、侧边栏菜单 `hello-menu`、仪表盘组件 `hello-widget`、Worker 详情区块 `hello-worker`、工具栏按钮 `hello-toolbar`。可以经 `DELETE /api/dashboard/plugins/mock-sample` 卸载，reset 后回来；空种子里没有。原版没有随服务端预装的插件，这是 mock 自己加的种子。

**空种子（`seed: 'empty'`）**：Worker / Team / Human / Manager / 项目 / 审计 / 调用链 / MCP / 技能 / 消费者全空；只有一个空的主桶；Matrix 没有任何房间；没有插件。账号表、Matrix 用户与 token、higress 与 system 的种子不变。用来看各页面的空状态。

---

## 4. 机器人与同步引擎的行为

- **自动回复**（缺省开启）：真人经 `/send` 发出一条非修订消息后触发。回复者：两人房间里的那个机器人（Manager / Worker）；多人房间里 `m.mentions.user_ids` 命中的第一个机器人；都不满足则不回复。顺序：typing → 占位消息 `处理中...`（`m.notice`）→ 3 条 `m.replace` 修订。前两条修订在 `content["m.new_content"]["org.agentteams.streaming"]` 上带 `true`，终稿不带；终稿正文 `已收到：<原文前 50 字>`。延迟缺省 500 ms，修订间隔 400 ms。
- **长轮询**：`/api/matrix/sync?since=…&timeout=<ms>` 没有变化时挂起到超时（上限 `syncHoldMaxMs`，缺省 60 s），有变化立即返回。
- **增量永不截断**：任何旧的 `since` 都能拿到其后的全部事件（断线恢复后不丢不重）。初始 sync 每个房间下发最近 20 条（`syncTimelineLimit`）。
- **`since` 不认识**（格式不对，或早于最近一次 reset）按初始 sync 处理。
- **新加入的房间**在下一次增量里以全量快照出现。
- 上述 8 条协议行为各有一条单测（`test/matrix-sync.test.ts` 的 `[协议 1]`–`[协议 6]`，`test/matrix-routes.test.ts` 的 `[协议 7]`、`[协议 8]`）。

---

## 5. 控制端点 `/__mock/*`

不带 base path、不鉴权、不进请求日志、不受故障注入影响。成功 `200 { ok: true, … }`，参数错误 `400 { ok: false, error }`，目标不存在 404。`GET /__mock` 返回下面这张表。

| 端点 | 作用 |
| --- | --- |
| `POST /__mock/reset` | 重新装载种子，清空故障 / 请求日志 / 定时器。体：`{ seed?: "default" \| "empty", dropSessions?, confirmationSuffix?, keepSeq? }` |
| `GET /__mock/state` | 概览：序号、时钟、部署形态、配置、故障、用户与 token、房间、媒体、挂起的 sync、流、会话 |
| `GET /__mock/state/:slice` | 整个 slice。14 个：`auth / system / matrix / dashboard / higress / resources / workerConfig / workerRuntime / people / catalog / models / assets / projects / governance` |
| `PATCH /__mock/state/:slice` | 深合并写入（对象递归合并，数组与标量整体替换）。各域的开关都经它改，见 5.2 |
| `GET /__mock/requests?route=&user=&after=` | 请求日志（方法、路由名、路径、用户、房间、请求体、状态码、命中的故障）。`route` 支持 `matrix.*` |
| `DELETE /__mock/requests` | 清空请求日志 |
| `POST /__mock/fault`（= `/__mock/faults`） | 新增故障规则；`{ clear: true }` 清空 |
| `GET /__mock/faults` | 当前规则 + 可用预设名 |
| `DELETE /__mock/faults`、`DELETE /__mock/faults/:id` | 清空 / 删除一条 |
| `GET /__mock/unimplemented`、`DELETE …` | 命中 501 兜底的请求（方法、路径、次数）；reset 不清它 |
| `GET /__mock/routes` | 已注册的业务路由（方法、路径、路由名） |
| `GET \| POST /__mock/clock` | `{ mode?: "fixed" \| "real", now?, advance_ms? }` |
| `GET \| POST /__mock/config` | Matrix 行为开关：`rejectSyncFilter`、`searchMode`（`ok \| disabled \| error \| not-found`）、`syncTimelineLimit`、`syncHoldMaxMs`、`uploadMaxBytes`、`autoReply`（布尔或 `{ enabled, delay_ms, interval_ms, rooms }`）；以及 `selfUpdate: { mode, version?, buildId?, apply_after_ms? }` |
| `GET \| POST /__mock/deployment` | `{ mode?: "embedded" \| "k8s", authMode?: "stateful" \| "stateless", higressAdapterMode?: "embedded" \| "external", source?: "env" \| "filesystem", authDisabled?, sharedMode?, publicReplayRead?, controllerHealthy? }` |
| `POST /__mock/setup` | `{ setupRequired?, statusMode?: "ok" \| "degraded" \| "error", submitMode?: "ok" \| "error", backendsConfigured?, setupTokenEnforced? }` |
| `POST /__mock/auth` | `{ loginFault?, identityLookupDown? }`；`loginFault`：`null \| console-unavailable \| controller-unreachable \| controller-unverified \| internal \| matrix-unavailable \| session-store` |
| `POST /__mock/sessions/expire` | `{ username? }`：让 Dashboard 会话过期（不带则全部） |
| `POST /__mock/tokens/revoke` | `{ user_id? , access_token? }`：吊销 Matrix token，挂起的 sync 立即 401 |
| `POST /__mock/matrix/inject` | `{ room_id, sender, content, type?, state_key?, redacts?, event_id?, ts?, ago_s? }` 或 `{ room_id, events: [...] }` |
| `POST /__mock/rooms` | 建房：`{ room_id, name?, creator, members, invites? }` |
| `GET /__mock/rooms/:roomId/events?from_seq=` | 房间时间线（带全局序号） |
| `POST /__mock/rooms/:roomId/events` | 同 inject，房间在路径里 |
| `POST /__mock/rooms/:roomId/invite` | `{ user_id, inviter }` |
| `POST /__mock/rooms/:roomId/kick` | `{ user_id, by? }` |
| `POST /__mock/rooms/:roomId/typing` | `{ user_id, typing, timeout_ms? }` |
| `POST /__mock/rooms/:roomId/receipt` | `{ user_id, event_id }` |
| `POST /__mock/rooms/:roomId/unread` | `{ user_id, notification_count, highlight_count }` |
| `POST /__mock/rooms/:roomId/stream` | 脚本化流式回答：`{ sender, chunks: string[], placeholder?, placeholder_msgtype?, interval_ms?, typing?, finalize?, streaming_flag?, thread_root?, run_id? }` |
| `POST /__mock/streams/:id/finish`、`…/abort` | 结束（可带 `{ body }`）/ 中止一条流 |

### 5.1 故障注入

对任何业务路由通用。规则体两种写法都接受：

```jsonc
// 完整写法（盘点 05 §9.2）
{ "match": { "route": "matrix.sync", "user_id": "@admin:agentteams.local" },
  "action": "status", "status": 502, "body": { "error": "Matrix request timeout" }, "times": 2 }

// 简写
{ "route": "matrix.sync", "preset": "5xx", "times": 2 }
{ "path": "/api/agentteams/workers", "status": 503, "body": { "message": "controller down" } }
```

- **匹配**：`route`（路由名，见 `/__mock/routes`；`*` 结尾为通配，如 `matrix.*`、`workers.*`）或 `path`（去掉 base path 与尾斜杠后的路径前缀，**未实现的路径也能注入**）至少给一个；可叠加 `method`、`user_id`、`room_id`。
- **动作**：`status`（缺省，返回 `status` + `body`）、`delay`（需 `delay_ms`，然后正常处理）、`hang`（挂住直到规则被删 / 到期 / reset，然后正常处理）、`drop`（不处理、直接断开连接；curl 表现为 exit 52）、`lost-response`（正常处理并落库，然后断开连接不回响应）。
- **预设**（写在 `preset`，或直接写在 `action`）：`5xx` / `bad-gateway`（502 `Matrix request timeout`）、`server-error`（500 `M_UNKNOWN`）、`rate-limit`（429 `M_LIMIT_EXCEEDED`）、`unknown-token`（401 `M_UNKNOWN_TOKEN`）、`unauthorized`（401 `Unauthorized`）、`upstream-denied`（401）、`forbidden`（403 `M_FORBIDDEN`）、`not-found`（404 `M_NOT_FOUND`）、`invalid-filter`（400 `M_UNKNOWN`）。
- **生效范围**：`times`（命中次数，用完自动删除）、`for_ms`（时长，到期自动删除）；都不给 = 一直生效到手动删除或 reset。
- 多条规则同时匹配时取最早创建的一条。规则 id 为 `f1`、`f2` …。

故障注入造的是「这条请求出错」；要造「这项能力没有 / 这个后端没配 / 这个 Worker 处在某种状态」，用 5.2 的开关。

### 5.2 各域的开关总览

开关都是 slice 里的普通字段，用 `PATCH /__mock/state/<slice>` 深合并写入，reset 后回到缺省值。下表只列名字与用途，取值、缺省值和对应的应答见各域文档的「开关」一节。

| slice | 开关（路径相对 slice 根） | 造什么场景 |
| --- | --- | --- |
| `system`（经 `/__mock/deployment`） | `controllerHealthy`、`mode`、`authMode`、`higressAdapterMode`、`authDisabled`、`sharedMode`、`publicReplayRead`（缺省 `true`） | Controller 不可达（各代理端点 502）、k8s / embedded、无状态、外置 Higress、免登录、共享模式；`publicReplayRead: false` = 没登录凭 id 读回放包回 401（原版 middleware 的行为，见 §8.2「回放页免登录」） |
| `resources` | `timing.createMs / wakeMs / updateMs / deleteMs / teamPendingMs`（4000 / 4000 / 4000 / 3000 / 4000 ms）、`timing.restartMs`（1500 ms） | Worker / Team 各种过渡态停留多久。真实时间到点会落地；用 `/__mock/clock` 的 `advance_ms` 拨过到期点，也会在下一个请求之前落地。`restartMs` 是重启接口真实等待的时长 |
| `resources` | `toggles.ensureReadyUnsupported`、`taskBoard.bucket = null`、`taskBoard.error` | 旧 Controller 没有 ensure-ready；任务看板没有桶 / 读取出错 |
| `catalog` | `agentspecs.nacosConfigured`、`millforge.connectorReachable`、`millforge.indexSupported` | Nacos 没配；千锻 connector 不可达；不支持索引 |
| `workerConfig` | `switches.codingCliUnavailable`、`restartConflict`、`historyLimit`、`unsupportedKeys`、`installPollsToDone`、`installDurationMs`、`installFailVersion` | coding-cli 不可用的 Worker；重启冲突 409；member-config 历史条数、不支持的键；安装任务的进度与失败 |
| `people` | `switches.humanPutStatus`、`syncMissing`、`transitionDelayMs`、`probeFailuresAfterModelChange`、`storageUnavailable`、`maxFileBytes` | Human PUT 回 404 / 405（走 PATCH 回退）；没有同步记录时回零摘要 / 404 / 405；Human 与 Manager 过渡态时长（真实毫秒）；换 Manager 模型后探测先失败几次；文件区存储不可用、单文件上限 |
| `workerRuntime` | `toggles.minioConfigured`、`qrWaitingPolls`、`qrOutcome`、`qrCredentials`、`skillRestartOk` | MinIO 没配；扫码轮询几次、成功 / 失败 / 过期；技能上传后不重启 Worker |
| `workerRuntime` | `offline.<worker>`、`probeFailures.<worker>`、`workers.<worker>.approval.mode / verifiedNull`、`workers.<worker>.workspace.state / writeMode`、`workers.<worker>.channels.healthOverride.<ch>`、`objects.<key>` | 强制某个 Worker「在 / 不在运行」；网关探测失败（给原因文本）；审批冲突 / 端点未上线 / 回读为空；工作区容器不存在 / 未就绪、写冲突 / 旧 Controller 不支持写；渠道健康；往主桶塞对象 |
| `models` | `probe.allowHosts / allowPrivateNetwork`、`sglang.envUrl / failure / httpStatus`、`modelAccessTables.supported`、`gateway.aiRoutesMode` | 模型探测的内网放行；SGLang 未启用 / 不可达 / 回 HTTP 错误；旧 Controller 没有访问表；AI 路由 403 / 404 |
| `assets` | `storage.configured`、`mcp.catalogSupported`、`mcp.endpoints.<url>`、`skills.nacosRemote.*` | MinIO 没配（存储 502、MCP / 技能 503）；MCP 目录不支持；MCP 连接测试的结果；Nacos 注册中心的可达性与内容 |
| `projects` | `config.api`、`metaUnsupported`、`metaWriteMinLevel`、`signalPageCap`、`extraListRows` | 旧 Controller 没有项目 API（列表走降级体）/ 500；meta 接口 405、写权限门槛；信号事件每页上限；往列表里追加原始行 |
| `governance` | `audit.controller`、`audit.controllerEvents`、`observability.offlineWorkers / projectName`、`logs.<component>`、`diagnostics.*`、`speech.apiKey / failure / fixedTranscript` | Controller 审计不支持（缺省）/ 可用 / 解析不了 / 出错；应用可观测配置时强制哪些 Worker 报未运行；组件日志内容；问天诊断的回答与分块节奏、模型没配；语音没配 / 识别失败 / 固定转写文本 |

**按名字触发的场景**（不用改开关，输入里带特定字样即可）：

| 位置 | 触发字样 | 结果 |
| --- | --- | --- |
| 千锻编译 | 团队名以 `-fail` 结尾、以 `-overbudget` 结尾 | 编译失败 422；编译成功但首个角色超预算（随后注入 422） |
| setup 的后端地址探测 | 主机名含 `down`、`auth`、`slow` | 不可达 / 已连通但 401 需鉴权 / 连通但慢（900 ms） |
| `GET /infrastructure` | 后端地址的主机名含 `down`、`noroute`、`auth` | 连不上 / 网关 AI 路由 404 / Console 401 |
| 创建 Worker | 名字长度不在 3–20 | 400 |
| `POST /models/probe` | token 以 `sk-bad`、`sk-timeout` 开头；主机名含 `unreachable` | 鉴权失败 / 超时 / 不可达 |
| `POST /mcps/test` | 主机名含 `unreachable`、`timeout`、`unauthorized` | 对应的失败应答 |
| `POST /observability { action: "test" }` | 地址里含 `invalid` | 连接失败 |
| `POST /wen-tian/logs` | 症状文本含 `__error__` | 模型网关 500，SSE 里发 `error` 事件 |
| Matrix | `?homeserver=http://down` | 502 `fetch failed` |

### 5.3 常用脚本

```bash
M=http://127.0.0.1:8787

# 回到初始状态（保留已登录的会话；加 dropSessions 连会话一起清）
curl -s -X POST $M/__mock/reset
curl -s -X POST $M/__mock/reset -H 'content-type: application/json' -d '{"dropSessions":true}'

# 空种子：看各页面的空状态
curl -s -X POST $M/__mock/reset -H 'content-type: application/json' -d '{"seed":"empty"}'

# 同步连续失败 2 次后恢复
curl -s -X POST $M/__mock/fault -H 'content-type: application/json' \
  -d '{"route":"matrix.sync","preset":"5xx","times":2}'

# Worker 列表连续 503 两次
curl -s -X POST $M/__mock/fault -H 'content-type: application/json' \
  -d '{"route":"workers.list","status":503,"body":{"message":"controller down"},"times":2}'

# 断线期间往房间里塞 3 条消息
curl -s -X POST $M/__mock/matrix/inject -H 'content-type: application/json' -d '{
  "room_id":"!coder:agentteams.local",
  "events":[{"sender":"@coder:agentteams.local","content":{"msgtype":"m.text","body":"一"}},
            {"sender":"@coder:agentteams.local","content":{"msgtype":"m.text","body":"二"}},
            {"sender":"@coder:agentteams.local","content":{"msgtype":"m.text","body":"三"}}]}'

# 切到 k8s + 无状态部署；Controller 不可达
curl -s -X POST $M/__mock/deployment -H 'content-type: application/json' -d '{"mode":"k8s","authMode":"stateless"}'
curl -s -X POST $M/__mock/deployment -H 'content-type: application/json' -d '{"controllerHealthy":false}'

# 让 Worker 的创建 / 唤醒过渡态缩到 200 ms；让休眠的 reviewer 被运行面当作在线
curl -s -X PATCH $M/__mock/state/resources -H 'content-type: application/json' \
  -d '{"timing":{"createMs":200,"wakeMs":200}}'
curl -s -X PATCH $M/__mock/state/workerRuntime -H 'content-type: application/json' \
  -d '{"offline":{"reviewer":false}}'

# 首次启动向导
curl -s -X POST $M/__mock/setup -H 'content-type: application/json' -d '{"setupRequired":true}'

# 热更新成功脚本：触发后 1.5 秒 /api/dashboard-build 变成新版本
curl -s -X POST $M/__mock/config -H 'content-type: application/json' \
  -d '{"selfUpdate":{"mode":"success","version":"1.4.2","apply_after_ms":1500}}'

# 前端打到了哪些 mock 没有的接口
curl -s $M/__mock/unimplemented
```

---

## 6. 已实现端点清单

共注册 **244** 条业务路由（`GET /__mock/routes` 返回方法、路径、路由名）。路由名用于请求日志与故障规则的 `match.route`。

### 6.1 按域的覆盖

下表的「路由数」是注册的路由名个数（一个通配路由，如 `humans.files.read`，算一条，对应源里的多个 route 文件）。各域文档的第 1 节按「源 route + method」逐条列出，口径不同所以数字不同，两种口径都写在这里。

| 域 | 路径（`/api/agentteams` 之下，另注除外） | 路由数 | 逐端点说明 | 单测 |
| --- | --- | --- | --- | --- |
| 登录 / 会话 | `/api/auth/{login,logout,session}` | 3 | 6.2 | `auth` |
| 系统与 setup | `/mode`、`/healthz`、`/status`、`/version`、`/cluster-status`、`/setup`、`/setup/status`、`/setup/backends`、`/setup/backends/test` | 10 | 6.3 | `skeleton`、`auth`、`platform-misc` |
| Matrix | `/api/matrix/**` | 21 | 6.2 | `matrix-sync`、`matrix-routes`、`faults` |
| Dashboard | `/api/dashboard/{runtime,latest-versions,theme,plugins}`、`/plugins/:id/**`、`/api/dashboard-build`、`/api/self-update` | 9 | 6.2、6.3 | `platform-misc`、`integration-plugin` |
| Higress | `/api/higress/{ai-providers,ai-routes}` | 8 | 6.2 | `platform-misc` |
| Worker / Team 主表与目录 | `/workers`、`/workers/:name`、`…/{wake,sleep,ensure-ready,restart}`、`/teams`、`/teams/:name`、`/teams/:name/attention`、`/team-tasks`、`/agentspecs/nacos/{list,detail}`、`/millforge/**`、`/infrastructure` | 22 | [docs/b4a-entities.md](./docs/b4a-entities.md)（31 条 route + method） | `b4a-*`（4 个文件，93 条） |
| Worker 配置面 | `/workers/:name/{runtime-config,loops,tools,coding-cli}/**`、`/members/:name/config`、`/runtimes/:runtime/surface`、`/loops/status` | 20 | [docs/b4b-worker-config.md](./docs/b4b-worker-config.md)（22 条 route + method；不含能力探测 `/loops/status`） | `b4b-*`（5 / 96） |
| Humans 与 Managers | `/humans`、`/humans/:name`、`…/{files,trash,quota,sync}/**`、`/managers`、`/managers/:name`、`…/{gateway-probe,model-status,plugins,restart,logs}` | 29 | [docs/b4c-people.md](./docs/b4c-people.md) | `b4c-*`（3 / 86） |
| Worker 运行面 | `/workers/:name/{channels,chats,checkpoints,mcp,approval,workspace-files,files,skills,plugins,gateway-probe}/**`、`/teams/:name/{files,modules}/**`、`/packages` | 44 | [docs/b4d-worker-runtime.md](./docs/b4d-worker-runtime.md)（36 条 route + method；另 8 条是子路径不支持时的兜底） | `b4d-*`（8 / 111） |
| 模型、网关、MCP、技能、存储 | `/models/probe`、`/sglang-models`、`/model-access-tables`、`/gateway/{ai-routes,consumers}/**`、`/mcp-catalog`、`/mcps/**`、`/skills/**`、`/storage/**`；`/api/mock-storage/presigned/:token` | 41 | [docs/b5a-models-assets.md](./docs/b5a-models-assets.md)（盘点 04 #1–#39，另 2 条是预签名 URL 的落点） | `b5a-*`（5 / 104） |
| 项目、审计、调用链、诊断、语音 | `/projects/**`、`/tasks/:id/meta`、`/coding-runs/**`、`/hitl/audit`、`/audit`、`/replay/export`、`/traces/**`、`/observability`、`/logs/:component`、`/debug-log`、`/wen-tian/logs`、`/speech/**` | 37 | [docs/b5b-projects-governance.md](./docs/b5b-projects-governance.md)（盘点 04 #40–#76） | `b5b-*`（8 / 194） |
| 跨域联动 | — | — | 第 7 节 | `integration-*`（9 / 85） |

合计 3 + 10 + 21 + 9 + 8 + 22 + 20 + 29 + 44 + 41 + 37 = 244。全套单测 48 个文件、848 条。

### 6.2 盘点 05 §0.5 的 40 个 route + method：40 / 40

| # | 方法 路径 | 路由名 | 单测 |
| --- | --- | --- | --- |
| 1 | `POST /api/matrix/login` | `matrix.login` | matrix-routes |
| 2 | `POST /api/matrix/static-login` | `matrix.static-login` | auth、matrix-routes |
| 3 | `GET /api/matrix/sync` | `matrix.sync` | matrix-sync、faults |
| 4 | `GET /api/matrix/joined-rooms` | `matrix.joined-rooms` | matrix-routes、matrix-sync |
| 5 | `POST /api/matrix/rooms/[roomId]/join` | `matrix.join` | matrix-sync |
| 6 | `POST /api/matrix/rooms/[roomId]/leave` | `matrix.leave` | matrix-sync |
| 7 | `GET /api/matrix/rooms/[roomId]/members` | `matrix.members` | skeleton |
| 8 | `GET /api/matrix/rooms/[roomId]/messages` | `matrix.messages` | matrix-sync、matrix-routes |
| 9 | `GET /api/matrix/rooms/[roomId]/read-marker` | `matrix.read-marker.get` | matrix-sync |
| 10 | `PUT /api/matrix/rooms/[roomId]/read-marker` | `matrix.read-marker.put` | matrix-sync |
| 11 | `POST /api/matrix/rooms/[roomId]/receipt` | `matrix.receipt` | matrix-sync |
| 12 | `PUT /api/matrix/rooms/[roomId]/redact/[eventId]` | `matrix.redact` | matrix-sync |
| 13 | `GET /api/matrix/rooms/[roomId]/relations/[eventId]/[relType]` | `matrix.relations` | matrix-sync |
| 14 | `PUT /api/matrix/rooms/[roomId]/send` | `matrix.send` | matrix-sync、matrix-routes、faults |
| 15 | `POST /api/matrix/rooms/[roomId]/state-event` | `matrix.state-event` | matrix-routes |
| 16 | `GET /api/matrix/rooms/[roomId]/state` | `matrix.state` | matrix-routes |
| 17 | `PUT /api/matrix/rooms/[roomId]/typing/[userId]` | `matrix.typing` | matrix-sync |
| 18 | `POST /api/matrix/rooms/[roomId]/upload` | `matrix.upload` | matrix-routes |
| 19 | `GET /api/matrix/search` | `matrix.search` | matrix-routes |
| 20 | `POST /api/matrix/delete-devices` | `matrix.delete-devices` | matrix-routes |
| 21 | `GET /api/matrix/media/[...path]` | `matrix.media` | matrix-routes |
| 22 | `POST /api/auth/login` | `auth.login` | auth |
| 23 | `POST /api/auth/logout` | `auth.logout` | auth |
| 24 | `GET /api/auth/session` | `auth.session` | auth |
| 25 | `GET /api/dashboard/latest-versions` | `dashboard.latest-versions` | platform-misc |
| 26 | `GET /api/dashboard/plugins` | `dashboard.plugins.list` | platform-misc、integration-plugin |
| 27 | `POST /api/dashboard/plugins` | `dashboard.plugins.create` | platform-misc |
| 28 | `DELETE /api/dashboard/plugins/[id]` | `dashboard.plugins.delete` | platform-misc、integration-plugin |
| 29 | `GET /api/dashboard/runtime` | `dashboard.runtime` | platform-misc |
| 30 | `GET /api/dashboard/theme` | `dashboard.theme` | platform-misc |
| 31 | `GET /api/higress/ai-providers` | `higress.ai-providers.list` | platform-misc |
| 32 | `POST /api/higress/ai-providers` | `higress.ai-providers.create` | platform-misc |
| 33 | `PUT /api/higress/ai-providers/[name]` | `higress.ai-providers.update` | platform-misc |
| 34 | `DELETE /api/higress/ai-providers/[name]` | `higress.ai-providers.delete` | platform-misc |
| 35 | `GET /api/higress/ai-routes` | `higress.ai-routes.list` | platform-misc |
| 36 | `POST /api/higress/ai-routes` | `higress.ai-routes.create` | platform-misc |
| 37 | `PUT /api/higress/ai-routes/[name]` | `higress.ai-routes.update` | platform-misc |
| 38 | `DELETE /api/higress/ai-routes/[name]` | `higress.ai-routes.delete` | platform-misc |
| 39 | `POST /api/self-update` | `self-update` | platform-misc |
| 40 | `GET /api/dashboard-build` | `dashboard-build` | platform-misc |

### 6.3 系统端点与插件静态文件（11 条）

登录、首屏、setup 向导要用到的系统端点（契约见盘点 01 与源 `src/app/api/agentteams/**`），以及插件的静态文件。

| 方法 路径 | 路由名 | 说明 |
| --- | --- | --- |
| `GET /api/agentteams/mode` | `system.mode` | 公开。`{ mode, source, authMode }` |
| `GET /api/agentteams/healthz` | `system.healthz` | 公开。`text/plain` 的 `ok` |
| `GET /api/agentteams/status` | `system.status` | 文本 `ok`；Controller 不可达时 `502 { status: "unhealthy", controllerUrl }` |
| `GET /api/agentteams/version` | `system.version` | `{ controller, kubeMode: "embedded" \| "incluster" }` |
| `GET /api/agentteams/cluster-status` | `system.cluster-status` | `{ kubeMode, totalWorkers, totalTeams, totalHumans }`，按实际表计数 |
| `GET /api/agentteams/setup/status` | `system.setup.status` | setup 状态机 |
| `POST /api/agentteams/setup` | `system.setup.submit` | 提交向导（只记是否给了 API key，不落明文） |
| `GET /api/agentteams/setup/backends` | `system.setup.backends.get` | 公开。未登录且没带 setup token（`Authorization: Bearer` 或 `?token=`）时只回 `{ configured, setupTokenRequired, embedded }`；否则回完整配置（秘密脱敏为 `***`） |
| `POST /api/agentteams/setup/backends` | `system.setup.backends.save` | 公开。未登录时请求体要带 `token`（缺 `403 token-required`，错 `403 invalid-token`）；已登录时共享模式下非管理员 403 |
| `POST /api/agentteams/setup/backends/test` | `system.setup.backends.test` | 连通性探测（规则见 8.4）；未登录时同样要请求体 `token` |
| `GET /plugins/[id]/[...file]` | `dashboard.plugins.static` | 已安装插件（含预装的 `mock-sample`）的静态文件（源工程由 Next 的 `public/plugins/` 提供） |

`GET /api/agentteams/infrastructure`（`system.infrastructure`）计在 6.1 的「主表与目录」一行里。

### 6.4 没有的路径、没有的方法

| 情况 | 应答 | 说明 |
| --- | --- | --- |
| 路径已注册，但用了源 route 文件没有导出的方法（如 `GET /teams/:name`、`DELETE /millforge/…`、`DELETE /api/dashboard/runtime`） | `405`，空 body | 与 Next 的行为一致。**不**计入 `/__mock/unimplemented`；请求日志里路由名是 `method-not-allowed`。`/api/agentteams/*` 下未登录时先 401 |
| mock 完全没有的路径 | `501 { error: "mock: <METHOD> <path> is not implemented", code: "MOCK_UNIMPLEMENTED", method, path }` | 计入 `GET /__mock/unimplemented`。这是「mock 没做」的信号，原版在这里回的是 404。501 的判定早于登录守卫 |
| `HEAD` | 按 `GET` 处理 |  |
| `OPTIONS` | 全局 CORS 应答 204 |  |

已知源里就没有、mock 也没有注册的两条（前端 lib 里有定义但没有调用方）：`GET /workers/:name/status`、`POST /setup/ensure-ai`。打它们会得到 501（原版是 404）。

验收时可以把 `GET /__mock/unimplemented` 当作检查项：前端正常走查一遍后它应该是空的；不空说明前端打了一个原版也没有、或 mock 漏掉的接口。

---

## 7. 跨域联动

各域在自己的 slice 里存数据，靠 `src/state/events.ts` 的资源事件和 `src/state/resource-lookup.ts` 的只读查询连起来。下面这些「在一个页面做了操作，另一个页面跟着变」的行为都有集成测试（`test/integration-*.test.ts`）。

| 联动 | 行为 | 测试 |
| --- | --- | --- |
| Worker 在不在运行 | 运行面（渠道、会话、插件、探测…）与可观测配置的「应用」都按主表的 `phase` 判断：`Running` / `Ready` / `Active` 算在运行，其余不算。`wake` / `sleep` 之后各处立刻一致。`workerRuntime.offline.<worker>` 是显式覆盖（`true` 强制不在、`false` 强制在） | `integration-lifecycle` |
| 两条重启路由 | `POST /workers/:name/restart` 与 `POST /workers/:name/runtime-config/restart` 作用在同一个 Worker 上：都会清掉 member-config 的 `pendingRestart`，都让 phase 回到运行态；唤醒落地同理 | `integration-lifecycle` |
| 换 runtime | `PUT /workers/:name` 改了 `runtime`：配置面（runtime-config、member-config、loops、tools、coding-cli）与运行面里旧 runtime 的记录清空，按新 runtime 重新给缺省值 | `integration-lifecycle` |
| MCP 目录 | `GET /mcp-catalog` 里「哪些 Worker 接了哪个 Server」从 Worker 的 spec（`mcpServers`）推出来；改 spec 或删 Worker 后目录跟着变 | `integration-lifecycle`、`b5a-mcp` |
| 新建 Worker / Team 的房间 | 新建 Worker 得到 Matrix 用户与房间 `!<worker>`；新建 Team 得到团队房间 `!<team>-team` 与负责人私聊 `!<leader>-dm`，聊天页的房间列表里能看到。规则见 8.2 | `integration-matrix` |
| 删除 | 删 Worker：配置面、运行面、主桶里它名下的对象、Human 对它的授权引用、MCP 接入关系、可观测的下发记录、Matrix 成员关系全部清掉，同名重建得到的是一个空白的 Worker。删 Team：attention、团队文件、Human 的授权引用清掉，房间关闭，成员 Worker 留下并脱离团队；项目与任务看板不动。删 Human / Manager 只删自己（见 8.2） | `integration-delete` |
| 同一个桶 | Worker 文件、团队文件、技能包与存储浏览器（`/storage/**`）读写的是同一个主桶 `agentteams-fs`：一边上传另一边立刻能看到。`POST /packages` 上传的技能出现在技能中心列表里（`source: "custom"`） | `integration-bucket` |
| 审计 | 经代理的写请求在 `GET /audit` 里各留一条（`details` 形如 `PUT /api/v1/workers/x/approval → upstream 200`）；BFF 本地处理的写请求、被本地校验拦下的 400 不留。技能上传触发的重启按编排的三步（sleep / wake / ensure-ready）各记一条。哪些路径记、哪些不记照源 `proxy-helper.ts` 的规则：排除表（`/probe`、`/presign`、`/test`、`/ensure-ai`、`/login`、`/status`）按子串匹配，`/gateway-probe` 不含子串 `/probe`，所以探测也记一条 | `integration-audit` |
| 延迟迁移 | Worker / Team 的创建 / 唤醒 / 更新 / 删除过渡态到点后，任何一个 `/api/*` 请求进来之前都会先结算（`/__mock/*` 不触发），所以拨了时钟之后从哪个域读都是一致的 | `integration-delete`、`integration-lifecycle` |

直接 `PATCH /__mock/state/resources` 改主表**不发事件**，上面的联动不会触发；要触发联动请走业务接口。

---

## 8. 与源 / 盘点文档的差异，以及自定行为

### 8.1 盘点文档与源不一致（已按源实现）

| 项 | 盘点文档 | 源 / 本服务 |
| --- | --- | --- |
| `GET /api/agentteams/mode` 的 `source` 缺省值 | 盘点 01 写 `env` | `filesystem`（可用 `/__mock/deployment` 改） |
| Matrix 代理路由前置条件失败（缺 homeserver / 缺 token）的状态码 | 统一描述 | 源里读路由的 catch 回 400、写路由回 502；逐路由照搬 |
| homeserver 格式错误的文案 | — | 代理路由 `Invalid homeserver URL format`；两个登录路由 `Invalid homeserver URL` |
| `state-event` 的房间别名校验 | — | 源的别名正则不接受端口后缀（房间 ID 接受）；照搬 |
| 搜索响应形状 | — | 以源路由为准：顶层 `results.room_events` |
| `embedded.healthy`（setup/backends 读出） | 写成布尔 | 源是按后端名的映射或 `null` |
| `switched`（保存后端地址的响应） | — | 源是对象映射，不是数组 |
| `GET /traces?options=resources` 的团队 `label` | — | `teamName \|\| name`（源 `lib/tracing-access.ts:42`） |
| Human 文件区列表里的 `.keep` | 盘点 03 说由客户端隐藏 | 客户端没有过滤。mock 在非递归列表里不返回它，递归平铺里保留 |

各域文档里还有逐域的出入表：b4a §4、b4b §5、b4c §4、b4d §5、b5a §5.1（「照搬源的怪行为」）、b5b §5.1。

### 8.2 自定行为（没有源码可对，或有意与源不同）

下面这些不是从源里抄来的。源里对应的事情由 Controller / connector / homeserver 做，仓库里没有它们的代码；mock 选了一种说得通的行为并写了测试。**真实后端可能不是这样**，验收中凡是依赖这些行为的结论都要在真实环境复核。

**回放页免登录（有意与源不同）**

- 原版回放页 `/replay/<id>` 是服务端渲染：服务端直接读回放包，页面不过 middleware，所以**没登录也能打开**（链接即凭据）；而 `GET /api/agentteams/replay/export?id=` 在 middleware 的匹配范围内，没登录回 401。
- 转写后页面由浏览器取回放包，所以 mock 缺省把「GET + 带 `id` + 不带 `room`」这一种请求放开（`publicReplayRead: true`），其余（`?room=`、POST 导出）照旧要登录。**接真实 BFF 时需要做同样的放行**，否则回放页会先要求登录（前端已处理：接口回 401 时显示登录页，登录后回到回放）。
- `POST /__mock/deployment { "publicReplayRead": false }` 切回原版 middleware 的行为，用来验证「回 401 → 登录 → 看到回放」这条路径。

**Matrix 房间（新建 Worker / Team 时）**

- Worker 房间：ID `!<worker>:agentteams.local`，创建者 `@manager`，成员 `@admin` 与该 Worker。没有名字（私聊）。
- 团队房间：ID `!<team>-team:agentteams.local`，名字 `<team> 团队房间`（与种子夹具的 `alpha 团队房间` 同一写法）。成员 `@manager`、负责人、成员 Worker、团队管理员与 `humanMembers` 里有 Matrix 账号的人；`@admin` 不在成员里时由 `@manager` 邀请（与种子里 `!beta-team` 的形态一致）。
- 负责人私聊：ID `!<leader>-dm:agentteams.local`，成员是团队管理员（没有则 `@admin`）与负责人。
- ID 已被别的房间占用时依次加前缀（`worker-` / `team-` / `dm-`）再试。
- 删除：成员全部离开，房间与历史留在状态里；同名资源重建时沿用原房间，成员补回来。
- `PUT /teams/:name` 改成员**不**同步到房间。
- 新建 Human / Manager **不**创建 Matrix 账号和房间；新建的 Human 也不能登录（账号表是固定的）。

**Worker 生命周期**

- 过渡态靠定时器推进，时长是 `resources.timing.*`（Human / Manager 是 `people.switches.transitionDelayMs`），不是真实后端的耗时。
- 「在不在运行」由 phase 推出（第 7 节）；`offline.<worker>` 覆盖是 mock 的开关。
- 重启编排（sleep → 等 `restartMs` → wake，最多 3 次 → ensure-ready）照源 `lib/worker-restart.ts` 的步骤，但源里的几段固定等待合并成了一个 `restartMs`。对 `Failed` 的 Worker 重启后仍是 `Failed`。
- `workerRuntime.toggles.skillRestartOk = false` 让技能上传后不重启 Worker（应答的 note 变成「稍后自动发现」的说法），这个开关是 mock 的。
- 换 runtime 时清空配置面与旧 runtime 的运行面记录（真实后端怎么处理不清楚）。
- 工作区文件：读不看 phase，写在 Worker 不在运行时回 503。
- 异步删除窗口内（`deleteMs`）：读照常；主表的写与两条重启回 `409 worker <name> is being deleted`；其它域的写会被接受，但随删除落地一起丢掉。
- 删 Human / Manager 只删那一行：Human 的文件区与回收站、团队里对它的引用、Matrix 账号与房间都不动。删 Team 不动项目、任务看板、调用链。
- `PUT /workers/:name/runtime-config` 是顶层键浅合并（嵌套对象整体替换），依据盘点 03 与前端「先在本地合并好再发」的做法；真实 Controller 的合并语义没有核对过。

**应答里的自定取值**

- `POST /workers/:name/gateway-probe` 在 `kind: "mcp"` 且 Server 不存在时回 `200 { success: false, message: "mcp server <name> not found" }`（按探测类接口「失败也回 200」的惯例定的）。
- `GET /api/agentteams/loops/status`（不带 Worker 的全局探测）：404 空 body。源里没有这个 route 文件，前端拿它做能力探测，404 / 405 表示「没有」；mock 专门注册了它，免得落到 501 被当成「有」。
- `POST /observability { action: "test" }` 在草稿与已保存配置都没有 projectId 时回兜底值 `p-mock`。
- Manager 的 `config` 原样存、原样回，空值的键去掉，不补缺省值（种子里的 `default` Manager 自带三项）。
- `GET /projects/:id/events` 第 1 页是最早的事件（前端 lib 的注释如此约定）；`workflow` 的 `values.task_count` 用归一化后的状态名做键。
- 技能 zip 的条目时间取对象的 `lastModified`（没有则取 mock 时钟），所以同一份内容每次下载逐字节相同。
- `PATCH /__mock/state/workerRuntime` 写进 `objects` 的对象立刻并入主桶。
- 各域自拟的错误文案（`human x not found`、`worker not running` 等）与 ID 格式（`"rev-N"`、`c-<name>`、任务 id…）。前端只是原样显示或不读，清单在各域文档的偏差一节。

**免登录路径（与源 middleware 一致的部分，以及不一致的部分）**

- 免登录前缀与源相同：`/api/agentteams/setup/ensure-ai`、`/setup/backends`、`/mode`、`/healthz`。源用 `startsWith` 匹配，所以 `/mode` 这个前缀把 `/models/probe` 与 `/model-access-tables` 也放了进去——mock 照搬，这两条未登录可访问，且不注入身份。
- 不一致：免登录前缀下 mock 没有的路径回 501（源是 404）。
- 「无状态部署 + 服务端自带凭据」这种组合没有建模。
- 旧路径 `/dashboard` 的重定向没有验证。

**预装的示例插件**：`mock-sample`（见 3.6）。原版没有预装插件，`agentteams-docs/parity/B2c-plugins.md` 里写的「服务端没有插件」指的是原版，不是这个 mock 的缺省种子。

**没有模拟的**：Docker 面的审批审计；源的「插件要求的 Dashboard 版本」门槛；homeserver 白名单；`?controllerUrl=` 等多后端参数。

### 8.3 已知会走偏或走不到的前端分支

冷读前端代码时核对过「自定行为」里前端真的读了并据此分支的字段。形状不对的已经改了 mock 并补了测试（`test/integration-coldread.test.ts`）；下面是**没有改**的——要么真实后端的行为不知道，改了也只是换一种猜法，要么只影响文案。验收时遇到这些现象不要记成前端缺陷，也不要据此判断前端正确。

会走到一个与真实环境可能不同的分支：

| 位置 | 现象 | 原因 |
| --- | --- | --- |
| 空种子下 `POST /gateway/consumers/manager/bind` | 404 `consumer not found`，「配置 Manager 模型」流程在这一步失败 | 空种子没有 `manager` 消费者。缺省种子不受影响 |
| 千锻回滚、查构建 | 「没有可回滚的备份」「构建不存在」回 404，前端把千锻的任何 404 / 405 显示成「控制器不支持该千锻端点…需升级 Controller」 | 真实 connector 用什么状态码不知道 |
| 调用链 `tr-0001` 的「查看上游 Worker Trace」 | 点开是「Trace 不存在」 | 种子里的上游 trace id 没有对应的调用链 |
| 任务取消 | 种子里 `failed` 的任务显示取消按钮，点了回 409 | mock 对 `cancelled / completed / failed` 回 409；前端隐藏按钮的集合是 `completed / revision / blocked / cancelled` |
| alpha 团队的模块「对齐版本」 | 永远对不齐 | 成员 `reviewer` 是 Sleeping，安装回 200 但它在 `failed` 里，前端不读这个字段。把 `workerRuntime.offline.reviewer` 设成 `false` 可以绕开 |
| `GET /workers/:name/loops/status` | 每个 qwenpaw Worker 都回 200 `{ state: "idle" }`，「404 则隐藏这一行」的分支走不到 | 没有按 Worker 区分有没有 loop |
| `POST /managers/:name/plugins/install` | 提示里带「（1 个成员）」 | 应答带了 `updated: [name]` |
| 渠道 schema | 内置的 `matrix` 渠道带 `config_fields`，前端的内置模板用不上 | 种子如此 |
| `PUT /teams/:name` | 「描述未生效」「空闲超时未生效」两条提示出不来 | mock 总是应用并回显这两个字段 |
| 项目的暂停 / 恢复 / 重规划 / 取消 | 应答里没有 `tasks_detail`，前端把应答写进缓存后有一瞬间任务明细为空，随后的刷新会补上 | 应答用的是不带明细的视图 |
| loops 422、coding-cli 404、member-config 400 | 原因放在 `detail` 字段里，前端的通用错误提取不读它，只显示状态码级别的提示 | 字段名是 mock 选的 |
| member-config 回滚 | 409 的 `code: "unknown_rev"` 前端不认识，显示成 `HTTP 409: unknown_rev` | 界面上到不了这条 |
| 任务看板种子 | 项目行带 `teamId`、失败任务带 `completedAt` | 源的处理函数不会产出这两个字段 |
| 千锻注入预检 | `targets[].prev_provenance` 从不出现 | 没有造这个数据 |

用现有开关造不出来、所以**无法用这个 mock 验收**的前端分支：

- 旧 Controller 的 404：团队 attention、coding-runs 列表、`GET /gateway/consumers` 的 404 / 405。（这些只能用 5.1 的故障注入硬塞一个状态码。）
- `GET /workers?fields=` 的 400 回退；`/model-access-tables` 的 500；Higress Console 的 503；runtime-config / restart / member-config / manager 插件在非 embedded 下的 503；`412`；bridge 安装的 409 / 503。
- 项目事件的 `cursor_expired`；裸项目 id 有歧义时的 409；可观测配置 `revision === "environment"`；以 `-failed` 结尾的审计 action；Manager 日志的 `level: "error"`。

需要验这些分支时，用故障注入（5.1）按路由名返回指定的状态码与 body，是目前唯一的办法；body 的形状要自己照源写。

### 8.4 命名、简化与取舍

**命名与种子取值**

- 盘点 01 的例子用 `@x:mock`、`http://mock-matrix`、`team-a`；本服务统一用盘点 05 §8.5 的 `@x:agentteams.local`、`http://agentteams-controller:6167`、团队 `alpha` / `beta`。无状态身份的 `teams` 因此是 `["alpha"]`。
- 登录签发的 token 是 `mx-<用户名>` / `D-<用户名>`；盘点 05 §8.5.1 的 `mock_tok_*` 作为种子 token 同时有效。
- `operator / viewer / l1 / l2 / l3` 不在盘点 05 的夹具里，本服务为它们补了 Matrix 用户并加入 `!lobby`，否则登录后聊天页是空的。
- 盘点 03 §12 的示例夹具用的是另一套名字（`alice-dev`、`alpha-team` …），cluster-status 例子是 8 / 3 / 5；本服务以 `SEED_DIRECTORY` 为准并在其上扩充，报 12 / 4 / 13。
- Manager 的 CR 名是 `default`，而它的 Matrix 用户是 `@manager`（盘点 05 §8.2 如此约定）。
- 密码规则 = 第 2 节的账号表（盘点 05 §10 列为未确定项）。

**骨架**

- 未实现的路径先回 501，**早于**登录守卫与无状态的 `STATIC_MODE_UNAVAILABLE` 判定（为了一眼看出是 mock 没做）。
- 源的两个 RBAC 助手在「无身份」时放行（依赖 middleware 兜底）；本服务一律回 401。
- 请求日志与故障规则 `match.path` 用的是**未解码**的路径（`%21coder%3A…`）；按房间筛选请用 `room_id`。
- 无状态模式的降级前缀只实现了落在 middleware matcher（`/api/agentteams/*`）内的 8 个；`/api/higress` 等前缀的降级条目没有应用。

**reset 与时钟**

- 盘点 05 §9.1 要求 reset 后序号继续递增。本服务：真实时钟下如此（并记 `resetSeq`，旧 `since` 得到全量快照）；固定时钟下序号归零，使两次 reset 之后的响应逐字节相同。可用 `keepSeq` 显式指定。
- 固定时钟下事件时间戳按房间单调递增，跨房间可能相同；需要区分时用 `/__mock/clock` 拨表。
- 定时器（长轮询超时、机器人延迟、故障到期、Human / Manager 的过渡态、重启的等待）走真实时间，不受模拟时钟影响。Worker / Team 的过渡态两种方式都会落地：真实时间到点（固定时钟下也一样），或者用 `POST /__mock/clock { advance_ms }` 把模拟时钟拨过到期点。

**登录 / 会话**

- `nolevel` 账号登录成功（源在这种情况下回 `401 Invalid Human identity`）。这是为了能复现盘点 01 的 E8「会话里没有级别」场景；session 接口不返回 `level`。
- Console `misconfigured` 的 503 分支没有模拟。
- cookie 从不带 `Secure`（本服务只跑 http）。
- Controller token 会话的 session 接口报 `mode: "matrix"`（与源的映射一致：只有 `higress` 单列）。
- 源的 homeserver 校验（`lib/homeserver-allowlist.ts`：`MATRIX_HOMESERVER_ALLOWLIST`、屏蔽后缀、私网限制）没有模拟：任何合法的 http(s) URL 都接受，只有 `http://down` 表示不可达。

**Matrix**

- 自动回复缺省**开启**（盘点 05 §9.4 写的是可选、缺省关闭）。关闭：`AT_MOCK_AUTOREPLY=0` 或 `POST /__mock/config { "autoReply": false }`。
- 机器人回复前的 typing 变化占用一个全局序号，所以事件 ID 会跳号（如 `$ev_256` 之后是 `$ev_258`）。
- 未读数只为真人成员维护。
- `account_data`（`m.fully_read`）只出现在全量快照里。
- 撤回后服务端立即清空目标事件的 `content`；sync 只下发 redaction 事件，客户端重新拉 `/messages` 才看到清空后的内容。
- 未知房间回 `404 M_NOT_FOUND "Room not found"`，非成员回 `403 M_FORBIDDEN "User not in room"`。真实 homeserver 对未知房间回什么没有核实。
- 读别人的 read-marker、替别人发 typing → 403；`delete-devices` 遇到不认识的 device → 404。这三处源只是透传上游，状态码是本服务的选择。
- 媒体路由忽略缩略图尺寸参数，一律返回原文件。
- `/send` 只保留源路由白名单里的字段。

**Dashboard / Higress / self-update**

- 插件接口用会话身份判定管理员；zip 里的文件按条目路径原样存放。
- Higress：PUT 是在已存对象上合并；重名 409、不存在 404 的文案是本服务的选择（盘点 05 §10 列为未确定项）；`authDisabled` 下按 local-admin 放行。
- self-update：各分支由 `/__mock/config` 的 `selfUpdate.mode` 决定（`uptodate / success / busy / github-down / no-asset / stuck`）；成功后多久生效由 `apply_after_ms` 决定；403 文案是本服务的选择。

**后端地址探测（setup 与 `GET /infrastructure`）**

- 连通性探测不发真实请求，按主机名判定：含 `down` → 不可达；含 `auth` → `已连通，HTTP 401（需鉴权）`；含 `slow` → 连通但耗时 900 ms；其余 → 连通（耗时由 URL 决定，可复现）。Controller 被置为不健康时它的地址同样不可达。协议推断（没写 `http://` 的地址）用同一套规则。
- 探测目标只拒绝云元数据地址（`169.254.*`、`metadata.google.internal`、`metadata`）→ `403 host-not-allowed`；源的环境变量白名单没有模拟。
- `POST /api/agentteams/setup` 的字段校验文案是本服务自拟的（源把请求体原样转给 Controller）。
- Controller 不可达时，`setup/status` 与 `setup` 把 502 的说明文字包成 `{ error: <文字> }`。

### 8.5 未确定项

盘点 05 §10 列出的未确定项本服务都没有自行裁决，取值仅为占位，主要有：

- 真实 homeserver 的 server name、房间 ID 规则、对过期 `since` 的响应、上传大小上限与超限错误体、`download=true` 的实际效果。
- `/relations` 的 chunk 是否包含对话题回复的编辑事件（本服务：不包含）。
- `org.agentteams.run` 块、附件关系事件、Tool Guard 与生命周期通知的完整格式（夹具只覆盖了盘点 05 §8.5 用到的形态）。
- Manager 实际上报的 `runtime`。
- `/api/dashboard/plugins` 在无状态部署下的行为。
- 盘点 05 §8.5 夹具的「预期渲染」是按源码规则推导的，没有在真实 Dashboard 里逐条目视验证。

各域自己的未确定项：b4a §5、b4b §6、b4c §5、b4d §6、b5a §6、b5b §6。

---

## 9. 不保证的事，以及没有验证过的东西

**不保证**

- **与真实 Controller / 千锻 connector / homeserver / Higress Console / MinIO / Nacos 的行为一致。** BFF 这一层（`src/app/api/**` 里看得到的校验、状态码、应答包装、审计规则）是照源写的；BFF 透传给上游的那部分——上游回什么字段、什么状态码、什么文案、多久完成——除了盘点文档与前端代码里能推出来的，都是 mock 定的（8.2、8.3 与各域文档的偏差一节）。
- **性能与时序。** 过渡态时长、探测耗时、安装进度都是可调的常数，不反映真实耗时。没有并发控制、没有限流（除非用故障注入造 429）。
- **持久化。** 纯内存，进程重启或 reset 即清零。
- **安全性。** 密码是明文常量，`/__mock/*` 不鉴权，探测类接口不发真实请求。不要把它暴露到本机之外。
- **错误文案逐字一致。** 源里写死的文案照抄了；上游透传的文案是自拟的。
- **前端在这个 mock 上通过 ≠ 在真实后端上通过。** 尤其是 8.3 列的分支。

**没有验证过**

- 预装的示例插件**没有在真实浏览器里配合新前端跑过**。做过的是：自动测试（清单、入口、五个扩展点的登记与卸载，`test/integration-plugin.test.ts`），以及一次性的手工检查——起真实进程取回入口文件，用 Vue 3.5 的服务端渲染把页面 / 仪表盘组件 / Worker 详情区块渲染出来。宿主加载器（`loadServerPlugins` → 各挂载点）这一段没有走过。
- 没有用真实浏览器 + 新前端联调过任何页面。验证手段是单测（`app.request()`）加真实进程上的 curl 走查（每条已注册路由各打一遍，`/__mock/unimplemented` 为 0）。
- 冷读核对的范围是 `/api/agentteams/*` 的调用方；`/api/higress`、`/api/matrix`、`/api/auth`、`/api/dashboard` 的调用方没有按同样的方式核对。Workers、Teams、千锻、任务、项目、调用链、审计、Managers、coding-runs 这些页面核对时 Vue 版还没写完，依据的是原版 React 组件，Vue 页面落地后要重看。
- SSE（问天诊断、Nacos 事件）是读处理函数核对的，没有端到端驱动过。
- 8.3 里凡是写「真实后端的行为不知道」的条目，以及 8.2 的全部条目，都没有对照过真实环境。
- `scripts/reference-proxy.mjs` 只对一个桩上游做过冒烟测试，**没有接真实的 Next dev server 跑过**。

---

## 10. 参照对比代理（可选）

`scripts/reference-proxy.mjs` 让原版 Next 界面也打到本服务，便于与新界面逐页对照：

```bash
pnpm -C apps/agentteams-mock start                         # 1. mock（8787）
# 2. 在源工程的副本里启动 Next dev server（3000）。不要在只读的 ref/ 目录里跑，会写入 .next
node apps/agentteams-mock/scripts/reference-proxy.mjs      # 3. 打开 http://127.0.0.1:8788
```

- `/api/*`、`/plugins/*`、`/__mock/*` → mock；其余（页面、`_next`、HMR WebSocket）→ Next。
- 环境变量：`AT_PROXY_HOST` / `AT_PROXY_PORT`（缺省 `127.0.0.1:8788`）、`AT_MOCK_ORIGIN`、`AT_NEXT_ORIGIN`、`AT_BASE_PATH`。
- 浏览器中止的请求会传到上游（切房间时被取消的长轮询不会留在 mock 里）。
- 预装的 `mock-sample` 是 Vue 契约的插件，入口一上来就从宿主全局取 Vue 运行时，原版（React）宿主不提供。原版界面加载它时会怎样没有试过；用这个代理对照原版时建议先 `DELETE /api/dashboard/plugins/mock-sample`，或用空种子。

---

## 11. 目录结构

```
src/
  server.ts            进程入口（读环境变量、监听、信号处理）
  app.ts               createMockApp()：单测与 server.ts 共用
  context.ts           MockContext（路由拿到的 ctx）与 reset
  types.ts             Ctx / Handler / Identity …
  http/                注册器与请求管线（registrar）、守卫与 RBAC（guards）、身份解析、故障、请求日志、响应助手、定时器
  matrix/              同步引擎（engine / sync）、机器人（bot）、新建资源时的建房规则（provision）
  state/
    index.ts           slice 表（14 个）
    clock.ts           模拟时钟
    events.ts          资源事件（worker.created / deleted / phase-changed / restarted / runtime-changed，team.*，human.deleted，manager.deleted）
    resource-lookup.ts 跨域只读查询（某个 Worker / Team 在不在、什么 phase）
    seed/              账号表、SEED_DIRECTORY、Matrix 夹具
    slices/            各域 slice 与种子
  routes/
    index.ts           注册顺序
    auth / system / matrix / dashboard / higress / self-update / mock-control
    resources/         entities（Worker / Team 主表与目录）、worker-config、worker-runtime、people
    platform/          models-assets、projects-governance
docs/                  六份域文档（第 12 节）
test/                  vitest，48 个文件；helpers.ts 提供 createTestApp / Client / loginAs …
                       <域>-*.test.ts 是各域自己的约定，integration-*.test.ts 是跨域联动
scripts/               extract-matrix-fixture.mjs（从盘点 05 抽夹具）、reference-proxy.mjs
```

---

## 12. 域文档索引

每份文档的结构相同：端点逐条说明 → 种子明细 → 开关全表 → 与源 / 盘点的偏差和自定的简化 → 未确定项。

| 文档 | 范围 |
| --- | --- |
| [docs/b4a-entities.md](./docs/b4a-entities.md) | Worker / Team 主表、团队 attention、任务看板、AgentSpec、千锻、基础设施（盘点 03 §3、§6、§9.2–9.4、§10） |
| [docs/b4b-worker-config.md](./docs/b4b-worker-config.md) | Worker 配置面：runtime-config、member-config、runtime surface、loops、tools、coding-cli（盘点 03 §4） |
| [docs/b4c-people.md](./docs/b4c-people.md) | Humans（含文件区、回收站、配额、同步）与 Managers（盘点 03 §7、§8） |
| [docs/b4d-worker-runtime.md](./docs/b4d-worker-runtime.md) | Worker 运行面：渠道、会话与检查点、MCP、审批、工作区文件、Worker / 团队文件、技能、插件与团队模块、网关探测（盘点 03 §5、§6 部分、§9.1） |
| [docs/b5a-models-assets.md](./docs/b5a-models-assets.md) | 模型探测、SGLang、访问表、网关、MCP 登记表与目录、技能中心（含 Nacos）、对象存储（盘点 04 #1–#39） |
| [docs/b5b-projects-governance.md](./docs/b5b-projects-governance.md) | 项目与任务、编码执行记录、审计与回放、调用链与可观测、日志诊断、语音（盘点 04 #40–#76）；审计的写入接口也在这里（§3） |
| [CONTRIBUTING-ROUTES.md](./CONTRIBUTING-ROUTES.md) | 往 mock 里加路由的约定（注册、守卫、slice、事件、审计、测试） |
