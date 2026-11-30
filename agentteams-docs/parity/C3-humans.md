# C3 · 用户（Humans）页 对照清单

## 对外接口差异

页面入口给后续「资源」容器页用；下表列出所有不是按 PORTING-GUIDE §3 机械推导、或与源写法不同的地方。子组件只在本页内部使用，一并列出备查。

| 组件 | 原版 | 现在 |
| --- | --- | --- |
| 页面入口 `HumansSection` | `humans-section.tsx` 的**具名导出** `HumansSection`，无 props。容器页写法：`lazy(() => import('./humans-section').then(m => ({ default: m.HumansSection })))` | `humans-section.vue` 的**默认导出**，无 props、无事件、无插槽。容器页直接 `defineAsyncComponent(() => import('./humans-section.vue'))`，不需要再 `.then` 取具名导出。`shell/section-registry.ts` 已按此写法登记 |
| 页面入口的权限门槛 | 页面自身**不做**级别判断；门槛在容器页 `TABS` 的 `{ id: 'humans', minLevel: 3 }`（`userLevel >= t.minLevel` 才出 tab） | 同原版，页面自身不做级别判断。容器页转写时必须保留 `minLevel: 3` 过滤，否则 L1 / L2 会看到一个空的「用户」页（见「已知偏差汇总」第 9 条） |
| `HumanDetailDialog` | `{ human, onOpenChange }`，没有 `open`，是否打开由 `human` 是否为空决定 | `:human` + `@update:open`。**没有 `open` prop，不能写 `v-model:open`** |
| `HumanDrawer` | `{ human, …, onOpenChange, onDeleted? }`，同样没有 `open` | `:human` + `@update:open` + `@deleted`。**不能写 `v-model:open`** |
| `HumanEditDialog` | `{ human, …, onOpenChange, onSubmit }`，同样没有 `open` | `:human` + `@update:open` + `@submit(payload)`。**不能写 `v-model:open`** |
| `HumanAccessDialog` / `HumanWorkspaceAccessDialog` / `HumanDrawer` 的 `onRetryTeams?` | 可选回调；传了才渲染「重试加载团队」按钮 | 保留为**可选函数 prop** `onRetryTeams`（`:on-retry-teams="fn"`），不改成事件——改成事件后组件无法判断调用方有没有接，按钮就会一直出现 |
| `TeamAccessField` / `TeamSourceNotice` 的 `source.onRetry?` | 数据对象里的可选函数字段 | 原样保留为函数字段 |
| `HumanCreateDialog` | `open` + `onOpenChange`、`value` + `onChange`、`onSubmit` | `v-model:open`、`v-model:value`、`@submit` |
| 其余弹窗（`HumanAccessDialog` / `HumanQuotaDialog` / `HumanModelAccessDialog` / `HumanWorkspaceAccessDialog` / `HumanDeleteDialog` / `DirectoryPickerDialog`） | `open` + `onOpenChange` | `:open` + `@update:open`（也可写 `v-model:open`） |
| 多导出源文件 | 一个 `.tsx` 里既有组件又有纯函数 / 类型 / 常量 | 拆成同名 `.vue` + 同名 `.ts`（`team-access-field`、`human-edit-dialog`、`directory-picker-dialog`、`human-workspace-access-dialog`）。**不带扩展名的导入解析到 `.ts`**，导入组件必须写 `.vue` |
| `human-workspace-access-dialog.tsx` 的文件内私有函数 `modeLabel` / `issueText` / `pathProblemText` 与常量 `GRANT_MODES` / `RESTRICTION_MODES` | 文件内私有，不导出 | 因为被拆出的子组件（`-rule-row.vue`、`-path-chips.vue`）也要用，移到 `human-workspace-access-dialog.ts` 并导出。源里没有这些导出 |

## 范围

源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径都省略这两个前缀；`S/` = `components/dashboard/sections/`，`H/` = `components/dashboard/sections/humans/`）。

- `S/humans-section.tsx`（页面入口）
- `H/` 下 18 个源文件（16 个组件文件 + `human-types.ts` + `human-selectors.ts`）
- 源里 12 个测试文件

目标共 56 个文件：37 个 `.vue`、6 个 `.ts`、13 个测试文件。没有 `未转写` 项；1 项 `已转写-有偏差`（`human-card` 的重排动画）。按原样保留的"问题行为"都写在各行备注与「已知偏差汇总」里，没有修。

## 通用约定（下表不再逐行重复）

- 拆文件、`className` → `class`、回调 → 事件、保留函数 prop 的判定规则，与 `B3-shared.md`「通用约定」一致。
- 文案、Tailwind 类名、`aria-*` / `role` / `data-testid` / 元素 `id` 逐字与源一致。
- `@lucide/vue` 图标都显式补了 `aria-hidden="true"`。
- 请求只走既有 hooks（`useHumans` / `useCreateHuman` / `useUpdateHuman` / `useDeleteHuman` / `useTeams` / `useWorkers`）与 lib（`agentteams-api`、`human-files-api`、`human-sync-api`），本任务没有直接调用 `fetch`，也没有改 hooks / lib / ui 包装 / 共享小组件。
- 两套级别不要混：**会话级别** `userLevel`（3 = 管理员，2 = 操作，1 = 只读）；**Human 记录的 `permissionLevel`**（1 = 管理员，2 = 团队成员，3 = Worker），方向相反。下文「L1 管理员」指后者，`userLevel >= 3` 指前者。
- 子弹窗在抽屉里用 `v-if` 挂载，每次打开都是新实例（对应原版 `{open && <Dialog/>}`），所以"再次打开显示新值"靠的是重新读取的服务端数据，而不是残留的本地状态。

