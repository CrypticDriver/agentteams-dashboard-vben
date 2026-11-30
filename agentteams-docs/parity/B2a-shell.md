# B2a · 外壳（入口鉴权门 + 应用级运行时 + 页内外壳 + 导航）对照清单

范围：源 `ref/dashboard/src/app/{layout,page}.tsx`、`components/client-auth-installer.tsx`、`components/auth/**`、`components/setup/**`、`components/dashboard/` 顶层的外壳与导航文件、`components/dashboard/sections/chat/{room-info,agent-conversations,format,room-builders}.ts`、`components/dashboard/sections/loops-section.tsx` 里的草稿存取 → 目标 `apps/web-antdv-next/src/agentteams/` 下的同名路径，以及 `shell/**`、`core/runtime.ts`、`core/runtime-context.ts`、`core/query-client.ts`（下文路径都省略 `apps/web-antdv-next/src/agentteams/` 前缀）。功能点编号对应 `inventory/02-shell-nav-settings-plugins.md` 的 §1（入口）、§2（导航）、§3（页头/页脚/横幅）、§10（易丢清单）。

`components/dashboard/` 顶层的其余文件（`section-*`、`settings-dialog*`、`status-dot`、`health-ring*` 等）属于 B3 / B2b，不在本清单内。

通用约定（下表不再逐行重复）：

- 路径 1:1：`foo.tsx` → `foo.vue`，`*.test.tsx` → `*.test.ts`；一个源文件既有组件又有纯逻辑导出时，纯逻辑放同名 `.ts`（`command-palette.ts`、`workspace-navigation.ts`、`agent-teams-dashboard.ts`）。
- `lucide-react` → `@lucide/vue`；`fetch` → `@/core/request` 的 `atFetch`；zustand store → `@/core/zstore`（`useXStore(selector)` 返回 `ComputedRef`）；`@tanstack/react-query` → `@tanstack/vue-query`。
- 回调 prop `onXxx` → `defineEmits`；`ref` 转发 → `defineExpose`。
- Tailwind 类名、文案、`data-*`、`aria-*` 逐字与源一致。
- `window.location.hash` 的读写 → `@/core/router-bridge` 的 `getHash()` / `setHash()`（虚拟 hash，由当前路由推出）；测试里用 `shell/test-router.ts` 的 `setupTestRouter()` 起一份带路由桥的内存路由。
- `useEffect(…, [])` → `onMounted` / `onBeforeUnmount`；带依赖的副作用 → `watch`（需要立即执行的带 `immediate`）。
- 状态一栏：`已转写` = 行为逐条一致；`已转写-有偏差` = 行为保留但落点或实现方式变了，偏差写在备注里并汇总在第 2 节。

## 1. 对照表

### 1.1 应用入口与鉴权门（盘点 §1.1–§1.2）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| app/layout.tsx | core/query-client.ts（`installAgentTeams`）、shell/at-page.vue | 全局 Provider：vue-query（`QueryClient` 缺省项照原版 query-provider）、主题（`ensureThemeInstalled()`）、缺省会话适配器；`<ClientAuthInstaller />` 的职责 | 已转写-有偏差 | 没有 `<html>` / `<body>` 外壳与 metadata（宿主的）；`<Toaster>` 不渲染（`@/core/toast` 走宿主的消息组件）；`ThemeProvider` 包裹 → 每个入口调 `ensureThemeInstalled()` |
| components/client-auth-installer.tsx | components/client-auth-installer.vue | 挂载时装好客户端鉴权；不渲染任何东西 | 已转写-有偏差 | 原版给 `window.fetch` 打补丁；转写后请求都走 `atFetch`（鉴权头、401 弹回在 `@/core/request` + `@/core/session` 里），这里只确保缺省会话适配器已安装，不碰 `window.fetch`。组件没有 `<template>`（`setup` 返回 `() => null`，等价原版 `return null`）。外壳不渲染它（`installAgentTeams` 已做同一件事），保留是为了路径 1:1 |
| app/page.tsx（状态机） | shell/entry-gate.ts | `/api/agentteams/mode` 探测 → `authMode`；探测本身失败按有状态模式、直接到登录页（不落「后端不可达」）；无状态：`/api/auth/session`，已登录写 `userLevel`（缺省 1）与 `sessionUser` 再查 `setup/status`，`reason === 'unreachable'` 或请求抛错 → 「后端不可达」，否则未登录并算 `staticReason`（`invalid` / 弹回的 `unauthorized` / null）、`staticDetail`、`dataPlaneRejected`，`defaultHomeservers` 取自 `/mode`；有状态：未登录读 `?setup=1`（`forceSetup`）与 `from=data401`（`dataPlaneRejected`）后查 `setup/backends`（`configured === false` 或强制 → 先配后端；请求失败时仅强制才配），已登录写 `userLevel`（缺省 3）与 `sessionUser` 再查 `setup/status`（失败按已完成）；render 分支顺序：不可达 → 加载中（不渲染）→ 无状态登录 → 后端配置 → 登录 → 首次启动向导 → 外壳 | 已转写-有偏差 | 原版是 `Home` 组件里的 state，整个应用只挂一次；转写后每个路由页面各有一份外壳，所以做成模块级单例：`ensureEntryGate()` 全应用只探测一次，`useEntryGate()` 返回 `{ ready, state, view }`。render 分支搬成纯函数 `entryGateView()`。新增开关 `setEntryGateEnabled()`（见下一行） |
| （无） | core/query-client.ts 的 `entryGate` 选项 | 宿主自己管登录时 `installAgentTeams(app, { router, entryGate: false })`：门恒为就绪、不发探测请求 | 新增 | 任务指定的接口。关门后会话由宿主的会话适配器提供，等级与用户名还要由宿主写进 `useAgentTeamsStore`（见 `host-menu.md` 第 7 节）；这条路径只测了开关本身，没有端到端验证 |
| app/page.tsx（各分支界面） | shell/entry-gate-view.vue | 「后端不可达」卡片（图标、标题、说明、「重试」= 整页刷新）；无状态登录页（`reason` / `detail` / `defaultHomeservers` / `fromData401`）；后端配置页（`reconfigure = forceSetup`）；登录页（`dataPlaneRejected`）；首次启动向导；登录成功 / 配置完成 / 向导完成 → `window.location.reload()` | 已转写-有偏差 | 原版这些界面独占视口；这里页面嵌在宿主布局的内容区，所以 Teleport 到 body、`position: fixed; inset: 0; z-index: 900`（高于 Vben 布局的 199–202，低于 antd 弹层的 1000），根节点带 `at-root`。同一时刻有多份外壳（keep-alive 标签页、布局 + 页面）时只由排在最前的持有者渲染一份 |
| app/page.tsx（渲染外壳） | shell/at-page.vue | 门未放行：不渲染页面、不启动运行时，只渲染门的界面；放行：占用运行时（卸载时释放）并渲染外壳；门由未放行变放行时才占用，变回时释放；切换 section 不重复占用 | 已转写-有偏差 | 运行时见 1.2。回放页（原版 `app/replay/[id]`，独立路由，没有外壳也没有门）在这里不等门、不套外壳、不占用运行时；只有取回放包被拒（401）时才显示门，登录后回到回放（见 `C9c-replay.md`）。三个分支的根都是单个元素：门未放行的分支是一个空的 `<div class="at-page-gate">`，门的界面在它里面并传送到 body（原因见 2.4） |
| app/page.tsx（401 弹回只弹一次） | core/request.ts、core/session.ts（基础阶段已有，本任务未改） | 弹回：`core/session.ts` 的 `bounceToEntry()`；`?reason=unauthorized&from=data401` 的读取：`readAuthBounceParams()`；防循环：`core/request.ts` 把弹回时间戳存 `sessionStorage`，10 秒内的第二个 401 不再弹回、原样交还调用方 | 已转写-有偏差 | 弹回落在当前地址上（原版回到 `/`）；门只负责读参数 |

