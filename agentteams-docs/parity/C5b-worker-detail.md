# C5b 对照表：Worker 详情面板与抽屉内各叶子面板

## 对外接口差异

React 的回调 prop 一律改成事件；受控对改成 `v-model:open`。「传不传决定行为」的可选函数仍是函数 prop（表中加粗）。`className` 一律改 `class`。

| 组件 | 原版 | 现在 |
| --- | --- | --- |
| `worker-detail-panel` | 具名导出 `WorkerDetailPanel`；props `worker` / `modelOptions` / `sessionIssue?` / `userLevel` / `className?` / `onClose?` / `onDm?` / `onChanged?` / `onDeleted?` | 默认导出；`worker` / `modelOptions` / `sessionIssue?` / `userLevel` 同名；`class`；**`onClose` / `onDm` 仍是函数 prop**（调用方写 `@close` / `@dm` 即可；不传 `onClose` = 头部不渲染「关闭」，不传 `onDm` = 私聊回落 hash 导航）；`@changed` / `@deleted` |
| `worker-mcp-panel` | `workerName` / `worker` / `workerTeam?` / `canEdit` / `onChanged?` | props 同名；`@changed` |
| `worker-skill-assign` | `worker` / `onSaved?` | `worker`；`@saved` |
| `worker-skill-upload-dialog` | `workerName` / `existingSkills` / `open` + `onOpenChange` / `onUploaded?` | `workerName` / `existingSkills`；`v-model:open`；`@uploaded` |
| `worker-tools-panel` | `workerName` / `runtime?` | 不变 |
| `tool-icons` | 同文件具名导出 `resolveToolIcon`（函数）与 `WorkerToolIcon`（组件，`runtime?` / `name` / `className?`） | `tool-icons.ts` 导出 `resolveToolIcon`；`tool-icons.vue` 默认导出图标组件（`runtime?` / `name` / `class?`，默认 `size-4`） |
| `worker-checkpoints-card` / `worker-plugins-card` / `worker-workspace-files-panel` / `worker-restart-effective-panel` / `worker-channels-panel` | `workerName` | 不变 |
| `worker-chats-panel` | `workerName` / `showKindTabs?` | 不变；非组件导出在 `worker-chats-panel.ts`（原版已有的 `spawnChatKey` / `isSpawnChat` / `buildSpawnChatRows` / `SpawnChatRow`，另多导出 8 个原模块私有的类型与 helper，供子 SFC 与测试共用） |

同一源文件里的多个组件拆成同名前缀子文件（SFC 一个文件一个组件）：

- `worker-detail-panel.tsx` → `worker-detail-panel.vue`、`worker-detail-panel-row.vue`（原 `Row`）、`worker-detail-panel-resource-card.vue`（原 `ResourceCard`，`@open`）
- `tool-icons.tsx` → `tool-icons.ts`、`tool-icons.vue`
- `worker-channels-panel.tsx` → `worker-channels-panel.vue`、`-field-control.vue`、`-health-dot.vue`、`-msg-line.vue`、`worker-channels-panel.ts`
- `worker-chats-panel.tsx` → `worker-chats-panel.vue`、`-list-header.vue`、`-chat-rows.vue`、`worker-chats-panel.ts`

## 范围

- 源：`ref/dashboard/src/components/dashboard/sections/workers/` 下 12 个文件（`worker-detail-panel`、`worker-channels-panel`、`worker-chats-panel`、`worker-checkpoints-card`、`worker-plugins-card`、`worker-mcp-panel`、`worker-skill-assign`、`worker-skill-upload-dialog`、`worker-tools-panel`、`tool-icons`、`worker-workspace-files-panel`、`worker-restart-effective-panel`）；源测试 9 个文件 79 条 `it`（其中 `worker-drawer.test.tsx` 9 条穿过抽屉验证本面板）；另有 `lib/ux-adapt.test.ts` 里读本面板源码的 1 条断言。
- 目标：`apps/web-antdv-next/src/agentteams/components/dashboard/sections/workers/` 同路径，共 37 个文件：19 个 `.vue`、3 个 `.ts`、15 个测试文件 442 例（源 79 条标题全部保留，`it.each` 按行展开；其余为新增）。
- 不在本批（按 1:1 路径 import，未改动）：`worker-approval-control`、`worker-env-card`、`worker-llm-tuning-panel`、`worker-model-dialog`、`worker-runtime-config-surface`、`worker-coding-cli-panel`、`qwenpaw-runtime-config-panel`、`../managers/manager-drawer-logic`、`mcps/mcp-selector`、`worker-drawer` 及其测试。

## 通用约定

