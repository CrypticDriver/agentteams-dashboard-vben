# C6 · Managers 页 对照清单

## 对外接口差异

本批组件有两类外部调用方：容器页（`resources-section`，挂页面入口）和后续批次（「团队与 Agent」页内联 `ManagerDetailPanel`；Worker 详情面板用 `manager-drawer-logic` 的 `dmTargetFor`）。下表列出所有不是按 PORTING-GUIDE §3 机械推导、或与源写法不同的地方。

| 组件 / 模块 | 原版 | 现在 |
| --- | --- | --- |
| 页面入口 `ManagersSection` | `managers-section.tsx` 的**具名导出**，无 props。容器页写法：`lazy(() => import('./managers-section').then(m => ({ default: m.ManagersSection })))` | `managers-section.vue` 的**默认导出**，无 props / 事件 / 插槽，单根（`<ApiErrorState v-if/>` 与 `<div v-else>` 二选一）。`shell/section-registry.ts` 已登记 `managers`，容器页直接 `defineAsyncComponent(() => import('./managers-section.vue'))` |
| 页面入口的权限门槛 | 页面自身不做级别判断；门槛在容器页 `TABS` 的 `{ id: 'managers', minLevel: 3 }`。数据层 `useManagers()` 仅 `userLevel >= 3` 才发请求 | 同原版。**容器页转写时必须保留 `minLevel: 3` 过滤**，否则 L1 / L2 会看到一个不发请求、显示「暂无 Manager」且带「创建第一个 Manager」按钮的页面（原版同样如此，见「偏差与未验证」） |
| `ManagerDetailPanel`（「团队与 Agent」页内联用） | `{ manager, modelOptions, sessionIssue?, userLevel, onChanged, onEdit?, onDm?, className? }` | `:manager` `:model-options` `:session-issue` `:user-level` `class="…"`（`class` 是声明过的 prop，会合并到根节点）+ `@changed`。调用方照旧写 `:key="manager.name"`（切换 Manager 时整面板重建，原版同）。源调用点 `team-agents-section.tsx:706` 对应写法：`<ManagerDetailPanel :key="m.name" :manager="m" :model-options="modelOptions" :session-issue="sessionIssue" :user-level="userLevel" class="min-h-0 flex-1" @changed="refresh" />` |
| `ManagerDetailPanel` / `ManagerDrawer` 的 `onEdit?`、`onDm?` | 可选回调；`onEdit` 传了才出「编辑」按钮；`onDm` 传了走回调，不传走 hash 跳转 | 保留为**可选函数 prop**（传没传决定行为）。调用方可以写 `:on-edit="fn"` / `:on-dm="fn"`，也可以写 `@edit="fn"` / `@dm="fn"`（Vue 会把监听器落到同名 `onXxx` prop 上）；不写就是「没传」 |
| `ManagerDetailPanel` 的 `onChanged` | 必传回调 | `changed` 事件（无参数） |
| `ManagerDrawer` | `{ manager, …, onOpenChange, onChanged, onEdit?, onDm? }`，没有 `open`，是否打开由 `manager` 是否为空决定 | `:manager` + `@update:open` + `@changed`。**没有 `open` prop，不能写 `v-model:open`** |
| `ManagerCard` / `ManagerTable` 的 `onUpgradeToQwenPaw?` | 可选回调；传了且运行时是存量 CoPaw 才出「升级」按钮 | 保留为可选函数 prop（`:on-upgrade-to-qwen-paw="fn"` 或 `@upgrade-to-qwen-paw="fn"`）。`onView` / `onEdit` / `onDelete` → `@view(manager)` / `@edit(manager)` / `@delete(name)` |
| `ManagerCreateDialog` | `open` + `onOpenChange`、`value` + `onChange`、`onSubmit` | `v-model:open`、`v-model:value`、`@submit` |
| `ManagerEditDialog` | 同上，另有 `managerName` / `modelProvider?` | `:open` + `@update:open`、`v-model:value`、`@submit`。表单类型 `ManagerEditForm` 从 `./manager-edit-dialog`（`.ts`）导入 |
| 抽屉内五个配置弹窗（Model / Doc / Skills / Mcp / Env） | `open` + `onCancel` + `onSubmit(…)`，没有 `onOpenChange` | `:open` + `@cancel` + `@submit(…)`。**没有 `update:open` 事件，不能写 `v-model:open`**；遮罩 / Esc 关闭统一发 `cancel` |
| `ManagerDetailDialog` | `{ manager, teams, workers, onOpenChange }`，没有 `open` | `:manager` `:teams` `:workers` + `@update:open`。列表页不使用它（原版同） |
| `manager-drawer-logic.ts` | 纯函数模块 | **原样保留，导出名、签名、返回值都没变**。Worker 详情面板继续 `import { dmTargetFor } from '../managers/manager-drawer-logic'`（不带扩展名，解析到 `.ts`） |
| 多导出源文件 | 一个 `.tsx` 里既有组件又有类型 / 常量 / 纯函数 | 拆成同名 `.vue` + 同名 `.ts`：`manager-edit-dialog.ts`（`ManagerEditForm`）、`manager-doc-dialog.ts`（`ManagerDocKind`、`MANAGER_DOC_META`）、`manager-skills-dialog.ts`（`normalizeSkillTags`）、`manager-logs-card.ts`（`ManagerLogState`、`loadManagerLogs`）。**不带扩展名的导入解析到 `.ts`，导入组件必须写 `.vue`** |

