# C5a 对照表：Worker 列表页与弹窗

## 对外接口差异

React 的回调 prop 一律改成事件；受控对改成 `v-model:open` / `v-model:value`。「传不传决定行为」的可选函数仍是函数 prop（表中加粗）。

| 组件 | 原版 | 现在 |
| --- | --- | --- |
| `workers-section` | 具名导出 `WorkersSection`，无 props | 默认导出 `workers-section.vue`，无 props、无事件 |
| `worker-card` | `onToggleSelect` / `onView` / `onOpenDrawer` / `onRestart` / `onWake` / `onSleep` | `@toggle-select` / `@view` / `@open-drawer` / `@restart` / `@wake` / `@sleep`；其余 props 同名 |
| `worker-table` | `onToggleSelect` / `onView` / `onEdit` / `onWake` / `onSleep` / `onEnsureReady` / `onDelete`；可选 `onOpenChat` / `onUpgradeToQwenPaw` | `@toggle-select` / `@view` / `@edit` / `@wake` / `@sleep` / `@ensure-ready` / `@delete`；**`:on-open-chat` / `:on-upgrade-to-qwen-paw` 仍是函数 prop**（不传 = 不渲染聊天按钮 / 升级菜单项） |
| `worker-pagination` | `onChange(page)` | `@change` |
| `worker-bulk-bar` | `onTrigger(action)` / `onClear` | `@trigger` / `@clear` |
| `worker-bulk-bar-confirm`（原 `WorkerBulkConfirm`，同文件具名导出） | `onClose` / `onConfirm` | 独立文件；`@close` / `@confirm` |
| `worker-session-name` | `className` | `class`（声明为 prop，拼进内部类名） |
| `worker-create-dialog` | `open` + `onOpenChange`、`value` + `onChange`、`onSubmit` | `v-model:open`、`v-model:value`、`@submit` |
| `worker-edit-dialog` | 同上 | `v-model:open`、`v-model:value`、`@submit` |
| `worker-detail-dialog` | `worker` + `onOpenChange` | `:worker` + `@update:open`（没有 `open` prop，由 `worker` 是否为空决定，同原版） |
| `worker-config-dialog` | `open` + `onOpenChange`、`value` + `onChange`、`onApply` | `v-model:open`、`v-model:value`、`@apply` |
| `worker-upload-dialog` | `open` + `onOpenChange`、`onFileChange(file)` | `v-model:open`、`@file-change` |
| `worker-drawer` | `worker` + `onOpenChange`、`onChanged?` / `onDeleted?` | `:worker` + `@update:open`、`@changed` / `@deleted`（没有 `open` prop，同原版） |
| `worker-env-editor` | `value` + `onChange`、`onValidityChange(valid)` | `:value` + `@update:value`、`@validity-change`（内部自持行状态，`value` 只取初值，同原版） |
| `worker-env-card` | `onSaved?` | `@saved` |
| `worker-gateway-probe` | `workerName` | 不变 |
| `worker-model-dialog` | `open` + `onOpenChange`、`onSaved?(result)`、可选 `onSave(selection)` | `v-model:open`、`@saved`；**`:on-save` 仍是函数 prop**（传入即批量模式、不发 PUT） |
| `llm-tuning-fields` | `onChange(key, value)` | `@change`（两个参数） |
| `worker-llm-tuning-panel` | `workerName` | 不变 |
| `worker-approval-control` | `workerName` | 不变 |

类型与纯函数的导出位置：`AgentSpecTemplateOption` 在 `worker-create-dialog.ts`，`WorkerEditForm` 在 `worker-edit-dialog.ts`，`validateEnvRows` 在 `worker-env-editor.ts`，`BulkAction` 在 `worker-bulk-bar.ts`，`WorkerUploadResult` 在 `worker-upload-dialog.ts`（SFC 不能具名导出类型与函数，统一放同名 `.ts`）。

## 范围

