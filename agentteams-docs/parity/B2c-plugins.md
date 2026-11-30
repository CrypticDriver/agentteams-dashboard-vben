# B2c · 插件宿主组件 + 两个内置插件 对照清单

范围：源 `ref/dashboard/src/components/plugins/**`（7 个源文件 + 6 个测试）与 `ref/dashboard/src/plugins/**`（9 个源文件 + 3 个测试）→ 目标 `apps/web-antdv-next/src/agentteams/components/plugins/**`、`apps/web-antdv-next/src/agentteams/plugins/**`（下文路径都省略这两个前缀）。另含 `apps/web-antdv-next/vite.config.ts` 的开发代理两条。`lib/plugins/**` 是 B1 已转写的部分，本任务**没有改动**（契约类型在那里，本文第 2 节按现状描述）。

通用约定（下表不再逐行重复）：

- 路径 1:1：`foo.tsx` → `foo.vue`，`*.test.tsx` → `*.test.ts`。一个源文件里有多个组件时，除主组件外的拆成同目录的独立 SFC（表里逐个列出）。
- `lucide-react` → `@lucide/vue`；`sonner` → `@/core/toast` 的 `toast`；`fetch` → `@/core/request` 的 `atFetch`；zustand store → `@/core/zstore`（`useXStore()` 返回 `ComputedRef`）。
- 回调 prop `onXxx` → `defineEmits`；`value` + `onChange` → `v-model:value`。
- Tailwind 类名、文案、`data-*`、`aria-*` 逐字与源一致。
- React `<Suspense fallback>` → Vue `<Suspense>` + `#fallback`；Radix `asChild` 的 Tooltip → `TooltipTrigger` 直接包按钮（UI 封装层没有 `asChild`）。
- 源里的 `useEffect(() => { … }, [])` 挂载副作用 → `onMounted`；卸载清理 → `onBeforeUnmount`。

## 1. 对照表

### 1.1 宿主组件 `components/plugins/`

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| plugin-icons.ts | plugin-icons.ts | `resolvePluginIcon(name)`：名字转小写后查表，空或查不到回落 `Puzzle`；`PLUGIN_ICON_NAMES` 导出全部可用名；图标表与源逐项一致 | 已转写 | 返回类型由 `LucideIcon` 改为 Vue `Component` |
| plugin-error-boundary.tsx | plugin-error-boundary.vue | props `pluginId` / `pluginName?` / `variant?: 'block' \| 'inline'`（默认 `block`）；子内容渲染出错时：记录错误、`console.error('[plugins] 插件 <id> 渲染出错:', err)`、不再向上冒泡；`inline` 形态显示 `插件「<名字或 id>」加载失败`；`block` 形态显示卡片（`data-plugin-error="<id>"`）：`插件「…」渲染失败` + 错误 message + 「重试」；点「重试」清掉错误态重新渲染子内容，仍出错则回到失败卡片 | 已转写-有偏差 | 用 `onErrorCaptured` 实现。Vue 会把事件回调里抛的错也送进来，React 错误边界不接这类错误；这里按 `info` 放行（开发态 `native event handler` / `component event handler`，生产态错误码 5 / 6），保持与源同样的隔离范围，有用例覆盖 |
| plugin-detail-blocks.tsx | plugin-detail-blocks.vue | props `entity` / `data`；该实体类型没有区块时不渲染任何东西；有则 `data-testid="plugin-detail-blocks"`，每个区块一个带边框的容器，外包 `inline` 形态错误边界 + Suspense（占位 `加载中…`），区块组件收到 `entity = data` | 已转写 |  |
| plugin-nav-items.tsx | plugin-nav-items.vue | props `activeSection` / `collapsed`；没有菜单项时不渲染；展开态显示分组标题「插件」+ 图标 + 文字；收起态只有图标，按钮带 `title`，外包右侧 Tooltip；按钮带 `data-nav-section`（`href` 目标没有）与 `data-plugin-menu-item="<pluginId>:<id>"`；当前版块等于菜单目标时用激活样式；点击：`plugin-route` 目标 → 导航到 `plugin-route:<pluginId>/<routeId>`，`section` 目标 → 导航到该内置版块，`href` 目标 → `window.open(url, '_blank', 'noopener,noreferrer')` 且不触发导航 | 已转写-有偏差 | `onNavClick(sectionId)` → 事件 `navClick`（模板里 `@nav-click`） |
| plugin-route-view.tsx | plugin-route-view.vue | 按版块 id `plugin-route:<pluginId>/<routeId>` 找到已注册的页面：显示标题（`h1`）+ 错误边界 + Suspense（占位 `SectionSkeleton`），页面组件收到 `pluginId`；id 解析不出来 → `无效的插件页面地址`；找不到页面或插件未启用 → `插件页面不存在或插件未启用（<pluginId>/<routeId>）`；两种情况都带拼图图标 | 已转写-有偏差 | `sectionId` 改为可选：不传时从当前路由取（`/agentteams/plugin/:routeId?plugin=<pluginId>`），没有路由上下文按无效地址处理。页面组件的 props 用对象形式 `v-bind` 传，避免没声明 props 的函数组件收到 `plugin-id` |
| plugin-toolbar-buttons.tsx | plugin-toolbar-buttons.vue | 无 props；没有按钮时不渲染；有则 `data-testid="plugin-toolbar"`；提供了 `component` 的按钮：渲染该组件，外包 `inline` 错误边界 + Suspense；否则渲染 ghost 图标按钮（`h-9 w-9`，`data-plugin-toolbar-button="<pluginId>:<id>"`），Tooltip 显示 `label`，点击调 `onClick` | 已转写 |  |
| plugin-widgets.tsx | plugin-widgets.vue | 没有组件时不渲染；有则 `data-testid="plugin-widgets"` 的网格（1 / 2 / 3 列），`size === 'lg'` 的占满整行；每格一个 `block` 错误边界 + Suspense（占位 `SectionSkeleton`） | 已转写 | 源导出名 `PluginWidgetsGrid`，SFC 默认导出 |