- 网络只经 `@/lib/agentteams-api`、`@/lib/worker-config-apply`、`@/lib/worker-detail` 与 `@/core/request` 的 `atFetch`；实现文件里没有裸 `fetch`。
- 经 `agentteamsApi` / `apiUrl()` 的路径带尾斜杠（同原版，如 `/api/agentteams/workers/{enc}/`、`…/restart/`、`…/mcp/`）；面板里直接 `atFetch` 的路径不带（tools / checkpoints / workspace-files / channels / chats / `loops/status` / `observability`）。下表路径按实际发出的写。
- 首次加载统一是「挂载或 key 变化后 `setTimeout(0)` 再请求，卸载或变化时 `clearTimeout`」，对应原版 effect 里的同款写法。
- 装饰图标统一显式 `aria-hidden="true"`。
- 等级：`userLevel` 3 = 管理员（L1），2 = 团队负责人，1 = 成员。

## 对照表

### worker-detail-panel

源文件 `components/dashboard/sections/workers/worker-detail-panel.tsx`；目标 `worker-detail-panel.vue`（+ `-row.vue`、`-resource-card.vue`）。

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| worker-detail-panel.tsx | worker-detail-panel.vue | 写前读：挂载及 `worker.name` 变化时 `fetchWorkerDetail(name)`（`GET /api/agentteams/workers/{enc}/`，15s 缓存 + 并发去重）；`view = detail.name === worker.name ? detail : worker`；读取失败保留列表快照；换名时关卡片弹窗、清 `ensureReadyUnsupported` 与 loop 状态 | 已转写 | 只按名字重读，`worker` 引用变化不触发 |
| 同上 | 同上 | 头部：头像首字母大写；名称；角色徽章（`team_leader`/`leader` → 团队负责人，`worker`/`member` → 成员，`critic` → 评审，空 → 成员，其他原样）；StatusDot / PhaseBadge / RuntimeBadge；模型（空 →「未设置模型」）；传了 `onClose` 才有「关闭」按钮（`aria-label="关闭详情面板"`，44px） | 已转写 | 根节点合并调用方 `class` |
| 同上 | 同上 | 状态区（`aria-label="状态"`）：状态叙述（带 `title`）、心跳（空 →「未上报」）、最近活动 / 上次运行 / 上次完成（空 →「暂无」）、在跑任务（`null` →「暂无」，否则 `n 个`）；30s `useNowTick` 刷新相对时间 | 已转写 | |
| 同上 | 同上 | loop 预算：有 `roomID` 时 `GET /api/agentteams/workers/{enc}/loops/status?session_id=matrix%3A{roomID}`（no-store）；有 `state` 才显示行 `state · mode.name`；非 2xx / 抛错 / 无 roomID → 不显示 | 已转写 | 无轮询，同原版 |
| 同上 | 同上 | 模型卡（`aria-label="模型"`）：模型（空 →「未设置」）、`provider: modelProvider ‖ 目录里的 providerName ‖ -`；「编辑模型」打开 `WorkerModelDialog`；其 `saved` → 失效详情缓存 + 强制重读 + 发 `changed` | 已转写 | 不按等级门控，同原版 |
| 同上 | 同上 + `-resource-card.vue` | 资源卡列表：QwenPaw 13 张（运行配置、MCP、工具、技能、频道、审批模式、Coding CLI、工作区文件、环境变量与网关、LLM 调优、Worker 插件、会话、检查点），CoPaw 多一张「运行时升级」共 14 张；标题、描述文案与顺序同原版；非 QwenPaw 运行时的 MCP / 工具 / 技能 / 频道 / 审批描述为 `<运行时名> 配置面（surface 驱动）`；卡片是 `button[aria-label=标题]`，`min-h-11`，描述带 `title` | 已转写 | |
| 同上 | 同上 | 资源卡点击开大弹窗、内容懒挂载（D7）：未点开时不挂载任何面板、不发面板请求；点开只挂对应面板；关闭即卸载，再开重新挂载；弹窗 `h-[86vh] w-[min(96vw,960px)]`、移动端全屏；头部标题 + 描述 + 「关闭弹窗」（`×`，`h-11 w-11`）；内容区 `min-h-0 flex-1 overflow-y-auto px-5 py-4` 独立滚动 | 已转写 | 源 `worker-drawer.test.tsx` 的 `it.each(CARDS)` 13 张卡逐张验证 |
| 同上 | 同上 | 卡片 → 面板与入参：运行配置 = QwenPaw → `QwenpawRuntimeConfigPanel(workerName, canWrite)`，其他运行时 → `WorkerRuntimeConfigSurface(bucket='config')`；非 QwenPaw 的 MCP / 工具 / 技能 / 频道 / 审批 → 同一个 surface 组件带对应 `bucket`；QwenPaw（及空运行时）走各自面板：`WorkerMcpPanel(worker, workerName, workerTeam, canEdit)`、`WorkerToolsPanel(workerName, runtime)`、`WorkerSkillAssign(worker)` +「上传技能包」、`WorkerChannelsPanel`、`WorkerApprovalControl`、`WorkerCodingCliPanel(workerName, runtime, modelAliases)`、`WorkerWorkspaceFilesPanel`、`WorkerEnvCard(worker)`、`WorkerLlmTuningPanel`、`WorkerPluginsCard`、`WorkerChatsPanel(showKindTabs)`、`WorkerCheckpointsCard`；每个面板 `key` 含 Worker 名 | 已转写 | |
| 同上 | 同上 | 只读 / 等级门控：`canWrite = userLevel >= 3` 传给 QwenPaw 运行配置与 surface；MCP `canEdit = userLevel >= 2`；`team` 为空 → 不传 `workerTeam`；删除按钮与 Tracing 请求仅 `userLevel >= 3` | 已转写 | 休眠 / 唤醒 / 重启 / Ensure Ready / 编辑模型 / 升级不按等级门控，同原版（由后端鉴权） |
| 同上 | 同上 | 面板保存后回读：surface / QwenPaw 运行配置 / MCP 的 `changed`、技能分配 / 环境变量的 `saved`、模型弹窗 `saved`、上传弹窗 `uploaded` → `invalidateWorkerDetail` + `fetchWorkerDetail(name, {force:true})` + 发 `changed`；卡片描述随新详情更新（MCP 声明数、技能数、变量数）；重读失败保留当前展示 | 已转写 | Coding CLI 的 `changed` 只向上转发、不重读，同原版 |
| 同上 | 同上 | 写：休眠。Running 等非休眠态显示「休眠」；`POST /api/agentteams/workers/{enc}/sleep/`（无 body）；进行中两枚动作按钮禁用并显示「正在下发操作…」；成功 toast `Worker "name" 已休眠`，失效 `agentteams-cluster-status` / `agentteams-workers`；失败 toast `Worker "name" 休眠失败: <原因>` | 已转写 | 成功后面板自己不重读详情、不发 `changed`，同原版 |
| 同上 | 同上 | 写：唤醒。`Sleeping` / `Stopped` 显示「唤醒」；`POST …/wake/`；成功 toast `已唤醒`；失败 toast `唤醒失败: <原因>` | 已转写 | 同上 |
| 同上 | 同上 | 写：重启。`POST …/restart/`（无 body）；进行中按钮禁用 + 图标转圈、重复点击不再发；成功 → toast `Worker "name" 重启中` → 失效缓存 → 强制重读 `GET …/workers/{enc}/` → 界面显示新状态 → 发 `changed`；失败 → `toast.error(formatErrorMessage)`（含 `Worker 重启失败: <status> <原文>`），不重读、不发 `changed` | 已转写 | 重读失败时仍发 `changed`、保留旧展示，同原版 |
| 同上 | 同上 | 写：Ensure Ready。仅 `Pending` / `Stopped` 显示；`POST …/ensure-ready/`；成功 toast `已请求就绪`；404（旧 Controller）→ 失败 toast 且按钮从此隐藏（换 Worker 后复位）；其他失败按钮保留可重试；与休眠/唤醒共用 `actionPending` | 已转写 | |
| 同上 | 同上 | Tracing：仅 `userLevel >= 3` 时 `GET /api/agentteams/observability`（no-store）；`enabled` 为真取 `publicUrl ‖ langfuseUrl` 并去尾斜杠，渲染外链按钮（`target=_blank`、`rel="noopener noreferrer"`）；否则不显示；低等级不发请求 | 已转写 | |
| 同上 | 同上 | 私聊：`dmTargetFor(view)` 有值才显示；传了 `onDm` → 调 `onDm(mxid, roomId)`；没传 → `setHash(roomHash(roomId))`，无房间 → `hashForSection('chat')` | 已转写 | 走 `@/core/router-bridge` |
| 同上 | 同上 | 写：删除（仅 `userLevel >= 3` 有入口）。「删除」→ 确认框（标题 `删除 Worker name`、说明文案、取消 / 确认删除）→ `DELETE /api/agentteams/workers/{enc}/` → 成功：失效缓存、关确认框、调 `onClose`（若传）、发 `deleted`；失败 toast `Worker "name" 删除失败: <原因>`，409 团队占用走 `Worker "name" 属于团队 "X"，请先在团队详情中将其移出后再删除`；失败不发 `deleted`、不调 `onClose` | 已转写 | 确认按钮点击即关框（AlertDialogAction 默认行为），「删除中...」文案实际看不到，同原版 |
| 同上 | 同上 | 写：CoPaw → QwenPaw 升级（仅 CoPaw 有卡）。「运行时升级」卡 →「升级到 QwenPaw」（关卡片弹窗、开确认框）→「确认升级」→ `PUT /api/agentteams/workers/{enc}/`，body 仅 `{"runtime":"qwenpaw"}` → 成功 toast `Worker "name" 更新成功` → 强制重读 → 卡片切到 QwenPaw 文案、升级卡消失 → 发 `changed`；失败 toast `更新失败: <原因>`，不重读、不发 `changed` | 已转写 | 同上，「升级中...」实际看不到 |
| worker-drawer.test.tsx（9 条，展开 21 例） | worker-detail-panel.test.ts | 真实 `WorkerDrawer` + 真实面板 + 叶子面板桩与挂载计数 | 已转写 | `worker-drawer.test.ts` 属 C5a 且把面板整体桩掉，所以面板侧断言转写在这里；标题逐条保留 |
| lib/ux-adapt.test.ts（1 条相关） | worker-detail-panel.test.ts（2 例） | 读面板源码断言内容区类名 `min-h-0 flex-1 overflow-y-auto px-5 py-4`；另补 1 例渲染后类名与弹窗尺寸类断言 | 已转写 | M 侧没有 `lib/ux-adapt.test.ts`，断言放在本文件 |
| （无） | worker-detail-panel.test.ts（新增 74 例）、worker-detail-panel.save.test.ts（21 例） | 头部 / 状态区 / loop / Tracing / 私聊 / 按钮显示条件 / 卡片与懒挂载 / 门控矩阵 / 保存后回读；HTTP 层的休眠、唤醒、重启、Ensure Ready、删除、升级 | 已转写 | 新增 |

