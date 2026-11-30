# C8a · 任务页 + 项目层 对照清单

## 对外接口差异

下表列出所有不是按 PORTING-GUIDE §3 机械推导、或与源写法不同的地方。页面入口由外壳的 section 注册表（`shell/section-registry.ts` 的 `tasks`）引用；其余组件目前只在本批内部互相引用。

回调的取舍规则：**需要等待返回值的回调保留为函数 prop，其余改事件**。本批源文件里没有任何一个回调被调用方 `await` 或读取返回值，所以全部改成了事件；唯一保留为函数 prop 的是看板任务卡的 `onClick`，原因不是返回值，而是原版用"有没有传这个回调"来决定卡片是否可点（见该行）。

| 组件 | 原版 | 现在 |
| --- | --- | --- |
| 页面入口 `TasksSection` | `tasks-section.tsx` 的**具名导出**，无 props | `tasks-section.vue` 的**默认导出**，无 props、无事件、无插槽，单根 `<div class="space-y-4">`。引用写法 `defineAsyncComponent(() => import('./tasks-section.vue'))`。**不带扩展名的 `./tasks-section` 解析到 `.ts`**，导入页面必须写 `.vue` |
| `tasks-section.tsx` 顶部的常量 / 纯函数 / 类型 | 文件内私有，不导出 | 因子组件也要用，移到 `tasks-section.ts` 并导出：`TaskStatusColumn`、`TASK_STATUS_COLUMNS`、`PROJECT_STATUS_LABEL`、`OUTCOME_LABEL`、`MARKER_LABEL`、`shortId`、`displayTime`、`findManagerByMatrixId`、`findWorkerByName`、`DAG_NODE_FILL`、`ViewMode`、`ProjectSort`、`TASKS_VIEW_KEY`、`TASKS_PROJECT_KEY`、`isTasksViewMode`、`isProjectIdOrNone`、`TaskMetaDetail` |
| `TaskCard`（原 `tasks-section.tsx` 文件内私有） | `{ task, managerName?, workerTeam?, highlightProjectId?, onClick?, selected?, showStatus? }` | `tasks-section-task-card.vue`，同名 props。**`onClick` 保留为函数 prop**（`:on-click="() => …"`）：传了才有 `role="button"` / `tabindex="0"` / `aria-pressed` 与回车、空格激活，没传就是一张静态卡。事件无法让子组件知道父级有没有监听，所以不能改成 emit。`selected` 缺省必须是 `undefined`（不是 `false`），否则 `selected ?? highlightProjectId === task.projectId` 的回退失效 |
| `ProjectCard`（原 `tasks-section.tsx` 文件内私有） | `{ project, taskCount, selected, onSelect, onMetaSaved? }` | `tasks-section-project-card.vue`：`:project` `:task-count` `:selected` + `@select="(id: string) => …"` + `@meta-saved`。原版 `onSelect` 由父级闭包带项目 id，这里事件自己带 id |
| `TaskDetailSheet`（原 `tasks-section.tsx` 文件内私有） | `{ task, teamId?, onClose, onOpenProject }` | `tasks-section-task-detail-sheet.vue`：`:task`（可为 `null`，`null` 即关闭）`:team-id` + `@close` + `@open-project` |
| `StatusBadge` / `ProjectStatusBadge` / `OutcomeBadge` / `ProjectPlanPreview` / `ProjectDagView`（原文件内私有） | `{ status }` / `{ status }` / `{ outcome }` / `{ project }` / `{ project, tasks }` | 拆成 `tasks-section-status-badge.vue`、`tasks-section-project-status-badge.vue`、`tasks-section-outcome-badge.vue`、`tasks-section-project-plan-preview.vue`、`tasks-section-project-dag-view.vue`，同名 props，无事件。`PlanItemRow` 没有单独成文件，内联在 `…-project-plan-preview.vue` 里 |
| `WorkflowDetail` | `{ projectId, teamId? }` | `projects/workflow-detail.vue` 默认导出，`:project-id` `:team-id`，无事件 |
| `TaskDetailRow` | `{ task, projectId, teamId?, roomId?, onMetaSaved? }` | `projects/task-detail.vue` 默认导出，`:task` `:project-id` `:team-id` `:room-id` + `@meta-saved` |
| `CancelTaskButton`（原 `task-detail.tsx` 文件内私有） | `{ projectId, taskId, teamId? }` | 拆成 `projects/task-detail-cancel-button.vue`，同名 props，无事件。根是"按钮 + 弹窗"两个节点（原版是 Fragment） |
| `MetaEditorModal` | `{ open, onOpenChange, kind, id, title?, teamId?, onSaved?, onUnsupported? }` | `projects/meta-editor.vue` 默认导出：`:open` + `@update:open`（可写 `v-model:open`）`:kind` `:id` `:title` `:team-id` + `@saved` + `@unsupported`。三个回调原版都不等待返回值 |
| `MetaEditorEntry` | `{ kind, id, title?, teamId?, onSaved?, label?, className?, stopPropagation? }` | `projects/meta-editor-entry.vue` 默认导出：`className` → `class`；`onSaved` → `@saved`；`label` 默认 `编辑 meta`、`stopPropagation` 默认 `true` 不变。入口被隐藏时渲染为空（对应原版 `return null`） |
| `meta-editor.tsx` 的类型 / 常量 | 导出 `MetaKind`、`MetaEditorModalProps`、`MetaEditorEntryProps`；其余私有 | 移到 `projects/meta-editor.ts`，导出 `MetaKind`、`VALIDATION_TEXT`、`Notice`、`NOTICE_TONE`、`Phase`、`unsupportedMetaTargets`、`targetKey`。**两个 `…Props` 接口不再导出**（props 定义在各自 SFC 的 `defineProps` 里；原版也没有别的文件引用这两个接口） |
| `ArtifactLink` | `{ href, label, roomId?, assignee? }` | `projects/artifact-link.vue` 默认导出，同名 props，无事件。根是"芯片 + 弹窗"两个节点（原版是 Fragment），所以给它传 `class` 不会落到芯片上 |
| `SourceView`（原 `artifact-link.tsx` 文件内私有） | `{ text, anchorLine, onAnchor }` | 拆成 `projects/artifact-link-source-view.vue`：`:text` `:anchor-line` + `@anchor="(line: null \| number) => …"` |
| `ArtifactCommentPanel` | `{ roomId?, artifact, anchorLine, anchorCoordinate?, defaultAssignee? }` | `projects/artifact-comment-panel.vue` 默认导出，同名 props，无事件 |
| `ProjectStatusBadge` / `DegradedBanner`（`projects/status-views.tsx` 两个具名导出） | `{ status }` / `{ degraded?, degradedReason?, error? }` | `projects/status-views.vue`（默认导出 = `ProjectStatusBadge`）与 `projects/status-views-degraded-banner.vue`，同名 props |
| `ProjectCard`（`projects/project-card.tsx`） | `{ project, selected, onSelect }` | `projects/project-card.vue`：`:project` `:selected` + `@select` |
| `WorkflowDagView` | `{ projectId, teamId? }` | `projects/workflow-dag-view.vue` 默认导出，同名 props。它传给 `ProjectDagSvg` 的 `onStuckNodeClick` 沿用该组件现有的函数 prop 接口 |
| `ProjectAttentionPanel` | `{ projectId, teamId?, now }` | `project-attention-panel.vue` 默认导出，同名 props。原版私有的 `AttentionRow` 内联 |
| `ProjectEventsPanel` / `ProjectTimelinePanel` / `ProjectSignalEventsPanel` | `{ projectId, teamId? }` | 同名 `.vue` 默认导出，同名 props。原版私有的 `StatusSpan`、`PayloadSummary`、`EventRow` 内联 |
| `ProjectSpawnsPanel` | `{ projectId, teamId? }` | `project-spawns-panel.vue` 默认导出，同名 props |
| `SpawnSessionMessages`（`project-spawns-panel.tsx` 的第二个**具名导出**） | `{ projectId, sessionId }` | `project-spawns-panel-session-messages.vue` 默认导出，同名 props |
| `SpawnWorkerGroup` / `SpawnNodeRow` / `SpawnMessageRow`（原文件内私有） | `{ group, projectId }` / `{ node, depth, hasChildren, collapsed, onToggleCollapse, projectId, messagesOpen, onToggleMessages }` / `{ message }` | `project-spawns-panel-worker-group.vue`、`project-spawns-panel-node-row.vue`（两个回调 → `@toggle-collapse` `@toggle-messages`）、`project-spawns-panel-message-row.vue` |
| `project-spawns-panel.tsx` 顶部的常量 / 纯函数 / 类型 | 文件内私有 | 移到 `project-spawns-panel.ts` 并导出：`STATUS_META`、`fmtSpawnTime`、`activationKeyDown`、`MessagesState`。**不带扩展名的 `./project-spawns-panel` 解析到 `.ts`** |