- 源：`ref/dashboard/src/components/dashboard/sections/workers-section.tsx`（989 行）与 `sections/workers/` 下 20 个文件（`worker-types.ts`、`worker-selectors.ts` 加 18 个组件），源测试 16 个文件 104 条。
- 目标：`apps/web-antdv-next/src/agentteams/components/dashboard/sections/` 同路径，共 49 个文件：25 个 `.vue`、8 个 `.ts`、16 个测试文件 123 条。
- 一个源文件里的多个组件拆成同名前缀子文件：
  - `workers-section.tsx` → `workers-section.vue`、`workers-section-skeleton.vue`、`workers-section-empty-state.vue`、`workers-section.ts`（常量与纯函数）
  - `worker-bulk-bar.tsx` → `worker-bulk-bar.vue`、`worker-bulk-bar-confirm.vue`、`worker-bulk-bar.ts`
  - `worker-detail-dialog.tsx` → `worker-detail-dialog.vue`、`worker-detail-dialog-health-breakdown.vue`、`worker-detail-dialog-health-bar.vue`
  - `worker-approval-control.tsx` → `worker-approval-control.vue`、`worker-approval-control-level-icon.vue`
- 不在本批：`worker-detail-panel` 及抽屉内各面板（频道、会话、检查点、插件、MCP、技能、工具、工作区文件、重启生效、运行时配置、Coding CLI、Qwen Code 桥）、`managers/`、`teams/`、`team-agents/`。`worker-drawer.vue` 只 `import './worker-detail-panel.vue'`，不依赖其内部。

## 通用约定

- 数据层全部走现成的 `@/hooks/*`（`useWorkers`、`useCreateWorker` / `useUpdateWorker` / `useDeleteWorker` / `useWakeWorker` / `useSleepWorker` / `useEnsureReadyWorker`、`useModelSelection`、`useMcpCatalog`、`useWorkerApproval`、`useWorkerSessionState`），query key、轮询间隔、失效范围不在本批重新定义。
- 网络只经 `@/lib/agentteams-api` 与 `@/core/request` 的 `atFetch`（`worker-gateway-probe` 的 `gateway-probe` 接口原版就是直接 `fetch`，这里换成 `atFetch`，URL、方法、请求头、请求体不变）。
- 文案、class、`data-testid`、aria 属性逐字照搬。原版自带的问题行为不修，在表里注「同原版」。
- `framer-motion` 没有对应依赖，入场 / 出场动效改成 CSS（见偏差 1、2）。
- 等级门控：原版列表页不按账号等级禁用任何入口，转写保持一致；拦截发生在服务端（403），页面按失败处理。

## 对照表

状态取值：已转写 / 已转写-有偏差 / 未转写。

