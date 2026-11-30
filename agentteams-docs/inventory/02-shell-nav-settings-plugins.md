# 02 · 外壳 / 导航 / 设置 / 主题 / 插件 清单

> 源码：`<源端仓库>`（AgentTeams Dashboard v1.4.1，React 19 / Next.js 16）。
> 下文路径均相对该目录；`文件:行号` 指该提交下的行号。
> 全部结论来自读源码与同目录 `*.test.ts(x)`，**未启动应用运行验证**；凡标「静态推导」的条目尤其需要在联调时复核。
> 标签、id、路径、报错文案均保持原文。

目录：1 启动与全局副作用 · 2 导航 · 3 外壳部件 · 4 设置对话框 · 5 主题 · 6 插件 · 7 共享展示组件 · 8 全局 store · 9 i18n 与文案规范 · 10 移植时容易丢的东西

## 1. 启动与全局副作用

### 1.1 `src/app/layout.tsx`（42 行）

| 项 | 内容 |
|---|---|
| `<html>` | `lang="zh-CN"`，class `{GeistSans.variable} {GeistMono.variable} font-sans`，`suppressHydrationWarning`（L29） |
| metadata（L15-21） | title `AgentTeams Dashboard - AI 集群管理面板`；description `AgentTeams 控制器仪表盘，管理 Workers、Teams、Managers 和基础设施`；icon `/agentteams-logo.svg` |
| `<head>` 内联脚本（L13、L32） | `buildThemeInitScript(THEME_STORAGE_KEY)`：首帧前按 localStorage 设主题，防闪烁（见 5.6） |
| `<body className="antialiased">` | 先挂 `<ClientAuthInstaller />`（L37），再 children |

`ClientAuthInstaller`（`src/components/client-auth-installer.tsx`，16 行）只做一件事：`useEffect(() => installClientAuthFetch(), [])`。

**`src/lib/client-auth-fetch.ts`（273 行）—— 全局 `window.fetch` 补丁**（只装一次；stateful 模式下不起作用）：

| 行为 | 细节 |
|---|---|
| 自动加鉴权头 | 同源、路径以 `/api/agentteams/` 或 `/api/auth/` 开头、且调用方没带 `Authorization` 的请求，补 `Authorization: Bearer <token>`（token 取 `at_cfg.controller_token`，否则 Matrix 已登录时的 `accessToken`）和 `x-agentteams-homeserver: <matrix homeserver>` |
| 401 回弹 | `/api/agentteams/*` 的已鉴权请求返回 401 时：`sessionStorage['at_auth_bounce_at']` 防抖（`AUTH_BOUNCE_WINDOW_MS = 10_000`）→ 探测 `GET /api/auth/session`（有效则不动；无效则清理；无法判断时看响应体是否含 `unauthorized` / `session` / `at_dash_sess` / `not authenticated` / `invalid session`）→ 确认会话已死：`POST /api/auth/logout/`、`useMatrixStore.logout()`、`window.location.replace('/?reason=unauthorized&from=data401')` |

移植对应：axios/请求拦截器里加头 + 401 处理；注意原实现是「先探测会话再踢出」，不是见 401 就跳登录。鉴权细节以 `01-auth-permission-request.md` 为准。

### 1.2 `src/app/page.tsx`（265 行）—— 入口门禁状态机

状态：`auth`（`loading` / `authenticated{username}` / `unauthenticated` / `unreachable`）、`setup`、`preSetup`（`loading` / `required` / `complete`）、`forceSetup`、`staticReason`（`'unauthorized'` / `'invalid'` / null）、`staticDetail`、`dataPlaneRejected`、`authMode`（`'stateful'` / `'stateless'` / null）、`defaultHomeservers`。

| 步骤 | stateless 模式 | stateful 模式 |
|---|---|---|
| 1 | `GET /api/agentteams/mode`（失败按 stateful、preSetup complete、未登录处理）；`defaultHomeservers` 取自 mode 返回 | 同左 |
| 2 | `GET /api/auth/session` | `GET /api/auth/session` |
| 已登录 | `setUserLevel(data.level ?? 1)`、`setSessionUser` → `GET /api/agentteams/setup/status/`（`setupRequired`；出错当作已完成） | `setUserLevel(data.level ?? 3)` |
| 未登录 | `reason === 'unreachable'` → 不可达卡片；否则 `data.reason === 'invalid'` → `staticReason='invalid'`；URL `?reason=unauthorized` → `'unauthorized'`；`staticDetail = data.detail`；`dataPlaneRejected` = URL 带 `from=data401` | URL `?setup=1` → `forceSetup`；`?reason=unauthorized&from=data401` → `dataPlaneRejected`；再 `GET /api/agentteams/setup/backends`，`required = forceSetup \|\| configured === false` |

渲染分支（每个分支都包 `ThemeProvider` 并带 `<Toaster position="top-right" richColors />`，L206/229/241/250/262）：

| 条件 | 渲染 |
|---|---|
| `auth === 'unreachable'` | 卡片「后端不可达」+「无法连接 Controller 以校验当前凭据。若你的登录凭据仍然有效，恢复后端连接后重试即可，无需重新登录。」+ 按钮「重试」（整页 reload） |
| loading | `null`（空白，无骨架） |
| 未登录 + stateless | `<StatelessLoginPage onLoginSuccess reason detail defaultHomeservers fromData401>` |
| 未登录 + stateful | `preSetup === 'required'` → `<BackendSetupPage onDone reconfigure={forceSetup}>`；否则 `<LoginPage onLoginSuccess dataPlaneRejected>` |
| 已登录且 setup required | `<SetupWizard onComplete={reload}>` |
| 其余 | `<ThemeProvider><QueryProvider><SearchProvider><AgentTeamsDashboard/></SearchProvider></QueryProvider><Toaster/></ThemeProvider>` |

`handleLoginSuccess = () => window.location.reload()`（登录成功靠整页刷新重新走门禁）。

Provider 说明：

| Provider | 文件 | 内容 |
|---|---|---|
| `ThemeProvider` | `src/components/theme/theme-provider.tsx` | 见第 5 节 |
| `QueryProvider` | `src/lib/query-provider.tsx` | TanStack Query 默认：`staleTime: 10000`、`retry: 1`、`refetchOnWindowFocus: false` |
| `SearchProvider` | `src/lib/search-context.tsx` | 只有 `searchQuery` / `setSearchQuery`，header 搜索框与命令面板共用 |
| `Toaster` | `ui/sonner.tsx` | 右上角、`richColors`，深浅跟随主题 |

### 1.3 `agent-teams-dashboard.tsx`（507 行）—— 外壳主体

**布局（L369-506）**

```
TooltipProvider delayDuration={300}
└ div.workspace  h-dvh overflow-hidden flex flex-col bg-background
  ├ Sidebar（桌面） / MobileSidebar（抽屉） / MobileQuickBar（底部，onSearch 聚焦 header 搜索框）
  └ 右侧列
    ├ DashboardHeader
    ├ ConnectionBanner
    ├ PendingBanner
    ├ 面包屑：Home 图标 > AgentTeams > [activeMenu.label，与 activeLabel 不同才显示] > activeLabel   （chat / my-teams 不显示）
    ├ chat / my-teams：<ChatSection key={activeSection} view={'my-teams' ? 'teams' : 'assistants'} /> 占满高度，无 <main>、无内边距、无页脚
    ├ 其余：<main class="flex-1 overflow-y-auto custom-scrollbar p-5 md:px-6 md:pb-6 md:pt-3">
    │        AnimatePresence mode="wait" → motion.div key={activeSection} max-w-[1440px]（opacity + y 8→0，0.2s）
    │        SectionErrorBoundary sectionName={activeLabel} → Suspense fallback=<SectionSkeleton/> → 当前 section
    │        插件 section → <PluginRouteView sectionId={activeSection} />（L475）
    └ DashboardFooter（chat / my-teams 不显示）
  SettingsDialog（全局挂载，由 store 的 settingsOpen 控制）
```

移动端主体留底部空间 `pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0`。

`workspace.module.css`（42 行）对外壳内所有基础件做了统一收敛，移植时这些视觉规则要在主题层重做：`.workspace { isolation: isolate }`；`[data-slot='card']` 边框 `var(--border)`、圆角 `calc(var(--radius) - 2px)`、无阴影；`[data-slot='tabs-list']` 底色 `color-mix(in srgb, var(--muted) 65%, transparent)`、圆角 `calc(var(--radius) - 4px)`；`[data-slot='tabs-trigger']` 圆角 `calc(var(--radius) - 6px)`；`table th` 底色 `color-mix(in srgb, var(--muted) 35%, transparent)`、字重 500；`table td, th` 上下内边距 12px；`[data-slot='input']`、`[data-slot='select-trigger']` 圆角 `calc(var(--radius) - 4px)`、无阴影；`[data-slot='button']` 无阴影；`svg.lucide { stroke-width: 1.65 }`。

**外壳本地状态（L175-184）**：`sidebarCollapsed`（不持久化，刷新即展开）、`mobileMenuOpen`、`isRefreshingAll`、`searchInputRef`、`lastRefreshTime`。

**外壳里的派生逻辑**

| 逻辑 | 行 | 规则 |
|---|---|---|
| section 守卫 | L188-216 | 等 `modeLoading` 结束；插件 section 等 `pluginsReady`，路由不存在 → `'overview'`；被部署模式隐藏 → `'overview'`；`minLevel > userLevel` → `'resources'`；被 `taskBoardVisible` 隐藏的 section **仍可通过链接进入** |
| 当前组件 | L269-272 | `activeItem.minLevel > userLevel` → `ResourcesSection`；否则 `sectionMap[activeSection] \|\| OverviewSection` |
| `activeLabel` | 同上 | 插件：`contribution.title ?? '插件页面'`；否则 `activeItem?.label \|\| '总览'` |
| section 变更事件 | L219-221 | 每次切换 `pluginEventBus.emit('host:section-changed', { sectionId })` |
| `agentRooms`（传给 `Sidebar` / `MobileSidebar` → `WorkspaceNavigation`，用于「助手」点击恢复当前房间；L292 用它算未读房间数） | L144 | `withLeaderAccess(buildRooms([], teams, managers), joinedRooms, state)`，只留 `access === 'joined'`；leader 房间要求「团队有 admin 时 `admin.name === sessionUser`，否则 `userLevel >= 3`」；operations 房间要求 `userLevel >= 3` |
| `countMap`（导航徽标） | L302-308 | `'team-agents'`: teamCount + workerCount；`managers`: managerCount；`chat`: unreadRoomCount；`'my-teams'`: teamChatCount（+ 邀请数）；`'my-workbench'`: `usePendingTally().total` |
| `sectionsWithNotifications`（导航红点） | L310-325 | 取最近 5 分钟未读通知，按标题/内容关键字归属：`worker` / `团队` / `team` → `'team-agents'`；`manager` → `'managers'`；`matrix` / `聊天` / `chat` → `'chat'` |
| 延迟颜色 | L327-332 | `<100ms` 绿、`<300ms` 琥珀、其余红；null 显示 `--` |
| `lastRefreshText` | L334-341 | `<5s`「刚刚」、`<60s`「N秒前」、`<1h`「N分钟前」、否则 `HH:mm`（zh-CN） |
| `handleRefreshAll` | L348-367 | `queryClient.invalidateQueries`，谓词：queryKey 首项以 `agentteams-` 或 `matrix-` 开头 |

**全局键盘（L223-267）**

| 按键 | 行为 |
|---|---|
| Ctrl/Cmd + 1..4 | 跳 `workspaceMenus[index].id`，即 `chat` / `my-teams` / `my-workbench` / `models`，并关闭移动菜单 |
| 焦点在 `[data-nav-section]` 上按 Enter | 触发点击 |
| 同上按 ↓ / ↑ | 在最近 `aside` 内的 `[data-nav-section]`（跳过 `[hidden]`）之间移动焦点 |
| Ctrl/Cmd + K、Esc | 聚焦 / 离开 header 搜索框，见 3.2、3.3 |

### 1.4 外壳级全局 hook 与轮询

全部在 `AgentTeamsDashboard` 顶层调用（L108-148、L300），**与当前显示哪个 section 无关，始终运行**。移植成「每页一个路由」后，这些必须放进布局级组件或全局 store，不能跟着某个页面走。

| Hook | 机制 / queryKey | 端点 | 间隔 | 作用 |
|---|---|---|---|---|
| `useActiveSection()` | hash + store | — | — | 当前 section，见 2.4 |
| `useAgentTeamsStatus()` | `['agentteams-health']` | `agentteamsApi.checkHealth(controllerUrl)` | 15 s | **返回值被丢弃**（`agent-teams-dashboard.tsx:133`），全仓库没有别处读这个 query，也不写 store；效果只是每 15 s 打一次健康检查（静态推导，未运行验证）。界面上的连接状态与延迟来自下一行的 store |
| store `checkConnection()` + 自动重连 | 模块级定时器 | `/api/agentteams/healthz/` | 挂载时一次；断开期间每 `reconnectInterval` 秒 | 见 8.1 |
| `useVersion()` | `['agentteams-version']` | `getVersion()` | 300 s | Controller 版本 |
| `useWorkers()` | `['agentteams-workers']` | `listWorkerSummaries()` | 15 s | 计数、命令面板、phase 监视 |
| `useTeams()` | `['agentteams-teams']` | `listTeams()` | 15 s | 同上 |
| `useManagers()` | `['agentteams-managers']`，仅 L3 启用 | `listManagers()` | 15 s | 计数、agentRooms |
| `useHumans()` | `['agentteams-humans']`，仅 L3 启用 | `listHumans()` | 15 s | 计数 |
| `useDeploymentMode()` | `['agentteams-mode']` + `useVersion` + `useClusterStatus`（`['agentteams-cluster-status']`，15 s） | `/api/agentteams/mode`（一次） | — | 部署模式，优先级：环境变量 > controller `kubeMode` > 文件系统兜底；驱动导航的 `modes` 过滤 |
| `useChatRoomAccess()` | `['chat-room-access', homeserver, userId, syncGeneration]` | `matrixApi.getJoinedRooms` | 15 s | 已加入房间集合 |
| `useGlobalMatrixSync()` | 长轮询循环 | `matrixApi.sync`（timeout 25000，L347）、`getJoinedRooms`、前 10 个房间 `getRoomMessages(dir b, limit 30)`、`getRoomState`（并发 6） | 挂载 500 ms 后启动（L466）；成功后 1 s 再轮；失败退避 ×2 封顶 5 s（L452） | 见下 |
| `usePhaseWatcher()` | 监视 workers / teams 查询缓存 | — | — | 产生通知，见下 |
| `usePendingTally()` | 读 HITL / 邀请 / 房间元数据 store | — | — | 「等我」统一口径：待干预 / 待审批 / Matrix 邀请 / @我的房间；驱动导航徽标、`PendingBanner`、底部快捷栏 |
| `usePluginSystem()` | `useEffect` 一次 `pluginManager.init()` | `/api/dashboard/plugins` + 各清单 URL | 仅开发环境 3 s 热重载轮询 | 见第 6 节 |
| `useSearch()` | context | — | — | 搜索词 |

**`useGlobalMatrixSync` 细节**：仅在 Matrix `isLoggedIn && homeserver && accessToken` 时运行，由 `syncGeneration` 防重入。`SYNC_FILTER`（L135）：`{presence:{types:[]}, account_data:{types:['m.fully_read']}, room:{ephemeral:{types:['m.typing','m.receipt']}, timeline:{lazy_load_members:true}, state:{lazy_load_members:true}}}`。写入：`useTypingStore`、`useReceiptStore`、`useRoomMetaStore`、`useTaskStore.upsertTask`（事件类型 `agentteams.workflow`）、`ingestHitlTimelineEvents`、`useInviteStore`；把新消息并入 `['matrix-messages', rid]` 缓存；失效 `['matrix-state', rid]`、`['matrix-thread', rid]`、`['chat-room-access']`、`agentteams-teams` / `agentteams-workers` / `agentteams-humans`；卸载时 `clearConfirmations()`。

**`usePhaseWatcher` 产生的通知**（`origin: 'system'`，首次渲染不发）：

| 触发 | title | message | type | actionUrl |
|---|---|---|---|---|
| Worker phase 变化 | `Worker "{name}" 状态变更` | `{prev} → {next}` | Failed → error；Running / Ready → info；其余 warning | `#console/resources/workers` |
| Worker 消失 | `Worker "{name}" 已移除` | 「该 Worker 已从集群中删除」 | warning | `#console/resources/workers` |
| 团队 phase 变化 | `团队 "{teamName\|\|name}" 状态变更` | `{prev} → {next}` | Failed → error；Active → info；其余 warning | `#console/resources/teams` |

新出现的 Worker / 团队不发通知；Manager 列表被订阅但不产生通知（`src/hooks/use-phase-watcher.ts`，122 行）。

**其它通知生产者**（写入同一个 `useNotificationStore`，header 铃铛里可见）：

| 来源 | 内容 |
|---|---|
| `src/hooks/use-agentteams-mutations.ts`（56 处 `addNotification`） | 每个增删改 mutation 的成功 / 失败各一条，如「Worker 创建成功」/「Worker 创建失败」、「Worker 已唤醒」、「Worker 已休眠」、「Worker 就绪请求已发送」、「团队创建成功」、「团队已删除」、「用户创建成功」、「用户已删除」…；`origin` 默认 `'user'`。完整列表属于资源页清单范围 |
| `sections/chat/intervention-card.tsx:194` | 干预超时：type warning，title「干预请求已超时」，message「「{问题}」在 {时长}内未获答复，任务保持阻塞，请管理员关注。」，`origin: 'system'`，带当前 `roomId`（点击回到房间） |

**不在外壳层、但容易误以为是全局的 hook**

| Hook | 实际使用处 | 端点 / 间隔 |
|---|---|---|
| `useUpdateCheck`（`src/hooks/use-update-check.ts`） | 只在 `settings/update-tab.tsx`，手动触发、无轮询 | 见 4.9 |
| `useLatestVersions` | `overview-section` | `['dashboard-latest-versions']` → `/api/dashboard/latest-versions`，1 h |
| `useDashboardRuntime` | `overview-section` | `['dashboard-runtime']` → `/api/dashboard/runtime`，60 s |
| `useAssistantTaskFeed` | 只在 header 的 `GlobalWorkStatus`（见 3.5）；header 仅在已连接时渲染它，所以效果上是「连接后常驻」 | `useProjects` + `['agentteams-project-workflow', team_id ?? 'any', project_id]` → `getProjectWorkflow(id, {includeTasks:true, teamId})`，15 s，完成后停 |

**其它启动期事实**

- `src/middleware.ts`：`PUBLIC_PATHS` = `/api/agentteams/setup/ensure-ai`、`/setup/backends`、`/mode`、`/healthz`；旧路径 `/dashboard` 重定向；注入头 `x-agentteams-user`、`x-agentteams-user-level`；matcher 覆盖 `/api/agentteams/*`，**不覆盖 `/api/dashboard/*`**（后者各路由自行鉴权，其中 `/api/dashboard/theme` 无鉴权）。
- 浏览器存储键一览：localStorage `agentteams-active-section`、`agentteams-store`、`agentteams-notifications`、`agentteams-hitl-inbox`、`matrix-store`、`at_cfg`、`agentteams-theme`、`agentteams-plugins`、`agentteams-plugin-state:<pluginId>`；sessionStorage `at_auth_bounce_at`、`agentteams-chunk-heal`。

## 2. 导航

先说结论：源码里有**两套**导航数据。`nav-items.ts` 的「区域 → 分组 → 条目」是数据模型（决定可见性、hash、标签）；真正渲染在侧边栏上的是 `workspace-navigation.tsx` 的 5 个一级菜单，它只借用 `navItems` 做子项。`use-nav-sections.ts`（按区域/分组或「经典导航」分组输出）**没有任何非测试引用，是死代码**。

### 2.1 `nav-items.ts`（203 行）—— 条目数据

`STORAGE_KEY = 'agentteams-active-section'`。类型：`NavGroup = mine | space | task-center | loop | resources | governance | system | footer`；`LegacyNavGroup = core | runtime | resource`。

`navAreas`：`workbench`「工作进展」(Hammer)、`console`「管理工具」(Wrench)。
`navGroups`：`mine`「我的」、`space`「协作空间」、`task-center`「任务中心」、`loop`「循环」（以上属 workbench）；`resources`「资源」、`governance`「治理」、`system`「系统」（属 console）。
`legacyNavGroups`（经典导航分组）：`core`「基础」、`runtime`「运行时」、`resource`「资源中心」。

`navItems`（L76-122），共 19 项：

