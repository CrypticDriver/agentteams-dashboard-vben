# B3 · 共享小组件 对照清单

范围：源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径都省略这两个前缀；`D/` = `components/dashboard/`）。

- `D/` 顶层 16 个共享组件 + `D/knowledge-graph3d.tsx` 与 `D/knowledge-graph3d/` 目录（7 个模块）
- `D/topology/topology-canvas.tsx`
- `D/sections/shared/` 4 个组件
- `components/worker-session-dot.tsx`

全部已转写，没有 `未转写` 项。带偏差的见各行备注与文末「已知偏差汇总」。

## 通用约定（下表不再逐行重复）

- 一个源文件导出多个组件时拆成多个 `.vue`：主组件用同名文件，其余用 `<文件名>-<子名>.vue`；非组件导出（类型、常量、纯函数）放同名 `.ts`。**同名 `.vue` 与 `.ts` 并存时，不带扩展名的导入解析到 `.ts`**，导入组件必须写 `.vue`。
- `className` → `class`（类型 `ClassProp`，可传字符串 / 数组 / 对象）；`children` → 默认插槽；节点型 prop → 具名插槽。其余 prop 名与默认值与源一致（`iconClassName` / `ringClassName` 这类非根节点的类名 prop 保留原名）。
- 回调分两种处理：
  - **回调是否传入会改变渲染结果**的（传了才出按钮 / 才可点），保留为可选函数 prop：`onRefresh`、`onRetry`、`onNodeClick`、`onStuckNodeClick`。调用方写 `@refresh="fn"` 或 `:on-refresh="fn"` 都可以，没写就等同原版没传。
  - 其余回调改成事件：`onConfirm` → `@confirm`，`open` + `onOpenChange` → `v-model:open`，`value` + `onChange` → `v-model:value`，其余见各组件「用法差异」。
  - 放在数据对象里的回调（`action.onClick`、`items[].onSelect`）原样保留为函数字段。
- 文案、Tailwind 类名、`aria-*` / `role` / `data-testid`、内联样式数值逐字与源一致。
- `@lucide/vue` 的图标不像 `lucide-react` 那样自动带 `aria-hidden`，所有装饰性图标都显式补了 `aria-hidden="true"`，读屏结果与源一致。
- 模板里跨行的文字节点按 Vue 默认规则折叠成一个空格，与 JSX 跨行文本的折叠结果一致；标签内首尾可能多出空白，测试断言一律 `.trim()`。

## 对照表