## 对照表

### 页面入口

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/humans-section.tsx（`HumansSection`） | S/humans-section.vue | **错误态**：列表请求失败且实时连接未建立 → 整页换成 `ApiErrorState`（不传 props，用它自带的重试）。**页头**：标题 `用户`，列表已加载时追加 ` · N`（N 不含内置 `systemAdmin` 账号）；`is-live` 跟随实时连接状态。**刷新**按钮 → 重新请求列表，请求中图标旋转。**排序**下拉（`aria-label="用户排序"`，按名称 / 按阶段）只在列表非空时出现。**列表更多操作**菜单 →「导出 JSON」：列表为空时禁用；点击下载 `agentteams-humans-YYYY-MM-DD.json` 并 toast `Humans 数据已导出`。**创建用户**按钮 → 打开创建弹窗。**主体**：加载中 → 骨架；列表为空 → 空态；否则表格。**搜索**：跟随全局搜索词按 名称 / 显示名称 / 邮箱 / Matrix ID 过滤（不分大小写）。**点行 / 点眼睛** → 只读详情弹窗。**更多 → 编辑** → 右侧编辑抽屉。**更多 → 删除** → `ConfirmDeleteDialog`（`resource-type="Human"`），确认 → DELETE，成功后关闭确认框、列表重新读取。**创建提交** → POST，成功后关闭弹窗并把表单复位成 `{ name: '', displayName: '', permissionLevel: 2 }`；失败弹窗保持打开（toast 由 hook 发）。**抽屉入参**：团队列表（名称 + `humanMembers`）、Worker 名称列表、团队加载中 / 失败 / 失败文案（`团队列表加载失败` 兜底）/ 重试、会话 `userLevel` | 已转写 | 「创建用户」按钮不按级别禁用（原版如此）。导出用的 `<a>` 没有挂进文档就 `click()`（原版如此）。抽屉的 `deleted` 事件页面没有接（原版没传 `onDeleted`）。每 15 秒轮询一次列表是 `useHumans` 的行为 |
| S/humans-section.tsx（文件内 `HumansSkeleton`） | S/humans-section-skeleton.vue | 加载骨架：一张 `glass-card`，5 行 shimmer | 已转写 | 拆文件 |
| S/humans-section.tsx（文件内 `EmptyState`） | S/humans-section-empty-state.vue | 有搜索词 → `没有匹配的用户`，不带操作按钮；无搜索词 → `暂无用户` + 按钮「创建第一个用户」→ 打开创建弹窗 | 已转写 | 拆文件；`@create` |

### 列表、卡片、统计

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| H/human-types.ts | H/human-types.ts | `SortKey`；`SORT_OPTIONS`（按名称 / 按阶段）；`PERMISSION_LEVELS` `[1, 2, 3]`；`PERMISSION_LABELS`（管理员 / 团队成员 / Worker）；`PERMISSION_BADGE_CLASSES`（红 / 翠绿 / 蓝） | 已转写 |  |
| H/human-selectors.ts | H/human-selectors.ts | `filterHumans`：按 name / displayName / email / matrixUserID 做不分大小写的包含匹配，空词返回原列表；`sortHumans`：按 name 或 phase `localeCompare`，不改入参；`computePhaseStats`：按 phase 计数 | 已转写 | `computePhaseStats` 页面没有用到（原版如此） |
| H/human-table.tsx | H/human-table.vue | 列：用户 / 状态 / 角色 / 操作。**点整行** → `view`。**名称按钮**（显示 `displayName`，没有则 `name`）→ `view`，不冒泡到行；`displayName` 与 `name` 不同时下面再显示一行 `name`。**状态**：`PhaseBadge kind="human"`。**角色徽标**：`PERMISSION_LABELS[level]`，未知级别显示 `L<level>`，缺省按 2。**眼睛按钮**（`title="查看详情"`，`aria-label="查看 <name> 详情"`）→ `view`。**更多菜单**（`<name> 更多操作`）：编辑 → `edit(human)`；删除（红色）→ `delete(name)`。操作列点击不冒泡到行 | 已转写 |  |
| H/human-card.tsx | H/human-card.vue | `data-testid="human-card"`，`role="group"`，可聚焦，`aria-label="打开 <name> 详情"`。**点卡片 / 在卡片本身上按 Enter 或空格** → `view`（焦点在内部按钮上时不触发）。「详情」按钮 → `view`；更多菜单：编辑 → `edit`，删除 → `delete`。入场动画：透明度 0 → 1、上移 20px → 0、0.3 秒、按 `index × 0.03s` 错开 | 已转写-有偏差 | 原版用 framer-motion 的 `layout`，列表重排时卡片会平滑移位；本仓库没有对应依赖，**重排动画没有做**，入场动画改用 scoped CSS keyframes，数值相同。页面没有用到这个组件（原版如此） |
| H/human-phase-distribution.tsx | H/human-phase-distribution.vue | 三张固定的统计卡：活跃（`Active`）/ 等待中（`Pending`）/ 失败（`Failed`），数字取 `stats[key]`，没有则显示 0 | 已转写 | 页面没有用到（原版如此） |

