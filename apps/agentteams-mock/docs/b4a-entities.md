# B4a：Worker / Team 主表与目录域（盘点 03 §3、§6、§9.2–9.4、§10）

Workers 核心、Teams（不含 files / modules）、team-tasks、agentspecs、millforge、infrastructure，共 31 条 route+method（millforge connector 的 12 条共用 3 个通配路由名）。以下路径都在 `/api/agentteams` 之下。

- 状态：`src/state/slices/resources.ts` + `resources/{types,seed-workers,seed-teams}.ts`（Worker / Team 主表、SOUL、attention、任务看板、时序开关）； `src/state/slices/catalog.ts` + `catalog/{types,seed-millforge}.ts`（agentspecs、millforge）
- 路由：`src/routes/resources/entities.ts` + `entities/{workers,teams,team-tasks,agentspecs,millforge,millforge-build,infrastructure,store,higress-guard}.ts`
- 测试：`test/b4a-*.test.ts`（4 个文件 93 条），跑法 `pnpm exec vitest run test/b4a-`

## 1. 端点

| 方法 路径 | 路由名 | 写权限 | 审计 | 测试文件 |
| --- | --- | --- | --- | --- |
| GET `/workers` | `workers.list` | - | proxy | b4a-workers |
| POST `/workers` | `workers.create` | create | proxy | b4a-workers |
| GET `/workers/:name` | `workers.get` | - | proxy | b4a-workers |
| PUT `/workers/:name` | `workers.update` | update | proxy | b4a-workers |
| DELETE `/workers/:name` | `workers.delete` | delete | proxy | b4a-workers |
| POST `/workers/:name/wake` | `workers.wake` | wake | proxy | b4a-workers |
| POST `/workers/:name/sleep` | `workers.sleep` | sleep | proxy | b4a-workers |
| POST `/workers/:name/ensure-ready` | `workers.ensure-ready` | ensure-ready | proxy | b4a-workers |
| POST `/workers/:name/restart` | `workers.restart` | wake | 编排的每一步各记一条 | b4a-workers、integration-lifecycle |
| GET `/teams` | `teams.list` | - | proxy | b4a-teams |
| POST `/teams` | `teams.create` | create | proxy | b4a-teams |
| PUT `/teams/:name` | `teams.update` | update | proxy | b4a-teams |
| DELETE `/teams/:name` | `teams.delete` | delete | proxy | b4a-teams |
| GET `/teams/:name/attention` | `teams.attention` | view | proxy | b4a-teams |
| GET `/team-tasks` | `team-tasks.list` | - | 无 | b4a-teams |
| GET `/agentspecs/nacos/list` | `agentspecs.list` | - | 无 | b4a-catalog-infra |
| GET `/agentspecs/nacos/detail` | `agentspecs.detail` | - | 无 | b4a-catalog-infra |
| GET `/millforge/index` | `millforge.index` | - | proxy | b4a-millforge |
| GET `/millforge/{source,packs,injections,packs/:pack/file}` | `millforge.connector.read` | - | 无 | b4a-millforge |
| PUT `/millforge/source` | `millforge.connector.put` | 3 级（levelOnly） | 无 | b4a-millforge |
| POST `/millforge/{import,inject,rollback}` | `millforge.connector.post` | 3 级（levelOnly） | 无 | b4a-millforge |
| POST `/millforge/{compile,inject/preflight,prompt,parse-team-json}` | `millforge.connector.post` | - | 无 | b4a-millforge |
| GET `/infrastructure` | `system.infrastructure` | - | 无 | b4a-catalog-infra |