## 范围

源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径都省略这两个前缀；`S/` = `components/dashboard/sections/`，`P/` = `S/projects/`）。

- 源 17 个非测试文件：`S/tasks-section.tsx`、`S/task-selectors.ts`、`P/` 下 9 个（`artifact-comment-panel`、`artifact-link`、`meta-editor`、`project-card`、`status-views`、`task-detail`、`workflow-config.ts`、`workflow-dag-view`、`workflow-detail`）、`S/project-attention-panel.tsx`、`S/project-events-panel.tsx`、`S/project-signal-events-panel.tsx`、`S/project-spawns-panel.tsx`、`S/project-timeline-panel.tsx`
- 源 7 个测试文件，共 36 条

目标共 **42 个文件、7,122 行**：30 个 `.vue`、5 个 `.ts`、7 个测试文件（36 条）。没有 `未转写` 项；2 项 `已转写-有偏差`（`task-detail-cancel-button`，回调写法；`tasks-section` 诊断横幅里一处区域级 lint 例外）。

`P/artifact-state-badge.tsx`、`P/release-controls.tsx`（及其测试）在任务清单里列在本批名下，但开工时**已由 C4b 落地**为 `P/artifact-state-badge.vue`、`P/release-controls.vue`、`P/release-controls.test.ts`，本批只导入 `release-controls.vue`、没有改动这三个文件，也没有把它们计入上面的文件数与测试数。

本批没有建任何占位文件，也没有改动本批名下文件与本文档以外的任何文件。

## 通用约定（下表不再逐行重复）

- 文案、Tailwind 类名、`aria-*` / `role` / `data-testid` 逐字与源一致。`@lucide/vue` 图标都显式补了 `aria-hidden="true"`（原版带 `aria-label` 的图标除外，如任务卡的 `任务正在执行`）。
- 请求只走 `@/core/request` 的 `atFetch` 与既有 lib（`agentteams-projects-api`、`agentteams-api`、`api-base` 的 `requestJson`、`matrix-write`、`artifact-comment`）/ hooks（`useApiTaskBoard`、`useMergedTaskBoard`、`useProjectWorkflow`、`usePauseProject`、`useResumeProject`、`useReplanProject`、`useCancelProjectTask`、`useProjectRoomTimestamps`、`useManagers`、`useWorkers`），没有裸 `fetch(`。
- 页面里没有读写 `window.location.hash`，也没有用 `@/lib/nav-hash` 的 `currentHashParams`。深链参数经 `@/core/router-bridge` 的 `getHash` / `currentHashParams` / `onHashChange` 读取；切 section 用 `useActiveSection().setActiveSection`，开会话用 `openChatRoom`，与原版调用点一一对应。
- 级别：会话 `userLevel`（3 = 管理员，2 = 操作，1 = 只读）。**本批所有文件里都没有按级别的判断**（原版如此，见「权限对照」）。
- React 的 `useState` → `ref`；`useMemo` → `computed`；`useEffect` → `watch`（带 `onCleanup`）/ `onMounted`；`Set` 状态整体替换成新 `Set`。
- `framer-motion` 的 `AnimatePresence` + `motion.div` → `<TransitionGroup>` + scoped CSS。

## 对照表