## 范围

源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文 `S/` = `components/dashboard/sections/`，`G/` = `components/dashboard/sections/managers/`）。

- `S/managers-section.tsx`（页面入口）
- `G/` 下 16 个源文件（13 个组件文件 + `manager-types.ts` + `manager-selectors.ts` + `manager-drawer-logic.ts`）
- 源里 6 个测试文件

目标共 34 个文件：20 个 `.vue`、7 个 `.ts`、7 个测试文件（6 个迁移 + 新增 `S/managers-section.save.test.ts`）。没有 `未转写` 项；`已转写-有偏差` 2 项（`manager-card` 的重排动画、`manager-doc-dialog` 的双根）。

## 通用约定（下表不再逐行重复）

- 文案、Tailwind 类名、`aria-*` / `role` / `data-testid` / 元素 `id` 逐字与源一致；`@lucide/vue` 图标在源有 `aria-hidden` 的位置保留，源没有的位置（`manager-detail-dialog` 及其两个子件）也没有加。
- 请求只走既有 hooks（`useManagers`、`useCreateManager` / `useUpdateManager` / `useDeleteManager`、`useSkills`、`useModelSelection`）与 lib（`agentteamsApi`、`manager-detail`、`manager-logs`），没有直接调用 `fetch`，也没有改 hooks / lib / ui 封装 / 共享件。
- 会话级别 `userLevel`：3 = 管理员，2 = 操作，1 = 只读。界面文案里的「L1 管理员权限」指 Controller 侧的管理员，对应会话级别 3（文案同原版）。
- 抽屉内 Model / Skills / MCP / Env 弹窗常驻挂载、用 `open` 控制（原版同）；每次由关到开都从当前 spec 重新起稿。Doc 弹窗用 `v-if` 挂载（对应原版 `{docKind ? <ManagerDocDialog open …/> : null}`）。

## 对照表

