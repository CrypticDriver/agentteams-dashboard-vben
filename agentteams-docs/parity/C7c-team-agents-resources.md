# C7c · 「团队与 Agent」容器页 + 「资源」容器页 对照清单

## 对外接口差异

本批两个页面入口都由路由 / `shell/section-registry` 挂载，没有其它调用方；`InteractiveTeamTopology` 只被本批的合并页使用。下表列出所有不是按 PORTING-GUIDE §3 机械推导、或与源写法不同的地方；没列出的 prop 名字、类型都与原版相同。

| 组件 / 模块 | 原版 | 现在 |
| --- | --- | --- |
| 页面 `TeamAgentsSection` | `team-agents-section.tsx` 的具名导出，无 props | `team-agents-section.vue` 的**默认导出**，无 props / 事件 / 插槽，单根（`<ApiErrorState v-if/>` 与 `<div v-else>` 二选一） |
| 页面 `ResourcesSection` | `resources-section.tsx` 的具名导出，无 props | `resources-section.vue` 的**默认导出**，无 props / 事件 / 插槽 |
| `InteractiveTeamTopology` | `{ team, workers, searchQuery?, highlightWorkerName?, userLevel?, onOpenWorker, onOpenTeamSettings, onOpenMillforge?, onBack? }` | props：`team` `workers` `search-query` `highlight-worker-name` `user-level`；事件：`@open-worker(worker)` `@open-team-settings(team)`。`onOpenMillforge?` / `onBack?` 是「传没传」决定是否渲染的回调，**保留为可选函数 prop**（`:on-open-millforge="fn"` / `:on-back="fn"`）。`InteractiveTeamTopologyProps` 从 `./interactive-team-topology`（`.ts`）导入 |
| `team-agents-logic.ts` | 纯函数 / 常量 | 导出名、签名、返回值都没变。只有两处写法变化：联合类型成员按 lint 规则重排（类型等价）；`shellGridClass` 里 `case 'narrow': default:` 合成 `default`（同一分支） |
| 多导出源文件 | `team-agents-section.tsx` 里除页面外还有常量、类型、两个 hook | 拆成同名 `.ts`：`team-agents-section.ts` 导出 `TEAM_AGENTS_HASH`、`EMPTY_TEAM`、`EMPTY_WORKER`、`TeamAgentsSelection`、`useTeamAgentsLayout`、`useTeamAttentionCount`，另有**转写新增**的 `handOverInitialIntent` / `takeInitialIntent` / `resetInitialIntentHandoff`（仅测试用）/ `useHeldWhileMutating`（见「偏差」1、2）。`interactive-team-topology.ts` 导出 `InteractiveTeamTopologyProps`、`roleBadgeClass`。**不带扩展名的导入解析到 `.ts`，导入组件必须写 `.vue`** |
| 文件内私有子组件 | `Pane`、`PaneHeader`、`ManagerRow`、`TeamListRow`、`StandaloneWorkersRow`、`StandaloneWorkerRow`、`StaleSelectionState`、`StandaloneWorkerContextCard`、局部函数 `renderDetail`；拓扑里的 `MemberEnsureReadyButton` | 按 §1 拆成子 SFC：`team-agents-section-pane.vue`（`label` `class`，默认插槽）、`-pane-header.vue`（`title` `meta?` `onBack?` 函数 prop）、`-manager-row.vue`（`manager` `selected`，`@select`）、`-team-list-row.vue`（`row` `workers` `selected`，`@select`）、`-standalone-workers-row.vue`（`workers` `selected-name` `expanded`，`@toggle` `@select`）、`-standalone-worker-row.vue`（`worker` `selected`，`@select`）、`-stale-selection-state.vue`（`text` `button-label`，`@back`）、`-standalone-worker-context-card.vue`（`name`，`@back`）、`-detail.vue`（原 `renderDetail`：选择与三类对象、`onBack?` 函数 prop，`@changed` `@cleared`）；`interactive-team-topology-member-ensure-ready-button.vue`（`worker-name`） |
| 已落地组件的接入写法（本批是使用方） | `onChanged` / `onDeleted` 回调；创建弹窗 `open`+`onOpenChange`、`value`+`onChange` | `TeamSettingsPanel` / `WorkerDetailPanel`：`@changed` `@deleted`，照原版写 `:key="name"`；`ManagerDetailPanel`：`@changed`，不传 `onEdit`；`TeamCreateDialog` / `WorkerCreateDialog`：`v-model:open` `v-model:value` `@submit`（团队另有 `@worker-created`）；`MillforgeDialog`：`open` + `@update:open` + `@injected`；`MillforgeEntryCard`：`:disabled` `disabled-reason` `@click` |
| hash 读写 | `window.location.hash` + `hashchange` | 一律走 `@/core/router-bridge` 的 `getHash()` / `setHash()` / `onHashChange()` |

