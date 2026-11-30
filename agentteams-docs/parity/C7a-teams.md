# C7a · 团队列表、弹窗与抽屉各面板 对照清单

## 对外接口差异

本批组件的外部调用方是之后的容器页批次（`team-agents/team-agents-section.vue` 挂 `teams-section.vue`，「团队与 Agent」页内联 `TeamSettingsPanel`）。下表列出所有不是按 PORTING-GUIDE §3 机械推导、或与源写法不同的地方；没列出的 prop 名字、类型都与原版相同。

| 组件 / 模块 | 原版 | 现在 |
| --- | --- | --- |
| 页面 `TeamsSection` | `teams-section.tsx` 的具名导出，无 props | `teams-section.vue` 的**默认导出**，无 props / 事件 / 插槽，单根（`<ApiErrorState v-if/>` 与 `<div v-else>` 二选一）。不是路由入口，容器页直接 `import TeamsSection from '../teams-section.vue'` 或 `defineAsyncComponent` |
| `TeamCard` | `{ team, index, availableWorkers, isAddWorkerOpen, isDeleting, onAddWorkerPopoverChange, onView, onEdit, onDelete, onAddWorker, onShowTopology }` | props：`team` `index` `available-workers` `is-add-worker-open` `is-deleting`；事件：`@view(team)` `@edit(team)` `@delete(name)` `@add-worker(teamName, workerName)` `@show-topology(team)` `@add-worker-popover-change(open)` |
| `TeamTable` | `{ teams, getAvailableFor, isAddWorkerOpen, deletingTeamNames, onAddWorkerPopoverChange, onView, … }` | `getAvailableFor(teamName, currentWorkerNames)` 与 `isAddWorkerOpen(teamName)` **保留为函数 prop**（要用返回值）；`deleting-team-names` 仍是 `Set<string>`；事件同 `TeamCard`，只有 `@add-worker-popover-change(teamName, open)` 多一个团队名参数（原版同） |
| `TeamCreateDialog` | `open` + `onOpenChange`、`value` + `onChange`、`onSubmit`、`onWorkerCreated?(name)` | `v-model:open`、`v-model:value`、`@submit`、`@worker-created(name)`；其余 `is-pending` `workers` `model-options` `session-issue` 同名 |
| `TeamEditDialog` | `open` + `onOpenChange`、`value` + `onChange`、`onSubmit`，另有 `teamName` `isPending` `workers` | `:open` + `@update:open`（可写 `v-model:open`）、`v-model:value`、`@submit`。表单类型 `TeamEditForm` 从 `./team-edit-dialog`（`.ts`）导入 |
| `TeamDrawer` | `{ team, allTeams?, workers, modelOptions, sessionIssue?, userLevel, onOpenChange, onChanged?, onDeleted? }`，没有 `open`，是否打开由 `team` 是否为空决定 | `:team` `:all-teams` `:workers` `:model-options` `:session-issue` `:user-level` + `@update:open` `@changed` `@deleted`。**没有 `open` prop，不能写 `v-model:open`**。`TeamDrawerProps` 从 `./team-drawer`（`.ts`）导入（不含三个回调） |
| `TeamSettingsPanel`（内联页复用） | `TeamSettingsPanelProps` 含 `onChanged?` / `onDeleted?` | props 同名（去掉两个回调）+ `@changed` `@deleted`。`TeamSettingsPanelProps` 从 `./team-settings-panel`（`.ts`）导入。调用方照原版写 `:key="team.name"`（切换团队时整面板重建） |
| `TeamMembersPanel` / `TeamSkillsPanel` | `onChanged?` | `@changed`（无参数） |
| `TeamDetailDialog` / `TeamTopologyDialog` | `{ team, workers, onOpenChange }`，没有 `open` | `:team` `:workers` + `@update:open`。没有 `open` prop |
| `PaginationFooter`（`team-pagination.tsx`） | `{ pageKey, currentPage, totalPages, totalItems, label, onChange }` | `team-pagination.vue` 默认导出；`@change(page)` |
| `TeamTopologyDiagram`（`team-topology.tsx`）、`TopologyOverview`（`team-topology-overview.tsx`） | 具名导出 | `team-topology.vue`、`team-topology-overview.vue` 的默认导出，props 不变（后者无 props） |
| `TeamAttentionPanel` / `TeamHealthPanel` | `{ teamName, defaultOpen? }` / `{ team, allWorkers }` | 同名 props，无事件 |
| `WorkerModelDialog`（已落地组件，本批只是使用方） | `onSave?` 可选回调（批量画笔传、行内不传） | 沿用已落地接口：`:on-save` 函数 prop + `@update:open` + `@saved` |
| 多导出源文件 | 一个 `.tsx` 里既有组件又有类型 / 纯函数 | 拆成同名 `.vue` + 同名 `.ts`：`team-create-dialog.ts`（`parseWorkerNames`）、`team-edit-dialog.ts`（`TeamEditForm`）、`team-drawer.ts`（`TeamDrawerProps`）、`team-settings-panel.ts`（`TeamSettingsPanelProps`）。**不带扩展名的导入解析到 `.ts`，导入组件必须写 `.vue`** |
| 纯逻辑模块 `team-drawer-logic.ts` / `team-selectors.ts` / `team-types.ts` | 纯函数 / 常量 | 原样保留，导出名、签名、返回值不变 |
| 文件内私有子组件 | `TeamsSkeleton`、`EmptyState`（teams-section）；`AttentionRow`；`TeamWorkersList`；`SettingsSection`、`SummaryRow` | 按 §1 拆成子 SFC：`teams-section-skeleton.vue`（prop `viewMode`）、`teams-section-empty-state.vue`（prop `hasQuery`，`@create`）、`team-attention-panel-attention-row.vue`（prop `item`）、`team-detail-dialog-workers-list.vue`（props `teamName` `workers`）、`team-settings-panel-settings-section.vue`（props `title` `icon` `expanded`，`@toggle`，默认插槽）、`team-settings-panel-summary-row.vue`（prop `label`，默认插槽）。都不对外 |

