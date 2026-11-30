# C8b · 产物 / 编码执行 / 循环 / 我的工作台 对照清单

## 对外接口差异

下表列出所有不是按 PORTING-GUIDE §3 机械推导、或与源写法不同的地方。四个页面入口由外壳的 section 注册表引用；`hitl-inbox-card.vue` 之后会被别的批次（总览页等）引用，用法单独写在第一行之后。

| 组件 | 原版 | 现在 |
| --- | --- | --- |
| 四个页面入口 `ArtifactsSection` / `CodingRunsSection` / `LoopsSection` / `MyWorkbenchSection` | 各自 `.tsx` 的**具名导出**，无 props | 同名 `.vue` 的**默认导出**，无 props、无事件、无插槽，单根 `<div class="space-y-4">`。引用写法：`defineAsyncComponent(() => import('./artifacts-section.vue'))` |
| `HitlInboxCard`（供其他批次引用） | `hitl-inbox-card.tsx` 具名导出 `HitlInboxCard`，无 props | `import HitlInboxCard from '@/components/dashboard/sections/hitl-inbox-card.vue'`，**默认导出，无 props、无事件、无插槽**，直接写 `<HitlInboxCard />`。待确认项、已暂停项目、待接受邀请三者皆空时**什么都不渲染**（根是 `v-if`，对应原版 `return null`），调用方不需要自己判空。数据全部自取（`useHitlInboxStore` / `useInviteStore` / `useProjects` / `useWorkers` / `useTeams` / `useManagers`），需要挂在已安装 vue-query 的应用里 |
| `WelcomeSteps` | `{ visible }` | `:visible`，默认导出。无事件 |
| `DemoSpaceDialog` | `{ open, onOpenChange, onCompleteAllSteps? }` | `:open` + `@update:open`（可写 `v-model:open`）+ `@complete-all-steps`。两个回调都不需要等待返回值，改成事件 |
| `DemoSpaceDialog` 内部传给 `InterventionCard` 的 `onAnswer` | 函数 prop，返回 `AnswerSendResult` | **保留为函数 prop**（`:on-answer="handleInterventionAnswer"`）——卡片要拿返回值判断是否发送成功 |
| `LoopCanvas` | `loops/loop-canvas.tsx` **默认导出**，`{ definition, onChange, readOnly? }` | `loops/loop-canvas.vue` 默认导出，`:definition` `:read-only` + `@change="(next: LoopDefinition) => …"`。原版 `onChange` 不需要返回值，改成事件 |
| `LoopDryRunDialog` | `{ definition, open, onOpenChange }` | `:definition`（可为 `null`）`:open` + `@update:open` |
| `AgedToggle`（原 `my-workbench-section.tsx` 文件内私有） | `{ count, timeoutLabel, expanded, onToggle }` | 拆成 `my-workbench-section-aged-toggle.vue`：`:count` `:timeout-label` `:expanded` + `@toggle` |
| `TimeoutPicker` / `ConfirmationRow` / `PausedProjectRow`（原 `hitl-inbox-card.tsx` 文件内私有） | `{ timeoutMs }` / `{ item, roomLabel }` / `{ project, onOpen }` | 拆成 `hitl-inbox-card-timeout-picker.vue`（`:timeout-ms`）、`hitl-inbox-card-confirmation-row.vue`（`:item` `:room-label`）、`hitl-inbox-card-paused-project-row.vue`（`:project`）。**`PausedProjectRow` 少了 `onOpen`**：原版由父组件传入 `openProject`，这里把同一段逻辑（写 `pendingProjectKey` + 切到 `tasks`）放进子组件自己做，结果相同 |
| `RunMetaBlock`（原 `coding-runs-section.tsx` 文件内私有） | `{ detail }` | `coding-runs-section-run-meta-block.vue`，`:detail` |
| `TreeRow`（原 `artifacts-section.tsx` 文件内私有） | `{ label, icon, depth?, selected, onClick, trailing? }`，`icon` 是 JSX 节点 | `artifacts-section-tree-row.vue`：`:label` `:icon`（**传组件**，不是节点）`:depth`（默认 0）`:selected` `:trailing` + `@click` |
| `ArtifactDownloadButton`（原 `artifacts-section.tsx` 文件内私有） | `{ href, filename, withLabel? }` | `artifacts-section-download-button.vue`，同名 props。`href` 传接口路径（`getTaskArtifactUrl()` 的返回值），基址由 `atFetch` 补 |
| `artifacts-section.tsx` 顶部的类型 / 常量 / 纯函数 | 文件内私有，不导出 | 因子组件也要用，移到 `artifacts-section.ts` 并导出：`ArtifactKind`、`KIND_ORDER`、`KIND_META`、`extOf`、`kindOf`、`FileEntry`、`SortMode`、`Selection`、`PreviewState`、`PREVIEW_MAX_BYTES`、`formatTime`，以及新抽出的 `errorDetailOf`（见偏差 5）。**不带扩展名的 `./artifacts-section` 解析到 `.ts`**，导入页面必须写 `.vue` |

