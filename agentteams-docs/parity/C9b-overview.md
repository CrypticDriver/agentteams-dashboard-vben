# C9b · 总览页 + 零散遗留文件 对照清单

## 对外接口差异

| 组件 / 模块 | 原版 | 现在 |
| --- | --- | --- |
| 页面入口 `OverviewSection` | `overview-section.tsx` 的**默认导出**，无 props | `overview-section.vue` 的**默认导出**，无 props、无事件、无插槽，**单根节点** `<div class="space-y-4">`。`shell/section-registry.ts` 已按 `overview: …/overview-section.vue` 登记 |
| `overview-section.tsx` 里的文件内私有组件与 hook（`useRefreshCountdown` / `AnimatedStat` / `PhaseMiniBar` / `ActivityFeedItem` / `HealthCard` / `RepoLinks` / `ActiveWorkPanel` / `InsightsBar`） | 同文件内私有，不导出 | 组件拆到 `sections/overview/` 下 8 个 `.vue`（另加 `insight-badge.vue`、`echart.vue` 两个原版没有对应物的自用小组件，见「偏差」）；`useRefreshCountdown` 与全部纯计算移到 `overview-section.ts` 并导出，供单测用。这些都只给总览页自己用 |
| `AnimatedStat` 的 `sub?: ReactNode` | ReactNode prop，为空不渲染外层 `div.mt-1` | 具名插槽 `#sub`；调用方用 `<template v-if="…" #sub>`，组件内 `v-if="$slots.sub"` |
| `HealthCard` 的 `healthy?: boolean \| null` | 不传为 `undefined` → 「未知」 | 同。Vue 的布尔 prop 缺省会变成 `false`，所以用 `withDefaults` 把默认值显式设为 `undefined`，否则不传会显示「异常」 |
| 图表 | `recharts`（`PieChart` / `BarChart` + `ResponsiveContainer`） | `echarts` 按需引入（`PieChart`、`BarChart`、`Grid` / `Legend` / `Tooltip`、`SVGRenderer`），配置由 `overview-section.ts` 的 `phasePieOption` / `teamReadinessBarOption` 生成，`overview/echart.vue` 负责 `init` / `setOption` / `resize` / `dispose` |
| 进场动画 | `framer-motion` 的 `motion.div`（`initial {opacity:0,y:12}` → `animate {opacity:1,y:0}`，各块 `delay` 0–0.45s） | 页面内 scoped CSS `@keyframes overview-enter` + 内联 `animation-delay`，没有引入动效库 |
| `NavBetaBadge` / `NavBetaDot` | `nav-beta-badge.tsx` 的两个具名导出 | 拆成 `nav-beta-badge.vue` 与 `nav-beta-badge-dot.vue` 两个默认导出（一个 SFC 只能有一个组件）。**后者是任务清单之外新增的文件** |
| `useNavSections(mode, taskBoardVisible, userLevel, classicNavigation)` | 四个普通值入参，返回 `NavAreaSection[]`（`useMemo`） | 四个入参都是 `MaybeRefOrGetter`，返回 `ComputedRef<NavAreaSection[]>` |
| `WorkspaceAgentLinks` | `{ rooms?, collapsed?, activeSection, onNavigate }` | `:rooms` `:collapsed` `:active-section` + `@navigate(section)` |
| `lib/motion.ts` 的 `Transition` 类型 | `import type { Transition } from 'framer-motion'` | 本文件内自带一个最小接口（`duration?` / `delay?` / `ease?` + 索引签名）并导出，工程里没有 framer-motion |
| `useAppReducedMotion()` | 返回 `{ shouldReduceMotion: boolean, setOverride, override: boolean \| null }` | 返回 `{ shouldReduceMotion: ComputedRef<boolean>, setOverride, override: Readonly<Ref<boolean \| null>> }`；媒体查询监听在 `onScopeDispose` 里解绑，须在组件 `setup` 或 effect scope 内调用 |

## 范围

源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径省略这两个前缀；`S/` = `components/dashboard/sections/`，`O/` = `components/dashboard/sections/overview/`，`D/` = `components/dashboard/`）。

- `S/overview-section.tsx`（835 行，页面入口 + 7 个文件内私有组件 + 1 个 hook）
- `D/nav-beta-badge.tsx`、`D/use-nav-sections.ts`、`D/workspace-agent-links.tsx` + `.test.tsx`、`lib/motion.ts`