测试：

| 源文件 | 目标文件 | 用例数（源 → 目标） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| （无） | shell/entry-gate.test.ts | 0 → 33 | 新增 | `entryGateView` 各分支、两种模式的探测路径、各接口失败的回落、开关、只探测一次 |
| （无） | shell/at-page.test.ts | 0 → 9 | 新增 | 门与运行时占用的关系、回放页；三种状态的根都是元素；门未放行时在真实的 `<Transition mode="out-in">` 里切页不抛错、下一页渲染出来 |
| （无） | core/query-client.test.ts | 0 → 13 | 新增 | 安装不发请求、不覆盖宿主适配器、`entryGate` 开关、`host:section-changed` 的 6 条 |

### 1.2 应用级运行时（盘点 §1.4、§10.1）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| components/dashboard/agent-teams-dashboard.tsx（顶层常驻副作用） | core/runtime.ts | 启动顺序：请求配置 → `initAgentTeamsStoreEffects()` → `installBundledPlugins()` → `useVersion` → `usePhaseWatcher` → `useAgentTeamsStatus` → `useGlobalMatrixSync` → `useWorkers` / `useTeams` / `useManagers` / `useHumans` → `useDeploymentMode` → `useChatRoomAccess` → `usePluginSystem` → `usePendingTally` → 挂载时一次 `checkConnection()`；`lastRefreshTime`：workers / teams / managers 任一有数据（含空数组）时更新；`refreshAll()`（原版 `handleRefreshAll`）：只失效 `agentteams-*` / `matrix-*` 开头的查询，期间 `isRefreshingAll` 为 true，结束（含失败）复位并更新时间；搜索词（原版 `SearchProvider`） | 已转写-有偏差 | 原版外壳只挂一次，这些副作用跟着外壳走；转写后脱离组件，跑在保存的应用上下文 + 独立 `effectScope(true)` 里。`acquireRuntime()` 返回释放函数（重复调用只算一次），引用计数归零后宽限 `RUNTIME_GRACE_MS = 5000` 才停，宽限内有新占用则不停不重启；启动抛错不留计数与半截 scope。`useRuntime()`（响应式）/ `getRuntime()` / `isRuntimeRunning()` |
| （无） | core/runtime-context.ts | 保存应用上下文（`setRuntimeApp`）、请求配置只做一次（`ensureRequestConfigured`） | 新增 | 从 `runtime.ts` 拆出来，`installAgentTeams()` 在宿主启动时加载它，不把常驻组合式函数和内置插件拉进启动包 |
| agent-teams-dashboard.tsx L218-221（`host:section-changed`） | core/query-client.ts（`installSectionChanged`） | 进入本模块页面发一次、换 section 再发、载荷 `{ sectionId }`（等级不足时是实际显示的那个） | 已转写-有偏差 | 由 `router.afterEach` 统一发：同一 section 内只变 query 不重复发；离开本模块后清空记录，再回来重新发（等价原版外壳重新挂载） |

测试：`core/runtime.test.ts` 0 → 17（新增：启动顺序、独立 scope、应用上下文、引用计数、5 秒宽限、宽限内重新占用、重启、释放幂等、响应式、`lastRefreshTime`、`refreshAll`）。

已知限制：`initAgentTeamsStoreEffects()` 装的自动重连定时器在 store 模块里，没有对应的卸载函数，运行时停掉后它仍在（原版同样从不卸载）。