### 页面入口

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| `workers-section.tsx` | `workers-section.vue` | 标题 `Agent · N`（未加载时只有 `Agent`）、描述「管理 Agent 与运行状态」、刷新按钮（`SectionHeader :on-refresh`） | 已转写 | |
| 同上 | 同上 | 列表更多操作菜单：导出 JSON / 上传包 / JSON 应用；「创建 Agent」按钮 | 已转写 | |
| 同上 | 同上 | 搜索词（`useSearch`）过滤、排序下拉（`aria-label="排序方式"`）、视图切换（`role="group"` + `aria-pressed`，卡片 / 表格 / 紧凑），视图记在 `localStorage` 的 `agentteams:workers-view-mode` | 已转写 | |
| 同上 | 同上 | 全选 / 取消全选；选中集合交给批量条 | 已转写 | |
| 同上 | 同上 | 卡片视图按团队分组（`section[aria-label]` 为团队名或「未分组」，组头显示「N 个 Worker」）；表格 / 紧凑视图走分页 | 已转写 | |
| 同上 | 同上 | 加载骨架、空态（见下两行子组件）；请求出错且未连接时显示 `ApiErrorState` | 已转写 | |
| 同上 | 同上 | 详情先读后写：点「查看 / 编辑」先 `GET /workers/:name`，读取中显示「正在读取 X 的详情…」+ 取消；读失败 toast「读取 Worker "X" 详情失败，请重试」且不打开弹窗；切换目标后旧响应作废 | 已转写 | `workers-projection.test.ts` 5 条 |
| 同上 | 同上 | 创建：`POST /workers`，成功 toast、关弹窗、表单复位；模型别名在 AI 路由里无可解析绑定时 toast.warning（会话不可用时不误报） | 已转写 | |
| 同上 | 同上 | 编辑保存：只在有变化时 `PUT`；`env` 仅在可编辑且有变化时下发；改模型后按运行时给不同 toast.info；改 env 后给「托管容器将重建」toast.info；CoPaw 不改运行时直接保存被拦 | 已转写 | `hasChanges` 对 `agents` 的比较同原版（见偏差 6） |
| 同上 | 同上 | 行内唤醒 / 休眠 / Ensure Ready；卡片「重启」（`POST /restart` 后 refetch，toast「Worker "X" 重启中」） | 已转写 | |
| 同上 | 同上 | 删除：`DELETE` 后每 2 秒 refetch 直到该行消失，最长 30 秒；期间行 / 卡片进入「删除中」；消失 toast.success，超时 toast.warning | 已转写 | |
| 同上 | 同上 | 删除失败横幅：`role="alert"`，文本 `Worker "X" 删除失败：<原因>`，带「关闭错误提示」按钮 | 已转写-有偏差 | 偏差 3：标题走 computed、原因放 `<template>`，DOM 文本与原版逐字相同 |
| 同上 | 同上 | 批量休眠 / 唤醒：逐个发请求，toast「已发送 N 个…指令」 | 已转写 | toast 不看结果，同原版（偏差 8） |
| 同上 | 同上 | 批量删除：逐个 `DELETE`，全部结束后汇总 toast（已删除 / 部分仍在等待 / 失败 N 个） | 已转写 | N>1 时汇总 toast 实际不出现，同原版（偏差 5） |
| 同上 | 同上 | 升级到 QwenPaw：确认弹窗 → `PUT {runtime:'qwenpaw'}` → toast | 已转写 | 「升级中...」实际看不到，同原版（偏差 7） |
| 同上 | 同上 | JSON 应用：非法 JSON 报「JSON 格式无效，请检查输入」；`runtime: copaw` 被拦；只取白名单字段 `POST` | 已转写 | |
| 同上 | 同上 | 上传技能包：上传 → 三阶段同步（写文件 / 更新 `spec.skills` / 重启），顶部进度横幅与技能小标签（绿 / 红 / 琥珀） | 已转写 | |
| 同上 | 同上 | 导出 JSON：成功 / 失败 toast | 已转写 | |
| 同上 | 同上 | 抽屉：卡片点击打开，`@changed` refetch，`@deleted` 关闭并 refetch；把 `userLevel`、`modelOptions`、`sessionIssue` 交给面板 | 已转写 | 面板本体属 C5b |
| 同上（`WorkersSkeleton`） | `workers-section-skeleton.vue` | 卡片视图 6 张骨架卡；表格 / 紧凑视图 5 条骨架行 | 已转写 | prop `viewMode` |
| 同上（`EmptyState`） | `workers-section-empty-state.vue` | 有搜索词「没有匹配的 Worker」；无搜索词「暂无 Worker」+「创建第一个 Worker」 | 已转写 | `onCreate` → `@create` |
| 同上（模块级常量与函数） | `workers-section.ts` | `DELETE_REFRESH_INTERVAL_MS`、`DELETE_REFRESH_TIMEOUT_MS`、`SyncingSkillsState`、`runtimeModelUpdateMessage`、`arraysEqual`、`mcpServersEqual`、`skillChipClass` | 已转写 | 逻辑未改 |