## 范围

源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文 `S/` = `components/dashboard/sections/`，`T/` = `components/dashboard/sections/teams/`）。

- `S/teams-section.tsx`
- `T/` 下除 `millforge/` 以外的 24 个源文件（14 个组件文件 + `team-types.ts` + `team-selectors.ts` + `team-drawer-logic.ts` + 7 个测试文件）

目标共 37 个文件：22 个 `.vue`、7 个 `.ts`、8 个测试文件（7 个迁移 + 新增 `S/teams-section.save.test.ts`）。没有 `未转写` 项；`已转写-有偏差` 1 项（`team-card` 的重排动画）。

测试条数：源 7 个文件 90 条 → 目标 7 个文件 90 条（逐条对应，断言未放宽）；新增 `teams-section.save.test.ts` 26 条。合计 116 条。

## 通用约定（下表不再逐行重复）

- 文案、Tailwind 类名、`aria-*` / `role` / `data-testid` / 元素 `id` 逐字与源一致；`@lucide/vue` 装饰图标都带 `aria-hidden="true"`。
- 请求只走既有 hooks（`useTeams`、`useWorkers`、`useCreateTeam` / `useUpdateTeam` / `useDeleteTeam` / `useUpdateWorker`、`useSkills`、`useModelSelection`）与 `agentteamsApi`（`createWorker`、`getTeamAttention`、`downloadSkill` / `downloadNacosSkill`），没有直接调用 `fetch`，没有读写 `location.hash`，没有改 hooks / lib / ui 封装 / 共享件。
- 会话级别 `userLevel`：3 = 管理员，2 = 操作，1 = 只读。**本批原版只有一处权限判断**：设置面板危险区按 `userLevel >= 3` 显示「删除团队」，否则显示文案「删除团队需要管理员（L1）权限。」（文案里的 L1 指 Controller 侧的管理员，与会话级别 3 是同一回事，口径照原版）。其余创建 / 编辑 / 保存 / 添加成员 / 技能与 MCP 分配 / 列表菜单里的删除，原版都不按级别禁用或隐藏，只读账号点了由后端拒绝——照留，没有加严。
- 状态标注：下表「状态」一列的 `已转写` 表示代码与单测层面已对齐；凡涉及真实浏览器表现的（弹层定位、动画、下载等）见文末「偏差与未验证」，本批没有做浏览器实测。

