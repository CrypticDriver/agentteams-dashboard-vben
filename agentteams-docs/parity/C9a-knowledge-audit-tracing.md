# C9a · 知识库 / 审计 / 链路追踪 对照清单

## 对外接口差异

| 组件 | 原版 | 现在 | 说明 |
| --- | --- | --- | --- |
| `KnowledgeSection` | `knowledge-section.tsx` 具名导出，无 props | `knowledge-section.vue` 默认导出，无 props / 事件 / 插槽，单根节点 | 路由入口 |
| `knowledge-section.tsx` 的再导出 | `assembleGraph`、`KnowledgeGraph`、`GNode`、`chipWidth` / `clampZoomView` / `clusterGridLayout` / `focusView` / `KB2D` | 同名 `knowledge-section.ts` 再导出同一批；`KnowledgeGraph` 指向 `knowledge/graph-2d.vue` | 同名 `.vue` 与 `.ts` 并存，导入组件必须写 `.vue` |
| `KnowledgeGraph`（2D） | props `nodes / edges / pos / size / view / blocks / hubs? / sectorOf? / agentPalette? / onSelect(path, agent?)` | props 同名同类型；`onSelect` → `@select(path, agent?)` | 不需要返回值，改事件 |
| `TreeRow` | props `entry / depth / expanded / setExpanded / loading / onFile / onDir` | props `entry / depth / expandedMap / loading`；`onFile` → `@file`，`onDir` → `@dir`，`expanded` + `setExpanded` → `v-model:expanded-map` | `setExpanded(updater)` 在原版只有「把某路径置 `[]`」一种用法，改成整表回写 |
| `FileRow` | props `entry / onFile` | prop `entry`；`@file(path)` | — |
| `DirRowReadOnly` / `GroupLabel` | props `entry` / `text` | 不变 | 纯展示 |
| `AuditSection` | 具名导出，无 props | `audit-section.vue` 默认导出，无 props / 事件 / 插槽，单根节点 | 路由入口 |
| `AuditReplayLink`（文件内私有） | props `auditRef` | `audit-section-replay-link.vue`，prop `auditRef`（模板写 `:audit-ref`），无事件 | 拆文件 |
| `TracingSection` | 具名导出，无 props | `tracing-section.vue` 默认导出，无 props / 事件 / 插槽，单根节点 | 路由入口 |
| `JsonView`（文件内私有） | prop `value` | `tracing-section-json-view.vue`，prop `value` | 拆文件 |
| `TracingSettingsDialog` | props `scope`、`triggerLabel = '可观测配置'` | 不变；默认导出；根是「触发按钮 + Dialog」两个节点（同原版 Fragment） | 不是路由入口，不要求单根 |
| `ConfigurationForm`（文件内私有） | props `value / scope / onSave(value)` | `tracing-settings-dialog-configuration-form.vue`，props `value / scope`；`onSave` → `@save(value)` | 调用方不 await，改事件 |
| `configuration()`、`ObservabilityConfig` / `ObservabilityView` | 函数在 tsx 内私有；类型来自 `@/lib/observability-config` | `tracing-settings-dialog.ts` 导出这三项 | 目标侧没有 `lib/observability-config`（源里它是服务端文件），类型只保留前端用到的部分 |

没有需要 await 返回值的回调，因此本批没有保留为函数 prop 的回调。3D 图谱用的是 B3 已交付的共享组件 `D/knowledge-graph3d.vue`，按它既有的接口接：`@open-node` / `@select` / `@exit3d`。

## 范围

源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径都省略这两个前缀；`S/` = `components/dashboard/sections/`，`D/` = `components/dashboard/`）。

- `S/knowledge-section.tsx` + `S/knowledge/` 7 个模块（目标侧原先都不存在，本批全部新建）
- `S/audit-section.tsx`
- `S/tracing-section.tsx`、`S/tracing-settings-dialog.tsx`
- 4 个源测试文件全部迁移

源 15 个文件 3854 行 → 目标 23 个文件 6717 行。没有 `未转写` 项。带偏差的见各行备注与「偏差与未验证」。

只读使用、未改动：`hooks/use-workers`、`hooks/use-audit-events`、`lib/api-base`、`lib/tracing-types`、`lib/replay/audit-ref`、`core/request`、`core/router-bridge`、`D/knowledge-graph3d.vue`、`D/section-header.vue`、`D/section-empty-state.vue`、`D/copy-button.vue`、`components/ui/*`、聊天侧的 `MarkdownMessage`、壳层与模拟服务。

## 通用约定（下表不再逐行重复）