## 范围

源 `ref/dashboard/src/components/dashboard/sections/` → 目标 `apps/web-antdv-next/src/agentteams/components/dashboard/sections/`（下文 `S/` 即此目录，`T/` = `S/team-agents/`）。

- 源 8 个文件：`T/team-agents-section.tsx`、`T/interactive-team-topology.tsx`、`T/team-agents-logic.ts`、`S/resources-section.tsx` 与 4 个测试文件。
- 目标 21 个文件：16 个源码文件（2 个页面 + 拓扑 + 10 个私有子 SFC + 3 个 `.ts`）+ 5 个测试文件。
- 测试：源 55 条（拓扑 14、逻辑 15、合并页 23、资源页 3）→ 目标 73 条（55 条逐条迁移、断言未放宽；合并页另加 2 条「意图交接」；新增 `team-agents-section.save.test.ts` 16 条）。
- 状态标注：「已转写」= 代码与单测层面已对齐；浏览器里的结论单独见「浏览器实测」。

## 对照表

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| `T/team-agents-section.tsx` | `T/team-agents-section.vue` + `T/team-agents-section.ts` + 9 个 `T/team-agents-section-*.vue` | 1. 页头「团队与Agent」+ 描述 + 在线指示 + 刷新（重读团队并使 Worker 列表失效）。<br>2. 页头「创建 Agent」「创建团队」两个入口，任何级别都显示。<br>3. 加载失败且未连接 → 整页 `ApiErrorState`。<br>4. 四档布局：xwide ≥1440 列表 + 拓扑 + 详情三栏；wide / medium 列表 +（拓扑 + 下方内联详情，`max-h-[38%]`）；narrow <1024 单栏，列表 ↔ 详情整页。`data-layout` 标出当前档。<br>5. 列表：`Managers` 分组（有数据才显示，数据层只在级别 3 取数）；团队行按 leader 名排序；底部「未归属团队的 Worker」折叠行（数量、`aria-expanded`）。<br>6. 团队行：leader 首字母头像 / 无 leader 显示团队图标、团队名、leader 会话状态点、「待决策 N」（逐队懒查 `GET /teams/{name}/attention`，30s 缓存不轮询，404 不显示）、「成员 N」、休眠 / 异常徽标、「匹配成员：…」；选中行 `aria-current="true"`。<br>7. 单一选择：点团队 / Worker / Manager → 详情区内联渲染 `TeamSettingsPanel` / `WorkerDetailPanel` / `ManagerDetailPanel`；未选显示「选择团队 / Manager / Worker」。<br>8. 中栏：选团队 → 该团队拓扑；选成员 Worker → 所属团队拓扑并高亮该行；选未归属 Worker → 上下文卡（「回拓扑」清空选择）；选 Manager / 未选 → 「选择团队」引导。<br>9. 选中项从最新数据里消失 → 「所选团队 / Worker / Manager 已不在最新数据中」+ 回列表 / 回拓扑。<br>10. 旧深链只决定初始选中：`resources/workers` 与 `?tab=agents` → 展开未归属行并选第一个未归属 Worker（没有则第一个 Worker）；其余 → 第一个团队；应用一次。<br>11. 选择变化 / 挂载后把 hash 写回合并页基址（去掉 `?tab=`）。<br>12. 顶栏搜索：团队名 / 显示名 / 描述命中保留整队，成员名命中保留该队并列出匹配成员；无命中显示「没有匹配的团队 / 成员」；页头计数显示「命中 / 总数」。<br>13. 创建团队成功 → 关弹窗、表单重置、选中新团队；弹窗内联新建 Worker → 刷新。<br>14. 创建 Agent 成功 → 关弹窗、表单重置、选中新 Worker。<br>15. 千锻入口在拓扑头部下方；点击打开 `MillforgeDialog`（`canInstall = 级别 ≥ 3`），注入成功后刷新。<br>16. 详情面板 `@changed` → 刷新；`@deleted` → 清空选择；narrow 下清空选择同时回列表。<br>17. narrow 详情页顶部「返回」→ 回列表并保持选中；narrow 详情页时列表行不标 `aria-current`。 | 已转写-有偏差 | 偏差 1、2、3、4；浏览器 A / B / C 全部覆盖 |
| `T/interactive-team-topology.tsx` | `T/interactive-team-topology.vue` + `.ts` + `T/interactive-team-topology-member-ensure-ready-button.vue` | 1. 头部（`data-testid="team-topology-header"`）：团队名、阶段徽标、健康度（健康 / 降级 / 异常 / 休眠）、`Manager · {admin}`、Leader 状态点与名字（缺省「未指定」）、「N 名成员」「就绪 x/N」、休眠数、异常数、显示名（与团队名不同时）。<br>2. 齿轮按钮（`aria-label="团队设置"`）→ `open-team-settings`。<br>3. 传了 `onBack` 才出「团队列表」返回钮（`md:hidden`）。<br>4. 传了 `onOpenMillforge` 才出千锻入口卡；级别 <3 时禁用，提示「千锻注入需管理员（L1）权限」。<br>5. 成员行是 `div[role=button][tabindex=0]`，带 `data-worker-name` / `data-role` / `data-highlighted`；点击、Enter、Space 都发 `open-worker`，Space 不滚动页面。<br>6. 行内容：头像首字母、名字（leader 加粗）、角色徽标（负责人 / 评审 / 成员）、所属团队、「在跑 N」「N 会话」、异常标记、状态点、阶段徽标。<br>7. 行内「拉起就绪」：仅级别 3 且阶段不是 Running / Ready 才出；点击不冒泡到行；请求中转圈禁用；端点不存在（旧控制器）后隐藏。<br>8. 搜索词：团队命中保留全部成员；只成员命中则只留命中行并显示「匹配 x / N 名成员」（`role="status"`）；空成员「暂无成员」，无命中「没有匹配的成员」。<br>9. 列表 `ul[aria-label="{团队名} 成员"]`。 | 已转写 | 浏览器 C1 / C2 / C5 / A9 覆盖。`onBack` 在合并页没有调用方传（原版同） |
| `T/team-agents-logic.ts` | `T/team-agents-logic.ts` | 成员角色判定、团队成员解析（leader 只从 Worker 列表解析）、计数（就绪 / 休眠 / 异常）、健康度文案、团队行过滤与排序、断点 → 布局、栅格类名、hash → 初始意图、是否显示「拉起就绪」。 | 已转写 | 纯函数，逻辑未改；见「对外接口差异」 |
| `S/resources-section.tsx` | `S/resources-section.vue` | 1. 按 hash 第三段选页签：`workers` / `teams` / `humans` / `managers`，其余回落 `workers`。<br>2. 页签可见性按会话级别：`humans`、`managers` 需级别 3；不可见的页签回落到第一个可见页签。<br>3. 四个子页面懒加载，加载中显示占位。<br>4. 监听 hash 变化切换页签。 | 已转写-有偏差 | 偏差 5；浏览器「容器页」覆盖 |
| `T/team-agents-section.test.tsx`（23 条） | `T/team-agents-section.test.ts`（25 条） | 四栏壳 6、统一列表 1、旧深链 3、内联详情 8、搜索 2、权限 2、草稿 1；新增「意图交接」2。 | 已迁移 | 用真实 store 与真实已落地面板，不用替身 |
| `T/interactive-team-topology.test.tsx`（14 条） | `T/interactive-team-topology.test.ts`（14 条） | 逐条迁移。 | 已迁移 | |
| `T/team-agents-logic.test.ts`（15 条） | `T/team-agents-logic.test.ts`（15 条） | 逐条迁移。 | 已迁移 | |
| `S/resources-section.test.tsx`（3 条） | `S/resources-section.test.ts`（3 条） | 逐条迁移。 | 已迁移 | |
| （无） | `T/team-agents-section.save.test.ts`（16 条） | 创建团队 / 创建 Agent / 弹窗内联建 Worker；团队设置保存、加入未归属 Worker、删除团队；Worker 休眠、删除；行内拉起就绪；Manager 配置保存；级别 1 / 2 / 3 的入口差异与 403 表现。 | 新增 | 假后端按 mock 路由手写；真实 mock 联调见浏览器 A / B |