测试：

| 源文件 | 目标文件 | 用例数（源 → 目标） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| plugin-detail-blocks.test.tsx | plugin-detail-blocks.test.ts | 3 → 4 | 已转写 | 新增：挂载后注册 / 移除的区块能响应式出现 / 消失 |
| plugin-error-boundary.test.tsx | plugin-error-boundary.test.ts | 4 → 6 | 已转写 | 新增：「重试」；事件回调抛错不翻边界 |
| plugin-nav-items.test.tsx | plugin-nav-items.test.ts | 4 → 6 | 已转写 | 新增：`section` / `href` 目标；收起态 |
| plugin-route-view.test.tsx | plugin-route-view.test.ts | 4 → 6 | 已转写 | 新增：页面出错被边界隔离；不传 `sectionId` 且无路由上下文 |
| plugin-toolbar-buttons.test.tsx | plugin-toolbar-buttons.test.ts | 3 → 4 | 已转写 | 新增：自定义组件出错显示 `inline` 失败提示 |
| plugin-widgets.test.tsx | plugin-widgets.test.ts | 3 → 4 | 已转写 | 新增：`lg` 跨列 |
| （无） | url-plugin-chain.test.ts | 0 → 4 | 新增 | 第三方插件整条链，见 2.6 |

### 1.2 内置插件登记 `plugins/index.ts`

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| index.ts | index.ts | `BUNDLED_PLUGINS`：监控面板、问天诊断两项，各带清单 + 懒加载的 `load()`；导出类型 `BundledPluginSource` | 已转写-有偏差 | 源里是 `lib/plugins/manager.ts` 直接 import 本文件（lib 依赖插件组件）。转写后方向反过来：新增 `installBundledPlugins(): void`，把列表交给 `@/lib/plugins/bundled` 的 `registerBundledPlugins()`；可重复调用。外壳须在 `usePluginSystem()` 之前调用（`core/runtime.ts` 已按此顺序写好） |