### 1.3 页内外壳（盘点 §1.3、§3）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| agent-teams-dashboard.tsx | components/dashboard/agent-teams-dashboard.vue | 布局：工具栏 → `ConnectionBanner` → `PendingBanner` → 面包屑（`Home > AgentTeams > [菜单名 >] 页面名`，菜单名与页面名相同不重复；助手 / 我的团队没有）→ 内容（会话页占满整列，其余在可滚动 `<main>` 里、`max-w-[1440px]`）→ 页脚（会话页没有）→ 全局 `SettingsDialog`；`SectionErrorBoundary`（`sectionName` = 页面名）+ Suspense（占位 `SectionSkeleton`）；插件页渲染 `PluginRouteView`，面包屑用插件路由标题、拿不到写「插件页面」；section 守卫：部署模式加载中不判断，插件路由等插件发现完成后再判断、缺失回总览，未知 / 模式隐藏回总览，等级不足回「成员与团队」，开关隐藏的页面仍可直达；全局键盘：Ctrl/Cmd+1..4 切到前四个一级菜单，焦点在 `[data-nav-section]` 上时 Enter 触发点击、上下键在同一 `aside` 内移动焦点（跳过 `[hidden]` 里的、到头不动）；延迟颜色（<100 绿、<300 黄、其余红、null 灰）与文案（`--` / `{n}ms`）；「上次刷新」文案（<5 秒「刚刚」、<1 分钟 `N秒前`、<1 小时 `N分钟前`、否则时分）；`TooltipProvider`（`delayDuration` 300） | 已转写-有偏差 | (1) 侧栏不在这里渲染（见 1.4）；(2) 当前 section 取自路由（`section` prop），不是 store 的值，等级不足时用 `effectiveSection()` 换成 `resources`；(3) 常驻数据从 `useRuntime()` 读，运行时没在跑时计数为零、刷新是空操作；(4) 搜索词：本页 `provideSearch()` 与运行时那一份双向同步；(5) 「上次刷新」原版在外壳每次渲染时现算，这里把外壳订阅的状态收成一个计数触发重算，同样没有自己的定时器；(6) `AnimatePresence` 的退出动画没有，进入动画用 `at-section-enter`；(7) 同时存在多份外壳（keep-alive）时，全局键盘、section 守卫、`SettingsDialog` 只由当前激活的那一份负责；(8) `showMobileMenu` 恒为 false，`showUserMenu = !独立模式`，`MobileQuickBar` 与底部内边距只在独立模式渲染；(9) `TooltipProvider` 原版在最外层，这里挪到根 `<div>` 之内（DOM 相同，后代照样拿得到它的 context），原因见 2.4 |
| agent-teams-dashboard.tsx（`sectionMap`） | components/dashboard/agent-teams-dashboard.ts | section id → 页面 | 已转写-有偏差 | 值由组件换成入口文件路径（页面由 `shell/section-registry.ts` 懒加载，`SECTION_FILES` 为此改成导出，路径没动）；原版里够不到的 `workers` / `teams` 两个键没有搬（见第 3 节） |
| header.tsx | components/dashboard/header.vue | 搜索框（占位「搜索 Agent、任务和工具…」，300ms 防抖后 `searchChange`；聚焦打开命令面板，失焦延迟 200ms 关闭；Ctrl/Cmd+K 聚焦，Esc 失焦；窄屏展开时绝对定位盖住工具栏）；选中结果：有 `roomId` 先 `openChatRoom`，有 `hash` 写 hash 否则 `navClick`，然后清空、关闭、失焦；`GlobalWorkStatus`（仅已连接时）；「创建」下拉（「快速操作」，按模式 / 等级过滤，带 `hash` 的动作写 hash）；「刷新所有数据」（刷新中禁用 + 旋转）；插件工具栏按钮；在线 / 离线状态点（Tooltip 带版本）；通知；账号菜单（`{用户名} · {管理员 / 团队成员 / 观察者}`、退出登录）；主题切换（light → dark → high-contrast，主题被锁时禁用）；「打开设置」 | 已转写-有偏差 | 多两个 prop（缺省保持原版行为）：`showMobileMenu`、`showUserMenu`。退出登录走 `getSessionAdapter().logout()`。`searchInputRef` → `defineExpose({ focusSearch, searchInput })` |
| command-palette.tsx | components/dashboard/command-palette.ts（`useGlobalSearch`、`SearchResult`、图标 / 颜色 / 标签 / 顺序表）、command-palette.vue | 搜索源：导航页、Worker、团队、Manager、用户、任务、循环草稿（`readDrafts()`）、审计事件、房间、消息；至少 2 个字符才搜；每类 5 条、总数 24 条；任务 / 审计 / 消息只在面板打开时拉（`enabled`）；结果按类分组、固定顺序（`PALETTE_ORDER`：任务、项目、循环、Worker、团队、Manager、用户、房间、消息、消息通知、审计事件、页面）；键盘：上下键循环选中、Enter 选中当前项（`select`）、Esc `close`，选中项滚动进可视区，结果条数变化时选中项归零；点击一条 `select` | 已转写 | hook 与表放 `.ts`，组件只管渲染 |
| notification-popover.tsx | components/dashboard/notification-popover.vue | 铃铛 + 未读数（>9 写 `9+`，`aria-label` 带条数）；列表（类型图标 / 颜色 / 徽标、相对时间）；「全部已读」「清空」；点一条：标记已读，有跳转上下文则跳并关闭气泡；可跳转的显示「查看上下文」 | 已转写-有偏差 | 跳转没有调 `lib/notification-nav.ts` 的 `openNotificationTarget`（它直接读写真实的 `window.location.hash`，在路由化之后不起作用），在组件里用 `getHash()` / `setHash()` 写了等价的一份；`hasNotificationTarget` 仍用 lib 的。需要 lib 的归属方处理，见第 5 节 |
| global-work-status.tsx | components/dashboard/global-work-status.vue | 三组（进行中 / 待验收 / 异常）计数，加载中 `…`、降级 `—`；每组一个 Popover（列表、空态、同步中 / 降级提示）；点任务：写 `pendingProjectKey`、关闭、`navClick('tasks')`、hash 带 `?project=` | 已转写 | |
| connection-banner.tsx | components/dashboard/connection-banner.vue | 未连接时显示；Controller 地址、错误信息；自动重连倒计时（每秒按已过时间重算；只在开了自动重连、不在检查中、剩余秒数大于 0 时显示）；检查中显示「连接中...」；「重试」（检查中禁用、图标旋转）、「设置」 | 已转写 | 两处紧贴文字的 `<span>` 用 `v-text`（DOM 相同，避免格式化工具与 lint 互相改写） |
| pending-banner.tsx | components/dashboard/pending-banner.vue | 总数为 0 不显示；`N 条待你处理（待干预 · 待审批 · 房间 @你）`，审批数含邀请；「去处理」→ 我的工作台 | 已转写 | |
| footer.tsx | components/dashboard/footer.vue | 连接状态 + 延迟、Controller 地址（去协议头）、上次刷新、重连间隔、Matrix 状态（未连接 / 已连接 / 同步中）与状态点 | 已转写 | |
| mobile-quick-bar.tsx | components/dashboard/mobile-quick-bar.vue | 窄屏底部三格：待处理（徽标，>99 写 `99+`）、助手、搜索；选中态 `aria-current="page"` + 顶部指示条；切页只写 hash；「搜索」→ 聚焦工具栏搜索框 | 已转写-有偏差 | 只在独立模式由外壳渲染（宿主模式下底部归宿主布局） |
| artifacts-box-icon.tsx / knowledge-book-icon.tsx | 同名 `.vue` | 两个自绘 SVG 图标 | 已转写 | |
| workspace.module.css | components/dashboard/workspace.module.css | 工作区配色与导航样式 | 已转写-有偏差 | 颜色变量按本模块的约定包了 `hsl()`；`:global(...)` 选择器前各加了一行 stylelint 行级豁免（CSS Modules 语法） |