- 一个 tsx 导出多个组件 → 主组件同名 `.vue`，其余 `<原名>-<部分>.vue`；非组件导出放同名 `.ts`。
- 文案、Tailwind 类名、`aria-*` / `role` / `title`、内联样式数值逐字与源一致。
- 请求一律 `atFetch`；路径仍经 `apiUrl()`（会补尾斜杠，浏览器里看到的是 `/api/agentteams/traces/?options=resources` 这种形态，与原版一致）。
- JSX 里内联的计算搬成 `computed` 或模板辅助函数，逻辑逐行对应，不新增分支。
- `useEffect` → `watch` / `onMounted`；原版 effect 里的 `setTimeout(…, 0)` 与清理函数照搬为 `watch` + `onCleanup`。
- `@lucide/vue` 图标不自动带 `aria-hidden`，装饰性图标都显式补 `aria-hidden="true"`。
- 权限：三个页面前端都**没有**按等级做门控，完全依赖服务端返回（审计 403 / `scope`，追踪 `canConfigure`）。照原版，不加严不放宽。

## 对照表

### 知识库

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/knowledge-section.tsx | S/knowledge-section.vue | Worker 来源：`useWorkers()`，只保留 `runtime === 'qwenpaw'`；按名字排序后取第一个作默认，轮询顺序变了也不换人（展开状态保留） | 已转写 | 单测 ⑥⑩ |
| 同上 | 同上 | Worker 下拉（`aria-label="选择 Worker（按团队分组）"`）：按 team 分 `optgroup`，无 team 归「未分组」排最后；role 含 leader → 选项后缀 ` · 负责人`；没有可用 Worker → 只有一个选项「（无 QwenPaw Worker）」；切换 → 清预览、清展开、重拉树与图谱 | 已转写 | 单测 ⑤ |
| 同上 | 同上 | 「刷新」按钮：树 / 单 Worker 图谱 / 聚合图谱任一在加载时禁用且图标旋转；点击 → 重拉当前 Worker 的树与图谱，聚合模式下再重拉聚合图谱 | 已转写 | 浏览器已验 |
| 同上 | 同上 | 有 Worker 但没有一个是 qwenpaw → 琥珀提示条「知识库当前仅支持 QwenPaw 运行时的 Worker」及原因说明 | 已转写 | 单测 ⑪ |
| 同上 | 同上 | 顶层树加载失败 → 红色错误条显示服务端原话（`error` / `message` 字段），其余内容不渲染；401 → 「登录已过期，请刷新页面重新登录」；200 但响应体不是 JSON → 可读报错 | 已转写 | 单测 ①⑧⑨⑩ |
| 同上 | 同上 | 图谱范围切换：「当前 Worker 图谱」/「团队聚合图谱」两个按钮（当前项为 `secondary` 样式）；切换时清 3D 选中；聚合模式下出现「聚合团队」下拉（`全部团队（N Workers）`、`<team>（n）`），右侧显示 `聚合 N 个 Worker`，单 Worker 模式显示 Worker 名 | 已转写 | 单测 ⑦ |
| 同上 | 同上 | 聚合建图：范围内每个 Worker 各建一张图后合并，节点 id 加 `worker::` 前缀；每人抓取份额 `min(150, max(30, floor(240 / 人数)))`，总预算 240 按顺序扣减、扣完即停；范围签名（团队 + Worker 名单）没变就不重拉；任一 Worker 建图抛错 → 聚合图置空，显示空态 | 已转写 | — |
| 同上 | 同上 | 左栏文件树四组常驻：「档案」= 顶层 md（空 →「（无顶层 md）」）；「文件」= 其余顶层文件 + 顶层目录（只列不展开；空 →「（无）」）；「日记」= `memory/` 根；「知识库」= `digest/` 根（顶层没有该目录就不列）；点根目录 → 拉子目录并展开，子目录可递归展开；点文件 → 开预览 | 已转写-有偏差 | 原版缺陷照留：根目录收起后再点无法展开，见偏差 1 |
| 同上 | 同上 | 图谱卡标题栏：节点数 / 边数；聚合模式显示按 Worker 着色的图例，否则显示「→ 引用方向」；「3D」/「2D」切换；「收起」/「展开」 | 已转写 | — |
| 同上 | 同上 | 图谱加载文案 `构建 wikilink 图谱（抓取 ≤150 个 md 文件）…` / `构建团队聚合图谱（N 个 Worker，抓取 ≤240 个 md 文件）…`；空态「点「刷新」加载图谱」/「团队内暂无知识库文件」 | 已转写 | — |
| 同上 | 同上 | 3D 视图（默认）：异步加载共享 3D 组件，加载中显示「3D 图谱引擎加载中…」；点节点 → 选中条「选中：<名> 出链 n · 入链 n」；打开节点 → 开预览；3D 内「回到 2D」→ 切 2D；WebGL 不可用 → 共享组件的降级横幅 + 一键回 2D | 已转写 | 原版 `next/dynamic` → `defineAsyncComponent`。降级路径只有单测 ② 覆盖 |
| 同上 | 同上 | 2D 视图：把布局结果交给 `KnowledgeGraph`；点 chip → 开预览（聚合模式下带上所属 Worker）；虚拟分类根与未解析引用灰点不可点开 | 已转写 | 单测 ③ |
| 同上 | 同上 | 预览卡：标题 = 文件路径（未选时「预览」）；预览的文件不属于当前 Worker 时显示 Worker 徽标；空态提示文案；读取中 `读取中（分块 ≤1600KB）…`；`.md` 用 `MarkdownMessage` 渲染，其它文件用 `<pre>`；内容为空 →「（空文件）」；读取失败 → 红字错误；预览打开时图谱卡仍在 | 已转写 | 单测 ③④ |
| 同上 | 同上 | 「下载」按钮：有预览文件才出现；请求 `file-content?path=…&raw=1` → blob → `a[download]`，文件名取路径末段；失败 → 预览区红字显示服务端 `error` 或 `下载失败（<status>）` | 已转写 | 浏览器已验下载事件 |
| 同上 | 同上 | 选择记忆（`localStorage`，前缀 `agentteams:kb:`）：`worker`、`graph-mode`（仅 `merged` 时写）、`team`、`view-mode`（仅 `2d` 时写）；回到默认值时删键；记住的 Worker 已不在列表 → 回退默认推导 | 已转写-有偏差 | 原版缺陷照留，见偏差 3。单测 ⑧⑨ |
| S/knowledge/api.ts | S/knowledge/api.ts | `httpError`：401 固定文案，其余取响应体 `error` / `message`，再退到 `HTTP <status>`；`jsonBody`：解析失败给可读文案；`fetchTree`：跟 `nextCursor` 最多翻 5 页；`fetchFullContent`：按 `offset` 分块读到 `eof`，每块 200 000 字节、最多 8 块；`collectMdFiles`：顶层 md + `memory/`、`digest/` 向下 4 层，单目录失败跳过；`buildAgentGraph`：`MEMORY.md` 优先、并发 6、截到上限 | 已转写 | 逐字拷贝；`fetch` → `atFetch`；严格索引下补了非空处理。分页游标未在浏览器验证（mock 不分页） |
| S/knowledge/graph.ts | S/knowledge/graph.ts | `assembleGraph(paths, contents)`：md 文件节点 + `digest/<桶>` 非空才生成的虚拟分类根 + 未解析引用灰点；结构边、无分桶时 `MEMORY.md` → 一层 memory 文件的兜底 hub、`[[wikilink]]`（含 `\|alias` / `#anchor`）、`→/←` 路径块引用；http 与绝对路径不成边 | 已转写 | 纯函数逐字拷贝。单测 5 条 |
| S/knowledge/view2d.ts | S/knowledge/view2d.ts | `clusterGridLayout`（簇矩形块布局，确定性）、`clampZoomView`（0.25×–8×）、`focusView`、`textWidthUnits`（CJK 加权）、`chipWidth`、常量 `KB2D` | 已转写 | 纯函数逐字拷贝；严格索引与 lint 的等价修补（`Array.from({length}).fill`、`=== undefined`）。单测 14 条 |
| S/knowledge/shared.ts | S/knowledge/shared.ts | `AGENT_PALETTE`、`readMem` / `writeMem`（localStorage 异常吞掉）、`base(worker)`、上限常量、`basename` / `stem`、`extractWikilinks`、`DIGEST_BUCKETS`、`nd_virtual` | 已转写 | 逐字拷贝 |
| S/knowledge/types.ts | S/knowledge/types.ts | `TreeEntry` / `TreeResp` / `ContentResp` / `GNode` / `GEdge` 等类型 | 已转写 | 逐字拷贝 |
| S/knowledge/graph-2d.tsx | S/knowledge/graph-2d.vue | svg（`role="img"`，`aria-label="知识库 wikilink 图谱（滚轮缩放、拖拽平移）"`）；簇虚线框；块间单线 + 簇内边；chip 矩形 + 水平标签；聚合模式按 Worker 着色 | 已转写 | 原版就是手写 SVG，等价转写 |
| 同上 | 同上 | 滚轮：以指针为锚点缩放，每格 1.18 倍，钳制 0.25×–8×（原生 non-passive 监听，阻止页面滚动） | 已转写 | 单测 ⑩；浏览器已验 |
| 同上 | 同上 | 背景拖拽 → 平移；位移不足 4px 视为背景单击 → 退出聚焦 | 已转写 | 浏览器已验平移 |
| 同上 | 同上 | chip 悬停 → 高亮自己与邻接、其余淡出 | 已转写-有偏差 | 原版缺陷照留，见偏差 2 |
| 同上 | 同上 | 单击 chip：是簇根 → 聚焦该簇（视野动画过去，簇外节点与边淡出）；不是簇根 → 触发 `select` | 已转写 | 单测 ⑪ |
| 同上 | 同上 | 双击 chip：簇根 → 聚焦簇；文件节点 → 聚焦它的一跳邻域 | 已转写 | 单测 ⑬；浏览器已验 |
| 同上 | 同上 | 聚焦时左上角出现按钮 `🎯 <名> · 退出`，点击或按 Esc → 退出聚焦、视野回到自适应 | 已转写 | 单测 ⑫；浏览器已验 Esc |
| 同上 | 同上 | 右上角「放大」「缩小」「复位视野」按钮；底部提示「滚轮缩放 · 拖拽平移 · 点簇根聚焦 · 双击节点邻域 · Esc 退出」；换图（切 Worker / 聚合）→ 重置缩放与聚焦 | 已转写 | 浏览器已验三个按钮改变并还原 viewBox |
| S/knowledge/tree-rows.tsx（`GroupLabel`） | S/knowledge/tree-rows-group-label.vue | 分组小标题 | 已转写 | — |
| S/knowledge/tree-rows.tsx（`FileRow`） | S/knowledge/tree-rows-file-row.vue | 文件行按钮，点击 → `file(path)` | 已转写 | — |
| S/knowledge/tree-rows.tsx（`DirRowReadOnly`） | S/knowledge/tree-rows-dir-row-read-only.vue | 顶层目录只列不展开，`title="顶层目录只列不展开"` | 已转写 | — |
| S/knowledge/tree-rows.tsx（`TreeRow`） | S/knowledge/tree-rows-tree-row.vue | 目录行：未展开点击 → `dir(path)`；已展开点击 → 把该路径置 `[]`；加载中显示转圈；子项递归；文件行点击 → `file(path)`；缩进随 `depth` | 已转写 | 递归组件；`setExpanded` → `v-model:expanded-map` |