### 任务看板页

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/tasks-section.tsx（`TasksSection`） | S/tasks-section.vue | **数据双轨**：主源 `useApiTaskBoard()`（Controller 项目 API）；它 `degraded` 时才启用 `useMergedTaskBoard({ refetchInterval: 8000 })`（MinIO 直读），任务、项目、加载态、刷新都跟着切到降级源。Matrix 实时任务（`useTaskStore` 的 `tasks`）叠加在上面：看板已有的任务只覆盖 `status`；看板没有的任务按实时事件补一条（`source: 'matrix-live'`）。合并后按 `createdAt` 新→旧 | 已转写 | 降级轨道浏览器已触发（对项目列表接口注入 500） |
| 同上 | 同上 | **页头**：标题 `任务看板`；**看板 / 项目** 两个视图按钮（当前视图 `default`，另一个 `outline`），点击切换并写 localStorage（`agentteams:tasks-view`）；**刷新**按钮：加载中禁用且图标转圈，`title` 随是否降级变化（`清空 Matrix 缓存并重新拉取 MinIO 任务` / `清空 Matrix 实时叠加并重新拉取 Controller 项目 API`），点击 → 清空实时任务 store、重拉当前数据源 | 已转写 | 页面末尾的隐藏 `<div data-reload-key>` 照留（原版用它承载 `reloadKey`） |
| 同上 | 同上 | **状态汇总条**（`aria-label="任务状态汇总"`）：进行中（`assigned` + `in_progress`）/ 已完成 / 需修订 / 阻塞 / 失败 五个计数，基于**未经搜索过滤**的全部任务 | 已转写 | 待办、待验收不在汇总里（原版如此） |
| 同上 | 同上 | **MinIO 诊断横幅**：仅当"已降级 且 有 bucket 且 扫描到 0 个 key 且 不在加载"时出现；标题 `MinIO 暂未发现任务数据（Controller API 已降级）`，显示 bucket、固定扫描路径、命中的前缀（有才显示）与一段说明 | 已转写-有偏差 | 说明段落里行内 `<code>` 两侧不能有空白，oxfmt 与 eslint 的 `vue/html-closing-bracket-newline` 在这一行互相改写，用了**区域级、单规则**的 `eslint-disable … eslint-enable`（只包这一个 `<p>`，写了原因）。渲染结果与原版相同。**浏览器未触发**（模拟服务的 MinIO 轨道总能扫到 key） |
| 同上 | 同上 | **搜索框**（占位 `搜索任务标题 / Run ID / 负责人 / 项目 ID...`）：不区分大小写地匹配标题、`runId`、负责人、`projectId`；同时过滤看板列和项目视图里每个项目的任务数 / 任务网格 | 已转写 | 不过滤左栏项目列表本身，也不影响汇总条（原版如此） |
| 同上 | 同上 | **看板视图 · 空态**：过滤后 0 条 → 一个空态框。标题：加载中 `正在加载任务…`；降级且 MinIO 也报错 `暂时无法读取任务`（描述 `请刷新重试。`）；有搜索词 `未找到匹配任务`（`试试其他关键词。`）；否则 `暂无任务`（`与助手创建任务后，可以在这里跟进执行进度。`） | 已转写 |  |
| 同上 | 同上 | **看板视图 · 有任务**：两个 `<section>`（`aria-label`）：`任务流程`（待办 / 已派发 / 进行中 / 待验收 / 已完成，`xl` 下五列）与 `需要关注`（阻塞 / 需修订 / 失败；存在状态无法识别的任务时再多一列 `未知`）。每列固定高 360px、内部滚动；列头显示色点（进行中列有任务时 `motion-safe:animate-pulse`）、列名、计数；空列显示 `暂无任务`。状态无法识别的任务归入 `未知` 列。卡片进出场动画：进场 `opacity 0, y 6px → 1, 0`，退场 `opacity 0, scale .95`，0.15s | 已转写 | 动画改 `<TransitionGroup name="tasks-section-card">`；空列的 `暂无任务` 放在过渡组外面（原版在 `AnimatePresence` 里面但不是 motion 元素，没有动画），见偏差 6 |
| 同上 | 同上 | **点看板任务卡** → 打开右侧任务详情抽屉（卡片 `aria-pressed` 置真）；关闭抽屉 → 清除选中。抽屉里**查看项目详情** → 选中该任务所属项目、切到项目视图、关闭抽屉。抽屉请求任务 meta 时带的团队取自该任务所属项目的 `teamId` | 已转写 |  |
| 同上 | 同上 | **项目视图 · 左栏**：没有项目 → 空态 `暂无项目` / `Manager 创建项目后会写入 shared/projects/{id}/meta.json`。有项目 → `选择项目（N）` + 排序下拉（`时间 新→旧` 默认 / `时间 旧→新` / `名称`）。时间取 `completedAt ?? createdAt`，没有时退到项目房间最后一条消息的时间（`useProjectRoomTimestamps`，按名称排序时不发请求）；两边都没有时间的按名称、只有一边没有的垫底。**点项目卡** → 选中并写 localStorage（`agentteams:tasks-selected-project`）。卡片上保存 meta 成功 → 重拉看板 | 已转写 | 选中项目**不会改地址栏**（原版如此）；所以带 `?project=` 刷新时以地址里的为准，见下面"深链"一行 |
| 同上 | 同上 | **项目视图 · 右栏**：没有选中项目（即一个项目都没有）→ `从左侧选择一个项目查看详情`。选中 → 项目名（`h3`）+ 状态徽标、`runId`、房间 id 按钮（`title="打开该项目的协作空间会话"`，点击 → `openChatRoom`，没有房间不显示）、`执行计划`（`ProjectPlanPreview`）、依赖图（`ProjectDagView`）；项目 `source === 'api'` → 嵌入 `WorkflowDetail`；否则 → `该项目的任务 (N)` + 不可点的任务卡网格。**布局**：外层 `lg:h-[calc(100vh-220px)] lg:grid-rows-[minmax(0,1fr)]`，左右栏各自内部滚动，右栏滚动容器 `max-h-[calc(100vh-260px)] lg:max-h-none lg:h-full overflow-y-auto overscroll-contain` | 已转写 | 右栏顶部的项目名来自看板列表，`WorkflowDetail` 里的标题来自工作流接口；保存项目 meta 后后者立刻更新、前者要等下一次看板重拉或刷新（原版 `WorkflowDetail` 的保存回调只重拉工作流，照留；浏览器已确认） |
| 同上 | 同上 | **选中项目的取值**：没有显式选中时显示第一个项目（派生值，不写存储）。存储里的项目 id 已不在看板上、且看板已有数据 → 清掉存储值（`isStaleProjectSelection`）；看板还在加载（项目列表为空）时不清 | 已转写 |  |
| 同上 | 同上 | **深链**：挂载时先一次性取走待决策卡留下的 `pendingProjectKey`（有则切到项目视图并选中）；再读地址——仅当当前路径是 `workbench/tasks` 且带 `?project=<id>` 时，切到项目视图并选中该项目。之后每次（虚拟）hashchange 重新应用一次，所以在本页内再跳一个不同的 `?project=` 也会切换 | 已转写 | 原版 `#workbench/tasks?project=P` ↔ 现路由 `/agentteams/workbench/tasks?project=P`。`pendingProjectKey` 这条路径浏览器未实测（见「未验证」） |
| 同上 | 同上 | **未登录 Matrix**（`isLoggedIn` 为假）：页面底部追加一张卡 `尚未登录 Matrix` / `登录后可看到 Manager / Worker 实时工作汇报` + **前往聊天登录** → `setActiveSection('chat')` | 已转写 | 浏览器未触发（进入应用即已登录） |
| S/tasks-section.tsx（`TaskCard`） | S/tasks-section-task-card.vue | 第一行（`showStatus` 为真、或有 `outcome`、或有前置依赖时才渲染）：状态徽标（`showStatus`）、验收结果徽标、依赖徽标 `×N`（`title="依赖 N 个前置任务"`）。标题；`showStatus` 为假且任务进行中 → 标题右侧转圈图标（`aria-label="任务正在执行"`）。`runId` 截 22 字符。负责人：是 Manager（`managerName`）显示皇冠 + Manager 名，否则显示人形 + `assignedTo`；有 `workerTeam` 追加 `· <团队>`。创建时间（`刚刚` / `N 分钟前` / `N 小时前` / `MM/DD`，0 显示 `—`）。有 `roomId` → 来源空间按钮（`title="打开来源空间会话"`，id 截 24 字符），点击 → `openChatRoom`，**不触发卡片自身的点击** | 已转写 | 拆文件。看板里 `showStatus=false`（列头已表达状态）；项目视图任务网格里不传 `onClick`，卡片不可点 |
| S/tasks-section.tsx（`ProjectCard`） | S/tasks-section-project-card.vue | `role="button"` `tabindex="0"` `aria-pressed`；点击 / 回车 / 空格 → `select(runId)`；选中态 `border-violet-500/50 ring-1 ring-violet-500/30`。内容：状态徽标、`N 阶段`、`N 任务`、项目名、`runId`、`plan 进度 done/total · pct%` + 进度条、负责人、`N Worker`、`N 进行中`（>0 才显示）、`N 阻塞`（>0 才显示）。`source === 'api'` 的项目在名称旁显示**编辑 meta** 入口；点它**不会选中卡片** | 已转写 | 拆文件。从卡片打开的 meta 弹窗里的点击也不会冒到卡片上，机制与原版不同，见偏差 3 |
| S/tasks-section.tsx（`ProjectPlanPreview` + `PlanItemRow`） | S/tasks-section-project-plan-preview.vue | 所有阶段都没有条目 → `该项目暂无 plan.md 计划阶段`。否则逐阶段：标题 + `done/total`；阶段没有条目 → `无子任务`；每个条目显示标记（完成绿色删除线 / 进行中紫 / 阻塞红 / 其余灰，`title` 为 `待办` `进行中` `完成` `阻塞` `需修订` 或原字符）、文本（完成加删除线）、`@ <owner>`、`(<taskId 截 18>)` | 已转写 | 拆文件，`PlanItemRow` 内联 |
| S/tasks-section.tsx（`ProjectDagView`） | S/tasks-section-project-dag-view.vue | 该项目没有任务节点 → 不渲染。只有 1 个节点且没有边 → `依赖图` + `该项目任务之间暂无依赖关系`。否则 `依赖图` + `N 任务 · M 依赖[ · K 外部依赖]` + `ProjectDagSvg`（`title="<项目名> 任务依赖图"`，配色 `DAG_NODE_FILL`） | 已转写 | 拆文件。不渲染时 DOM 里留一个注释节点（原版 `return null`） |
| S/tasks-section.tsx（`TaskDetailSheet`） | S/tasks-section-task-detail-sheet.vue | `task` 非空即打开；标题 = 任务标题（兜底 `任务详情`），副标题 `查看任务状态、执行说明与交付结果`。打开即 `GET /api/agentteams/tasks/<id>/meta[?team=<团队>]`（不重试）。状态：详情 `status === 'submitted'` → `待验收` 徽标，否则任务状态徽标；有 `outcome` 追加验收结果徽标。字段：负责人（空 → `未分配`）、任务编号、所属项目（有 `projectId` 才显示，**查看项目详情** → `openProject`）、前置依赖（有才显示，`、` 分隔）。加载中 `正在加载详情…`（`role="status"`）；失败 `详情暂时无法加载` + **重试** → 重新请求（`role="alert"`）。`任务说明`：`description` → `summary` → 任务 `spec` → `暂无补充说明`。`执行结果`（有 `result_summary` 或 `result_path` 才显示）。`交付文件`（有才显示）：字符串原样；对象取 `name` → `path` → `description` → `交付文件`。关闭 → `close` | 已转写 | 拆文件。请求失败时任务说明等区块仍按任务自带字段显示（原版如此） |
| S/tasks-section.tsx（`StatusBadge` / `ProjectStatusBadge` / `OutcomeBadge`） | S/tasks-section-status-badge.vue、S/tasks-section-project-status-badge.vue、S/tasks-section-outcome-badge.vue | 任务状态徽标：未知状态 → `未知`（outline）；否则列配置的颜色 + 图标 + 名称，进行中图标转圈。项目状态徽标：`规划中` / `进行中` / `已暂停` / `已完成` / `未知`。验收结果徽标：`成功` / `成功 (附注)` / `需修订` / `阻塞`；没有结果不渲染 | 已转写 | 拆文件 |
| S/tasks-section.tsx（顶部常量 / 纯函数） | S/tasks-section.ts | 9 个状态列的配置（键 / 名称 / 描述 / 颜色 / 图标）、项目状态与验收结果文案、plan 标记文案、`shortId`、`displayTime`、`findManagerByMatrixId`、`findWorkerByName`（先按名字、再按 Matrix id）、依赖图配色、两个 localStorage 键与校验函数、任务 meta 详情类型 | 已转写 |  |
| S/task-selectors.ts | S/task-selectors.ts | `isStaleProjectSelection(selected, runIds)`：`null` → 假；列表为空（加载中）→ 假；否则"不在列表里"为真 | 已转写 | 逐字 |