### 页面入口

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/managers-section.tsx | S/managers-section.vue | 1) `isError && !isConnected` → 只渲染 `ApiErrorState`；否则渲染页面。2) 标题「Managers」/ 描述「管理团队领导和协调者」，`isLive` 跟随连接状态，刷新按钮调 `refetch`。3)「导出 JSON」：列表为空或未加载时禁用；点击下载 `agentteams-managers-YYYY-MM-DD.json`（全量、未经搜索过滤、2 空格缩进）并提示「Managers 数据已导出」。4) 工具条（排序下拉 + 卡片 / 表格切换）仅在过滤后列表非空时出现；排序项「按名称 / 按阶段 / 按运行时」，默认按名称；视图默认卡片。5) 顶栏搜索词按 name / model / runtime 不分大小写过滤。6) 加载中显示骨架；过滤后为空显示空状态；否则按视图渲染卡片网格或表格。7) 卡片 / 表格的「详情」→ 打开抽屉；「编辑」→ 打开编辑弹窗并以该 Manager 的 name / model / runtime / image 起稿；「升级」→ 打开升级确认；「删除」→ 打开删除确认。8) 创建：运行时为 CoPaw 时 toast 报错并中止；模型别名在当前 AI 路由无可解析绑定时 toast 警告但仍提交；`POST` 成功后关弹窗并清空表单。9) 更新：提交体 = 表单去掉 `name`；运行时是 CoPaw 且与原值不同 → toast「CoPaw 已停止新建。请将运行时改为 QwenPaw 后再保存。」并中止；成功后清该 Manager 房间的本地未读、关弹窗；模型有变化时 toast「模型配置已保存。Controller 将在下一次 Manager 运行时调谐时加载新模型。」。10) 升级确认框：标题「升级到 QwenPaw」，确认 → `PUT {runtime:'qwenpaw'}`，成功后关框并 toast；进行中两个按钮禁用、确认按钮显示「升级中...」。11) 删除确认框（`ConfirmDeleteDialog`，资源类型 Manager）：确认 → `DELETE`，成功后关框；取消不发请求。12) 抽屉「编辑」→ 先关抽屉再开编辑弹窗。13) 抽屉内任何保存 / 操作成功 → 列表 `refetch`。 | 已转写 | 创建入口只有空状态里的「创建第一个 Manager」一处，列表非空时页面上没有创建按钮——同原版。视图模式调用 `useViewMode('card')` 未传存储键，刷新后回到卡片视图——同原版。页面自身不按 `userLevel` 隐藏任何入口——同原版 |
| S/managers-section.tsx（内联 `ManagersSkeleton`） | S/managers-section-skeleton.vue | 卡片视图：3 张占位卡；其它视图：1 张卡内 5 条占位行 | 已转写 | 源内联组件拆出 |
| S/managers-section.tsx（内联 `EmptyState`） | S/managers-section-empty-state.vue | 有搜索词：标题「没有匹配的 Manager」，不出按钮；无搜索词：标题「暂无 Manager」+ 按钮「创建第一个 Manager」→ 发 `create` → 打开创建弹窗 | 已转写 | 源内联组件拆出；`onCreate` → `create` 事件 |

### 列表

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| G/manager-card.tsx | G/manager-card.vue | 1) 头部：状态点 + 皇冠图标 + 名称（截断）+ 阶段徽标。2) 模型行：显示 `model` 或 `-`，悬浮提示「完整模型名: …」（空为「未设置」）。3) 运行时徽标。4) 欢迎消息：已发送（绿）/ 未发送（灰）。5) 有 `matrixUserID` 才出「Matrix ID」行；有 `roomID` 才出「房间 ID」行（均为可复制的截断 ID）。6) 底部按钮：「详情」→ `view`；存量 CoPaw 且传了 `onUpgradeToQwenPaw` 才出「升级」（`aria-label="升级 {name} 到 QwenPaw"`）；「编辑」（`aria-label="编辑 {name}"`）→ `edit`；「删除」（`aria-label="删除 {name}"`）→ `delete(name)`。7) 入场动画：自下而上淡入 0.3s，按序号延迟 `index × 0.03s`。 | 已转写-有偏差 | 原版用 framer-motion 的 `motion.div` + `layout`：排序 / 过滤导致卡片换位时有位移补间。这里只用 CSS keyframe 做入场动画（根节点 class `manager-card-enter`，源里没有这个 class），换位时直接跳到新位置，没有补间 |
| G/manager-table.tsx | G/manager-table.vue | 1) 表头：名称 / 阶段 / 模型 / 运行时 / 欢迎消息 / Matrix ID / 操作。2) 整行可点（`data-testid="manager-row-{name}"`）→ `view`；名称按钮同样 → `view`（阻断冒泡，不重复触发）。3) 模型列悬浮提示同卡片。4) 运行时列显示 `RUNTIME_LABELS` 映射名，无映射显示原值，空显示 `-`。5) Matrix ID 为空显示 `-`。6) 操作列阻断冒泡：`查看 {name} 详情`、`升级 {name} 到 QwenPaw`（条件同卡片）、`编辑 {name}`、`删除 {name}`。 | 已转写 | |
| G/manager-types.ts | G/manager-types.ts | `SortKey`、`SORT_OPTIONS` | 已转写 | |
| G/manager-selectors.ts | G/manager-selectors.ts | `getManagerSkills`（有 `skills` 数组用其值，否则按运行时推断）、`filterManagers`、`sortManagers`、`getManagedTeams`、`getManagedWorkers` | 已转写 | 逻辑未改；`sortManagers` 的 `switch` 各分支按 lint 规则加了花括号，结果相同 |