测试：

| 源文件 | 目标文件 | 用例数（源 → 目标） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| （无） | components/dashboard/agent-teams-dashboard.test.ts | 0 → 49 | 新增 | 布局顺序、面包屑、等级回退、插件页、两种模式的差异、运行时数据透传、搜索词同步、页脚、上次刷新、section 守卫 7 条、键盘 6 条、失活外壳；根是单个元素、在真实的 `<Transition mode="out-in">` 里切页后新外壳渲染出来（2 条，旧结构下都失败）。用例数按 vitest 的计数（`it.each` 展开后） |
| command-palette.test.tsx | command-palette.test.ts | 4 → 4 | 已转写 | |
| global-work-status.test.tsx | global-work-status.test.ts | 3 → 3 | 已转写 | |
| header-search.test.tsx | header-search.test.ts | 1 → 1 | 已转写 | |
| mobile-quick-bar.test.tsx | mobile-quick-bar.test.ts | 8 → 8 | 已转写 | hash 断言改读 `getHash()` |
| notification-popover.test.tsx | notification-popover.test.ts | 5 → 6 | 已转写 | 多的一条是把源 `beforeEach` 里的起点断言（hash 为 `#workbench/me`）单列成用例 |
| pending-banner.test.tsx | pending-banner.test.ts | 2 → 2 | 已转写 | |