### 1.3 监控面板 `plugins/monitor-panel/`

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| manifest.ts | manifest.ts | id `monitor-panel`、名称「监控面板」、版本 `1.0.0`、`dashboardVersion >=0.2.0`、扩展点 `sidebar-menu` / `route` / `dashboard-widget`、权限 `network` | 已转写-有偏差 | `entry.dashboard` 由 `index.tsx` 改为 `index.ts`（内置插件不按这个字段加载，只是如实反映文件名） |
| index.tsx（生命周期） | index.ts | `activate(api)`：依次注册页面 `monitor`（标题「监控面板」）、菜单项 `monitor`（图标 `activity`，目标 `plugin-route` / `monitor`）、仪表盘组件 `cluster-health`（标题「集群健康概览」，`size: 'md'`），然后 `api.log.info('监控面板插件已激活')`；`deactivate()`：按后进先出逐个注销；默认导出 `{ activate, deactivate }` | 已转写-有偏差 | 源里页面 / 组件是闭包了 `api` 的函数组件；这里是同样闭包 `api` 的 Vue 函数组件（`() => h(View, { api })`，`inheritAttrs = false`），视图本体在 SFC 里 |
| index.tsx（`MonitorPage`） | monitor-page.vue | 挂载时并发取集群状态 / 版本 / Worker 列表，成功后发事件 `monitor-panel:refreshed`（`{ at }`）；失败显示 `数据加载失败：<message>`（非 Error 时 `加载失败`）；「刷新」按钮加载中禁用且图标旋转；三张统计卡 Workers / 团队 / Humans（未取到显示 `--`）；「运行环境」卡：部署模式 `Kubernetes` / `Embedded` / `--`、Controller 版本（缺省 `--`）；「Worker 状态分布」卡：按 `phase` 计数的徽标（缺 `phase` 记 `Unknown`），没有 Worker 显示 `暂无 Worker 数据`；页头徽标「示例插件」 | 已转写 |  |
| index.tsx（`ClusterHealthWidget`） | cluster-health-widget.vue | 挂载时取集群状态；取到前显示 `加载中…`，取到后显示 Workers / 团队 / Humans 三个数字；请求失败静默（保持 `加载中…`）；卸载后到达的结果丢弃；标题「集群健康概览」+ 徽标「插件」 | 已转写 |  |
| index.tsx（`StatCard`） | stat-card.vue | 图标 + 数值 + 标签（标签前固定一个 `Server` 小图标，与源一致） | 已转写 | `icon` 以组件 prop 传入 |
| index.tsx（类型与守卫） | types.ts | `ClusterStatusSnapshot` / `VersionSnapshot` / `WorkerRow`、`isClusterStatus()` | 已转写 | 两个 SFC 共用，单独成文件 |
| index.test.tsx | index.test.ts | 4 → 4 | 已转写 |  |
| render.test.tsx | render.test.ts | 2 → 2 | 已转写 |  |