## 偏差

1. **`useHeldWhileMutating`（转写新增的一层）**。详情面板里删除成功后要通知本页清空选择。React 下列表重渲染排在回调之后；vue-query 的列表 ref 同步更新，Vue 在微任务里就卸载面板，回调与 emit 都丢，页面会停在「所选 … 已不在最新数据中」。现在选中对象在写操作进行中从列表消失时先沿用上一份，写操作结束后再过一个宏任务才交还空值。结果与原版一致（删除后回到引导态），浏览器 A10 / A11 已验证。
2. **初始意图交接（转写新增）**。宿主内容区按完整地址给页面定 key，本页把 `?tab=agents` 抹掉会被重新挂载一次，新实例读不到 `?tab=`。抹地址前把意图放进模块级变量，3 秒内、地址正是合并页基址时由下一个实例取走一次。浏览器里 `/resources/workers` 与 `?tab=agents` 都选中了第一个未归属 Worker。
3. **拓扑视图改成一个 computed**（原版是渲染函数里的分支），分支与文案相同。
4. **`renderDetail` 改成子 SFC `team-agents-section-detail.vue`**，三处调用改为同一组件三处挂载。
5. **`<Suspense fallback>` 改成 `defineAsyncComponent` 的 `loadingComponent`（`delay: 0`）**，占位内容相同。
6. 测试：合并页测试用真实 store、真实已落地面板；hash 相关断言改读 router-bridge。