### 1.4 导航（盘点 §2）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| nav-items.ts | components/dashboard/nav-items.ts | `STORAGE_KEY`、`navItems`（19 项，含 `modes` / `minLevel` / `hiddenByFlag`）、`navAreas`、`navGroups`、`legacyNavGroups`、`isNavItemVisible`、`createActions`、`isCreateActionVisible` | 已转写 | `navAreas` 的元素类型抽成了 `NavAreaEntry` 接口（结构不变） |
| use-active-section.ts | components/dashboard/use-active-section.ts | 首次解析：有 hash 且能解析 → 深链里的房间 id 写 `pendingChatRoomId`，section 按等级取实际显示的那个；没有 hash 或解析不了 → 助手（不从本地存储恢复）。全应用只解析一次（`resetInitialResolutionForTests()` 供测试复位），重新挂载不回滚选择；`setActiveSection` 只写 section store；当前 section 变化时写 `localStorage[STORAGE_KEY]` | 已转写-有偏差 | hash ↔ store 的双向同步、旧 hash 的原地归一化、未知 hash 回助手由 `@/core/router-bridge` 完成（别名路由重定向代替 `history.replaceState`），这里只留首次解析、`setActiveSection`、本地持久化；store 的值由路由桥变成导航与地址 |
| workspace-navigation.tsx | components/dashboard/workspace-navigation.ts（`workspaceMenus`、`workspaceMenuFor`）、workspace-navigation.vue | 五个一级菜单与各自的 section；一级数字徽标只有助手 / 我的团队 / 工作台，>99 写 `99+`；组内有新通知、不在该菜单下、没有数字时红点；子项数字；按等级与 `taskBoardVisible` 裁剪子项；点「助手」恢复上次所在的会话（`canOpenConversation`） | 已转写-有偏差 | 组件照原版转写并有测试，但**不渲染**（侧栏交给 Vben）。行为落点：徽标与红点 → `shell/nav-badges.ts` 的 `useNavBadges()` + `applyNavBadges()`；裁剪 → `shell/standalone-menu.ts` 的 `filterStandaloneMenus()`；恢复会话 → `restoreChatRoom()` + `isMenuItemClick()` |
| sidebar.tsx | components/dashboard/sidebar.vue | 品牌区（logo、`AgentTeams`、副标题「管理工作区 / 团队工作区」）；`WorkspaceNavigation`；底部「设置」；收起 / 展开 | 已转写-有偏差 | 组件照原版转写，**不渲染**。落点：副标题 → `shell/standalone-layout.vue` 的 `#logo-text` 插槽；「设置」→ Vben 顶栏用户下拉的 `menus`（Vben 侧栏没有底部插槽）；收起 → Vben 自己的侧栏折叠 |
| mobile-sidebar.tsx | components/dashboard/mobile-sidebar.vue | 窄屏抽屉：点遮罩关闭、「关闭导航」按钮、品牌区、`WorkspaceNavigation`、底部「设置」（先关抽屉再开设置） | 已转写-有偏差 | 组件照原版转写，**不渲染**；窄屏导航用 Vben 自己的抽屉菜单。framer-motion 的进出动画换成 `<Transition>` + CSS（`at-mobile-sidebar-backdrop` / `at-mobile-sidebar-panel`） |
| （无） | shell/nav-badges.ts | `useNavBadges()`：`countMap`（`team-agents` = 团队数 + Worker 数、`managers`、`chat` = 可进的助手会话里有未读的房间数、`my-teams` = 已加入且有未读的团队房间数 + 待接受邀请数、`my-workbench` = 「等我」总数）、`sectionsWithNotifications`（5 分钟内未读通知按关键词归到 `team-agents` / `managers` / `chat`）、`agentRooms`；`formatBadgeCount`；`menuBadge` / `pageBadge` / `applyNavBadges`（规范路径与 `/agentteams/menu/…` 都认，不认识的菜单项原样保留，不改入参）；`restoreChatRoom` | 新增 | 计算逻辑逐条取自原版外壳的 `countMap` / `sectionsWithNotifications` 与 `WorkspaceNavigation`。原版侧栏没有的「管理」组不带徽标。接入说明见 `host-menu.md` 第 6 节 |
| （无） | shell/standalone-layout.vue、shell/standalone-menu.ts、shell/mode.ts | 独立模式：门未放行时只渲染门的界面、不渲染 Vben 布局；菜单按等级 / `taskBoardVisible` 过滤并打徽标后写回 `accessStore`；品牌区副标题；用户下拉（用户名、角色标签、「设置」、退出登录）；点「助手」菜单后恢复上次会话 | 已转写-有偏差 | 见第 2 节 2.2 |
| app/layout.tsx（`metadata`） | `vite.config.ts` 的 `agentteams-standalone-html` 插件、`src/preferences.ts` | 页面标题「AgentTeams Dashboard - AI 集群管理面板」、描述、图标 `agentteams-logo.svg` | 已转写-有偏差 | 只在独立模式生效（宿主模式用宿主自己的标题与图标）；图标以内联 data URI 写进 `index.html`；独立模式关掉宿主的「标题随路由变」，标题固定为原版那一个。浏览器已验 |

测试：

| 源文件 | 目标文件 | 用例数（源 → 目标） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| nav-items.test.ts | nav-items.test.ts | 10 → 10 | 已转写 | |
| use-active-section.test.ts | use-active-section.test.ts | 16 → 17 | 已转写 | 新增：旧的 workers 地址经别名路由归一化 |
| workspace-navigation.test.tsx | workspace-navigation.test.ts | 9 → 9 | 已转写 | 对不渲染的 `workspace-navigation.vue` 跑 |
| workspace-section-nav.test.tsx | workspace-section-nav.test.ts | 2 → 2 | 已转写 | 同上 |
| （无） | shell/nav-badges.test.ts | 0 → 29 | 新增 | |
| （无） | shell/standalone-layout.test.ts | 0 → 25 | 新增 | 按 vitest 的计数（`it.each` 展开后） |
| （已有） | shell/standalone-menu.test.ts | 12 | 改动 | 补了 `rememberFullMenus`、`isMenuItemClick` 的用例 |