### 审计

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/audit-section.tsx | S/audit-section.vue | 查询：`useAuditEvents({ limit: 200, entityType? })`；「全部」不带 `entityType` | 已转写 | — |
| 同上 | 同上 | 页头描述四种文案：Controller 全量 / Controller 团队视图（带团队名）/ 本地 L2 本人视图 / 本地默认 | 已转写 | — |
| 同上 | 同上 | 数据源徽标「数据源：Controller」/「数据源：本地日志」；`source === 'local'` 且有 `note` → 出处提示条 | 已转写 | 单测 2 条。Controller 分支未在浏览器验证（mock 只回 local） |
| 同上 | 同上 | 实体筛选 6 个按钮（全部 / Worker / 团队 / Manager / Human / 系统），当前项 `aria-pressed="true"` 且实心；点击 → 换查询条件重拉 | 已转写 | 浏览器已验 6 个按钮各自的请求参数 |
| 同上 | 同上 | 刷新按钮（`aria-label="刷新"`）：拉取中禁用且图标旋转；点击 → `refetch` | 已转写 | — |
| 同上 | 同上 | 服务端返回 `success: false` → 琥珀提示块显示 `error`；带 `observedLevel` → 「服务端识别到权限等级 L<n>，审计视图要求 ≥ L<m>…」，不带 → 「服务端未收到身份头…」；此时不渲染表格 | 已转写 | 单测 2 条；viewer 登录实测 |
| 同上 | 同上 | 首次加载 → 6 行骨架（`role="status"`，`aria-label="加载中"`） | 已转写 | 单测 1 条 |
| 同上 | 同上 | 无事件 → 空态「暂无审计事件」；`scope === 'self'` 时加描述「视图已限定为你本人执行的治理操作」 | 已转写 | 单测 1 条 |
| 同上 | 同上 | 表格 6 列：时间（zh-CN 日期 + 时间）；操作者（空 →「系统」）+ `L<n>` + 来源 IP；实体（`kind` 优先于 `entity_type`）+ 名称 + `团队：<team>`；动作（`rbac.deny.x` →「拒绝：x」，`x-failed` →「x 失败」）；严重度徽标（信息 / 警告 / 错误）；详情（空 →「—」）+ 回放链接 | 已转写 | 单测 3 条 |
| 同上 | 同上 | 深链：挂载时与每次导航变化时，若当前页是 `console/governance/audit` 且带 `entity=<值>` 并且值在 6 个选项内 → 设为当前筛选；其它值忽略 | 已转写 | `window.location.hash` + `hashchange` → `getHash()` / `currentHashParams()` / `onHashChange()`，卸载时退订。浏览器已验 `team` 生效、`bogus` 被忽略 |
| S/audit-section.tsx（`AuditReplayLink`） | S/audit-section-replay-link.vue | 事件解析不出回放引用 → 不渲染 | 已转写 | — |
| 同上 | 同上 | 引用里有 `replayId` → 点「在回放中打开」直接新窗口打开回放页（带 `eventId`） | 已转写 | `window.open('/replay/…')` → `window.open(replayHref(id, eventId), '_blank')`，实际地址 `/agentteams/replay/<id>` |
| 同上 | 同上 | 引用里只有 `roomId` → 点击后按钮变「定位中...」并禁用，请求 `replay/export?room=<id>`；查到 `replayId` → 新窗口打开回放页；查不到 → 按钮旁显示「已指引至协作空间」，600ms 后跳到该房间的协作空间；请求异常 → 按钮旁显示「查询回放失败」 | 已转写 | `window.location.hash = …` → `setHash('#workbench/space/<room>')`。两条分支浏览器已验 |

