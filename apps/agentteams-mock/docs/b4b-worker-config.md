# B4b：Worker 配置面（盘点 03 §4）

runtime-config / member-config / surface / loops / tools / coding-cli，共 22 条 route+method。以下路径都在 `/api/agentteams` 之下；路由名统一前缀 `workerConfig.`，注册时都带 `audit: 'proxy'`。

- 状态：`src/state/slices/worker-config.ts` + `worker-config/{types,fixtures,store}.ts`
- 路由：`src/routes/resources/worker-config.ts` + `worker-config/{shared,runtime-config,member-config,loops,tools,coding-cli}.ts`
- 测试：`test/b4b-*.test.ts`（5 个文件 96 条），跑法 `pnpm exec vitest run test/b4b-`

## 1. 端点

| 方法 路径 | 路由名 | 写权限 | 测试文件 |
| --- | --- | --- | --- |
| GET `/workers/:name/runtime-config` | `runtimeConfig.get` | - | b4b-runtime-config |
| PUT `/workers/:name/runtime-config` | `runtimeConfig.put` | update | b4b-runtime-config |
| POST `/workers/:name/runtime-config/restart` | `runtimeConfig.restart` | wake | b4b-runtime-config、b4b-member-config |
| GET `/members/:name/config` | `memberConfig.get` | - | b4b-member-config |
| PUT `/members/:name/config` | `memberConfig.put` | update | b4b-member-config |
| POST `/members/:name/config/rollback` | `memberConfig.rollback` | update | b4b-member-config |
| GET `/runtimes/:runtime/surface` | `surface.get` | - | b4b-member-config |
| GET `/workers/:name/loops` | `loops.list` | - | b4b-loops-tools |
| GET `/workers/:name/loops/status` | `loops.status` | - | b4b-loops-tools |
| GET `/workers/:name/loops/custom` | `loops.custom.list` | - | b4b-loops-tools |
| POST `/workers/:name/loops/custom` | `loops.custom.create` | update | b4b-loops-tools |
| PUT `/workers/:name/loops/custom/:mode` | `loops.custom.update` | update | b4b-loops-tools |
| DELETE `/workers/:name/loops/custom/:mode` | `loops.custom.delete` | update | b4b-loops-tools |
| GET `/workers/:name/tools` | `tools.list` | - | b4b-loops-tools |
| PATCH `/workers/:name/tools/:tool` | `tools.patch` | update | b4b-loops-tools |
| GET `/workers/:name/coding-cli` | `codingCli.probe` | - | b4b-coding-cli |
| GET `/workers/:name/coding-cli/:cli/settings` | `codingCli.get` | - | b4b-coding-cli |
| PUT `/workers/:name/coding-cli/:cli/settings` | `codingCli.settings.put` | update | b4b-coding-cli |
| POST `/workers/:name/coding-cli/:cli/install` | `codingCli.install` | update | b4b-coding-cli |
| GET `/workers/:name/coding-cli/:cli/install/:task_id` | `codingCli.get` | - | b4b-coding-cli |

coding-cli 的子路径与源一样是一条通配路由（`/coding-cli/:rest{.+}`）加白名单，所以 22 条 route+method 对应 19 个路由名；白名单外的路径 / 方法回 400 `{"error":"不支持的端点"}`。跨端点的内容（路由齐全、无 501、等级矩阵、生命周期清理、种子与重置）在 `b4b-cross.test.ts`。

处理顺序统一为：路径段校验（400）→ 等级门（403）→ controller 不可达（502）→ 业务。读端点只要求登录。等级：1 级只读；2 级另可重启（`wake`）；3 级全部。

## 2. 「存了真的生效」的几条主线

