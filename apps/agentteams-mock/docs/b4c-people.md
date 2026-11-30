# B4c：Humans 与 Managers（盘点 03 §7、§8）

Human CRUD、个人文件区（文件 / 回收站 / 配额 / 同步）、Managers，共 29 个路由名（HEAD 复用 GET 处理器，另计 2 个 method）。以下路径都在 `/api/agentteams` 之下；除 `managers.logs` 外注册时都带 `audit: 'proxy'`。

- 状态：`src/state/slices/people.ts` + `people/{types,bytes}.ts`
- 路由：`src/routes/resources/people.ts` + `people/{shared,humans,human-files,file-store,managers,external-guard}.ts`
- 测试：`test/b4c-{humans,human-files,managers}.test.ts`（19 + 34 + 33 = 86 条），跑法 `pnpm exec vitest run test/b4c-`

## 1. 端点

写权限列：`L3` = 源 `serverSide` 守卫（1 / 2 级 403）；`level-only` = 源 `levelOnly` 守卫；`本人` = 文件区属主或 3 级。

| 方法 路径 | 路由名 | 写权限 | 测试文件 |
| --- | --- | --- | --- |
| GET `/humans` | `humans.list` | - | b4c-humans |
| POST `/humans` | `humans.create` | L3 `create team *` | b4c-humans |
| GET `/humans/:name` | `humans.get` | - | b4c-humans |
| PUT `/humans/:name` | `humans.update` | L3 `update team` | b4c-humans |
| PATCH `/humans/:name` | `humans.patch` | L3 `update team` | b4c-humans |
| DELETE `/humans/:name` | `humans.delete` | L3 `delete team` | b4c-humans |
| GET `/humans/:name/files` | `humans.files.root` | 本人 | b4c-human-files |
| GET / HEAD `/humans/:name/files/[...path]` | `humans.files.read` | 本人 | b4c-human-files |
| PUT `/humans/:name/files/[...path]` | `humans.files.write` | 本人 | b4c-human-files |
| POST `/humans/:name/files/[...path]` | `humans.files.post` | 本人 | b4c-human-files |
| DELETE `/humans/:name/files/[...path]` | `humans.files.delete` | 本人 | b4c-human-files |
| GET `/humans/:name/trash` | `humans.trash.list` | 本人 | b4c-human-files |
| DELETE `/humans/:name/trash/:id` | `humans.trash.purge` | 仅 3 级 | b4c-human-files |
| POST `/humans/:name/trash/:id/restore` | `humans.trash.restore` | 本人 | b4c-human-files |
| GET `/humans/:name/quota` | `humans.quota.get` | 本人 | b4c-human-files |
| PUT `/humans/:name/quota` | `humans.quota.set` | L3 `update team` | b4c-human-files |
| GET `/humans/:name/sync/status` | `humans.sync.status` | 本人 | b4c-human-files |
| GET `/humans/:name/sync/manifest` | `humans.sync.manifest` | 本人 | b4c-human-files |
| GET `/managers` | `managers.list` | - | b4c-managers |
| POST `/managers` | `managers.create` | L3 `create team *` | b4c-managers |
| GET `/managers/:name` | `managers.get` | - | b4c-managers |
| PUT `/managers/:name` | `managers.update` | L3 `update team` | b4c-managers |
| DELETE `/managers/:name` | `managers.delete` | L3 `delete team` | b4c-managers |
| POST `/managers/:name/gateway-probe` | `managers.gateway-probe` | level-only `update gateway.consumer` | b4c-managers |
| GET `/managers/:name/model-status` | `managers.model-status` | - | b4c-managers |
| GET `/managers/:name/plugins` | `managers.plugins.list` | - | b4c-managers |
| POST `/managers/:name/plugins/install` | `managers.plugins.install` | L3 `update team` | b4c-managers |
| POST `/managers/:name/restart` | `managers.restart` | L3 `update team` | b4c-managers |
| GET `/managers/:name/logs` | `managers.logs` | level-only `manage container-log` | b4c-managers |

文件路由的 URL 形态与源客户端 `human-files-api.ts` 一致：