- `GET /teams/:name` 源里没有（`teams/[name]/route.ts` 只导出 PUT / DELETE）：回 405 空 body，与源一致。
- `POST /workers/:name/restart` 是 BFF 本地编排（源 `lib/worker-restart.ts`）：sleep → wake（最多 3 次）→ ensure-ready，每一步各记一条代理审计；源里的几段固定等待合成一次 `timing.restartMs`。Worker 技能上传成功后的自动重启走的是同一段编排。
- millforge 与源一样是一条通配路由加白名单：白名单外的路径 / 方法回 400 `{"error":"不支持的千锻端点"}`；源没导出的方法（DELETE / PATCH，以及 `millforge/index` 上 GET 之外的方法）回 405 空 body。
- 处理顺序：路径段校验（400）→ env 门（403，仅 Worker 创建 / 更新）→ 等级门（403）→ 外部 Higress 守卫（409 / 503，仅 Worker 创建 / 更新 / wake / ensure-ready）→ Controller 不可达（502）→ 请求体校验 → 业务。env 门与守卫是 BFF 本地拦截，不记代理审计。
- 等级：1 级只读；2 级另可 wake / sleep / ensure-ready / restart；3 级全部。非 3 级读 Worker 时 `env` 被去掉、`envEditable=false`。
- 写操作在后续所有读里可见（列表、详情、`?team=` 过滤、`/cluster-status` 计数、Team 的派生字段）。

## 2. 种子（`seed: 'default'`）

Worker 12 个（前 5 个与 `SEED_DIRECTORY` 同名，其余只在本 slice）：

| Worker | 覆盖的 UI 分支 |
| --- | --- |
| `alpha-lead` | Running、团队负责人、qwenpaw、遗留 `modelProvider`、env、暴露端口、skills / MCP、有 SOUL 与 SOUL 备份 |
| `coder` | phase `Ready`、openclaw、有 Matrix 房间 |
| `reviewer` | Sleeping 的团队成员、copaw |
| `tester` | Running、hermes |
| `beta-lead` | 只有负责人的团队、`agentStatus=disabled` |
| `gamma-lead` / `deployer` | 健康负责人 + `Failed` 成员（三行 `ImagePullBackOff` 报错、`version` 为空） |
| `delta-lead` | `Updating`（换镜像中） |
| `night-owl` | 无团队、Sleeping —— 唤醒 / 删除 / 入队的首选对象 |
| `legacy-bot` | `Stopped`、旧 Controller 的行：`containerManaged=false`、没有 env 与任务态字段 |
| `newbie` | `Pending`（一直停在创建中）、deepseek-harness |
| `scout` | 无团队、Running、openhuman |

Team 4 个：`alpha`（Active，全字段，3 条 attention：超时未决 / 未超时自由作答 / 已解决）、`beta`（Active，只有负责人，关掉互 @）、 `gamma`（Degraded）、`delta`（Failed，不投影 `peerMentions`）。Team 的 phase / leaderName / workerNames / readyWorkers / message 全部由成员 Worker 实时派生，不单独存。

任务看板 7 条任务（七种状态各一）+ 1 个项目；agentspecs 2 条（一条没有版本）+ 1 份 detail；millforge 2 个包（`millforge` 可用、`broken-pack` INDEX 解析失败）、三个通道的发布索引、1 条一成一败的注入历史。

`seed: 'empty'`：以上集合全空（millforge 的 `source` 与看板的桶名保留缺省值）。

## 3. 开关

`PATCH /__mock/state/resources`：

| 路径 | 作用 |
| --- | --- |
| `timing.{createMs,wakeMs,updateMs,deleteMs,teamPendingMs}` | 各段过渡的时长（缺省 4000 / 4000 / 4000 / 3000 / 4000）。到点由受管定时器结算，`POST /__mock/clock` 拨时钟后下一次请求也会结算 |
| `timing.restartMs` | `restart` 的真实等待时长（缺省 1500，测试里调小） |
| `toggles.ensureReadyUnsupported` | true = 旧 Controller，`ensure-ready` 回 404 |
| `taskBoard.bucket` = null / `taskBoard.error` | team-tasks 的「没配桶」/「对象存储出错」（都是 200 + `error`） |
| `workers.<name>.*`、`teams.<name>.*`、`souls`、`attention` | 直接改数据；主表被 PATCH 成数组也会被修回按名字索引 |