## 范围

源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径都省略这两个前缀；`S/` = `components/dashboard/sections/`）。

- 源 9 个组件文件：`S/artifacts-section.tsx`、`S/coding-runs-section.tsx`、`S/loops-section.tsx`、`S/loops/loop-canvas.tsx`、`S/loops/loop-dry-run-dialog.tsx`、`S/my-workbench-section.tsx`、`S/welcome-steps.tsx`、`S/demo-space-dialog.tsx`、`S/hitl-inbox-card.tsx`
- 源 4 个测试文件，共 19 条

目标共 21 个文件、4,443 行：16 个 `.vue`、1 个 `.ts`、4 个测试文件。没有 `未转写` 项；1 项 `已转写-有偏差`（`loop-canvas`，画布库更换）。`S/loops-section.ts`（草稿读写 `readDrafts` / `writeDrafts`、类型 `StoredLoopDraft`）在本批开始前已由别的批次落地，本批只导入、未改。

本批源文件没有引用任何尚未落地的别人名下组件；没有建占位文件，也没有改动本批名下文件与本文档以外的任何文件。

## 通用约定（下表不再逐行重复）

- 文案、Tailwind 类名、`aria-*` / `role` / `data-testid` 逐字与源一致。`@lucide/vue` 图标都显式补了 `aria-hidden="true"`。
- 请求只走 `@/core/request` 的 `atFetch` 与既有 lib（`agentteams-projects-api`、`agentteams-api`、`matrix-write`）/ hooks（`useCodingRuns`、`useProjects`、`useWorkers`、`useTeams`、`useManagers`、`usePendingTally`），没有裸 `fetch(`。非 fetch 场景（`<img src>`、HTML 预览的 `baseHref`）用 `resolveApiUrl` 补基址。
- 页面里没有读写 `window.location.hash`。循环页的深链参数经 `@/core/router-bridge` 的 `currentHashParams` / `onHashChange` 读取；切换 section 一律 `useSectionStore.getState().setActiveSection(...)`，与原版调用点一一对应。
- 级别：会话 `userLevel`（3 = 管理员，2 = 操作，1 = 只读）。**本批四个页面里只有循环页的「发布」「回滚」按 `userLevel < 3` 禁用**，其余入口原版都不按级别区分，这里也不区分（见「权限对照」）。
- React 的 `useState` 对象状态用 `shallowRef` + 整体替换；`useMemo` → `computed`；`useEffect` → `watch` / `onMounted`。
- `<pre>` 里的文本统一写成 `v-text`（格式化器与 eslint 在带插值的 `<pre>` 上互相改写），输出与 `{text}` 相同。

## 对照表