## 对照表

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| `S/teams-section.tsx` | `S/teams-section.vue` + `S/teams-section-skeleton.vue` + `S/teams-section-empty-state.vue` | 1. 页头标题 `团队 · N`（N = 团队总数，数据未到时只显示「团队」）、描述「管理团队和协作配置」、在线指示、刷新按钮（`refetch`，刷新中转圈）。<br>2. 页头菜单「列表更多操作」→「导出 JSON」：团队为空时禁用；点击下载 `agentteams-teams-YYYY-MM-DD.json`（全部团队的 JSON）并 toast「团队数据已导出」。<br>3. 「创建团队」按钮 → 打开创建弹窗；提交成功后弹窗关闭、表单重置为空（名称 / Leader / Workers）。<br>4. 加载失败且未连接 → 整页 `ApiErrorState`（此时弹窗也不渲染）。<br>5. 排序下拉（按名称 / 按阶段 / 按就绪度）与视图切换（卡片 / 表格）只在有结果时显示；视图默认卡片，不落本地存储。<br>6. 顶栏搜索词（`useSearch`）过滤团队；分页每页 12 条，页码越界自动回落；搜索词或排序变化时分页条按 `pageKey` 重建。<br>7. 加载中显示骨架（卡片 6 块 / 表格 5 行）；无结果显示空态：有搜索词「没有匹配的团队」，否则「暂无团队」+「创建第一个团队」按钮。<br>8. 卡片 / 表格的「编辑」→ 用团队当前值预填编辑弹窗（显示名、描述、Leader、成员、非空的 LLM 调优项）；提交 = `PUT /teams/{name}`（表单去掉 `name`），成功后关闭并清表单。<br>9. 卡片 / 表格的「添加 Worker」→ 选一个候选 → `PUT /teams/{name}`（`workerNames` 追加、`leader` 保持）→ 成功 toast「已将 Worker "w" 添加到团队 "t"」并关闭弹层；候选 = 不在本队且未归属任何团队的 Worker。<br>10. 「删除」→ 确认弹窗（「确定要删除团队 "x" 吗？此操作不可撤销。」）→ 确认后该团队标记为删除中、关闭添加弹层 → `DELETE /teams/{name}`。成功：清错误条，2 秒后重新拉列表核实，团队仍在则出黄色警示条「团队 "x" 删除可能未完成：接口返回成功但团队仍存在，可能未完全删除」+ toast；失败：红色错误条「团队 "x" 删除失败：<原因>」。错误条可用「关闭错误提示」按钮关掉。<br>11. 「详情」/ 团队名 / 表格整行 → 打开右侧抽屉；抽屉打开期间跟随列表刷新（`liveDetailTeam`）；抽屉内 `changed` → 重新拉团队并使 Worker 列表失效；`deleted` → 关抽屉并重新拉团队。<br>12. 「查看拓扑」→ 拓扑弹窗。<br>13. 创建弹窗里内联新建 Worker 成功 → 使 Worker 列表失效。 | 已转写 | 权限：页面不做级别判断，`userLevel` 只透传给抽屉（原版同）。第 2 条下载、第 10 条 2 秒核实都有单测 / save 测试覆盖请求与界面，下载本身未实测 |
| `T/team-card.tsx` | `T/team-card.vue` | 1. 状态点 + 团队名按钮（title「打开团队设置」，点击 = `view`）+ 阶段徽标。<br>2. 删除中：`role="status"` 文案「删除中，等待 Controller 完成任务」，添加 Worker 按钮与「更多」菜单禁用，弹层打开请求被忽略。<br>3. 有描述才显示描述。<br>4. Leader 行：名字（空为 `-`），悬浮提示「Leader: x / 就绪状态: 已就绪 \| 未就绪」。<br>5. 「成员就绪」`ready/total`。<br>6. 底部：「详情」按钮（`view`）；「为 x 添加 Worker」按钮打开弹层「可添加的 Workers」，无候选显示「没有可添加的 Worker」，点候选 = `add-worker(teamName, workerName)`；「x 更多操作」菜单：查看拓扑 / 编辑 / 删除（红色）。<br>7. 入场动画：按 `index * 0.03s` 递延的淡入上移。 | 已转写-有偏差 | 原版用 framer-motion：入场动画已换成 CSS keyframes（`team-card-enter`）；`layout` 重排动画（排序 / 增删时卡片滑到新位置）没有对应实现，卡片直接到位 |
| `T/team-table.tsx` | `T/team-table.vue` | 1. 表头：名称 / 阶段 / Leader / 成员就绪 / 操作。<br>2. 整行点击 = `view`（行 `data-testid="team-row-<name>"`）；团队名按钮同样 `view` 且不冒泡；操作列点击不冒泡到行。<br>3. 删除中：阶段列旁 `role="status"`「删除中」，添加按钮与菜单禁用。<br>4. Leader 列悬浮提示「Leader: x / 就绪: 是 \| 否」。<br>5. 操作列：「查看 x 详情」按钮、「为 x 添加 Worker」弹层（候选来自 `getAvailableFor(team.name, workerNames)`，是否打开来自 `isAddWorkerOpen(team.name)`）、「x 更多操作」菜单（查看拓扑 / 编辑 / 删除）。 | 已转写 | save 测试覆盖：整行点击开抽屉、行内添加 Worker 发 PUT 且不顺带打开抽屉 |
| `T/team-create-dialog.tsx` | `T/team-create-dialog.vue` + `T/team-create-dialog.ts` | 1. 标题「创建团队」；字段：名称（`team-name`）、Leader 下拉、显示名称（可选）、描述（可选）、Workers 名单（MemberPicker）。<br>2. Leader / Workers 只能从已有 Worker 里选，没有自由文本输入；候选标签 = 名字 + 现用模型（`name（model）`）；Workers 候选排除当前 Leader；已选成员显示为可移除的 chip（「移除 x」）。<br>3. 一个 Worker 都没有 → 提示「暂无 Worker…」而不是下拉。<br>4. 名称或 Leader 缺失 → 「创建」禁用；提交中禁用并显示进行中。<br>5. 「＋ 新建 Worker（Worker CRD）」折叠区（默认收起）：Worker 名输入、Provider → 请求模型别名（Provider 在前）、可选 soul；名字非法（短于 3 字符等）/ 已存在 / 已在名单中 → 创建按钮禁用；「创建并加入团队」= `createWorker({ name, runtime: 'openclaw', model, modelProvider, soul })` → 成功后加入 Workers 名单、发 `worker-created(name)`、折叠区收起并重置；失败 → 显示错误并保持展开。<br>6. `parseWorkerNames`：按中 / 英文逗号切分、去空白、去空项。 | 已转写 | 源测试 18 条全部迁移。测试写法差异见「偏差与未验证」 |
| `T/team-edit-dialog.tsx` | `T/team-edit-dialog.vue` + `T/team-edit-dialog.ts` | 1. 标题「编辑团队 - x」；字段：团队名称（显示名）、描述、LLM 调优默认（id 前缀 `team-llm-<name>`，提交中禁用）、Workers 名单 chip（「移除 x」）、添加下拉（「选择 Worker 添加…」）。没有 Leader 字段（Leader 随表单原样带回）。<br>2. 添加候选 = 不在当前名单里的全部 Worker，标签 = 名字 + 现用模型；没有候选且名单非空时显示「已无其他可添加的 Worker」。<br>3. 名单里有已不存在的 Worker → 该 chip 红标，提示「以下 Worker 不存在：…（移除后保存）」并禁用「更新」。<br>4. LLM 字段非法（须为非负数字）→ 显示「<字段名>：<原因>」并禁用「更新」。<br>5. 「取消」关闭；「更新」发 `submit`，提交中禁用并显示「更新中...」。 | 已转写 | 原版行为照留两处：添加成员候选里包含 Leader 本人；添加下拉是非受控的，选完同一项后不重置。save 测试覆盖：整表单 PUT、移除成员后的 PUT、再次打开回填新值 |
| `T/team-detail-dialog.tsx` | `T/team-detail-dialog.vue` + `T/team-detail-dialog-workers-list.vue` | 1. 标题「团队详情 - x」，`team` 为空即关闭。<br>2. 状态点 + 阶段徽标；团队健康面板。<br>3. 12 行只读字段（名称 / 团队名称 / 描述 / Leader / Leader 就绪 / Workers / 人类成员 / Worker 列表 / 团队房间 / Leader DM 房间 / 空闲超时 / 消息），空值显示 `-`。<br>4. 有 `leaderHeartbeat` 时显示「启用 / 间隔」。<br>5. 团队中的 Workers 列表（无则「该团队暂无 Worker」）。<br>6. 团队待决策面板（默认收起）。 | 已转写 | 列表页不使用它（原版同，列表页的详情入口是抽屉）；没有专门的单测，只过了 typecheck / lint |
| `T/team-drawer.tsx` | `T/team-drawer.vue` + `T/team-drawer.ts` | 1. `team` 为空时整棵子树不挂载（面板内查询 / 弹窗不空跑）。<br>2. Sheet 头：团队名 + 阶段徽标；描述行：显示名（空为「未设置显示名」）· `ready/total Workers 就绪` · `Leader x`（有 Leader 才显示）。<br>3. 内嵌 `TeamSettingsPanel`（`key = team.name`）。<br>4. 面板 `deleted` → 先发 `update:open(false)` 再发 `deleted`。 | 已转写 | 源测试 19 条全部迁移 |
| `T/team-settings-panel.tsx` | `T/team-settings-panel.vue` + `T/team-settings-panel.ts` + `T/team-settings-panel-settings-section.vue` + `T/team-settings-panel-summary-row.vue` | 1. 标题栏：团队名 + 阶段 + 「保存」（`basic-save`，保存中禁用并转圈）。<br>2. 六个可折叠分区（`button[aria-expanded]`）：基本信息、LLM 调优、团队成员、团队技能、加入未归属 Worker、危险区；默认展开基本信息和团队成员；收起即卸载内容。<br>3. 基本信息摘要：阶段、Leader、Workers 就绪、团队房间 / Leader DM（带复制按钮，空为 `-`）、健康度（标签 + 就绪率 + 成员健康分）。<br>4. 可编辑字段：团队名称、描述、空闲超时、心跳间隔、子代理默认模型、peerMentions 开关（仅后端返回了布尔值时显示）。<br>5. 「保存」：LLM 字段非法 → 不发请求，显示「<字段名>：须为非负数字（整数或小数）」；无改动 → toast「没有需要保存的改动」，不发请求；否则 `PUT /teams/{name}` 只带改动字段（清空心跳 / 子代理模型发 `null`；LLM 只带改动键）。<br>6. 保存后按回包核对并如实提示（`role="status"`）：「描述未生效：…」「空闲超时未确认：后端未回显该字段（…）」「团队名称未生效：请检查后端返回」；LLM 草稿按回包回填；发 `changed`。失败 → `role="alert"` 显示原因。<br>7. 「加入未归属 Worker」：列出不被任何团队引用的 Worker；「加入本团队」= `PUT /teams/{name}`（合并进现有成员，Leader 保持）→ `changed`；已是成员 → toast 提示且不发请求；进行中时其它加入按钮禁用；空列表文案「没有未归属任何团队的 Worker。」。<br>8. 危险区：`userLevel >= 3` 显示「删除团队」（`danger-delete`），否则只显示文案「删除团队需要管理员（L1）权限。」。<br>9. 删除弹窗「删除团队 x」：输入框内容等于团队名才启用确认（`danger-delete-confirm`）→ `DELETE /teams/{name}` → 关弹窗、发 `deleted`、toast（6 秒）带「撤销（按快照重建）」按钮；撤销 = 用删除前快照（名称、显示名、描述、Leader、成员、心跳、peerMentions、子代理模型）`POST /teams`。删除失败 → toast 错误。 | 已转写 | 原版行为照留：除危险区外不做权限门控；快照在 `leaderName` 为空时不带 `leader`；基本信息草稿只在挂载时取一次。save 测试覆盖第 5–9 条的请求体与保存后界面（含撤销重建） |
| `T/team-members-panel.tsx` | `T/team-members-panel.vue` | 1. 批量模型画笔：Leader 批 / Workers 批各一段摘要（未设置时「未设置（留空 = 不刷）」，设置后 `provider · model`）+「设置模型」按钮 → 统一模型弹窗「批量设置模型 - Leader 批 / Workers 批」；保存只刷本地对应角色的行，不发请求；清空选择保存 = 摘要回到未设置、已刷的行保持。<br>2. 成员行（`member-<name>`）：名字（title，占满首行）、角色徽标（Leader / 成员）、「改模型」、当前模型、Worker 行有「移除 x」；模型有未保存改动 → 「待保存」徽标；找不到对应 Worker 的成员红标并禁止保存。<br>3. 行内「改模型」→ 模型弹窗「编辑模型 - x」（预填当前 provider）→ 直接 `PUT /workers/{name}`（provider 未改只带 `model`）→ 成功后该行模型与基线同步更新、发 `changed`。<br>4. 「添加成员」下拉：候选 = 不在当前成员里且未归属任何团队的 Worker；没有 Leader 或没有候选时显示「没有可添加的未归属 Worker」。<br>5. 「保存成员」（`members-save`）：无改动 / 有悬空成员 / 没有 Leader / 保存中时禁用；成员集合有变化才 `PUT /teams/{name}`（全量 `workerMembers`），然后改动行逐个 `PUT /workers/{name}`（`model`，provider 变了才带 `modelProvider`）；成功后行基线同步、发 `changed`；失败显示错误。<br>6. 底部提示：有模型改动「将更新 N 个成员模型（只发改动行）」，否则「保存 = 全量替换成员列表」。 | 已转写 | 成员行只在挂载时从 `team` / `workers` 取一次，之后是本地草稿（原版同；例如从「加入未归属 Worker」加入后，成员区不会自动多一行）。第 3 条有一处与原版写法不同的实现细节，见「偏差与未验证」第 2 条 |
| `T/team-skills-panel.tsx` | `T/team-skills-panel.vue` | 1. 技能目录：搜索框、来源过滤（全部 / 自定义 / Nacos / 内置）、刷新按钮（拉取中禁用并转圈）、「上传技能」→ `SkillUploadDialog`（成功后关闭并刷新目录）。<br>2. 目录行：名字、来源徽标、「下载 x」（按来源走 `downloadNacosSkill` / `downloadSkill`，失败 toast）、自定义技能有「编辑 x」→ `SkillEditDialog`（成功后刷新）、「查看 x」→ `SkillDetailDialog`；每页 6 条，超过才显示分页；空目录「技能目录为空——可上传技能包。」，无匹配「没有匹配的技能。」。<br>3. 成员分配矩阵（`skill-matrix`）：行 = 团队 `workerNames` 对应的 Worker（不含 Leader），列 = 目录技能 + 成员已有但目录里没有的技能；复选框 `aria-label="<worker> <skill>"`；无成员「团队暂无可用成员。」，无列「技能目录为空，先上传技能。」。<br>4. 「保存分配」（`skills-save`）：无改动或保存中禁用；逐个改动成员 `PUT /workers/{name}`（`skills` 整字段替换）→ 清草稿、发 `changed`；失败 `role="alert"`。旁边提示「N 个成员待保存」/「保存 = 按勾选全集覆盖 spec.skills」。<br>5. 成员 MCP：每行显示已分配的 MCP 徽标或「未分配 MCP」+「编辑 x MCP」→ 弹窗「编辑 MCP - x」（`McpSelector`）→「保存 MCP」（`mcp-save`）= `PUT /workers/{name}`（`mcpServers` 全量替换）→ 关闭、发 `changed`；失败 toast。 | 已转写 | 矩阵不含 Leader 是原版行为。save 测试覆盖第 4、5 条（MCP 用的是真实 `McpSelector`）。上传 / 下载 / 编辑 / 查看三个技能弹窗是已落地组件，本批只验证了能挂载，未逐个点 |
| `T/team-attention-panel.tsx` | `T/team-attention-panel.vue` + `T/team-attention-panel-attention-row.vue` | 1. 折叠头「团队待决策」+ 未处理数徽标 + 「超时 N」徽标；默认收起（`defaultOpen` 可改）。<br>2. 展开时立刻 `GET /teams/{name}/attention`，之后每 15 秒轮询（上一次未返回则跳过）；收起或卸载停止轮询。<br>3. 状态：加载中 / 加载失败（显示原因）/ 端点未部署（404 等 → 「团队待决策端点未部署——…」）/ 空（「暂无待决策——…」）/ 列表；被截断时提示「还有更多匹配项——…」。<br>4. 行：类型（空为「提问」）· 选项数 · 自由回答、相对时间、问题文本（空为「（无问题文本）」）、项目 / 任务 id、「已超时」「已处理」「未通知」「通知缺口 N」；颜色按超时 / 待处理 / 已处理区分。<br>5. 行点击：有 `roomId` → 打开对应聊天房间；否则有 `projectId` → 设置待打开项目并切到任务页；两者都没有 → 不可点击（渲染为 `div`）。 | 已转写 | 源测试 8 条全部迁移 |
| `T/team-health-panel.tsx` | `T/team-health-panel.vue` | 1. 健康环（总分 + 标签）、就绪率进度条与百分比、`ready/total Workers 就绪`。<br>2. 有异常 Worker 时红色提示块列出名字。<br>3. 成员健康网格（每人一个小健康环 + 名字）。<br>4. 运行时分布徽标（`运行时: 数量`）。 | 已转写 | 纯展示，数据全部来自 `computeTeamAnalytics`；没有专门的单测 |
| `T/team-pagination.tsx` | `T/team-pagination.vue` | 只有一页时不渲染；「第 a / b 页 · 共 n 个<label>」；「上一页」「下一页」到边界禁用；点击发 `change(page)`；根节点按 `pageKey` 重建。 | 已转写 | — |
| `T/team-topology.tsx` | `T/team-topology.vue` | Leader 节点（状态取 Leader 对应 Worker 的阶段，找不到用团队阶段；空为「未指定」）→ 团队节点（阶段徽标；有 `admin` 时显示「Manager x」）→ 团队 Worker 节点（多个时有横向连线）；无 Worker 显示「暂无 Worker」。 | 已转写 | 静态图，没有专门的单测 |
| `T/team-topology-dialog.tsx` | `T/team-topology-dialog.vue` | 标题「团队拓扑 - x」；`team` 为空即关闭；内容 = 拓扑图。 | 已转写 | — |
| `T/team-topology-overview.tsx` | `T/team-topology-overview.vue` | 静态卡片「通信拓扑」：Manager（协调调度）→ Teams（团队房间）→ Workers（执行任务）。 | 已转写 | 本批没有使用方；源里除自身外只有 `components/dashboard/a11y-axe.test.tsx` 引用它（该测试不在本批） |
| `T/team-drawer-logic.ts` | `T/team-drawer-logic.ts` | `buildBasicDraft` / `buildBasicUpdate`（字段级 diff）、`buildMemberRows` / `buildMemberUpdate` / `missingMemberNames` / `changedMemberModels` / `applyBatchModel`、`standaloneWorkers`、技能矩阵（`skillBaseline` / `skillColumns` / `skillValuesFor` / `diffSkillAssignments`）。 | 已转写 | 纯函数原样；源测试 13 条全部迁移 |
| `T/team-selectors.ts` | `T/team-selectors.ts` | `filterTeams` / `sortTeams` / `paginateTeams` / `getAvailableWorkers` / `getWorkersForTeam`。 | 已转写 | 纯函数原样；源测试 20 条全部迁移 |
| `T/team-types.ts` | `T/team-types.ts` | `SortKey`、`SORT_OPTIONS`、`ITEMS_PER_PAGE = 12`。 | 已转写 | — |
| `T/team-attention-panel.test.tsx`（8） | `T/team-attention-panel.test.ts`（8） | 逐条迁移 | 已转写 | `beforeEach` 里多一行 `openChatRoom` 的 `mockReset`（本仓 vitest 没开 `clearMocks`） |
| `T/team-create-dialog.test.tsx`（18） | `T/team-create-dialog.test.ts`（18） | 逐条迁移 | 已转写 | 原版把 Dialog / Select 换成原生元素来测，这里用真实 ui 组件；第一条多一条守卫断言（弹窗确实渲染出来） |
| `T/team-drawer-logic.test.ts`（13） | `T/team-drawer-logic.test.ts`（13） | 逐条迁移 | 已转写 | — |
| `T/team-drawer.test.tsx`（19） | `T/team-drawer.test.ts`（19） | 逐条迁移 | 已转写 | 不 mock 模型选择器与搜索上下文；store 用真实 `setState`；菜单用 click 打开；另加三处守卫断言；`getByLabelText` 用本地等价实现 |
| `T/team-edit-dialog.test.tsx`（6） | `T/team-edit-dialog.test.ts`（6） | 逐条迁移 | 已转写 | 用真实 Select / Dialog |
| `T/team-members-panel.test.tsx`（6） | `T/team-members-panel.test.ts`（6） | 逐条迁移 | 已转写 | 用真实 Dialog |
| `T/team-selectors.test.ts`（20） | `T/team-selectors.test.ts`（20） | 逐条迁移 | 已转写 | — |
| （无） | `S/teams-section.save.test.ts`（26，新增） | 真实 hooks / API 层 + 有状态假服务端（只替换 `fetch`），逐条断言写请求的方法 / 路径 / 请求体、保存后的重新拉取与界面：创建团队（2）、编辑团队（2）、卡片 / 表格添加 Worker（2）、抽屉基本信息（2）、空闲超时回显（2）、LLM 调优（1）、成员增 / 删（2）、批量与行内改模型（2）、加入未归属 Worker（1）、技能分配（1）、MCP 分配（1）、危险区删除 + 撤销重建（1）、列表删除三种结果（3）、L2 / L1 / L3 表现与只读账号被后端拒绝（4）。 | 新增 | 每条用例结束时检查假服务端没有收到不认识的请求 |