### 顶层共享组件

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| D/section-skeleton.tsx | D/section-skeleton.vue | 纯展示骨架：标题条、副标题条、4 个指标卡（`grid-cols-2 lg:grid-cols-4`）、一块内容区，整体 `animate-pulse`，每块带 `shimmer` | 已转写 | 无 props。无分支，未单独写测试 |
| D/section-error-boundary.tsx | D/section-error-boundary.vue | 子树渲染 / 生命周期抛错 → 显示错误卡（"该模块遇到了问题"、`"<sectionName>" 渲染时发生错误`、等宽字体的错误消息），不再向上冒泡；「重试」按钮 → 清错误、重新挂载子树；错误是分包加载失败（`ChunkLoadError` 或三种消息正则）且本会话 `sessionStorage['agentteams-chunk-heal']` 未置位 → 置位并在 1500ms 后 `location.reload()`，同一实例只安排一次；本会话已自愈过 → 只显示错误卡不再刷新 | 已转写-有偏差 | 用 `onErrorCaptured` 实现。偏差 1：Vue 会把事件处理函数里抛的错误也送进来，这里按 `info` 放行让它继续上冒（与 React 错误边界不接事件处理函数错误一致）。偏差 2：Vue 还会送来 watcher、`setup` 里未处理的异步错误等，这些也会显示错误卡（React 边界不接异步错误），范围比原版略宽 |
| D/section-header.tsx | D/section-header.vue | 标题 `h1`；`description` 有值才渲染副标题；`isLive` → 绿色「实时」徽标（带脉冲圆点）；传了 `onRefresh` 才渲染「刷新」按钮，点击调用它；`isRefreshing` → 按钮禁用且图标 `animate-spin`；右侧自定义操作区 | 已转写 | `actions` 节点 prop → 具名插槽 `#actions`；`onRefresh` 保留为可选函数 prop |
| D/section-empty-state.tsx | D/section-empty-state.vue | `role="status"` 容器；`icon` 有值才渲染圆形图标底（`aria-hidden`）；标题；`description` 有值才渲染；`action` 有值才渲染主按钮，点击调 `action.onClick()`；`class` 追加到根节点 | 已转写 | `icon` 传 `@lucide/vue` 的组件对象 |
| D/api-error-state.tsx | D/api-error-state.vue | 未连接 Controller 的错误态：`message` 为空时用默认文案；「连接设置」→ `openSettings()`（store）；「重试」→ 传了 `onRetry` 则调它，否则 `queryClient.invalidateQueries()`；重试期间按钮禁用 + 图标旋转 | 已转写 | 原版 `handleRetry` 是同步执行完就把 `isRefreshing` 置回 false（禁用态实际一闪而过），保持不改 |
| D/copy-button.tsx | D/copy-button.vue | 点击 → `useCopyToClipboard().copy(text)`；复制成功期间图标换成绿色对勾，`title` / `aria-label` 换成 `successLabel`；`disabled` 透传；默认 `label='复制'`、`successLabel='已复制'` | 已转写 | — |
| D/info-tip.tsx | D/info-tip.vue | 圆形 ⓘ 按钮（`aria-label=label`），hover / 键盘聚焦弹出说明；`class` 作用在按钮、`iconClassName` 作用在图标 | 已转写 | 说明内容走默认插槽 |
| D/status-dot.tsx | D/status-dot.vue | `phase` → 颜色 + 形状双编码：Running/Ready/Active 绿圆、Sleeping 琥珀三角（慢脉冲）、Pending/Updating 琥珀三角（快脉冲）、Failed/Degraded 红叉（急促脉冲）、Stopped 与未知值灰方块；`role="img"` + `aria-label=phase` | 已转写 | 动画类在 `styles/classes.css` 里已有 |
| D/phase-badge.tsx（`PhaseBadge`） | D/phase-badge.vue、D/phase-badge.ts | 按 `kind`（worker/team/manager/human）查标签与配色；`phase` 不在表里 → 原样显示 phase、不加配色类 | 已转写 | `PhaseBadgeProps` / `RuntimeBadgeProps` 类型在 `phase-badge.ts` |
| D/phase-badge.tsx（`RuntimeBadge`） | D/phase-badge-runtime.vue | 运行时徽标：已知 runtime 带图标 + 配色，未知 runtime 只显示原字符串；`size='sm'` → 紧凑尺寸、图标 `w-2.5 h-2.5`；`withTooltip` 且 runtime 已知 → hover 显示能力说明 | 已转写 | 拆文件 |
| D/confirm-delete-dialog.tsx | D/confirm-delete-dialog.vue | 标题「确认删除」；正文 `确定要删除<resourceType> "<itemName>" 吗？此操作不可撤销。`；「取消」→ 关闭；「删除」→ 触发确认（弹窗是否关闭由调用方决定，同原版）；`isLoading` → 两个按钮禁用、确认按钮文案变「删除中...」 | 已转写 | `v-model:open` + `@confirm` |
| D/health-ring.tsx（`HealthRing`） | D/health-ring.vue | 圆环进度：`score` 0–100 决定弧长与颜色（`healthScoreStrokeColor`），中间显示分数；`label` 有值才显示下方文字；默认 `size=40`、`strokeWidth=3` | 已转写 | — |
| D/health-ring.tsx（`HealthRingCompact`） | D/health-ring-compact.vue | 紧凑版：只有圆环 + 分数，固定线宽 2.5，默认 `size=28` | 已转写 | 拆文件 |
| D/truncated-id.tsx | D/truncated-id.vue | `value` 为空或 `'-'` → 显示 `-`；长度 > 16 → `前 8 位...后 4 位`，否则原样；hover 显示完整值 +「点击复制按钮复制完整 `<label>`」；右侧复制按钮复制完整值 | 已转写 | — |
| D/html-preview.tsx | D/html-preview.vue | `iframe` + `srcdoc`；`sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"`（不含 `allow-same-origin`）；`referrerpolicy="no-referrer"`；传了 `baseHref` → 转义后把 `<base href target="_blank">` 注入已有 `<head>`，没有 `<head>` 则拼在文档最前；`class` 传入时整体替换默认类 | 已转写 | sandbox 取值与源逐字相同。`class` 只收字符串（见「已知偏差」） |
| D/resource-list-menu.tsx | D/resource-list-menu.vue | 「更多」按钮（`aria-label=label`）打开下拉；每项点击调 `item.onSelect()`；`item.disabled` → 该项禁用；`item.destructive` → 危险样式；整体 `disabled` → 按钮禁用；按钮与菜单内的点击都 `stopPropagation`（不触发所在行的点击） | 已转写 | — |
| D/event-debug-info.tsx | D/event-debug-info.vue | ⓘ 按钮（`data-testid="event-debug-trigger"`）打开浮层：显示完整 Matrix 事件 ID（`data-testid="event-chain-info"`）+ 复制按钮（`label="复制事件 ID"`）；`revisionCount` 为真才显示「编辑 N 次」 | 已转写 | — |
| D/project-dag-svg.tsx | D/project-dag-svg.vue、D/project-dag-svg.ts | 没有节点 → 不渲染；画布尺寸取 `layoutProjectDag` 结果；边：端点缺失不画、条件边虚线 `4 3`、两端都在关键路径上 → amber 加粗；节点：配色按 `status` 查表，查不到回落 `unknown`；标题超过 14 字 → 前 14 字 + `…`、责任人超过 18 字 → 前 18 字 + `…`（有责任人时节点加高 12 并显示 `@责任人`）；`ready` → 青色虚线边 + 圆点；`blocked` / `revision` → 红色描边 + 闪烁红点 + 提示文字带「卡住 — 点击定位责任 Agent」；点击：卡住节点且传了 `onStuckNodeClick` → 调它，否则传了 `onNodeClick` → 调它，都没传 → 不可点（无手型光标）；箭头 marker id 每实例独立 | 已转写 | `DagNodeColor` 类型在 `project-dag-svg.ts`。两个点击回调保留为可选函数 prop |
| components/worker-session-dot.tsx（`WorkerSessionDot`） | components/worker-session-dot.vue | 8px 圆点：running 蓝色 + 呼吸动画、done 绿色、idle 用主题 `--muted-foreground`；`role="img"`，`aria-label` / `title` 为「运行中 / 运行完成 / 无任务」 | 已转写 | — |
| components/worker-session-dot.tsx（`WorkerSessionRunningDot`） | components/worker-session-dot-running.vue | `running` 为真才渲染蓝色运行点，否则什么都不渲染 | 已转写 | 拆文件 |
| components/worker-session-dot.tsx（`WorkerSessionCornerDot`） | components/worker-session-dot-corner.vue | 头像右下角 10px 圆点 + 描边环：running 天蓝呼吸、done 翠绿（提示「已完成（10 分钟内）」）、idle 灰（「空闲」）；`ringClassName` 默认 `ring-background` | 已转写 | 拆文件。父元素须 `relative`（同原版） |