### 创建 / 编辑弹窗

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| G/manager-create-dialog.tsx | G/manager-create-dialog.vue | 1) 标题「创建 Manager」。2) 名称必填：为空时「创建」禁用。3) Provider 在 Model 之前；选了 Provider 后 Model 候选按 provider 过滤；Provider 留空 → 提交体不带 `modelProvider`，非空 → 带 trim 后的值。4) `sessionIssue` 非空时显示「模型别名组暂不可用：…。内置模型与自定义输入仍可使用。」。5) 运行时下拉：未选时显示 `openclaw` 对应项；候选来自 `CREATABLE_MANAGER_RUNTIMES`。6) 镜像可选。7)「取消」→ 关闭；「创建」→ `submit`，进行中禁用并显示「创建中...」。8) 两处说明气泡（模型访问与验证说明 / 运行时选择说明）。 | 已转写 | 运行时未选时界面显示 openclaw 但表单里 `runtime` 仍为空，提交体不带该字段——同原版 |
| G/manager-edit-dialog.tsx | G/manager-edit-dialog.vue + G/manager-edit-dialog.ts | 1) 标题「编辑 Manager - {name}」。2) Provider 显示控制器现值，位于 Model 之前；每次打开重置为现值。3) Provider 真变化且非空才写入表单 `modelProvider`；未改或改回原值 → 表单删掉该字段。4) 运行时下拉**恒禁用**并保留原值，下方说明「运行时切换暂不可用（上游运行时适配尚未就绪）」；存量 CoPaw 另显示琥珀色升级提示，下拉里多一条禁用的「CoPaw（存量，请升级到 QwenPaw）」。5) 镜像可改。6)「更新」→ `submit`，进行中禁用并显示「更新中...」；「取消」→ 关闭。7) `sessionIssue` 提示同创建弹窗。 | 已转写 | 运行时下拉禁用的同时仍显示「将运行时改为 QwenPaw 后保存即可升级」的提示（实际升级走列表上的「升级」按钮）——同原版 |