### 列表与批量

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| `workers/worker-types.ts` | `workers/worker-types.ts` | `SortKey`、`SORT_OPTIONS`（按名称 / 阶段 / 运行时 / 团队）、`ITEMS_PER_PAGE = 12` | 已转写 | 原样 |
| `workers/worker-selectors.ts` | `workers/worker-selectors.ts` | `filterWorkers` / `sortWorkers` / `paginateWorkers` / `groupWorkersByTeam` / `computeRuntimeDist` | 已转写 | 原样；19 条测试 |
| `workers/worker-card.tsx` | `workers/worker-card.vue` | 整卡可点（`role="button"`、`aria-label="打开 X 详情面板"`），Enter / 空格触发，事件来自子元素时不触发 | 已转写 | |
| 同上 | 同上 | 选择框（`title` / `aria-label` 为「选择 / 取消选择」）、状态点、阶段徽标、运行时、团队（空为「未分组」）、最近任务摘要、「有运行提示，查看详情」 | 已转写 | |
| 同上 | 同上 | 「详情」按钮 → `view`；更多操作：重启、唤醒 / 休眠（按 `phase` 判定） | 已转写 | |
| 同上 | 同上 | 删除中：遮罩 `data-testid="deleting-overlay"`「删除中，等待 Controller 完成任务」，整卡不可点 | 已转写 | |
| 同上 | 同上 | 入场动效（透明度 0→1、上移 20px、0.3s、按序号延迟 0.03s） | 已转写-有偏差 | 偏差 1：CSS keyframes；`layout` 重排动画未保留 |
| `workers/worker-table.tsx` | `workers/worker-table.vue` | 表头：名称 / 阶段 / 运行时 / 团队 / 操作；`compact` 去掉团队列 | 已转写 | |
| 同上 | 同上 | 行选择、查看详情（`aria-label="查看 X 详情"`）、打开聊天（仅传了 `onOpenChat` 时渲染） | 已转写 | |
| 同上 | 同上 | 行菜单：编辑；`state=Sleeping` 才有唤醒；`state=Running` 才有休眠；`phase` 为 Pending / Stopped 才有 Ensure Ready；CoPaw 且传了 `onUpgradeToQwenPaw` 才有升级；删除（危险样式）；`isActionPending` 时除编辑外全部禁用 | 已转写 | |
| 同上 | 同上 | 删除中的行：阶段列显示「删除中」，选择与更多操作禁用，查看仍可用 | 已转写 | |
| `workers/worker-pagination.tsx` | `workers/worker-pagination.vue` | 只有一页时不渲染；「共 N 个 Worker，第 x/y 页」；上一页 / 下一页边界禁用；页码首尾 + 当前前后各一，其余省略号 | 已转写 | |
| `workers/worker-bulk-bar.tsx` | `workers/worker-bulk-bar.vue` | 选中数 > 0 时底部浮条「已选择 N 个 Worker」，唤醒 / 休眠 / 删除 / 清除 | 已转写-有偏差 | 偏差 2：`AnimatePresence` → `<Transition>` |
| 同上（`WorkerBulkConfirm`） | `workers/worker-bulk-bar-confirm.vue` | 「确认批量操作」，「确定要{动作} N 个 Worker 吗？」，删除追加「此操作不可撤销。」 | 已转写 | |
| `workers/worker-session-name.tsx` | `workers/worker-session-name.vue` | 无 Matrix 身份只显示名称；有则名称 + 会话状态点 | 已转写 | 6 条测试 |