| id | label | icon | area / group | legacyGroup | 可见性 | 规范 hash（`SECTION_TO_HASH`） | 组件（`sectionMap`） |
|---|---|---|---|---|---|---|---|
| `my-workbench` | 待你处理 | Inbox | workbench / mine | — | — | `workbench/me` | `MyWorkbenchSection` |
| `chat` | 助手 | MessageSquare | workbench / space | core | — | `workbench/space` | `ChatSection`（view `assistants`） |
| `my-teams` | 我的团队 | Users | workbench / space | core | — | `workbench/teams` | `ChatSection`（view `teams`） |
| `tasks` | 任务看板 | ListTodo | workbench / task-center | runtime | `hiddenByFlag: 'taskBoard'` | `workbench/tasks` | `TasksSection` |
| `artifacts` | 产物 | ArtifactsBoxIcon | workbench / task-center | runtime | `hiddenByFlag: 'taskBoard'` | `workbench/tasks/artifacts` | `ArtifactsSection` |
| `coding-runs` | 编码执行 | SquareTerminal | workbench / task-center | runtime | — | `workbench/tasks/coding-runs` | `CodingRunsSection` |
| `loops` | 自动化 | RefreshCcw | workbench / loop | — | — | `workbench/loop` | `LoopsSection` |
| `resources` | 成员与团队 | Users | console / resources | — | — | `console/resources` | `ResourcesSection`（容器，见 2.6） |
| `team-agents` | 团队与Agent | Users | console / resources | runtime | — | `console/resources/team-agents` | `TeamAgentsSection` |
| `managers` | Managers | Crown | console / resources | runtime | `minLevel: 3`，`mergedInto: 'resources'` | `console/resources/managers` | `ManagersSection` |
| `humans` | Humans（侧边栏显示为「用户」） | UserCheck | console / resources | runtime | `minLevel: 3`，`mergedInto: 'resources'` | `console/resources/humans` | `HumansSection` |
| `skills` | 技能 | Sparkles | console / resources | resource | — | `console/resources/skills` | `ResourceCenterSection`（见 2.6） |
| `models` | 模型 | Brain | console / resources | resource | — | `console/resources/models` | `ModelsSection` |
| `tools` | 工具 | Wrench | console / resources | resource | — | `console/resources/tools` | `McpServersSection` |
| `knowledge` | 知识库 | KnowledgeBookIcon | console / resources | resource | — | `console/resources/knowledge` | `KnowledgeSection` |
| `files` | 文件 | FolderOpen | console / resources | resource | `minLevel: 2` | **无映射**（见 2.5） | `FilesSection` |
| `audit` | 审计 | ScrollText | console / governance | resource | — | `console/governance/audit` | `AuditSection` |
| `tracing` | Tracing | Activity | console / governance | resource | `minLevel: 1` | `console/governance/tracing` | `TracingSection` |
| `overview` | 总览 | LayoutDashboard | console / system | core | — | `console/system/overview` | `OverviewSection` |

可见性规则 `isNavItemVisible(item, mode, taskBoardVisible?, userLevel?)`（L148-166）：

| 规则 | 说明 |
|---|---|
| `minLevel` | `userLevel ?? 3`，即等级未知时全部可见（fail-open，由服务端兜底）。等级数值含义见 `01-auth-permission-request.md`；`nav-items.test.ts` 把 `userLevel = 3` 称作「L1 users」、`userLevel = 2` 称作「L2 users」 |
| `hiddenByFlag: 'taskBoard'` | `taskBoardVisible === false` 时隐藏（未传参时读 store 实时值）。隐藏的只是菜单项，链接仍可进 |
| `modes` | 字段存在但**当前没有任何条目使用** |
| `mergedInto` | 仅数据标注（managers / humans 归并进「成员与团队」），不影响可见性判定 |

`createActions`（L182-187，「创建」菜单数据）：

| id | label | icon | 目标 | 限制 |
|---|---|---|---|---|
| `create-worker` | 创建 Worker | Bot | section `team-agents`，hash `#console/resources/team-agents?tab=agents` | — |
| `create-team` | 创建团队 | Users | hash `#console/resources/team-agents?tab=teams` | — |
| `create-human` | 创建 Human | UserCheck | section `humans` | `minLevel: 3` |
| `open-chat` | 打开协作空间 | MessageSquare | section `chat` | — |

`isCreateActionVisible` 规则同上。

### 2.2 `workspace-navigation.tsx`（102 行）—— 实际渲染的侧边栏菜单

`workspaceMenus`（L12-18）：

| 一级菜单 id | label | icon | 类型 | 包含的 section（`workspaceMenuFor` 归属） | 实际显示的子项（按序） |
|---|---|---|---|---|---|
| `chat` | 助手 | Bot | 直达链接 | `chat` | — |
| `my-teams` | 我的团队 | Users | 直达链接 | `my-teams` | — |
| `my-workbench` | 工作台 | Hammer | 可折叠分组 | `my-workbench`、`tasks`、`artifacts`、`coding-runs`、`loops`、`tracing` | 待你处理、任务看板\*、产物\*、编码执行、自动化、Tracing |
| `models` | 资产中心 | Library | 可折叠分组 | `models`、`tools`、`skills`、`knowledge`、`files` | 模型、工具、技能、知识库、文件（需 level ≥ 2） |
| `resources` | 成员与团队 | Users | 可折叠分组 | `resources`、`team-agents`、`humans`、`managers` | 团队与Agent、用户（level 3）、Managers（level 3） |

\* 受 `taskBoardVisible` 控制。

行为细节：

| 点 | 说明 |
|---|---|
| 容器 | `<nav aria-label="主要功能">`；子列表 `role="group"`，aria-label `{菜单 label}分类` |
| 分组 | 按钮带 `aria-expanded` / `aria-controls`；包含当前 section 的分组自动展开；侧边栏折叠态点击分组先 `onExpandSidebar`（展开图标栏），不直接跳第一页（测试：expands the icon rail before exposing a group rather than navigating to its first page） |
| 子项过滤 | 排除 id `chat`、`my-teams`、`resources`，再过 `isNavItemVisible`；`humans` 的显示名改为「用户」 |
| 「助手」点击 | 若 `useRoomMetaStore.activeRoomId` 可打开，则经 `openChatRoom` 回到该房间；否则交给 `ChatSection` 自己恢复选择（测试：leaves the remembered selection to ChatSection instead of forcing a default DM） |
| 徽标 | 数字来自 `countMap`，封顶 `99+`；红点 `aria-label="有新动态"`（来自 `sectionsWithNotifications`） |
| 标记属性 | `data-nav-section`、`data-nav-group`、当前项 `aria-current="page"` |

**不在侧边栏上的 section**

| section | 怎么进 |
|---|---|
| `overview`「总览」 | 设置 → 管理（见 4.2）；section 守卫的兜底跳转；hash `#console/system/overview` |
| `audit`「审计」 | 设置 → 管理；hash `#console/governance/audit` |
| `resources` 容器 | 只能经 hash `#console/resources[/<tab>]`，或等级不足时的兜底 |
| 插件页 `plugin-route:*` | 设置 → 管理 里的插件菜单组、设置 → 插件 画廊的「打开」、总览页小部件按钮、直接写 hash |
| `sectionMap` 里的 `workers` / `teams` 键 | 不是 `navItems` 的 id，`isKnownSection` 不认，**实际不可达**（对应 hash 会被解析成 `team-agents`） |

`workspace-section-nav`：没有这个组件文件，只有 `workspace-section-nav.test.tsx`，测的就是 `WorkspaceNavigation`（断言资产中心顺序 ['模型','工具','技能','知识库','文件']、工作台顺序 ['待你处理','任务看板','产物','编码执行','自动化','Tracing']、`taskBoardVisible=false` 时隐藏 任务看板 / 产物）。

### 2.3 经典导航开关

`agentteams-store` 里有 `classicNavigation` / `setClassicNavigation` 并且持久化；`use-nav-sections.ts` 的 `useNavSections(mode, taskBoardVisible, userLevel, classicNavigation)` 会按它在「区域/分组」与 `legacyNavGroups` 之间切换。但是：**没有任何 UI 能切换它，`useNavSections` 也没有非测试调用方**。结论：经典导航是遗留功能，不需要移植；`nav-items.test.ts` 里 "keeps a legacy grouping for the classic-navigation switch" 只是在保数据。

### 2.4 `use-active-section.ts`（153 行）与 `section-store.ts`（22 行）

`section-store.ts`：zustand、不持久化，`{ activeSection: 'overview', setActiveSection(sectionId) }`。它存在的理由是让非 React 上下文（插件 `api.dashboard.navigate`、通知跳转、设置对话框）也能切页。

`useActiveSection()` 返回 `{ activeSection, setActiveSection }`：

| 环节 | 行 | 规则 |
|---|---|---|
| `isKnownSection` | L27 | `navItems` 的 id，或合法的插件 section id |
| 初始解析 `resolveInitialSection()` | L39-65 | 解析 URL hash → 命中则 `applyDeepLinks`（chat / my-teams 带房间 id 时 `setPendingChatRoomId(roomId)`）；旧式扁平 hash 用 `history.replaceState` 规范化；**都没命中时默认 `'chat'`** |
| 一次性保护 | L75 | 模块级 `initialResolutionDone`，因为个别 section（如 `TasksSection`）会重复挂这个 hook |
| section → hash | L98-113 | `window.location.hash = '#' + hashForActiveSection(section, 当前 hash)` |
| hash → section | L116-141 | `hashchange` 监听：是自己刚写的回声则忽略；能解析 → `applyDeepLinks` + `setActiveSection`；**解析不了 → section `'chat'`，hash 改写为 `#workbench/space`** |
| 持久化 | L144-150 | 写 `localStorage['agentteams-active-section']`。**只写不读**：测试 "opens the assistant at the product root even after visiting a tool page" 明确要求根地址永远落到助手页 |
| 未映射 id | 测试 | 如 `plugin-route:foo/bar` 原样写成 `#plugin-route:foo/bar` |

### 2.5 `src/lib/nav-hash.ts`（306 行）—— 全部深链形式

常量：`RESOURCE_TABS = ['workers','teams','humans','managers']`；`TEAM_AGENTS_TABS = ['teams','agents']`；`LEGACY_TEAM_AGENTS_TAB`（L57-60）：`workers → agents`、`teams → teams`。

**规范（分层）hash → section**（`resolveLayeredHash`，L238-296；`consoleMap` L270-284）：

| hash 路径 | section | 附带 |
|---|---|---|
| `workbench/me` | `my-workbench` | — |
| `workbench/space` | `chat` | — |
| `workbench/space/<roomId>` | `chat` | `roomId = decodeURIComponent(segments[2])`，解码失败 → 整体无效 |
| `workbench/teams` | `my-teams` | — |
| `workbench/teams/<roomId>` | `my-teams` | 同上 |
| `workbench/tasks` | `tasks` | `?project=<projectRunId>` |
| `workbench/tasks/artifacts` | `artifacts` | — |
| `workbench/tasks/coding-runs` | `coding-runs` | — |
| `workbench/loop` | `loops` | `?loop=<loopId>` |
| 其它 `workbench/*` | 无效（null） | — |
| `console/resources` | `resources` | — |
| `console/resources/team-agents` | `team-agents` | `?tab=teams\|agents` |
| `console/resources/workers` | `team-agents` | 自动补 `tab=agents` |
| `console/resources/teams` | `team-agents` | 自动补 `tab=teams` |
| `console/resources/humans` | `humans` | — |
| `console/resources/managers` | `managers` | — |
| `console/resources/skills` / `models` / `tools` / `knowledge` | 同名 section | — |
| `console/governance/audit` | `audit` | `?entity=<entityType>` |
| `console/governance/tracing` | `tracing` | — |
| `console/system/overview` | `overview` | — |
| 其它 `console/*` | 无效（null） | — |
| `plugin-route:<pluginId>/<routeId>` | 该插件 section（需已登记，否则 null） | — |

**旧式扁平 hash 别名**（`LEGACY_HASH_TO_SECTION`，L68-88）：`overview`、`chat`、`my-teams`、`tasks`、`artifacts`、`coding-runs`、`humans`、`managers`、`skills`、`models`、`tools`、`knowledge`、`audit`、`tracing` → 同名 section；`workers` → `team-agents`（tab=agents）；`teams` → `team-agents`（tab=teams）；`projects` → `tasks`。命中后规范化为分层 hash。

**查询参数**（写在 hash 的 `?` 之后，`currentHashParams()` L157 读取）：

| 参数 | 用在 | 含义 |
|---|---|---|
| `?q=<term>` | `workbench/space/<roomId>`、`workbench/teams/<roomId>` | 房间内消息搜索词 |
| `?project=<projectRunId>` | `workbench/tasks` | 定位项目 |
| `?loop=<loopId>` | `workbench/loop` | 定位循环 |
| `?entity=<entityType>` | `console/governance/audit` | 审计实体类型过滤 |
| `?tab=teams\|agents` | `console/resources/team-agents` | 团队 / Agent 页签 |

**辅助函数**：`isLayeredHash`(L93)；`hashForSection(id)`(L99-101) = `SECTION_TO_HASH[id] ?? id`；`resourceHash(tab)`(L108) → `#console/resources/<tab>`；`teamAgentsHash(tab?)`(L113)；`roomHash(roomId)`(L125) → `#workbench/space/<roomId>`；`tasksHash(projectRunId?)`(L133)；`loopHash(loopId?)`(L139)；`auditHash(entityType?)`(L145)；`needsHashNormalization`(L302)；`resolveHash(hash, isKnownSection)`(L210-236)：空 → null；`plugin-route:` → 已知才有效；分层 → `resolveLayeredHash`；否则查旧表；都不中 → null。

`hashForActiveSection(sectionId, currentHash)`(L178-204) 的保留规则：当前路径等于或位于目标规范路径之下时才保留查询串；`team-agents` 保留来自查询串或旧路径推导的 `?tab=`；`resources` 在第三段属于 `RESOURCE_TABS` 时保留 `console/resources/<tab>`。

**已确认的缺口：`files` 没有 hash 映射**（既不在 `SECTION_TO_HASH`，也不在 `consoleMap`，也不在旧表）。`hashForSection('files') === 'files'`，点击「文件」会写 `#files` 并正常显示（回声被忽略）；但刷新 / 前进后退时 `resolveHash('files')` 返回 null，落回 `chat`，hash 被改写为 `#workbench/space`。无测试覆盖。静态推导，未运行验证。移植时给「文件」页一个正常路由即可，无需复刻此行为。

### 2.6 容器型 section

**`sections/resources-section.tsx`（72 行）—— `ResourcesSection`**

| 点 | 说明 |
|---|---|
| 页签 | `TABS = [{id:'workers'}, {id:'teams'}, {id:'humans', minLevel:3}, {id:'managers', minLevel:3}]`，**没有页签栏 UI**（注释：兼容旧资源容器深链；分类导航统一放在左侧） |
| 取值 | `tabFromHash()`（L27-32）取 hash 第三段（`#console/resources/<tab>`），默认 `workers`；自带 `hashchange` 监听（L45-49）；按 `userLevel` 过滤，不可见页签回落 `workers` |
| 渲染 | 懒加载四选一：`WorkersSection`（`./workers-section`）、`TeamsSection`（`./teams-section`）、`HumansSection`、`ManagersSection`；Suspense 占位「加载资源视图…」（L62） |
| 可达性 | 旧版独立的 `WorkersSection` / `TeamsSection`（不同于 `TeamAgentsSection`）只在这里出现：`#console/resources`（默认 workers）与等级不足兜底时可见。`#console/resources/workers` / `teams` 会被解析成 `team-agents`，所以 `TeamsSection` 只有在 `resources` 已激活且 hash 第三段恰为 `teams` 时才会渲染——静态推导，实际几乎走不到 |

移植建议：`resources` 容器是兼容层，新路由里可直接把 `/console/resources` 重定向到「团队与Agent」；但「等级不足 → 落到 `ResourcesSection`」这条兜底要换成明确的 403 / 重定向策略。旧 `WorkersSection` / `TeamsSection` 是否还要移植，需要对照页面清单决定。

**`sections/resource-center-section.tsx`（26 行）—— `ResourceCenterSection`**：就是 `skills` 页。`SectionHeader title="技能" description="浏览、管理和分配团队可用的技能"`（带刷新）+ `<SkillCenter onRefresh mcpServers>`，`mcpServers` 来自 `useMcpServers()`（`@/hooks/use-agentteams-mcps`）。没有二级页签。

`TeamAgentsSection` 的二级页签（`?tab=teams|agents`）属于页面清单范围，这里只记录它的深链形式。

### 2.7 独立页面（不经过外壳）

| 路由 | 文件 | 性质 | 内容 |
|---|---|---|---|
| `/replay/[id]`（查询参数 `eventId` 高亮某条） | `src/app/replay/[id]/page.tsx`（105 行）+ `replay-timeline.tsx`（98 行） | **异步服务端组件**，直接读磁盘 | `isReplayId(id)` 不合法 →「无效的回放链接。」；读 `<replayDir()>/<id>.json`（`{replayId, createdAt, room, exportedBy?, messages?, files, auditEvents?}`），失败 →「回放不存在或已被清理。」；jsonl 经 `parseReplayJsonl` 解析并按 `origin_server_ts` 排序；审计事件取包内或回退 `listAuditEvents({limit:500})` 后按房间过滤。吸顶页头「会话回放（只读）」「房间 {room} · 导出时间 {…} · 共 N 个原始事件」，徽章「已默认 PII 脱敏」「链接即凭据，请勿外传」；`<ReplayTimeline events auditEvents highlightEventId>`，空态「该回放包中未包含可展示的时间线消息。」，每条消息下「审计追溯：{actor ?? '系统'} ({action}) · {时间}」。入口：`audit-section.tsx` L40/L52（先 `fetch('/api/agentteams/replay/export?room=<roomId>')`，返回 `url: /replay/<id>`） |
| `/tracing-demo` | `src/app/tracing-demo/page.tsx`（16 行） | `force-dynamic`；`process.env.AGENTTEAMS_TRACING_DEMO !== 'true'` 时 `notFound()` | `<QueryProvider><main class="mx-auto max-w-[1600px] p-5 md:p-8">`：「AgentTeams / Observability」、h1「多运行时 Worker 链路追踪」、「本机隔离演示 / fixture 标签表示使用测试模型响应」+ `<TracingSection />`；无外壳、无 `ThemeProvider`。相关：`lib/tracing-access.ts` L13-15（`AGENTTEAMS_TRACING_DEMO` + `AGENTTEAMS_AUTH_DISABLED` + level 3 → `AGENTTEAMS_TRACING_DEMO_SCOPE`） |

移植含义：回放页的数据来自服务端磁盘，纯前端移植需要一个返回回放包 JSON 的接口，页面本身做成无布局（不带侧边栏）的公开路由；`tracing-demo` 是演示开关，可做成同一个 Tracing 页的无布局路由或不移植。

## 3. 外壳部件

### 3.1 侧边栏与移动导航

| 部件 | 文件（行数） | 显示 | 交互 | 数据 |
|---|---|---|---|---|
| `Sidebar` | `sidebar.tsx`（48） | `<aside aria-label="主导航">`，仅 `md` 以上显示；宽 `w-[232px]`，折叠 `w-16`。顶部 logo `/agentteams-logo.svg` +「AgentTeams」+ 副标题 `userLevel >= 3 ? '管理工作区' : '团队工作区'`（L31）；中部 `WorkspaceNavigation`；底部两个按钮 | 「设置」→ `openSettings()`（L38）；「收起导航」/ aria「展开导航」，title「收起左侧导航」/「展开左侧导航」（L41-43）→ 切 `sidebarCollapsed` | props：`agentRooms`、`activeSection`、`countMap`、`sectionsWithNotifications`、`collapsed`、`onNavClick`、`onToggleCollapse`、`mode` |
| `MobileSidebar` | `mobile-sidebar.tsx`（50） | 左侧抽屉 `aria-label="移动导航"`，宽 `w-64`；内容同 `WorkspaceNavigation` +「设置」 | 关闭按钮 aria「关闭导航」；点导航项后关闭 | 同上 + `open`、`onClose` |
| `MobileQuickBar` | `mobile-quick-bar.tsx`（127） | 底部固定栏 `aria-label="快捷导航"`（L96），`md:hidden z-30`；三项：「待处理」(Inbox，徽标 = `usePendingTally().total`，封顶 `99+`，L31)、「助手」(MessageSquare)、「搜索」(Search) | 导航项只写 `window.location.hash = '#' + hashForSection(id)`（L91），靠 hashchange 生效；「搜索」调 `onSearch`（聚焦 header 搜索框）；当前项 `aria-current="page"` | 测试 `header-search.test.tsx`：opens the shared search field from the mobile bar and forwards the query |
| `WorkspaceNavigation` | `workspace-navigation.tsx`（102） | 见 2.2 | 见 2.2 | — |
| `WorkspaceAgentLinks` | `workspace-agent-links.tsx`（41） | 「你的 Agent」列表：operations 房间显示 ShieldCheck +「平台助手」+「平台管理与运维」；其余 Bot + 房间名 +「Team Leader · 团队协作」；空态「可用的助手将在这里显示」；aria `与{label}对话` | 点击 `onNavigate('chat'); openChatRoom(room.id)` | **无任何引用（未使用）**，不需要移植 |
| `NavBetaBadge` / `NavBetaDot` | `nav-beta-badge.tsx`（34） | 「Beta」胶囊 / 角标 | — | **未使用** |

Vben 对应：侧边栏菜单由 Vben 布局按路由 meta 生成。需要额外实现的是：菜单项数字徽标（`99+` 封顶）与红点、按等级与 `taskBoardVisible` 的动态显隐、副标题随等级变化、「助手」点击回到上次房间、底部「设置」入口。

### 3.2 `header.tsx`（320 行）—— 从左到右