### 1.5 登录、后端配置、首次启动向导

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| auth/login-page.tsx | components/auth/login-page.vue | 用户名 / 密码登录（POST `/api/auth/login`）；可折叠的管理员验证（`adminUsername` / `adminPassword`，两项都填了才随请求发出）；只用 Controller token 登录（请求体 `{ controllerToken }`，可折叠）；`?username=` 预填（只接受 `/^[\w.-]+$/`）与 `defaultUsername`；提交中禁用；失败显示 `data.error`，没有则 `Login failed`；成功写 Matrix 凭据（`setMatrixAuth`）后延迟 100ms 发 `loginSuccess`；`dataPlaneRejected` 提示；「配置后端地址」入口 | 已转写-有偏差 | 「配置后端地址」留在当前地址并加 `?setup=1`（原版回 `/?setup=1`）；logo 取 `@/shell/assets/agentteams-logo.svg`；`autoFocus` → `onMounted` 里聚焦；`onLoginSuccess` → `loginSuccess` 事件 |
| auth/stateless-login-page.tsx | components/auth/stateless-login-page.vue | 多行 Matrix 服务器地址，逐个尝试（POST `/api/matrix/static-login`；502 或请求抛错换下一个地址，其他状态码直接定论）；Controller 地址（多行）与 Controller token；地址区在既没有已存配置也没有 `defaultHomeservers` 时默认展开；预填：已存配置优先于 `defaultHomeservers`；每个地址过 `validateClientAddress`；没填 Matrix 地址报「请先填写 Matrix 服务器地址」；提交时 `saveClientConfig`；响应缺凭据字段报「登录响应缺少凭据字段」；成功写 Matrix 凭据后延迟 100ms 发 `loginSuccess`；`reason` / `detail` 警示、`fromData401` 提示 | 已转写-有偏差 | 同上（logo、聚焦、事件） |
| setup/backend-setup-page.tsx | components/setup/backend-setup-page.vue | 挂载时 GET `/api/agentteams/setup/backends`（失败显示「读取后端配置状态失败，请刷新重试」+「刷新」）；每个后端内网 / 外网两个地址，各自的认证方式（服务自身认证 / Basic / Bearer，已存的秘密不回显）；寻址模式（自动 / 固定内网 / 固定外网）；内置服务都健康时首次自动填默认地址（`reconfigure` 或已有输入时不填）、「使用内置默认地址」按钮；测试连接（POST `…/setup/backends/test`，通过 / 需认证 / 失败三态）；setup token（服务端关闭 token 门时隐藏输入框）；`reconfigure` 下输入 token 后延迟 400ms 带 `Authorization` 重取已存地址并回填空位，token 不认则丢弃；保存（POST `…/setup/backends`）：成功记住 token、把服务端解析出的地址回填，有 `warnings` 时停在本页提示，否则先去掉查询串再发 `done`；token 相关错误丢弃已存 token；token 存 `sessionStorage` 并在挂载时读回；「← 返回登录页」 | 已转写-有偏差 | 「← 返回登录页」`location.replace` 到 `pathname + hash`（去掉 `?setup=1`，原版回 `/`）；文案里的 `<容器>` 字面量保留；`onDone` → `done` 事件 |
| setup/setup-wizard.tsx | components/setup/setup-wizard.vue | 标题「首次启动配置」；模型服务商选择（通义千问 / OpenAI 兼容接口，后者多一个 Base URL）；API Key（空则不提交）；POST `/api/agentteams/setup/`；失败显示 `data.error`，没有则 `保存失败 (HTTP n)`；成功进第 3 步并发 `complete` | 已转写 | `onComplete` → `complete` 事件 |

测试：

| 源文件 | 目标文件 | 用例数（源 → 目标） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| login-page.test.tsx | login-page.test.ts | 10 → 10 | 已转写 | |
| backend-setup-page.test.tsx | backend-setup-page.test.ts | 7 → 7 | 已转写 | |

### 1.6 聊天纯函数与循环草稿（供外壳使用的部分）

| 源文件 | 目标文件 | 功能点 | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| sections/chat/room-info.ts | 同名 | `RoomInfo` 类型 | 已转写 | 目标文件转导出 `@/lib/room-info`（B1 已有同一类型） |
| sections/chat/agent-conversations.ts | 同名 | `canOpenConversation`、`LEADER_ACCESS_LABELS`、`withLeaderAccess`、`conversationStorageKey`、`preferredAgentRoom`、`conversationSections` | 已转写 | `.sort()` 作用在新数组上的地方写成 `.toSorted()`（结果相同） |
| sections/chat/format.ts | 同名 | 头像配色哈希、时间 / 日期格式、`renderFormattedContent`、`shortUserId`、@提及解析三个函数 | 已转写 | 哈希保留 `charCodeAt` + `\| 0`（行级 lint 豁免，换成 `codePointAt` / `Math.trunc` 会改变结果） |
| sections/chat/room-builders.ts | 同名 | `buildRooms`、`filterRooms`、`sortRoomsByRecency`、`groupRoomsByType`、类型顺序与标签 | 已转写 | |
| sections/loops-section.tsx（L37-62） | sections/loops-section.ts | `StoredLoopDraft`、`readDrafts()`（命令面板用） | 已转写-有偏差 | 只搬了草稿存取；`DRAFTS_STORAGE_KEY`、`writeDrafts` 在原版是文件内私有，这里导出给后续的循环页用。循环页组件本身不在本任务范围 |

测试：`agent-conversations.test.ts` 9 → 9、`format.test.ts` 27 → 27、`room-builders.test.ts` 43 → 43，均已转写。

## 2. 偏差汇总

### 2.1 一个外壳变成每页一份

原版整个应用只有一个页面、一份外壳。转写后每个路由页面是 `<AtPage section="…" />`，各有一份外壳，由此带来的改动：

- 鉴权门的状态是模块级单例，全应用只探测一次（1.1）。
- 常驻副作用在应用级运行时里，按引用计数启停、5 秒宽限（1.2）。宿主模式下离开本模块 5 秒后轮询与 Matrix 长轮询停止；独立模式下每个路由都是本模块页面，运行时常驻。
- `host:section-changed` 由 `router.afterEach` 发（1.2）。
- 搜索词每页一个 context，与运行时那一份同步（1.3）。
- keep-alive 下只有激活的外壳负责全局键盘、section 守卫与设置弹窗（1.3）。工具栏自己的 Ctrl/Cmd+K 监听没有按激活状态区分；失活外壳的搜索框已不在文档里，对它调 `focus()` 不产生效果。

### 2.2 侧栏交给 Vben

- 原版侧栏三个组件转写了但不渲染（1.4）。
- 徽标写在 Vben 菜单项的 `badge` / `badgeType` / `badgeVariants` 上。Vben 的侧栏折叠成图标 + 提示、或菜单横排时，它自己不显示徽标，这两种形态下数字和红点看不到。
- 菜单裁剪不看部署模式（清单里没有限定模式的页面）。
- 「管理」组（原版侧栏没有）不带徽标。
- 「设置」入口在 Vben 顶栏的用户下拉里，只在 section 页面上给（设置弹窗由页面外壳渲染）。
- 角色名（管理员 / 团队成员 / 观察者）放在用户下拉的 `tagText`，用户名放 `text`；原版是下拉里的一行 `{用户名} · {角色}`。
- 独立模式下退出登录经 Vben 的 `UserDropdown`，会先弹 Vben 自己的确认框；原版没有确认。宿主模式下工具栏里的账号菜单照原版直接退出。
- 点「助手」恢复会话：Vben 的菜单项在自己的点击处理里 `stopPropagation`，布局也没有「菜单被点」的事件，所以在 document 的捕获阶段认 `a[role="menuitem"]` 的 `href`，推迟到菜单完成跳转后再恢复。
- 独立布局自己过鉴权门，但不占用运行时。回放路由例外：不过门、不渲染 Vben 布局，直接渲染路由页面（原版回放页没有侧栏、没登录也能看）。
- 原版的「收起导航」由 Vben 的侧栏折叠代替；`aside` 内上下键移动焦点的键盘逻辑保留在外壳里，但 Vben 菜单项没有 `data-nav-section`，所以只对本模块自己渲染的导航项生效。