原版审计页没有翻页，也没有导出；本批没有加。

### 链路追踪

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| S/tracing-section.tsx | S/tracing-section.vue | 资源范围查询 `traces?options=resources`，每 10 秒轮询，不重试；失败 → `role="alert"` 显示错误且不再发列表请求；加载中「正在读取当前账号的资源访问范围…」；无可访问 Worker →「当前账号暂无可访问的 Worker。」 | 已转写 | 单测 1 条 |
| 同上 | 同上 | 页头：就绪时显示「每 10 秒自动刷新」；`canConfigure` 为真才渲染设置入口，按钮文案随状态取「配置 Tracing」/「启用 Tracing」/「可观测配置」；「刷新」→ 重拉资源，就绪时再重拉列表与当前详情 | 已转写 | 入口只看服务端的 `canConfigure`，前端不看等级 |
| 同上 | 同上 | 未就绪页：标题「Tracing 未配置」（`tracingConfigured === false`）或「Tracing 未启用」（`tracingEnabled === false`）；可配置 → 提示点右上方对应按钮；不可配置 →「请联系管理员完成配置。」；此时不请求列表 | 已转写 | 单测 `it.each` × 3；浏览器已验「未启用」态 |
| 同上 | 同上 | 筛选：团队下拉（`<label> (<name>)`，同名只显示一个）；Agent 下拉（随团队收窄）；运行时下拉（6 个固定值）；时间（1 小时 / 24 小时 / 7 天，默认 24） | 已转写 | — |
| 同上 | 同上 | 选了 Agent → 运行时自动取该 Agent 的运行时、下拉禁用、标签加「（自动）」；Agent 改回「全部 Agent」→ 运行时清空并恢复可选；换团队后原 Agent 不在该团队 → 清 Agent 与运行时 | 已转写 | 单测 1 条 |
| 同上 | 同上 | 「高级筛选」按钮（`aria-expanded`，`aria-controls="trace-advanced-filters"`）：展开出现 Task ID / Session ID / Room ID 三个输入；已填几项就在按钮上显示 ` (n)` | 已转写 | 单测 1 条 |
| 同上 | 同上 | 「查询」（表单提交）→ 把当前各输入写入查询条件、回到第 1 页、清掉已选 Trace 与 Span；条件没提交前不发请求 | 已转写 | — |
| 同上 | 同上 | 列表：标题「执行记录 <总数>」；加载中「正在读取 Tracing…」；空 →「暂无 Trace。运行 Worker 后刷新查看，入库可能需要数秒。」；失败 → `role="alert"`；每行显示 `userId`（退到 name / id）、耗时（无 →「—」）、时间、最多 2 个标签（去掉带冒号的、`agentteams`、`worker-turn`）；点行 → 选中并拉详情；列表每 10 秒轮询 | 已转写 | — |
| 同上 | 同上 | 翻页：「上一页」在第 1 页禁用，「下一页」在末页禁用，中间显示 `页码 / 总页数` | 已转写 | mock 只有 1 页，翻到第 2 页未在浏览器验证 |
| 同上 | 同上 | 详情区空态「选择一条 Trace 查看执行瀑布」；拉取中「正在读取 Trace…」；失败 → `role="alert"` | 已转写 | — |
| 同上 | 同上 | 详情头：名称、Trace ID 前 8 位（`title` 为全 ID）、「复制 Trace ID」；后端有外链时显示「Langfuse」或「AgentLoop」链接（新窗口） | 已转写 | — |
| 同上 | 同上 | 有 `sessionId` 时：「查看整个会话」→ 清空其它筛选、只按该会话查询、回第 1 页，列表上方显示 `会话：<id> · 展示全部时间范围内的执行轮次`；「导出会话 JSON」→ 逐页拉该会话全部 Trace（每批并发 4 条详情），按时间排序后下载 `worker-session-traces.json`，期间按钮禁用并显示「正在导出…」，失败 → `role="alert"` | 已转写 | 单测 1 条（含第 2 页）；浏览器已验下载内容 |
| 同上 | 同上 | 元数据里有合法的上游 Trace ID（32 位十六进制）→ 「查看上游 Worker Trace」，点击切到那条 Trace | 已转写 | mock 数据没有上游 ID，未在浏览器验证 |
| 同上 | 同上 | 诊断行：错误数（>0 标红）· 工具调用数 · HTTP 失败数 · 重复工具参数（有才显示）· 最慢步骤（有才显示） | 已转写 | — |
| 同上 | 同上 | 概览四格（`aria-label="Trace 概览"`）：总 Token（部分上报加「（部分）」，无 →「未上报」）、总耗时（≥1 秒用 s，否则 ms）、调用节点数、费用（各调用都有计价才显示金额，否则「未计价」） | 已转写 | 单测 2 条 |
| 同上 | 同上 | 「Token 消耗分布」折叠块（有模型调用才出现）：调用次数与完整用量、输入 / 输出（及输入占比）、按模型汇总的占比条、消耗最高的 3 次调用（`aria-label="定位第 n 次模型调用"`，点击 → 选中对应 Span）；模型没上报 →「模型未上报 Token 用量。」 | 已转写 | 单测 1 条 |
| 同上 | 同上 | 瀑布：每个 Span 一行（缩进最多 6 级、子节点前缀「↳」）、类型 / ERROR / 模型、时间条（错误红、模型调用紫、其余蓝）、耗时；点行 → 选中 | 已转写 | — |
| 同上 | 同上 | Span 详情：名称、状态消息、Input / Output（空 →「未采集」）、「属性与用量」折叠块；未选 Span → 提示文案 | 已转写 | — |
| 同上 | 同上 | 「标识、会话与采集信息」折叠块：完整 Trace ID 与 Session ID 各带复制按钮，下方是标签与元数据的 JSON | 已转写 | — |
| S/tracing-section.tsx（`JsonView`） | S/tracing-section-json-view.vue | `null` / `undefined` →「未采集」，否则 2 空格缩进的 JSON | 已转写 | 用 `v-text` 写入 `<pre>`，避免模板缩进进入内容 |
| S/tracing-settings-dialog.tsx | S/tracing-settings-dialog.vue | 触发按钮（文案取 `triggerLabel`）→ 打开弹窗；打开后才请求 `GET observability`，不重试；读取中「正在读取配置…」；失败 → `role="alert"`；读到后渲染表单，`revision` 变了就整体重建表单 | 已转写 | — |
| 同上 | 同上 | 表单保存成功 → 把返回值写回查询缓存，并让资源范围 / 列表 / 详情三类查询失效重拉 | 已转写 | — |
| S/tracing-settings-dialog.tsx（`ConfigurationForm`） | S/tracing-settings-dialog-configuration-form.vue | 「启用 Worker Tracing」开关；「查询后端」下拉（Langfuse / 阿里云 AgentLoop） | 已转写 | — |
| 同上 | 同上 | Langfuse：服务端地址、浏览器访问地址、Public Key、Secret Key（已配置时占位「已配置，留空保留」）、Project ID | 已转写 | 单测 1 条 |
| 同上 | 同上 | AgentLoop：地域、CMS Workspace、Trace SLS Project、Trace Logstore 四项与身份说明；不出现 Secret Key | 已转写 | 单测 1 条 |
| 同上 | 同上 | Collector OTLP/HTTP 地址、Collector Headers（已配置时占位「已配置，留空保留」）、「采集模型和工具的输入输出」开关 | 已转写 | — |
| 同上 | 同上 | 任一字段改动 → 状态文字「有未保存的修改」并清掉上一次的提示；未改动时显示「尚未保存配置」（`revision === 'environment'`）或「配置已保存」 | 已转写 | — |
| 同上 | 同上 | 「测试连接」→ `POST { action: 'test', settings }`；成功 → `role="status"` 显示 `<项目名>：<消息>`，Langfuse 且 Project ID 为空时自动回填；失败 → `role="alert"` | 已转写-有偏差 | 原版缺陷照留，见偏差 5 |
| 同上 | 同上 | 「保存配置」→ `PUT` 当前表单；成功 → 触发 `save`（弹窗写缓存后表单按新 `revision` 重建，Secret Key 输入清空）；操作进行中两个按钮都禁用 | 已转写 | — |
| 同上 | 同上 | 「应用到 Worker」：只列运行时为 hermes / qwenpaw 的 Worker 复选框；「应用到所选 Worker（重建生效）」在操作中、有未保存修改、尚未保存过、一个都没选时禁用；点击 → `POST { action: 'apply', workers, revision }`，逐个 Worker 显示结果（成功 `role="status"`，失败 `role="alert"`） | 已转写 | 单测 1 条 |