### 创建、删除、详情

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| H/human-create-dialog.tsx | H/human-create-dialog.vue | 标题 `创建 Human`。字段：名称 *（`#human-create-name`）、显示名称 *（`#human-create-display-name`）、邮箱（`#human-create-email`，清空 → 不带该字段）、权限等级（`#human-create-permission`，默认 2，选项 `N - 标签`）、可访问团队（`TeamAccessField`，`trigger-id="human-create-teams"`，清空 → 不带该字段；提示 `只能选择已存在的团队；Controller 会把人拉入对应团队房间。`）、可访问 Workers（`#human-create-workers`，逗号分隔手输）。**创建**按钮：名称或显示名称为空、或提交中 → 禁用；提交中文案 `创建中...`；点击 → `submit`。**取消** → 关闭 | 已转写 | Workers 输入框的值绑定在 `accessibleWorkers.join(', ')` 上，每敲一个字符都会按逗号拆分再拼回，末尾的逗号 / 空格会被吃掉（原版受控输入框同样如此；此结论来自读代码，未逐键实测）。没有客户端名称格式校验，非法名称由服务端 400 拒绝（原版如此） |
| H/human-delete-dialog.tsx | H/human-delete-dialog.vue | 标题 `删除人员 <name>`。输入框 `#human-delete-confirm`，标签 `输入 <name> 以确认删除`。**删除**按钮：输入内容去首尾空白后等于名称才可点；删除中禁用，文案 `删除中…`；点击 → `confirm`。**取消**：删除中禁用。删除中不能通过遮罩 / Esc 关闭 | 已转写 | 只在抽屉的危险区使用；列表菜单的删除走共享的 `ConfirmDeleteDialog` |
| H/human-detail-dialog.tsx（`HumanDetailDialog`） | H/human-detail-dialog.vue | `human` 非空即打开；打开后请求该人员的完整记录（不重试、不缓存）。标题 `Human 详情 - <name>`。标签页 基本信息 / 文件；换人时回到「基本信息」；在「文件」页时弹窗加宽到 `sm:max-w-3xl`。加载中 `详情加载中…`；失败 → `详情加载失败` 提示 + 重试按钮。基本信息行：名称、显示名称、阶段、Matrix 用户（带复制）、初始密码（有值时带「敏感」徽标 + 复制，否则 `-`）、邮箱、权限等级（`N - 标签`，缺省 2）、消息（有才显示）。下面依次是权限摘要、可访问团队、可访问 Workers、同步状态面板（详情数据到了才出现）、房间（N）。**弹窗内没有「编辑」按钮**（只读） | 已转写 |  |
| H/human-detail-dialog.tsx（`DetailRow`） | H/human-detail-dialog-detail-row.vue | 标签 + 值一行（`label` / `value`）；传了 `copy` 时值后面带复制按钮 | 已转写 | 拆文件 |
| H/human-detail-dialog.tsx（`RoomBadge`） | H/human-detail-dialog-room-badge.vue | 房间 ID 徽标；超过 20 个字符显示前 10 个 + `...` + 后 4 个 | 已转写 | 拆文件 |
| H/human-detail-dialog.tsx（`TagList`） | H/human-detail-dialog-tag-list.vue | 标题 + 一组徽标；列表为空或未提供时显示 `-` | 已转写 | 拆文件 |
| H/human-detail-dialog.tsx（`RBACSummary`） | H/human-detail-dialog-rbac-summary.vue | 调 `getAccessSummary(human)` 显示角色名与可做的事 | 已转写 | 拆文件。原版把 Human 记录的 `permissionLevel`（1 = 管理员）喂给按会话级别（3 = 管理员）设计的表，显示出来的角色与记录不符（例：记录 L2 显示「操作者」，没有级别的显示「观察者」）。按原样保留，未修 |
| H/human-sync-panel.tsx（`HumanSyncPanel`） | H/human-sync-panel.vue | `data-testid="human-sync-panel"`；「只读」徽标。**刷新**按钮：请求中禁用并旋转。加载中 `同步状态加载中…`。有数据：代次、更新时间（zh-CN 本地格式）、条目（有墓碑时附 `（墓碑 N）`）、更新者、Manifest ETag（带复制）。无数据：接口返回 405 → `当前 Controller 不支持同步状态接口（405），请升级后再查看`；否则 `暂无同步记录（客户端尚未写入 manifest）`。请求失败 → 错误提示 + 重试。manifest 请求 404 / 405 不算失败，视图仍由 status 决定 | 已转写 | 为过 lint，`(await …).etag` 拆成两句，行为不变 |
| H/human-sync-panel.tsx（`SyncRow`） | H/human-sync-panel-row.vue | 标签 + 值一行 | 已转写 | 拆文件 |
| H/human-files-panel.tsx（`HumanFilesPanel`） | H/human-files-panel.vue | 只有 `active` 为真（切到「文件」页）才发请求。**文件 / 回收站**切换（`role="group"`、`aria-label="文件视图"`、`aria-pressed`）。**刷新**：未激活或请求中禁用。面包屑：点任一级 → 跳到该目录。**点目录行** → 进入目录。**全部文件（递归）**勾选 → 改用分页接口平铺显示，标题 `全部文件（按路径平铺）`，底部「加载更多」（加载中文案 `加载中…`）。**下载**按钮（`aria-label="下载 <name>"`）→ 取文件内容并触发浏览器下载，下载中该按钮禁用；失败 toast `下载失败`。空态文案：`这个文件区还没有文件`（根目录）/ `这个目录还是空的`（子目录）/ `回收站是空的`。回收站行：路径、大小、删除时间、`删除者 <caller>`；底部说明 `恢复与彻底删除由插件执行，这里只做查看。` | 已转写 | 下载用的 `<a>` 挂进文档后点击再移除（与原版一致） |
| H/human-files-panel.tsx（`ErrorBlock`） | H/human-files-panel-error-block.vue | 403 / 404 → 琥珀色提示，不带重试；其他错误 → 红色提示 + 重试按钮 | 已转写 | 拆文件 |
| H/human-files-panel.tsx（`EmptyBlock`） | H/human-files-panel-empty-block.vue | 居中的空态文案 | 已转写 | 拆文件 |
| H/human-files-panel.tsx（`SkeletonRows`） | H/human-files-panel-skeleton-rows.vue | 加载骨架行 | 已转写 | 拆文件 |
| H/human-files-panel.tsx（`FileRow`） | H/human-files-panel-file-row.vue | 目录：整行可点 → `openDir`；文件：显示大小 + 下载按钮 → `download`，`downloading` 为真时按钮禁用 | 已转写 | 拆文件 |