### 1.4 问天诊断 `plugins/wen-tian/`

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| manifest.ts | manifest.ts | id `wen-tian`、名称「问天诊断」、版本 `1.1.0`、`dashboardVersion >=0.2.0`、扩展点 `sidebar-menu` / `route` / `dashboard-widget`、权限 `network` | 已转写-有偏差 | `entry.dashboard`：`index.tsx` → `index.ts` |
| index.tsx（生命周期与再导出） | index.ts | `activate(api)`：依次注册页面 `diagnose`（标题「问天诊断」）、菜单项 `wen-tian-diagnose`（图标 `stethoscope`，目标 `plugin-route` / `diagnose`）、仪表盘组件 `wen-tian-health`（标题「环境健康概览」，`size: 'md'`），`api.log.info('问天诊断插件已激活')`；`deactivate()` 后进先出注销；默认导出 `{ activate, deactivate }`；再导出 `DiagnosisReport`、`analyzeWorkers` / `buildChecks` / `buildReport`、类型 `CheckResult` | 已转写-有偏差 | 页面 / 组件包装同监控面板 |
| index.tsx（`WenTianHealthWidget`） | health-widget.vue | 挂载时取集群状态（字段逐个做数字 / 布尔归一）；首次加载且无数据显示 `加载中…`；否则显示三个数字（缺省 0）+ 「打开问天诊断」按钮（`api.dashboard.navigate('plugin-route:wen-tian/diagnose')`）；请求失败静默；卸载后到达的结果丢弃；标题「环境健康概览」+ 徽标「问天」 | 已转写 |  |
| diagnosis-model-select.tsx | diagnosis-model-select.vue | 两种形态。下拉形态：首项「默认模型」（副标题 `服务器配置（AGENTTEAMS_DEFAULT_MODEL），经 AI 网关调用`，对应空值）；「已配置的服务商模型」组（别名 + `路由 → 服务商 / 目标模型`）与「内置别名（需配置路由）」组（别名 + 徽标「内置」），空组不显示；分隔线后「自定义别名…」；选中项下方提示三选一：空值 → 默认模型说明，已配置 → `经路由 … 转发至 … / …`，内置 → 需先配置路由的琥珀色提示。自定义形态：输入框（`aria-label="诊断模型别名"`）+ 「从列表选择」（回到下拉并清空值）。进入自定义形态时先把值清空；外部值不在已知别名里时直接以自定义形态打开；自定义形态下输入的值正好是已知别名时自动回到下拉。两种形态下 `sessionIssue` 非空都显示 `模型别名组暂不可用：…` 提示。`disabled` 同时禁用下拉、输入框、「从列表选择」 | 已转写-有偏差 | `onChange(value)` → 事件 `update:value`（可 `v-model:value`） |
| diagnosis-report.tsx（`DiagnosisReport`） | diagnosis-report.vue | Markdown（含 GFM：表格、删除线、任务列表）渲染，各标签映射与源一致：`h1/h2/h3` 降两级为 `h3/h4/h5`；`p` / `ul` / `ol` / `li` / `blockquote` / `hr` / `thead` / `th` / `td` 用源里的类名；`a` 新窗口打开（`target="_blank" rel="noopener noreferrer"`）；`table` 外包横向滚动容器；`pre` 映射为 `<div class="my-1">`；带语言的围栏代码走可复制代码块；原样 HTML 当文本显示、不注入；不在白名单里的链接协议置空；`streaming` 为真时末尾显示闪烁光标 | 已转写-有偏差 | 没有 Vue 版 react-markdown，按它的内部流程自己拼管线：`remark-parse` → `remark-gfm` → `remark-rehype`（`allowDangerousHtml`）→ 原样 HTML 降为文本 + URL 属性过协议白名单（与 react-markdown 的 `defaultUrlTransform` 同一规则）→ `hast-util-to-jsx-runtime` 出 VNode。用到的五个包（`unified`、`remark-parse`、`remark-gfm`、`remark-rehype`、`hast-util-to-jsx-runtime`）已在 `apps/web-antdv-next/package.json` 里，未新增依赖。另见 3.2（保留的原版缺陷） |
| diagnosis-report.tsx（`ReportCodeBlock`） | diagnosis-report-code-block.vue | 标题栏显示语言（缺省 `code`）+ 复制按钮（`title="复制代码"`）；点击复制代码文本，图标换成对勾，2 秒后换回 | 已转写 |  |
| diagnostics-page.tsx（`DiagnosticsPage`） | diagnostics-page.vue | **数据加载**：挂载时并发取集群状态 / 版本 / Workers / 团队 / Humans / `GET /api/agentteams/infrastructure/`；失败显示 `数据加载失败：<message>`（非 Error 时 `加载失败`）；「刷新」加载中禁用且图标旋转。**概览**：四张统计卡 Workers（`N 运行中`，Running 或 Ready）/ 团队（`N 活跃`）/ Humans（`N 活跃`）/ 部署模式（`K8s` / `Embedded` / `--`）。**复制报告（页头）**：加载中禁用；复制 9 行摘要（标题、生成时间、三项计数、部署模式、两个版本）；成功 toast `诊断报告已复制到剪贴板` 且图标换对勾 2 秒，失败 toast `复制失败，请手动复制`。**诊断表单**：症状描述（必填，空白时诊断按钮禁用）；时间范围（10 分钟 / 30 分钟 / 1 小时 / 6 小时 / 1 天，默认 1 小时）；容器过滤、房间过滤（可选，发送前去首尾空白，空则不带）；PII 脱敏开关（默认开）；Matrix 登录状态提示两种文案；诊断模型选择。**AI 日志分析诊断**：`POST /api/agentteams/wen-tian/logs/`（SSE），body 含 `range` / `redact` / `container?` / `room?` / `homeserver?`（已登录 Matrix 时）/ `symptom` / `model?` / `snapshot`（7 项健康检查拼成的环境快照）；已登录 Matrix 时带 `Authorization: Bearer <token>`；运行中：按钮文案 `诊断中…`、标题旁百分比徽标、进度条 + 进度文案（空时 `正在收集日志并分析…`，初始 `准备中…`）、表单各项禁用；事件 `progress` 更新进度，`chunk` 追加正文，`result` 用最终答案替换正文、记下模型名与完成时间、toast `AI 日志分析诊断完成`，`error` 显示错误文案并 toast `AI 日志分析诊断失败`（已收到的正文保留）；HTTP 非 2xx 显示 `HTTP <status>: <响应体前 300 字>`；再次点击或离开页面时中止上一个流，中止不报错。**报告面板**：有正文时显示，标题「AI 诊断报告」，完成后附 `· <模型名或「默认模型」> · <本地时间>`，「复制报告」复制正文。**仅收集日志 ZIP**：`POST /api/agentteams/debug-log/`；文件名取 `Content-Disposition`，取不到用 `agentteams-debug-log-<时间戳>.zip`；用临时 `<a download>` 触发下载后移除并释放 blob URL；成功 toast `日志包已下载：<文件名>`；失败 toast 服务端 `error` 字段，非 JSON 时 `HTTP <status>`；进行中按钮文案 `正在收集，请稍候…`，诊断进行中禁用 | 已转写 | 7 项健康检查（部署模式、版本信息、Workers、团队、Humans、基础设施、健康汇总）的判级与文案逐字与源一致 |
| diagnostics-page.tsx（`SummaryStat`） | summary-stat.vue | 图标 + 数值（`textMode` 时字号小一档）+ 标签 + 可选副标题 | 已转写 | `icon` 以组件 prop 传入 |
| lib/diagnostics.ts | lib/diagnostics.ts | `isObject` / `asNumber` / `asString`；`analyzeWorkers`；`buildChecks`；`buildReport`；`collectSSE`（逐行解析 `event:` / `data:`，空行复位事件名，非 JSON 的 data 行忽略）；`RANGE_OPTIONS`；`filenameFromDisposition`；类型 `ClusterStatusSnapshot` / `VersionSnapshot` / `WorkerRow` / `Severity` / `CheckResult` | 已转写 | 与源的差异只有：`fetch` → `atFetch`；`res.body!` → 类型断言；格式与成员排序；几处相邻的 `lines.push` 合并（输出逐字相同） |
| index.test.tsx | index.test.ts | 11 → 11 | 已转写 |  |
| （无） | diagnosis-report.test.ts | 0 → 9 | 新增 | 核对自拼管线的各标签输出与源的 `components` 映射一致 |
| （无） | diagnosis-model-select.test.ts | 0 → 11 | 新增 | 两种形态的切换规则与各条提示 |
| （无） | diagnostics-page.test.ts | 0 → 14 | 新增 | 数据加载、SSE 诊断流、ZIP 导出、复制报告 |