### 弹窗与抽屉

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| `workers/worker-create-dialog.tsx` | `workers/worker-create-dialog.vue` | 从模板创建（有 `agentSpecs` 才显示）：选模板 → 取详情回填名称 / 镜像 / 运行时 / Soul；模板无版本只预填名称并提示；解析失败给琥珀色提示并预填名称；选「手动创建」清空提示 | 已转写 | 回填以「选模板那一刻」的表单值为底，同原版 |
| 同上 | 同上 | 名称校验（`workerNameError`）；运行时下拉只列可新建运行时，带说明气泡 | 已转写 | |
| 同上 | 同上 | 模型：Provider + 模型别名选择器；写前校验三态（error 红、禁提交；warn 琥珀、点「创建」先出「确认强写」条；ok 绿）；Provider 与网关绑定不一致时只提示；会话问题提示 | 已转写 | |
| 同上 | 同上 | 镜像、Soul、技能、关联 Agents、MCP Servers（catalog 中 trusted 的默认勾选） | 已转写 | 空数组 / 空串写回 `undefined`，同原版 |
| 同上 | 同上 | 底部：取消、创建（名称空 / 名称非法 / 进行中 / 模型 error 时禁用；进行中文案「创建中...」）；重开弹窗重置强写确认 | 已转写 | |
| `workers/worker-edit-dialog.tsx` | `workers/worker-edit-dialog.vue` | 标题「编辑 Worker - X」；模型选择器，Provider 仅在真变化且非空时写进表单 | 已转写 | |
| 同上 | 同上 | 运行时下拉恒禁用并注「运行时切换暂不可用」；CoPaw 存量项与升级说明；不在可新建列表里的存量运行时单列一项 | 已转写 | |
| 同上 | 同上 | 镜像、技能、关联 Agents、MCP Servers | 已转写 | |
| 同上 | 同上 | 环境变量：`envEditable` 为真显示编辑器，否则「需要管理员权限及支持环境变量编辑的 Controller。」；编辑器非法时保存禁用 | 已转写 | |
| 同上 | 同上 | 内嵌网关验证卡；取消 / 保存（进行中「保存中...」） | 已转写 | |
| `workers/worker-detail-dialog.tsx` | `workers/worker-detail-dialog.vue` | 标题「Worker 详情 - X」；状态点 + 阶段徽标；15 个只读字段；活动三项（持续时长、最近活动、工具调用 24 小时），30 秒刷新一次 | 已转写 | |
| 同上（`WorkerHealthBreakdown`） | `workers/worker-detail-dialog-health-breakdown.vue` | 健康度分项 | 已转写 | |
| 同上（`HealthBar`） | `workers/worker-detail-dialog-health-bar.vue` | 单条进度条 | 已转写 | 宽度内联样式带 `%` |
| `workers/worker-config-dialog.tsx` | `workers/worker-config-dialog.vue` | JSON 文本框、错误提示、取消（同时清空输入）、应用（进行中禁用） | 已转写-有偏差 | 偏差 4：placeholder 改由脚本常量绑定，值逐字相同 |
| `workers/worker-upload-dialog.tsx` | `workers/worker-upload-dialog.vue` | 「上传技能包」；文件选择；上传中提示；结果（N 个文件已上传）；说明文案；关闭 | 已转写 | |
| `workers/worker-drawer.tsx` | `workers/worker-drawer.vue` | `worker` 为空时整棵子树不挂载；右侧抽屉样式的 Dialog 壳；仅屏幕阅读器可见的标题「Worker 详情」与描述；不画自带关闭按钮；面板 `close` → `update:open(false)`，`changed` / `deleted` 原样转发 | 已转写 | 面板为 C5b 交付物 |