### knowledge-graph3d

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| D/knowledge-graph3d/types.ts | D/knowledge-graph3d/types.ts | 类型：`G3DNodeInput`、`G3DLinkInput`、`NodeVisual`、`G3DGraph`、`Graph3DHandle`、`Graph3DControls` | 已转写 | `G3DGraph` 只保留数据类 props；`onOpenNode` / `onSelect` / `onExit3D` 改成事件，不在类型里 |
| D/knowledge-graph3d/palette.ts | D/knowledge-graph3d/palette.ts | `useGraph3DPalette()`：挂载前返回浅色回退值；挂载后读 `--background` / `--foreground`（经探针 `span` 解析成浏览器序列化颜色）与根元素 `.dark` 类；根元素 `class` / `style` 变化、系统深浅色变化时刷新；卸载时断开 `MutationObserver` 并摘掉 `matchMedia` 监听 | 已转写 | 返回 `Readonly<ShallowRef<G3DPalette>>`，取值要 `.value` |
| D/knowledge-graph3d/camera.ts | D/knowledge-graph3d/camera.ts | 常量（zoom 上下限、拾取球半径系数）；`nodeRadius`（root 4.8 / direct 3.55 / virtual 2.55 / 其余 `2.7 + √度数 × 0.24`，上限 3.35）；`applyGraphZoomLimits`；`fitGraphModel`（已定位节点 < 2 → 退回 `zoomToFit(duration, 64)`；否则按包围盒中心 + 视锥算相机位置并写回 `targetRef`） | 已转写 | 包围盒的 `reduce` 改写成等价 `for` 循环（lint 规则），结果不变 |
| D/knowledge-graph3d/node-visual.ts | D/knowledge-graph3d/node-visual.ts | `buildNodeVisual`：每个节点一个 Group = 核心球 + 不可见拾取球 + 轨道环 + glow + 文字标签；root 轨道环常显；virtual 节点半透明；标签超过 22 字 → 前 21 字 + `…` | 已转写 | — |
| D/knowledge-graph3d/click-layer.ts | D/knowledge-graph3d/click-layer.ts | 自持点击层：左键按下 / 抬起位移 ≤ 5px 且按住 ≤ 500ms 才算点击；库在 200ms 内已派发过点击则跳过；`pointerId` 对不上的抬起忽略；射线命中拾取球 → 按 id 在当前数据里找到节点后激活；返回的清理函数摘掉两个监听 | 已转写 | 命中结果取首项改成先判空再读（`noUncheckedIndexedAccess`），行为不变 |
| D/knowledge-graph3d/scene.ts | D/knowledge-graph3d/scene.ts | `configureGraphScene`：相机 fov 44 / near 0.1 / far 3600×1.6；zoom 上下限初值；`controls` 的 `change` 事件联动拾取球；指数雾（浅 0.0016 / 深 0.00085）；四盏灯与曝光分浅 / 深两档；charge −50、link 距离 38 / 强度 0.52 | 已转写 | — |
| D/knowledge-graph3d/toolbar.tsx | D/knowledge-graph3d/toolbar.vue | 「＋」放大、「－」缩小、「适配视图」、「自动旋转」开关（`id="graph3d-rotate"`，文字 `label` 关联）——未就绪时这四个禁用；引擎标注（`title` 为完整文字）；「回到 2D」始终可点 | 已转写 | `v-model:auto-rotate` + `@zoom-in` / `@zoom-out` / `@fit` / `@exit3d` |
| D/knowledge-graph3d.tsx | D/knowledge-graph3d.vue、D/knowledge-graph3d.ts | **降级**：`webgl2` / `webgl` 上下文都拿不到或探测抛异常 → 琥珀色卡片「当前浏览器/设备不支持 WebGL，3D 图谱不可用」+「回到 2D」，不建引擎；引擎构造抛异常 → 清空容器，卡片「3D 图谱初始化失败，已回退 2D」+ 错误消息 +「回到 2D」。**初始化**（挂载时一次，节点为空则不建）：`ForceGraph3D(el, {controlType:'orbit'})` 整条链式配置与源逐项相同；先灌空图、配完场景再灌数据；下一帧 0ms fit，引擎收敛后 60ms 再做 480ms 平滑 fit；下一个宏任务置 `ready` → 遮罩「3D 布局计算中…」消失、工具条可用。**点击节点**：root → `centerAt(x,y,z,600)`，不选中；其余 → 切换选中并抛 `select`，选中时再抛 `open-node`；选中后直接改材质：选中节点高亮 + 轨道环 + glow，邻居保持本色，其余变暗半透明。**点空白** → 清选中并抛 `select('')`。**hover**：非 root 节点提亮 + glow、光标变手型，自绘提示框显示名称 / 完整路径 / `Worker：…` / 未解析标注并跟手移动、贴边翻转；已选中节点不改它的选中视觉。**工具条**：放大 ×(1/1.25)、缩小 ×1.25（相对 `controls.target`，240ms）；适配视图 650ms；自动旋转写 `controls.autoRotate`；回到 2D 抛 `exit3d`。**尺寸**：`ResizeObserver` → 按容器实测宽度（量不到取 960）与 `height` 改引擎尺寸，没有选中时下一帧 220ms 重 fit。**数据变化**（`nodes` / `links`）：清视觉表、换 `graphData`、清内部选中（不抛 `select`）、0ms fit + 收敛后 480ms fit。**拾取球**：相机变化时按相机到 fit 中心的距离缩放，夹在 [12, 34]。**卸载**：清定时器与动画帧、断开 `ResizeObserver`、摘掉点击层与 `pointermove` 监听、摘掉 `controls` 的 `change` 监听、`graph._destructor()`、清空容器 | 已转写-有偏差 | 偏差见下方「knowledge-graph3d 备注」。`.ts` 只转出 `useGraph3DPalette` 与类型，不转出组件（保持 three 不进主包） |