合计：源测试 9 个文件 38 条，全部转写；目标 13 个文件 85 条。

### 1.5 `apps/web-antdv-next/vite.config.ts`

只在已有的 `/api` 开发代理旁边加了两条（同一个目标变量 `VITE_AT_MOCK_TARGET`；独立模式缺省 `http://127.0.0.1:8787`）：

- `/plugins/` → mock 服务。服务端安装的插件清单与入口 JS 在 `/plugins/<id>/…`，浏览器要同源取（入口用 `import()` 加载）。
- `/__mock` → mock 服务控制面。

页面路由都在 `/agentteams/*` 下，不冲突。

## 2. 新的插件契约（Vue）

原版第三方插件是 React ES 模块，移植后不能再运行（已知并接受的偏差，见 3.1）。下面是移植后的契约；类型定义在 `lib/plugins/types.ts`。

### 2.1 插件包的形态

- 一个 `plugin.json` 清单 + 一个浏览器可直接 `import()` 的 ES 模块入口（已打包好的单文件 JS；宿主不编译 `.vue` / `.ts`）。
- 清单字段：`id`（小写字母、数字、`-`、`_`）、`name`、`version`（语义化版本）、`entry.dashboard`（相对清单地址的路径或绝对 URL）；可选 `dashboardVersion`（或上游风格的 `min_version`）、`extensionPoints`、`permissions`、`dependencies`、`description` / `author` / `homepage`。
- 入口模块导出 `activate(api)`，可选 `deactivate()`；或者默认导出 `{ activate, deactivate }`。两者都可以是异步函数。

### 2.2 怎么提供 Vue 组件

- 插件组件必须由**宿主的同一个 Vue 运行时**创建。入口不要自己打包一份 Vue，从宿主全局取：

  ```js
  const host = window.__AGENTTEAMS_DASHBOARD_HOST__;
  const { defineComponent, h, ref } = host.Vue;
  ```

  宿主全局：`{ version, pluginApiVersion: 1, Vue, events: { on, off, emit } }`，在插件系统初始化时装好，早于任何插件入口被加载。