任务说明里把拓扑写作 vue-flow 图；`interactive-team-topology` 在原版就是一个列表（成员行），本批照原版。

## 照留的原版行为 / 缺陷（9 条）

1. 资源容器页的 `teams` 页签按路由到不了：`resources/workers` 与 `resources/teams` 两个 hash 在导航表里都解析到合并页。于是 `TeamsSection`（团队卡片页、团队抽屉、拓扑弹窗、导出 JSON）没有路由入口；`workers` 页签只在 `/agentteams/console/resources` 作为缺省页出现。
2. 「创建 Agent」「创建团队」、团队设置保存、Worker「编辑模型」都不按级别禁用，级别 1 / 2 点了才由后端 403 拒绝。
3. 级别 1 / 2 打开 `…/resources/managers`、`…/resources/humans`：地址不变，内容回落为 Agent 列表。
4. Worker 详情面板的「休眠 / 唤醒」按钮文案在操作成功后不立即翻转（面板优先用单 Worker 详情查询的结果，休眠只改列表缓存）；拓扑行与头部计数立即更新。重新进入后文案正确。
5. Worker 资源卡大弹窗桌面端实际宽 512px：类名里的 `w-[min(96vw,960px)]` 被弹窗基类的 `sm:max-w-lg` 盖住。类名与原版逐字相同；原版没有实跑对照。
6. 同一弹窗在手机宽度下不是整屏：390×844 视口里是 390×812（基类 `max-h-[calc(100dvh-2rem)]`）。
7. narrow 布局没有拓扑视图，只有列表 ↔ 详情整页。
8. 团队行「成员 N」取 `workerNames.length`（不含 leader），拓扑头「N 名成员」含 leader，两个数不一致（alpha：列表 4、拓扑 5）。
9. `TeamDetailDialog`（内含「团队待决策」面板，15 秒轮询）与 `ManagerDetailDialog` 没有任何页面引用，原版同。