### 详情抽屉

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| G/manager-drawer.tsx | G/manager-drawer.vue | 1) `manager` 为空不渲染；非空渲染右侧 Sheet（`data-testid="manager-drawer"`，宽 560px）。2) 标题 / 描述仅供读屏（`sr-only`）。3) 内容 = `ManagerDetailPanel`，以 `manager.name` 为 key。4) 关闭（遮罩 / Esc / 关闭按钮）→ `update:open(false)`；`changed` 透传。 | 已转写 | |
| G/manager-detail-panel.tsx | G/manager-detail-panel.vue | 1) 头部：名称、Manager 徽标、阶段徽标；副行：状态点、State（空为 `—`）、运行时徽标、模型（空为「未设置模型」）。2) 挂载及切换 Manager 时强制读回全量详情；读回前摘要显示「加载中…」，读回后 Controller 一个 spec 字段都没回显 → 「Controller 未回显」，有回显但该项为空 → 「未配置」；读取失败显示「读取 Manager 详情失败：…」。3)「休眠 / 唤醒」（仅 `userLevel >= 3`）：State 为 Sleeping / Stopped 显示「唤醒」，否则「休眠」；点击 → `PUT {state}`。4)「重启」（仅 `userLevel >= 3`）：先出确认框「重启 Manager {name}？」，确认 → `POST …/restart`，成功 toast「已发送重启」。5) 任一状态操作进行中，休眠 / 唤醒与重启两个按钮都禁用。6)「编辑」：传了 `onEdit` 才出，点击以当前视图数据回调。7)「私聊」：有 `matrixUserID` 才出；传了 `onDm` → 回调 `(mxid, roomId?)`；没传 → 有个人房间跳该房间，否则跳协作空间。8) 只读提示：`userLevel < 3` 显示「只读：编辑 Manager 配置需要 L1 管理员权限（Controller 管理员 token）。当前会话仅可查看状态与摘要。」。9) 状态区九行：Phase / State / Runtime（空显示 `qwenpaw`）/ 镜像 / Matrix（可复制）/ 个人房间（可复制）/ 版本 / 欢迎消息 / 最近消息。10) 容器日志卡（仅 `userLevel >= 3`）。11) 六张配置卡：模型配置（`{model 或 未配置}[ · provider]`）、SOUL.md / AGENTS.md（`N 字符`）、Skills（前 4 个 + ` +N`）、MCP Servers（名称列表）、Env（`N 项`）；`userLevel < 3` 时全部禁用且不出右箭头。12) 模型保存 → `updateManagerModel(name, model, provider 或不带)`，成功 toast「已保存」并关弹窗。13) 文档保存：空草稿且原值非空 → 不提交；成功后关弹窗；回读发现 Controller 未回显该字段 → 提示「{文件} 已提交，但 Controller 未回显该字段，无法确认已生效」。14) Skills / MCP 保存：整表替换，成功后关弹窗。15) Env 保存：整表替换，成功后关弹窗；回读与提交不一致 → 提示「Env 未生效：Controller 的 Manager 更新接口尚无 env 字段」。16) Manager 配置区：心跳间隔 / Worker 空闲超时 / 通知频道三个输入（`userLevel < 3` 或保存中禁用）；「保存配置」（仅 `userLevel >= 3`）在无改动时禁用；提交三字段 trim 后的整对象；回读未回显 → 提示「配置未回读确认：Controller 详情响应未回显 config」，否则清除提示。17) 任何操作失败：403 / 404 / 409 显示专用文案，其余显示统一错误文案（`role="alert"`）。18) 每次成功都作废详情缓存、发 `changed`、重新读回详情。 | 已转写 | 「编辑」「私聊」不按 `userLevel` 门控——同原版。偏差两处，均不改变可见行为：a) 默认私聊跳转由直接写 `window.location.hash` 改为 `router-bridge` 的 `setHash`（规范要求）；b) 各处理函数在入口处取一次 Manager 名并贯穿整个异步流程（原版靠闭包捕获，效果相同） |
| G/manager-detail-panel.tsx（内联 `Row`） | G/manager-detail-panel-row.vue | 左标签（定宽）+ 右内容（默认插槽） | 已转写 | 源内联组件拆出 |
| G/manager-detail-panel.tsx（内联 `ConfigCard`） | G/manager-detail-panel-config-card.vue | 整卡是一个按钮（`aria-label` = 标题）；摘要截断并带 `title`；禁用时不出右箭头；点击 → `click` | 已转写 | 源内联组件拆出；`summary` 类型收窄为 `string`（源为 `ReactNode`，但所有调用点传的都是字符串） |
| G/manager-logs-card.tsx | G/manager-logs-card.vue + G/manager-logs-card.ts | 1) `enabled=false` 整卡不渲染。2) 默认折叠，副标题「点击加载（tail 300）」；**展开时才请求**，不轮询。3) 展开 / 折叠按钮带 `aria-expanded`。4)「刷新日志」按钮：强制展开并重新请求。5) 状态：加载中 / 404「该 Manager 暂无容器日志（未起容器 / 已删除 / Controller 未提供 Docker 代理）」/ 403「无权限查看日志：需要 L1 管理员权限」/ 其它错误出「加载失败 · 重试」按钮 + 简短错误 / 空「（无日志行）」/ 正常显示日志文本，副标题「最近 N 行（tail 300）」。6) 切换 Manager 或卸载后，旧请求的结果丢弃。 | 已转写 | `<pre>` 的 class 字符串放在脚本常量里（写在模板里时 oxfmt 与 eslint 对换行的要求互相冲突），渲染出的 class 与源一致 |