### 产物页

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/artifacts-section.tsx（`ArtifactsSection`） | S/artifacts-section.vue | **页头**：标题 `产物`，`is-live`；**刷新**按钮 → 重新请求项目列表，请求中 `is-refreshing`；刷新成功后清空"已自动加载"集合，全部项目的任务重新拉一遍。**排序**下拉（时间 新→旧 / 时间 旧→新 / 名称 A→Z，默认新→旧）：时间取 `projectTs`（真实字段 → `project_id` 内嵌日期），无时间戳的垫底、两个都没有时按标题比较。**团队筛选**下拉（全部团队 + `listTeams()` 返回的团队名；该请求失败 → 只有「全部团队」，不报错）：只过滤左树的项目行 | 已转写 | 团队筛选**不过滤右栏「全部产物」视图和类型计数**（原版 `allFiles` 取自全部项目，照留）。排序用 `toSorted`（原版 `[...list].sort`） |
| 同上 | 同上 | **横幅**：项目列表请求抛错 → 红色 `项目列表加载失败：<msg>`；列表带 `degraded` → 琥珀色横幅，`api-not-deployed` 显示 `Controller 未升级到含项目产物列表的版本（404）`，其他显示 `Controller 项目列表请求失败`，有 `error` 时截前 220 字符显示 | 已转写 | 两个横幅分支浏览器未触发（模拟服务不降级），仅靠读代码对照 |
| 同上 | 同上 | **自动加载**：项目列表就绪后，对没加载过的项目并发 3 个拉 `getProjectWorkflow(id, { includeTasks: true, teamId })`；每个项目只自动拉一次。**左树**：「全部产物」（角标 = 已加载文件总数）；五个类型节点 图片 / 文档 / 数据 / 代码 / 其他（角标 = 该类型文件数，0 不显示）；「项目产物」分组（点击折叠 / 展开，角标 = 筛选后的项目数）；没有项目且不在加载、未降级 → `暂无项目` | 已转写 |  |
| 同上 | 同上 | **项目行**：标题（没有则 `project_id`）；状态不是 `active` 时显示状态徽标；第二行 `团队 · 时间`。**点项目行** → 右栏切到该项目的文件，该行未展开时再拉一次任务。**点箭头按钮**（`aria-label` 展开 / 折叠）→ 展开 / 折叠，不冒泡到行；展开且还没有任务数据时才拉；加载中箭头换成转圈。**展开后**：加载失败显示错误文案（截前 120 字符）；空列表显示 `无任务`；任务行显示 `task_id`、` · 指派人`、`N 文件`。**点任务行** → 右栏切到该任务的文件 | 已转写 | 项目行未展开时**每点一次都重拉**该项目任务（原版 `if (!isExpanded) void loadTasks(project)`，照留） |
| 同上 | 同上 | **右栏面包屑**（`nav[aria-label="当前层级"]`）：全部产物 › 类型 / 项目 › 任务；当前段禁用，其余段可点回上级。**空态**：根视图且有项目 → `暂无已加载的产物——展开左侧项目加载任务产物`；否则 `该分类下还没有文件`。**文件行**（`title="点击预览"`）：类型图标、文件名、来源项目（结果文件追加 ` · 结果文件`）、类型徽标、`task_id · 指派人`；**点行** → 打开预览；行尾**预览**图标按钮 → 打开预览；行尾**下载**按钮 → 下载；行尾按钮区点击不冒泡到行 | 已转写 |  |
| 同上 | 同上 | **预览弹窗**（`sm:max-w-5xl max-w-[95vw]`，内容区 `max-h-[70vh]`）：标题 `<文件名> — 预览`，副标题 `<项目> · <任务>`。打开即请求产物内容（`cache: 'no-store'`）：非 2xx → `预览失败：<controller 的 message / error / HTTP 状态>`；图片类型或响应 `content-type` 是 `image/*` → `<img>` 直链；超过预览上限或含 NUL 字节 → `二进制或超过 <上限> 的文件不支持内联预览，请直接用「下载」。`；`.md` / `.markdown` → `MarkdownMessage`；`.html` / `.htm` → 右上「下载」按钮 + `HtmlPreview`（带 `baseHref`）；其余 → `<pre>`。关闭弹窗 → 清空预览状态 | 已转写 | 连续快速点两个文件时，先发的请求后返回会覆盖后一个文件的预览（原版没有防陈旧响应，照留） |
| S/artifacts-section.tsx（`TreeRow`） | S/artifacts-section-tree-row.vue | 一行：图标 + 标签 + 右侧角标；`depth` 每级缩进 12px；选中态 `bg-muted font-medium`；点击 → `click` | 已转写 | 拆文件；图标改传组件 |
| S/artifacts-section.tsx（`ArtifactDownloadButton`） | S/artifacts-section-download-button.vue | `title="下载"`；点击 → 取文件 → blob → 触发浏览器下载（文件名 = `filename`）；下载中按钮禁用、图标转圈；非 2xx → toast `下载失败：<controller 的 message / error / HTTP 状态>`；抛错 → toast `下载失败：<msg>`。`withLabel` 时显示文字「下载」 | 已转写 | 拆文件。下载用的 `<a>` 没有挂进文档就 `click()`（原版如此） |
| S/artifacts-section.tsx（顶部类型 / 常量 / 纯函数） | S/artifacts-section.ts | 扩展名分组与 `kindOf`、`KIND_ORDER`、`KIND_META`（标签 / 图标 / 颜色）、`formatTime`（当天 `HH:MM`，跨天 `M月D日 HH:MM`）、`PREVIEW_MAX_BYTES`、类型 `FileEntry` / `Selection` / `SortMode` / `PreviewState`、`errorDetailOf` | 已转写 | `errorDetailOf` 是把原版预览与下载两处一模一样的"读错误体"逻辑合成一个函数 |

### 编码执行记录页

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/coding-runs-section.tsx（`CodingRunsSection`） | S/coding-runs-section.vue | **页头**：标题 `编码执行记录`；**刷新** → `refetch()`，`is-refreshing` 跟随 `isFetching`。**主体四态**：加载中 `加载编码执行记录…`；列表请求 404 → `当前 Controller 版本未提供编码执行记录（升级后自动开放）。`；其他错误 → 红框显示错误文案（兜底 `加载失败`）；空列表 → 空态 `暂无编码执行记录。`。**表格**列：时间 / 任务 / 团队 / CLI / Worker / 状态 / 退出码 / 大小 / 执行记录 / 操作。时间：有 `started_at` 用它；没有则由 run 文件名解析，并带 `title="由 run 文件名推导（容器本地时间，非 UTC）"`。团队、状态没有值显示 `-`；CLI / Worker / 退出码 / 大小缺省显示 `-` | 已转写 | 页面只读，没有任何按级别区分的入口（原版如此） |
| 同上 | 同上 | **查看日志**按钮 → 打开弹窗并请求 `getCodingRunView(task, run, team)`。弹窗标题 = run 文件名，副标题 `task_id[ · team]`。加载中 `读取详情…`；失败显示错误文案（兜底 `读取失败`）。成功：有结构化详情 → 元数据块 + `输入（Prompt）`（仅 `prompt_available` 且有内容时）+ `输出（原始日志）`；旧 Controller 只回纯文本 → 只有 `原始日志`。关闭弹窗 → 清空选中 | 已转写 |  |
| S/coding-runs-section.tsx（`RunMetaBlock`） | S/coding-runs-section-run-meta-block.vue | 按顺序列出有值的项：CLI、Worker、Runner、状态、退出码、超时上限（`Ns`）、开始、结束、日志大小；`meta` 没有状态但 `output` 有时补一行状态。一项都没有 → `该执行记录无结构化元数据（旧 run 或上游未记录）。` | 已转写 | 拆文件 |