目标共 18 个文件：13 个 `.vue`、3 个 `.ts`、2 个测试文件。

**后四个源文件在原版里没有任何非测试调用方**（全仓搜不到导入），属于死代码。按 1:1 转写，**没有在任何地方接线**；目标工程里目前同样没有调用方。

## 通用约定（下表不再逐行重复）

- 文案、Tailwind 类名、`title` / `aria-*` 逐字与源一致。
- 请求只走既有 hooks（`useClusterStatus` / `useVersion` / `useWorkers` / `useTeams` / `useManagers` / `useInfrastructure` / `useDeploymentMode` / `useApiTaskBoard` / `useLatestVersions`），本批没有直接调用 `fetch`，也没有改 hooks / lib / ui 包装 / 别的批次的文件。
- 页面内跳转走 `@/core/router-bridge` 的 `setHash`。
- 源码里**没有任何按 `userLevel` 的显隐或只读分支**；不同等级看到的差异只来自 `useManagers`（`userLevel >= 3` 才发请求）。部署模式分支只在「基础设施健康」卡与洞察条。

## 对照表

### 总览页

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/overview-section.tsx `useRefreshCountdown` | S/overview-section.ts `useRefreshCountdown` | 初值 `ceil(interval/1000)`；每秒按 `Date.now()` 差值重算剩余秒数；到 0 立刻回到初值重新计时；卸载时清定时器 | 已转写 | 入参支持 ref / getter，间隔变化时重置（对应原版 effect 依赖 `intervalMs`）。**纯装饰**：不触发任何刷新，实际刷新由各 hook 自己的 `refetchInterval` 决定——原版如此 |
| 同上 `AnimatedStat` | O/animated-stat.vue | 标签；数值为 `null` 显示「—」，否则显示 `useCounter(value ?? 0, 800)` 的滚动值；右侧图标按 `color` 着色；`sub` 有内容才渲染 `div.mt-1` | 已转写 | `sub` 改具名插槽 |
| 同上 `PhaseMiniBar` | O/phase-mini-bar.vue | 按固定顺序 Running / Ready / Sleeping / Failed / Pending / Stopped / Updating 画分段条；数量为 0 的阶段不画；宽度 = 占比 %；颜色取 `WORKER_PHASE_COLORS`，缺省 `#6b7280`；每段 `title="阶段: 数量"` | 已转写 | 不在固定顺序里的阶段不出现在条上（原版如此） |
| 同上 `ActivityFeedItem` | O/activity-feed-item.vue | 四种类型图标与配色（success / error / warning / info）；标题、可选说明（截断）；相对时间「N秒前 / N分钟前 / N小时前 / N天前」 | 已转写 | 相对时间只在渲染时算一次，不会自己跳动（原版如此） |
| 同上 `HealthCard` | O/health-card.vue | `true` → 健康 / 进度 100 / 绿；`undefined` 或 `null` → 未知 / 0 / 灰；其余 → 异常 / 15 / 红；`detail` 有值才显示（截断） | 已转写 | |
| 同上 `RepoLinks` | O/repo-links.vue | 「AgentTeams」「Dashboard」两个外链，新窗口打开、`rel="noreferrer"`（小屏 `hidden sm:flex` 隐藏）、`title` 为链接地址；地址取 `useLatestVersions` 的 `repositories`，未返回时回落到内置地址 | 已转写 | |
| 同上 `ActiveWorkPanel` | O/active-work-panel.vue | 标题「进行中的工作」+ 右上「任务看板」按钮；加载中 3 条骨架；无项目时空态「暂无进行中的项目」+「在聊天中向团队下达目标后，项目将在此跟踪」；项目行：名称、状态徽章（规划中 / 进行中 / 已暂停 / 已完成 / 未知）、有任务时显示进度条与「done/total 任务」；排序 active → planning → paused → unknown → completed，最多 6 条；按钮与每一行点击都跳任务看板 | 已转写 | 任务按 `projectId === project.runId` 归属；没有 `projectId` 的任务不计入任何项目 |
| 同上 `InsightsBar` | O/insights-bar.vue、O/insight-badge.vue | 调 `computeInsights({ workers, teams, managers, infrastructure, isConnected, deploymentMode })`；结果为空时整条不渲染；每条一个徽章，按严重度选图标与配色（critical 红 / warning 琥珀 / 其余绿，`health` 类用勾、其余用 info）；有 `detail` 时悬停出 tooltip | 已转写 | 单条徽章拆成 `insight-badge.vue`；容器类 `scrollbar-none` 在原版样式里没有定义（等于没写），照搬 |
| S/overview-section.tsx 主体：状态栏 | S/overview-section.vue | 连接徽章「已连接 / 未连接」（绿 / 琥珀，图标随之切换）；`versionData.controller` 有值显示「v版本号」；`clusterStatus.kubeMode` 或 `versionData.kubeMode` 为真显示「K8s 模式」；仓库外链；右侧「自动刷新 Ns」 | 已转写 | |
| 同上：四张指标卡 | 同上 | **活跃 Workers** = phase 为 Running 或 Ready 的数量，未连接为「—」；有 Worker 时下方出分段条 +「运行 / 就绪 / 休眠」计数，失败数 > 0 才显示「失败 N」。**活跃团队** = phase 为 Active 的数量；有团队时出进度条 + 百分比（四舍五入）。**进行中任务** = 状态为 `in_progress` 或 `assigned` 的任务数，加载中为「—」；有任务时显示「完成 done/total」「活跃项目 N」（active + planning）。**Matrix 房间** = Worker `roomID`、团队 `teamRoomID`、Manager `roomID` 去空去重后的数量 | 已转写 | 非 L3 账号不请求 managers，所以房间数不含 Manager 的房间——原版如此（浏览器实测 admin 4、viewer 3） |
| 同上：进行中的工作 / 待决策 / 插件小部件 | 同上 | 依次渲染 `ActiveWorkPanel`、`HitlInboxCard`、`PluginWidgetsGrid`，都不传 props | 已转写 | `hitl-inbox-card.vue`（C8b）与 `plugin-widgets.vue`（B2c）按现有接口只读接入 |
| 同上：Worker 阶段分布（环形图） | 同上 + O/echart.vue + S/overview-section.ts `phasePieOption` | 仅在「已连接且 Worker 数 > 0」时渲染图表行；按 phase 计数；内外半径 50 / 80、扇区间隔 3、标签「阶段: 数量」；扇区颜色 = `useStatusColors()[PHASE_STATUS_TOKEN[phase] ?? 'info']`（随明暗主题变）；悬停提示；底部图例 | 已转写-有偏差 | 见「偏差」1。卡内空态「暂无 Worker 数据」在原版就不可达（外层已要求 Worker 数 > 0），照搬 |
| 同上：团队就绪状态（柱状图） | 同上 + `teamReadinessBarOption` | 每个团队两根柱：就绪 Workers（`#10b981`）、总 Workers（`#14b8a6`），柱顶圆角 2；团队名超过 10 个字符截断加「...」；虚线网格（透明度 0.3）；x 轴字号 11、y 轴字号 12；悬停提示；底部图例；没有团队时显示「暂无团队数据」 | 已转写-有偏差 | 见「偏差」1 |
| 同上：操作动态 | 同上 | 取通知 store 里按时间倒序的前 10 条；为空时空态「暂无操作动态」+「执行操作后将在此显示」 | 已转写 | |
| 同上：基础设施健康 | 同上 | 未连接 →「连接 Controller 后查看基础设施状态」；已连接但无数据 →「未获取到基础设施信息」；`mode !== 'k8s'` 显示 MinIO；`mode !== 'embedded'` 显示 Higress Gateway、Higress Console、Kubernetes；Matrix、Controller 恒显示；SGLang 仅在 `sglang` 存在且 `endpoint !== ''` 时显示 | 已转写 | Higress 判定是 `state === 'reachable'`，所以 `higress` 字段缺失时显示「异常」而不是「未知」——原版如此，未修。`mode` 为 `null`（尚未取到）时 MinIO 与 Higress / Kubernetes 同时显示——原版如此 |
| 同上：快捷操作 | 同上 | 四个按钮：创建 Worker → `workers`、创建团队 → `teams`、创建用户 → `humans`、Matrix 聊天 → `chat` | 已转写 | **不按 `userLevel` 门控**，只读账号也看得到「创建 …」按钮——原版如此，未修。按钮只是跳转，不会打开创建弹窗 |
| 同上：进场动画 | 同上 `<style scoped>` | 状态栏、四张指标卡、两张图表、操作动态、基础设施健康、快捷操作依次淡入上移（0.3s，delay 0 / 0.05 / … / 0.45s） | 已转写-有偏差 | 见「偏差」2 |