### 项目治理面板（工作流详情）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| P/workflow-detail.tsx（`WorkflowDetail`） | P/workflow-detail.vue | **三态**：加载中 `加载工作流…`；出错或无数据 → 409 时显示 `该项目 id 在多个团队下存在（Controller 返回 409）。` + 一段处理建议，其他 → `无法加载项目工作流（项目不存在或 API 不可用）`；成功 → 下面各区块。写操作用的团队 = 传入的 `teamId`，没有则取工作流返回的 `team_id` | 已转写 | 409 分支浏览器未触发 |
| 同上 | 同上 | **标题行**：工作流标题 + 状态徽标 + **编辑 meta** 入口（保存成功 → 重拉工作流）。**暂停**按钮：仅 `active` / `planning` 时出现，请求中禁用，点击 → 打开暂停弹窗。**重规划**按钮：仅 `active` 且 `plan_type`（缺省 `dag`）为 `dag` 时出现，请求中禁用。**刷新**图标按钮 → 重拉工作流，重拉中禁用并转圈 | 已转写 | **三个写入口都不看 `userLevel`**（原版如此，照留；只读账号点了由服务端回 403） |
| 同上 | 同上 | **暂停弹窗**：标题 `暂停项目`；原因输入框（可选，占位 `暂停原因（可选，将通知团队）`）；**取消** → 关闭；**确认暂停** → `POST …/pause`（原因去空白，空则不带），请求中按钮禁用并转圈。成功 → 关闭、清空原因、toast `项目已暂停` / `团队已收到暂停通知`；失败 → toast `项目暂停失败（HTTP <状态码>）` + 服务端原因（非 `ApiError` 时不带状态码），弹窗保持打开 | 已转写 |  |
| 同上 | 同上 | **重规划弹窗**：点「重规划」时用当前图预填——每个任务 `{ taskId, title（取 summary，没有则 id）, assignedTo?（有才带）, dependsOn?（由边反推，有才带） }`，**不带 status**；2 空格缩进。**提交重规划**：先本地解析——不是合法 JSON → toast `JSON 解析失败` + 解析器报错；不是数组 → toast `JSON 解析失败` / `必须是 tasks 数组（JSON）`；都不发请求。通过 → `POST …/replan`。成功 → 关闭、清空、toast `项目已重规划` / `新 DAG 已生效`；失败 → toast `项目重规划失败（HTTP <状态码>）` + 原因，弹窗保持打开、内容保留 | 已转写 | 非数组时抛的是 `TypeError`（原版 `Error`），文案相同，见偏差 8。成功分支浏览器未走通（模拟服务在有任务执行中时固定回 409） |
| 同上 | 同上 | **概要行**（有 `team_id` 才显示）：`团队 <id> · <mode，缺省 project> · <plan_type，缺省 dag>[ · 来源 <source>]`。**中断**区（有中断才显示）：`暂停原因：…`（有才显示）；每条中断显示内容、`— <描述>`、`action: <动作>[ · 可接受(恢复)]`；**第一条** `action === 'resume'` 且 `allow_accept` 的中断上显示**恢复执行**按钮 → `POST …/resume`，请求中禁用并转圈；成功 toast `项目已恢复` / `任务继续执行`，失败 toast `项目恢复失败（HTTP …）` | 已转写 |  |
| 同上 | 同上 | **Loop 进度**（工作流带 `loop` 才显示）：状态；`暂停来源：`（`user` → `人工`，`project` → `项目`，其余原样，`、` 分隔）；`当前轮/最大轮` 进度条（两者都是数字才显示，宽度封顶 100%）；目标；loop 任务列表（id、标题、指派人、状态徽标） | 已转写 |  |
| 同上 | 同上 | **下一步（N）**：`next` 里每个任务一个徽标，显示节点名（找不到用 id）。**任务分布**：`task_count` 每个状态一个徽标 `<状态名>: <数量>`（不认识的状态显示原值）。**任务详情（N）**：每个任务一行 `TaskDetailRow`，行上保存 meta 成功 → 重拉工作流。随后依次是待决策、子会话、时间线、事件流、信号五个面板。**节点（N）**：两列网格，每格显示名称、id、指派人、状态徽标 | 已转写 | 区块顺序与原版一致 |
| P/task-detail.tsx（`TaskDetailRow`） | P/task-detail.vue | **首行**：任务 id、**编辑 meta** 入口、状态徽标（状态先归一化）、指派人、`验收：<result_status>`、摘要（截断，`title` 为全文）、**取消**按钮（状态不在 `completed` / `revision` / `blocked` / `cancelled` 里才出现）、展开箭头（有 `spec_path` 或状态转换记录才出现，`title` 随展开态变化）。**展开后**：`规格：` + 规格文件芯片（可预览 / 下载）；`状态转换（N，新→旧）` 每条显示时间（`MM-DD HH:mm`）、`from → to`（`from` 为空显示 `∅`）、动作、`（操作人）`、备注；`tracing 过滤：agentteams.project.id=… · agentteams.task.id=…`。**产物行**（有 `result_path` 或交付物才出现）：`产物：` + 放行控制（`ReleaseControls`，compact）+ `结果文件` 芯片（有 `result_path`）+ 每个交付物一个芯片（显示文件名） | 已转写 | **编辑 meta、取消都不看 `userLevel`**（原版如此）。放行控制是 C4b 的组件，它自己按 `userLevel >= 2` 显示放行按钮。规格文件芯片不传 `roomId`，所以它的预览里没有评论面板（原版如此） |
| P/task-detail.tsx（`CancelTaskButton`） | P/task-detail-cancel-button.vue | 红色小按钮 `取消`（`title="取消任务"`），请求中禁用；点击 → 弹窗 `取消任务`，原因输入框（占位 `取消原因（必填）`）；**关闭** → 关闭；**确认取消**：原因为空白或请求中禁用；点击 → `POST …/tasks/<id>/cancel`（原因去空白）。成功 → 关闭、清空、toast `任务已取消` / `团队已收到取消通知`；失败 → toast `项目取消任务失败（HTTP …）` + 原因 | 已转写-有偏差 | 原版把成功 / 失败回调传给 `mutate()`；这里改成 `mutateAsync().then().catch()`。原因见偏差 1：照搬原写法时**成功提示会丢**（浏览器里前后对照过）。用户看到的结果与原版一致 |
| P/meta-editor.tsx（`MetaEditorModal`） | P/meta-editor.vue | 标题 `项目 meta — <名>` / `任务 meta — <名>`（没有 `title` 用 id）。**每次打开、或打开期间换了目标** → 清空状态并 GET 原文 + ETag（项目 `getProjectMeta(id)`；任务 `getTaskMeta(id, teamId)`），加载中 `加载 meta…`。读取失败：404 / 405 → 发 `unsupported` 并关闭（不提示）；`ambiguous` → `同一任务存在于多个团队（409 ambiguous_task），请从带团队归属的入口重试`；403 → `无权限读取 meta`；其他 → 错误文案（兜底 `加载 meta 失败`）；错误态有**重试**按钮。**就绪态**：等宽文本框（`aria-label="<种类> JSON"`，14 行）；本地校验不过时显示原因（空 / 非法 JSON / 不是对象 / 超过上限），**保存**禁用；**重读**按钮 → 重新 GET，丢弃编辑内容（保存中禁用）；`ETag: <值>`（没有显示 `（无）`） | 已转写 |  |
| 同上 | 同上 | **保存**（就绪、校验通过、有 ETag、不在保存中才可点）→ PUT + `If-Match`。成功 → toast `meta 已保存`、发 `saved`、关闭。404 / 405 → 发 `unsupported` 并关闭。**409 冲突** → 保留编辑内容，显示 `已被他人修改（409），编辑内容已保留：点「重读」放弃自己的修改，或点「覆盖」以最新版本为基线保存。`，自动重读一次只换 ETag，按钮文案变**覆盖**（再点即以新 ETag 保存）。`ambiguous` → 同上那句多团队提示。其他（400 / 403 / 428 / 5xx）→ 原样显示服务端错误（兜底 `保存 meta 失败`）。**关闭**按钮：保存中禁用 | 已转写 | 保存中 Esc / 点遮罩仍能关闭弹窗（原版只禁用了「关闭」按钮，照留） |
| P/meta-editor.tsx（`MetaEditorEntry`） | P/meta-editor-entry.vue | 按钮 `编辑 meta`（`title="编辑项目 meta（JSON，ETag 并发保护）"` / `编辑任务 meta（…）`）。点击 → 打开弹窗；`stopPropagation`（默认真）时阻止点击与按键冒泡，避免同时触发所在卡片的选中。弹窗报 `unsupported` → 把 `<kind>:<id>` 记入模块级集合并隐藏入口；**本次页面会话内**该目标的入口不再出现（组件重新挂载也一样，刷新页面后恢复） | 已转写 | **不看 `userLevel`**：只读账号也能看到并打开，保存时由服务端回 403 并在弹窗里显示（原版如此） |
| P/meta-editor.tsx（类型 / 常量） | P/meta-editor.ts | 四条本地校验文案、提示色调、阶段类型、"不支持的目标"集合与键函数 | 已转写 |  |
| P/workflow-config.ts | P/workflow-config.ts | 项目状态文案；节点状态颜色 / 文案；`normalizeNodeStatus`（把各种写法归到已知状态）；工作流依赖图配色；`UNCANCELLABLE_STATUSES`；`toastMutationError(action, error)`（`ApiError` → `项目<动作>失败（HTTP <状态码>）`，否则 `项目<动作>失败`，描述为错误文案）；`isSameProject`（`(团队, 项目 id)` 复合比较） | 已转写 | `isSameProject` 目前没有调用方（原版也没有） |
| P/status-views.tsx（`ProjectStatusBadge`） | P/status-views.vue | 项目状态徽标：颜色取 `PROJECT_STATUS_COLOR[status]`（没有用 `unknown` 的），文案取 `PROJECT_STATUS_LABEL[status]`（没有显示原值） | 已转写 |  |
| P/status-views.tsx（`DegradedBanner`） | P/status-views-degraded-banner.vue | `degraded` 为假不渲染。标题 `项目 API 降级`；`controller-error` → `Controller 端点存在但调用失败（可能 MinIO 不可达）`，其他 → `Controller 项目 API 不可用（Controller 未升级到含项目 API 的版本）`；有 `error` 再显示一行 | 已转写 | 拆文件。**没有任何页面引用它**（原版同样没有——独立项目页并入任务看板后留下的），只过了类型检查与 lint，没有测试、没有浏览器验证 |
| P/project-card.tsx（`ProjectCard`） | P/project-card.vue | 整块是一个按钮：标题 + 状态徽标、`project_id`、`[团队 <id> · ]<plan_type，缺省 dag> · <mode，缺省 project>`；选中态 `border-primary/50 bg-primary/5`；点击 → `select` | 已转写 | 同上：**没有任何页面引用它**（原版同样），没有测试、没有浏览器验证 |
| P/workflow-dag-view.tsx（`WorkflowDagView`） | P/workflow-dag-view.vue | 加载中 `加载工作流…`；出错或无数据 `无法加载工作流（项目不存在或 API 不可用）`；没有节点 → 空态 `该项目暂无任务节点`；只有 1 个节点且没有边 → `该项目任务之间暂无依赖关系`；否则 `依赖图` + `N 任务 · M 依赖[ · K 外部依赖]` + `ProjectDagSvg`（配色 `WORKFLOW_NODE_FILL`，带关键路径 / 条件分支 / 卡住节点）+ 图例。**点卡住节点** → 找到该节点指派人对应的 Worker 房间并 `openChatRoom`（找不到房间则不跳） | 已转写 | 同上：**没有任何页面引用它**（原版同样），没有测试、没有浏览器验证 |