### 循环页

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/loops-section.tsx（`LoopsSection`） | S/loops-section.vue | **页头**：标题 `循环`，无刷新按钮。**挂载时**：探测 loops 写能力（`probeLoops()`）；从 localStorage（键 `agentteams-loop-drafts`）读草稿。写能力未接通 → 琥珀横幅显示 `capabilityNote('loopsWrite')`。**深链** `?loop=<id>`：草稿载入后、以及之后每次（虚拟）hashchange，命中则选中该草稿 | 已转写 | 深链参数经 `@/core/router-bridge` 读取 |
| 同上 | 同上 | **模板库**：每个模板一个按钮（名称 + 描述）；点击 → 生成草稿（id = `<模板 id>-<时间戳>`）插到列表最前并选中，写 localStorage，toast `已从模板创建草稿：<名>`。**我的循环（N）**：每条显示名称 + 徽标 `v<版本> · 已发布 / 草稿`；点击 → 选中；列表为空 → `从模板一键实例化，或导入 JSON 定义。`。**导入**（文件选择，`application/json`）：结构校验通过 → 以 `v1 草稿` 插到最前并选中，toast `已导入：<名>（导入为 v1 草稿）`；不通过 → toast `结构校验失败`；JSON 解析失败 → toast 解析错误文案；选完后清空文件框以便重复选同一文件 | 已转写 | 左侧列表徽标对「已回滚」状态也显示 `草稿`（右侧工具栏徽标显示 `已回滚`），原版如此，照留 |
| 同上 | 同上 | **运行实例**：点标题行展开 / 收起（文案 `展开` / `收起`）；展开后才请求项目列表，15 秒轮询；加载中 `加载运行…`；最多显示前 10 个，每个显示标题 + 状态徽标；空 → `暂无运行中的项目。`。**详情** → 写 `pendingProjectKey` 并切到 `tasks`。**另存为循环** → 读该项目工作流，转成循环草稿（缺 `start` / `end` 节点时补上；id = `loop-<项目 id>`，名称 `<标题>（来自运行）`），插到最前并选中，收起运行实例，toast `已另存为循环草稿：<名>`；失败 toast 错误文案（兜底 `另存失败`） | 已转写 | 同一个项目另存两次会得到两条 id 相同的草稿（原版如此，照留） |
| 同上 | 同上 | **右栏**：未选中 → `从左侧选择一个循环，或从模板库实例化开始编排。`。选中后：**名称输入框**（`aria-label="循环名称"`）改名只改编辑中的副本，不落盘；徽标 `v<版本> · 已发布 / 已回滚 / 草稿`。**预演** → 打开预演弹窗。**存草稿** → 把编辑中的定义（状态置 `draft`）与名称写回该草稿并落盘，toast `草稿已保存`。**绑定空间**下拉（`aria-label="绑定空间"`）：有名字的房间；一个有名字的都没有时退回用房间 id | 已转写 | 对已发布的循环点「存草稿」会把它变回草稿（原版如此，照留） |
| 同上 | 同上 | **发布**：`userLevel < 3` → 按钮禁用，`title="发布/回滚仅管理员（§7.2）"`（函数里另有同样的级别判断，toast `发布/回滚仅管理员可操作（PRD §7.2）`）；`canPublish` 不通过 → toast 原因；没选绑定空间 → toast `请先选择绑定空间（发布以房间状态事件存储）`；否则 POST `/api/matrix/rooms/<id>/state-event`（`eventType` = `LOOP_STATE_EVENT`，`stateKey` = `loop:<id>:v<版本>`）→ 成功：草稿状态改 `published` 并落盘，toast `已发布 v<N> 到绑定空间`；失败：toast 服务端 `error` 或 `发布失败（<状态码>）`。**回滚**：只在 `已发布且版本 > 1` 时出现，`userLevel < 3` 禁用；点击 → 版本 +1、状态 `rolled_back`、落盘，toast `已回滚至版本 v<N>（状态已标记为已回滚）`。**导出 JSON** → 下载 `<id>-v<版本>.json`（内容是编辑中的定义） | 已转写 | 发布 / 导入 / 另存成功后的回写用的是发起那一刻的草稿列表（原版闭包如此），等待期间别处的改动会被覆盖，照留。回滚按钮对非管理员的 `title` 仍是 `回滚到上一个稳定版本并生成新版本记号`（原版如此） |
| S/loops/loop-canvas.tsx（默认导出 `LoopCanvas`） | S/loops/loop-canvas.vue | 容器 `data-testid="loop-canvas"`，高 480px。由页面按需加载，加载中显示 `加载画布…`。**初排**：按最长上游链分层（每层 x 间隔 230、层内 y 间隔 110）；定义里有 `layout` 的节点用保存的位置。**节点**：按类型着色（起 / A / 人 / 审 / 条 / 终），显示类型名、标签、`@指派人`；未知类型按 Agent 样式渲染。**边**：条件边为橙色虚线动画；有标签显示标签。背景网格（间距 16）、缩放控件。**拖动节点** → 回写 `change`（带全部节点位置的 `layout`）。**连线** → 加一条边（同一对端点已有连线则不重复加）并回写。**删边** → 回写。`readOnly` 时不可拖、不可连、不可选，也不回写 | 已转写-有偏差 | 画布库由 `@xyflow/react` 换成 `@vue-flow/core`（+ background / controls），见偏差 1。两处原版缺陷照留，见偏差 2、3 |
| S/loops/loop-dry-run-dialog.tsx（`LoopDryRunDialog`） | S/loops/loop-dry-run-dialog.vue | `definition` 为空不渲染。标题 `循环预演仿真 (Dry Run)`；徽标 `拓扑可达 (Reachable)`（绿）/ `终点不可达`（红）；副标题 `循环：<名> (v<N>) · 推演执行步骤与条件分支`。有提示时显示琥珀框 `分支与拓扑提示：` + 列表。`推演执行序列（共 N 步）`：每步显示序号、节点名、类型徽标、`@指派人`；当前步高亮并显示 `执行中`，已走过的步显示对勾。**开始步骤仿真** → 从第 1 步起每 600ms 前进一步，期间按钮禁用、文案 `仿真推演中...`，走到最后一步后恢复。**重置** → 回到第 1 步。**完成查看** → 关闭 | 已转写 | 仿真进行中关闭弹窗不会停表（原版定时器只在走完时清除），重开后仍在往前走；仿真中点「重置」只把当前步拨回 1、下一拍又被计时器拨回去。均照留 |