### 零散遗留文件（原版无调用方）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| D/nav-beta-badge.tsx `NavBetaBadge` | D/nav-beta-badge.vue | 渐变「Beta」小药丸，`title="Beta 功能"`，不响应指针 | 已转写 | 原版无调用方，未接线 |
| D/nav-beta-badge.tsx `NavBetaDot` | D/nav-beta-badge-dot.vue | 折叠侧栏用的右上角渐变小圆点，`title="Beta 功能"` | 已转写 | 原版无调用方，未接线；清单外新增文件 |
| D/use-nav-sections.ts | D/use-nav-sections.ts | 按 `isNavItemVisible` 过滤导航项；经典导航 → 单个无标题区域 + `legacyNavGroups` 分组（空组剔除）；工作台导航 → 先剔除 `mergedInto` 的项，再按 `navAreas` × `navGroups` 分组（空组剔除） | 已转写 | 原版无调用方，未接线；没有写单测（原版也没有） |
| D/workspace-agent-links.tsx | D/workspace-agent-links.vue | 「你的 Agent」标题（折叠时隐藏）；每个房间一个按钮：`agentRole === 'operations'` 显示「平台助手」+ 盾牌图标 +「平台管理与运维」，否则显示房间名 + 机器人图标 +「Team Leader · 团队协作」；`aria-label="与…对话"`；当前在聊天页且是激活房间时 `aria-current="page"` 并高亮；点击先通知切到 `chat` 再 `openChatRoom(room.id)`；折叠时只留图标；无房间且未折叠时显示「可用的助手将在这里显示」 | 已转写 | 原版无调用方，未接线 |
| lib/motion.ts | lib/motion.ts | 常量 `MOTION_BUDGET_MS` / `MOTION_BUDGET_SEC` / `MOTION_EASE_OUT` / `MOTION_PRESETS` 逐字；`useAppReducedMotion`：读 `localStorage['agentteams_reduced_motion']` 作为显式开关，监听 `prefers-reduced-motion`，`setOverride(null)` 清除、其余写入；`getSafeTransition`：减弱动效时返回 `{ duration: 0 }`，否则在默认值上叠加传入项 | 已转写 | 原版无调用方，未接线；没有写单测（原版也没有） |