### 环境变量与网关验证

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| `workers/worker-env-editor.tsx` | `workers/worker-env-editor.vue` + `.ts` | 行编辑（变量名 / 变量值，`aria-label` 带序号）、删除行、添加行；校验失败显示 `role="alert"` 并上报 `validityChange(false)`，此时不回写值；说明气泡 | 已转写 | `validateEnvRows` 在 `.ts` |
| `workers/worker-env-card.tsx` | `workers/worker-env-card.vue` | 不可编辑时显示「当前 Controller 或账号不支持编辑环境变量。」+ 网关验证；可编辑时编辑器 + 「保存环境变量」（无变化 / 非法 / 进行中禁用）+「有未保存的修改」；保存 `PUT {env}`，成功触发 `saved` | 已转写 | 本批没有调用方（抽屉面板使用），无独立测试，同原版 |
| `workers/worker-gateway-probe.tsx` | `workers/worker-gateway-probe.vue` | 「验证已保存模型」/「验证已保存 MCP」：先读已保存配置，再逐个 `POST gateway-probe`；无 MCP 提示「尚未保存 MCP 配置。」；404 / 405 提示 Controller 不支持；异常提示「验证请求失败，请检查连接与权限。」；`role="status"` 区域显示进行中与结果 | 已转写 | `fetch` → `atFetch` |

### 模型、调优与审批

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| `workers/worker-model-dialog.tsx` | `workers/worker-model-dialog.vue` | 标题默认「编辑模型 - X」，可由 `title` 覆盖；Provider + 模型选择器；选模型时若用户没手改 Provider 则跟随网关绑定 | 已转写 | |
| 同上 | 同上 | 单 Worker 模式：`PUT {model}`，Provider 仅在变化且非空时带 `modelProvider`；成功关窗并 `saved`；失败显示 `role="alert"` 与请求摘要，并 `console.error` 记录脱敏请求 | 已转写 | |
| 同上 | 同上 | 批量模式（传 `onSave`）：只回调选择、不发 PUT；成功关窗并 `saved`；失败显示错误；说明文案随模式切换 | 已转写 | |
| 同上 | 同上 | `providerHint` 占位与「当前解析：」提示；会话问题提示；无变化 / 进行中时保存禁用；`workerName` / `model` / `modelProvider` 变化时重置草稿 | 已转写 | 原版渲染期重置，这里用同步 `watch` |
| `workers/llm-tuning-fields.tsx` | `workers/llm-tuning-fields.vue` | 两组（重试与限流 / 流式超时）数字输入，单位后缀、默认值占位、`aria-invalid`、`id` 前缀 | 已转写 | |
| `workers/worker-llm-tuning-panel.tsx` | `workers/worker-llm-tuning-panel.vue` | 加载中 / 读取失败（带重试）/ 就绪三态；改动才可保存，字段非法时禁用并显示错误；只 `PUT` 差异字段；保存结果提示；撤销 | 已转写 | 首次加载用 `setTimeout(0)`，同原版 |
| `workers/worker-approval-control.tsx` | `workers/worker-approval-control.vue` | 关闭开关时整块不渲染；加载中；不可读提示；四档卡片（严格 / 智能 / 自动 / 关闭）点选成草稿；「当前模式」徽标；有变更才出现「应用: X」，否则「无变更」；刷新；错误文案 | 已转写 | 内联边框宽度带 `px` |
| 同上（`ApprovalLevelIcon`） | `workers/worker-approval-control-level-icon.vue` | 四档图标（SVG path 原样） | 已转写 | 未知档位不渲染，同原版 |

## 各组件用法差异

| 组件 | React 写法 | Vue 写法 |
| --- | --- | --- |
| 页面入口 | `import { WorkersSection } from './workers-section'` | `import WorkersSection from './workers-section.vue'` |
| 创建弹窗 | `<WorkerCreateDialog open={o} onOpenChange={setO} value={v} onChange={setV} onSubmit={f} />` | `<WorkerCreateDialog v-model:open="o" v-model:value="v" @submit="f" />` |
| 表格 | `<WorkerTable onOpenChat={fn} onEdit={fn} />` | `<WorkerTable :on-open-chat="fn" @edit="fn" />` |
| 模型弹窗（批量） | `<WorkerModelDialog onSave={save} onSaved={done} />` | `<WorkerModelDialog :on-save="save" @saved="done" />` |
| 抽屉 | `<WorkerDrawer worker={w} onOpenChange={fn} />` | `<WorkerDrawer :worker="w" @update:open="fn" />` |
| 调优字段 | `<LlmTuningFields onChange={(k, v) => …} />` | `<LlmTuningFields @change="(k, v) => …" />` |