### 编辑抽屉

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| H/human-drawer.tsx（`HumanDrawer`） | H/human-drawer.vue | `human` 为空时什么都不渲染；非空时渲染抽屉内容 | 已转写 |  |
| H/human-drawer.tsx（抽屉主体） | H/human-drawer-content.vue | 右侧抽屉，`sm:max-w-[480px]`。**头部**：`编辑人员` + 级别徽标、名称、状态点、阶段徽标、Matrix ID（没有显示 `无 Matrix 用户`）。**基本信息**：显示名称、邮箱、备注、房间 `N 个`、初始密码（有才显示，带复制）。**只读提示**：`userLevel < 3` 时显示 `只读（403）：配置人员需要 L1 管理员（Controller 管理员 token）。`。打开时读取该人员的配置与配额（各一次，不重试）。**四张卡**：① 访问与权限——副标题 `L<level> · 团队 N · Worker N`；`userLevel < 3` 禁用；点击 → 访问弹窗。② 工作区容量配额——副标题 `读取中…` / `未读取` / `配额读取失败（点开重试）` / `无限制 · 已用 X` / `已用 X / 上限 Y`；**不按级别禁用**；点击：读取失败则先重新读取，然后打开配额弹窗。③ 模型授权——副标题 `读取中…` / `读取失败（点开重试）` / `N 个作用域` / `未配置（fail-closed）`；`userLevel < 3` 禁用；点击：配置读取失败 → 只重新读取不开弹窗；配置未就绪 → 不动；否则打开模型授权弹窗。④ 工作区访问——副标题 `授予 N 条 · 限制 N 条` / `未配置（继承默认）`，其余读取态同 ③；门控与点击规则同 ③。**保存后**：访问 / 模型 / 工作区弹窗发出 `saved` → 配置重新读取（访问弹窗另由 `useUpdateHuman` 让列表重新读取）；配额弹窗发出 `saved` → 配额重新读取。卡片副标题与再次打开的弹窗都取重新读取的结果。**危险区**「删除人员」：`userLevel < 3` 禁用；点击 → 删除确认框 → 确认 → DELETE，成功后关闭确认框、关闭抽屉、发出 `deleted`。工作区访问弹窗的「默认团队」= 该人员的 `accessibleTeams` ∪ `humanMembers` 里包含该人员的团队 | 已转写 | 配额卡对非管理员不禁用是原版行为（弹窗本身只读，且非管理员读配额接口会 403，副标题为 `配额读取失败（点开重试）`）。按原样保留 |
| H/human-drawer.tsx（`CardButton`） | H/human-drawer-card-button.vue | 图标 + 标题 + 副标题 + 右箭头的整行按钮；`disabled` 时不可点 | 已转写 | 拆文件；图标走插槽 |
| H/human-drawer.tsx（`InfoRow`） | H/human-drawer-info-row.vue | 标签 + 值一行 | 已转写 | 拆文件 |