### 链路追踪演示页（原版 `app/tracing-demo/page.tsx`，后补）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| app/tracing-demo/page.tsx | components/tracing-demo/tracing-demo-page.vue；路由 `/agentteams/tracing-demo`（`views/agentteams/tracing-demo/index.vue`） | 不带外壳的独立页：标题区「AgentTeams / Observability」「多运行时 Worker 链路追踪」「本机隔离演示 / fixture 标签表示使用测试模型响应」+ 整个链路追踪页 | 已转写 | 单测 1 条；浏览器已验（独立模式，开关开 / 关各一次） |
| 同上 | `routes.ts` 的 `atTracingDemoRoute` + 路由模块 | 演示开关：原版服务端环境变量 `AGENTTEAMS_TRACING_DEMO=true` 才可见，否则 404 | 已转写-有偏差 | 换成构建变量 `VITE_AT_TRACING_DEMO=true`：未开时路由不注册（独立模式落到模块兜底，回助手页；宿主模式是宿主的 404）。开关从「运行时」变成「构建时」 |
| 同上 | `shell/at-page.vue`、`shell/standalone-layout.vue` | 不套外壳、不套布局、不启动外壳的常驻轮询；照常过登录门（原版这个页面过 middleware） | 已转写 | 单测：`at-page.test.ts`、`router-bridge.test.ts`、`section-registry.test.ts` |