### 测试

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| D/workspace-agent-links.test.tsx | D/workspace-agent-links.test.ts | 原版 1 条（渲染两类助手、点击后通知切页并打开房间）；另补 3 条（激活态、折叠态、空态） | 已转写 | 共 4 条 |
| （新增，原版总览页没有测试） | S/overview-section.test.ts | 91 条（78 个 `it` 声明，其中 5 个表驱动，展开后 91）。纯函数部分 29 个声明：倒计时 3、分段条 3、相对时间 1（表驱动）、动态排序 1、健康态 3、仓库链接 2、项目行 3、指标计算 7、洞察图标配色 2、图表配置 4。页面部分 49 个声明：状态栏 7、四指标卡 10、洞察条 5、进行中的工作 5、待决策卡与插件小部件 3、图表 7、操作动态 2、基础设施健康 8、快捷操作 2 | 新增 | hooks 全部替身；`echarts/core` 的 `init` 替身（断言 `init` / `setOption` / `resize` / `dispose` 调用）；`hitl-inbox-card.vue` 用桩；`plugin-widgets.vue` 用真实组件 + 真实扩展 store |

## 偏差与未验证

### 偏差

1. **图表库换成 echarts 后的视觉差异**（已在浏览器里看过成图）：
   - 柱状图的竖向虚线画在类目分界处，recharts 画在类目中心。
   - 环形图标签的引线是 echarts 的两段折线，recharts 是一段直线；标签位置由 echarts 自动避让。
   - 悬停提示框：白底、`#ccc` 边框、条目按系列色着色，与 recharts 默认一致；类目名一行在 recharts 里是黑色，这里继承 echarts 默认文字色。
   - 首次绘制的动画曲线与时长是 echarts 默认值。
   - 环形图悬停不放大、柱状图悬停不变色（已按 recharts 行为关掉），图例点击不隐藏系列（同）。
   - 提示框内容用 DOM 节点 + `textContent` 生成，后端返回的名称不进 `innerHTML`。