### 抽屉内配置弹窗

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| G/manager-model-dialog.tsx | G/manager-model-dialog.vue | 1) 标题「编辑模型 - {name}」。2) Provider 在 Model 之前；Provider 占位符：所选别名有网关绑定时「当前解析：{provider}」，否则「留空 = 保持 Controller 现值」。3) 选模型且未手改过 Provider → Provider 自动跟随该别名的绑定；手改过 Provider 之后不再自动跟随。4) 提交 `(model, provider)`：手改过 → 带 trim 后的 Provider；没手改但自动跟随得到与现值不同的值 → 也带；与现值相同或为空 → 空串（不下发）。5)「保存」在无改动、保存中、模型为空时禁用。6) 两段说明（多 provider 下发说明、子代理模型不提供入口的说明）。7) 关闭 / 取消 → `cancel`；每次打开或 Manager / 现值变化时重新起稿。 | 已转写 | |
| G/manager-doc-dialog.tsx | G/manager-doc-dialog.vue + G/manager-doc-dialog.ts | 1) 标题「编辑 SOUL.md」/「编辑 AGENTS.md」+ 对应说明。2) 文本域 `aria-label="{文件} 内容"`，初值为当前内容。3) 页脚左侧显示「N 字符」，有改动时追加「 · 有未保存修改」。4)「保存」在无改动或保存中禁用。5) 草稿为空（纯空白）且原值非空 → 不出确认框，页脚改为报错「空内容无法清除既有值（Controller 仅应用非空值），已保留原值」。6) 其余情况出确认框「确认覆盖 {文件}？」→「确认保存」→ `submit(draft)`；「取消」只关确认框。7) 关闭 / 取消 → `cancel`；重开不留上次草稿与报错。 | 已转写-有偏差 | 模板是**两个并列根节点**（编辑 Dialog + 确认 AlertDialog），对应原版的 Fragment。两者都经 Teleport 渲染到 body，本组件不是路由入口、只被面板用 `v-if` 挂载，不受切页空白问题影响；调用方不要给它传 `class` 等透传属性 |
| G/manager-skills-dialog.tsx | G/manager-skills-dialog.vue + G/manager-skills-dialog.ts | 1) 标题「Skills 配置 - {name}」。2) 输入框（`aria-label="添加技能名"`）回车或点「添加」加入；按逗号 / 中文逗号 / 空白拆分、去空、保序去重；输入为空时「添加」禁用。3) 已选项为徽标，每个带「移除技能 {名}」按钮；为空显示「暂未配置技能」。4) 技能中心目录里尚未选中的项列在下方（最多 100 个），点击即添加。5)「保存」任何时候都可点（无改动时文字为「保存（无改动）」），提交归一化后的整表。6) 关闭 / 取消 → `cancel`；重开重新起稿。 | 已转写 | 无改动也允许提交——同原版 |
| G/manager-mcp-dialog.tsx | G/manager-mcp-dialog.vue | 1) 标题「MCP Servers 配置 - {name}」。2) 每行三个输入（`MCP name N` / `MCP url N` / `MCP transport N`）+「删除 MCP N」；无行时显示「暂无 MCP server。」。3)「添加」追加空行。4) 保存校验：name 与 url 只填了一个 → 报错「存在未完成行（name 与 url 必填）」不提交；两列都空的行丢弃；transport 为空则不带该字段。5) 提交整表。6) 关闭 / 取消 → `cancel`；重开重新起稿并清除报错。 | 已转写 | |
| G/manager-env-dialog.tsx | G/manager-env-dialog.vue | 1) 标题「Env 配置 - {name}」。2) 行编辑交给 `workers/worker-env-editor.vue`（C5a 产物，未改）；编辑器报告校验不通过时「保存」禁用。3) 提交编辑器当前的整表。4) 关闭 / 取消 → `cancel`；重开重新起稿。 | 已转写 | 依赖 C5a 的 `WorkerEnvEditor` 接口：`:value` + `@update:value` + `@validity-change` |