### 我的工作台

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/my-workbench-section.tsx（`MyWorkbenchSection`） | S/my-workbench-section.vue | **页头**：标题 `我的工作台`，无刷新按钮。**新手引导**：待确认项、@我房间、邀请三者皆空时才把 `visible` 置真。**三栏**：① `待处理干预（N）`——带结构化提问的确认项；空 → `没有等待你答复的执行中提问。`；每条显示问题、相对时间、房间名（没有名字显示房间 id）；点击 → `openChatRoom(roomId)`。② `待审批（N）· 邀请（M）`——不带提问的确认项显示 `工具审批 · <工具名>`；邀请显示 `房间邀请 · <房间名>`；两者皆空 → `没有待你审批的工具请求或房间邀请。`；点击同样直达房间。③ `@我的消息（N 个房间）`——有 @提及未读的房间按未读数降序取前 8；空 → `没有未读的 @提及。`；每条显示房间名 + `<N> 条 @提醒`；点击直达房间。**超过等待窗口的条目**默认收起，标题里的计数仍是全量；收起的条数 > 0 时出现展开开关。待办总数（统一口径 `usePendingTally`）为 0 且没有 @我 → `全部处理完毕。` | 已转写 | 页面没有任何按级别区分的入口（原版如此）。相对时间用页面内的 `formatRelative`（`N 分钟前`，带空格），与待决策卡的 `N分钟前` 不同，原版两处就不一致 |
| S/my-workbench-section.tsx（`AgedToggle`） | S/my-workbench-section-aged-toggle.vue | 按钮 `另有 N 条更早待处理（超过 <窗口>）`，`aria-expanded` 跟随展开状态，箭头随之切换；点击 → `toggle` | 已转写 | 拆文件 |
| S/welcome-steps.tsx（`WelcomeSteps`） | S/welcome-steps.vue | `visible` 为假、或已点过「跳过」（localStorage `agentteams-welcome-steps-done` = `1`）→ 不渲染。标题 `三步跑通第一个闭环`，三步都勾了追加 `（已全部完成，棒！）`。三张步骤卡：`① 打开协作空间`（进入空间 → `chat`）、`② 挑一个模板循环`（浏览模板 → `loops`）、`③ 发第一条任务消息`（去发消息 → `chat`）。**勾选框**（`aria-label="标记第 N 步为已完成 / 未完成"`）→ 切换该步完成态并写 localStorage（`agentteams-welcome-steps-done_progress`）；完成后标题加删除线、显示 `已完成`、按钮文案变 `再次前往`。**步骤按钮** → 先切换该步完成态，再切到对应 section。**离线体验示例闭环 (免后端)** → 打开示例弹窗；弹窗发出「完成」→ 三步全部置为已完成并落盘。**跳过（不再显示）** → 写 `done` 标记并隐藏，刷新后仍隐藏 | 已转写 | 步骤按钮是"切换"不是"置为完成"：对已完成的步骤点「再次前往」会把它**改回未完成**再跳转（原版 `toggleStep(idx)`，照留） |
| S/demo-space-dialog.tsx（`DemoSpaceDialog`） | S/demo-space-dialog.vue | 弹窗 `sm:max-w-3xl`。标题 `示例空间 · 离线全闭环演练`，徽标 `免后端运行` / `已 PII 脱敏`。内容：一条 `architect_agent` 的规划消息；① 接力卡（`WorkflowCard`）；② 审查报告卡（`ReviewReportCard`）；③ 人工干预卡（`InterventionCard`）。在干预卡里答复 → 卡片下方出现 `你已答复：<答复文本>（已自动回写至审计日志与消息流）`。**关闭** → 关闭。**完成演练并打勾所有步骤** → 先发 `completeAllSteps`、再关闭 | 已转写 | 三张卡是聊天卡片批次（C4b）已落地的组件，本批只负责传入示例数据。在干预卡里答复时卡片内部会发一次 `POST /api/agentteams/hitl/audit`（原版干预卡同样调用 `recordHitlAudit`）。答复文本保存在组件内，关闭再打开仍在（弹窗组件不卸载，原版如此） |