- 根目录 `GET …/files/`；子目录 `GET …/files/<dir>/?list=1`；递归 `GET …/files/[<dir>]?recursive=1&limit=&cursor=`（响应带 `nextKey` 表示还有下一页）。
- 「新建文件夹」的占位对象 `<dir>/.keep`：非递归列表里不出现（空文件夹的 `entries` 是 `[]`），递归平铺里仍然列出（整目录删除 / 下载要拿到全部对象）。
- 字节读写删 `…/files/<逐段 encodeURIComponent>`；服务端从原始 pathname 逐段 `decodeURIComponent`，所以中文、空格、`#`、`%`、`+`、`%2F` 都按源的方式往返。
- 下载 / HEAD 头：`Content-Type`（按扩展名）、`Content-Length`、`ETag`、`Last-Modified`、`Accept-Ranges: bytes`、`Content-Disposition: attachment; filename="<ASCII 回退>"; filename*=UTF-8''<编码名>`。
- 并发：PUT `If-Match` 不符 / 文件不存在 → 412 `precondition_failed`；PUT `If-None-Match: *` 文件已存在 → 412；GET / HEAD `If-None-Match` 命中 → 304；GET `If-Match` 不符 → 412；`Range` → 206 / 416，`If-Range` 不符回全量。
- 删除是软删：响应 `{trashId}`（目录另带 `trashIds`），恢复 `POST …/trash/<id>/restore/[?overwrite=1]`，原路径被占用且未带 overwrite → 409。
- 错误体：文件类 `{code, message}`，Human / Manager 类 `{message}`，BFF 本地校验 `{message:'path is required'}` / `{error:'非法 Manager 名'}`。

## 2. 种子

- **Humans 13 人**，顺序 `admin, alice, observer, operator, viewer, l1, l2, l3, legacy, nolevel, timeout, wang-pending, zhao-failed`。前三个来自 `SEED_DIRECTORY`，其余在 slice 里补齐，与登录账号一一对应。覆盖：`systemAdmin` 行（admin）、三种 phase（`wang-pending` Pending、`zhao-failed` Failed 带 message）、缺 `permissionLevel`（nolevel、zhao-failed）、`modelAccess` / `workspaceAccess`（alice）。注意 CR 的 `permissionLevel` 与 Dashboard 等级方向相反（l1 = CR 1 级 = Dashboard 3 级）。
- **文件区**：
  - `admin`：多层目录 + 中文名（`docs/设计方案.md`、`docs/api/v2/changes.txt`）、PNG、二进制 `bin/model.bin`、空目录 `drafts/`；回收站 2 条；配额 1 GiB、`quotaFiles` 1000；无同步记录。
  - `alice`：`readme.md`、`docs/guide.md`、空目录、9 MiB 的 `big/dataset.bin`（不存内容，读时按 `i % 251` 生成）；回收站 2 条（其中一条的原路径仍被占用，用来测 409 / overwrite）；配额 1 GB；有同步 status + manifest。
  - `observer`：配额 0（任何非空写入 413）。其余人文件区为空、无配额限制。
- **Managers 2 个**：
  - `default`：Running、`qwen3-max` / `qwen`、openclaw、回显 spec（soul / agents / skills / mcpServers / env / config）、5 行日志、1 个插件 `teamharness@0.1.0`。
  - `legacy-mgr`：Failed / Stopped、未配模型、copaw（「升级」按钮）、不回显 spec、没有容器日志（logs 404）、没有插件读端点（plugins 404）。
- `seed: 'empty'`：humans / managers / 文件区全空。

## 3. 开关（`PATCH /__mock/state/people`，body `{switches:{…}}`）

| 开关 | 默认 | 作用 |
| --- | --- | --- |
| `humanPutStatus` | `200` | 设为 `404` / `405` 时 `PUT /humans/:name` 直接回该状态，验证客户端的 PATCH 回落 |
| `syncMissing` | `'zero'` | 没有同步记录的人：`zero` = status 200 零摘要 + manifest 404；`not_found` = 都 404；`unsupported` = 都 405 |
| `transitionDelayMs` | `1500` | Human Pending → Active、Manager 创建 / 重启 Pending → Running 的延迟（真实毫秒） |
| `probeFailuresAfterModelChange` | `0` | 改 Manager 模型后 gateway-probe 先失败 N 次（`gateway returned HTTP 503`，在客户端重试集合内）再成功 |
| `storageUnavailable` | `false` | 文件 / 回收站 / 配额接口一律 503 `storage_unavailable`（同步不受影响） |
| `maxFileBytes` | `67108864` | 单文件上限，超过 413 `size_exceeded` |