### topology 与 sections/shared

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| D/topology/topology-canvas.tsx | D/topology/topology-canvas.vue | 纯 SVG 三层拓扑（Managers 顶部 y=40、Teams 40% 高、Workers 75% 高，各层横向等分，只有一个时居中）；连线 manager→team（`leaderName`）、team→worker（`worker.team` 匹配 `teamName` 或 `name`），端点不存在不画；节点外圈按 phase 着色（未知 phase 灰）；标签超过 12 字符截成前 10 个 + `…`；悬停节点 → 描边 + 粗体，相连的线变实线高亮；初始 800×400，`ResizeObserver` 跟随容器重排，高度不低于 300；卸载断开观察 | 已转写 | 任务书写的是 reactflow → vue-flow，但源文件是手写 SVG + `ResizeObserver`，没有用 reactflow，按源转写 |
| D/sections/shared/member-picker.tsx | D/sections/shared/member-picker.vue、member-picker.ts | 已选成员去重后渲染成 chip，「×」→ `remove`；`invalidValues` 里的 chip 红色 + `data-invalid` + 提示「该团队不存在或不可用」；下拉只列未选且去重后的候选，选一项 → `add`，随后 Select 按已选数量重挂载、触发器回到占位符；`loading` → 只显示「加载中…」；没有剩余候选 → 有已选显示 `allSelectedHint`（默认「已无其他可选成员」），没有已选显示 `emptyHint`（默认「暂无可选成员（先到 Worker 列表创建）」）；`disabled` → 移除按钮与下拉都禁用 | 已转写 | `MemberPickerOption`、`workerPickerLabel` 在 `.ts`。`onAdd` / `onRemove` → `@add` / `@remove` |
| D/sections/shared/model-picker.tsx | D/sections/shared/model-picker.vue、model-picker.ts | 两个可搜索可输入的 Combobox，顺序恒为 Provider → Model；Provider 为空显示哨兵「无 Provider（在服 + 在用）」，选回哨兵 → 写回空串；Provider 候选 = 哨兵 + 目录 + 当前不在目录里的值；Model 候选 = 所选 Provider 的模型表（空 Provider 或没有模型表 → 全量），当前 Model 不在候选里时补在最前；换 Provider 后旧 Model 不在新候选里 → 清空；`disabled` 两框都禁用；标签 / 占位符 / aria-label 可改 | 已转写 | `LOCAL_PROVIDER`、`ModelPickerProps`、`modelOptionsForProvider`、`keepModelForProvider` 在 `.ts`。`onChange(provider, model)` → `@change="(provider, model) => …"`；`ModelPickerProps` 里不再有 `onChange` |
| D/sections/shared/model-selector.tsx | D/sections/shared/model-selector.vue | 下拉按三组列出候选（Higress alias / 内置 alias / SGLang，按 alias 去重）；当前值不在候选里 → 顶部补「当前值（不在候选列表）」项，下方说明提示仍按该别名提交；选「自定义别名」→ 值清空并切到输入框（带 ⓘ 说明），有候选时可点「从列表选择」回到下拉并清空值；自定义模式下外部值变成候选里的 alias → 自动回到下拉；选中项下方按类型显示说明（configured 显示路由 / provider / 目标模型与授权说明，sglang、builtin 各有固定文案）；没有候选时下拉里与下方各有引导文案；`sessionIssue` 有值 → 琥珀色提示条（两种模式都显示）；`disabled` 透传 | 已转写 | `value` + `onChange` → `v-model:value` |
| D/sections/shared/soul-field.tsx | D/sections/shared/soul-field.vue、soul-field.ts | 多行输入（默认 3 行、占位符「Worker 人格描述（可选）」），键入即回写；「上传 SOUL 文件（.md/.txt）」→ 触发隐藏文件框；扩展名不是 .md / .txt →「仅支持 .md / .txt 文件」，不读文件；读出空内容 →「文件读取为空，已忽略」；读取失败 →「文件读取失败，请手动粘贴」；读取成功 → 清错误并回写；每次选完清空文件框（可重复选同一个文件）；行数超过 150 → 琥珀色提示（不阻断） | 已转写 | `WORKER_SOUL_LINE_BUDGET` 在 `.ts`。`value` + `onChange` → `v-model:value`。保留 `FileReader`（有一行 oxlint 行级 disable，写了原因） |