### 产物预览与评论

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| P/artifact-link.tsx（`ArtifactLink`） | P/artifact-link.vue | **芯片**（一体两键）：左键 = 文件名（`title="预览：<href>"`）→ 打开预览弹窗并请求内容；右键 = 下载图标（`title="下载：<文件名>"`），下载中禁用并转圈。**下载**：取文件（`cache: 'no-store'`）→ blob → 触发浏览器下载（文件名 = `label`）；非 2xx → toast `产物下载失败` + controller 的 `message` / `error` / `HTTP <状态码>`；抛错 → toast `产物下载失败` + 错误文案 | 已转写 |  |
| 同上 | 同上 | **预览弹窗**（`sm:max-w-5xl max-w-[95vw] max-h-[90vh]`，内容区 `max-h-[70vh]` 双向滚动）：标题 `<文件名> — 预览`，副标题 = `href`。加载中 `加载中…`；非 2xx → `预览失败：<原因>`；响应 `content-type` 是 `image/*` 或扩展名是图片 → `<img>`；超过预览上限或含 NUL 字节 → `二进制或超过 <上限> 的文件不支持内联预览，请用「下载」。`；`.html` / `.htm` 或 `text/html` → 右上**下载** + **源码 / 预览**切换，默认 `HtmlPreview`（带 `baseHref`），切到源码显示逐行视图；`.md` / `.markdown` → `MarkdownMessage`；其余 → 逐行源码视图。底部**下载**按钮。关闭 → 清空预览与锚点。每次打开都重置"源码"开关与锚点 | 已转写 | 图片预览会请求两次同一地址（一次探测类型、一次 `<img src>`），`<img>` 的 `src` 直接用 `href`（原版如此，照留）。浏览器里图片实际加载成功 |
| 同上 | 同上 | **图片坐标锚点**：点图片任意位置 → 记录相对坐标（0–1，越界夹紧）并显示蓝色圆点；再点同一处（±1%）→ 取消；设坐标锚点时清除行锚点。绑定了房间时图片下方显示 `点击图片任意位置锚定坐标评论` / `已锚定 (x%, y%)，再点同一处取消`。**评论面板**：仅"绑定了房间 且 预览就绪"时出现，带上当前行锚点 / 坐标锚点与默认指派人 | 已转写 | 有 1 条测试覆盖坐标锚点全链路；浏览器未实测点图片 |
| P/artifact-link.tsx（`SourceView`） | P/artifact-link-source-view.vue | 逐行显示：行号 + 内容（空行显示一个空格以保持行高）；点某行 → 锚定该行（高亮，`title="点击取消 L<n> 评论"`），再点 → 取消（`title="点击锚定 L<n> 评论"`） | 已转写 | 拆文件。`<pre>` 内子节点之间不留换行缩进，保证空白与原版一致 |
| P/artifact-comment-panel.tsx（`ArtifactCommentPanel`） | P/artifact-comment-panel.vue | 容器 `data-testid="artifact-comments"`。标题 `评论（N）`，没有房间追加 `· 未绑定空间，只读`。**读取**：绑定房间才请求 `GET /api/matrix/rooms/<id>/messages?dir=b&limit=200`，15 秒轮询，不重试；只显示属于当前产物的评论串。每条：勾选框（`aria-label="勾选评论 <前 12 字>"`）、锚点徽标（有行号或坐标才显示）、正文、`作者 · 时间`、`已解决（<谁>）`徽标；未解决且绑定房间 → **解决**按钮 → 追加一条 `resolve` 事件并刷新。没有评论 → `暂无评论。文本工件可点击行号定位锚点。` | 已转写 |  |
| 同上 | 同上 | **新增评论**（绑定房间才出现）：输入框（`aria-label="评论内容"`，占位随锚点变化：`评论整份工件…` / `评论 L<n>…` / `评论 (x%, y%)…`）；发送按钮在内容为空白时禁用；发送 → 带作者（当前 Matrix 用户，取不到用 `unknown`）、行锚点 / 坐标锚点 → 成功后清空输入并刷新列表；失败 toast 错误文案（兜底 `评论失败`）。**批量派发**（绑定房间且有评论才出现）：指派对象输入框（`aria-label="指派对象"`，默认责任 Agent）+ `批量派发（N）`，没勾选或没填指派对象时禁用；点击 → 发结构化派单消息 → 成功清空勾选并 toast `已派发 N 条评论给 @<指派对象>`；失败 toast 错误文案（兜底 `派发失败`） | 已转写 | 发评论、标记解决浏览器已实测；**批量派发浏览器未实测**。指派对象输入框只在挂载时取一次默认值（原版 `useState` 初值，照留） |