| 元素 | 行 | 显示 / 文案 | 交互 | 数据 / 端点 |
|---|---|---|---|---|
| 移动菜单按钮 | L157 | aria「打开导航菜单」 | 打开 `MobileSidebar` | — |
| 搜索框 | L166-173 | placeholder「搜索 Agent、任务和工具…」，aria「搜索工作区」；小屏默认 `sr-only`，被底部「搜索」唤起后显示 | 聚焦即打开命令面板；失焦 200 ms 后关闭（L173）；输入 300 ms 防抖写入 `SearchContext`（L124） | 见 3.3 |
| 命令面板 | L178 | `paletteOpen && results.length > 0` 时渲染 `CommandPalette` | 选中结果：有 `roomId` → `openChatRoom(roomId)`；有 `hash` → `window.location.hash = result.hash`（L189）；否则 `onNavClick(result.section)` | 见 3.3 |
| `GlobalWorkStatus` | L202 | 仅 `isConnected` 时渲染 | 见 3.5 | — |
| 「创建」下拉 | L206-221 | 触发按钮 aria「创建」(Zap)；菜单标题「快速操作」；项来自 `createActions`（经 `isCreateActionVisible` 过滤）：创建 Worker、创建团队、创建 Human（level 3）、打开协作空间 | 有 `hash` 的项直接写 `window.location.hash`（L221）；否则 `onNavClick(section)`。**只是导航到对应页面/页签，不直接弹创建对话框** | — |
| 刷新按钮 | L243 | aria / tooltip「刷新所有数据」，刷新中图标旋转 | `handleRefreshAll`（失效全部 `agentteams-*` / `matrix-*` 查询） | — |
| `PluginToolbarButtons` | L252 | 插件工具栏按钮 | 见 6.7 | — |
| 连接状态胶囊 | — | 「在线」/「离线」；tooltip「平台服务已连接」/「平台服务未连接」+「版本 v{versionString}」 | 无 | store `isConnected`、`useVersion()` |
| `NotificationPopover` | L268 | 见 3.6 | — | — |
| 用户菜单 | L270-290 | 仅 `sessionUser` 存在时显示；按钮为用户名（小屏隐藏文字，最长 120px 截断）；菜单标题「当前账号」；一行 `{sessionUser} · {levelLabel}`，`levelLabel`（L107）：3「管理员」/ 2「团队成员」/ 其余「观察者」；项「退出登录」 | 「退出登录」→ `POST /api/auth/logout`（`credentials: 'same-origin'`），无论成败都 `window.location.replace('/')`（L102-103） | `POST /api/auth/logout` |
| 主题循环按钮 | L297-311 | aria「切换主题」，tooltip「切换主题（当前：{themeLabel}）」；图标 Sun / Moon / Contrast | 按 `light → dark → high-contrast` 循环（L116）；`locked` 时禁用。**循环里没有 `warm`、`system` 和自定义主题**，那些只能在设置里选 | `useTheme()` |
| 设置按钮 | L314 | aria「打开设置」 | `openSettings()` | — |

header 键盘：Ctrl/Cmd+K 聚焦搜索框（L135）；Esc 让搜索框失焦（L140）。

版本 / 更新检查 UI：header 里只有状态胶囊 tooltip 的「版本 v…」；页脚不显示版本；「检查更新」与自更新只在 设置 → 更新（见 4.9）。总览页另有版本信息卡（`useLatestVersions` / `useDashboardRuntime`），属页面清单范围。

### 3.3 `command-palette.tsx`（515 行）—— 全局搜索

`SearchResult { entity, name, subtitle, phase, section, roomId?, hash? }`。输入不足 2 个字符不搜索（L168）。

| entity | 分组标签 | 数据来源 | 选中后去向 |
|---|---|---|---|
| `task` | 任务 | `useMergedTaskBoard({enabled, refetchInterval:false})`（L159） | `tasksHash(...)` |
| `project` | 项目 | 同上 | `tasksHash(projectRunId)` → `#workbench/tasks?project=` |
| `loop` | 循环 | 本地草稿 `readDrafts()`（L164） | `loopHash(loopId)` |
| `worker` | Worker | 外壳传入的 workers 列表（外壳的 `useWorkers()` 15 s 轮询，见 1.4） | `teamAgentsHash('agents')` |
| `team` | 团队 | 外壳传入的 teams 列表（`useTeams()`） | `teamAgentsHash('teams')` |
| `manager` | Manager | 外壳传入的 managers 列表（`useManagers()`，仅 L3 有数据） | section `managers`（无 hash） |
| `human` | 用户 | 外壳传入的 humans 列表（`useHumans()`，仅 L3 有数据） | section `humans`（无 hash） |
| `room` | 房间 | `useRoomMetaStore.meta` 的房间名 | `openChatRoom(roomId)` |
| `message` | 消息 | `useMatrixMessageSearch(query, {enabled})`（L162，Matrix 服务端全文检索） | `roomHash(roomId)` + `?q=<term>` |
| `message-notice` | 消息检索 | 检索不可用时的提示行（`role="status"`）：「该服务端不支持内容检索（reason）」/「消息检索失败」 | 不可选 |
| `audit-event` | 审计事件 | `useAuditEvents({limit:100}, {enabled, refetchInterval:false})`（L160） | `auditHash(entity_type)` |
| `section` | 页面 | `SECTION_HITS = [...workspaceMenus, ...navItems]`（L128），副标题为所属一级菜单名或「设置」 | `onNavClick(section)` |

排序：名称完全匹配优先，其后按 `PALETTE_ORDER`（L109，即上表顺序）（L366）；每类最多 5 条，总计最多 24 条（L383）。分组标题格式 `LABEL (n)`。
键盘：↑ / ↓ 循环移动（L408）、Enter 选中（L414）、Esc 关闭（L417）；鼠标悬停即选中（L491）。

Vben 对应：Vben 自带的全局搜索只搜菜单。要保留实体搜索，需要自写面板（antd `AutoComplete` 分组或自绘列表），并保留「搜索时才启用查询、不轮询」的约定。

### 3.4 `footer.tsx`（84 行）—— 底部状态栏

高 `h-8`，chat / my-teams 页不显示。内容从左到右：「已连接」/「未连接」（L37）+ 延迟（颜色规则见 1.3）；Controller URL；「上次刷新」（title，L57）+ `lastRefreshText`；「重连间隔」`N`s（L62）；Matrix 状态「消息同步中」/「对话已连接」/「对话未连接」（L74-76）。数据全部来自 `useAgentTeamsStore`、`useMatrixStore` 与外壳传入的 props，无自有请求。

### 3.5 横幅与状态条

| 部件 | 文件（行数） | 何时显示 | 内容 | 交互 |
|---|---|---|---|---|
| `ConnectionBanner` | `connection-banner.tsx`（88） | `!isConnected` | 「未连接到 AgentTeams Controller」（L51）+ `(controllerUrl)` + `- connectionError`；自动重连倒计时；检查中显示「连接中...」（L68） | 「重试」（L79）→ `checkConnection()`；「设置」（L83）→ `openSettings()` |
| `PendingBanner` | `pending-banner.tsx`（46） | `usePendingTally().total > 0` | 「{total} 条待你处理（{interventions} 条待干预 · {approvals+invites} 条待审批 · {mentionRooms} 个房间 @你）」（L34） | 「去处理」→ `setActiveSection('my-workbench')`（L40-42）；**没有关闭按钮**，归零自动消失 |
| `GlobalWorkStatus` | `global-work-status.tsx`（56） | header 内，仅 `xl` 以上（`xl:flex`，L24）且已连接 | `role="group" aria-label="工作状态"`；三个计数按钮（L12-14）：「进行中」= status `running`；「待验收」= `review`；「异常」= `failed` / `blocked` / `revision`；按钮 aria `{label} {count}`（L30）。弹层文案：「当前账号可见的任务」「正在同步任务…」「任务状态暂时无法完整更新，请稍后重试。」「暂无{label}任务」 | 点某任务：`setPendingProjectKey({id, team?})`（L43）→ `onNavClick('tasks')` → hash `#workbench/tasks?project=<id>`（L46）。数据 `useAssistantTaskFeed()`（15 s，见 1.4）。测试约束：加载中 / 不可用时不能显示成 0 |

### 3.6 通知：`notification-popover.tsx`（135 行）+ `notification-store.ts` + `notification-nav.ts`

| 点 | 内容 |
|---|---|
| 触发按钮 | Bell，aria「通知（N 条未读）」；未读徽标封顶 `9+`（L45） |
| 面板 | 标题「通知」；操作「全部已读」（L56）、「清空」（L60）；空态「暂无通知」（L69） |
| 每条 | 类型徽章 成功 / 错误 / 警告 / 信息；标题、正文；相对时间 `formatDistanceToNow(timestamp, {addSuffix: true, locale: zhCN})`（L117）；有跳转目标时显示「查看上下文」（L121） |
| 点击 | `markAsRead(id)` + `openNotificationTarget(n)`（L86） |
| 跳转规则（`notification-nav.ts`，31 行） | 目标 = `roomHash(n.roomId)`（优先），否则以 `#` 开头的 `n.actionUrl`；与当前 hash 不同才写 `window.location.hash`；`hasNotificationTarget(n)` 决定是否显示「查看上下文」 |
| store | 见 8.3。上限 50 条，持久化 20 条 |
| 生产者 | 见 1.4（phase 监视、mutation 成功/失败、干预超时） |

注意通知与 toast 是两套：toast（sonner）即时提示、不留痕；通知进铃铛、可持久化、可跳转。很多 mutation 两者都发。

### 3.7 「设置」入口汇总

`openSettings()` 的调用点：侧边栏底部「设置」、移动抽屉「设置」、header 齿轮（aria「打开设置」）、`ConnectionBanner` 的「设置」、`ApiErrorState` 的「连接设置」。`SettingsDialog` 只在外壳里挂一次。

## 4. 设置对话框

### 4.1 骨架：`settings-dialog.tsx`（451 行）

| 点 | 内容 |
|---|---|
| 容器 | `Dialog open={settingsOpen}`（L158），标题「设置」，`sm:max-w-2xl max-h-[85vh] overflow-y-auto`。打开时 `tempUrl ← controllerUrl`、清空测试结果（L106-113）；关闭调 `closeSettings()` |
| 页签（L166-193，按显示顺序） | `management`「管理」（**默认页签**，`defaultValue="management"`）→ `connection`「连接」→ `client`「客户端」（Cpu，仅无状态部署）→ `backends`「后端」（Server）→ `theme`「外观」（Palette）→ `beta`「Beta功能」（Sparkles）→ `plugins`「插件」（Puzzle）→ `updates`「更新」（History） |
| 「客户端」页签的显示条件 | 挂载时 `GET /api/agentteams/mode`（L91），`authMode === 'stateless'` 才显示；请求失败按不显示处理 |
| 权限判定 | `isL1 = userLevel >= 3`（L81）。源码注释写明这只是界面层面的隐藏，服务端 `proxy-helper.getControllerUrl` 另有同样的校验 |
| 对话框底部（**所有页签共用**，L437-447） | 「测试连接」（`handleTest`）与「保存」（`handleSave`） |
| 测试结果面板（所有页签共用，L410-435） | 徽章「测试成功」/「测试失败」+ `{latency}ms` + 错误文本 +「测试地址: {tempUrl} · {时间}」 |
| 测试（L121-150） | L1 且 `tempUrl` 非空 → `GET /api/agentteams/healthz/?controllerUrl=<encodeURIComponent(tempUrl)>`；否则 `GET /api/agentteams/healthz/`。响应体 `trim() === 'ok'` 算成功；其它 2xx →「响应异常」；非 2xx → `HTTP {status}`；异常 → `err.message` 或「连接失败」。**不写入任何状态** |
| 保存（L115-118） | `setControllerUrl(tempUrl)` + `closeSettings()`。**「保存」只保存 Controller 地址这一项**；其余页签各自即时保存或有自己的保存按钮，与这个按钮无关 |

测试 `settings-dialog.test.tsx` 断言：页签为 ['管理','连接','后端','外观','Beta功能','插件','更新']，且没有「模块」页签。

各页签的保存方式一览（「保存后生效」的可观察点）：

| 页签 | 保存方式 | 落点 | 生效后在哪能看到 |
|---|---|---|---|
| 管理 | 无保存，点了就跳转 | — | 关闭对话框并切到目标页面 |
| 连接 · Controller 地址 | 对话框底部「保存」 | localStorage `agentteams-store`（`controllerUrl`） | 后续 `checkConnection` 与数据请求带 `?controllerUrl=`；页脚显示该 URL；`ConnectionBanner` 括号里的地址 |
| 连接 · 自动重连 / 重连间隔 | 改动即存 | `agentteams-store`（`autoReconnect`、`reconnectInterval`） | 页脚「重连间隔 Ns」；断线时 `ConnectionBanner` 倒计时 |
| 客户端 | 「保存地址配置」 | localStorage `at_cfg` | 提示「已保存（数据面请求立即生效）」；之后每个数据面请求带 token |
| 后端 | 「保存配置」 | 服务端配置文件（`DASHBOARD_CONFIG_FILE`） | 提示「已保存，立即生效」+ 自动重测 +「在生效」徽章与「当前候选顺序」行 |
| 后端 · 语音识别 | 「保存语音配置」 | 服务端 | 「已保存，立即生效」；状态行「API Key 已配置」 |
| 外观 | 改动即存并实时预览 | localStorage `agentteams-theme` | 整个界面立即换肤；刷新后仍在（首屏脚本见 5.6） |
| Beta功能 | 开关即存 | `agentteams-store`（`taskBoardVisible`） | 侧边栏「工作台」下的任务 / 产物入口消失或出现 |
| 插件 | 每个动作即时执行 | localStorage `agentteams-plugins`（插件注册表，见 6.2）；上传的包落在服务端 `public/plugins` | 列表状态徽章、toast；插件贡献的入口出现或消失 |
| 更新 | 无保存 | — | 页面刷新进入新版本 |

### 4.2 「管理」页签：`settings/management-tab.tsx`（32 行）

标题「运行与治理」，说明「查看系统运行情况与操作记录。」。下面是一排按钮，来源：
`navItems.filter(item => (!workspaceMenuFor(item.id) || item.id === 'tracing') && isNavItemVisible(item, undefined, true, userLevel))`，即**不属于任何一级菜单的页面**再加上 tracing。实际结果：「审计」「Tracing」「总览」（受等级过滤）。
其后渲染 `<PluginNavItems activeSection collapsed={false} onNavClick={navigateFromSettings} />`（L30）—— **插件的 `sidebar-menu` 贡献只出现在这里，不在侧边栏**（全仓库唯一渲染点）。

`navigateFromSettings(section)`：`closeSettings()` + `useSectionStore.getState().setActiveSection(section)`。

移植含义：总览、审计、所有插件页面的入口都在这个页签里。按「每页一个路由」移植后，这三类页面需要在 Vben 菜单里有明确位置，或者保留这个页签作为入口；否则只能靠直接输入地址到达。

### 4.3 「连接」页签（`settings-dialog.tsx` L210-366）

| 字段 | 控件 | 行 | 行为 | 持久化 |
|---|---|---|---|---|
| Controller 地址 | Input `#controller-url`，placeholder「留空以使用服务端配置 (AGENTTEAMS_CONTROLLER_URL)」；旁边图标按钮 title「重置为默认」（`tempUrl ← NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL \|\| ''`） | L214-229 | **仅 L1 可见**。改动只写本地 `tempUrl` 并清掉测试结果，点「保存」才落库 | `agentteams-store.controllerUrl` |
| （非 L1 替代文案） | 文本「后端地址由管理员（L1）在「后端」页统一配置；当前身份不支持按请求覆盖 Controller 地址。」 | L231-233 | — | — |
| 连接状态： | 徽章「已连接」/「未连接」，检查中带转圈 | L237-253 | 只读 | — |
| 错误 | `connectionError` 红字 | L255 | 只读 | — |
| 连接延迟： | `{n}ms` | L260-267 | 已连接且有值才显示 | — |
| 上次连接 | 「上次连接: {toLocaleTimeString('zh-CN')}」 | L270-277 | 只读 | `lastConnectedAt` |
| Matrix Homeserver | 只读 Input（值 `useInfrastructure().matrix.homeserver`）；无值时「未从基础设施 API 获取到 Homeserver 地址」（已连接）/「连接 Controller 后自动获取」（未连接） | L280-296 | 只读 | — |
| 自动重连 | Switch，说明「断开连接时自动尝试重连（全局生效）」 | L299-308 | `setAutoReconnect` 即存 | `autoReconnect` |
| 重连间隔 (秒) | number Input，`min=5 max=120`，仅「自动重连」开启时显示 | L311-328 | `secs >= 5` 才写 `setReconnectInterval(secs * 1000)`。**代码只校验下限，上限 120 仅是输入框属性**，手输更大的数也会被接受 | `reconnectInterval` |
| 连接历史 | 列表，最多 5 条：绿/红点、时间、URL、`{latency}ms`、错误 | L332-365 | 只读，有记录才显示 | 不持久化 |

注意：打开设置对话框期间自动重连暂停（见 8.1）。

### 4.4 「客户端」页签：`settings/client-config-tab.tsx`（226 行，仅无状态部署）

「Matrix 账号（本浏览器凭据）」：
- 已登录：显示 userId、「服务器：{homeserver} · 设备：{deviceId}」、徽章「已登录」、按钮「撤销此设备（退出登录）」（进行中「撤销中…」）。
- 点击后 `window.confirm('确定撤销此设备？撤销后本浏览器的登录立即失效，需要重新登录。')` → `POST /api/matrix/delete-devices`（`Authorization: Bearer <accessToken>`，body `{homeserver, deviceId}`）→ `matrix.logout()` + `window.location.replace('/')`。
- 错误：「当前登录会话没有 device_id（旧会话），请重新登录后再撤销」/ `data.error` /「撤销失败 (HTTP n)」/「撤销失败」。
- 未登录：「未登录。回到登录页使用无状态登录建立本浏览器凭据。」

「服务地址（at_cfg，每行一个）」：

| 字段 | 控件 | 文案 |
|---|---|---|
| Matrix 地址 | textarea `#cfg-matrix-urls` | 标签「Matrix 服务器地址（登录 failover 顺序 + 身份探针首选）」，placeholder `http://<集群IP>:6867` |
| Controller 地址 | textarea `#cfg-controller-urls` | 标签「Controller 地址（记录用·插件兼容字段——本部署数据面实际使用服务端部署 env 配置的 Controller 地址，改这里不影响当前数据面）」，placeholder `http://<集群IP>:8090` |
| Controller token | password `#cfg-controller-token` | 标签「Controller 管理员 token（可选）」，placeholder「留空 = 按 Matrix 账号权限；填写 = L1 全量视图」，提示「保存后数据面请求立即携带该 token（每请求读取 localStorage）；身份级别由服务端按 token 重新解析（缓存 5 分钟）。」 |
| SGLang | checkbox + textarea | 「SGLang 地址（记录用·插件兼容字段——dashboard 负载监控走服务端探针）」，placeholder `http://<GPU节点IP>:30000（每行一个）` |

「保存地址配置」→ 逐行校验（`validateClientAddress`，报错格式 `Matrix 地址 {url}：{err}` / `地址 {url}：{err}`）→ `updateClientConfig`（写 `at_cfg`，见 8.4）→「已保存（数据面请求立即生效）」。

### 4.5 「后端」页签：`settings/backend-tab.tsx`（644 行）+ `speech-settings.tsx`（113 行）

后端清单（`BACKEND_NAMES`）：

| key | 名称 | 必需 | 内置默认（`EMBEDDED_DEFAULTS`） |
|---|---|---|---|
| `controller` | AgentTeams Controller | 是 | `http://agentteams-controller:8090` |
| `matrix` | Matrix 服务器 | 是 | `http://agentteams-controller:6167` |
| `minio` | MinIO 文件存储 | 否 | `http://agentteams-controller:9000` |
| `higress-gateway` | Higress AI 网关 | 否 | `http://aigw-local.agentteams.io:8080` |
| `higress-console` | Higress Console | 否 | `http://agentteams-controller:8001` |
| `sglang` | SGLang 推理服务（可选） | 否 | 无 |

接口：

| 动作 | 请求 | 响应 |
|---|---|---|
| 加载（文案「加载后端配置…」） | `GET /api/agentteams/setup/backends/`（`cache: 'no-store'`） | `{ configured, backends: Record<name, {configured, candidates[]}>, entries?: Record<name, {internal?, external?}>, config?, effective?, embedded?: {defaults, healthy} }`；entry 为字符串或 `{url, auth: {type, username?, password?, token?}}`，密钥回显为 `'***'` |
| 测试（按钮「测试」，aria `测试 {label}`） | `POST /api/agentteams/setup/backends/test/`，body `{ backends }` | `{ results: Record<name, {url, ok, httpOk, ms, detail}[]> }` |
| 保存（按钮「保存配置」） | `POST /api/agentteams/setup/backends/`，body `{ backends }` | `{ ok, error?, effective?, switched? }` |

每个后端两个槽位「内网」「外网」，每个槽位的字段：

| 字段 | 控件 | 文案 |
|---|---|---|
| 地址 | Input，aria `{label} {slot} 地址` | placeholder「http://host:port（可选，留空=用 env/内置）」 |
| 认证方式 | Select，aria `{label} {slot} 认证方式` | `none`「服务自身认证」/ `basic`「Basic」/ `bearer`「Bearer」 |
| Basic 用户名 | Input | 「网关用户名」 |
| Basic 密码 | password | 「网关密码」；已存时「已保存 · 留空保持」 |
| Bearer token | password | 「网关 Bearer token」；已存时「已保存 · 留空保持」 |