## 偏差与未验证

### 与原版的偏差

1. **卡片重排动画**：原版 `motion.div layout` 在排序 / 增删时让卡片滑动到新位置，Vue 版没有对应实现，卡片直接出现在新位置。入场的淡入上移用 CSS keyframes 实现：递延与原版一致（`index × 0.03s`）；原版用 framer 的默认过渡，这里固定为 0.3s ease-out，曲线不完全相同。
2. **行内改模型成功后的行同步（实现写法不同，结果一致）**：`WorkerModelDialog` 保存成功时先发 `update:open(false)` 再发 `saved`。原版 `onSaved` 读的是渲染闭包里还没清掉的 `modelTarget`；Vue 的 ref 是同步清空的，照字面转写会导致保存成功后行内模型不更新。`team-members-panel.vue` 里另记了一份「最近一次打开的行名」来保持原版结果。这个问题是 save 测试发现的（迁移的源测试只断言了 mutate 的入参，测不到）。
3. **`isError && !isConnected` 时**：原版提前 `return <ApiErrorState />`，弹窗 / 抽屉都不渲染；Vue 版用 `v-if / v-else` 达到同样效果。

### 原版缺陷 / 特殊行为（照留，未修）

1. 除危险区的「删除团队」外，创建、编辑、列表菜单里的删除、添加 Worker、基本信息保存、成员保存、改模型、加入未归属 Worker、技能与 MCP 分配都不按会话级别门控。只读账号可以点，由后端拒绝（save 测试里有一条：L1 点保存 → PUT 发出 → 后端 403 → 抽屉内显示错误，数据不变）。特别是列表菜单里的「删除」对 L1 / L2 也可用，而抽屉危险区对同一操作做了门控——两处不一致是原版的。
2. 危险区文案写「管理员（L1）」，判断用的是会话级别 `>= 3`。
3. 编辑弹窗的添加成员候选里包含 Leader 本人；添加下拉是非受控的，选过一项后不重置。
4. 删除快照在团队没有 Leader 时不带 `leader` 字段（类型上是必填），撤销重建会把这样的请求原样发给后端。
5. 删除后点「撤销」时设置面板已经卸载，逐次回调里的 toast「已按快照重建」和 `changed` 事件不保证触发（两版相同）；列表刷新靠 `useCreateTeam` 自身的缓存失效，save 测试确认了团队卡片会重新出现。
6. 成员面板的行、基本信息草稿只在挂载时取一次，之后不随 props 刷新。
7. 技能分配矩阵不包含 Leader。