## 对已落地文件的修复

无。本批没有改动 workers / teams / managers / millforge 下任何已落地文件。

## 浏览器实测

环境：mock `:18842` + 前端 `:6042`，Chromium headless，1440×900（另注明的除外）。脚本与截图在 `/tmp/c7c/`。所有跑完的脚本 `pageerror` 为 0。接口噪声只有：`404 GET /api/dashboard/theme/`（非本批）、`404 …/loops/status` 等可选端点、级别 1 / 2 的 `403 GET /api/higress/ai-providers|ai-routes`。

### A. 保存后生效（admin）—— 18 步全部通过，每步都刷新复核

| 项 | 结果 |
| --- | --- |
| 创建 Agent | `POST /workers` 201；未归属 4→5，新 Worker 被选中并内联显示；刷新仍在 |
| 编辑模型 | `PUT /workers/{name}` 200；模型卡「未设置」→ `qwen3-max`；刷新仍是新值 |
| 创建团队（leader = 新 Worker） | `POST /teams` 201；新团队行选中、拓扑切换；刷新仍在 |
| 团队设置基本信息 | `PUT /teams/{name}` 200；拓扑头显示名是新值；刷新仍是新值 |
| 加入未归属 Worker | `PUT` 200；拓扑多一行、未归属 4→3；刷新仍在 |
| 团队设置添加成员并保存 | `PUT /teams/alpha` 200；4 → 5 名成员；刷新仍是 5 |
| Manager 配置 | heartbeat 15m→45m，`PUT /managers/default` 200，「保存」回到禁用；刷新仍是 45m |
| 运行配置（QwenPaw） | Shell 超时 60→90，`PUT …/runtime-config` 200，版本 rev-1→rev-2；刷新重开是 90 |
| 工作区文件 | `MEMORY.md` 追加一行，`PUT …/file-content` 200，提示「已保存」；刷新重开内容含新行 |
| 休眠 / 唤醒 | 拓扑头「就绪 3/4 休眠 1」→「2/4 休眠 2」；刷新后行是休眠中；唤醒后恢复 |
| 行内拉起就绪 | `POST …/ensure-ready` 200，toast 出现；点击不打开详情 |
| 删除 Worker | 确认框焦点在「取消」；`DELETE` 204；详情回到引导态；刷新不在 |
| 删除团队 + 撤销 | `DELETE` 204，选择清空；撤销通知 6.2 秒后消失；另一轮点「撤销」→ `POST /teams` 201 按快照重建（显示名、leader 一致），刷新仍在 |

### B. 只读权限（operator 级别 2、viewer 级别 1）—— 18 步全部通过

- 两个账号都没有 Manager 分组；没有行内「拉起就绪」；千锻入口卡禁用（提示「千锻注入需管理员（L1）权限」，点击不开弹窗）；危险区只有「删除团队需要管理员（L1）权限。」；Worker 详情没有「删除」；运行配置输入框禁用。
- 不设门槛的入口（同原版）：创建团队 → `403 POST /teams`，弹窗保持打开，toast「团队 "…" 创建失败: 权限等级 N 不允许 "create" 操作」；创建 Agent → `403 POST /workers`，弹窗保持、计数不变；团队设置保存 → `403 PUT /teams/alpha`，面板内提示，刷新后数据未变；编辑模型 → `403 PUT /workers/alpha-lead`，弹窗保持、模型未变。
- 休眠：operator 200 并生效（随后唤醒还原）；viewer 403，toast「Worker "tester" 休眠失败: 权限等级 1 不允许 "sleep" 操作」。
- operator 打开 `…/resources/humans`、`…/resources/managers`、`…/resources?tab=managers`：都显示「Agent · 12」。