### worker-tools-panel 与 tool-icons

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| worker-tools-panel.tsx | worker-tools-panel.vue | 加载：`GET /api/agentteams/workers/{enc}/tools`（no-store）；加载中「内置工具加载中…」；404 → 占位横幅「当前无法加载工具设置…」；其他非 2xx → `加载失败：<message‖error‖HTTP n>` +「重试」；网络错误 → `加载失败：<message>`；空列表「该 Worker 未返回工具列表。」 | 已转写 | 重试期间沿用旧横幅，同原版 |
| 同上 | 同上 | 列表：名称、描述、「需配置」徽章（只提示，不展示配置内容）；两个开关 `aria-label="启用 <name>"` / `"<name> 异步执行"`；「刷新」重新 GET | 已转写 | |
| 同上 | 同上 | 写：切换启用 / 异步。`PATCH /api/agentteams/workers/{enc}/tools/{enc(tool)}`，头 `content-type: application/json`，body 仅单字段 `{"enabled":bool}` 或 `{"asyncExecution":bool}`；乐观更新；进行中全部开关禁用、行内转圈；成功提示 `<name> 已启用｜已停用｜已设为异步执行｜已设为同步执行`；响应带条目则合并，非 JSON 也算成功 | 已转写 | 保存后刷新重读显示新值有用例 |
| 同上 | 同上 | 失败回滚：非 2xx → 开关回到原值 + `修改失败：<message‖error‖HTTP n>`；网络错误 → 错误 message 原文 + 回滚 | 已转写 | |
| 同上 | 同上 | 只读：PATCH 403 → 回滚 + 提示「当前角色仅可查看，不能修改工具设置」+ 顶部横幅「当前角色仅可查看工具设置，不能修改。」+ 全部开关禁用，之后再点不发请求 | 已转写 | 面板不接收等级入参，只读态由 403 触发，同原版 |
| tool-icons.tsx | tool-icons.ts / tool-icons.vue | `resolveToolIcon(runtime, name)`：按运行时图标表取专属图标，未收录按名称分组兜底；永不渲染后端 emoji；包装 `span[data-testid="tool-icon-<name>"][aria-hidden]` | 已转写 | 映射表逐项照搬 |
| worker-tools-panel.test.tsx（9 条） | worker-tools-panel.test.ts（20 例） | 源 9 条 + 保存后生效 7 + 只读门控与加载边界 4 | 已转写 | |