### 待决策卡

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/hitl-inbox-card.tsx（`HitlInboxCard`） | S/hitl-inbox-card.vue | 待确认项、已暂停项目、待接受邀请三者皆空 → 不渲染。标题 `待决策` + 计数徽标（确认项 + 暂停项目）；有邀请时再加徽标 `待接受的 Matrix 邀请 N`；右侧等待窗口选择。有邀请 → 一行 `N 个房间邀请未处理 / 打开聊天面板查看`，点击 → 切到 `chat`。等待窗口内的确认项逐条列出；超出窗口的收进 `另有 N 条更早待处理（超过 <窗口>）`（`aria-expanded`），点击展开 / 收起。最后是已暂停项目。房间名取自 Worker / 团队 / Manager 的房间 id 映射，取不到显示房间 id | 已转写 | 已由总览页 `overview-section.vue` 挂载（C9b 批落地，同原版挂载点） |
| S/hitl-inbox-card.tsx（`TimeoutPicker`） | S/hitl-inbox-card-timeout-picker.vue | `干预等待窗口` 下拉，选项取 `INTERVENTION_TIMEOUT_PRESETS`；改动 → `setInterventionTimeoutMs`（写 localStorage，全应用同步） | 已转写 | 拆文件 |
| S/hitl-inbox-card.tsx（`ConfirmationRow`） | S/hitl-inbox-card-confirmation-row.vue | 带提问 → 蓝色，`执行中提问 · <问题>`；不带 → 琥珀色，`工具审批 · <工具名>`。显示相对时间（`N秒前` / `N分钟前` / `N小时前` / `N天前`）、房间名、` · <触发者>`。点击 → `openChatRoom(roomId)` | 已转写 | 拆文件 |
| S/hitl-inbox-card.tsx（`PausedProjectRow`） | S/hitl-inbox-card-paused-project-row.vue | 紫色行：项目标题 + `已暂停` 徽标 + `project_id` + ` · <团队>`。点击 → 写 `pendingProjectKey({ id, team })` 并切到 `tasks` | 已转写 | 拆文件；跳转逻辑从父组件挪进本组件（见「对外接口差异」） |

## 权限对照（viewer / operator 与原版一致性）

| 页面 | 原版的级别判断 | 现在 | 浏览器实测 |
| --- | --- | --- | --- |
| 产物 | 无（预览、下载对所有级别开放） | 同 | viewer 走完筛选 / 预览 / 下载全流程 |
| 编码执行记录 | 无（只读页） | 同 | viewer 看到 5 行、5 个「查看日志」 |
| 循环 | 只有「发布」「回滚」`disabled={userLevel < 3}`；模板实例化、存草稿、导入 / 导出、预演、另存为循环**不拦** | 同 | viewer、operator：发布禁用且 `title` 为 `发布/回滚仅管理员（§7.2）`；viewer 预置「已发布 v2」后回滚按钮出现且禁用；viewer 可实例化、存草稿、开预演 |
| 我的工作台 | 无 | 同 | viewer 走完新手引导全流程 |

## 偏差与未验证

### 转写带来的偏差