### 四个保存类弹窗

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| H/human-access-dialog.tsx | H/human-access-dialog.vue | 标题 `访问与权限 · <name>`。**只读**（`canManage` 为假）：显示 `只读（403）：需要 L1 管理员权限（Controller 管理员 token）才能保存。`；权限等级下拉、可访问团队选择器禁用；保存禁用。**权限等级**下拉 `#human-access-level`，旁边徽标 `L<level>`。**可访问团队**：`TeamAccessField`（`trigger-id="human-access-teams"`）。**可访问 Workers**：`MemberPicker`。**保存**按钮禁用条件：只读 / 保存中 / 没有改动 / 选了不存在的团队（团队列表加载中或失败时不判悬空）。点击保存 → PUT `{ permissionLevel, accessibleTeams, accessibleWorkers }` → 成功：发出 `saved`、关闭弹窗；失败：弹窗保持打开，行内显示 `403 无权限：<msg>`（403）或 `保存失败：<msg>`。保存中不能关闭。**取消** → 关闭 | 已转写 | 只读时 Workers 选择器**没有禁用**（原版没有给它传 `disabled`），但保存按钮禁用，改了也发不出去。按原样保留。成功 toast（`用户 "<name>" 已更新`）由 `useUpdateHuman` 发，弹窗自己不发（原版如此） |
| H/human-quota-dialog.tsx | H/human-quota-dialog.vue | 标题 `编辑配额 · <name>`。**只读**：显示 `只读（403）：需要 L1 管理员权限才能修改配额。`；容量、单位、文件数输入与「保存」「清除配额」全部禁用。字段：容量 `#human-quota-value`（数字，步长 0.1）、单位下拉（`aria-label="配额单位"`，MB / GB）、文件数 `#human-quota-files`（步长 1）；下方辅助文案（精确字节数，或 `留空 = 不限；0 = 零额度`；`<n> 个文件`）；已有配额时显示 `当前已用 …`。**保存**：输入非法（负数、文件数非整数）→ 只在行内显示 `请输入有效配额（容量与文件数须 ≥ 0，文件数为整数）`，**不发请求**；合法 → PUT `{ quotaBytes, quotaFiles }`（留空为 `null`）→ toast `配额已保存`、发出 `saved`、关闭。**清除配额** → PUT `{ quotaBytes: null, quotaFiles: null }` → 同上。失败：`403 无权限：<msg>` 或 `保存失败：<msg>`，弹窗保持打开。**取消**：只在请求中禁用 | 已转写 |  |
| H/human-model-access-dialog.tsx（`HumanModelAccessDialog`） | H/human-model-access-dialog.vue | 标题 `模型授权 · <name>`。挂载时读取共享授权表列表（失败按空列表处理）。**只读**（`canManage` 为假或记录被锁定）：显示 `只读（403）：` + `需要 L1 管理员权限才能修改模型授权。`（无权限）或 `当前授权由上游继承或策略限制。`（被锁定）；所有输入、添加 / 移除按钮、保存禁用。没有任何作用域时显示 `未配置模型授权（fail-closed）…`。有行只填了一半 → 顶部提示 `有 N 行 (provider, model) 不完整——补全或删除后再保存。`。**添加作用域** → 追加一个空作用域。**保存**按钮禁用条件：只读 / 保存中 / 有不完整行 / 没有改动。点击保存 → 先读该人员完整记录，只替换 `modelAccess` 后整条 PUT → toast `模型授权已保存`、发出 `saved`、关闭；失败弹窗保持打开，403 → `403 无权限：<msg>`，其他 → 只显示 `<msg>` | 已转写 | 非 403 的失败文案**没有** `保存失败：` 前缀（另外三个弹窗都有），原版如此，按原样保留 |
| H/human-model-access-dialog.tsx（`ScopeEditor`） | H/human-model-access-dialog-scope-editor.vue | 标题 `作用域 N`；**移除作用域**按钮。角色下拉（`aria-label="作用域 N 角色"`，选项取 `MODEL_ACCESS_ROLES`：`默认（全部 role）` / `*（全部 role）` / `team_leader` / `worker`）。共享表下拉（`aria-label="作用域 N 共享表"`，首项 `不使用共享表（内联授权）`；当前值不在列表里时补进选项）。选了共享表 → 显示 `共享表与内联授权二选一…`，下面的内联配置全部隐藏。没选共享表 → 主模型列表；spawn 区（开关 `作用域 N spawn 继承`，开 → 隐藏该区的行）；Coding CLI 区：每个 CLI 一个下拉（`CLI N`，候选 qwen-code / opencode / qoder，当前值不在候选里时排在最前）、开关 `CLI N 继承`、「移除 CLI」；「添加 CLI」在没有剩余可选 CLI 时禁用 | 已转写 | 拆文件 |
| H/human-model-access-dialog.tsx（`SurfaceSection`） | H/human-model-access-dialog-surface-section.vue | 带边框的分区容器：标题 + 可选说明文字（`hint`），内容走默认插槽 | 已转写 | 拆文件 |
| H/human-model-access-dialog.tsx（`PairRows`） | H/human-model-access-dialog-pair-rows.vue | 每行两个可输入下拉：`provider N`（候选 = 目录里的 provider）、`model N`（候选按已填的 provider 过滤，过滤后为空则给全部）。**选了 model 且 provider 为空** → 按目录绑定自动填 provider；provider 已有值则不动。**删除模型行 N** → 删该行。行只填了一半 → 行内 `provider 与 model 需成对填写`。**添加 (provider, model)** → 追加空行 | 已转写 | 拆文件 |
| H/human-workspace-access-dialog.tsx（`HumanWorkspaceAccessDialog`） | H/human-workspace-access-dialog.vue | 标题 `工作区访问 · <name>`。**只读**：显示 `只读（403）：需要 L1 管理员权限才能修改工作区访问。`；规则里的所有控件、添加按钮、保存禁用。团队列表失败、或加载中但已有缓存名单 → 顶部团队来源提示。**默认访问**块：徽标 `读写 files/**` + 默认团队徽标，没有默认团队时 `无默认团队（无成员关系且未配置 accessibleTeams）`。**授予规则 / 限制规则**两个列表：空时分别显示 `未配置（继承默认）` / `未配置（不收窄）`；「添加授予规则」（新规则模式 只读）/「添加限制规则」（新规则模式 无权限），达到每列表规则上限时禁用；列表级与规则级问题显示在对应位置。团队列表加载中 / 失败 / 为空时不判「团队不存在」。**保存**按钮禁用条件：只读 / 保存中 / 有校验问题 / 没有改动。点击保存 → 读-改-写整条记录，然后再读一次核对 → 核对通过（或提交的是空配置）：toast `工作区访问已保存`、发出 `saved`、关闭；核对不通过：发出 `saved`，**弹窗不关**，显示 `已提交保存，但控制器未回读 workspaceAccess（旧版本不支持或新版本不回显），请核对控制器版本。`；失败：`403 无权限：<msg>` 或 `保存失败：<msg>` | 已转写 | 原版用局部函数 `ruleList(kind)` 调两次渲染两个列表，这里写成对 `['grants', 'restrictions']` 的 `v-for`，输出相同 |
| H/human-workspace-access-dialog.tsx（`RuleRow`） | H/human-workspace-access-dialog-rule-row.vue | 团队：有候选团队时是下拉（`aria-label="团队"`），没有时是自由输入框（`团队（自由输入）`）。模式下拉（`aria-label="模式"`）：授予规则 只读 / 读写；限制规则 无权限 / 只读。**删除规则**按钮 → 删该条。下面是路径区与该规则的问题列表 | 已转写 | 拆文件 |
| H/human-workspace-access-dialog.tsx（`PathChips`） | H/human-workspace-access-dialog-path-chips.vue | 已有路径显示为 chip，每个带 `移除路径 <path>` 按钮；没有路径显示 `未配置路径`。输入框（`aria-label="添加路径"`）：回车或点「添加」→ 加入列表并清空输入框；**重复** → 行内 `该路径已在列表中`，不加入；**非法**（绝对路径、不在 `files/` 下等）→ 行内显示具体原因，不加入。**浏览目录**按钮 → 打开目录选择弹窗，选中的目录写进输入框（不直接加入列表）。达到每规则路径上限 → 显示 `每规则至多 N 条路径，已达上限。` | 已转写 | 拆文件 |
| H/human-workspace-access-dialog.tsx（私有函数与常量） | H/human-workspace-access-dialog.ts | `GRANT_MODES`、`RESTRICTION_MODES`、`modeLabel`、`issueText`、`pathProblemText` | 已转写 | 源里是文件内私有；因子组件要用，移到 `.ts` 并导出（见「对外接口差异」） |
| H/directory-picker-dialog.tsx（`DirectoryPickerDialog`） | H/directory-picker-dialog.vue | 标题 `选择目录`。打开时读根目录；只列目录，按名称排序；过期的响应丢弃。行是 `role="treeitem"`（带 `aria-label` / `aria-level` / `aria-expanded` / `data-dir-rel`，同一时刻只有一行可 Tab 聚焦）。**点行** → `pick(<规则路径>)` 并关闭（根目录 → `files/**`）。**点箭头按钮**（`展开 <名称>` / `收起 <名称>`）→ 展开时才去读子目录。键盘：Enter / 空格 选中；↑ / ↓ 移动；← 收起，已收起则跳到父行；→ 展开。根行标签 `根目录`，旁边 `files/`。读不到的子目录标 `不可访问`，没有子目录标 `无子目录`。**根目录读取失败** → `目录列表不可用` 提示 + `请手动输入路径（例如 files/docs/**）；浏览不可用不影响保存。`，底部按钮文案由 `取消` 变成 `关闭` | 已转写 | 为过 lint，`switch` 最后一个分支的 `return` 改成 `break`，行为不变 |
| H/directory-picker-dialog.tsx（纯函数与类型） | H/directory-picker-dialog.ts | `ROOT`、`DirNode`、`DirMap`、`PickerRow`、`pickerRows`（把已加载的目录树摊平成可见行）、`dirRulePath`（目录相对路径 → 规则路径） | 已转写 |  |