### worker-checkpoints-card / worker-plugins-card（只读）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| worker-checkpoints-card.tsx | worker-checkpoints-card.vue | 并发 `GET /api/agentteams/workers/{enc}/checkpoints/status` 与 `…/graph?limit=20`（no-store）；任一 403/404/405 →「该 Controller 不支持检查点读取（需 QwenPaw ≥ 2.1）。」；任一 502/503 →「检查点暂不可用…」；其他非 2xx → `检查点读取失败：<status 响应的 error ‖ HTTP n>` +「重试」；网络错误同横幅 | 已转写 | 只有 graph 失败时详情显示 `HTTP 200`，同原版 |
| 同上 | 同上 | 就绪：空列表「暂无检查点（自动快照已开启，执行一轮后出现｜自动快照未开启）。」；否则徽章 共/自动/快照、自动快照状态、`· 已截断`、前 8 条（时间、kind 缺省 `auto`、HEAD 徽章、subject‖name‖ref）、workspace_dir | 已转写 | 无任何写操作 |
| worker-checkpoints-card.test.tsx（4 条） | worker-checkpoints-card.test.ts（14 例） | 源 4 条 + 只读与降级边界 10 | 已转写 | |
| worker-plugins-card.tsx | worker-plugins-card.vue | `agentteamsApi.getWorkerPlugins`（`GET /api/agentteams/workers/{enc}/plugins/`）；加载中；404/403 →「该 Worker 未提供插件信息。」；其他错误 →「插件信息读取失败，稍后重试。」；空 →「未安装 Worker 插件。」；行：名称‖id‖`-`（`title`=描述）、版本‖`-`、已启用/未启用徽章 | 已转写 | 无安装入口、无写操作 |
| （无源测试） | worker-plugins-card.test.ts（7 例） | 各状态、行渲染、只发 GET | 已转写 | 新增 |