### 2.3 路由化带来的地址差异

- 401 弹回、「配置后端地址」、「← 返回登录页」都停留在当前路径上（原版都回到 `/`）。
- 登录成功后整页刷新当前地址（原版同为 `reload()`）。

### 2.4 其他

- 不渲染 `<Toaster>`、不给 `window.fetch` 打补丁（1.1）。
- `AnimatePresence` 的退出动画没有（1.3）。
- Foundation 阶段的临时件 `shell/section-error-boundary.vue`、`shell/section-skeleton.vue` 已删除，外壳改用 `components/dashboard/` 下 B3 转写的同名文件；全仓没有别处再引用这两个临时件。
- 路由页面的根必须是单个元素（1.1、1.3）。宿主布局（Vben 的 `LayoutContent`）用 `<Transition mode="out-in">` 包路由页面：根是 Fragment 时，旧页面离场不会回调 `afterLeave`，过渡停在「离场中」，下一页永远不渲染（切页后内容区一直空白）；根是 Teleport 时，`afterLeave` 在 patch 中途同步回调，触发重入更新并抛错。两种情况都在联调冒烟 / 单元测试里复现过。所以：外壳里 `TooltipProvider`（`components/ui/tooltip`，只渲染插槽，是 Fragment）从最外层挪到根 `<div>` 之内；`at-page.vue` 门未放行的分支用一个空 `<div>` 当根（门的界面本身是 Teleport）；`.vue` 模板里注释不能和根并列（开发模式下注释会让根变成 Fragment）。独立布局 `shell/standalone-layout.vue` 的根仍可以是 Teleport：它挂在应用最外层的 `<RouterView>` 下，那里没有过渡。
- 运行时停掉后自动重连定时器仍在（1.2）。
- 模板层面的等价改写（DOM 相同）：`connection-banner.vue`、`workspace-navigation.vue` 的几处紧贴文字用 `v-text`；`sidebar.vue` 品牌名一处 `prettier-ignore`。原因都是格式化工具与 `vue/html-closing-bracket-newline` 在超长行内元素上互相改写。

## 3. 没有转写的死代码（盘点 §10.6）

| 源 | 原因 |
| --- | --- |
| `classicNavigation` 开关与 `use-nav-sections.ts` | 经典平铺导航，原版没有任何地方把开关打开；`legacyNavGroups` 常量因 `nav-items.ts` 1:1 保留 |
| `workspace-agent-links.tsx`（及其 1 条测试） | 没有被任何组件引用 |
| `nav-beta-badge.tsx`（`NavBetaBadge` / `NavBetaDot`） | 没有被引用 |
| `sectionMap` 的 `workers` / `teams` 键 | `navItems` 里没有这两个 id，旧 hash 在解析时已归到 `team-agents`，够不到 |
| 详情面板的插件宿主 | 外壳里没有渲染点 |
| capability-probe 的 `projectWrite` / `probeLoops` | 没有调用方 |
| store 的 `migrate` | 持久化版本从未升过，分支走不到 |

与 §10.6 不一致的一处：盘点把 `useAgentTeamsStatus` 列为「结果没人读」。它仍然在运行时里启动——原版外壳确实调用了它，它负责健康检查轮询并写 store 的连接状态，去掉会改变行为。这里按原版源码保留。

## 4. 不在本任务范围的源测试

| 源测试 | 说明 |
| --- | --- |
| components/dashboard/a11y-axe.test.tsx（7 条） | 被测对象是各页面与共享组件，不是外壳 |
| components/dashboard/chat-room-sidebar.test.tsx（1 条） | 被测对象是聊天页的房间侧栏 |
| lib/client-auth-fetch.test.ts（17 条） | 属于 lib；`client-auth-installer` 本身在原版没有测试 |

## 5. 需要其他任务或主控配合

- （已处理）`lib/notification-nav.ts` 的 `openNotificationTarget` 已改用路由桥的 `getHash()` / `setHash()`，通知气泡直接调用它，不再自带一份。
- （已处理）`components/replay/replay-page.vue` 已转写（C9c）；回放页不等门、不套外壳，见 `C9c-replay.md`。
- 宿主模式的菜单徽标已接入：`src/layouts/basic.vue` 挂无界面组件 `shell/host-nav-badges.ts`（菜单里有本模块页面时才加载），用法与选项见 `host-menu.md` 第 6 节。缺省只在打开着本模块页面时有数，离开约 5 秒后清掉；要在宿主自己的页面上也更新，传 `holdRuntime`（只有单元测试）。运行时没在跑时邀请数和通知红点也不再计，避免宿主页面上留着不更新的徽标。浏览器验证用的是宿主后端桩（只实现登录 / 权限信息 / 菜单），后端菜单与静态菜单两种方式都跑过，不是真实的 yudao 后端。
- 整页加载规范路径时，宿主首次导航可能先于路由桥安装结束，原先不会换到菜单路由（侧栏不高亮、标签页多开一个）。宿主模式首次浏览器联调时发现，已改为导航结束后补换一次，并补了两条测试。
- 各页面任务注意：页面组件挂在外壳的内容区里，不受 2.4 那条限制；但凡是直接当路由页面用的组件（`src/views/agentteams/**` 目前都只渲染 `<AtPage>`，已满足），根必须是单个元素，不能是 `TooltipProvider`、Teleport、多根或「注释 + 根」。
- 模拟服务对 `GET /api/dashboard/theme/` 返回 404（联调时每次整页加载出现一次，控制台有一条 404；页面不受影响）。归模拟服务的归属方处理。