### 项目面板

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/project-attention-panel.tsx（`ProjectAttentionPanel` + `AttentionRow`） | S/project-attention-panel.vue | 折叠头 `待决策`，默认收起；有数据后显示未处理数徽标与 `超时 N` 徽标。**展开** → 立即显示 `加载中…` 并请求 `getProjectAttention(projectId, teamId)`，之后每 15 秒轮询（上一次还没回来就跳过这一拍）；收起 / 换项目 / 卸载 → 停止轮询并丢弃在途结果。404 → `待决策端点未部署——…（上游 #1434）…`；其他错误 → 错误文案（兜底 `待决策加载失败`）；空 → `暂无待决策——Agent 发起审批/决策/升级请求后这里会聚合`。**每条**：`<kind，缺省 提问>[ · 第 N 次][ · N 个选项]`、相对时间、问题（缺省 `（无问题文本）`）、任务 id、` · <任务标题>`、` · 建议 <值>`、` · 已超时`（过期且未处理）、` · 已处理`。未处理且超时 → 红底；未处理 → 蓝底。**有 `room_id` 的条目是按钮**，点击 → `openChatRoom`；没有的是只读块 | 已转写 | `AttentionRow` 内联。超时判断用父级传入的 `now`（30 秒一跳）对比服务端的 `expires_at` |
| S/project-events-panel.tsx（`ProjectEventsPanel` + `StatusSpan`） | S/project-events-panel.vue | 折叠头 `事件流`，默认收起；有数据后显示条数徽标。**展开** → `加载中…`，从第一页起翻到尾（每页 200，最多 10 页）；之后每 15 秒整体重拉。`cursor_expired`：第一页遇到 → 从头重来；非第一页遇到 → 停止并标记截断。翻满 10 页仍有下一页 → 标记截断，显示 `更早事件超出 2000 条窗口，仅显示最近部分`。404 → `事件流端点未部署——…（上游 #1233）…`；其他错误 → 错误文案（兜底 `事件流加载失败`）；空 → `暂无转换事件——…`。**每条**（新→旧）：时间（`MM-DD HH:mm:ss` 本地）、动作、`from → to`（空显示 `—`；`completed` 绿、`in_progress` / `assigned` 蓝、`cancelled` 红）、任务 id、`by <操作人>`（去掉 `@` 与域名）、备注（截断，`title` 为全文） | 已转写 | `StatusSpan` 内联。分页 / 截断 / `cursor_expired` 分支浏览器未触发（模拟数据 36 条、一页） |
| S/project-timeline-panel.tsx（`ProjectTimelinePanel`） | S/project-timeline-panel.vue | 折叠头 `时间线`，默认收起；有快照时显示条数徽标。**展开** → `加载中…` 并请求 `getProjectHistory`（收起 / 换项目 / 卸载时中止请求，中止不报错）；失败 → 错误文案（兜底 `时间线加载失败`）；空 → `暂无干预记录`；否则每个快照一行时间。**点某个快照** → 请求该快照，在下方显示有值的字段：状态 / 标题 / 操作人 / 操作时间 / 暂停原因，以及 `任务数`；请求失败 → 不显示详情。**收起** → 关闭详情 | 已转写 | 不轮询；收起面板再展开会重新请求。详情块在面板收起后仍留在下面（原版如此，照留） |
| S/project-signal-events-panel.tsx（`ProjectSignalEventsPanel` + `PayloadSummary` + `EventRow`） | S/project-signal-events-panel.vue | 折叠头 `信号`，默认收起；有数据后显示条数徽标。**展开** → `加载中…`，请求第一页（50 条），之后每 15 秒重拉第一页并按 `event_id` 去重合并。404 → `信号端点未部署——…（上游 #1433）…`；其他错误 → 错误文案（兜底 `信号加载失败`）；空 → `暂无信号——…`。**每条**（新→旧）：时间、事件类型、`信号`徽标（`is_signal`）、任务 id、`loop #<轮次>`（没有轮次用 `loop_id`）、来源、payload 摘要 `k=v …`（空值不显示，`title` 为完整 JSON）。**加载更早的信号**（有 `next_cursor` 才出现）→ 请求下一页并合并；已加载过更早页后，轮询不会把游标改回去；加载更多失败时保留已有列表 | 已转写 | `PayloadSummary`、`EventRow` 内联 |
| S/project-spawns-panel.tsx（`ProjectSpawnsPanel`） | S/project-spawns-panel.vue | 没有 `projectId` 不渲染。挂载即 `GET …/spawns`（换项目 / 团队时重拉并中止上一个）。404 / 405 → **整张卡隐藏**。标题按钮 `子会话`（`aria-expanded`、`aria-controls`、`aria-label="展开或收起子会话"`，回车 / 空格可用）默认展开，收起时内容区 `hidden`；总数徽标（>0 才显示）；副标题 `加载中…` / `加载失败` / `按 Worker 分组 · 共 N 个` / `暂无子会话`。右上**刷新**（`aria-label="刷新子会话"`）→ 重拉，已有数据时不闪加载态，且不触发标题的展开 / 收起。内容：加载中；失败 → **加载失败 · 重试** + 简短错误；没有 Worker → `暂无子会话`；否则按 Worker 分组，容器 `max-h-[420px]` 滚动 | 已转写 | 整卡隐藏时 DOM 里留一个注释节点（原版 `return null`） |
| S/project-spawns-panel.tsx（`SpawnWorkerGroup`） | S/project-spawns-panel-worker-group.vue | Worker 名 + 该组会话总数；标题按钮可展开 / 收起（默认展开，`aria-label="展开或收起 <worker>"`）。没有会话 → `该 Worker 暂无子会话`。会话树按父子关系拍平成行；折叠某个节点后它的后代行不出现。每个节点各自记"是否折叠""是否展开消息" | 已转写 | 拆文件 |
| S/project-spawns-panel.tsx（`SpawnNodeRow`） | S/project-spawns-panel-node-row.vue | 每级缩进 14px。有子节点 → 折叠箭头（`aria-expanded`，`aria-label="展开或收起 <名>"`）；状态色点；名称（`title` = 会话 id）；状态徽标（`进行中` / `待命` / `已完成`）；`N 子会话`（>0）；最近活动时间、`创建 <时间>`（`MM-DD HH:mm`，带 `title`）；**消息**按钮（`aria-expanded`）→ 展开 / 收起该会话的消息流。有工具白名单 / 技能白名单时在下一行列出 | 已转写 | 拆文件；两个回调改事件 |
| S/project-spawns-panel.tsx（`SpawnSessionMessages`） | S/project-spawns-panel-session-messages.vue | 挂载即 `GET …/spawns/<会话>/messages`（懒加载，不随树一起拉）。加载中；404 / 405 → `暂无消息`；403 → `无权限查看`（红字）；其他错误 → **加载失败 · 重试** + 简短错误；空 → `暂无消息`；否则消息列表（`max-h-72` 滚动），`has_more` 时显示 `仅显示最近 N 条` | 已转写 | 拆文件 |
| S/project-spawns-panel.tsx（`SpawnMessageRow`） | S/project-spawns-panel-message-row.vue | 角色徽标（`user` 琥珀色，其余蓝色；没有角色显示 `?`）、名字、时间、正文；正文过长时折叠并出现**展开** / **收起**切换 | 已转写 | 拆文件 |
| S/project-spawns-panel.tsx（顶部常量 / 纯函数） | S/project-spawns-panel.ts | 三种状态的文案与配色、`fmtSpawnTime`、`activationKeyDown`（回车 / 空格触发并阻止默认行为）、消息流状态类型 | 已转写 |  |