### worker-workspace-files-panel

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| worker-workspace-files-panel.tsx | worker-workspace-files-panel.vue | 目录：`GET /api/agentteams/workers/{enc}/workspace-files/tree?path=<enc>`（no-store）；404/403 → 占位「该 Worker 暂不支持工作区文件…」；其他失败 → `工作区文件加载失败：<error‖HTTP n>` +「重试」（重试当前目录）；空「工作区为空。」；面包屑「工作区」回根；仅 `memory` / `digest` 目录可进入，其余目录禁用并带 `title` | 已转写 | |
| 同上 | 同上 | 读文件：`GET …/workspace-files/file-content?path=<enc>`（no-store）；读取中 / `读取失败：<error‖HTTP n>`；文本类（按 `preview_kind` 或扩展名）进文本域（`aria-label="编辑 <path>"`），其余「二进制/不可预览文件仅支持下载。」；「下载」链接指向 `…/file-content?path=<enc>&raw=1` | 已转写-有偏差 | 下载 `href` 经 `resolveApiUrl` 拼宿主前缀（原版是站内相对路径） |
| 同上 | 同上 | 写：保存。`PUT …/workspace-files/file-content?path=<enc>`，头 `content-type: application/json`，body `{"content":"<草稿>"}`；未改动时「保存」「还原」禁用；进行中禁用 + 转圈；成功「已保存」并把基线切到已存内容（按钮回到禁用），etag 取响应值；重新打开文件读回新内容 | 已转写 | |
| 同上 | 同上 | 保存失败：409 →「文件在编辑期间被修改（ETag 冲突），请重新载入后再保存。」；其他非 2xx → `error ‖ message ‖ 保存失败（HTTP n）`；网络错误 → message；失败提示 `role="alert"`；草稿保留，「还原」回到已存内容 | 已转写 | |
| 同上 | 同上 | 只读降级：PUT 404/403 → 文本域 `readonly`、「保存」禁用、琥珀提示「该 Controller 暂不支持在线编辑工作区文件，可下载后离线修改。」 | 已转写 | 重新打开文件后只读态复位、降级后「还原」仍可点，同原版 |
| worker-workspace-files-panel.test.tsx（3 条） | worker-workspace-files-panel.test.ts（18 例） | 源 3 条 + 保存后生效 6 + 只读降级与浏览 9 | 已转写 | |

### worker-restart-effective-panel

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| worker-restart-effective-panel.tsx | worker-restart-effective-panel.vue | 读：`GET /api/agentteams/members/{enc}/config/`（no-store）；404 / 409 / 503 → 三种占位文案（未提供 / 运行时不支持 / 部署模式不支持）；其他错误 → `配置生效状态加载失败：<原因>` +「重试」；就绪：运行时、生效状态标签（已生效 / 待重启生效 / 未生效 / 已写入但未激活 / 原值）、刷新按钮（`aria-label="刷新配置生效状态"`） | 已转写 | |
| 同上 | 同上 | 待重启：`applied` 为 pending/unapplied 或 `pendingRestart` 非空 → 琥珀块「已保存，待重启生效」+ 去重后的键列表 +「重启是显式操作，不会自动执行。」；否则有 `inactive` → 未激活通道提示；否则「运行时配置已生效，无需重启。」 | 已转写 | 不自动重启、不轮询 |
| 同上 | 同上 | 写：重启生效。`POST /api/agentteams/workers/{enc}/runtime-config/restart/`（仅 `{method:'POST'}`）；进行中「重启中…」禁用；成功 toast「已触发重启，运行时配置将重新加载」→ 重读 config → 仍待重启则琥珀提示，重读失败则「重启已触发，但状态刷新失败…」，否则 `重启完成（phase=<phase‖unknown>），运行时配置已生效` 且重启按钮消失 | 已转写 | 重读失败时面板切到错误/占位态，提示行随之不显示，同原版 |
| 同上 | 同上 | 重启失败：404 / 409 / 503 走固定文案，其余取后端原因；toast.error + 红色提示行；状态不变、按钮可重试 | 已转写 | 面板无等级门控，同原版（由调用方 `canWrite` 决定是否挂载） |
| worker-restart-effective-panel.test.tsx（7 条） | worker-restart-effective-panel.test.ts（24 例） | 源 7 条 + 重启后生效与失败回落 9 + 只读展示与加载边界 8 | 已转写 | |