徽章：「无可用地址（影响登录/数据面）」「嵌入式探测」「凭据已保存」「在生效」。测试结果行 `{ms}ms · {detail}` + URL。底部「当前候选顺序：a → b · 生效：url」。

说明文案（L452-460，原样）：
「地址保存在服务端配置文件（`DASHBOARD_CONFIG_FILE`，数据卷上），保存后立即生效。解析优先级：本配置 > 环境变量 > 内置默认。」
「公网网关后的地址可选「Basic / Bearer」并填网关凭据（只存服务端，回显为已保存）；留空即保持已存凭据，切回「服务自身认证」会清除该槽位凭据。有 ≥2 个地址的后端每 2 分钟自动重测、切到最快可达的（防抖：需快 100ms 且快 30% 以上才切）；切换内/外网期间请求自动逐候选重试，不会掉。测试未保存的草稿不影响生效地址，测试失败也不会清掉当前生效地址。」

保存前校验：「{label} 内网/外网：Basic 认证需要填写用户名。」「…：请填写网关密码（或切回「服务自身认证」）。」「…：请填写网关 Bearer token（或切回「服务自身认证」）。」
保存成功：「已保存，立即生效」→ 重新加载 → `invalidateQueries(['agentteams-infrastructure'])` → 自动测试 → 横幅「{label}：已切换到最快可达地址」/「{label}：当前生效地址已是最快，保持不变」。保存失败：`data.error` /「保存失败（HTTP n）」/「保存请求失败」。
测试错误：「请先在内部或外部地址栏填写地址，再点「测试」。」「测试失败（HTTP n）」「测试无结果返回」「测试请求失败（网络错误）」「该后端没有待测草稿地址——先在内部/外部地址栏填写后再点「测试」。」
已知怪点：测试成功也会把 `saved` 置真，从而显示「已保存，立即生效」（静态推导，未运行验证）。

这个页签对非 L1 是否隐藏：页签本身不隐藏；是否可写由服务端决定。`BackendTab` 内部未见前端等级判断（静态推导，未运行验证）。

语音识别（`SpeechSettings`，`section aria-label="语音识别配置"`，props `canManage`）：

| 点 | 内容 |
|---|---|
| 标题 / 说明 | 「语音识别」；「默认使用本地免费识别。配置百炼后，可在对话框的麦克风菜单中选择付费识别。」 |
| 无权限（`!canManage`） | 「请联系管理员配置百炼语音服务。」 |
| 加载 | 「加载语音配置…」；`GET /api/agentteams/speech/config` → `{ baseUrl, model, apiKeyConfigured }`；失败「无法读取语音配置」+「重新加载语音配置」 |
| 状态行 | 「API Key 已配置」/「API Key 尚未配置」 |
| 字段 | 「百炼 API Key」（`#speech-api-key`，placeholder「留空保留已配置的 Key」/「填写百炼 API Key」）；「语音服务地址」（`#speech-base-url`，提示「使用百炼 OpenAI 兼容地址，API Key 需与地域匹配；更换服务主机时需重新填写 Key。」）；「语音识别模型」（`#speech-model`） |
| 注 | 「Key 保存在服务端，页面不会回显。保存后立即生效；仅在选择百炼并提交录音时调用付费接口。」 |
| 保存 | 「保存语音配置」（进行中「保存中…」）→ `PUT /api/agentteams/speech/config`，body `{baseUrl, model, apiKey?}` →「已保存，立即生效」；失败「语音配置保存失败」 |
| 移除 | 「移除 API Key」→ `PUT` 同一地址，body `{baseUrl, model, clearApiKey: true}` |

### 4.6 「外观」页签：`settings/theme-tab.tsx`（806 行）

主题选择与自定义主题编辑器。字段、取值范围与落点全部列在第 5 节（5.4、5.5）。

### 4.7 「Beta功能」页签（`settings-dialog.tsx` L368-390）与功能开关

只有一个开关：

| 开关 | 文案 | 作用 | 持久化 |
|---|---|---|---|
| 任务看板 | 标签「任务看板」（开 Eye / 关 EyeOff）；说明「关闭后工作台的任务与产物分类会隐藏，原有直接链接仍然可用」 | `setTaskBoardVisible`。关闭后带 `hiddenByFlag: 'taskBoard'` 的导航项（`tasks`、`artifacts`，见 2.1）从侧边栏消失；**页面本身仍可通过 hash 直达** | `agentteams-store.taskBoardVisible`；store 迁移会把旧值 `false` / 缺失强制改回 `true` |

全部功能开关盘点：

| 开关 | 存在于 | 有无界面 | 说明 |
|---|---|---|---|
| `taskBoardVisible` | `agentteams-store` | 有（本页签） | 如上 |
| `classicNavigation` | `agentteams-store`（持久化，有 setter） | **无** | 只被 `use-nav-sections.ts` 读取，而该 hook 是死代码（见 2.3）。可不移植 |
| 无状态模式 | `GET /api/agentteams/mode` 的 `authMode` | 间接 | 决定「客户端」页签是否出现 |
| 用户等级 | `userLevel`（由会话探针写入，见 1.2） | 间接 | 决定导航可见性、Controller 地址字段、语音配置、热更新按钮 |
| 能力探针 | `capability-probe.ts`（见 8.5） | 间接 | 只影响 loops 页面 |

### 4.8 「插件」页签：`PluginGallery` + `settings/plugins-tab.tsx`（321 行）

上半部分是懒加载的 `<PluginGallery onNavigate={navigateFromSettings} />`（加载中「加载插件…」，L403），内容见 6.8。下半部分 `PluginsTab`：

| 区块 | 控件 / 文案 | 行为 |
|---|---|---|
| 从 URL 安装插件 | Input placeholder `https://example.com/my-plugin/plugin.json` + 按钮「安装」；提示「指向插件的 plugin.json 清单文件。开发模式下可用 create-dashboard-plugin 脚手架启动本地开发服务器后,将其地址填入此处联调。」 | `pluginManager.installFromUrl(url)`；toast「插件「{name}」安装成功」/「插件安装失败」 |
| 上传插件包 | 按钮「选择插件包（zip）并安装」（accept `.zip,application/zip`）；提示「选择包含 plugin.json 和构建产物的 zip 包（先执行 vite build 再打包 dist/ 与 plugin.json）。服务端解压到 public/plugins 后自动发现并激活，刷新后保留。」 | `POST /api/dashboard/plugins`（FormData 字段 `file`）→ `{ manifestUrl }` → `installFromUrl(manifestUrl, { persist: false })`；toast「插件「{name}」上传并安装成功」；错误 `data.error` /「上传失败: HTTP n」/「服务端未返回 manifestUrl」/「插件包上传失败」 |
| 已安装插件（N） | 未就绪「正在发现并加载插件…」；空「暂无插件」 | — |
| 每行（`data-testid="plugin-row-{id}"`） | 名称 + `v{version}`；状态徽章（`STATUS_LABELS`：installed「已安装」、enabled「加载中」、active「运行中」、disabled「已停用」、error「错误」）；来源徽章「内置」/「URL」；描述；扩展点徽章（`EXTENSION_POINT_LABELS`） | — |
| 启停 | Switch，aria `启用插件 {name}` | toast「插件「{name}」已启用」/「已停用」/「插件激活失败: {error ?? '未知错误'}」 |
| 图标按钮 | 「下载 plugin.json」 | 下载 `{id}-{version}.plugin.json`；toast「已下载「{name}」的清单」 |
| 图标按钮（仅 URL 来源） | 「重新加载」「卸载」 | toast「已重新加载」/「已卸载」 |

### 4.9 「更新」页签：`settings/update-tab.tsx`（122 行）+ `hooks/use-update-check.ts`

没有轮询，全部手动触发。

| 状态（`state.phase`） | 界面 |
|---|---|
| 常驻 | 「当前版本」+ 徽章 `v{pageVersion}`、`{pageBuildId.slice(0,16)}`、「构建于 {时间}」（有 `pageBuiltAt` 才显示）；按钮「检查更新」（checking 时禁用并转圈） |
| `uptodate` | 「已是最新版本」 |
| `update-available` | 「发现新版本 v{serverVersion}，页面需要刷新追平」+「服务器构建号：{id 前 16 位} · {时间}」+ 按钮「立即更新」（`applyUpdate`：带 `?_b=<时间戳>` 重新加载） |
| `upstream-available` | 「上游有新版本 {latestVersion}」；管理员（`userLevel >= 3`）：「可一键热更新：应用内下载最新构建并自动重启（约 1-3 分钟，期间页面会自动等待并刷新）。」+ 按钮「热更新」；非管理员：「当前页面与服务器构建一致；请联系管理员（L1）触发热更新。」 |
| `updating` | 「正在应用热更新，请勿关闭页面」+「下载补丁包并热替换应用文件，随后服务自动重启（最长约 5 分钟）；完成后页面将自动刷新进入新版本。」 |
| `error` | 红字 `state.message` |

`useUpdateCheck` 逻辑：

| 动作 | 请求 | 判定 |
|---|---|---|
| `check()` | 并行：`GET /api/dashboard-build`（返回 `{buildId, builtAt, version}`）与 `GET https://api.github.com/repos/agentteams-group/agentteams-dashboard/releases/latest`（`Accept: application/vnd.github+json`）；各 10 s 超时 | 服务端 `version` 非空且不等于页面版本 → `update-available`；服务端没给 `version` 时退回比较 `buildId`；双方 buildId 都是 `unknown` → `uptodate`；build 接口失败 →「无法获取服务器构建版本，请稍后重试」。仅当结果是 `uptodate` 且 GitHub `tag_name` 的语义版本大于页面版本 → `upstream-available`。整体异常 →「检查更新失败，请稍后重试」 |
| `applyUpdate()` | 无 | 重新加载页面（带缓存击穿参数） |
| `updateContainer()` | `POST /api/self-update`（无客户端超时，服务端下载并应用补丁后才返回，管理员校验在服务端） | 非 2xx → body 的 `error` 或「更新触发失败（{status}）」；异常 →「更新触发失败，请稍后重试」。成功后每 2 s 轮询 `GET /api/dashboard-build`，`version` 非空、非 `unknown` 且不等于基线版本 → 重新加载；5 分钟（`UPDATE_TIMEOUT_MS`）未变 →「更新超时：容器仍在旧版本运行，请检查容器状态后重试」 |

页面自身版本来自构建期环境变量 `NEXT_PUBLIC_APP_VERSION` / `NEXT_PUBLIC_BUILD_ID` / `NEXT_PUBLIC_BUILT_AT`。

移植要点：
- 这三个请求都是**裸路径，没走 `apiUrl()`**，部署在子路径（basePath）下会打到错误地址（静态推导，未运行验证）。
- 「热更新」替换的是 Next 应用自身的文件并重启进程，这是原 Dashboard 服务端的能力。Vben 前端如果独立部署，这个按钮没有对应物，需要决定：隐藏、还是改成只做「页面版本落后于服务端 → 提示刷新」。
- 页面版本需要在 Vite 构建时注入等价常量。

## 5. 主题

一句话结构：内置主题靠 `<html>` 上的 CSS 类（`dark` / `warm` / `high-contrast`）切换 `globals.css` 里的令牌；自定义与企业主题在此基础上往 `<html>` 写内联 CSS 变量。状态在 `useThemeStore`（localStorage `agentteams-theme`），`ThemeProvider` 负责解析并调用 `applyTheme`，`<head>` 里的内联脚本负责首帧。

| 文件 | 行数 | 职责 |
|---|---|---|
| `src/lib/theme/types.ts` | 224 | 类型、可编辑令牌清单与中文标签、取值范围、存储 key |
| `src/lib/theme/themes.ts` | 53 | 4 个内置主题 |
| `src/lib/theme/theme-store.ts` | 129 | zustand store + `resolveTheme` |
| `src/lib/theme/apply.ts` | 194 | 把主题写到 DOM |
| `src/lib/theme/config.ts` | 249 | 校验、导入导出、id 生成 |
| `src/lib/theme/init-script.ts` | 43 | 首帧防闪烁脚本 |
| `src/components/theme/theme-provider.tsx` | 170 | `ThemeProvider` / `useTheme()`，拉企业配置 |
| `src/app/api/dashboard/theme/route.ts` | 113 | 企业主题接口 |
| `src/components/dashboard/settings/theme-tab.tsx` | 806 | 选择器与编辑器 |
| `src/app/globals.css` | 541 | 令牌与效果类 |
| `src/lib/theme/contrast.test.ts` | — | 对内置主题令牌做对比度断言 |

### 5.1 类型与内置主题

`ThemeDefinition`（`types.ts` L54-98）：

| 字段 | 类型 | 落点 |
|---|---|---|
| `id` | string（`/^[a-z0-9][a-z0-9-_]{0,63}$/`） | `<html data-theme>` |
| `name` / `nameZh?` | string（≤64） | 显示名，优先 `nameZh` |
| `base` | `'light' \| 'dark'` | 决定是否加 `dark` 类与 `color-scheme` |
| `builtin?` / `enterprise?` | boolean | 来源标记 |
| `variables?` | `Record<'--x', string>` | 内联 CSS 变量 |
| `radius?` | number（rem，0–1.5，步长 0.05） | `--radius` |
| `fontSize?` | number（px，13–20，步长 1） | `<html>` 的 `font-size`（整体缩放） |
| `spacing?` | number（rem，0.2–0.35，步长 0.005；Tailwind v4 默认 0.25） | `--spacing` |
| `fontFamily?` | `geist \| system \| serif \| mono` | `<html>` 的 `font-family` |
| `animationSpeed?` | `none \| slow \| normal \| fast` | `data-animation-speed` + body 类 |
| `backgroundType?` | `solid \| gradient \| mesh \| noise \| particles` | `data-bg-type` + body 类 |
| `gradientColors?` | string[]（≥2） | `--bg-gradient-start/mid/end`、`--bg-mesh-color-1/2/3` |
| `gradientDirection?` | `to-t/tr/r/br/b/bl/l/tl`、`from-t/…/tl`、`radial`、`conic` | `--gradient-dir` |
| `surfaceTransparency?` | 0–1 | `--surface-transparency`，`< 0.95` 时 body 加 `glass-surfaces` |
| `backdropBlur?` | 0–40（px） | `--glass-blur` |
| `noiseOpacity?` | 0–1 | `--bg-noise-opacity` |
| `particleDensity?` | 0–100 | `--bg-particle-density` |
| `bodyClass?` | 单个合法类名（≤64） | body 类 |

字体栈（`FONT_FAMILY_STACKS`）与标签（`FONT_FAMILY_LABELS`）：

| key | 标签 | 字体栈 |
|---|---|---|
| `geist` | Geist（默认） | `var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif` |
| `system` | 系统字 | `ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif` |
| `serif` | 衬线体 | `ui-serif, Georgia, Cambria, "Times New Roman", Times, serif` |
| `mono` | 等宽体 | `var(--font-geist-mono), ui-monospace, "Cascadia Code", "Source Code Pro", Menlo, monospace` |

内置主题（`BUILTIN_THEMES`，`themes.ts`；`DEFAULT_THEME_ID = 'light'`）：

| id | name | nameZh | base | `<html>` 类 |
|---|---|---|---|---|
| `light` | Light | 冷灰白 | light | 无 |
| `dark` | Dark | 深石墨 | dark | `dark` |
| `high-contrast` | High Contrast | 高对比度 | dark | `dark high-contrast` |
| `warm` | Warm White | 暖白 | light | `warm` |

另有伪主题 id `system`（`SYSTEM_THEME_ID`，「跟随系统」）：按 `prefers-color-scheme` 解析为 `dark` 或 `light`。

### 5.2 令牌值（`globals.css` L93-258）

| 令牌 | `:root`（light，L93） | `.dark`（L140） | `.warm`（L183） | `.high-contrast`（L217，叠在 `.dark` 上） |
|---|---|---|---|---|
| `--background` | `#ffffff` | `#1b1d22` | `#fffefa` | `#000000` |
| `--foreground` | `#22252a` | `#eeeff3` | `#302f2b` | `#ffffff` |
| `--card` | `#ffffff` | `#22252b` | `#fffefa` | `#0a0a0a` |
| `--card-foreground` | `#22252a` | `#eeeff3` | `#302f2b` | `#ffffff` |
| `--popover` | `#ffffff` | `#25282e` | `#fffefa` | `#0a0a0a` |
| `--popover-foreground` | `#22252a` | `#eeeff3` | `#302f2b` | `#ffffff` |
| `--primary` | `#25282d` | `#e9ebef` | `#45443c` | `#ffd60a` |
| `--primary-foreground` | `#ffffff` | `#24262c` | `#fffefa` | `#000000` |
| `--secondary` / `--muted` | `#f1f2f4` | `#2b2e35` | `#f0eee6` | `#1f1f1f` |
| `--secondary-foreground` | `#22252a` | `#eeeff3` | `#302f2b` | `#ffffff` |
| `--muted-foreground` | `#6f747d` | `#a5aab4` | `#726f65` | `#d6d6d6` |
| `--accent` | `#eceef1` | `#2d3037` | `#eae8de` | `#2a2a00` |
| `--accent-foreground` | `#22252a` | `#eeeff3` | `#302f2b` | `#ffd60a` |
| `--destructive` | `oklch(0.577 0.245 27.325)` | `oklch(0.704 0.191 22.216)` | 继承 light | `#ff6b6b` |
| `--border` | `#e5e7eb` | `#34373e` | `#e6e4db` | `#ffffff` |
| `--input` | `#d4d7dc` | `#41464f` | `#d4d0c4` | `#ffffff` |
| `--ring` | `#858b94` | `#9198a4` | `#8e8a7c` | `#ffd60a` |
| `--chart-1` | `oklch(0.646 0.222 41.116)` | `oklch(0.488 0.243 264.376)` | 继承 light | `#ffd60a` |
| `--chart-2` | `oklch(0.6 0.118 184.704)` | `oklch(0.696 0.17 162.48)` | 继承 light | `#00e5ff` |
| `--chart-3` | `oklch(0.398 0.07 227.392)` | `oklch(0.769 0.188 70.08)` | 继承 light | `#7cff6b` |
| `--chart-4` | `oklch(0.828 0.189 84.429)` | `oklch(0.627 0.265 303.9)` | 继承 light | `#ff9f43` |
| `--chart-5` | `oklch(0.769 0.188 70.08)` | `oklch(0.645 0.246 16.439)` | 继承 light | `#ff6bcb` |
| `--sidebar` | `#f8f9fa` | `#17191e` | `#f5f4ef` | `#000000` |
| `--sidebar-foreground` | `#22252a` | `#eeeff3` | `#302f2b` | `#ffffff` |
| `--sidebar-primary` | `#25282d` | `#e9ebef` | `#45443c` | `#ffd60a` |
| `--sidebar-primary-foreground` | `#ffffff` | `#24262c` | `#fffefa` | `#000000` |
| `--sidebar-accent` | `#eceef1` | `#2d3037` | `#eae8de` | `#2a2a00` |
| `--sidebar-accent-foreground` | `#22252a` | `#eeeff3` | `#302f2b` | `#ffd60a` |
| `--sidebar-border` | `#e5e7eb` | `#34373e` | `#e6e4db` | `#ffffff` |
| `--sidebar-ring` | `#858b94` | `#9198a4` | `#8e8a7c` | `#ffd60a` |
| `--status-running` | `oklch(0.49 0.11 185)` | `oklch(0.8 0.11 185)` | 继承 light | `#00e5ff` |
| `--status-waiting` | `oklch(0.47 0.11 68)` | `oklch(0.85 0.13 80)` | 继承 light | `#ffd60a` |
| `--status-blocked` | `oklch(0.47 0.14 42)` | `oklch(0.8 0.15 45)` | 继承 light | `#ff9f43` |
| `--status-done` | `oklch(0.46 0.14 152)` | `oklch(0.81 0.15 152)` | 继承 light | `#7cff6b` |
| `--status-failed` | `oklch(0.47 0.19 26)` | `oklch(0.72 0.19 22)` | 继承 light | `#ff6b6b` |
| `--status-info` | `oklch(0.46 0.15 255)` | `oklch(0.79 0.13 250)` | 继承 light | `#7cc4ff` |
| `--elevation-card` | `0 1px 2px oklch(0 0 0 / 0.06), 0 10px 30px -18px oklch(0 0 0 / 0.28)` | `0 1px 2px oklch(0 0 0 / 0.45), 0 12px 32px -20px oklch(0 0 0 / 0.65)` | 继承 light | `0 0 0 1px #ffffff` |
| `--radius` | `0.75rem` | 继承 | 继承 | 继承 |
| `--card-glass` | `color-mix(in oklab, var(--card) 72%, transparent)` | 继承（随 `--card` 变） | 继承 | 继承 |

源码注释说明的设计约束：状态色在亮色下按文本对比度不低于 4.5:1 取亮度（oklch L 0.45–0.50），深色下抬到 0.72–0.85，高对比度下全部用高亮实色（不低于 7:1）；徽章底色是同一颜色的 15% 淡染。这些由 `src/lib/theme/contrast.test.ts` 反向解析 `globals.css` 后断言，移植时若改色值需要同步保留这条约束。
高对比度额外规则：`.high-contrast *:focus-visible { outline: 3px solid #ffd60a; outline-offset: 2px }`（L260）。