## 各组件用法差异

| 组件 | React 写法 | Vue 写法 |
| --- | --- | --- |
| SectionErrorBoundary | `<SectionErrorBoundary sectionName="x">{children}</SectionErrorBoundary>` | `<SectionErrorBoundary section-name="x"><Child /></SectionErrorBoundary>` |
| SectionHeader | `actions={<Button/>}`、`onRefresh={fn}` | `<template #actions><Button/></template>`、`@refresh="fn"`（不写就不出刷新按钮） |
| SectionEmptyState | `icon={Inbox}`、`className`、`action={{label,onClick}}` | `:icon="Inbox"`、`class`、`:action="{ label, onClick }"` |
| ApiErrorState | `onRetry={fn}` | `@retry="fn"`（不写就走 `invalidateQueries`） |
| CopyButton | `className` | `class` |
| InfoTip | `<InfoTip label="…">说明</InfoTip>`、`className` | 同左（默认插槽）、`class`；`iconClassName` 不变（模板里写 `icon-class-name`） |
| PhaseBadge / RuntimeBadge | `import { PhaseBadge, RuntimeBadge } from '…/phase-badge'` | `import PhaseBadge from '…/phase-badge.vue'`、`import RuntimeBadge from '…/phase-badge-runtime.vue'` |
| ConfirmDeleteDialog | `open` + `onOpenChange` + `onConfirm` | `v-model:open` + `@confirm` |
| HealthRing / HealthRingCompact | 同文件两个导出 | `health-ring.vue` / `health-ring-compact.vue` |
| HtmlPreview | `className` | `class`（只收字符串） |
| ResourceListMenu | `items={[{label,onSelect,disabled,destructive}]}` | `:items="[…]"`，字段不变 |
| ProjectDagSvg | `onNodeClick` / `onStuckNodeClick` | `@node-click` / `@stuck-node-click`（不写就不可点）；类型 `DagNodeColor` 从 `project-dag-svg`（`.ts`）导入 |
| WorkerSessionDot 系列 | 同文件三个导出 | `worker-session-dot.vue` / `-running.vue` / `-corner.vue`；`ringClassName` 不变（模板里写 `ring-class-name`） |
| MemberPicker | `onAdd` / `onRemove` | `@add` / `@remove` |
| ModelPicker | `onChange={(provider, model) => …}` | `@change="(provider, model) => …"` |
| ModelSelector / SoulField | `value` + `onChange` | `v-model:value` |
| Graph3DToolbar | `autoRotate` + `onAutoRotateChange` 等 | `v-model:auto-rotate`、`@zoom-in`、`@zoom-out`、`@fit`、`@exit3d` |
| KnowledgeGraph3D | `dynamic(() => import('…/knowledge-graph3d'))`；`onOpenNode` / `onSelect` / `onExit3D` | `defineAsyncComponent(() => import('@/components/dashboard/knowledge-graph3d.vue'))`；`@open-node` / `@select` / `@exit3d`；其余 props（`nodes`、`links`、`colorFor`、`isRoot`、`isDirect`、`height`）不变 |
| useGraph3DPalette | 返回调色板对象 | 返回 ref，取值用 `.value`；必须在 `setup` 里调用 |