### worker-mcp-panel

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| worker-mcp-panel.tsx | worker-mcp-panel.vue | 读自注册一路：`fetchWorkerMcp`（`GET /api/agentteams/workers/{enc}/mcp/`，no-store）；404 / 401 / 403 / 400·503 → 蓝色 info 降级文案（四种），声明照常显示；其他错误 → 琥珀 `读取 worker 自注册 MCP 失败：<原因>`；加载中文案；两路都成功且为空才显示「无 MCP server」；「刷新」只重拉自注册 | 已转写 | |
| 同上 | 同上 | 合并视图：按 name 合并声明与自注册，徽章「声明」「注册」「停用」、传输类型、端点（空 →「（无端点）」）；env / headers 只显示键名 `KEY=***`；行尾「可在上方编辑｜运行时注册，只读」 | 已转写 | |
| 同上 | 同上 | 只读门控：`canEdit` 为假不渲染「编辑分配」，也就没有任何写入口 | 已转写 | 详情面板传 `userLevel >= 2` |
| 同上 | 同上 | 写：保存分配。「编辑分配」开弹窗（标题 `MCP 分配 — <name>`，有团队时带「所属团队：X。」），草稿取当前声明；「保存」→ `PUT /api/agentteams/workers/{enc}/`，body 仅 `{"mcpServers":[…]}` → 成功关弹窗、发 `changed`、重拉自注册；进行中「保存中…」两按钮禁用且弹窗关不掉 | 已转写 | 声明一路由父级重读详情带回 |
| 同上 | 同上 | 保存失败：弹窗内红色提示显示后端原文（403 / 400 等），弹窗保留、草稿保留、不发 `changed`，可重试；重开弹窗清错误 | 已转写 | |
| worker-mcp-panel.test.tsx（12 条） | worker-mcp-panel.test.ts（21 例）、worker-mcp-panel.save.test.ts（5 例） | 源 12 条 + canEdit 门控与降级文案 9；HTTP 层保存 → 重读 → 显示新值、403 / 400 失败 | 已转写 | |

### worker-skill-assign / worker-skill-upload-dialog

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| worker-skill-assign.tsx | worker-skill-assign.vue | 目录 `useSkills(…, 1, 10000)` 全量；勾选基线 = `worker.skills`（按名字重置）；不在目录的存量条目单列并标「不在目录」，琥珀提示条数；全选 / 清空；目录与基线都空 → 空态文案 | 已转写-有偏差 | 去掉了原版的 `inited` 标志，改用按名字的同步 watch，行为等价 |
| 同上 | 同上 | 写：保存分配。未改动时按钮禁用；`PUT /api/agentteams/workers/{enc}/`，body 仅 `{"skills":[勾选全集]}`（清空为 `[]`，全量覆盖）→ 成功后 `POST …/restart/` → 基线切到已提交集合、显示 `已保存（n 个技能）`、失效 `agentteams-worker-skills`、发 `saved`；进行中禁用 + 转圈 | 已转写 | 继续改选后「已保存」徽章消失 |
| 同上 | 同上 | 重启软失败：重启非 2xx 或 `success:false` → 仍算已保存，追加琥珀 `<原因>（技能分配已保存，重启后生效）`，照常发 `saved` | 已转写 | |
| 同上 | 同上 | 保存失败：PUT 失败 → toast `Worker "name" 更新失败: <原因>`，不重启、不发 `saved`、勾选保留 | 已转写 | 失败不把勾选回滚到基线，同原版 |
| worker-skill-assign.test.tsx（11 条） | worker-skill-assign.test.ts（20 例）、worker-skill-assign.save.test.ts（5 例） | 源 11 条 + 失败 / 软失败 / 基线 9；HTTP 层保存 → 重读 → 重开显示新勾选 | 已转写 | 面板无等级门控，同原版 |
| worker-skill-upload-dialog.tsx | worker-skill-upload-dialog.vue | 弹窗标题 `向 <name> 分发技能包`；文件输入（`.zip`，`aria-label="技能包 ZIP"`）与拖拽区（拖入高亮、取第一个文件）；选中后显示文件名与 KB；已有技能徽章；未选文件时「分发技能」禁用 | 已转写 | |
| 同上 | 同上 | 写：分发。`POST /api/agentteams/workers/{enc}/skills/?restart=false`（FormData 仅 `file`）→ `GET …/workers/{enc}/` → 技能不在 spec 才 `PUT` `{"skills":[…原有, 新技能]}` → `POST …/restart/`；进行中「上传中...」禁用；成功绿色横幅（技能名 / 描述 / note）、清空文件、发 `uploaded`、失效 `agentteams-worker-skills` 与 `agentteams-workers` | 已转写 | |
| 同上 | 同上 | 失败分支：上传失败 → 红色横幅 `上传技能包失败: <status> <原文>`，后续请求不发，文件保留可重试；spec 更新失败 → 琥珀「技能文件已上传，但声明式分配更新失败」+ 文件数 + 原因，不重启，仍发 `uploaded`；重启未确认 → 琥珀「技能已就位，但 Worker 重启未确认」 | 已转写 | |
| 同上 | 同上 | 关闭：右上关闭 / Esc / 遮罩 → 清文件与 mutation 状态后发 `update:open(false)`；「取消」直接发 `update:open(false)` 不清状态 | 已转写 | 「取消」绕过重置，同原版 |
| （无源测试） | worker-skill-upload-dialog.test.ts（18 例） | 结构、选文件 / 拖拽、成功序列、各失败分支、关闭与取消 | 已转写 | 新增 |

### worker-channels-panel