## 测试对照

| 文件 | 条数 | 说明 |
| --- | --- | --- |
| `workers-projection.test.ts` | 5 | 源 `workers-projection.test.tsx` 5 条，全迁 |
| `workers-section.save.test.ts` | 25 | 新增，见下 |
| `workers/worker-approval-control.test.ts` | 5 | 源 5 条，全迁 |
| `workers/worker-card.test.ts` | 9 | 源 9 条，全迁 |
| `workers/worker-create-dialog.test.ts` | 16 | 源 16 条，全迁 |
| `workers/worker-detail-dialog.test.ts` | 3 | 源 3 条，全迁 |
| `workers/worker-drawer.test.ts` | 5 | 源 9 条未按原样迁移，改写为壳层 5 条，见下 |
| `workers/worker-edit-dialog.test.ts` | 7 | 源 7 条，全迁 |
| `workers/worker-env-editor.test.ts` | 2 | 源 2 条，全迁 |
| `workers/worker-gateway-probe.test.ts` | 2 | 源 2 条，全迁 |
| `workers/worker-list-summary.test.ts` | 1 | 源 1 条，全迁 |
| `workers/worker-llm-tuning-panel.test.ts` | 5 | 源 5 条，全迁 |
| `workers/worker-model-dialog.test.ts` | 10 | 源 10 条，全迁 |
| `workers/worker-selectors.test.ts` | 19 | 源 19 条，全迁 |
| `workers/worker-session-name.test.ts` | 6 | 源 6 条，全迁 |
| `workers/worker-table.test.ts` | 3 | 源 3 条，全迁 |
| 合计 | 123 | 16 个文件，全部通过 |

未迁移：

- `workers/worker-card.a11y.test.tsx`（2 条）：依赖 `axe-core`，目标仓库没有安装，本批禁止 `pnpm install`。
- `workers/worker-drawer.test.tsx`（9 条）：全部断言 `WorkerDetailPanel` 内部内容（标签页、各卡片、按钮），面板属 C5b。本批改写为 5 条壳层用例（空 `worker` 不挂载、屏幕阅读器标题与描述、入参透传、三个事件转发、置空后卸载）。原 9 条应在面板落地后随 C5b 迁移。

`workers-section.save.test.ts` 的做法：有状态的假服务端（内存里的 Worker 列表 + 账号等级）接管 `fetch`，挂真实的页面、真实的 hooks 与真实的弹窗，只把模型候选 hook 和抽屉面板换成替身。

- 保存后实际生效（17 条）：创建（校验请求体、新行出现、标题计数、toast、表单复位）；创建失败 409；编辑镜像与关联 Agents（先读一次详情，`PUT` 不带 `env`，详情弹窗与重开的编辑弹窗都显示新值）；未改不发请求；改模型（带 `modelProvider`，toast.info）；改环境变量 / 删除环境变量；升级到 QwenPaw；行内休眠 / 唤醒；列表删除（挂起期间行为「删除中」，结束后行消失）；删除失败 409（横幅文本逐字、可关闭）；批量休眠 / 唤醒；批量删除 1 个（有汇总 toast）；批量删除多个（请求都发出、行都消失、没有汇总 toast）；JSON 应用（非法 JSON、CoPaw 被拦、白名单请求体、输入复位）；卡片视图重启。
- 只读 / 低等级账号门控（8 条）：等级 1 所有入口都可点（原版页面不做等级禁用）；等级 1 创建 / 编辑 / 删除被 403，弹窗不关、行还在；等级 1 编辑弹窗的环境变量区显示无权限文案；等级 1 休眠与批量唤醒被 403、乐观更新回滚，而「已发送 1 个唤醒指令」照常出现；等级 2 休眠被接受、删除与编辑被拒；等级 1 / 2 / 3 都原样传给抽屉面板。