## knowledge-graph3d 备注

1. **保留的原版问题行为：场景级配色恒为浅色回退值。** 原版 init effect 与 `useGraph3DPalette` 的首次刷新 effect 在同一次提交里执行，init 读到的还是回退调色板，所以场景底色、雾、灯光、曝光、连线与箭头颜色、hover 提示框的配色，不论当前是什么主题都用浅色回退值；节点球体与标签在引擎建球时才读调色板，用的是当前主题。这是按源码推断的（init effect 的闭包捕获的是首次渲染时的调色板，而首次渲染时 `useState` 里还是回退值；effect 依赖数组为空，之后不会重跑），**没有把原版跑起来验证**。转写保持同样的取值时机（`scenePalette` 在 `setup` 里取），没有自行修。要修是一行改动（把 `const p = scenePalette` 换成 `palette.value`），由主控决定。测试里有一条用例锁定了当前行为（深色主题下 `backgroundColor('#ffffff')`），要修时这条断言需要同步改。
2. 原版的 `selIdRef`（给引擎回调读最新选中 id 的 ref）不需要了，回调直接读 `selectedId.value`。
3. hover 提示框元素在引擎建好之前创建（`onNodeHover` 要用到），挂进容器仍在引擎建好之后，DOM 顺序与源一致。
4. `onSelect` / `onExit3D`：原版 init 闭包捕获的是挂载时的回调；这里是 `emit`，父组件换了监听函数也总是调到最新的。调用方在原版里传的就是稳定的 setter，没有可见差异。
5. `colorFor` / `isRoot` / `isDirect` 通过 `toRaw(props)` 读取：引擎回调里恒为最新值，但不算进 `graphData` 的依赖。父组件每次渲染都会传入新的内联函数（原版调用处就是 `isRoot={(n) => n.virtual === true}`），不该因此换图；原版 `graphData` 也只依赖 `nodes` / `links`。有测试覆盖。
6. `height` 与首帧数据在挂载时取一次，之后 `height` 变化只影响容器样式、不改引擎高度——与源一致（init 闭包只捕获挂载时的值）。
7. 初始化失败路径上，原版没有清理函数；这里卸载时也会把 `cancelled` 置位，避免卸载后那个宏任务还去写 `initError`。原版注释写的就是这个意图（"cancelled 防卸载后置位"）。
8. 销毁顺序与源一致，没有额外加 three 资源的手动释放：已读过已安装版本的源码：`3d-force-graph@1.80.0` 的 `_destructor()` 会 `pauseAnimation()`、灌空 `graphData`，再调 `three-render-objects@1.46.0` 的 `_destructor()`（清空场景对象、`controls.dispose()`、`renderer.dispose()`）。
9. 已安装的 `three` 是 0.186.1，源文件头注释写的是钉死 0.185.1；`3d-force-graph` 1.80.0、`three-spritetext` 1.10.0 与注释一致。
10. **没有在真实浏览器里跑过 WebGL 渲染**（本任务不允许起 dev server）。验证范围是：纯逻辑模块用真 three 对象测；主组件用替身引擎测挂载 / 回调 / 尺寸 / 数据变化 / 卸载的调用顺序与参数。真实画面效果需要主控联调时确认。