- 可以注册三种东西：`defineComponent(...)` 的组件、带 `render` 的选项对象、函数组件（`(props) => h(...)`）。函数组件要读 props 必须声明（`Page.props = ['pluginId']`），否则值落在 attrs 里。
- 各扩展点传给组件的 props：

  | 扩展点 | 注册方法 | 组件收到的 props |
  | --- | --- | --- |
  | `route` 独立页面 | `registerRoute({ id, title, component })` | `pluginId` |
  | `dashboard-widget` 仪表盘组件 | `registerWidget({ id, title, component, size?, order? })` | 无 |
  | `detail-panel` 详情面板区块 | `registerDetailBlock({ id, entity, component, order? })`，`entity` 为 `worker` / `team` / `manager` / `human` | `entity`（宿主传入的实体数据） |
  | `toolbar` 工具栏按钮 | `registerToolbarButton({ id, label, icon?, onClick?, component?, order? })` | 给了 `component` 时渲染它（无 props），否则渲染图标按钮 |
  | `sidebar-menu` 侧边栏菜单 | `registerMenuItem({ id, label, icon?, target, order? })` | 不提供组件；`target` 为 `{ type: 'plugin-route', routeId }` / `{ type: 'section', sectionId }` / `{ type: 'href', url }` |

- `icon` 是 lucide 图标名字符串（可用名见 `PLUGIN_ICON_NAMES`），由宿主解析，查不到用拼图图标。
- 组件可以是异步的（`async setup`）：宿主在每个挂载点外面包了 `<Suspense>`。
- 需要拿 `api` 的组件，像两个内置插件那样在 `activate` 里用闭包包一层：`const Page = () => h(PageView, { api })`。

最小示例（本次在真实浏览器里跑通的就是这个形态，见 2.6）：

```js
const host = window.__AGENTTEAMS_DASHBOARD_HOST__;
const { defineComponent, h, ref } = host.Vue;

const Page = defineComponent({
  props: { pluginId: { type: String, default: '' } },
  setup(props) {
    const count = ref(0);
    return () =>
      h('div', [
        h('p', 'page of ' + props.pluginId),
        h('button', { onClick: () => count.value++ }, 'clicked ' + count.value),
      ]);
  },
});

export function activate(api) {
  api.registerRoute({ id: 'hello', title: 'Hello', component: Page });
  api.registerMenuItem({
    id: 'hello-menu',
    label: 'Hello Page',
    icon: 'activity',
    target: { type: 'plugin-route', routeId: 'hello' },
  });
}

export function deactivate() {}
```

```json
{
  "id": "hello-vue",
  "name": "Hello Vue",
  "version": "1.0.0",
  "entry": { "dashboard": "index.js" },
  "extensionPoints": ["route", "sidebar-menu"]
}
```

用 SFC 写插件时，构建要把 `vue` 指到一个从宿主全局再导出的垫片模块，产物里不能带第二份 Vue。这条构建方式本次没有实际搭过，只验证了上面这种直接用 `h` 的写法。

### 2.3 `activate(api)` 拿到的 api

| 成员 | 说明 |
| --- | --- |
| `pluginId` / `dashboardVersion` / `pluginApiVersion` | 插件 id、宿主版本（`1.4.1`）、契约版本（`1`） |
| `registerMenuItem` / `registerRoute` / `registerWidget` / `registerDetailBlock` / `registerToolbarButton` | 见 2.2；都返回注销函数 |
| `registerComponent(point, contribution)` | 按扩展点 id 分发的通用注册；未知扩展点抛错 |
| `events.on / off / emit` | 宿主事件总线；`on` 返回注销函数，停用时宿主会一并清掉 |
| `store.getState / setState / subscribe` | 每个插件一份独立的持久化状态（localStorage 键 `agentteams-plugin-state:<id>`），卸载时清除 |
| `http.fetch / get / post` | 走宿主的请求层（带会话），路径经 `apiUrl()`；`get` / `post` 非 2xx 抛错 |
| `dashboard.navigate(sectionId)` | 跳到内置版块或插件页面（`plugin-route:<pluginId>/<routeId>`） |
| `dashboard.toast(message, type?)` | `info`（缺省）/ `success` / `warning` / `error` |
| `dashboard.getClusterStatus / getVersion / listWorkers / listTeams / listManagers / listHumans` | 只读数据 |
| `dashboard.listBuckets / listObjects / uploadObject / getDownloadUrl / presignDownloadUrl / presignUploadUrl` | 存储相关 |
| `log.info / warn / error` | 带 `[plugin:<id>]` 前缀的控制台输出 |