原版演示场景还依赖后端的 `AGENTTEAMS_AUTH_DISABLED` 与 `AGENTTEAMS_TRACING_DEMO_SCOPE`（服务端逻辑，不在前端范围）；模拟服务没有实现这种免登录演示形态，验证时用管理员登录后打开。

## 偏差与未验证

### 原版缺陷照留（5 条，均未修）

1. **知识库：`memory/`、`digest/` 根目录收起后无法再展开。** 原版用「该路径在表里有值」判断是否展开，收起时写入的是 `[]`（真值），于是再点仍被当成已展开、走收起分支，也不发请求。只能靠「刷新」或换 Worker 复位。浏览器实测复现。
2. **2D 图悬停高亮的邻接集合混放了两种下标。** 原版 `adjacent` 里既放节点下标又放边下标，再拿同一个集合去判断节点和边。小图上看不出问题，大图上可能多亮几个无关的节点或边。
3. **知识库：Worker 选择记忆在首帧会被清一次。** 列表还没到时「当前选择不在列表里」成立，原版就把记忆键删了；列表到了再按默认推导。刷新后仍能恢复是因为恢复逻辑先读了值。
4. **知识库：聚合图谱 effect 的 0ms 定时器窗口。** 原版靠 `setTimeout(0)` 把请求推迟到提交之后，窗口内再次变更会取消上一次。Vue 版 `watch` 的回调时机比 React effect 早一点，窗口略小，结果一致。
5. **设置弹窗：「测试连接」期间输入的内容可能被覆盖。** 原版回填 Project ID 时用的是发起请求那一帧的表单值；请求没回来之前改了别的字段，回填时会被旧值盖掉。只在 Langfuse 且 Project ID 为空时发生。