## 6. 联调冒烟（可选项，实际做了的部分）

环境：模拟服务 `AT_MOCK_PORT=18811`，前端 `VITE_AT_MOCK_TARGET=http://127.0.0.1:18811 pnpm -C apps/web-antdv-next dev:at --port 6111`（独立模式），无头 Chromium 脚本操作。这一轮只验证了独立模式（宿主模式见 6.1）。做完后两个进程都已停掉。

实际看到的结果：

| 步骤 | 结果 |
| --- | --- |
| 未登录打开 `/` | 落在 `/agentteams/workbench/space`，只有盖满视口的登录页（`data-view="login"`），没有 Vben 布局 |
| admin / admin123 登录 | 整页刷新后出现 Vben 布局 + 页内工具栏；品牌副标题「管理工作区」；菜单：助手 2、我的团队 2、工作台 5（待你处理 5、任务看板、产物、编码执行、自动化、Tracing）、资产中心（模型、工具、技能、知识库、文件）、成员与团队（团队与Agent 16、用户、Managers 2） |
| 侧栏切页（任务看板、团队与Agent、模型、我的团队、助手、待你处理）、浏览器后退 | 每次切换后外壳都在、`data-section` 与地址对应；面包屑如「AgentTeams 资产中心 模型」；助手 / 我的团队没有面包屑和页脚，其余有。还没转写的页面显示占位「该页面尚未转写」 |
| 退出登录（Vben 顶栏用户下拉：`admin 管理员 / 设置 / 退出登录` → 确认框「是否退出登录？」→ 确认） | 回到登录页，`/api/auth/session/` 返回 `authenticated: false` |
| viewer / viewer123 登录 | 品牌副标题「团队工作区」，用户下拉 `viewer 观察者`；菜单里没有「文件」「用户」「Managers」，其余同上（工作台与待你处理的数字是 3） |
| viewer 直接打开 `/agentteams/console/resources/humans` | 外壳显示的是「成员与团队」（`data-section="resources"`），地址不变（与原版一致：`#console/resources/<tab>` 是「成员与团队」的有效深链） |

冒烟里发现并修掉的问题：切页后内容区一直空白（外壳根是 Fragment，见 2.4），修后复测通过，并补了回归测试。

### 6.1 宿主模式联调（后补）

环境：模拟服务 + 一个宿主后端桩（监听 48080，只实现 yudao 的登录、`get-permission-info`、退出和几个列表接口；菜单用 `buildHostMenus()` 的输出加一组宿主自己的「系统管理 / 用户管理」）+ `vite --mode development`（宿主模式，模块登录门缺省开着）。后端菜单和静态菜单（`VITE_AT_STATIC_MENU=true`）各跑一遍，无头 Chromium 脚本操作。桩不是真实的 yudao 后端；`entryGate: false`（宿主管登录）这条路径仍然没有端到端验证。

| 步骤 | 结果 |
| --- | --- |
| 宿主登录 | 落在宿主首页；侧栏是宿主自己的菜单 + AgentTeams 六组，无徽标 |
| 侧栏点 工作台 → 任务看板 | 页面渲染在宿主布局的内容区（宿主顶栏、标签栏都在），先盖一层模块自己的登录页 |
| 模块登录（admin） | 整页刷新后页面出来；侧栏徽标：助手 1、我的团队 1、工作台 5、待你处理 5、团队与Agent 16、Managers 2，与独立模式同一时刻的数字一致 |
| 整页打开规范路径 `/agentteams/workbench/tasks` | 后端菜单方式：地址换成 `/agentteams/menu/workbench/tasks`，侧栏高亮、标签页不重复（修复前不会换，见下）；静态菜单方式：停在规范路径（本来就是菜单路径） |
| 点「助手」、整页打开「团队与Agent」「模型」 | 页面正常，徽标在整页加载后 2–4 秒内出现 |
| 侧栏点宿主的 系统管理 → 用户管理 | 1.5 秒时徽标还在，8.5 秒时全部清掉 |
| 再点「我的团队」 | 徽标恢复 |
| 控制台 | 没有页面错误；只有基线的 `404 /api/dashboard/theme/` |

联调里发现并修掉的问题：

- 整页加载规范路径时不会换到菜单路由（宿主首次导航先于路由桥安装结束）。改为导航结束后补换，补了两条测试。
- 整页打开宿主自己的页面时，「成员与团队」上留着一个红点且不会消失（通知存在本地，运行时没在跑也被计入）。改为运行时没在跑时邀请数和通知红点都不计，更新了相应测试。
- 聊天气泡的一条开发期告警（`MessageBubble-turn-state-note.vue` 的 `state` 应为可选 prop）。

限制：

- 冒烟期间其他任务在改文件，开发服务器频繁整页重载（来源是 `/@vite/client` 的 full-reload，已用 CDP 的导航发起方确认，不是本模块代码触发的）；脚本对每一步都等页面稳定后再操作和取结果。
- 没有覆盖：后端配置页 / 首次启动向导 / 无状态登录页 /「后端不可达」的真实流程（只有单元测试）、401 弹回、窄屏底部快捷栏、命令面板与通知气泡的点击、keep-alive 标签页、宿主接管登录（`entryGate: false`）。