## 已知偏差汇总

- `section-error-boundary`：捕获范围比 React 错误边界略宽（见表内备注）；事件处理函数的错误已按原版语义放行。
- `html-preview`：`class` 的类型是 `string` 而不是 `ClassProp`。`ClassProp` 含 `boolean`，Vue 会把没传的布尔型 prop 补成 `false`，源里的 `className ?? 默认类` 就不生效了。
- `knowledge-graph3d`：见上节 1–7。
- `topology-canvas`：按源转写为手写 SVG，不是任务书说的 vue-flow。
- `camera.ts` / `click-layer.ts` / `section-error-boundary`（正则改非捕获组）：为过 lint / 严格类型做的等价改写，行为不变。
- `soul-field`：`reader.onload = …` 改成 `addEventListener('load', …)`（lint 规则），行为不变。

## 测试对照

源里属于本任务范围的 6 个测试文件全部转写；其余组件凡有分支的都补了行为测试。

| 测试文件 | 用例数 | 来源 |
| --- | --- | --- |
| D/section-error-boundary.test.ts | 5 | 源 3 条 + 新增 2 条（重试、事件处理函数错误放行） |
| D/section-empty-state.test.ts | 5 | 源 4 条 + 新增 1 条 |
| D/status-dot.test.ts | 5 | 源 5 条 |
| D/html-preview.test.ts | 4 | 源 3 条 + 新增 1 条 |
| D/sections/shared/model-picker.test.ts | 10 | 源 7 条 + 新增 3 条 |
| D/sections/shared/model-selector.test.ts | 15 | 源 9 条 + 新增 6 条 |
| D/section-header.test.ts | 3 | 新增 |
| D/api-error-state.test.ts | 2 | 新增 |
| D/copy-button.test.ts | 3 | 新增 |
| D/info-tip.test.ts | 1 | 新增 |
| D/phase-badge.test.ts | 6 | 新增（含 RuntimeBadge） |
| D/confirm-delete-dialog.test.ts | 4 | 新增 |
| D/health-ring.test.ts | 4 | 新增（含 Compact） |
| D/truncated-id.test.ts | 3 | 新增 |
| D/resource-list-menu.test.ts | 3 | 新增 |
| D/event-debug-info.test.ts | 2 | 新增 |
| D/project-dag-svg.test.ts | 7 | 新增 |
| components/worker-session-dot.test.ts | 5 | 新增（三个组件） |
| D/topology/topology-canvas.test.ts | 6 | 新增 |
| D/sections/shared/member-picker.test.ts | 8 | 新增 |
| D/sections/shared/soul-field.test.ts | 8 | 新增 |
| D/knowledge-graph3d/camera.test.ts | 14 | 新增 |
| D/knowledge-graph3d/node-visual.test.ts | 9 | 新增 |
| D/knowledge-graph3d/click-layer.test.ts | 11 | 新增 |
| D/knowledge-graph3d/scene.test.ts | 4 | 新增 |
| D/knowledge-graph3d/palette.test.ts | 6 | 新增 |
| D/knowledge-graph3d/toolbar.test.ts | 3 | 新增 |
| D/knowledge-graph3d.test.ts | 28 | 新增（替身引擎） |
| 合计 | 28 个文件 / 184 条 | 全部通过 |

`section-skeleton` 没有分支，未写测试。

## 需要主控或其他任务配合

- `shell/section-error-boundary.vue`、`shell/section-skeleton.vue` 是 Foundation 阶段的临时件，现在可以换成 `components/dashboard/` 下的同名文件（`shell/at-page.vue`、`components/plugins/plugin-widgets.vue`、`plugin-route-view.vue` 里有引用）。本任务没有动这些文件。
- `components/dashboard/sections/chat/format.ts` 有 3 条类型错误（TS2322 / TS2532 / TS18048），不属于本任务。
- knowledge-graph3d：场景级配色是否要修成跟随当前主题、`three` 版本是否要钉回 0.185.1、真实浏览器里的渲染效果，这三项需要主控确认。
- 调用 `KnowledgeGraph3D` 的页面任务必须用 `defineAsyncComponent` 加 `.vue` 扩展名导入，否则 three 会进主包（不带扩展名会解析到只转出类型与 `useGraph3DPalette` 的 `.ts`）。
- 给其他任务的两条提醒：`@lucide/vue` 图标需要手动加 `aria-hidden="true"`；prop 类型用 `ClassProp` 时不能再用 `props.class ?? 默认值`（没传时是 `false`）。