### 实现方式的差异（行为等价）

- `TreeRow` 的 `setExpanded(updater)` → `v-model:expanded-map`，父组件收到整张新表。
- 审计页的回放页地址由 `/replay/<id>` 变成 `/agentteams/replay/<id>`（经 `replayHref`），跳协作空间由写 hash 变成 `setHash`。
- 3D 组件加载由 `next/dynamic({ ssr: false })` 变成 `defineAsyncComponent`；加载失败两边都会落到外壳的错误边界。
- `ObservabilityConfig` / `ObservabilityView` 类型从 `@/lib/observability-config` 挪到 `tracing-settings-dialog.ts`。

### 未验证

- 知识库：WebGL 不可用时的 3D 降级路径（无头浏览器里 WebGL 可用，只有单测覆盖）；聚合模式下从别的 Worker 打开预览时的 Worker 徽标；`fetchTree` 的分页游标（mock 不分页）。
- 审计：Controller 数据源分支（mock 固定返回 `source: local`）；回放页本身的内容属 C9c，这里只验到「新窗口地址正确」。
- 追踪：列表翻到第 2 页（mock 只有 1 页）；「查看上游 Worker Trace」（mock 无上游 ID）；AgentLoop 后端只验了字段切换，没有保存。
- 三个页面都没有在真实后端上验证，只对了模拟服务。

## 测试对照