与源测试的写法差异：

- 源测试把 Dialog / Select 换成原生元素替身；创建与编辑弹窗的用例这里用真实的 Dialog / Select（选项按 `[role="option"][data-value]` 点选），断言内容不变。
- Combobox（Provider、请求模型别名）的选项用「聚焦 + 单次 `mousedown`」选中。
- `workers-projection.test.ts` 里四个就地定义的替身组件各有一行 `vue/one-component-per-file` 行级豁免，理由写在同一行。

## 偏差与未验证

偏差：

1. `worker-card`：`framer-motion` 入场动画改成 scoped CSS keyframes（参数相同，`prefers-reduced-motion` 下关闭）；`layout` 重排过渡没有对应实现，未保留。
2. `worker-bulk-bar`：`AnimatePresence` 改成 `<Transition name="worker-bulk-bar">`（透明度 + 上移 20px，0.3s）。
3. `workers-section` 删除失败横幅：标题由 computed 拼好、原因放进 `<template v-if>`，为的是格式化工具折行时不在两段之间插入空白。渲染出的文本与原版逐字相同（有测试断言）。
4. `worker-config-dialog`：placeholder 含双引号，改由脚本常量 `:placeholder` 绑定，值相同。
5. 批量删除 N>1 时没有「已删除 N 个 Worker」汇总 toast——同原版：逐个 `mutate` 传的回调只有最后一次生效，计数凑不满。N=1 时正常出现。Vue 侧由测试实测确认；React 侧是读代码得出，没有实跑。
6. 编辑保存时 `agents` 字段的变更判断是 `form.agents !== (target.agents || '')`，而表单初值是 `worker.agents`；Worker 没有 `agents` 时初值为 `undefined`，判断恒为「有变化」，每次保存都会发 `PUT`——同原版。
7. 升级确认按钮的「升级中...」文案几乎看不到：`AlertDialogAction` 点击后立即关闭——同原版。
8. 批量唤醒 / 休眠的「已发送 N 个…指令」不看请求结果，403 时也会出现——同原版。
9. 列表页不按账号等级禁用任何入口——同原版。

未验证：

- 真实浏览器里的列表交互（视图切换、分页、批量条动效、弹窗滚动与层叠、抽屉滑入）：列表路由入口还没有接上，本批没有跑浏览器。
- 抽屉配真实面板的联动：`worker-detail-panel.vue` 目前是别的任务放的临时版本，本批的测试都用替身。
- 第 5 条在 React 原版上的实际表现（只读了代码）。
- `worker-env-card` 没有独立测试（原版也没有），只经类型检查与 lint。

## 需要主控或其他任务配合

- 容器页接入时按默认导出引入：`import WorkersSection from '@/components/dashboard/sections/workers-section.vue'`。
- C5b 的 `worker-detail-panel.vue` 需保持抽屉用到的契约：props `worker`、`modelOptions`、`sessionIssue?`、`userLevel`；关闭经 `onClose`（抽屉以 `@close` 监听）；事件 `changed`、`deleted`。源 `worker-drawer.test.tsx` 的 9 条面板断言请随 C5b 迁移。
- `worker-card.a11y.test.tsx` 需要 `axe-core`；装好依赖后可按源文件直接补上（2 条）。
- 以下源测试引用了本批组件但不在本批名下，未迁移：`sections/resource-deletion-lock.test.tsx`、`dashboard/a11y-axe.test.tsx`、`lib/ux-adapt.test.ts`。
- `@/components/ui` 的 Combobox 在测试里同时派发 `mousedown` 和 `click` 时会选中两次（观察所得，不是本批文件，未改）；本批测试只发 `mousedown`。
- 已知与本批无关的红灯 `components/ui/dialog/dialog.test.ts`「扫描覆盖到实际调用方」本批没有跑。