### 团队选择与独立编辑弹窗

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| H/team-access-field.tsx（`TeamAccessField`） | H/team-access-field.vue | 团队多选（`MemberPicker`），占位 `选择团队添加…`；选中 → chip 并从候选里去掉；移除 chip → 回到候选；变化时发出 `change(next)`。候选为空时的文案：团队列表失败 → `团队列表不可用，暂不能新增团队`；加载中 → `团队列表加载中…`；确实没有团队 → `暂无可选团队（先在团队页创建）`；全选完 → `已选全部可访问团队`。**已选团队不在列表里**（且列表已正常加载）→ 提示 `以下团队不存在或不可用：…（保留不会自动清除；保存会被服务端拒绝，请先移除）` + 按钮「移除不可用团队」→ 一次移除全部悬空项。团队列表失败、或加载中但已有候选时，上方显示团队来源提示 | 已转写 | `trigger-id`、`trigger-label`（默认 `可访问团队`）、`disabled`（默认 `false`）与源一致 |
| H/team-access-field.tsx（`TeamSourceNotice`） | H/team-access-field-notice.vue | 失败 → 提示 `团队列表加载失败[：<msg>]；已有团队保留不动，暂不能新增或校验团队。`，**只有传了 `source.onRetry` 才出重试按钮**（文案取 `retryLabel`，默认 `重试加载团队`）；加载中 → `团队列表加载中…`；其余不渲染 | 已转写 | 拆文件 |
| H/team-access-field.tsx（类型与纯函数） | H/team-access-field.ts | `TeamCandidateSource`、`uniqueTeamNames`（去重并保持顺序） | 已转写 |  |
| H/human-edit-dialog.tsx（`HumanEditDialog`） | H/human-edit-dialog.vue | 标题 `编辑 Human - <name>`；换人时草稿重新取自该人员。字段：显示名称、邮箱、权限等级（带 `权限等级说明` 提示）、可访问团队（`TeamAccessField`，`trigger-id="human-edit-teams"`）、可访问 Workers（`MemberPicker`；选了不存在的 Worker → `以下 Workers 不存在：…（服务端拒绝悬空引用，请核对后再保存）`）、备注。**保存**按钮禁用条件：没有改动 / 选了不存在的团队或 Worker / 提交中。点击 → `submit(payload)`，payload 只含改动过的字段 | 已转写 | 页面没有用到这个组件（原版如此；编辑入口已改成抽屉） |
| H/human-edit-dialog.tsx（纯函数与类型） | H/human-edit-dialog.ts | `parseNameList`（逗号分隔 → 去空白去空项的数组）、`HumanEditDraft`、`buildHumanUpdatePayload`（草稿与原记录比对，只输出改动字段） | 已转写 |  |