同一个 PATCH 也能直接改数据：`humans.<name>.*`、`fileAreas.<name>.{objects,trash,quotaBytes,sync}`（`objects.<path>.content` 是 base64）、`managers.<name>.*`、`managerSpecs` / `managerLogs` / `managerPlugins`（删掉某个 Manager 的键 = 不回显 spec / 容器不存在 / 不支持插件读端点）。其它相关控制面：`POST /__mock/deployment {controllerHealthy:false}`（全部 502）、`{higressAdapterMode:'external'}`（Manager POST / PUT 的两道模型守卫）。

## 4. 与源 / 盘点的出入，以及自己做的简化

对照源保持一致的部分：RBAC 动作与 403 体、`restart` / `logs` 的名字校验先于 RBAC、`logs` 的 tail 截断（默认 300、上限 2000）与 Docker 404 文案、`default` 用共享容器名 `agentteams-manager`、PUT / DELETE 空路径 400、外部 Higress 守卫的顺序与文案（别名可用性判定从 `lib/model-bindings.ts` 裁剪移植，放在 `people/external-guard.ts`）。

出入与简化：

1. `SEED_DIRECTORY` 没动，13 个 Human 里有 10 个只在 slice 里补 → `cluster-status.totalHumans` 是 13（已改 `test/platform-misc.test.ts` 里对应的两处期望）。
2. 同步缺省行为取源注释里的「现行 Controller」（status 零摘要 + manifest 404），盘点写的是 404；用 `syncMissing` 切换。
3. 预签名上传 / 下载不实现：`?presign=1` 与 `/commit` 回 404，客户端自动回落直传 / 直下。
4. `quotaFiles` 只存不校验；配额只算现存对象，回收站不占配额；恢复回收站条目受配额约束。
5. 删除目录 = 递归软删，每个对象一条回收站记录；恢复后沿用原 ETag。
6. 新写入的 ETag 是 `"w<序号>"`，回收站 id 是 `<UTC 时间戳>-<十六进制序号>`，都是确定性的，不是内容哈希。
7. Controller 层的错误文案（`human x not found`、`name is required`、`quota exceeded` 等）是自拟的，源里只是透传。
8. 自拟的校验：删 `systemAdmin` 行 403；`permissionLevel` 只接受 1 / 2 / 3；`accessibleTeams` / `accessibleWorkers` 新增悬空引用 400；Manager `state` 只接受 Running / Sleeping / Stopped。
9. 自拟的联动：`team.deleted` / `worker.deleted` 事件会清掉 Human 上的授权引用；删 Human 发 `human.deleted`、删 Manager 发 `manager.deleted`，这两个事件**没有任何订阅方**：删 Human 后文件区 / 回收站保留（同名重建可见），团队里对它的引用、Matrix 账号与房间都不动；删 Manager 不动 Worker / Team / Human。新建 Human / Manager 也不建 Matrix 账号与房间。
10. Manager：`config` 按请求原样存（整对象替换，空值的键去掉，**不补默认值**——前端逐键比较请求与回读，补了会误报「配置未回读确认」）；只有种子里的 `default` 带三项默认值。`state` 改变不带动 `phase`；重启 Failed 的 Manager 仍回到 Failed；模型为空时 gateway-probe 回一个不在重试集合里的失败；没有插件表的 Manager 安装插件也回 404；日志 `level` 恒为 `info`（源解析器只产出 info）。
11. `default` Manager 的 runtime / model / provider（openclaw / `qwen3-max` / `qwen`）与盘点示例夹具不完全相同；行上没有 `leaderDMRoomID`。

## 5. 未确定

- 真实 Controller 对上面各种校验失败的状态码与文案（源只透传，无从对照）。
- 真实 Controller 的 ETag 格式、回收站 id 格式、目录删除的响应形状；`.keep` 占位对象到底由谁隐藏（前端 lib 注释写「列表隐藏该标记对象」，客户端代码自己不过滤，所以 mock 在服务端隐藏）。
- 真实 Controller 对 Manager `config` 是否补默认值。
- `PUT /managers/:name` 改 `state` 后 `phase` 的真实变化节奏；Manager 创建时的真实初始字段。
- `plugins/install` 的完整响应字段（按客户端读取的 `installed / loaded / updated / previous_version / target_version` 返回）。
- 外部 Higress 模式下「读不到 Console」只用「没有 `_hi_sess` cookie」模拟，没有模拟 Console 本身报错。
- 没有用真实前端页面联调，只有接口级测试和一次 curl 走查（二进制上传 → 列表 → HEAD → 下载比对 sha256 → 删除 → 回收站 → 恢复，文件名 `报告 #1 100%.pdf`）。