效果类（由 5.7 的 `applyTheme` 挂到 body）：`.animate-none/slow/fast *`（L412-420）、`.bg-gradient`（L426）、`.bg-mesh`（L449）、`.bg-noise::before`（L460）、`.bg-particles::before`（L472）、表面透明度规则 `html[data-surface-transparency]:not([data-surface-transparency="1"]) .card` 等（L489-500）。通用工具类：`.glass-card`（L274）、`.glass`（L283）、`.hover-lift`（L288）、`.custom-scrollbar`（L307-317）、`.status-dot-*` 呼吸动画（L322-352）、`.shimmer`（L399）。`@theme inline`（L42）把这些变量映射成 Tailwind 颜色名。

### 5.3 `useThemeStore`（`theme-store.ts`）与解析

| 项 | 内容 |
|---|---|
| 持久化 | localStorage `agentteams-theme`（`THEME_STORAGE_KEY`）；只存 `themeId`、`customThemes`；`merge`（L94-101）把旧值 `themeId === 'scheduled'` 改成 `'light'` |
| 状态 | `themeId`（默认 `'light'`）、`customThemes: []`、`enterpriseThemes: []`、`enterpriseDefaultTheme: null`、`enterpriseLocked: false`、`enterpriseLoaded: false`（后四项不持久化） |
| `setThemeId(id)` | `enterpriseLocked` 时不生效（L40-43） |
| `addCustomTheme(t)` | 同 id 替换 |
| `updateCustomTheme(t)` | 按 id 更新 |
| `removeCustomTheme(id)` | 若删的是当前主题则切回 `'light'` |
| `setEnterpriseConfig(config \| null)` | `null` → 清空企业主题并置 `enterpriseLoaded`；否则企业主题打上 `enterprise: true`，`locked = config.locked === true`。**企业 `defaultTheme` 只有在当前 `themeId === 'system'` 时才被采用**。源码注释的意图是「用户从未显式选过主题时采用」，但 store 默认值是 `'light'` 而不是 `'system'`，所以全新用户不会自动落到企业默认主题，除非同时 `locked`（静态推导，未运行验证） |
| `selectAvailableThemes`（L107-109） | `[...BUILTIN_THEMES, ...customThemes, ...enterpriseThemes]` |
| `resolveTheme(state, prefersDark)`（L115-129） | `effectiveId = enterpriseLocked && enterpriseDefaultTheme ? enterpriseDefaultTheme : themeId`；`'system'` → 内置 dark / light；否则在全部主题里找，找不到回退内置 `light` |

`useTheme()`（`theme-provider.tsx`）返回 `{ theme, resolvedTheme, themes, setTheme, locked, loadingEnterprise }`；在 `ThemeProvider` 之外调用会抛 `'useTheme must be used inside <ThemeProvider>'`。`ThemeProvider` 用 `useSyncExternalStore` 订阅 `(prefers-color-scheme: dark)`，每次 `resolvedTheme` 变化调 `applyTheme`。

### 5.4 选择器（`theme-tab.tsx` L241-348）

| 区块 | 内容 | 行为 |
|---|---|---|
| 「主题」 | 卡片网格（2 / 3 列）：「跟随系统」（Monitor）+ 每个可用主题（`nameZh \|\| name`，徽章「内置」/「企业」/「自定义」） | 点击 `setTheme(id)`，立即生效并持久化 |
| 锁定提示 | 「企业配置已锁定主题切换」（Lock） | `locked` 时所有卡片、新建、导入、删除按钮禁用 |
| 「自定义主题」 | 「新建」「导入 JSON」（隐藏 file input，aria「导入主题配置文件」，accept `application/json,.json`）；空态「暂无自定义主题。点击「新建」创建，或导入 JSON 主题配置。」 | 见下 |
| 新建 | — | 创建 `{id: slugifyThemeId('my-theme', 已占用 id), name: '我的主题', base: 当前解析主题的 base, variables: LIGHT_PRESET 或 DARK_PRESET, radius: 0.625, fontSize: 16}`，加入并切换过去；toast「已创建自定义主题，现在可以调整各项参数」 |
| 导入 | — | `parseExportedTheme(text)` → `addCustomTheme` → `setTheme`；toast「主题「{name}」导入成功」；失败显示校验错误（5.9）或「导入失败」 |
| 自定义主题行 | 图标、名称、徽章「暗色底」/「亮色底」 | 「导出」**仅当前激活的那一行显示**，下载 `agentteams-theme-{id}.json`；删除按钮（aria `删除主题 {name}`）**无二次确认**，toast「已删除自定义主题」 |

`LIGHT_PRESET` / `DARK_PRESET` 各 19 个变量：5.2 表中从 `--background` 到 `--ring` 的 17 项（取值与 light / dark 列一致，但 `--destructive` 换成十六进制 `#ef4444`（light）/ `#f87171`（dark）），再加 `--destructive-foreground #ffffff`（该令牌在 `globals.css` 的主题块里没有定义）。预设不含 `chart-*`、`sidebar-*`，新建主题的这些项沿用所在 base 的 CSS 默认值。

### 5.5 编辑器 `ThemeEditor`（`theme-tab.tsx` L430 起，`data-testid="theme-editor"`）

只在「当前主题是自定义主题」时出现（内置与企业主题不可编辑）。标题「编辑「{name}」（改动实时预览并自动保存）」。每次改动都调 `updateCustomTheme`，没有保存按钮。

| 分组 | 字段 | 控件与取值 | 写入 |
|---|---|---|---|
| 基本 | 主题名称 | Input | `nameZh` |
| 基本 | 基础模式 | Select：「亮色底」/「暗色底」 | `base` |
| 快速配色方案 | 5 个预设按钮 | `emerald`「翠绿」、`ocean`「深海」、`amber`「琥珀」、`violet`「紫罗兰」、`slate`「石板」；toast「已应用配色方案」 | 覆盖 8 个变量：`--primary`、`--primary-foreground`、`--background`、`--foreground`、`--card`、`--card-foreground`、`--destructive`、`--border` |
| 颜色（6 组 32 项） | 每项：取色器 + 十六进制输入（aria 为中文标签，缺省显示 `#888888`） | 见下表 | `variables['--<key>']` |
| 视觉效果 | 动画速度 | Select：none「无动画」/ slow「缓慢」/ normal「正常」/ fast「快速」 | `animationSpeed` |
| 视觉效果 | 背景效果 | solid「纯色」/ gradient「渐变」/ mesh「网格」/ noise「噪点」/ particles「粒子」 | `backgroundType` |
| 视觉效果 | 渐变方向（渐变类背景时） | Select：to-t「至上」、to-tr「至右上」、to-r「至右」、to-br「至右下」、to-b「至下」、to-bl「至左下」、to-l「至左」、to-tl「至左上」、radial「径向」、conic「锥形」。类型与校验允许的 `from-*` 值编辑器不提供 | `gradientDirection` |
| 视觉效果 | 渐变颜色（至少 2 个） | 3 个颜色槽（aria `渐变颜色 N`，placeholder `颜色 N`，默认 `#10b981` / `#3b82f6` / `#8b5cf6`） | `gradientColors` |
| 视觉效果 | 噪点透明度（v） | 滑块 0–0.15，步长 0.005，默认 0.03（aria「噪点透明度」） | `noiseOpacity` |
| 视觉效果 | 粒子密度（v） | 滑块 0–100，步长 5，默认 30（aria「粒子密度」） | `particleDensity` |
| 表面透明度与毛玻璃 | 表面透明度（v，1=不透明) | 滑块 0–1，步长 0.01（aria「表面透明度」） | `surfaceTransparency` |
| 表面透明度与毛玻璃 | 毛玻璃模糊（Npx） | 滑块 0–40，步长 1（aria「毛玻璃模糊」） | `backdropBlur` |
| 排版设置 | 字体风格 | Select（placeholder「选择字体风格」），选项见 5.1 字体表 | `fontFamily` |
| 布局参数 | 圆角大小（v rem） | 滑块 0–1.5，步长 0.05（aria「圆角大小」） | `radius` |
| 布局参数 | 字号（v px，缩放整体界面） | 滑块 13–20，步长 1（aria「字号」） | `fontSize` |
| 布局参数 | 间距基准（v rem） | 滑块 0.2–0.35，步长 0.005（aria「间距基准」） | `spacing` |
| 高级选项 | 自定义 Body 类名 | Input，placeholder「可选，用于添加额外 CSS 类」 | `bodyClass` |

可编辑颜色（`EDITABLE_COLOR_GROUPS` L147-154、`EDITABLE_COLOR_LABELS` L157-190）：

| 组 | 令牌 → 标签 |
|---|---|
| 核心颜色 | primary「主色」、primary-foreground「主色前景」、background「背景色」、foreground「文字色」 |
| 表面颜色 | card「卡片背景」、card-foreground「卡片文字」、popover「弹出层背景」、popover-foreground「弹出层文字」 |
| 辅助颜色 | secondary「次要色」、secondary-foreground「次要前景」、muted「弱化背景」、muted-foreground「次要文字」、accent「强调色」、accent-foreground「强调前景」 |
| 表单与边框 | border「边框色」、input「输入框色」、ring「焦点环」、destructive「危险色」、destructive-foreground「危险前景」 |
| 侧边栏 | sidebar「侧边栏背景」、sidebar-foreground「侧边栏文字」、sidebar-primary「侧边栏主色」、sidebar-primary-foreground「侧边栏主前景」、sidebar-accent「侧边栏强调」、sidebar-accent-foreground「侧边栏强调前景」、sidebar-border「侧边栏边框」、sidebar-ring「侧边栏焦点环」 |
| 图表颜色 | chart-1 … chart-5「图表 1」…「图表 5」 |

快速配色方案的取值（primary / primary-foreground / background / foreground / card / card-foreground / destructive / border）：

| 方案 | 值 |
|---|---|
| 翠绿 | `#10b981` / `#052e16` / `#0a0a0a` / `#fafafa` / `#171717` / `#fafafa` / `#f87171` / `#3f3f46` |
| 深海 | `#3b82f6` / `#ffffff` / `#0f172a` / `#f1f5f9` / `#1e293b` / `#f1f5f9` / `#ef4444` / `#334155` |
| 琥珀 | `#f59e0b` / `#ffffff` / `#1c1917` / `#fafaf9` / `#292524` / `#fafaf9` / `#ef4444` / `#44403c` |
| 紫罗兰 | `#8b5cf6` / `#ffffff` / `#0d0b14` / `#faf5ff` / `#1e1a2e` / `#faf5ff` / `#f43f5e` / `#2d2640` |
| 石板 | `#64748b` / `#ffffff` / `#0f172a` / `#f8fafc` / `#1e293b` / `#f8fafc` / `#ef4444` / `#334155` |

五个方案都是深色背景，套用后不会自动把「基础模式」改成暗色底（静态推导，未运行验证）。

### 5.6 首帧脚本：`init-script.ts`（43 行）

`buildThemeInitScript(storageKey)` 生成一段 ES5 立即执行函数，由 `layout.tsx` 内联到 `<head>`（见 1.1）。步骤：

1. 读 `localStorage[storageKey]` 的 zustand 信封，取 `state.themeId`、`state.customThemes`。
2. `'scheduled'` → `'light'`；`'system'` → 按 `prefers-color-scheme` 得 `dark` / `light`。
3. 在 `<html>` 上设 `data-theme`、`colorScheme`，切换 `dark`（自定义主题看 `base === 'dark'`；内置看是否 `dark` / `high-contrast`）、`high-contrast`、`warm` 三个类。
4. 自定义主题另外写入 `variables`、`--radius`、`font-size`、`--spacing`，以及 `system` / `serif` / `mono` 的 `font-family`。

与 `applyTheme` 的差距（静态推导，未运行验证）：不处理企业主题（它们异步加载）；不预置背景 / 动画 / 毛玻璃 / `bodyClass`；`geist` 不写 `font-family`；mono 字体栈少了 `var(--font-geist-mono)`。这些差距会在 `ThemeProvider` 首次 effect 后被补齐，表现为首帧与稳定态之间可能有一次轻微跳变。

### 5.7 `applyTheme(theme, {root?})`（`apply.ts` L66-180）

每次先 `clearInlineTheme`（清掉上次写入的内联变量、`--radius`、`--spacing`、`font-size`、`font-family`、下列全部 `data-*` 属性、body 上的效果类以及 `data-body-class` 记录的类），再按顺序写入：

| 目标 | 写入 |
|---|---|
| `<html>` 类 | `dark`（`base === 'dark'`）、`high-contrast`（`id === 'high-contrast'`）、`warm`（`id === 'warm'`） |
| `<html>` 属性 / 样式 | `data-theme = id`；`style.colorScheme = base`；`variables` 里以 `--` 开头的每一项；`--radius: {radius}rem`；`font-size: {fontSize}px`；`--spacing: {spacing}rem`；`font-family` |
| 动画 | `data-animation-speed`（默认 `normal`）；body 类 `animate-none` / `animate-slow` / `animate-fast` |
| 背景 | `data-bg-type`（默认 `solid`）。gradient：body `bg-gradient`、`--gradient-dir`（默认 `to-br`）、`--bg-gradient-start/mid/end`（需 ≥2 个颜色）；mesh：body `bg-mesh`、`--bg-mesh-color-1/2/3`；noise：body `bg-noise`、`--bg-noise-opacity`（默认 0.03）；particles：body `bg-particles`、`--bg-particle-density`（默认 30） |
| 表面 | `data-surface-transparency` + `--surface-transparency`（默认 1），`< 0.95` 时 body 加 `glass-surfaces`；`data-backdrop-blur` + `--glass-blur: {n}px`（> 0 时）；`data-noise-opacity`、`data-particle-density` |
| 自定义类 | `bodyClass` → `data-body-class` 属性 + body 类 |

`MANAGED_TOKENS = ['--radius', '--spacing']`（L18）。`clearTheme()`（L186-194）全部清除。

### 5.8 企业主题注入

| 点 | 内容 |
|---|---|
| 客户端 | `ThemeProvider` 挂载时请求一次 `GET /api/dashboard/theme`（`credentials: 'same-origin'`）；404 / 非 2xx / 异常 → `setEnterpriseConfig(null)`；不合法的企业主题逐个跳过并 `console.warn('[theme] skip invalid enterprise theme:', msg)`。`disableEnterprise` prop 可关闭 |
| 服务端（`route.ts`） | `GET`，`force-dynamic`，**没有鉴权** |
| 配置来源（先命中先用） | 环境变量 `AGENTTEAMS_THEME_CONFIG` 指向的文件 → `<cwd>/theme.config.json` → `<cwd>/public/theme.config.json` |
| 环境变量覆盖 | `AGENTTEAMS_DEFAULT_THEME`；`AGENTTEAMS_THEME_LOCKED === 'true'` |
| 文件格式 | 数组、`{themes, defaultTheme, locked}`、或单个主题对象（有 `id` + `base`） |
| 响应 | `{ themes, defaultTheme: env \|\| 文件 \|\| null, locked: env \|\| 文件 === true, warnings?: string[] }`；无文件且无环境变量 → 404 `{error: 'no theme configuration'}`；无文件但有环境变量 → `{themes: [], defaultTheme, locked}`；JSON 非法 → 500 `{error: 'theme.config.json is not valid JSON'}` |
| 示例 | `theme.config.example.json`：主题 `brand` / "Enterprise Brand" /「企业品牌」/ light，`--primary #1677ff`、`--primary-foreground #ffffff`、`--ring #1677ff`，`radius 0.5`，`defaultTheme: "brand"`，`locked: false` |
| 锁定效果 | `locked` 且有 `defaultTheme` 时强制使用该主题；`setThemeId` 失效；header 主题按钮与设置里的卡片 / 新建 / 导入 / 删除全部禁用 |

### 5.9 导入导出与校验（`config.ts`）

导出格式（`exportTheme`）：`{ kind: 'agentteams-dashboard-theme', version: 1, theme: {…只含已设置字段} }`，格式化 JSON。导入（`parseExportedTheme`）接受该信封或裸主题对象。`slugifyThemeId(name, taken)`：转小写、非字母数字换成 `-`、最长 40、空则 `custom-theme`、重名追加 `-2`、`-3`…。

校验错误文案（`normalizeThemeDefinition`，抛 `ThemeConfigError`）：

| 条件 | 文案 |
|---|---|
| 不是合法 JSON / 不是对象 | 「文件不是合法的 JSON」/「主题文件必须是 JSON 对象」/「主题配置必须是 JSON 对象」 |
| id | 「主题 id 只能包含小写字母、数字、"-" 和 "_"，且以字母/数字开头」 |
| base | 「主题 base 必须是 "light" 或 "dark"」 |
| variables | 「variables 必须是对象」；「CSS 变量名必须以 "--" 开头: {key}」；「CSS 变量值必须是非空字符串: {key}」（值最长 256） |
| 数值 | 「radius 必须是数字 (rem)」「fontSize 必须是数字 (px)」「spacing 必须是数字 (rem)」（合法数字会被夹到范围内，不报错） |
| 枚举 | 「fontFamily 必须是 geist / system / serif / mono 之一」「animationSpeed 必须是 … 之一」「backgroundType 必须是 … 之一」「gradientDirection 必须是 … 之一」 |
| 渐变颜色 | 「gradientColors 必须包含至少 2 个颜色值」；「gradientColors 中的值必须是合法的 CSS 颜色: {c}」（只认 `/^[#a-fA-F0-9]{3,8}$/` 或以 `oklch` 开头，`rgb()` / 颜色名会被拒） |
| 范围 | 「surfaceTransparency 必须是 0 到 1 之间的数字」「backdropBlur 必须是 0 到 40 之间的数字 (px)」「noiseOpacity 必须是 0 到 1 之间的数字」「particleDensity 必须是 0 到 100 之间的数字」 |
| bodyClass | 「bodyClass 必须是合法 CSS 类名（字母开头，最多 64 字符）」（正则 `/^[a-zA-Z_][a-zA-Z0-9_-]*$/`，只能一个类） |

`name` 缺省取 `id`，超过 64 截断。

### 5.10 移植判断

| 原机制 | Vben 5 现状 | 建议 |
|---|---|---|
| light / dark / 跟随系统 | Vben preferences 自带 | 直接用 Vben 的 |
| `warm`、`high-contrast` | 无 | 作为附加 CSS 类挂到 `<html>`，令牌表照搬 5.2；`high-contrast` 的 focus 轮廓规则要带上 |
| 状态色令牌 `--status-*` | 无 | 必须保留，`StatusDot` / 徽章 / 图表都依赖（见 7.1） |
| 自定义主题编辑器（32 色 + 效果 + 排版） | Vben 只有主色、圆角等少量项 | 工作量大。两种做法：整体照搬（store + `applyTheme` + 编辑器，令牌名需与 antdv-next / Vben 的变量做映射），或者明确砍掉并记录为已知差异。由项目方决定 |
| 企业主题与锁定 | 无 | 依赖 Next 服务端读文件；Vben 侧需要等价的静态 JSON 或后端接口 |
| 首帧脚本 | Vben 有自己的首屏主题处理 | 若保留自定义主题，需要在 `index.html` 里加等价内联脚本 |
| header 主题循环按钮 | Vben 有明暗切换按钮 | 原按钮是三态循环（light → dark → high-contrast），不含 `warm` |
| 持久化 key `agentteams-theme` | Vben 用自己的 preferences key | 不需要兼容旧 key（新应用），除非要求同域平滑迁移 |

## 6. 插件系统

### 6.1 一句话结构

插件 = 一个 `plugin.json` 清单 + 一个导出 `activate(api)` 的 JS 模块。宿主把 `DashboardPluginApi` 交给 `activate`，插件用它往 5 个扩展点「登记」React 组件；宿主组件从 `useExtensionStore` 读登记结果并渲染。**没有代码级沙箱**（无 iframe / Worker / 权限拦截），所谓 sandbox 只是每个插件一份独立的持久化 store。

### 6.2 文件清单

| 文件 | 行数 | 作用 |
|---|---|---|
| `src/lib/plugins/types.ts` | 267 | 类型与常量：`PLUGIN_API_VERSION = 1`、`EXTENSION_POINTS`、清单/贡献/API 类型、`pluginSectionId()` / `parsePluginSectionId()` / `isPluginSectionId()` |
| `src/lib/plugins/api.ts` | 161 | `createPluginApi({manifest, trackUnregister})`；`DASHBOARD_VERSION = package.json version` |
| `src/lib/plugins/manager.ts` | 431 | `PluginManager` 单例 `pluginManager`：初始化、安装、启停、卸载、热重载 |
| `src/lib/plugins/registry.ts` | 125 | `usePluginRegistry`（持久化 key `agentteams-plugins`，只存 `installedUrls`、`disabledIds`） |
| `src/lib/plugins/extension-store.ts` | 150 | `useExtensionStore`（不持久化）与 5 个读取 hook |
| `src/lib/plugins/manifest.ts` | 141 | `validatePluginManifest`、`validateContributionId` |
| `src/lib/plugins/semver.ts` | 157 | 自带的最小 semver 匹配器（见 6.5） |
| `src/lib/plugins/loader.ts` | 77 | 运行时 `import(url)`、取清单、djb2 哈希 |
| `src/lib/plugins/host.ts` | 52 | 在 `window.__AGENTTEAMS_DASHBOARD_HOST__` 暴露 `{version, pluginApiVersion: 1, React, ReactDOM, events}` |
| `src/lib/plugins/event-bus.ts` | 41 | mitt 事件总线，宿主与全部插件共用 |
| `src/lib/plugins/sandbox.ts` | 43 | 每插件独立 zustand store，key `agentteams-plugin-state:<id>`；`purgePluginState(id)` |
| `src/lib/plugins/server-package.ts` | 201 | 服务端解 zip 包到 `public/plugins/<id>/` |
| `src/plugins/index.ts` | 27 | `BUNDLED_PLUGINS = [monitor-panel, wen-tian]`，各带 `load: () => import('./<name>')` |
| `src/components/plugins/*.tsx` | — | 宿主渲染组件（见 6.7） |
| `src/components/dashboard/sections/plugins/plugin-gallery.tsx` | 151 | 设置 → 插件 里的画廊 |
| `src/app/api/dashboard/plugins/route.ts`、`[id]/route.ts` | 118 / 35 | 服务端插件包的列出 / 上传 / 删除 |
| `tools/create-dashboard-plugin/` | — | 第三方插件脚手架（Vite 模板 + `vite-plugin-host-react.mjs` 把 `react` 别名到宿主实例）。**内容未细读**，仅确认其存在与用途 |