## 各组件用法差异

| 组件 | React 写法 | Vue 写法 |
| --- | --- | --- |
| `HumansSection` | `<HumansSection />`（具名导出） | `<HumansSection />`（`humans-section.vue` 默认导出） |
| `HumanTable` | `humans` `onView` `onEdit` `onDelete` | `:humans` `@view="(human) => …"` `@edit="(human) => …"` `@delete="(name) => …"` |
| `HumanCard` | `human` `index` `onView` `onEdit` `onDelete` | `:human` `:index` `@view` `@edit` `@delete` |
| `PhaseDistribution` | `stats` | `human-phase-distribution.vue`，`:stats` |
| `HumanCreateDialog` | `open` `onOpenChange` `value` `onChange` `isPending` `teamSource` `onSubmit` | `v-model:open` `v-model:value` `:is-pending` `:team-source` `@submit` |
| `HumanDeleteDialog` | `open` `humanName` `isPending` `onOpenChange` `onConfirm` | `:open` `:human-name` `:is-pending` `@update:open` `@confirm` |
| `HumanDetailDialog` | `human` `onOpenChange` | `:human` `@update:open` |
| `HumanEditDialog` | `human` `teams` `workers` `teamSource?` `isPending` `onOpenChange` `onSubmit` | `:human` `:teams` `:workers` `:team-source` `:is-pending` `@update:open` `@submit="(payload) => …"` |
| `HumanDrawer` | `human` `teams` `workers` `teamsLoading?` `teamsError?` `teamsErrorMessage?` `onRetryTeams?` `userLevel` `onOpenChange` `onDeleted?` | 同名 props（`onRetryTeams` 仍是函数 prop）+ `@update:open` `@deleted` |
| `HumanAccessDialog` | `open` `human` `record` `teamNames` `workerNames` `teamsLoading?` `teamsError?` `teamsErrorMessage?` `onRetryTeams?` `canManage` `onOpenChange` `onSaved` | 同名 props（`onRetryTeams` 仍是函数 prop）+ `@update:open` `@saved` |
| `HumanQuotaDialog` | `open` `humanName` `quota` `canManage` `onOpenChange` `onSaved` | 同名 props + `@update:open` `@saved` |
| `HumanModelAccessDialog` | `open` `humanName` `record` `canManage` `onOpenChange` `onSaved` | 同名 props + `@update:open` `@saved` |
| `HumanWorkspaceAccessDialog` | `open` `humanName` `record` `teamNames` `defaultTeams` `teamsLoading?` `teamsError?` `teamsErrorMessage?` `onRetryTeams?` `canManage` `onOpenChange` `onSaved` | 同名 props（`onRetryTeams` 仍是函数 prop）+ `@update:open` `@saved` |
| `DirectoryPickerDialog` | `open` `humanName` `onOpenChange` `onPick` | `:open` `:human-name` `@update:open` `@pick="(path) => …"` |
| `TeamAccessField` | `selected` `source` `onChange` `disabled?` `triggerId?` `triggerLabel?` | `:selected` `:source` `@change="(next) => …"` `:disabled` `trigger-id` `trigger-label` |
| `TeamSourceNotice` | `source` `retryLabel?` | `team-access-field-notice.vue`，`:source` `retry-label` |
| `HumanFilesPanel` | `humanName` `active` | `:human-name` `:active` |
| `HumanSyncPanel` | `humanName` | `:human-name` |

## 已知偏差汇总

第 1 条是本次转写带来的偏差；第 2–11 条是**原版就有、按原样保留**的行为，列在这里是为了验收时不被当成转写错误。

1. `HumanCard`：framer-motion `layout` 的重排动画没有做；入场动画用 CSS keyframes 实现，数值相同。该组件页面未使用。
2. 创建弹窗的 Workers 输入框每次按键都按逗号拆分再拼回，末尾逗号 / 空格会被吃掉（读代码得出，未逐键实测）。
3. 访问弹窗只读时 Workers 选择器没有禁用（保存按钮禁用）。
4. 详情弹窗的权限摘要把记录的 `permissionLevel` 当成会话级别查表，显示的角色与记录不符。
5. 抽屉的配额卡对非管理员不禁用；点开后弹窗只读。
6. 模型授权弹窗的非 403 错误没有 `保存失败：` 前缀。
7. 页面的「创建用户」按钮不按级别禁用；创建弹窗没有客户端名称格式校验。
8. 导出 JSON 时 `<a>` 未挂进文档就点击。
9. 会话 `userLevel < 3` 时 `useHumans` 不启用，页面不发列表请求，显示空态 `暂无用户`、标题 `用户`（没有 ` · N`）。原版靠容器页的 `minLevel: 3` 让这类用户根本进不来。
10. `HumanCard`、`PhaseDistribution`、`HumanEditDialog`、`computePhaseStats`、`buildHumanUpdatePayload` 页面没有用到，仍按源转写。
11. `HumanDrawer` 会发 `deleted`，页面没有接。