源文件 `worker-channels-panel.tsx`。base = `/api/agentteams/workers/{enc(name)}/channels`。

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| worker-channels-panel.tsx | worker-channels-panel.vue | 首次加载：并发 GET `{base}`、`{base}/types`、`{base}/schemas`（no-store）；加载中「频道配置加载中…」；任一 404 → 琥珀占位横幅；任一其他非 2xx → `加载失败：HTTP a/b/c`；网络错误 → `加载失败：<message>`；「重试」 | 已转写 | 重试时不回到加载态，同原版 |
| 同上 | 同上 + `-health-dot.vue` | 健康检查：只对 `enabled===true` 的频道并发 `GET {base}/{ch}/health`；单个失败忽略；颜色、`title`、`aria-label` 一致；未启用显示「未启用」 | 已转写 | 无定时轮询，同原版 |
| 同上 | 同上 | 列表顺序与标签；扫码按钮仅 wechat / wecom / dingtalk / feishu / qq；展开编辑时草稿取当前配置并剥 `isBuiltin`，字段来自 schema `config_fields` 或内置模板 | 已转写 | |
| 同上 | `-field-control.vue` | 字段控件：switch / select（带「（空）」）/ list（逗号分隔）/ json（非法不入草稿）/ number / password / text | 已转写-有偏差 | 受控回写用等价手段实现；list 尾逗号被吞、JSON 不能逐字符输入，同原版 |
| 同上 | worker-channels-panel.vue | 写：保存前预检。仅启用时 `POST {base}/{ch}/conflict-check`（body = 剥 `isBuiltin` 的草稿）；命中冲突 → 冲突框（「仍要保存」/「取消」），不发 PUT；预检非 2xx / 网络错误 → `console.warn` 后继续保存 | 已转写 | 预检期间可重复提交，同原版 |
| 同上 | 同上 | 写：保存。`PUT {base}/{ch}`，头 `content-type: application/json`，body 为完整草稿；成功后 `GET {base}/{ch}` 读回比对，提示 `已保存 · <读回验证通过｜读回不一致（…）｜读回验证不可用> · <MinIO 基线…>`；本地合并、关编辑区、重读 health | 已转写 | 读回不一致时本地仍显示发出值、读回非 2xx 时中段为空，同原版 |
| 同上 | 同上 | 保存失败：`保存失败：<detail‖message‖error‖HTTP n>`；网络错误 → 原文；编辑区与草稿保留、可重试 | 已转写 | 无乐观更新，所以没有回滚动作 |
| 同上 | 同上 | 写：重启频道。`POST {base}/{ch}/restart`；成功 `已重启频道（<status‖restarted>）` 并重读 health；失败 `restart 失败：HTTP n` | 已转写 | 按钮无进行中禁用，同原版 |
| 同上 | 同上 | 扫码：`GET {base}/{ch}/qrcode`；404 / 其他失败文案；成功后每 2000ms `GET …/qrcode/status?token=<enc>`，非 waiting 即停；卸载清定时器 | 已转写 | 错误行出现在每一行下面、旧轮询迟到响应会改到新二维码，同原版 |
| 同上 | 同上 | 写：凭证回写。仅扫码 success 可点；`PUT {base}/{ch}`，body =（当前配置剥 `isBuiltin`）合并凭证；成功提示「扫码凭证已回写并热加载」；失败 `凭证回写失败：HTTP n` | 已转写 | 不读回、不刷新已打开草稿，同原版 |
| 同上 | 同上 | 只读 / 权限：面板没有任何等级门控；403 只按普通失败处理（加载、保存、重启、回写四处），不进入只读态 | 已转写 | 同原版；四处 403 都有用例 |
| worker-channels-panel.test.tsx（15 条） | worker-channels-panel.test.ts（15 例）、worker-channels-panel.save.test.ts（58 例） | 源 15 条；新增加载 8、保存后生效 8、读回与 MinIO 6、保存失败 10、预检 4、重启 7、扫码与回写 15 | 已转写 | |

### worker-chats-panel（只读）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| worker-chats-panel.tsx | worker-chats-panel.vue（+ `.ts`、`-list-header.vue`、`-chat-rows.vue`） | 列表：`GET /api/agentteams/workers/{enc}/chats`（no-store）；加载中；404/403 → 琥珀占位；其他失败 → `会话加载失败：<detail‖message‖error‖HTTP n>` +「重试」；兼容数组 / `{chats}` / `{items}`；列表头 +「刷新」；行：名称或 id 前 8 位、置顶 / 已归档徽章、`id · channel · 时间` | 已转写 | 重试 / 刷新期间不回到加载态，同原版 |
| 同上 | 同上 | 双 tab（`showKindTabs`）：「智能体会话 (n)」/「子代理会话 (n)」；子代理树（父子按 session 链接、缩进封顶、caret `aria-expanded`、折叠隐藏子树、Enter/空格进入）；状态徽章；空态文案 | 已转写 | 行是 `div[role=button]` 内嵌按钮，同原版 |
| 同上 | 同上 | 详情：`GET {base}/{enc(chatId)}/status` 与 `GET {base}/{enc(chatId)}`；蓝色上下文横幅；403/404 →「该会话不可见（…）」；其他 → `详情加载失败：…`；消息块渲染（文本、工具标签、JSON 截断）；「返回列表」不重取；「刷新状态」只重取 status | 已转写 | 详情请求无加载态、无竞态保护，同原版 |
| 同上 | 同上 | 只读：全程只有 3 条 GET，无写、无轮询 | 已转写 | 有只读锁定用例（每次调用都是 GET） |
| worker-chats-panel.test.tsx（9 条） | worker-chats-panel.test.ts（99 例） | 源 9 条 + 新增 90 | 已转写 | ⑤⑥ 原版没有 expect，这里补了存在性断言 |