### 测试写法上的差异

- 迁移的组件测试用真实的 ui 封装（Dialog / Select / Sheet / DropdownMenu）代替原版对这些组件的原生元素 mock；为此在个别用例里加了守卫断言（共 4 处），原有断言一条没删、没放宽。
- `team-attention-panel.test.ts` 多一行 `mockReset`（原因见对照表）。
- `team-drawer.test.ts` 里按 `label[for]` 找控件用属性选择器实现（jsdom 没有 `CSS.escape`）。

### 未验证（需要浏览器实测，本批没有做）

1. 卡片 / 表格「添加 Worker」弹层、Leader 悬浮提示的定位与层级，以及弹层在抽屉 / 弹窗之上的叠放。
2. 右侧抽屉（Sheet）的滑入滑出、560px 宽度与窄屏全宽、抽屉内滚动。
3. 卡片入场动画的观感；排序 / 增删时没有重排动画的实际观感。
4. 「导出 JSON」与技能「下载」的真实文件下载（jsdom 里 `URL.createObjectURL` 与 `a.click()` 不产生文件）。
5. 删除后 toast 里的「撤销（按快照重建）」在真实浏览器里的点击与 6 秒时限（jsdom 里已点到并验证了重建请求，但没有验证时限和样式）。
6. 表格视图、空态、骨架、错误条的样式与响应式断点。
7. 团队待决策面板的 15 秒轮询：单测只覆盖了展开时的首次加载、收起时不加载和各状态的渲染，轮询间隔、上一次未返回时跳过、收起 / 卸载后停止都没有测试（源测试也没有），也没有实测。
8. 技能上传 / 编辑 / 查看三个弹窗在团队抽屉里的完整流程（它们是已落地组件，本批只验证了挂载）。
9. 多个弹窗嵌套（抽屉 → 编辑 MCP → 选择 MCP 服务器）时的焦点与 Esc 关闭顺序。
10. 容器页批次接入后的整体联调：本批的 `teams-section.vue` 还没有被任何页面挂载。