## 权限对照（viewer / operator 与原版一致性）

本批源文件里**没有一处 `userLevel` 判断**，这里也没有加。写入口对所有级别可见、可点，拦截全靠服务端。这是原版的现状（很可能是缺陷），按"不自行加严"的要求照留。

| 入口 | 原版的级别判断 | 现在 | 浏览器实测（viewer） |
| --- | --- | --- | --- |
| 项目卡 / 工作流标题 / 任务行的「编辑 meta」 | 无 | 同 | 入口全部可见；弹窗能打开并读到内容；保存 → 服务端 403，弹窗内显示 `HTTP 403: forbidden` |
| 「暂停」「重规划」「恢复执行」 | 无 | 同 | 按钮可见；点确认 → 403，toast `项目暂停失败（HTTP 403）` |
| 任务行「取消」 | 无 | 同 | 按钮可见；确认 → 403，toast 报错 |
| 产物预览里的评论 / 解决 / 批量派发 | 无 | 同 | 未以 viewer 实测 |
| 任务行的「放行」（C4b 的 `ReleaseControls`） | `userLevel >= 2` 才显示 | 同（组件不是本批的） | viewer 看不到放行按钮；operator、admin 能看到 |

operator 实测：编辑 meta 保存成功（200）；暂停被模拟服务以 403 拒绝（模拟服务规定 2 级不能改项目，真实 Controller 是否如此**未核对**）。

## 偏差与未验证

### 转写带来的偏差

1. **取消任务按钮的回调写法**（`task-detail-cancel-button.vue`）。原版 `cancelMutation.mutate(vars, { onSuccess, onError })`。照搬到 Vue 后，浏览器里取消成功但**没有 `任务已取消` 提示**。原因：`useCancelProjectTask` 在 hook 级 `onSuccess` 里 `setQueryData` 改了工作流缓存；vue-query 的观察者是同步订阅的，响应式数据随即变化，任务行重渲染、任务变成终态、取消按钮被卸载；而 `mutate()` 级回调只在观察者还有订阅者时触发，于是被丢掉。React 版的通知是延后批处理的，回调触发时按钮还在。改成 `mutateAsync(vars).then(…).catch(…)` 后提示恢复（同一场景前后对照过）。副作用：按钮即使已卸载，失败提示也会弹出——这与原版一致（原版失败时按钮不会被卸载）。**暂停 / 恢复 / 重规划没有这个问题**（它们的 mutation 挂在不会被卸载的 `WorkflowDetail` 上，提示实测都出现），所以保持原写法。
2. **一处区域级 lint 例外**（`tasks-section.vue` 诊断横幅的说明段落）：行内 `<code>` 两侧不能有空白，oxfmt 只能把闭合括号折到下一行，而 eslint 的 `vue/html-closing-bracket-newline` 又要把它折回去，两边互相改写。用 `<!-- eslint-disable vue/html-closing-bracket-newline -- 原因 -->` 包住这一个 `<p>`，紧接着 `eslint-enable`。不是文件级关闭。
3. **从卡片里打开的 meta 弹窗与卡片点击的关系**。React 的合成事件会穿过 Portal 冒泡到卡片，原版靠入口按钮上的 `stopPropagation` 加弹窗组件自身的处理避免误选；Vue 的 Teleport 把弹窗 DOM 挂到 `body`，原生事件本来就不会冒到卡片。结果相同（浏览器确认：在卡片上点「编辑 meta」、在弹窗里操作都不会改变选中项目），机制不同。原版一侧的行为是读代码推断的，没有运行原版对照。
4. **`usePersistentState` 的恢复时机**。目标端的实现在创建时就同步应用存储值，原版在挂载后的 effect 里恢复。可见结果：刷新后不再先闪一下默认视图。深链仍在 `onMounted` 里消费，所以"地址里的 `?project=` 优先于存储值"与原版一致。
5. **不渲染时的占位**：`ProjectSpawnsPanel` 被隐藏、`ProjectDagView` 没有节点、`MetaEditorEntry` 被隐藏、`OutcomeBadge` 没有结果时，Vue 在 DOM 里留一个注释节点（原版什么都不留）。对布局无影响（父级用的是 `space-y-*` / `gap`，注释节点不参与）。
6. **看板卡片动画**：`AnimatePresence` + `motion.div` → `<TransitionGroup>`，时长 0.15s 不变，缓动用 `ease-out`（framer-motion 默认缓动曲线略有不同）；`initial={false}` 对应 `TransitionGroup` 默认不做首屏进场。空列的 `暂无任务` 放在过渡组外。
7. **拆文件导致的根节点变化**：`artifact-link.vue`、`task-detail-cancel-button.vue` 是双根（原版 Fragment），`tasks-section-project-plan-preview.vue`、`tasks-section-project-dag-view.vue`、`project-spawns-panel-session-messages.vue` 等是 `v-if` 链，都不接受透传的 `class`。本批内没有调用方给它们传 `class`。
8. **为过 lint 做的等价改写**：重规划内容不是数组时抛 `TypeError`（原版 `Error`，文案相同，只进 toast）；排序用 `toSorted` / `toReversed`（原版 `[...list].sort()` / `.reverse()`）；含双引号的占位文本（重规划输入框）挪到脚本常量；任务详情抽屉「重试」按钮内的换行由模板压缩掉，文本仍是 `重试`。
9. **图标补 `aria-hidden="true"`**：装饰性图标按 PORTING-GUIDE 都补了，原版大多没有。读屏结果只会更干净。

### 原版就有、按原样保留的行为

列在这里是为了验收时不被当成转写错误。除特别注明外，结论来自读源码，**没有运行原版对照**。

10. 所有写入口都不按 `userLevel` 隐藏或禁用（见「权限对照」）。
11. 选中项目不会写进地址栏；所以"先带 `?project=A` 进来、再手动点选 B、然后刷新"会回到 A（地址参数优先于存储值）。浏览器已确认目标端如此。
12. 保存项目 meta 后，右栏顶部的项目名（来自看板列表）要等下一次看板重拉才变，`WorkflowDetail` 里的标题立刻变。浏览器已确认。
13. meta 弹窗保存中仍可用 Esc / 点遮罩关闭；"不支持 meta"的入口只在本次页面会话内隐藏。
14. 图片预览会请求两次同一地址；规格文件芯片的预览没有评论面板；评论面板的指派对象只取一次默认值。
15. 时间线详情块在面板收起后仍显示，直到点「收起」。
16. 汇总条不含待办与待验收，也不受搜索影响；搜索不过滤左栏项目列表。
17. `P/project-card`、`P/workflow-dag-view`、`DegradedBanner`、`isSameProject` 没有任何调用方。

### 浏览器实测（Playwright 无头，模拟服务 18834 + 开发服务器 6034）

admin / operator / viewer 三种账号。脚本收集了 pageerror 与控制台错误，记录到的只有：`404 GET /api/dashboard/theme/`（外壳发出，与本批无关），以及测试中有意触发的 403 / 409 / 500。脚本在 `/tmp/c8a/t1.mjs`–`t18.mjs`。

已做：