### 6.3 五个扩展点

| 扩展点 id | 中文标签（`EXTENSION_POINT_LABELS`） | 贡献类型与字段 | 登记方法 | 宿主渲染位置 |
|---|---|---|---|---|
| `sidebar-menu` | 侧边栏菜单 | `MenuItemContribution { id, label, icon?（lucide 名）, target, order? }`；`target` 三选一：`{type:'plugin-route', routeId}` / `{type:'section', sectionId}` / `{type:'href', url}` | `registerMenuItem` | `PluginNavItems`，**只挂在 `settings/management-tab.tsx:30`**（设置 → 管理），并不在主侧边栏 |
| `route` | 独立页面 | `RouteContribution { id, title, component: ComponentType<{pluginId}> }` | `registerRoute` | `PluginRouteView`，`agent-teams-dashboard.tsx:475`，section id 形如 `plugin-route:<pluginId>/<routeId>` |
| `dashboard-widget` | 仪表盘组件 | `WidgetContribution { id, title, component, size?: 'sm'\|'md'\|'lg', order? }` | `registerWidget` | `PluginWidgetsGrid`，`sections/overview-section.tsx:564` |
| `detail-panel` | 详情面板区块 | `DetailBlockContribution { id, entity: 'worker'\|'team'\|'manager'\|'human', component: ComponentType<{entity}>, order? }` | `registerDetailBlock` | `PluginDetailBlocks` —— **全仓无非测试引用，实际从不渲染**（静态推导） |
| `toolbar` | 工具栏按钮 | `ToolbarButtonContribution { id, label, icon?, onClick?, component?, order? }` | `registerToolbarButton` | `PluginToolbarButtons`，`header.tsx:252` |

通用入口 `registerComponent(point, contribution)`；未知扩展点报「插件 {id}: 未知扩展点 "{point}"」。排序规则：`order ?? 0` 升序，再按 `registeredAt`（`sortContributions`）。同一插件同 id 重复登记为覆盖（upsert）。

### 6.4 `DashboardPluginApi`（`api.ts`）

| 成员 | 行为 |
|---|---|
| `pluginId` / `dashboardVersion` / `pluginApiVersion` | 标识信息 |
| `registerMenuItem` / `registerRoute` / `registerWidget` / `registerDetailBlock` / `registerToolbarButton` / `registerComponent` | 清单若声明了 `extensionPoints`，登记未声明的点会抛「插件 {id}: 清单未声明扩展点 "{point}"，请在 plugin.json 的 extensionPoints 中添加」；贡献 id 非法抛「插件 {pluginId}: 扩展项 id 非法（允许字母、数字、"-"、"_"）」；登记后记录反注册函数，停用时倒序执行 |
| `events { on, off, emit }` | 共享 mitt 总线。宿主事件：`host:plugin-activated`、`host:plugin-deactivated`、`host:plugin-error`、`host:section-changed`；插件事件约定 `<plugin-id>:<event>` |
| `store { getState, setState, subscribe }` | 该插件专属持久化 store（localStorage `agentteams-plugin-state:<id>`） |
| `http { fetch, get, post }` | 经 `apiUrl(path)` 走同源、`credentials: 'same-origin'`；失败抛 `GET {path} 失败: HTTP {n}` / `POST {path} 失败: HTTP {n}` |
| `dashboard.navigate(sectionId)` | `useSectionStore.setActiveSection` |
| `dashboard.toast` | sonner |
| `dashboard.getClusterStatus / getVersion / listWorkers / listTeams / listManagers / listHumans / listBuckets / listObjects / uploadObject / getDownloadUrl / presignDownloadUrl / presignUploadUrl` | 分别映射 `agentteamsApi.getStatus / getVersion / listWorkers / listTeams / listManagers / listHumans / listBuckets / listObjects / uploadObject / downloadObjectUrl / presignDownload(.url) / presignUpload` |
| `log { info, warn, error }` | 前缀 `[plugin:{id}]`；`info` 实际走 `console.warn`（eslint 禁 `console.log`） |

### 6.5 清单 `plugin.json` 与校验

字段：`apiVersion?`、`kind?`、`id`、`name`、`version`、`description?`、`author?`、`homepage?`、`entry { dashboard?, backend? }`、`dashboardVersion?`、`min_version?`、`extensionPoints?`、`permissions?`（仅展示，不强制）、`dependencies?`。

`validatePluginManifest` 报错文案（`manifest.ts`）：

| 条件 | 文案 |
|---|---|
| 非对象 | plugin.json 必须是 JSON 对象 |
| id 非法 | manifest.id 只能包含小写字母、数字、"-" 和 "_" |
| version 非语义化 | 插件 {id}: manifest.version 必须是语义化版本 (如 1.0.0) |
| 无 entry | 插件 {id}: manifest.entry 缺失 |
| 无 entry.dashboard | 插件 {id}: manifest.entry.dashboard 缺失（Dashboard 插件必须提供 JS 入口） |
| extensionPoints 非数组 | 插件 {id}: extensionPoints 必须是数组 |
| 未知扩展点 | 插件 {id}: 未知扩展点 "{p}"，可选值: sidebar-menu, route, dashboard-widget, detail-panel, toolbar |
| permissions / dependencies 类型错 | 插件 {id}: permissions 必须是字符串数组 / 插件 {id}: dependencies 必须是字符串数组 |
| 版本不满足 | 插件 {id} 需要 Dashboard 版本 {range}，当前为 {version}（range 取 `dashboardVersion`，否则 `>={min_version}`） |

`semver.ts` 支持：`*`、`x` 通配（`1.x`、`1.2.x`）、精确版本、比较符（`>` `>=` `<` `<=` `=`）、`^`、`~`、空格 AND、`||` OR；预发布/构建元数据只做剥离；第四段数字（如 `1.2.4.9` 的热修号）接受并忽略；非法版本恒不满足，空或 `*` 恒满足。

### 6.6 生命周期（`manager.ts`）

`pluginManager.init()`（幂等）依次做：

| 步 | 动作 |
|---|---|
| 0 | `installPluginHost()` 写 `window.__AGENTTEAMS_DASHBOARD_HOST__` |
| 1 | 登记 `BUNDLED_PLUGINS` |
| 2 | 重装持久化的 `installedUrls` |
| 3 | `GET /api/dashboard/plugins` → `{plugins:[{id, manifestUrl}]}`，逐个 `installFromUrl(…, {persist:false})`，失败忽略 |
| 4 | 环境变量 `NEXT_PUBLIC_PLUGIN_DEV_URLS`（逗号分隔） |
| 5 | `activateEnabled()`（不在 `disabledIds` 的全部激活）→ `setReady(true)`；开发环境再起 3000 ms 轮询热重载 |

状态机 `PluginStatus`：`installed` → `enabled` → `active`；`disabled`；`error`。

| 操作 | 行为与报错 |
|---|---|
| `installFromUrl(manifestUrl, {persist=true})` | 取清单（`credentials: 'omit'`，失败「获取 plugin.json 失败: HTTP {n} ({url})」）→ 校验 → 同源同 id 刷新元数据；不同来源同 id 报「插件 id "{id}" 已被占用（来源不同）。请先卸载旧插件。」；未禁用则立即激活 |
| `installFromManifestJson(json, {manifestUrl?, persist=false})` | 入口为相对路径时拒绝：「上传的插件入口必须是绝对 http(s) URL（当前 entry.dashboard = "{entry}"），否则无法加载插件代码。请改用「从 URL 安装」指向完整的插件地址。」；合成来源 `uploaded://{id}/plugin.json` |
| `activate(id)` | 报错：「插件未安装: {id}」「插件 {id}: 入口模块缺少 activate() 导出」「插件 {id}: bundled 来源缺少 load」「插件 {id}: url 来源缺少 manifestUrl」「插件入口模块无效: {url}」；并发保护；失败时清理已登记贡献、状态置 `error` 并保存错误信息、发 `host:plugin-error`、再抛出；加载期间被禁用则放弃并标 `disabled` |
| `deactivate(id)` | 调插件 `deactivate()`（异常吞掉）→ 强制清理全部贡献 → 发 `host:plugin-deactivated` |
| `enable` / `disable` | 改 `disabledIds` 并激活 / 停用 |
| `uninstall(id)` | 服务端包（URL 匹配 `/plugins/<id>/plugin.json`）→ `DELETE /api/dashboard/plugins/<id>`；其余 URL 插件 → 从 `installedUrls` 移除；删记录并清该插件 store |
| `reload(id)` | 停用 → 新 reload token（URL 追加 `?__at_reload=<token>`）→ 若原为 active 则重新激活 |
| 开发热重载 | 轮询入口文件（`no-store`），哈希变了自动 `reload` |

URL 插件的加载方式：`new Function('url','return import(url)')` 动态导入远端 ES 模块，模块内的 `react` / `react/jsx-runtime` 由脚手架别名到 `window.__AGENTTEAMS_DASHBOARD_HOST__.React`，即**与宿主共用同一个 React 实例、同一 JS 上下文、同一 cookie**。

### 6.7 宿主渲染组件（`src/components/plugins/`）

| 组件 | 挂载点 | 行为 |
|---|---|---|
| `PluginNavItems({activeSection, collapsed, onNavClick})` | `settings/management-tab.tsx:30` | 分组 `data-testid="plugin-nav-group"`，标题「插件」；按钮带 `data-nav-section`、`data-plugin-menu-item="{pluginId}:{id}"`；`href` 目标 `window.open(url, '_blank', 'noopener,noreferrer')`，其余调 `onNavClick(sectionId)` |
| `PluginRouteView({sectionId})` | `agent-teams-dashboard.tsx:475` | id 非法「无效的插件页面地址」；找不到「插件页面不存在或插件未启用（{pluginId}/{routeId}）」；正常时 `<h1>{title}</h1>` + 错误边界 + Suspense（`SectionSkeleton`）+ `<Page pluginId>` |
| `PluginToolbarButtons()` | `header.tsx:252` | `data-testid="plugin-toolbar"`；有 `component` 则渲染之（inline 错误边界），否则 ghost 图标按钮 `data-plugin-toolbar-button`，tooltip 为 `label`，点击 `onClick` |
| `PluginWidgetsGrid()` | `sections/overview-section.tsx:564` | `data-testid="plugin-widgets"`，1/2/3 列栅格；`size === 'lg'` 独占整行，`sm` 与 `md` 渲染相同 |
| `PluginDetailBlocks({entity, data})` | 无 | `data-testid="plugin-detail-blocks"`；未挂载 |
| `PluginErrorBoundary({pluginId, pluginName?, variant})` | 以上全部 | inline：「插件「{label}」加载失败」；block：「插件「{label}」渲染失败」+ 错误信息 +「重试」；`data-plugin-error` |
| `plugin-icons.ts` | 菜单与工具栏 | 54 个白名单图标名（activity, alert, archive, bar-chart, bell, book, bot, box, brain, check, clipboard, clock, cloud, cpu, database, eye, file, flag, gauge, git-branch, globe, heart, home, info, layers, layout-dashboard, link, list, lock, mail, map, message-square, network, package, pie-chart, plug, puzzle, rocket, rss, search, server, settings, shield, sparkles, star, target, terminal, trending-up, upload, user, users, wifi, wrench, zap）；未知名回退 Puzzle。**`wen-tian` 登记的 `stethoscope` 不在白名单，实际显示 Puzzle**（静态推导） |

### 6.8 插件画廊 `PluginGallery({onNavigate?})`

位置：设置对话框 → 插件。说明文字「已注册插件与外部插件曝光位。外部插件经插件系统加载后在此展示其贡献（路由 / 小部件 / 菜单项）。」

卡片来源：`BUNDLED_PLUGINS` 的清单 + 扩展 store 里出现过的外部插件 id（外部插件只显示 id，无版本）。每卡显示：名称、`v{version}`、描述、扩展点原始 id、徽章「{n} 项贡献」或「未激活」（只数 menuItems + routes + widgets）、「路由 {firstRouteId}」「菜单项」「小部件」、按钮「打开」（跳 `pluginSectionId(id, firstRouteId)`）。空态「暂无已注册插件」。

注意：画廊本身只做展示与「打开」。安装 / 启停 / 卸载 / 重载 / 上传的管理界面在 `src/components/dashboard/settings/plugins-tab.tsx`（调用 `pluginManager.installFromUrl`:58、上传 `POST /api/dashboard/plugins`:72 后 `installFromUrl(…, {persist:false})`:84、`enable`:111、`disable`:119、`uninstall`:130、`reload`:140），字段见 4 节。`pluginManager.init()` 的唯一调用方是 `src/hooks/use-plugin-system.ts:13`。`installFromManifestJson` 在非测试代码中无调用方。

### 6.9 服务端路由

| 路由 | 鉴权 | 行为 |
|---|---|---|
| `GET /api/dashboard/plugins` | Dashboard 会话（否则 401 `{error:'Unauthorized'}`） | 列出 `<cwd>/public/plugins` 下含 `plugin.json` 的子目录 → `{plugins:[{id, manifestUrl:'{basePath}/plugins/{id}/plugin.json'}]}` |
| `POST /api/dashboard/plugins` | 会话 + level ≥ 3（否则 403 `Forbidden: admin (L3) required`） | 仅 multipart（否则 415「请使用 multipart/form-data 上传插件包」）；400「无法解析上传内容」「缺少 file 字段」「插件包是空文件」「读取插件包失败」；413「插件包超过大小限制（5MB）」；成功 `{manifestUrl}`；清单错误 400；其它 500「上传插件包失败」 |
| `DELETE /api/dashboard/plugins/[id]` | 会话 + level ≥ 3 | `{ok:true}`；400「插件 id 非法」；500「删除插件失败」 |

解包规则（`server-package.ts`）：zip ≤ 5 MB、解压后 ≤ 20 MB；防路径穿越；`plugin.json` 取根目录或最短嵌套路径；入口缺失时按 `dist/main.js`、`dist/index.js`、`dist/main.mjs`、`dist/index.mjs`、`main.js`、`index.js`、`out/main.js`、`build/main.js` 兜底并改写 `plugin.json`。

### 6.10 内置插件 `monitor-panel`（`src/plugins/monitor-panel/`）

| 项 | 值 |
|---|---|
| 清单 | id `monitor-panel`，name「监控面板」，version `1.0.0`，description「示例插件：集群运行状态监控（侧边栏菜单 + 独立页面 + 仪表盘组件）」，author AgentTeams，`dashboardVersion '>=0.2.0'`，extensionPoints `sidebar-menu` / `route` / `dashboard-widget`，permissions `['network']` |
| 路由 | id `monitor`，title「监控面板」，section id `plugin-route:monitor-panel/monitor` |
| 菜单项 | id `monitor`，「监控面板」，icon `activity` |
| 小部件 | id `cluster-health`，「集群健康概览」，size `md`；标题 + 徽章「插件」+ 三个计数；加载中显示「加载中…」 |
| 页面内容 | 标题「集群监控」+ 徽章「示例插件」+「刷新」；错误「数据加载失败：{error}」；三张统计卡 Workers / 团队 / Humans（`status.totalWorkers` / `totalTeams` / `totalHumans`，缺失显示 `--`）；卡片「运行环境」（「部署模式」Kubernetes / Embedded、「Controller 版本」）；卡片「Worker 状态分布」（徽章 `{phase}: {count}`，空态「暂无 Worker 数据」） |
| 数据 | `api.dashboard.getClusterStatus()`、`getVersion()`、`listWorkers()`；挂载时取一次 + 手动刷新，**无轮询**；刷新后发事件 `monitor-panel:refreshed` |

### 6.11 内置插件 `wen-tian`（问天诊断，`src/plugins/wen-tian/`）

文件：`manifest.ts`(24)、`index.tsx`(163)、`diagnostics-page.tsx`(622)、`diagnosis-model-select.tsx`(173)、`diagnosis-report.tsx`(118)、`lib/diagnostics.ts`(302)。

| 项 | 值 |
|---|---|
| 清单 | id `wen-tian`，name「问天诊断」，version `1.1.0`，description「运行时诊断助手：集群健康概览 + AI 日志分析诊断（症状描述 × 实时日志采集 × 可选模型，输出结构化诊断报告），并内置日志收集配置与离线 ZIP 导出。」；扩展点与权限同上 |
| 路由 | id `diagnose`，title「问天诊断」，section id `plugin-route:wen-tian/diagnose` |
| 菜单项 | id `wen-tian-diagnose`，「问天诊断」，icon `stethoscope`（见 6.7 的回退说明） |
| 小部件 | id `wen-tian-health`，「环境健康概览」，size `md`；徽章「问天」、三个计数、按钮「打开问天诊断」→ `navigate('plugin-route:wen-tian/diagnose')` |

页面（`diagnostics-page.tsx`）：

| 区域 | 内容 |
|---|---|
| 页头 | 「问天诊断」+ 徽章「内置插件」；按钮「刷新」「复制报告」（toast「诊断报告已复制到剪贴板」/「复制失败，请手动复制」）；错误「数据加载失败：{msg}」 |
| 概览四格 | Workers（`{n} 运行中`，Running 或 Ready）、团队（`{n} 活跃`）、Humans（`{n} 活跃`）、部署模式（K8s / Embedded / `--`） |
| 数据（挂载 + 刷新） | `getClusterStatus`、`getVersion`、`listWorkers`、`listTeams`、`listHumans`、`api.http.get('/api/agentteams/infrastructure/')` |
| 环境快照 `checks` | id：`deployment-mode`「部署模式」、`version-consistency`「版本信息」、`workers`「Workers」、`teams`「团队」、`humans`「Humans」、`infra`「基础设施」、`severity-rollup`「健康汇总」。只作为 `snapshot` 传给诊断请求与 `buildReport`，页面上不单独成列表 |
| 卡片「AI 日志分析诊断」 | 运行中带 `{pct}%` 徽章。字段见下表 |
| 报告面板 | 标题「AI 诊断报告」`· {model} · {zh-CN 时间}` +「复制报告」；正文 `DiagnosisReport`（最大高 32rem） |

「AI 日志分析诊断」卡片字段：

| 字段 | 控件 | 默认 / 说明 |
|---|---|---|
| 「症状描述 *」 | Textarea | placeholder「例如：Worker 一直 Pending · 团队创建失败 · Matrix 房间没生成 · 模型调用报 429…」；为空时主按钮禁用，toast「请填写症状描述」 |
| 「时间范围」 | Select（aria「日志时间范围」） | `10m`「最近 10 分钟」/ `30m`「最近 30 分钟」/ `1h`「最近 1 小时」（默认）/ `6h`「最近 6 小时」/ `1d`「最近 1 天」 |
| 「容器过滤（可选）」 | Input | placeholder「例如 agentteams-worker」 |
| 「房间过滤（可选）」 | Input | placeholder「例如 Worker」 |
| 「PII 脱敏」 | Switch | 默认开；说明「自动屏蔽手机号、邮箱、API Key、Token 等敏感信息（建议保持开启）」 |
| Matrix 提示 | 文本 | 「已登录 Matrix，诊断与日志包将包含房间消息。」/「未登录 Matrix，将跳过房间消息（仅收集容器日志与 Agent 会话）。」 |
| 「仅收集日志 ZIP」 | 按钮 | 进行中文案「正在收集，请稍候…」 |
| 「诊断模型」 | `DiagnosisModelSelect` | 见下 |
| 「AI 日志分析诊断」 | 主按钮 | 进行中「诊断中…」；提示「按上方配置实时采集容器日志 / Agent 会话 / Matrix 消息，结合症状与环境快照生成结构化诊断报告」；进度条 + 文案（初始「准备中…」，默认「正在收集日志并分析…」） |

两个请求：

| 动作 | 请求 | 细节 |
|---|---|---|
| AI 诊断 | `POST /api/agentteams/wen-tian/logs`（SSE，手工解析 `event:` / `data:` 行，`collectSSE`） | body `{ range, redact, container?, room?, homeserver?（已登录 Matrix 时）, symptom, model?, snapshot }`；已登录 Matrix 时带 `Authorization: Bearer <matrix accessToken>`；事件 `progress {phase, pct, message}`、`chunk {content}`（追加）、`result {answer}`（整体替换，toast「AI 日志分析诊断完成」）、`error {error}`；失败 toast「AI 日志分析诊断失败」；重跑与卸载时 `AbortController.abort()`。服务端门禁 `enforceLevelOnlyRbac(request, 'manage', 'wen-tian', 'logs')` |
| ZIP 导出 | `POST /api/agentteams/debug-log` | body `{ range, redact, container?, room?, homeserver? }` → blob 下载；文件名取 `Content-Disposition`，否则 `agentteams-debug-log-{ts}.zip`；toast「日志包已下载：{filename}」/ 错误信息或「收集日志失败」。服务端门禁 `enforceLevelOnlyRbac(request, 'manage', 'debug-log', 'collect')`；`maxDuration = 300`；上限：时间范围 30 天、容器 100 个、总量 256 MiB、收集 240 s、备注 500 字；包内 `summary.txt`、`matrix-messages/<RoomName>_<roomid>.jsonl`、`agent-sessions/<container>/<session>.jsonl`、`container-logs/<container>.log` + `.state.json` |