### C. 拓扑与面板（admin）

- 拓扑头 + 成员行渲染；点击 / Enter / Space 打开内联 Worker 详情并高亮，Space 不滚动；齿轮回团队设置并取消高亮；详情面板头部粘顶。
- Worker 详情 13 个资源卡在 QwenPaw（alpha-lead）与 OpenClaw（coder）上逐个打开，全部出弹窗、无报错（coder 的插件 / 会话 / 检查点是 mock 的 404，面板显示对应空态）。
- 千锻入口卡 logo 加载；弹窗 900×619，注入 / 自定义团队 / 模块更新 / 注入历史四个页签都有 mock 数据；Esc 关闭。
- Manager 行 → 内联 `ManagerDetailPanel`（default 与 legacy-mgr 两种形态），中栏显示引导。
- 「私聊」：Worker 与 Manager 详情都跳到对话页（Worker 落在 coder 的房间，输入框「发送消息给 coder 房间…」）。
- 搜索：成员命中时团队行显示「匹配成员：coder」，拓扑只剩命中行并显示「匹配 1 / 4 名成员」；无命中显示空态。
- 团队行「待决策 2」显示；首屏每队一次 `GET …/attention`，35 秒内没有再请求。
- 布局：1700 / 1360 / 1100 三档无横向溢出；820×900 与 390×844 列表 → 团队详情（有「返回」）→ 返回（行仍选中）→ 未归属 Worker 详情 → Manager 详情，溢出 0px。

### 容器页

- admin：`/resources` → Agent 列表；`?tab=managers` → Managers 页；`?tab=humans` → 用户页；`?tab=bogus` → Agent 列表；`/resources/workers` → 合并页并选中第一个未归属 Worker；`/resources/teams` → 合并页选中 alpha。
- Agent 列表：卡片 / 表格 / 紧凑切换正常；排序下拉贴在触发器下方；点卡片出右侧抽屉 560×900（390 宽时 390×844 全宽），Esc 关闭；「详情」出 640 宽弹窗；选择 2 个后批量条出现，取消全选后消失；「导出 JSON」下载 `agentteams-workers-2026-11-30.json`（12 项）。
- Managers 页：「导出 JSON」下载 `agentteams-managers-2026-11-30.json`（2 项）；「详情」出 560 宽抽屉，Esc 关闭。
- `TeamsSection`：**路由到不了，靠开发态把页面组件的 `tab` 状态改成 `teams` 才看到**。在这个前提下：4 张团队卡渲染；「添加 Worker」弹层贴在按钮下方，Esc 关闭；表格视图 4 行；「导出 JSON」下载 `agentteams-teams-2026-11-30.json`（4 项）；「查看拓扑」弹窗渲染 Leader / 团队 / 成员三层；「详情」出 560 宽团队抽屉，抽屉内「添加成员」下拉在最上层，Esc 先收下拉再关抽屉。

### D. 前序批次「未验证」里需要浏览器的项