### 旧版详情弹窗（列表页未使用）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| G/manager-detail-dialog.tsx | G/manager-detail-dialog.vue | 1) `manager` 非空即打开，标题「Manager 详情 - {name}」。2) 顶部状态点 / 阶段 / 运行时徽标。3) 八行基础字段 + Matrix 用户 / 房间 ID（可复制）。4) 技能徽标（来自 `getManagerSkills`）。5) 协调的团队（带 `就绪/总数`）与协调的 Workers；为空显示 `-`。6)「Manager 全局任务」：发送者是该 Manager 或发生在其房间的任务，最多 8 条，带进行中 / 完成 / 失败计数；为空显示「该 Manager 暂无 sender 任务」。7)「Leader 团队任务」：其所带团队房间内的任务（去掉已计入全局的），最多 8 条；为空按是否带团队显示两种文案。8) 关闭 → `update:open(false)`。 | 已转写 | 源里列表页与其它页面都没有引用它（列表页用的是抽屉）——同原版照搬，未在浏览器里验证，也没有单测（源里同样没有） |
| G/manager-detail-dialog.tsx（内联 `DetailRow`） | G/manager-detail-dialog-detail-row.vue | 标签 + 值；传了 `copy` 时值截断并带复制按钮 | 已转写 | 源内联组件拆出 |
| G/manager-detail-dialog.tsx（内联 `TaskRow`） | G/manager-detail-dialog-task-row.vue | 状态图标（完成 / 失败 / 进行中转圈）+ 视角图标 + 标题 + runId 前 8 位 + 更新时间；进行中多一个「进行中」徽标 | 已转写 | 源内联组件拆出 |

### 纯逻辑

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| G/manager-drawer-logic.ts | G/manager-drawer-logic.ts | `dmTargetFor`、`isManagerAsleep`、`configDraftFrom`、`managerConfigDirty`、`managerConfigPayload`、`managerDocSaveBlocked`、`normalizeMcpDraft`、`normalizeEnvDraft`、`managerEnvApplied`、`managerConfigApplied`、`managerSpecReadable`、`managerActionErrorText`、`EMPTY_MANAGER_CONFIG_DRAFT` 及相关类型 | 已转写 | 逻辑、导出名、签名均未改 |

### 测试

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| G/manager-drawer-logic.test.ts、G/manager-selectors.test.ts | 同名 `.test.ts` | 纯函数用例，合计 39 条 | 已转写 | 断言未改 |
| G/manager-create-dialog.test.tsx | G/manager-create-dialog.test.ts | 4 条：Provider 在上、按 provider 过滤候选、带 / 不带 `modelProvider` | 已转写 | 原版把 Dialog / Select 替换成原生元素；这里用真实封装 |
| G/manager-edit-dialog.test.tsx | G/manager-edit-dialog.test.ts | 5 条：运行时置灰且提交原值、说明文案、Provider 显示现值、未改不带、改后带 | 已转写 | 原版断言原生 `<select disabled>` 与「改值无效」；这里断言触发按钮 `disabled`、点击后不展开候选、显示值不变、提交值仍为原 runtime——覆盖同一行为 |
| G/manager-model-dialog.test.tsx | G/manager-model-dialog.test.ts | 5 条：顺序、提交参数、空 Provider、自动跟随、手选优先 | 已转写 | |
| G/manager-drawer.test.tsx | G/manager-drawer.test.ts | 20 条：摘要、休眠 / 唤醒、重启确认、模型 / 文档 / Skills / MCP / Env / 配置保存、403 文案、只读、私聊、编辑入口、日志五态 | 已转写 | 查询辅助按 testing-library 语义手写（`getBy*` 必须恰好命中一个） |
| （新增） | S/managers-section.save.test.ts | 19 条。「保存后实际生效」14 条：创建、编辑、改模型、改模型 + 手改 Provider、Env、Env 被 Controller 忽略时的提示、MCP、Skills、文档、Manager 配置、休眠 / 重启、升级、删除、删除取消——每条都核对请求体、写后重新读取、界面显示新值。「只读 / 低等级账号门控」5 条：级别 2 / 1 的页面不发 managers 请求且无任何写请求；级别 2 / 1 的抽屉无写入口、六张配置卡与三个配置输入禁用、不请求日志；级别 3 的抽屉写入口齐全 | 新增 | 用有状态的假服务端（`vi.stubGlobal('fetch')`）驱动真实的 hooks 与 api 层 |

## 偏差与未验证

### 偏差