2. **进场动画**用 CSS 关键帧替代 framer-motion：时长 0.3s、`ease-out`，与 framer-motion 默认的补间曲线不完全相同；没有接 `prefers-reduced-motion`（原版这一页也没有接）。
3. **新增两个原版没有对应物的自用组件**：`O/echart.vue`（echarts 容器）、`O/insight-badge.vue`（洞察条的单条徽章，原版写在 `map` 里）。
4. **清单外新增文件** `D/nav-beta-badge-dot.vue`（原版 `nav-beta-badge.tsx` 的第二个导出）。

### 按原版保留的行为（未修）

- 快捷操作不按等级门控；只读账号也能看到并点击「创建 Worker / 创建团队 / 创建用户」，点击只是跳转。
- 「自动刷新 Ns」倒计时不驱动任何请求。
- `higress` 字段缺失时两行 Higress 显示「异常」。
- 环形图卡内空态不可达。
- 洞察条容器的 `scrollbar-none` 类没有样式定义。
- 相对时间不自动更新。

### 浏览器验证（mock 18837 + vite 6037，Playwright headless）

已验证（admin / L3 与 viewer / L1 各跑一遍，截图在 `/tmp/c9b/`）：

- 进入 `/agentteams/console/system/overview` 无 pageerror；console 里唯一的错误是 `404 /api/dashboard/theme/`（不是本页发的请求）。
- 状态栏：已连接、v1.4.1、两个仓库外链、倒计时在走；mock 为 embedded 模式，没有「K8s 模式」徽章。
- 指标卡与 mock 数据逐项对过：Worker 12 个里 Running 5 + Ready 1 → 活跃 6，休眠 2、失败 1；团队 4 个里 Active 2 → 50%；任务 14 条、进行中 3、完成 3、活跃项目 2；房间数 admin 4（含 Manager 的 `!ops`）、viewer 3。
- 洞察条 5 个徽章；悬停「1 个 Worker 处于失败状态」弹出「deployer」。
- 进行中的工作 4 行，顺序与进度与 mock 一致；「任务看板」与项目行都跳到 `/agentteams/workbench/tasks`。
- 待决策卡（C8b 的真实组件）挂载并显示条目；插件小部件区挂载 3 张卡。
- 两张图表都画出（SVG，542×220）：环形图 7 个阶段标签合计 12；柱状图 4 个团队、图例两项；两张图的悬停提示都弹出且数值正确；视口变窄后图表宽度跟着变（542 → 372）。
- 基础设施健康 3 行（MinIO / Matrix / Controller，均「健康」）；操作动态为空态。
- 快捷操作跳转：创建 Worker → `/agentteams/console/resources/team-agents?tab=agents`，创建团队 → `…/team-agents?tab=teams`，创建用户 → `/agentteams/console/resources/humans`，Matrix 聊天 → `/agentteams/workbench/space`。
- viewer：页面结构与 admin 相同，四个快捷按钮都在（符合源码"无等级分支"）；差异只有 Matrix 房间数为 3，以及待决策卡的条目更少（那是 C8b 组件自己的逻辑）。

未在浏览器里看到、只有单测覆盖：

- k8s 模式分支（「K8s 模式」徽章、Higress Gateway / Console、Kubernetes 三行，MinIO 隐藏）——mock 固定为 embedded。
- SGLang 行——mock 的 infrastructure 没有带非空 `endpoint` 的 `sglang`。
- 操作动态列表——需要先在别的页面触发通知。
- 未连接态（指标「—」、图表行隐藏、基础设施提示文案）。
- 「未知 / 异常」健康态——mock 三项都是健康。
- 亮色主题下的图表配色。
- operator（L2）账号没有单独跑。

零散遗留文件（`nav-beta-badge*.vue`、`use-nav-sections.ts`、`workspace-agent-links.vue`、`lib/motion.ts`）没有调用方，**没有在浏览器里出现过**；`workspace-agent-links.vue` 有 4 条单测，其余三个只过了类型检查与 lint。