| 来源 | 项 | 结果 |
| --- | --- | --- |
| C7a-1 | 添加 Worker 弹层定位与叠放 | 通过（卡片上、抽屉内下拉都在最上层）。Leader 悬浮提示未验证 |
| C7a-2 | 抽屉滑入、560px、窄屏全宽、抽屉内滚动 | 宽度通过（560 / 390 全宽）。滑入动画观感、抽屉内滚动未验证（两种视口下内容都没超出一屏） |
| C7a-3 / C5a | 卡片入场动画 | 动画已生效：`team-card-enter` / `worker-card-enter` 0.3s，延迟 0 / 0.03 / 0.06 / 0.09s。观感、无重排动画的观感未验证 |
| C7a-4 | 导出 JSON 与技能下载 | 通过：三个导出文件内容是合法 JSON；技能「下载」得到 `deploy-checklist.zip` |
| C7a-5 | 撤销的点击与 6 秒时限 | 通过（6.2 秒消失；点击后重建） |
| C7a-6 | 表格视图 | 渲染通过。空态、骨架、错误条样式未验证 |
| C7a-7 | 团队待决策 15 秒轮询 | **未验证**：面板没有页面入口（照留 9） |
| C7a-8 | 技能上传 / 编辑 / 查看弹窗 | 三个弹窗都能打开、Esc 关闭；没有走完上传与保存。查看 / 编辑弹窗关闭后焦点落在 `body`（上传弹窗回到触发按钮），原版没有对照 |
| C7a-9 | 多层弹窗的焦点与 Esc 顺序 | 通过：编辑 MCP → 选择 MCP 服务器，Esc 逐层关闭，焦点逐层回到触发按钮 |
| C7a-10 | 容器页联调 | 合并页内联 `TeamSettingsPanel` 通过；`TeamsSection` 见上（状态注入） |
| C5b | 粘顶头部、大弹窗尺寸、手机全屏、Esc / 遮罩关闭、焦点回落、Tabs 方向键、下载链接地址 | 粘顶通过；大弹窗 512×774（照留 5）；手机 390×812（照留 6）；Esc、点遮罩都能关，关后焦点回到卡片按钮；Tabs 左右键切换通过；下载地址 `/api/agentteams/workers/alpha-lead/workspace-files/file-content?path=MEMORY.md&raw=1` 返回 200。拖拽上传、频道扫码轮询、输入法回写未验证 |
| C5c | Select / 组合框弹层定位、Esc 顺序、mock 联调 | 通过：下拉贴在触发器下方；Esc 先收下拉再关弹窗；`PUT …/runtime-config` 对 mock 成功。卸载确认框、Coding CLI 安装轮询未验证 |
| C6-1 / 2 | 级别 1 / 2 的只读形态、403 文案 | Manager 面板这两个级别到不了（没有 Manager 行、路由回落），未验证；403 文案在团队 / Worker 操作上已见到 |
| C6-3 | `manager-detail-dialog.vue` | **未验证**：没有页面入口（照留 9） |
| C6-4 | `ManagerDetailPanel` 内联到合并页 | 通过 |
| C6-5 | 窄屏 | 820 / 390 下 Manager 详情整页通过 |
| C7b | 千锻弹窗尺寸、mock 联调、入口卡接入 | 通过（900×619，四个页签有数据）。剪贴板提示、手机端全屏、注入全流程未验证 |

## 记录但未处理的现象

- 用 `?tab=agents` 深链进入后，宿主页签栏出现两个「团队与Agent」页签（宿主按完整地址记页签，不是本批文件）。
- mock 的 `ensure-ready` 把阶段置为「等待中」，行内按钮因此还在。
- 「查看拓扑」弹窗里 leader 同时出现在 Leader 节点与成员行（已落地组件，原版没有对照）。
- 浏览器测试期间开发服务器多次整页刷新（与并行批次写文件的时间吻合），个别脚本因此重跑，上面的结论取自跑完的轮次。mock 数据只在内存里，服务重启即回到初始值；A / B 里的「刷新复核」指同一次服务进程内刷新页面后重新读取。

## 未验证

1. 原版（React）没有实跑，所有「同原版」都是读代码与类名比对得出。
2. 浅色主题（主题按钮切到了高对比深色，没有截到浅色）。
3. 动画观感、Leader 悬浮提示、抽屉内滚动、空态 / 骨架 / 错误条样式。
4. 团队待决策面板轮询、`manager-detail-dialog.vue`（没有页面入口）。
5. 技能上传 / 编辑的完整提交流程、拖拽上传、频道扫码轮询、Coding CLI 安装轮询、卸载确认框。
6. 团队设置「批量设置模型」「改模型」下拉。
7. 千锻注入全流程、剪贴板成功 / 失败提示（团队设置里的「复制」已写入剪贴板，但没有看到提示）。
8. Agent 列表的批量条只看了出现 / 消失，没有执行批量唤醒 / 休眠 / 删除。
9. `TeamsSection` 的结论建立在状态注入上，不代表用户能走到。