`DiagnosisModelSelect({value, onChange, disabled})`：数据来自 `useModelSelection()`（`@/hooks/use-model-selection`）。选项：「默认模型」（副文「服务器配置（AGENTTEAMS_DEFAULT_MODEL），经 AI 网关调用」，值为空串）；分组「已配置的服务商模型」（`{routeName} → {providerName} / {targetModel}`）；分组「内置别名（需配置路由）」（徽章「内置」）；「自定义别名…」切到输入框（aria「诊断模型别名」，placeholder「自定义模型别名，经 AI 网关路由」）+「从列表选择」。提示三种：「使用服务器端默认模型执行诊断；可在「模型管理」添加服务商模型后在此选择。」/「经路由 {routeName} 转发至 {providerName} / {targetModel}」/「内置模型别名，需先在「模型管理」为其配置路由映射，否则调用可能失败。」；告警「模型别名组暂不可用：{sessionIssue}。默认模型与自定义输入仍可使用；以管理员凭据重新登录（Higress Console 轨）后重试即可恢复。」

`DiagnosisReport({content, streaming?})`：`react-markdown` + `remark-gfm`，自定义 h1–h3、段落、列表、链接（新标签页）、引用、分隔线、表格、行内代码、带语言标签与复制按钮（title「复制代码」，成功态 2 s）的代码块；流式时末尾有光标块。

`lib/diagnostics.ts` 其余导出：`buildChecks`（标签「部署模式识别」「组件健康」「版本一致性」「Worker Phase 分布」「团队 / Human 状态」「基础设施连通性」「严重等级汇总」）、`analyzeWorkers`、`buildReport`（markdown，`# 问天诊断报告`，分节 环境 / Worker Phase 分布 / 基础设施 / 检查项）、`RANGE_OPTIONS`、`filenameFromDisposition`。

### 6.12 移植判断

| 类别 | 内容 | 建议 |
|---|---|---|
| 可按普通 Vue 页面/组件移植 | 两个内置插件的 2 个页面 + 2 个总览小部件；画廊（若保留）；`plugin-route:*` 地址 | 做成固定的 vue-router 路由与总览页里的固定卡片；旧 hash `plugin-route:monitor-panel/monitor`、`plugin-route:wen-tian/diagnose` 留别名跳转。两个内置插件本来就直接 import 宿主的 `ui/*`、`useMatrixStore`、`useModelSelection`、`apiUrl`，是普通仓内 React 代码，不依赖「插件隔离」 |
| 本质绑定 React | 对外契约里的 `ComponentType` 贡献、`window.__AGENTTEAMS_DASHBOARD_HOST__` 暴露的 React/ReactDOM、`create-dashboard-plugin` 脚手架、URL 安装 / zip 上传 / 开发热重载 | 现有第三方 React 插件在 Vue 宿主里跑不了，除非加 React-in-Vue 桥或 iframe。这是产品决策，不应静默丢弃——至少在文档里写明「第三方运行时插件本期不支持」 |
| 依赖 Next 服务端 | `/api/dashboard/plugins*`（往 `public/plugins` 写文件） | 纯前端移植无对应后端时整块不可用 |
| 入口位置 | 插件菜单项只在 设置 → 管理 出现 | 移植后若想让「监控面板」「问天诊断」进主菜单，是有意的行为变更，需要确认 |

## 7. 共享展示组件

「引用数」= 非测试文件中 import 该文件的文件数（grep 统计）。「建议对应」是按组件职责给的方向，具体封装以 UI 封装层为准。

### 7.1 `src/components/dashboard/*.tsx`（顶层）

外壳部件（`agent-teams-dashboard`、`header`、`sidebar`、`mobile-sidebar`、`mobile-quick-bar`、`command-palette`、`notification-popover`、`global-work-status`、`connection-banner`、`pending-banner`、`footer`、`settings-dialog`、`workspace-navigation`、`workspace-agent-links`）在第 1–4 节详述，这里只列通用展示件。

| 组件 | 行数 / 引用数 | 用途与 props | 建议对应 |
|---|---|---|---|
| `ApiErrorState` | 53 / 6 | 接口失败整块占位。props `message?`、`onRetry?`。标题「未连接到 AgentTeams Controller」，默认说明「无法连接到 AgentTeams Controller，请检查网络连接和 Controller 地址配置」，按钮「连接设置」（`openSettings()`）、「重试」（无 `onRetry` 时 `queryClient.invalidateQueries()` 全量失效） | antd `Result`（status warning）+ 两个 `Button` |
| `SectionEmptyState` | 71 / 12 | 空态。props `icon?: LucideIcon`、`title`、`description?`、`action?: {label, onClick}`、`className?`；`role="status"`；图标底 `bg-status-info/15` | antd `Empty`（自定义 image + 底部按钮） |
| `SectionErrorBoundary` | 87 / 1 | section 级错误边界。props `sectionName?`。文案「该模块遇到了问题」「"{sectionName}" 渲染时发生错误」+ 错误信息 +「重试」。**chunk 加载失败自愈**：识别 `ChunkLoadError` / `Failed to fetch dynamically imported module` 等，1.5 s 后整页 reload，`sessionStorage['agentteams-chunk-heal']` 限每会话一次 | Vue `onErrorCaptured` 封装 + `router.onError` 里处理动态 import 失败（保留一次性自愈） |
| `SectionHeader` | 48 / 15 | 页头。props `title`、`description?`、`isLive?`（绿色徽章「实时」带呼吸点）、`onRefresh?` + `isRefreshing?`（按钮「刷新」，图标旋转）、`actions?` | Vben `Page` 的 title / description / extra 插槽 |
| `SectionSkeleton` | 14 / 3 | 无 props 的整页骨架（标题条 + 4 卡 + 大块，`shimmer`） | antd `Skeleton` |
| `ConfirmDeleteDialog` | 53 / 4 | props `open`、`onOpenChange`、`resourceType`、`itemName`、`onConfirm`、`isLoading?`。标题「确认删除」，正文「确定要删除{resourceType} "{itemName}" 吗？此操作不可撤销。」，按钮「取消」/「删除」（进行中「删除中...」） | antd `Modal.confirm`（danger）或 `Popconfirm` |
| `CopyButton` | 31 / 10 | props `text`、`className?`、`label = '复制'`、`successLabel = '已复制'`、`disabled?`；6×6 ghost 图标按钮，成功后换绿色对勾；用 `useCopyToClipboard` | antd `Typography` 的 copyable 或自封装按钮 + `useClipboard` |
| `TruncatedId` | 34 / 2 | props `value`、`label`。空或 `-` 显示 `-`；长度 > 16 截成 `前8...后4`；tooltip 显示全文 +「点击复制按钮复制完整 {label}」；右侧 `CopyButton` | `Tooltip` + 复制按钮 |
| `InfoTip` | 40 / 14 | props `children`（说明）、`label`（无障碍名）、`className?`、`iconClassName?`；ⓘ 图标 hover / 聚焦出 tooltip（`max-w-sm text-xs`） | antd `Tooltip` + `InfoCircleOutlined`（表单项可用 `Form.Item` 的 tooltip） |
| `EventDebugInfo` | 49 / 2 | props `eventId`、`revisionCount?`。ⓘ 触发 Popover：「Matrix 事件 ID」+ 完整 id + 复制（label「复制事件 ID」）+「编辑 {n} 次」；`data-testid="event-debug-trigger"` / `event-chain-info`，aria「查看消息详情」 | antd `Popover` |
| `PhaseBadge` | 81 / 19（同文件含 `RuntimeBadge`） | props `kind: 'worker'\|'team'\|'manager'\|'human'`、`phase`、`className?`；标签与配色查 `@/lib/phase-colors` 的 `*_PHASE_LABELS` / `*_PHASE_BADGE_CLASSES`，未知 phase 原样显示 | antd `Tag`（颜色映射表照搬） |
| `RuntimeBadge` | 同上 | props `runtime`、`className?`、`size?: 'default'\|'sm'`、`withTooltip?`；标签 `RUNTIME_LABELS`，图标与说明来自 `getRuntimeMeta(runtime)` | antd `Tag` + `Tooltip` |
| `StatusDot` | 92 / 20 | props `phase`。**颜色 + 形状双编码**：Running / Ready / Active = 绿圆（`status-dot-green`）；Sleeping = 琥珀三角慢闪（4 s）；Pending / Updating = 琥珀三角快闪（1 s）；Failed / Degraded = 红叉（0.8 s）；Stopped 及未知 = 灰方块静止；`role="img"`、`aria-label={phase}`。动画类在 `globals.css:322-352` | 自写小组件（antd `Badge status` 没有形状编码，直接替换会丢色盲友好性） |
| `HealthRing` / `HealthRingCompact` | 123 / 2 | `HealthRing`：`score`(0–100)、`size = 40`、`strokeWidth = 3`、`label?`、`className?`；`HealthRingCompact`：`score`、`size = 28`（线宽 2.5）。颜色 `healthScoreStrokeColor(score)`（`@/lib/agent-health`） | antd `Progress type="circle"`（自定义 strokeColor 与 format）或照搬 SVG |
| `HtmlPreview` | 43 / 5 | props `html`、`title`、`baseHref?`、`className?`。`<iframe srcDoc>`，`sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"`（**故意不含 `allow-same-origin`**），`referrerPolicy="no-referrer"`；`baseHref` 注入 `<base href target="_blank">` | 原样移植为 Vue 组件，sandbox 属性一字不改 |
| `ProjectDagSvg` | 175 / 3 | props `dag: ProjectDag`、`nodeColors: Record<status, {fill, stroke, text}>`、`nodeWidth = 190`、`nodeHeight = 40`、`gapY = 64`、`title?`、`onNodeClick?`、`onStuckNodeClick?`。布局 `layoutProjectDag`、关键路径 `criticalPathOf`（`@/lib/project-dag`）。规则：ready 节点青色虚线框 + 圆点；`blocked` / `revision` 红框 + 闪烁红点，title「{title}（卡住 — 点击定位责任 Agent）」；条件边虚线；关键路径琥珀色 `#f59e0b`；标题超 14 字、负责人超 18 字截断；默认 aria「项目任务依赖图」；每实例独立 marker id | 纯 SVG，原样改写为 Vue 模板；`useId` 换成自增 id |
| `ResourceListMenu` | 31 / 9 | props `label`（aria）、`disabled?`、`items: {label, onSelect, disabled?, destructive?}[]`；触发按钮文字「更多」，点击阻止冒泡 | antd `Dropdown` + menu items（`danger`） |
| `ArtifactsBoxIcon` / `KnowledgeBookIcon` | 45 / 1、48 / 1 | 手绘 24×24 线性图标（stroke 2），props 同 lucide（`size`、SVG 属性）；分别用于「产物」「知识库」导航项 | 原样复制 path 做成 Vue SVG 组件 |
| `KnowledgeGraph3D`（+ `knowledge-graph3d/` 7 个文件） | 734 / 1 | props `G3DGraph { nodes, links, colorFor, isRoot, isDirect, onOpenNode, onSelect?, onExit3D, height? }`；基于 `3d-force-graph`；另导出 `useGraph3DPalette`。**内部实现未细读** | 库与框架无关，逻辑可搬；属于知识库页面的清单范围 |
| `NavBetaBadge` / `NavBetaDot` | 34 / 0 | 渐变「Beta」胶囊与折叠态角标，title「Beta 功能」；当前无引用 | 不需要移植 |
| `topology/topology-canvas.tsx` 的 `TopologyCanvas` | — | 基于 `@xyflow/react` 的拓扑画布；props 未细读，属于拓扑页面的清单范围 | Vue Flow |
| `nav-items.ts`、`use-active-section.ts`、`use-nav-sections.ts`、`workspace.module.css` | 203 / 12、153 / 2、81 / 0、— | 非展示件，见第 2 节 | — |

### 7.2 `src/components/ui/*`（shadcn 风格，基于 Radix）

| 文件 | 行数 / 引用数 | 导出与关键 props | 建议对应 |
|---|---|---|---|
| `button` | 61 / 185 | `Button`、`buttonVariants`；`variant`: default / destructive / outline / secondary / ghost / link；`size`: default(h-9) / sm(h-8) / lg(h-10) / icon(size-9)；支持 `asChild` | antd `Button`（type primary / default / text / link + danger） |
| `badge` | 46 / 99 | `Badge`、`badgeVariants`；`variant`: default / secondary / destructive / outline | antd `Tag` |
| `input` | 21 / 62 | `Input` | antd `Input` |
| `dialog` | 143 / 61 | `Dialog`、`DialogTrigger`、`DialogContent`（`showCloseButton = true`，默认 `sm:max-w-lg`，`max-h-[calc(100dvh-2rem)]` 内部滚动）、`DialogHeader`、`DialogFooter`、`DialogTitle`、`DialogDescription`、`DialogClose`、`DialogOverlay`、`DialogPortal` | Vben `useVbenModal` 或 antd `Modal` |
| `card` | 110 / 43 | `Card`、`CardHeader`、`CardTitle`、`CardDescription`、`CardAction`、`CardContent`、`CardFooter` | antd `Card`（title / extra 插槽） |
| `select` | 185 / 40 | `Select`、`SelectTrigger`（`size`: default / sm）、`SelectValue`、`SelectContent`、`SelectGroup`、`SelectLabel`、`SelectItem`、`SelectSeparator`、`SelectScrollUpButton`、`SelectScrollDownButton` | antd `Select`（OptGroup） |
| `label` | 24 / 38 | `Label` | antd `Form.Item` label |
| `textarea` | 18 / 16 | `Textarea` | antd `Input.TextArea` |
| `alert-dialog` | 157 / 14 | `AlertDialog`、`…Trigger`、`…Content`、`…Header`、`…Footer`、`…Title`、`…Description`、`…Action`、`…Cancel`、`…Overlay`、`…Portal` | antd `Modal.confirm` |
| `tooltip` | 64 / 13 | `Tooltip`、`TooltipTrigger`、`TooltipContent`（`sideOffset = 0`）、`TooltipProvider`（`delayDuration = 0`，即无延迟） | antd `Tooltip`（`mouseEnterDelay` 设 0 才等价） |
| `switch` | 31 / 12 | `Switch` | antd `Switch` |
| `avatar` | 53 / 11 | `Avatar`、`AvatarImage`、`AvatarFallback` | antd `Avatar` |
| `alert` | 66 / 9 | `Alert`、`AlertTitle`、`AlertDescription`；`variant`: default / destructive | antd `Alert` |
| `popover` | 48 / 9 | `Popover`、`PopoverTrigger`、`PopoverContent`（`sideOffset = 4`）、`PopoverAnchor` | antd `Popover` |
| `table` | 116 / 9 | `Table`、`TableHeader`、`TableBody`、`TableFooter`、`TableHead`、`TableRow`、`TableCell`、`TableCaption`（纯 HTML 表格，无排序分页） | antd `Table` 或 Vben `VxeGrid`；简单表可留原生 |
| `tabs` | 66 / 9 | `Tabs`、`TabsList`、`TabsTrigger`、`TabsContent` | antd `Tabs` |
| `progress` | 31 / 7 | `Progress`（`value` 0–100，高 2） | antd `Progress`（`showInfo=false`） |
| `dropdown-menu` | 257 / 6 | `DropdownMenu`、`…Trigger`、`…Content`、`…Group`、`…Label`、`…Item`（`inset?`、`variant?: 'default'\|'destructive'`）、`…CheckboxItem`、`…RadioGroup`、`…RadioItem`、`…Separator`、`…Shortcut`、`…Sub`、`…SubTrigger`、`…SubContent`、`…Portal` | antd `Dropdown` + `Menu` |
| `combobox` | 242 / 5 | 自研（非 Radix）。`ComboboxProps { value, options: readonly string[], onChange, placeholder?, disabled?, allowCustom = true, id?, className?, inputClassName?, ariaLabel?, emptyText = '无候选项' }`；`allowCustom=false` 时只能选候选；未用方向键/悬停指定时回车按自由输入处理 | antd `AutoComplete`（allowCustom）/ `Select showSearch`（不允许自由输入）。行为细节见 `combobox.test.tsx` |
| `skeleton` | 13 / 5 | `Skeleton` | antd `Skeleton` |
| `sheet` | 156 / 4 | `Sheet`、`SheetTrigger`、`SheetContent`（`side`: top / right（默认，`sm:max-w-[480px]`）/ bottom / left；`showCloseButton = true`，关闭按钮读屏文字「关闭」）、`SheetHeader`、`SheetFooter`、`SheetTitle`、`SheetDescription`、`SheetClose`、`SheetOverlay`、`SheetPortal` | Vben `useVbenDrawer` 或 antd `Drawer` |
| `scroll-area` | 58 / 3 | `ScrollArea`、`ScrollBar` | Vben `VbenScrollbar` 或原生滚动 + `.custom-scrollbar` |
| `separator` | 28 / 1 | `Separator` | antd `Divider` |
| `sonner` | 26 / 1 | `Toaster`：主题跟随 `resolvedTheme.base`，底色取 `--popover` / `--popover-foreground` / `--border` | antd `message` / `notification`（全仓 toast 调用点很多，建议包一层 `toast.success / error / info` 适配器） |

移动端触控尺寸约定散落在这些基础件里（`DropdownMenuItem`、`SelectTrigger`、`SelectItem` 小屏 `min-h-11`，`Dialog` 关闭按钮 `size-11`，`ResourceListMenu` 小屏 `h-11`），换 antd 组件后需要单独验收小屏点击区域。

## 8. 全局 store

全部是 zustand。Vben 侧对应 Pinia；带 `persist` 的用 `pinia-plugin-persistedstate` 或 Vben 自带的持久化封装即可。下表里的「持久化 key」是原应用的 localStorage key，新应用不必沿用，但**哪些字段持久化、哪些不持久化**要照搬。

### 8.1 `src/lib/agentteams-store.ts`（279 行）—— `useAgentTeamsStore`

持久化：key `agentteams-store`，`version: 4`（L188-189）。

| 字段 | 类型 | 默认 | 持久化 | 用途 |
|---|---|---|---|---|
| `controllerUrl` | string | `NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL \|\| ''`（空串 = 用服务端环境变量） | 是 | 数据请求附带的 `?controllerUrl=` 覆盖 |
| `isConnected` | boolean | `false` | 否 | 连接横幅、header 状态胶囊、页脚、`GlobalWorkStatus` 是否渲染 |
| `connectionError` | string \| null | `null` | 否 | 连接横幅与设置里的红字 |
| `isChecking` | boolean | `false` | 否 | 「连接中...」、转圈 |
| `settingsOpen` | boolean | `false` | 否 | 设置对话框开关；为真时暂停自动重连 |
| `autoReconnect` | boolean | `true` | 是 | 自动重连开关 |
| `reconnectInterval` | number（ms） | `15000` | 是 | 自动重连周期；页脚显示 |
| `lastConnectedAt` | number \| null | `null` | 是 | 设置里「上次连接」 |
| `connectionLatency` | number \| null | `null` | 否 | 页脚与设置里的延迟 |
| `connectionHistory` | `ConnectionAttempt[]`（`{timestamp, url, success, latency, error}`） | `[]`，最多 5 条（`MAX_HISTORY`，L70） | 否 | 设置里「连接历史」 |
| `taskBoardVisible` | boolean | `true` | 是 | Beta 开关（见 4.7） |
| `classicNavigation` | boolean | `false` | 是 | 无界面、无有效读者（见 2.3） |
| `userLevel` | number | `3` | 否 | 权限等级，由会话探针写入（见 1.2）。**默认值是最高等级**，探针返回前界面按全量可见渲染 |
| `sessionUser` | string \| null | `null` | 否 | header 用户菜单 |

| action | 行为 |
|---|---|
| `setControllerUrl(url)` | 只写值，不自动重测 |
| `checkConnection(): Promise<boolean>`（L97-153） | 置 `isChecking`、清错误 → `GET /api/agentteams/healthz/`（`controllerUrl` 非空时加 `?controllerUrl=<encodeURIComponent>`）→ 响应 2xx 且正文 `trim() === 'ok'`：`isConnected = true`、写 `lastConnectedAt`、`connectionLatency`、历史头插一条成功记录，返回 `true`；否则 `isConnected = false`、`connectionError = '连接失败'`（异常时取 `err.message`）、历史头插失败记录，返回 `false`。延迟用 `performance.now()` 差值取整 |
| `openSettings()` / `closeSettings()` | 写 `settingsOpen` |
| `setAutoReconnect(val)`、`setReconnectInterval(ms)`、`setTaskBoardVisible(val)`、`setClassicNavigation(val)`、`setUserLevel(val)`、`setSessionUser(val)` | 直接写值 |
| `addConnectionAttempt(attempt)` | 历史头插并截到 5 条 |