1. **画布库更换**（`loop-canvas`）：`@xyflow/react` → `@vue-flow/core` + `@vue-flow/background` + `@vue-flow/controls`（按 PORTING-GUIDE 的依赖对照表，未新增依赖）。可见差异：背景点阵与控件的默认外观略有不同；没有 React Flow 的右下角署名。内部差异（结果等价）：vue-flow 拖动结束那一次变更不带 `position`，回写发生在拖动过程中的每次位置变更上，最终写回的位置相同；vue-flow 没有 `onEdgesDelete`，用 `edges-change` 里的 `remove` 代替；原版 `addEdge` 的去重用 `connectionExists` 手写；React 的 `style` 对象会给数字补 `px`，这里显式写了单位。
2. `PausedProjectRow` 的跳转逻辑从父组件移到子组件，少了一个 `onOpen` 回调（结果相同）。
3. 为过 lint 做的等价改写：产物页清除某项目旧错误时用 `Object.fromEntries(…filter)` 代替 `delete`；`<pre>` 文本改 `v-text`；测试里 `(await …).x` 拆成两句。
4. 我的工作台、待决策卡里 `partitionByAge(...)` 的结果包了一层 `computed`（原版每次渲染现算），输出相同。
5. `errorDetailOf`：把原版预览与下载两处重复的错误体解析合成一个函数，文案优先级不变（`message` → `error` → `HTTP <状态码>`）。

### 原版就有、按原样保留的行为

列在这里是为了验收时不被当成转写错误。除特别注明外，结论来自读源码，**没有运行原版对照**。

6. **画布不随选中的循环切换**：原版 `useNodesState(initial.nodes)` 只在挂载时取一次初值，而循环页切换循环时画布组件不卸载；所以切到另一个循环后，名称与工具栏变了，画布仍是第一次挂载时那个循环的图，此时拖动节点会把旧图的节点写进新循环。这里同样只在挂载时生成一次节点 / 边。**目标端已在浏览器里复现**（另存为循环后名称变了、画布仍是旧节点）。从「未选中」状态选中一个循环、或刷新页面后选中，画布是对的。
7. 画布删节点：连带删边时回写的定义里**仍保留该节点**、只少了边；删一个没有连线的节点不回写（原版回写用的是闭包里删除前的节点列表）。浏览器未实测。
8. 产物页：项目行未展开时每次点击都重拉任务；预览没有防陈旧响应；团队筛选不影响右栏根视图与类型计数。
9. 循环页：左侧列表徽标把「已回滚」显示成 `草稿`；对已发布循环「存草稿」会变回草稿；同一项目另存两次得到同 id 草稿；发布 / 导入 / 另存的回写使用发起时的草稿快照；非管理员仍可实例化、存草稿、导入导出（只有发布 / 回滚被拦）。
10. 预演弹窗：仿真进行中关闭不停表；仿真中「重置」会被下一拍覆盖。
11. 新手引导：对已完成步骤点「再次前往」会把它改回未完成。

### 浏览器实测（Playwright 无头，模拟服务 18835 + 开发服务器 6035）

三种账号全程 **0 条 pageerror**。控制台唯一的错误是 `404 GET /api/dashboard/theme/`（外壳发出，与本批无关）。

已做：

- **四个页面**（admin / viewer / operator）：打开无占位、渲染模拟数据。
- **产物页**（admin、viewer 各一遍）：类型筛选（图片 1 / 数据 2 / 代码 1）；项目 → 展开 → 任务 → 面包屑回项目 → 回根；折叠；三种排序；团队筛选（`beta` 只剩 1 个项目）；预览 `report.md`（渲染出标题）、`pic.png`（`<img>` 实际加载成功）、`data.json`（`<pre>`）、`archive.bin` 与 `方案.pdf`（走"二进制或超过上限"提示）、`gen_openapi.py`；行尾预览图标；下载 `data.json`（落地文件内容正确，且没有顺带打开预览）；刷新。
- **编码执行页**（admin）：点「查看日志」→ 弹窗显示元数据、Prompt、原始日志；Esc 关闭。
- **循环页**（admin）：模板实例化；画布渲染（6 节点、7 条边、2 条动画边、边标签、4 个控件按钮、背景、无署名）；拖动节点后「存草稿」，位置写进 `layout`；改名 + 存草稿，**刷新后草稿仍在、名称与节点位置恢复**；预演弹窗（可达徽标、4 步序列、仿真跑完约 2.8 秒后按钮恢复、重置回到第 1 步、关闭）；未绑定空间点发布 → 提示；绑定空间后发布 → `POST …/state-event` 200，**刷新后仍为已发布**；预置「已发布 v2」→ 回滚 → `v3 · 已回滚`，刷新后仍在；导出 JSON；导入合法 JSON → v1 草稿；导入非法 JSON → `结构校验失败`；运行实例展开；另存为循环；详情 → 跳到 `/agentteams/workbench/tasks`；深链 `?loop=<id>` 选中。
- **我的工作台**（viewer，无待办）：引导可见；勾第 1 步 → 刷新后仍勾着；打开示例弹窗（三张卡都渲染）；在干预卡里选项并提交 → 出现 `你已答复：…`；关闭再打开答复仍在；「完成演练并打勾所有步骤」→ 弹窗关闭、三步全勾、标题出现 `（已全部完成，棒！）`，刷新后仍在；「跳过（不再显示）」→ 引导消失，刷新后仍不出现。
- **我的工作台**（admin，有待办）：引导不显示；三栏计数与条目正确；「另有 N 条更早待处理」展开 / 收起（`aria-expanded` 跟随）；点干预项、审批项、邀请、@我 房间均跳到 `/agentteams/workbench/space`。
- **待决策卡**（本批验证时总览页尚未落地；现已挂在总览页，页面级验证见 `C9b-overview.md`）：当时用浏览器脚本在已登录的应用上下文里临时挂了一份（不落任何文件）：无报错，渲染出计数、邀请行、审批行、提问行、「更早待处理」开关、已暂停项目行。**只验证了渲染，没有点它的任何按钮。**