约束：清单里写了 `extensionPoints` 时，只能往声明过的扩展点注册，否则注册调用抛错；同一插件内同一扩展点的 `id` 要合法且唯一。

### 2.4 生命周期（加载 / 启用 / 停用 / 卸载）

- 来源三种：内置（编进宿主包）、服务端安装（管理员上传 zip，`GET /api/dashboard/plugins` 给出清单地址 `/plugins/<id>/plugin.json`）、按 URL 安装（任意清单地址）。开发时还可以用 `VITE_AT_PLUGIN_DEV_URLS` 配清单地址，入口内容变化会自动重新加载。
- 加载：取清单 → 校验 → 记录 → 运行时 `import()` 入口 → `activate(api)`。成功状态 `active`。
- 停用：调 `deactivate()`，随后宿主强制清掉该插件注册过的全部内容（即使 `deactivate` 没清干净），状态 `disabled`；界面上的菜单项、页面、组件、按钮随之消失。
- 启用：重新 `activate`。
- 卸载：先停用，删记录，清该插件的持久化状态；服务端安装的插件还会调 `DELETE /api/dashboard/plugins/<id>`。

### 2.5 沙箱边界

- **没有 JS 沙箱**：插件代码与宿主在同一个页面上下文里运行，能访问 `window`、DOM、同源请求（与原版相同）。只应安装可信来源的插件；服务端安装限管理员。
- 隔离的是这些：
  - 状态：每个插件一份独立 store，拿不到别的插件或宿主的 store（通过 api 这条路）。
  - 注册内容：全部记在宿主这边，停用 / 卸载 / 激活失败时由宿主兜底清理。
  - 渲染错误：每个挂载点一个错误边界，组件渲染、`setup`、生命周期里抛错只影响它自己那一块（页面 / 组件是带「重试」的卡片，区块 / 工具栏是一行提示），宿主页面和其他插件不受影响。
  - 激活失败：`activate` 抛错 → 状态 `error` 并记下错误信息，抛错前注册到一半的内容被清掉，其他插件不受影响。
- 不隔离的：事件回调里抛的错（点击处理函数等）不会让边界显示失败卡片，按 Vue 的全局错误处理走（与 React 错误边界的范围一致）；插件自己发起的定时器、全局监听要在 `deactivate` 里自己清。

### 2.6 这条链验证到了哪一步

- 单元测试（`components/plugins/url-plugin-chain.test.ts`，jsdom）：入口是一段真正的 ES 模块源码（`data:` URL），由运行时原生 `import()` 加载、不经打包器，只能从宿主全局拿 Vue。覆盖：五个扩展点都渲染出来（有状态组件能响应点击）；同一插件里一个组件渲染抛错只坏它那一格；停用 → 全部消失、启用 → 回来、卸载 → 记录清除并调了服务端删除接口；`activate` 抛错 → `error` 状态、半截注册被清、另一个插件照常；原版 React 写法的插件 → 激活成功、渲染失败、被错误边界接住。测试里只把 loader 的 `new Function('url', 'return import(url)')` 换成等价的原生 `import()`（前者在 vitest 的模块运行器里执行不了），其余都是真实代码。
- 真实浏览器（2026-11-30，临时起 mock 服务 + `vite --mode agentteams` 开发服务 + 无头 Chromium，用完已停）：
  - 经 vite 同源访问 `/__mock` 返回 mock 的 JSON；`/plugins/nope/plugin.json` 返回 mock 的 JSON 404（不是前端页面）—— 两条新代理生效。
  - 管理员登录后上传 2.2 的示例 zip，得到 `/plugins/hello-vue/plugin.json`；入口以 `text/javascript` 返回。
  - 页面里用 loader 的同一写法 `new Function('url', 'return import(url)')` 能加载经代理转发的入口。
  - 打开 `/agentteams/plugin/hello?plugin=hello-vue`：插件系统启动后，两个内置插件与 `hello-vue` 都是 `active`，页面渲染出来并拿到 `pluginId`，点击计数正常；`disable` → `disabled` 且 `deactivate` 被调，`enable` → `active`，`uninstall` → 记录消失、页面变成 `插件页面不存在或插件未启用（hello-vue/hello）`、服务端列表为空；浏览器控制台无报错。
  - 当时外壳还没有调用 `acquireRuntime()`（B2a 进行中），插件系统是在页面里手动按 `core/runtime.ts` 的顺序启动的（`installBundledPlugins()` → `pluginManager.init()`，用的是应用自己的模块实例）。外壳接好之后的自动启动没有验证。
  - 没有在真实外壳里验证的：工具栏按钮、侧边栏菜单项、仪表盘组件、详情面板区块（当时页头 / 概览页 / 详情弹窗还没挂这些组件），以及健康概览组件「打开问天诊断」的跳转。这几项只有 jsdom 测试。