`PATCH /__mock/state/catalog`：`agentspecs.nacosConfigured`、`agentspecs.note`、`millforge.connectorReachable`（false → connector 域 503）、 `millforge.indexSupported`（false → index 404）。

`POST /__mock/deployment`：`controllerHealthy=false`（代理类路由 502；restart 502；infrastructure 的 controller 变红）、 `higressAdapterMode='external'`（Worker 写 / 唤醒前的模型别名守卫；infrastructure 的 `higress.mode`）、`mode='k8s'`（infrastructure 的 kubernetes 可用）、 `authMode='stateless'`（agentspecs 与 infrastructure 501）。

按名字触发的分支：

- millforge compile 的团队名以 `-fail` 结尾 → 422；以 `-overbudget` 结尾 → 编译成功但首个角色超预算，随后 inject 422。
- infrastructure 按后端地址的主机名模拟探测结果：含 `down` → 连不上；含 `noroute` → 网关 AI 路由 404；含 `auth` → Console 401。
- Worker 名长度不在 3–20 → 创建 400（MinIO access key 限制）。

## 4. 与源的偏差 / 简化

- 新建的 Worker / Team 有 Matrix 房间：建行时取好 `roomID` / `teamRoomID` / `leaderDMRoomID`，房间由 `src/matrix/provision.ts` 订阅 `worker.created` / `team.created` 后建出，删除时成员全部离开（规则是照种子夹具定的，源里这件事由 Controller 做，没有源码可对；见 README §8.2）。`PUT /teams/:name` 改成员不同步到房间。
- 多出来的 7 个 Worker、2 个 Team 只在本 slice，没有进 `SEED_DIRECTORY`（`test/matrix-routes.test.ts` 断言了目录的 MXID 全集）。
- Worker 已在别的团队时，Team 创建 / 更新回 409 `worker <n> is already a member of team <t>`（文案自拟，源由 Controller 决定）。
- 外部 Higress 守卫只做「别名是否有可用绑定」的判断，不模拟 Console 不可用时的 503。
- millforge：`core_skill` 只回报 `assigned`，不真的改 Worker 的 skills；注入进已有负责人的团队时，第二个 `team_leader` 降为 `worker`；import 生成的包内容固定（9 个文件）。
- agentspecs detail 取不到内容统一回 502 `AgentSpec 内容为空`。
- infrastructure：探测结果是按主机名模拟的；external 模式下与内置缺省相同的地址视为「未配置」；kubernetes 版本 `v1.31.0` 是编的；MinIO `buckets` 恒为空数组。
- `fields=spec` 的 `Vary` 头会被 mock 的 CORS 中间件追加 `Origin`（源是 `Authorization, Cookie`）。

## 5. 未定 / 留给别人

集成收尾之后的现状（测试在 `test/integration-{lifecycle,delete,matrix}.test.ts`）：

- 主表发三个运行期事件：`worker.phase-changed`、`worker.restarted`（唤醒落地、换镜像落地、两条重启路由）、`worker.runtime-changed`；配置面的 `pendingRestart`、运行面与可观测的「没在运行」都据此 / 据 phase 联动。直接 `PATCH /__mock/state/resources` 改主表不发事件。
- Team 删除发 `team.deleted`（带两个房间 ID）：attention、`teams/<name>/` 对象、Human 的授权引用、两个房间清掉；成员 Worker 留下并脱离团队； **项目、任务看板、trace 不动**（源是纯代理，盘点只列了 attention / files / modules，没有依据说上游会联动）。
- Worker 删除是异步的：`worker.deleted` 在 `deleteMs` 到点后才发，窗口内该 Worker 仍在列表里、读照常、主表的写与两条重启回 409、其它域的写被接受但随删除一起丢掉。到点的迁移在**任何** `/api/*` 请求之前结算（不含 `/__mock/*`），所以拨完时钟后各域看到的是同一个状态。