1. **卡片重排动画未移植**（`manager-card.vue`）：见上表，只有入场动画，没有换位补间。
2. **文档弹窗双根**（`manager-doc-dialog.vue`）：见上表。
3. **默认私聊跳转**改用 `router-bridge` 的 `setHash`（规范要求），浏览器里实测跳到 `/agentteams/workbench/space`。
4. **内联子组件与多导出文件拆分**：新增 6 个 `.vue`（`managers-section-skeleton`、`managers-section-empty-state`、`manager-detail-panel-row`、`manager-detail-panel-config-card`、`manager-detail-dialog-detail-row`、`manager-detail-dialog-task-row`）与 4 个 `.ts`（见「对外接口差异」末行）。
5. **测试写法**：弹窗类测试使用真实 Dialog / Select 封装而不是原生元素替身；抽屉测试的渲染是同步的（与原版 `render()` 一致，读回详情前的断言看到的是传入的 manager）。
6. **测试里选下拉候选只派发 `mousedown`**（原版也是 `fireEvent.mouseDown`）。如果在同一个同步段里对候选项连续派发 `mousedown` + `click`，共享的 Vue Combobox 会发出两次选择事件。真实浏览器里候选项在 `mousedown` 后就被移除、收不到 `click`，所以用户操作不受影响。该组件不在本批名下，没有改，报给主控。

### 按原版保留的行为（未修）

- 创建入口只在空状态里；列表非空时页面没有创建按钮。
- 页面自身不按 `userLevel` 隐藏入口；低级别账号若绕过容器页直接渲染本页，会看到「暂无 Manager」+「创建第一个 Manager」。
- 抽屉的「编辑」「私聊」不按 `userLevel` 门控。
- 视图模式不持久化。
- 创建弹窗运行时未选时界面显示 openclaw，但提交体不带 `runtime`。
- 编辑弹窗运行时恒禁用，却仍显示「改为 QwenPaw 后保存即可升级」的提示。
- Skills 弹窗无改动也能提交。
- Env 保存后 Controller 不回显时只提示「未生效」，请求本身照发。
- `manager-detail-dialog` 无调用方。

### 浏览器实测情况（mock 18838 + vite 6038）

- **admin（级别 3）已实测**：列表渲染、表格视图与三种排序、搜索过滤与清除、导出 JSON、编辑弹窗保存后刷新页面仍为新值、抽屉摘要、模型 / Env / MCP（含校验报错）/ Skills / SOUL.md（含空内容拦截与确认）/ Manager 配置保存后刷新页面仍为新值、休眠 / 唤醒、重启确认、日志按需加载、抽屉「编辑」、「私聊」跳转、存量 CoPaw 升级、删除（取消不发请求、确认后消失）、空状态创建后卡片出现并在刷新后仍在、不回显 spec 的 Manager 的各项降级文案（「Controller 未回显」、日志 404、Env 未生效提示）、与「用户」页来回切换 3 轮无空白。控制台只有 `GET /api/dashboard/theme/` 的 404（非本批）与预期中的日志 404，无页面错误。
- **operator（级别 2）/ viewer（级别 1）已实测**：菜单没有 Managers 入口；直接访问该地址落在「成员与团队」占位页（另一批次的 `resources-section.vue` 尚未转写），没有 managers 请求，写请求为 0。

### 未验证

1. **级别 1 / 2 下抽屉的只读形态**没有在真实浏览器里看过（这两个级别到不了本页），只有单测覆盖。
2. **403 专用文案**在浏览器里没有触发过（admin 的写操作 mock 都放行），只有单测覆盖。
3. **`manager-detail-dialog.vue`** 及其两个子件没有浏览器验证，也没有单测。
4. **`ManagerDetailPanel` 内联到「团队与 Agent」页**的形态（带 `class="min-h-0 flex-1"`、不传 `onEdit`）没有验证，该页属于其它批次。
5. **窄屏布局、深色主题**没有逐项比对。
6. 浏览器测试期间，开发服务器多次在没有人操作的情况下推送整页刷新（与并行批次写文件的时间吻合），导致前两轮完整流程中途丢失抽屉 / 弹窗状态而失败；第三轮同一脚本 20 步全部走完。上面列出的实测结论取自走完的那一轮与分段脚本。