- mock 服务初始没有任何服务端插件（`plugins: {}`），也没有随仓库提供符合 Vue 契约的示例插件包；上面用的示例包是临时文件，没有留在仓库里。

## 3. 偏差与待决事项

### 3.1 已知并接受的偏差

- 原版 React 契约的第三方插件不能运行：宿主全局不再提供 `React` / `ReactDOM`。这类插件激活时通常不报错（注册的只是函数），渲染时失败并被错误边界接住，显示 `插件「…」渲染失败`。
- 清单 `entry.dashboard`：两个内置插件由 `index.tsx` 改为 `index.ts`。
- 内置插件登记方向反转（1.2）。
- 错误边界对事件回调错误放行（1.1）。
- `PluginNavItems` 的 `onNavClick` → `navClick` 事件；`DiagnosisModelSelect` 的 `onChange` → `update:value`；`PluginRouteView` 的 `sectionId` 可选。
- Tooltip 触发器是包在按钮外面的一层，而不是 `asChild` 合并到按钮上（DOM 多一层）。
- 源里内联在一个文件里的小组件拆成独立 SFC：`stat-card.vue`、`cluster-health-widget.vue`、`monitor-page.vue`、`types.ts`、`health-widget.vue`、`summary-stat.vue`、`diagnosis-report-code-block.vue`。
- 为过 lint 做的等价改写（不改行为）：`document.body.appendChild(a)` → `append(a)`；`headers['Authorization']` → `headers.Authorization`；基础设施判级的三元表达式调了分支顺序；测试里 `new Response(JSON.stringify(x))` → `Response.json(x)`。

### 3.2 保留的原版缺陷（请主控决定是否修）

源 `diagnosis-report.tsx` 的 `code` 映射把 `children` 解构出来后，非围栏分支没有再传回去：

- 现象：行内代码（`` `kubectl get pods` ``）和不带语言的围栏代码块渲染成**空的** `<code>`，内容丢失。带语言的围栏代码块正常。
- 核实方式：把源组件用 `react-dom/server` 实际渲染过一次，输出确实是空的 `<code class="bg-muted px-1 py-0.5 rounded text-xs font-mono" node="[object Object]">`。
- 转写按"行为以源为准"保持一致，并有用例固定这个行为（`diagnosis-report.test.ts` 的 `keeps the original behaviour for code without a language`）。唯一没有复现的是那个多余的 `node="[object Object]"` 属性。
- 要修的话是一行：`diagnosis-report.vue` 里 `code` 渲染器的最后一个 `h('code', {...})` 把 `children` 作为第三个参数传进去，并把上述用例的期望改成有内容。

### 3.3 需要其他任务 / 主控配合

- 外壳（B2a）：鉴权门就绪的页面要 `acquireRuntime()`，插件系统才会启动（`core/runtime.ts` 里 `installBundledPlugins()` 已排在 `usePluginSystem()` 之前）。本文写的时候全仓库还没有调用方。
- 概览页与四类详情弹窗（其他任务）：需要挂 `@/components/plugins/plugin-widgets.vue` 和 `@/components/plugins/plugin-detail-blocks.vue`（`:entity` + `:data`）。目前这两个组件没有使用方。
- `plugin-toolbar-buttons.vue`（`components/dashboard/header.vue`）、`plugin-nav-items.vue`（`components/dashboard/settings/management-tab.vue`）、`plugin-route-view.vue`（`shell/section-registry.ts`）已有 import 方；本文写的时候 `header.vue` 自己还没有被任何文件挂载。
- mock 服务没有 Vue 契约的示例 URL 插件；需要的话可以把 2.2 的两个文件打成 zip，通过 `POST /api/dashboard/plugins`（管理员、multipart 字段 `file`）装上。