没做：

- 新手引导的三个步骤按钮（进入空间 / 浏览模板 / 去发消息）的跳转**没有在浏览器里点**——脚本走到那一步时三步已全勾，按钮文案已变成「再次前往」，脚本没有再点。跳转逻辑只有读代码对照。
- 产物页：HTML 预览分支（模拟数据里没有 `.html` 产物）、预览 / 下载失败分支、两个降级横幅、任务加载失败文案。
- 编码执行页：404 / 其他错误 / 空列表 / 旧 Controller 纯文本降级，浏览器未触发（单元测试覆盖了这四种）。
- 循环页：画布连线、删边、删节点；发布失败分支；仿真进行中关闭弹窗。
- 待决策卡的点击跳转、等待窗口下拉。
- 跨域 `baseUrl` 部署下 `<img>` 直链是否带得上会话 cookie（开发环境是同源代理）。
- 没有运行原版做并排对照；"与原版一致"的依据是逐行读源码。

## 测试对照

源里 4 个测试文件全部迁移，条数不减。

| 测试文件 | 用例数 | 来源 |
| --- | --- | --- |
| S/artifacts-section.test.ts | 6 | 源 6 条 |
| S/coding-runs-section.test.ts | 7 | 源 7 条 |
| S/welcome-steps.test.ts | 4 | 源 4 条 |
| S/loops/loop-dry-run-dialog.test.ts | 2 | 源 2 条 |
| 合计 | 4 个文件 / 19 条 | 全部通过 |

与源测试的写法差异（断言内容不变）：

- 源测试用 testing-library 的查询；这里每个测试文件自带等价的查询辅助（按元素自身文本 / `title` / `aria-label` / 按钮名匹配），挂载用 `@vue/test-utils` 的 `mount` + `attachTo: document.body`。
- React 的 `fireEvent.click` 会同步刷出渲染结果，Vue 的 DOM 更新是异步的：点击统一写成 `el.click(); await nextTick()`。产物页第 ⑥ 条里"类型角标含 4"的断言外面包了一层 `waitFor`。这两处是等待时机的适配，没有放宽断言。
- 产物页测试把 `chat/markdown-message.vue` 换成只输出 `div[data-testid="md"]` 的桩（源测试同样 mock 了 Markdown 组件），`fetch` 用 `vi.stubGlobal`。

## 门禁结果

| 门禁 | 结果 |
| --- | --- |
| `typecheck:at` | 本批 21 个文件 0 错误。全工程最后一次运行（写完本文档后）退出码 2，共 1 个错误，在别的批次正在写的文件里：`sections/chat/structures/ScrollPanel-virtual-list.vue(288,10) TS2353`。同一天稍早的一次运行全工程 0 错误 |
| vitest（4 个文件） | 19 / 19 通过。运行时有 jsdom 的 `Not implemented: Window's getComputedStyle() method: with pseudo-elements` 提示，不影响结果 |
| oxlint `--type-aware` / `oxfmt --check` / eslint / stylelint | 21 个文件全部 0 错误、0 警告 |
| 浏览器实测 | 见上节 |

## 需要主控或其他任务配合

- **总览页等引用待决策卡的批次**：用法见「对外接口差异」第二行。它自己判空，不需要外面包 `v-if`。
- **模拟服务**（本批未改）：
  - `GET /api/agentteams/loops/status/` 回 404，循环页因此常显"写能力未接通"横幅。这与原版在未接通环境下的表现一致，但也意味着"写能力已接通、横幅消失"这一支在模拟环境里验证不到。
  - 项目种子数据里没有 `.html` 产物，HTML 预览分支验证不到；如需覆盖，请在某个任务的 `deliverables` 里加一个 `.html`。
  - 实测中观察到：服务开着一段时间后，"灰度比例选多少？"这条待办会从"窗口内"滑进"更早待处理"（超过 30 分钟窗口），同一份脚本先后两次跑结果不同。没有去读模拟服务的时间戳生成逻辑，只记录现象；不是页面问题。
- **外壳**：`404 GET /api/dashboard/theme/` 在每次登录后出现一次，是控制台里唯一的错误输出。
- **开发服务器**：第一次进入循环页并选中循环时，Vite 会现场预构建 `@vue-flow/*` 并整页刷新一次，选中态丢失，再选一次即可。只在冷启动的开发服务器上出现；如果介意，可在 Vite 的 `optimizeDeps.include` 里预置这三个包（配置文件不归本批，未改）。
- hooks、lib、UI 包装、共享小组件：使用过程中没有发现需要修改的问题。