- **runtime-config**（仅 qwenpaw）：GET 带 `ETag: "rev-N"`；PUT 必须带 `If-Match`，缺 → 428，过期 → 409（体里带当前 `etag` 与 `current`），成功后 rev+1、再读即新值。
- **member-config**（openclaw / hermes）：PUT 体为 `{patch}`，可带 `?if-rev=`（过期 409 `stale_rev`）。字段按 surface 校验（未知键 422 `unknown_field`、类型 / 枚举不对 422 `invalid_value`，一个不合法整单不落盘）。surface 里 `applies: 'restart'` 的字段改了以后进 `pendingRestart`、`applied` 变 `pending`；改回运行值即消失；`POST …/runtime-config/restart` 之后清空。敏感字段读回恒为 `***`，提交 `***` 表示保留原值。
- **历史与回滚**：每次写入把被替换的版本存进历史（上限 `historyLimit`）；`rollback?rev=` 恢复该版本的值并签发新 rev，回滚本身也进历史、可再回滚。
- **tools**：PATCH `enabled` / `asyncExecution`，列表读回即新值。
- **loops**：自定义模式增删改；`/loops` = 内置模式 + 已启用的自定义模式。
- **coding-cli**：settings 深合并写入、密钥叶子读回脱敏；安装 / 卸载返回 202 + `task_id`，轮询到 `done` 后探测结果里的 `installed` / `version` 跟着变。
- **生命周期**：`worker.deleted` / `worker.created` / `worker.runtime-changed` 事件清掉该 Worker 的六张表与安装任务（同名重建、换 runtime 都从缺省值开始）； `worker.deleted` 还会把它从 `codingCliUnavailable` / `restartConflict` 两个名单里摘掉。`worker.restarted`（两条重启路由、唤醒落地、换镜像落地）清空 `pendingRestart`。
- **能力探测**：`GET /api/agentteams/loops/status`（不带 Worker 名，路由名 `capability.loopsStatus`）回 404 空 body——源里没有这个 route 文件，前端 `lib/capability-probe.ts` 据此判定「全局 loops 写入口不存在」。该路径上的其它方法在 mock 里是 405（源是 404）。

## 3. 种子

Worker 是否存在、是什么 runtime 只看 `findWorker`（主表归 B4a）；本切片各表以 Worker 名为键。

| Worker | runtime | 预置内容 |
| --- | --- | --- |
| alpha-lead | qwenpaw | runtime-config rev-1；6 个工具；自定义 loop `mode-a`；coding-cli 为 `{clis:[…]}` 形状（qwen-code 0.25.0、qoder 1.2.3 已装，opencode 未装） |
| coder | openclaw | member-config rev-1、已生效；coding-cli 为「以 CLI id 为键」的形状（qoder 1.1.71，鉴权来自环境变量） |
| beta-lead | openclaw | member-config 为「已写盘、待重启」（`gateway.port`、`channels.telegram.enabled`） |
| tester | hermes | member-config rev-1（hermes 字段集） |
| reviewer | copaw | 无配置面；coding-cli 回 404（面板显示「暂不可用」） |

- 静态目录：surface 两份（openclaw、hermes 各 7 个 face）、内置 loop 模式 2 个（goal、mission）。
- 其它任何 Worker（主表里的其余行、B4a 新建的、测试注入的）第一次被访问时按 runtime 懒创建通用缺省数据，不预置。盘点 §11.7 的原名（alice-dev / bob-qa / erin-fail / dave-lead）若出现在主表里，套用同一份具名夹具。
- `seed: 'empty'`：六张表全空、`codingCliUnavailable` 为空，只留静态目录；之后出现的 Worker 一律用通用缺省。

## 4. 开关

`PATCH /__mock/state/workerConfig`，体为 `{"switches": {...}}`（对象深合并，数组整体替换）。各张表本身也可以同样直接改，例如 `{"loopStatus": {"alpha-lead": {"state": "running"}}}`。