另有三处为过 lint 做的等价改写（`directory-picker-dialog.vue` 的 `break`、`human-sync-panel.vue` 的 await 拆句、测试里的请求体类型标注），行为不变。

## 测试对照

源里 12 个测试文件全部转写，用例数与断言意图逐条对应；另新增 1 个文件覆盖"保存后实际生效"与"只读"两项验收重点。

| 测试文件 | 用例数 | 来源 |
| --- | --- | --- |
| S/humans-section.test.ts | 5 | 源 5 条 |
| H/directory-picker-dialog.test.ts | 7 | 源 7 条 |
| H/human-access-dialog.test.ts | 6 | 源 6 条 |
| H/human-create-dialog.test.ts | 7 | 源 7 条 |
| H/human-detail-dialog.test.ts | 2 | 源 2 条 |
| H/human-drawer.test.ts | 4 | 源 4 条 |
| H/human-edit-dialog.test.ts | 16 | 源 16 条 |
| H/human-files-panel.test.ts | 5 | 源 5 条 |
| H/human-model-access-dialog.test.ts | 8 | 源 8 条 |
| H/human-selectors.test.ts | 12 | 源 12 条 |
| H/human-sync-panel.test.ts | 3 | 源 3 条 |
| H/human-workspace-access-dialog.test.ts | 4 | 源 4 条 |
| S/humans-section.save.test.ts | 13 | 新增（见下） |
| 合计 | 13 个文件 / 92 条 | 全部通过 |

`humans-section.save.test.ts` 用一个带状态的假服务端（`vi.stubGlobal('fetch', …)`）加真实 hooks 与真实 UI 包装，从页面入口挂载：

- 保存后实际生效（8 条）：访问与权限；配额（含清除配额 → 无限制）；配额非法输入不发请求；模型授权（读-改-写只替换 `modelAccess`）；工作区访问（回读核对通过后关闭）；创建用户；列表删除；抽屉删除。每条都断言三件事：发出的请求体、卡片 / 表格跟随重新读取的结果、再次打开弹窗看到新值。
- 只读 / 非管理员门控（5 条）：会话级别 < 3 不请求列表；抽屉 `userLevel < 3` 只读提示 + 三卡与删除禁用；配额卡仍可点开但弹窗只读；模型授权弹窗 `canManage=false`；工作区访问弹窗 `canManage=false`。

与源测试的写法差异（断言意图不变）：

- 源测试把部分 UI 组件 mock 成原生元素；这里用真实 UI 包装，查找方式相应改成按 `aria-label` / `role` / 文本。
- `use-model-selection` 在抽屉与页面测试里 mock 成空 ref。
- `useTeams` 的 mock 多返回 `error`、`refetch` 两个 ref，因为 Vue 页面解构了它们。

## 需要主控或其他任务配合

- **资源容器页**（`resources-section`，尚未转写）：导入本页请写 `import('./humans-section.vue')` 取默认导出；并保留 `{ id: 'humans', minLevel: 3 }` 的过滤。现在 L1 / L2 账号访问 `/agentteams/console/resources/humans` 时，外壳把它解析到 `resources` 容器并显示占位「该页面尚未转写」，本页不会被挂载、也不发 `/api/agentteams/humans` 请求——这一结果依赖外壳的 `minLevel` / `mergedInto` 逻辑，不是本页自己拦的。
- **外壳**：哈希形式的旧地址 `/agentteams/#console/resources/humans` 到不了本页，三种角色都落在 `/agentteams/workbench/space#console/resources/humans`（「助手」占位），控制台有 Vue Router 警告 `The selector "#console/resources/humans" is invalid`。如果需要兼容旧的哈希深链，要在外壳处理。
- **模拟服务**（本任务未改）：
  - README 里资源域写的是「尚未实现」，实际 humans 相关接口都已可用（跑完全部流程后 `/__mock/unimplemented` 计数为 0），README 需要更新。
  - Human 记录的 `permissionLevel` 与登录会话的级别没有联动：管理员把账号 `l2` 的记录改成 L1 后，用 `l2` 重新登录，会话级别仍是 2。所以"被改账号的权限真的变了"只能验证到记录回读这一层，验证不到会话层。
  - 非管理员 GET `/humans/<name>/` 能拿到 `initialPassword`（README 说明这是照搬源服务的行为）。本页对非管理员不可达，不受影响，但请确认是否符合预期。
- **外壳 / 模拟服务的基线控制台输出**（与本页无关，供排查时区分）：`[StorageManager] empty prefix…` 警告、`404 GET /api/dashboard/theme/`、插件激活警告。
- hooks、lib、UI 包装、共享小组件：本任务使用过程中没有发现需要修改的问题。