| 源测试 | 目标测试 | 源条数 | 目标条数 |
| --- | --- | --- | --- |
| S/knowledge-section.test.tsx | S/knowledge-section.test.ts | 37 | 37 |
| S/audit-section.test.tsx | S/audit-section.test.ts | 8 | 8 |
| S/tracing-section.test.tsx | S/tracing-section.test.ts | 8（6 个 `it`，其中一个 `it.each` × 3） | 8 |
| S/tracing-settings-dialog.test.tsx | S/tracing-settings-dialog.test.ts | 2 | 2 |

合计 55 / 55，全部通过。断言没有删、没有放宽。为适配 Vue 做的改动：

- testing-library 的 `screen.*` / `fireEvent.*` 换成文件内的同口径查询辅助（按 role + 可访问名、按自身文本）。
- 派发事件后 `await nextTick()`（原版 `fireEvent` 自带同步刷新）。
- 原版对下拉用 `fireEvent.keyDown(combobox, { key: 'Enter' })` 展开；本项目的 Select 封装靠浏览器把 Enter 合成 click，jsdom 不做这一步，所以补派发一次 click。
- 追踪测试里在断言「某选项不存在」之前，先等同一弹层里另一个选项出现（弹层是异步挂载的，否则这条断言会空过）。
- mock 掉的 hook 返回值包成 `ref`；`new Response(JSON.stringify(x))` 写成 `Response.json(x)`（lint 要求，等价）。
- `it.each` 里按分支写的 `expect` 逐行加了带原因的 lint 豁免，写法同原版。

jsdom 运行时有两类提示（`HTMLCanvasElement.getContext`、带伪元素的 `getComputedStyle` 未实现），不是失败。

## 浏览器验证记录（模拟服务 18836 + Vite dev 6036，无头 Chromium）

全程 0 个 pageerror。console error 只有三类：外壳的 `404 GET /api/dashboard/theme/`；viewer 打开审计页预期内的 403；知识库对没有 `memory/` 或 `digest/` 的 Worker 探测目录得到的 404。

- **知识库**（admin / operator / viewer 三个账号结果一致，页面只读、没有权限门控）：默认 3D 真实渲染；点 `MEMORY.md` 预览 md；展开 `memory/` 点 `a.md` 预览；`agent.json` 走 `<pre>`；「下载」触发下载（`raw=1`）；切 2D、点 chip 开预览、放大 / 缩小 / 复位、双击聚焦、Esc 退出、滚轮缩放、拖拽平移；切回 3D；3D 内「回到 2D」；收起 / 展开；团队聚合（7 节点 2 边、4 个 Worker 图例）；刷新重拉。原版知识库没有服务端写操作，「保存后刷新仍在」用选择记忆替代验证：换 Worker + 切 2D 后整页刷新，两项都恢复。
- **审计**：admin 24 行、6 个筛选按钮各自的请求、刷新、深链、两条回放分支；operator 只见本人 2 行、描述为 L2 文案；viewer 403 提示块、无表格。
- **追踪**：admin 3 条记录、详情各区块、Token 分布定位、导出会话 JSON、查看整个会话、四个下拉与联动、带条件查询的请求参数。设置弹窗：改值 → 测试连接 → 保存 → 应用到 Worker → 关闭再开值仍在 → 整页刷新后再开值仍在；关闭启用开关并保存 → 页面变「Tracing 未启用」，之后已恢复启用。operator / viewer 能看列表与详情、能导出，没有设置入口（mock 的 `canConfigure` 只给 L3）。

## 需要主控或其他任务配合

- **共享层**：目标侧没有 `lib/observability-config`，类型暂放在 `S/tracing-settings-dialog.ts`。以后别处也要用这两个类型时，建议挪到 `lib/`。
- **共享层**：深色主题下知识库 3D 画布是白底（`documentElement.className` 实测为 `dark`）。画布配色在共享组件 `D/knowledge-graph3d` 里，不在本批名下，没有深究。
- **外壳 / 模拟服务**：每个页面都有一次 `GET /api/dashboard/theme/` 404，模拟服务没有这个接口。
- **模拟服务**：`workspace-files/tree?path=memory|digest` 对没有该目录的 Worker 返回 404（前端按原版容错，树上不列该组，但控制台会有一条 404）；审计只返回 `source: local`；追踪列表只有 1 页、没有带上游 Trace ID 的数据。
- **开发环境**：并行的多个 Vite dev server 共用 `node_modules/.vite` 依赖缓存。别的 server 重新预构建后，本 server 对 `3d-force-graph.js` / `three.js` 返回 `504 (Outdated Optimize Dep)`，知识库页因 3D 组件加载失败进入外壳错误边界。重启自己的 Vite 即恢复，不是代码问题。
- **字体**：2D 图「复位视野」按钮的字符 `⟳` 在无头浏览器的字体下显示为空白，按钮本身可用（有 `aria-label`）。