`migrate`（L198-217）：`controllerUrl === 'http://agentteams-controller.agentteams-system:8090'`（旧硬编码默认）→ 清空；`taskBoardVisible` 为 `undefined` 或 `false` → 强制 `true`。新应用不需要这段迁移。

模块级自动重连（L222-279，在 React 之外，靠 `store.subscribe`）：

| 点 | 规则 |
|---|---|
| 条件 | `autoReconnect && !isConnected && !settingsOpen`（发起检查时再排除 `isChecking`） |
| 启动 | 进入上述条件时 `setInterval(checkConnection, reconnectInterval)`；`startAutoReconnect` 先停后起，幂等 |
| 停止 | 已连接、关闭自动重连、或打开设置对话框 |
| 间隔变化 | 重连期间改 `reconnectInterval` 会重建定时器 |
| 模块初始化 | 仅浏览器端，加载模块时主动调一次 `startAutoReconnect()`，因为订阅只对状态**变化**触发，而初始状态就是「未连接」（源码注释 FUNC-03） |

`checkConnection` 的全部调用点：外壳挂载时一次（`agent-teams-dashboard.tsx:165`）、`ConnectionBanner` 的「重试」（`connection-banner.tsx:42`）、上面的自动重连定时器（`agentteams-store.ts:236`）。后两者只在未连接时才会发生，所以**一旦连上，store 的 `isConnected` 不会再被翻回 `false`**：`useAgentTeamsStatus()` 的 15 s 查询结果没有人读（见 1.4），保存新的 Controller 地址也不会触发重测。也就是说运行中掉线不会出现连接横幅，只会表现为各页面自己的请求失败（静态推导，未运行验证）。移植时建议明确决定是照搬这个行为，还是让健康轮询回写连接状态。

Pinia 移植时这段可以写成 store 外的 `watch` + `setInterval`，或 `useIntervalFn`，但必须是应用级单例，不能挂在某个页面组件上。

### 8.2 `src/lib/section-store.ts`（22 行）—— `useSectionStore`

不持久化。`{ activeSection: string（初值 'overview'）, setActiveSection(sectionId) }`。初值 `'overview'` 会在 `useActiveSection` 首次解析时被覆盖（默认落到 `chat`，见 2.4）。
非 React 调用方：插件 API `dashboard.navigate`、设置「管理」页签、`PendingBanner`、`openChatRoom`、通知跳转（间接，经 hash）。
Vben 对应：`router.push`。这个 store 整体可以由 vue-router 取代，只需要保留一个「section id → 路由」的映射函数给插件 API 与旧 hash 兼容层用。

### 8.3 `src/lib/notification-store.ts`（85 行）—— `useNotificationStore`

持久化：key `agentteams-notifications`，`version: 1`；只持久化最近 `PERSIST_MAX = 20` 条。内存上限 `MAX_NOTIFICATIONS = 50`。

`Notification { id, type: 'success' | 'error' | 'warning' | 'info', title, message, timestamp, read, actionUrl?, roomId?, origin?: 'user' | 'system' }`

| action | 行为 |
|---|---|
| `addNotification(n)` | 生成 uuid、`timestamp = now`、`read = false`、`origin` 缺省 `'user'`；头插并截到 50 |
| `markAsRead(id)` / `markAllRead()` / `clearAll()` | 如名 |
| `unreadCount()` | 未读数 |

跳转规则在 `notification-nav.ts`（见 3.6）。生产者见 1.4。

### 8.4 `src/lib/client-config-store.ts`（148 行）—— 无状态模式的浏览器配置

不是 zustand，是直接读写 localStorage `at_cfg`（`CLIENT_CONFIG_KEY`，L34）的一组函数。

`ClientConfig { matrix_homeservers: string[], controller_urls: string[], controller_token: string, sglang: { enabled: boolean, urls: string[] } }`。管理员密码刻意不存。

| 函数 | 行为 |
|---|---|
| `loadClientConfig()` | 读并解析，失败返回 `null` |
| `saveClientConfig(cfg)` | 整体写入 |
| `updateClientConfig(patch)` | 合并写入（`sglang` 做一层深合并），返回新值 |
| `clearClientConfig()` | 删除 |
| `validateClientAddress(url, kind: 'matrix' \| 'controller' \| 'sglang')` | 错误文案：「不是合法的 URL」「仅支持 http/https」「缺少主机名」「端口非法」「Matrix 地址应为服务器根地址（不带路径）」 |

读者（非测试）：`src/app/page.tsx`、`components/auth/stateless-login-page.tsx`、`settings-dialog.tsx`（经 `client-config-tab.tsx`）、`lib/client-auth-fetch.ts`、`lib/conditional-fetch.ts`。其中 `client-auth-fetch.ts` 每次请求都读一次，把 `controller_token` 加到数据面请求上（见 1.1），所以保存后不用刷新就生效。

### 8.5 `src/lib/capability-probe.ts`（71 行）—— `useCapabilityStore`

不持久化（每次冷启动重新探测）。

| 字段 | 默认 | 含义 | 何时变 |
|---|---|---|---|
| `loopsWrite` | `false` | Controller 是否提供循环写接口 | `probeLoops()`：`GET /api/agentteams/loops/status`（`credentials: 'same-origin'`），状态码不是 404 / 405 即视为存在；异常视为不存在 |
| `projectWrite` | `false` | 任务 / 项目创建接口是否可用 | **恒为 `false`**，源码注释说待上游契约接通后再改 |
| `reviewProtocol` | `false` | 是否见过 v2 结构化块 | `markReviewProtocolSeen()` 置真，会话内不回退 |
| `probedAt` | `0` | 最近探测时间戳 | `probeLoops()` |

`capabilityNote(key)` 降级说明文案：
- `loopsWrite`：「当前 Controller 未提供循环写接口（上游 #1253 未接通）：画布产物可导出 JSON 供 Manager 引用，无法一键下发执行」
- `projectWrite`：「当前未提供任务创建接口：修复派单以结构化指令消息发回房间，由 Manager 消费」
- `reviewProtocol`：「尚未观测到上游 v2 结构化块：审查报告按 Markdown 约定渲染，干预为工具确认二态」

使用方只有 `sections/loops-section.tsx`，外壳不调用。另外，仓库里的 Next 路由只有 `/api/agentteams/workers/[name]/loops/status`，没有 `/api/agentteams/loops/status`，所以这个探针在当前版本下预期得到 404、`loopsWrite` 为 `false`（静态推导，未运行验证）。

### 8.6 外壳依赖的其它 store（定义归属其它清单，这里只列外壳用到的部分）

| store | 文件（行数） | 持久化 | 外壳用到什么 |
|---|---|---|---|
| `useHitlInboxStore` | `src/lib/hitl-inbox.ts`（409） | key `agentteams-hitl-inbox`，`version: 1`，只存 `confirmations`、`resolutions`（`MAX_RESOLUTIONS = 50`） | `selectPendingTally` → `{interventions, approvals, invites, mentionRooms, total}`（L240-262），驱动侧边栏徽标、`MobileQuickBar` 徽标、`PendingBanner`；`pendingChatRoomId` / `pendingProjectKey`（不持久化）是「跳转到某房间 / 某项目」的一次性信箱：`setPendingChatRoomId`、`setPendingProjectKey({id, team?})` 写入，目标页面用 `takePendingChatRoomId()` / `takePendingProjectKey()` 取走并清空 |
| `useMatrixStore` | `src/lib/matrix-store.ts`（124） | key `matrix-store`；存 `homeserver`、`accessToken`、`userId`、`deviceId`、`isLoggedIn`、`syncToken` | 页脚 Matrix 状态（`isSyncing`、`isLoggedIn`）；全局 `/sync`（见 1.4）；「客户端」页签显示账号与撤销设备 |
| `useInviteStore` | `src/lib/matrix-invite-store.ts`（68） | 否 | `invites` 计入待处理数；`pendingInboxJump` / `takePendingInbox()` 是跳到邀请收件箱的一次性信箱 |
| `useRoomMetaStore` | — | — | 命令面板搜索房间名（见 3.3） |
| `useThemeStore` | `src/lib/theme/theme-store.ts`（129） | key `agentteams-theme` | 见 5.3 |
| `usePluginRegistry` / `useExtensionStore` | `src/lib/plugins/registry.ts`、`extension-store.ts` | key `agentteams-plugins`（只存 `installedUrls`、`disabledIds`）/ 不持久化 | 见第 6 节 |
| `SearchContext` | `src/lib/search-context.tsx` | 否（React context，不是 zustand） | header 搜索词（300 ms 防抖后）广播给各页面做本地过滤 |

「一次性信箱」模式是原外壳跨页面传参的主要手段（先写 store，再切 section，目标页挂载后取走）。按路由移植后，这类参数多数可以改成路由 query（`?room=`、`?project=`），与 2.5 的深链形式统一；若保留 store 写法，要注意目标页面已经挂载时也要响应新值。

## 9. i18n 与文案规范

### 9.1 i18n

没有 i18n 层。`package.json` 无 `next-intl` / `i18next` / `react-intl` 等依赖，`src` 内无 `useTranslation` 等调用；`<html lang="zh-CN">`（`src/app/layout.tsx:29`）。界面文案是**硬编码的简体中文**，夹少量英文专有名词保持原样（Workers、Humans、Controller、Matrix、Beta、K8s / Kubernetes / Embedded、MCP 等）。个别基础件残留英文读屏文字：`ui/dialog.tsx:75` 关闭按钮 `sr-only` 为 `Close`，而 `ui/sheet.tsx:88` 是「关闭」。

移植含义：Vben 自带 `$t` 与语言切换；若只交付中文，建议把菜单标题等放进 zh-CN locale，其余页面文案可直接硬编码，并关闭或隐藏语言切换入口，避免出现「切到英文后只有菜单变了」的半成品。

### 9.2 lint 脚本与规则

| 命令（`package.json` scripts） | 实际执行 | 说明 |
|---|---|---|
| `npm run lint` | `eslint . && node scripts/typography-scan.mjs` | 字号扫描是 lint 的硬门禁 |
| `npm run lint:typography` | `node scripts/typography-scan.mjs` | 单独跑字号扫描 |
| `npm run lint:tone` | `node scripts/ai-tone-scan.mjs` | 文案禁词扫描，**不在** `npm run lint` 里，需单独跑 |

**`scripts/typography-scan.mjs`（69 行）**

- 规矩：全站字号只允许三档——标题 `text-sm font-semibold`、正文 `text-sm`、元信息 `text-xs`。
- 检查：`src` 下全部 `.ts` / `.tsx`（含测试文件，跳过 `node_modules`、`.next`）中匹配 `/\btext-\[[^\]]*(px|rem|em|length:)[^\]]*\]/g` 的任意值字号即失败（退出码 1）。
- 豁免：注释行（以 `//`、`*`、`/*` 开头）；含 `typography-scan-allow` 的行（当前 `src` 内 0 处使用）。
- 理由（脚本头注释）：企业主题的 `fontSize` 改的是根字号，px 任意值不跟着缩放。
- 注意：脚本只拦「任意值」，并不拦 `text-lg` / `text-xl` 这类标度类；实际代码里 `SectionHeader` 用 `text-xl`、`ApiErrorState` 用 `text-lg`。所以「三档」是约定，机器只保证「没有写死 px」。
- 可选参数 `--src-dir <dir>`。

**`scripts/ai-tone-scan.mjs`（109 行）**

- 检查：`src` 下 `.ts` / `.tsx`（排除 `*.test.ts(x)`、以 `.` 开头的目录、`node_modules`），非注释行里出现禁词即失败。按整行子串匹配，不区分是不是界面文案。
- 中文禁词（13 个）：智能体、为您、您好、请问、我可以帮您、非常高兴、希望对您有帮助、如有任何问题、请随时告诉我、让我们一起、首先我们需要、综上所述、值得注意的是。
- 英文禁词（7 个）：`I can help`、`I'd be happy to`、`Let me`、`Here's what I can do`、`As an AI`、`Feel free to ask`、`Hope this helps`。
- 可选参数 `--src-dir <dir>`。

由此可读出的文案约定：不用「您」「智能体」，统一说「Agent」/「Worker」；不写客套与总结式套话；提示语直接陈述事实与下一步。移植后的 Vue 代码建议把这两个脚本的扩展名范围加上 `.vue` 后继续用（`Let me` 这类子串在英文注释或变量名里可能误报，原脚本只豁免整行注释）。

### 9.3 eslint 要点（`eslint.config.mjs`）

`eslint-config-next` 的 core-web-vitals + typescript 之上：`@typescript-eslint/no-explicit-any: error`（测试文件关闭）；`no-console: error`，只允许 `console.warn` / `console.error`（所以插件 `log.info` 用的是 `console.warn`）；`no-debugger: error`；未使用变量以 `_` 前缀豁免；`src/components/ui/**` 关闭未使用变量检查；忽略 `examples/**`、`tools/**`、`public/speech/**`、`3end-bot/**`、`.zcode/**` 等。

## 10. 移植时容易丢的东西

原外壳是「一个常驻组件 + 切换 section」，很多行为靠「外壳永远挂着」成立。改成每页一个路由后，下面这些不会自动跟过来。除特别标注外均为静态推导，未运行验证。

### 10.1 必须搬到应用级（不随路由卸载）的副作用

| # | 内容 | 原位置 | 移植落点 |
|---|---|---|---|
| 1 | Matrix `/sync` 长轮询单例：驱动未读数、任务面板、输入中 / 已读回执，与当前页面无关 | `useGlobalMatrixSync`（1.4） | 布局层或应用级 composable，登录后启动一次 |
| 2 | 资源 phase 监视并产生通知（Worker / 团队状态变化） | `usePhaseWatcher`（1.4） | 同上；依赖 workers / teams 的 15 s 轮询常驻 |
| 3 | `window.fetch` 鉴权补丁 + 401 时先探测会话再踢出 | `client-auth-fetch.ts`（1.1） | 请求拦截器；保留「先探测再踢」与 10 s 防抖 |
| 4 | 连接检查 + 模块级自动重连定时器（打开设置时暂停） | `agentteams-store.ts`（8.1） | 应用级单例 |
| 5 | 待处理计数（干预 / 审批 / 邀请 / @我）驱动三处：侧边栏徽标、移动底栏徽标、`PendingBanner` | `usePendingTally`、`hitl-inbox.ts`（8.6） | Pinia getter + 布局层横幅；菜单徽标需要 Vben 菜单的动态 badge |
| 6 | workers / teams / managers / humans 的 15 s 常驻轮询，供徽标、搜索、通知使用 | 外壳挂载的查询（1.4） | 布局层保活，或接受「不在对应页面时徽标不更新」并记录差异 |
| 7 | 每次切页广播 `host:section-changed` 给插件 | `agent-teams-dashboard.tsx` L219-221 | `router.afterEach` |
| 8 | 主题首帧脚本 + 企业主题拉取 | 5.6、5.8 | `index.html` 内联脚本 + 应用启动时请求 |
| 9 | 插件系统初始化 `pluginManager.init()` | `use-plugin-system.ts:13` | 应用启动；插件路由需要动态 `router.addRoute` |
| 10 | `SectionErrorBoundary` 的分包加载失败自愈 | 7.1 | `router.onError` + 路由级错误边界 |

### 10.2 入口与导航上的坑

| # | 内容 | 依据 |
|---|---|---|
| 11 | 「总览」「审计」与**全部插件页面**的入口只在 设置 → 管理 页签，不在侧边栏 | 4.2、2.2 |
| 12 | 默认落地页是「助手」（`chat`），不是总览；上次访问的 section 只写不读 | 2.4 |
| 13 | `files` 没有 hash 映射，刷新后落回 `chat` | 2.1、2.5 |
| 14 | 无法解析的 hash 一律落到 `chat` 并改写为 `#workbench/space`，不是 404 | 2.4 |
| 15 | 等级不够的 section 回退到 `resources`（渲染 `ResourcesSection`），不是 403 页；被「任务看板」开关隐藏的页面仍可直达 | 1.3、4.7 |
| 16 | `chat` / `my-teams` 没有 `<main>` 内边距、没有面包屑、没有页脚，占满高度；其余页面限宽 `max-w-[1440px]` 并带切换动画 | 1.3 |
| 17 | 旧式扁平 hash 与全部深链形式（房间、项目、页签、`?q=`）需要一层兼容重定向 | 2.5 |
| 18 | 跨页面传参靠「一次性信箱」store（`pendingChatRoomId`、`pendingProjectKey`、`pendingInboxJump`），不是 URL | 8.6 |
| 19 | 「创建」菜单只是导航到目标页签，不弹创建对话框 | 3.2 |
| 20 | 键盘：Ctrl/Cmd+1..4 切一级菜单、Ctrl/Cmd+K 聚焦搜索、导航项 ↑ / ↓ / Enter | 1.3 |
| 21 | 全局搜索搜的是实体（任务、项目、循环、Worker、团队、房间、消息全文、审计事件），不只是菜单；Vben 自带搜索只搜菜单 | 3.3 |
| 22 | 移动端底部快捷栏（待处理 / 助手 / 搜索）与移动抽屉 | 3.1 |
| 23 | 独立页面 `replay/[id]`、`tracing-demo` 不经过外壳，需要无布局路由 | 2.7 |

### 10.3 状态与反馈

| # | 内容 | 依据 |
|---|---|---|
| 24 | 通知（铃铛，可持久化、可跳转）与 toast 是两套，很多操作两者都发；通知点击优先跳房间 | 3.6、8.3 |
| 25 | header 的 `GlobalWorkStatus`（进行中 / 待验收 / 异常）仅 `xl` 以上显示，加载中不能显示成 0 | 3.5 |
| 26 | 页脚状态栏：连接、延迟、Controller 地址、上次刷新、重连间隔、Matrix 同步状态 | 3.4 |
| 27 | 「刷新所有数据」按钮失效全部 `agentteams-*` / `matrix-*` 查询 | 1.3 |
| 28 | 侧边栏红点按最近 5 分钟未读通知的关键字归属 | 1.3 |
| 29 | `userLevel` 默认 3（最高），探针返回前按全量渲染；等级未知时导航 fail-open | 8.1、2.1 |
| 30 | 连上之后 `isConnected` 不会自动翻回未连接，运行中掉线没有横幅 | 8.1 |
| 31 | `PendingBanner` 没有关闭按钮 | 3.5 |

### 10.4 设置与主题

| # | 内容 | 依据 |
|---|---|---|
| 32 | 对话框底部「保存」只保存 Controller 地址；其余页签各存各的，且「测试连接」「保存」在所有页签都显示 | 4.1 |
| 33 | 「客户端」页签只在无状态部署出现；Controller 地址字段只对 L1 显示 | 4.1、4.3 |
| 34 | 重连间隔只校验下限 5 秒 | 4.3 |
| 35 | header 主题按钮三态循环不含 `warm`；企业默认主题只在已存 id 为 `system` 时采用；`/api/dashboard/theme` 无鉴权 | 3.2、5.3、5.8 |
| 36 | `--status-*` 语义色与对比度约束；`high-contrast` 的 focus 轮廓 | 5.2 |
| 37 | `workspace.module.css` 对卡片、页签、表格、输入框做的全局收敛 | 1.3 |
| 38 | `StatusDot` 用颜色 + 形状双重编码；`HtmlPreview` 的 iframe sandbox 不带 `allow-same-origin` | 7.1 |

### 10.5 依赖 React 或 Next 服务端、无法原样带走的部分

| # | 内容 | 依据 | 需要的决定 |
|---|---|---|---|
| 39 | 第三方插件契约：插件导出 React 组件，运行时 `import(url)` 并共用宿主 React | 6.12 | 内置插件改写成 Vue；第三方插件要么放弃，要么另立 Vue 版契约 |
| 40 | 插件 zip 上传解压到 `public/plugins` | 4.8、6.9 | 需要后端等价接口 |
| 41 | 自更新（热补丁 + 进程重启） | 4.9 | 独立部署的前端没有对应物 |
| 42 | 更新检查的三个请求没走 `apiUrl()`，子路径部署下地址不对 | 4.9 | 移植时顺手修正 |
| 43 | 企业主题读服务端文件 | 5.8 | 静态 JSON 或后端接口 |
| 44 | 页面版本号来自 `NEXT_PUBLIC_*` 构建变量 | 4.9 | Vite `define` 注入 |

### 10.6 可以不移植的死代码

| 内容 | 依据 |
|---|---|
| `classicNavigation` 开关（持久化但无界面）与 `use-nav-sections.ts` | 2.3 |
| `WorkspaceAgentLinks`、`NavBetaBadge` / `NavBetaDot` | 3.1 |
| `sectionMap` 里不可达的 `workers` / `teams` 键 | 2.2 |
| `detail-panel` 插件宿主（从未挂载）；`stethoscope` 不在插件图标白名单内 | 6.3、6.7 |
| `useAgentTeamsStatus()` 的 15 s 健康轮询（结果无人读取） | 1.4 |
| `capability-probe` 的 `projectWrite`（恒为 false）；`probeLoops` 指向的路由在本仓库不存在 | 8.5 |
| `agentteams-store` 的 `migrate` | 8.1 |

### 10.7 文案

没有 i18n 层，全部是硬编码简体中文（9.1）。移植后若接入 Vben 的 i18n，标签原文以本报告各表为准；`lint:tone` 的禁用词表与排版规则（9.2）是否沿用到新仓库需要项目方确认。