| 开关 | 缺省 | 作用 |
| --- | --- | --- |
| `codingCliUnavailable` | `['reviewer','legacy-bot','frank-old']` | 名单内的 Worker 其 coding-cli 全部端点回 404 `{"detail":"not found"}` |
| `restartConflict` | `[]` | 名单内的 Worker 重启回 409 `{"message":"conflict"}` |
| `historyLimit` | `20` | member-config 历史保留条数 |
| `unsupportedKeys` | `{}` | `{runtime: {key: reason}}`：这些键被「适配器拒收」，列进响应的 `unsupported`；整单都被拒回 422 `no_writable_keys` |
| `installPollsToDone` | `2` | 安装任务被轮询几次后落地 |
| `installDurationMs` | `3000` | 不轮询时，模拟时钟过这么久也落地 |
| `installFailVersion` | `'0.0.0-fail'` | 用这个版本安装 → 任务 `failed`（`exit_code: 1`、`stderr_tail`） |

## 5. 与盘点 / 源的偏离，以及自定的简化

源的 BFF 对这组端点基本是透传，Controller 一侧的行为源里看不到，下面凡标「自定」的都是 mock 的设定，不是源的事实。

1. runtime-config PUT 是**顶层键浅合并**：请求里出现的顶层键整个替换（嵌套对象与数组都不逐层合并），没出现的顶层键保留。依据是盘点 03（「顶层键浅合并进配置」）与前端 `lib/qwenpaw-runtime-config-model.ts`（先在本地把嵌套对象合并好再发，注释写明上游整体替换）；真实 Controller 的行为没有源码可对。
2. 重启真的重启主表里的 Worker：返回 `{name, phase}`，phase 回到 `Running`（`Failed` 的救不回来，原样返回），member-config 的待重启项清掉；代理审计记的是 Controller 的 `POST /api/v1/workers/<name>/restart`。
3. member-config 的 `pendingRestart` 由「当前值与运行值之差」算出（自定）；写入结果里的 `snapshot: {rev}`（被替换的 rev）、端口范围校验、历史上限 20 均为自定。
4. 回滚到未知 rev 回 **409 `unknown_rev`**（依源里的注释），不是 404；缺 `rev` 参数是 BFF 自己的 400。当前 rev 不在历史里，回滚到它也是 409。
5. loops：DELETE 按 **`update`** 判权（与源一致，不是 `delete`）。`/loops` 的条目带 `source: 'builtin' | 'custom'`、status 的体、非 qwenpaw 回 400（loops、loops/custom、tools）或 404（loops/status）均为自定。
6. coding-cli：两种探测形状都保留（alpha-lead 一种、其余一种），因为源的面板两种都解析。密钥键的识别规则（键名以 api_key / token / secret / password 结尾）、qwen-code 与 opencode 的 settings 路径、任务 ID 格式（`<cli>-<action>-<n>`）、落地规则（轮询 2 次或 3000 ms）均为自定。卸载只清安装状态，保留 settings。
7. `GET /runtimes/:runtime/surface` 对没有 surface 的 runtime（含 qwenpaw）回 404 `{"error":"unknown runtime"}`。
8. 代理审计：写请求到了上游才记一条；名字 / 路径段 / 端点白名单校验失败的 400 是 BFF 本地结束的，不记。member-config 的上游路径不在 `/api/v1` 下且带查询串（按源）。

## 6. 未确定 / 未验证

- 上面第 3、5、6、7 条涉及的响应体细节没有源可对照，前端对接时若与真实 Controller 不符，以真实为准改夹具。
- 404 / 409 等错误体的字段名（`message` / `error` / `detail`）在各端点间不统一，是照盘点与源的客户端解析逐个取的，未经真实 Controller 验证。
- 主表里未预置的 Worker 只有通用缺省数据；`legacy-bot` 靠缺省开关回 404，若 B4a 改名需同步改开关。
- 测试往主表注入 Worker 走的是 `PATCH /__mock/state/resources`（按名索引的 `workers`）；主表结构若再变，`b4b-cross` 的 `addWorker` 与 `b4b-runtime-config` 里的一处注入要跟着改。