- **看板视图**（admin）：两个分区、各列与卡片渲染模拟数据；汇总条；搜索过滤与搜不到时的空态；切到项目视图后**刷新仍在项目视图**、选中项目仍在（localStorage 两个键）。
- **任务详情抽屉**：点卡片打开，发出任务 meta 的 GET 请求（带 `?team=`），字段渲染；「查看项目详情」→ 切到项目视图并选中。
- **项目视图**：4 张项目卡；三种排序；点击 / 回车选中；卡片上点「编辑 meta」不改变选中；执行计划、依赖图；`WorkflowDetail` 的标题行、下一步、任务分布、任务详情、节点；loop 项目（`scifi-drama-20260825`）的中断卡与 Loop 进度。
- **五个面板**：待决策（3 条）；子会话（分组、点「消息」→ 懒加载该会话的消息流）；时间线（列表 → 点快照显示详情 → 收起）；事件流（36 条）；信号。
- **保存后仍在**：项目 meta 编辑 → `PUT /projects/proj-login/meta/` 200 → 标题更新 → **刷新后仍在**，ETag 版本号由 3 变 4。任务行 meta：GET / PUT 均 200、toast `meta 已保存`、工作流重拉。
- **暂停 / 恢复**：暂停弹窗 → `POST …/pause` 200 → toast、状态变 `已暂停`、「暂停」「重规划」消失、出现中断卡与「恢复执行」→ `POST …/resume` 200 → toast `项目已恢复`。
- **重规划**：非数组 → `JSON 解析失败 / 必须是 tasks 数组（JSON）`；非法 JSON → 解析错误提示；合法内容 → 服务端 409 → toast `项目重规划失败（HTTP 409）…`，弹窗保持打开。
- **取消任务**：原因为空时「确认取消」禁用；填写后 `POST …/cancel` 200 → toast `任务已取消 团队已收到取消通知`（修正后）。
- **任务行**：展开（规格、状态转换、tracing 过滤）；放行（C4b 组件）→ 点击后状态变为已放行。
- **产物预览**：`.md`、`.png`（`<img>` 实际加载）、`.json`、`.py`；发评论 → `评论（1）`；点「解决」→ `已解决`。
- **`?project=` 深链**：直接打开 `/agentteams/workbench/tasks?project=<id>` → 切到项目视图并选中；**刷新后仍选中**；不存在的 id → 回退到第一个项目；页内再跳一个新的 `?project=` → 切换选中。
- **viewer / operator**：见「权限对照」。
- **API 降级**：对 `GET /api/agentteams/projects` 注入 500 → 自动走 MinIO 轨道，看板、执行计划、依赖图、任务网格都渲染。

### 未验证

- **未登录 Matrix 的提示卡**：进入应用即已登录，没有触发。
- **MinIO 诊断横幅**（含那段带 `<code>` 的说明）：模拟服务的 MinIO 轨道总能扫到 key，没有触发。
- **`pendingProjectKey` 深链**（从待决策卡跳过来）：没有实测；`?project=` 这条路径测了。
- **重规划成功分支**：模拟服务在有任务执行中时固定回 409。
- **批量派发**、**图片坐标锚点评论**：浏览器未实测（坐标锚点有 1 条单测）。
- **工作流 409（多团队同 id）提示**、事件流的分页 / 截断 / `cursor_expired`、信号的「加载更早的信号」：浏览器未触发；信号的加载更多与去重有单测。
- **`P/project-card.vue`、`P/workflow-dag-view.vue`、`P/status-views-degraded-banner.vue`**：没有挂载点，只过了类型检查与 lint。
- **原版一侧的行为**一律是读源码得出的，没有把原版跑起来逐项对照。

## 测试对照

| 源测试文件 | 源条数 | 目标测试文件 | 目标条数 |
| --- | --- | --- | --- |
| S/tasks-section.test.tsx | 5 | S/tasks-section.test.ts | 5 |
| S/task-selectors.test.ts | 4 | S/task-selectors.test.ts | 4 |
| P/artifact-link.test.tsx | 1 | P/artifact-link.test.ts | 1 |
| P/meta-editor.test.tsx | 7 | P/meta-editor.test.ts | 7 |
| S/project-attention-panel.test.tsx | 3 | S/project-attention-panel.test.ts | 3 |
| S/project-signal-events-panel.test.tsx | 3 | S/project-signal-events-panel.test.ts | 3 |
| S/project-spawns-panel.test.tsx | 13 | S/project-spawns-panel.test.ts | 13 |
| 合计 | **36** | | **36** |

条数没有减少，断言没有放宽。与源测试的差别：

- 渲染用 `@vue/test-utils` 的 `mount`；查询用 `@/components/ui/_shared/test-helpers` 与手写的等价查询（按角色 / 文本 / label），`toBeInTheDocument`、`toHaveClass`、`toHaveTextContent` 换成等价的 DOM 断言；React 的 `act` / `waitFor` 换成 `nextTick` / `flushPromises` / 假定时器推进。
- 被 mock 的 hooks / store 返回 `ref` / `computed`（目标端约定），mock 的模块与原版相同。
- `tasks-section.test.ts`：原版有 3 条写在顶层的 `it`，这里包进了 `describe('任务看板看板视图')`（lint 要求），用例名与断言不变。
- `meta-editor.test.ts`：原版把 `@/components/ui/dialog` 整个替换成直出子节点的假件；这里用**真弹窗**（传送到 `body`），在 `document` 上查询。覆盖面只多不少。
- `project-attention-panel.test.ts`：该面板不用 vue-query，测试里没有装 `QueryClient`（原版套了一层 Provider，但组件并不依赖它）。
- `artifact-link.test.ts`：与原版一样桩了 `getBoundingClientRect`（jsdom 没有布局）。

## 门禁结果

| 门禁 | 结果 |
| --- | --- |
| `pnpm -C apps/web-antdv-next typecheck:at` | 退出码 0，全仓 0 个 `error TS`（本批文件 0） |
| vitest（7 个测试文件） | `Test Files 7 passed (7)` / `Tests 36 passed (36)` |
| oxlint `--type-aware`（42 个文件，先 fix 再查） | 退出码 0，无 error、无 warning |
| `oxfmt --check`（42 个文件） | `All matched files use the correct format` |
| eslint（42 个文件） | 退出码 0，无输出 |
| stylelint（30 个 `.vue`） | 退出码 0，无输出 |
| 浏览器实测 | 见上节；有未验证项 |

## 需要主控或其他任务配合

1. **vue-query 的回调陷阱（共享层，其他批次可能也会踩）**：`mutation.mutate(vars, { onSuccess, onError })` 的调用级回调，在"hook 级 `onSuccess` 里 `setQueryData` / 失效缓存 → 调用方组件随即被卸载"的场景下**不会触发**（详见偏差 1）。凡是"操作成功后发起操作的那个按钮 / 行会消失"的地方，照搬原版写法会丢成功提示。建议主控在 PORTING-GUIDE 里加一条，或在 hooks 层统一处理。本批只改了自己的取消按钮。
2. **`GET /api/dashboard/theme/` 404**：每次进页面外壳都会请求一次，模拟服务没有这个端点，控制台有一条报错。不影响功能。
3. **宿主标签栏**：每个不同的 `?project=` 查询会在 Vben 的标签栏里新开一个「任务看板」标签（同一路由、不同查询被当成不同标签）。原版没有标签栏，这是宿主行为，是否要按路径合并由主控定。
4. **模拟服务**：viewer 请求 `/api/matrix/rooms/<项目房间>/state/` 得到 403（放行控制读房间状态时出现，组件按"无记录"处理）；operator 暂停项目被 403 拒绝——真实 Controller 对 2 级账号是否也这样，本批无法核对。重规划在有任务执行中时固定回 409（符合 Controller 语义，但成功分支因此测不到）。没有发现端点缺失或返回形状不对导致页面渲染不出来的情况。
5. **并行开发对实测的干扰**：其他批次改动共享文件时，Vite 热更新会把被测页面重新挂载，脚本里表现为弹窗凭空消失。本批的脚本通过拦掉热更新的 WebSocket 规避；最终合并后建议在静止的代码树上再跑一遍冒烟。