## 偏差与未验证

### 偏差（请求与 DOM 行为不变，除非另注）

- 多组件文件拆成同名前缀子 SFC（见「对外接口差异」）；详情面板的卡片内容由 JSX 条件渲染改成一条 `v-if / v-else-if` 链，卡片清单是计算出的规格数组。
- `worker-workspace-files-panel` 的下载 `href` 经 `resolveApiUrl` 拼宿主前缀；原版是站内相对路径。
- `worker-skill-assign` 去掉 `inited` 标志，改用按 Worker 名的同步 watch。
- `worker-mcp-panel` 内部变量 `self` 改名 `selfReg`（lint 禁用全局同名标识符），`worker-skill-assign` 去掉两处 `?? []`（`new Set(undefined)` 等价）。
- Vue 的 watch 在 setup 期间就触发，React effect 在挂载后触发；首个请求都延后到 `setTimeout(0)` 或微任务，对外时序一致。
- 装饰图标显式 `aria-hidden="true"`（原版靠 lucide 默认）。
- 频道面板：两处静态文本改成插值输出（避开 oxfmt 与 eslint `vue/html-closing-bracket-newline` 对超宽行内文本的冲突，渲染文本不变）；`delete x[k]` 改 `Reflect.deleteProperty`（3 处）、`== null` 改显式比较（2 处）；去掉 `channelsRef`。
- 会话面板：`.ts` 多导出 8 个原私有符号；局部变量 `detail` 改名 `detailText`；一处 JSX 注释移进 script（根级 HTML 注释会破坏单根）。

### 照搬的原版行为（同原版，未修）

- 详情面板：休眠 / 唤醒 / Ensure Ready 成功后面板自己不重读详情；Coding CLI 的 `changed` 只转发不重读；删除 / 升级确认框点击即关，「删除中...」「升级中...」看不到；生命周期按钮除删除外不按等级门控；重启后重读失败仍发 `changed`。
- 上传弹窗「取消」不清文件与结果；技能分配保存失败不回滚勾选。
- 工作区文件：只读降级在重新打开文件后复位，降级后「还原」仍可点。
- 重启生效面板：重启后重读失败时提示行随面板切态而不显示。
- 检查点：只有 graph 失败时错误详情是 `HTTP 200`。
- 工具面板：重试期间沿用旧错误横幅。
- 频道面板、会话面板的同原版条目见各自表格备注。

### 测试侧的适配（不削弱断言）

- testing-library 查询在各测试文件内本地实现（`getBy*` 仍是「恰好一个否则抛错」）；`toBeInTheDocument()` 改 `isConnected`；同步断言在 Vue 异步渲染处包 `vi.waitFor`。
- `@/core/toast` 统一 mock 后断言文案；HTTP 层用例只替换 `fetch`，api 层、mutation hook、详情缓存都是真实实现。
- jsdom 里合成点击会绕过 `disabled`，「进行中不重复提交」用原生 `.click()`。
- 详情面板测试里叶子面板用桩组件，挂载计数统计的是 setup 次数（原版统计渲染次数）；`useNowTick` / `useWorkerSkills` 的 mock 返回 ref；`setHash` 在没装路由时是空操作，测试里对 `@/core/router-bridge` 做部分 mock。
- 行级 lint 豁免只有 5 处：`worker-channels-panel.save.test.ts` 的 `oxlint-disable-next-line no-throw-literal`（覆盖原版 `err instanceof Error` 的 else 分支）。没有文件级关闭，没有 `@ts-*` 指令。

### 未验证

- 承载页面还没转写，全部交互只在 jsdom（vitest）里跑过，没有在真实浏览器里验证。具体包括：详情面板在抽屉与内联页面里的滚动与粘顶头部、960×86vh 大弹窗与移动端全屏、Esc / 遮罩关闭与焦点回落、Tabs 方向键、拖拽上传真实文件、下载链接在宿主前缀下的实际地址、频道扫码 2000ms 轮询（用假定时器驱动）、原生 select / textarea 在输入法下的受控回写、暗色模式与截断样式。
- 没有对接 mock 服务（`apps/agentteams-mock`）做端到端验证；请求的方法 / 路径 / body 只由测试里的假服务端断言。
- `worker-drawer.vue` 调用方写的 `@close` / `@dm` 与本面板函数 prop 的衔接由 `worker-detail-panel.test.ts` 里的真实抽屉用例覆盖，页面级调用方（团队与 Agent 页内联详情）尚未转写，未验证。
