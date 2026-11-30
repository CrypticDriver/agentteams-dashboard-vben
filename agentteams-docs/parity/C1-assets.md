# C1 · 资产中心（模型 / 工具 / 技能）对照清单

## 对外接口差异

后续批次（Worker / Team 页）会引用 `mcps/mcp-selector`、`skills/skill-selector`、`skills/skill-detail-dialog`、`skills/skill-edit-dialog`、`skills/skill-upload-dialog`。这五个组件的 props / 事件全部按 PORTING-GUIDE §3 机械推导，没有例外。下表只列**不能机械推导**或**与源写法不同**的地方。

| 组件 / 导出 | 原来 | 现在 |
| --- | --- | --- |
| 本批所有组件的导出形式 | 每个 `.tsx` 具名导出组件函数（`export function McpSelector` 等） | 每个 `.vue` 只有默认导出。引用写 `import McpSelector from '@/components/dashboard/sections/mcps/mcp-selector.vue'`，必须带 `.vue`（同名 `.ts` 并存时，不带扩展名的导入解析到 `.ts`） |
| `SelectedMcpServer`（类型） | 从 `mcps/mcp-selector.tsx` 导出 | 从 `mcps/mcp-selector.ts` 导出：`{ name: string; url: string; transport: string }`。引用写 `import type { SelectedMcpServer } from '@/components/dashboard/sections/mcps/mcp-selector'` |
| `skills/index.ts` | `export *` 自 `skill-center` / `skill-upload-dialog` / `nacos-config-dialog` / `skill-selector`（四个模块各自只导出一个组件函数） | 具名再导出四个 `.vue` 的默认导出：`NacosConfigDialog`、`SkillCenter`、`SkillSelector`、`SkillUploadDialog`。`.vue` 只有默认导出，`export *` 带不出来；导出的名字集合与原版相同 |
| `SkillDistributeDialog`（`skills/skill-distribute-dialog.vue`） | props `dialogOpen: boolean`、`onOpenChange: (open) => void` | prop `dialogOpen: boolean`；事件 `update:dialogOpen: [open: boolean]`，即 `v-model:dialogOpen`。规则只写了 `open` + `onOpenChange` → `v-model:open`；这里受控 prop 叫 `dialogOpen`，prop 名不改，事件名跟着 prop 走。原版没有任何地方引用这个组件，转写后同样没人引用 |
| `models-section.ts` 的导出 | `models-section.tsx` 只导出 `ModelsSection`；`newProviderForm`、`newRouteForm`、`mappingRules`、`providerToForm`、`routeToForm`、`RateLimitConfig`、`DEFAULT_RATE_LIMIT` 都是文件内私有 | 因为 13 个文件内组件拆成了独立 `.vue`，这七项移到 `models-section.ts` 并导出，只给本页的子组件用。源里没有这些导出 |
| `skills/skill-distribute-to-worker-dialog.ts` 的导出 | 文件内私有的类型与函数 | 因为拆出了 `…-step-item.vue`，类型 `WorkerStatus`、`WorkerDistributeState`、`DistributeStep` 与函数 `workerStateLabel`、`workerStateClass` 移到同名 `.ts` 并导出。源里没有这些导出 |
| `skills/skills-test-server.ts` | 不存在 | 只给本目录的测试用（有状态的假服务端 + 挂载辅助），不被任何页面代码引用 |

### 五个对外组件的最终签名

都是 `.vue` 默认导出，都没有插槽。最后一列是调用方必须知道的原版行为，已原样保留。

| 组件 | 原来 | 现在 | 调用方要知道的原版行为 |
| --- | --- | --- | --- |
| `McpSelector`（`mcps/mcp-selector.vue`） | `value: SelectedMcpServer[]`、`onChange: (mcps: SelectedMcpServer[]) => void`、`defaultSelectedNames?: string[]` | props `value: SelectedMcpServer[]`（必填）、`defaultSelectedNames?: string[]`；事件 `update:value: [mcps: SelectedMcpServer[]]`，即 `v-model:value` | `value` 为空且传了 `defaultSelectedNames` 时，打开弹窗预选的条目是目录里的**原始登记对象**；用户不改动直接点「确定」，`update:value` 回传的是整条 `McpServerConfig`（`transport` 仍是 `streaminghttp`，带 `headers`、`description`、`createdAt` 等），不是 `{ name, url, transport }` 三字段投影。原版四条用例把 Dialog 换成直通所以从没走到这条路径。`worker-create-dialog` 是原样把 `mcpServers` 转发出去的，转写 Worker 新建页时会碰到 |
| `SkillSelector`（`skills/skill-selector.vue`） | `value: string[]`、`onChange: (skills: string[]) => void`、`placeholder?: string`（默认 `''`） | props `value: string[]`（必填）、`placeholder?: string`（默认 `''`）；事件 `update:value: [skills: string[]]`，即 `v-model:value` | 完全受控：每点一次就发一次 `update:value`（整份新数组），弹窗底部「取消」不撤销已做的选择。组件自己调 `useSkills()`（每页 200），外面的标签只显示「当前查询结果里有」的已选项，计数用 `value.length` |
| `SkillDetailDialog`（`skills/skill-detail-dialog.vue`） | `skill: SkillEntry \| null`、`open: boolean`、`onOpenChange` | props `open: boolean`、`skill: SkillEntry \| null`（都必填）；事件 `update:open: [open: boolean]`，即 `v-model:open` | `skill` 为 `null` 时整个组件不渲染 |
| `SkillEditDialog`（`skills/skill-edit-dialog.vue`） | `skill: SkillEntry \| null`、`open: boolean`、`onOpenChange`、`onSuccess?: () => void` | props `open: boolean`、`skill: SkillEntry \| null`（都必填）；事件 `update:open: [open: boolean]`（`v-model:open`）、`success: []` | 表单初值只在组件创建时从 `skill` 取一次。换一条技能时调用方必须自己换 `:key`（`skill-center` 用的是 `:key="editingSkill?.name ?? 'closed'"`），否则输入框留着上一条的值。成功时先发 `update:open(false)` 再发 `success` |
| `SkillUploadDialog`（`skills/skill-upload-dialog.vue`） | `open: boolean`、`onOpenChange`、`onSuccess?: (skill: SkillEntry) => void`、`onConflict?: (skill: SkillEntry) => void` | prop `open: boolean`（必填）；事件 `update:open: [open: boolean]`（`v-model:open`）、`success: [skill: SkillEntry]`、`conflict: [skill: SkillEntry]` | 上传成功后组件**不自己关闭也不清状态**，只发 `success`，由调用方把 `open` 置回 `false`；这样关掉后再打开，上一次选的文件与预览还在。`update:open` 只会发 `false` |

### 页面入口与本批内部使用的组件

三个页面入口都是默认导出、无 props / 事件 / 插槽，文件名由 `shell/section-registry.ts` 的 `SECTION_FILES` 固定；根节点都是**单个元素**（外壳用 `<Transition mode="out-in">` 包页面，不能多根或以 Teleport 为根）：

| 菜单 | 入口文件 | 根节点 |
| --- | --- | --- |
| 模型（`models`） | `sections/models-section.vue` | 无权限时 `<ModelsSessionFallback>`（其自身根是单个 `<div class="space-y-4">`），否则 `<div class="space-y-6">` |
| 工具（`tools`） | `sections/mcps/mcp-servers-section.vue` | `<div class="space-y-4">` |
| 技能（`skills`） | `sections/resource-center-section.vue` | `<div class="space-y-6">` |

其余只在本批内部使用的组件，签名都按规则推导，列出备查：

| 组件 | 原来 | 现在 |
| --- | --- | --- |
| `ManagerModelSetup`（`manager-model-setup.vue`） | 具名导出，无 props；只被 `models-section.tsx` 引用 | 默认导出，无 props / 事件 / 插槽 |
| 模型页 12 个子组件（`models-section-*.vue`、`manager-model-setup-form.vue`） | `models-section.tsx` / `manager-model-setup.tsx` 文件内未导出的函数组件 | 拆成独立 `.vue`，对应关系见「模型页」开头的拆分表；`value` + `onChange` 的两个（`MappingEditor`、`ConsumerNamesInput`）改 `v-model:value`，三个弹窗 `open` + `onOpenChange` 改 `v-model:open` |
| `McpServerDialog`（`mcps/mcp-server-dialog.vue`） | props `open`、`onOpenChange`、`server?`、`onSuccess?` | props `open: boolean`（必填）、`server?: McpServerFormValues & { name: string }`；事件 `update:open: [open: boolean]`（`v-model:open`）、`success: []` |
| `McpOnboardingPanel`（`mcps/mcp-onboarding-panel.vue`） | 无 props | 无 props / 事件 / 插槽 |
| `SkillCenter`（`skills/skill-center.vue`） | `onRefresh?: () => void`、`mcpServers?: { name; url; transport }[]`（默认 `[]`） | prop `mcpServers?: { name: string; transport: string; url: string }[]`（默认 `[]`）；事件 `refresh: []` |
| `NacosConfigDialog`（`skills/nacos-config-dialog.vue`） | `open`、`onOpenChange` | prop `open: boolean`；事件 `update:open: [open: boolean]`（`v-model:open`） |
| `NacosConfigDialogContent`（`skills/nacos-config-dialog-content.vue`） | 同文件内的未导出函数组件；`config`、`onOpenChange` | 拆成独立 `.vue`；prop `config: NacosConfig \| null \| undefined`；事件 `update:open: [open: boolean]` |
| `SkillDistributeToWorkerDialog`（`skills/skill-distribute-to-worker-dialog.vue`） | `skillName: string`、`open: boolean`、`onOpenChange` | props `open: boolean`、`skillName: string`；事件 `update:open: [open: boolean]`（`v-model:open`） |
| `StepItem`（`skills/skill-distribute-to-worker-dialog-step-item.vue`） | 同文件内的未导出函数组件；`label`、`activeStep`、`stepKey` | 拆成独立 `.vue`；props 同名同类型 |

## 范围

源 `ref/dashboard/src/components/dashboard/sections/` → 目标 `apps/web-antdv-next/src/agentteams/components/dashboard/sections/`（下文路径都省略这两个前缀）。

- `models-section.tsx`、`manager-model-setup.tsx` 及各自的测试
- `mcps/` 整个目录（4 个组件 + 4 个测试）
- `skills/` 整个目录（8 个组件 + `index.ts` + 5 个测试）
- `resource-center-section.tsx`（「技能」菜单的入口）

目标共 51 个文件：28 个 `.vue`、4 个 `.ts`、18 个测试文件、1 个只给测试用的 `skills/skills-test-server.ts`。

没有 `未转写` 项。`已转写-有偏差` 共 9 行：模型页 3 行、MCP 页 1 行、技能页 5 行，偏差内容写在各行备注里，技能页另有「偏差汇总」。按原样保留的原版"问题行为"都写在各行备注与各页的「保留的原版问题行为」里，没有修。

## 通用约定（下表不再逐行重复）

- 一个源文件里的多个组件拆成多个 `.vue`：主组件用同名文件，其余用 `<文件名>-<子名>.vue`；非组件导出放同名 `.ts`。
- 文案、Tailwind 类名、`aria-*` / `role` / `title` / `placeholder` / `id` 逐字与源一致（类名顺序可能被 lint 调整）。`@lucide/vue` 的装饰性图标按 B3 约定显式补了 `aria-hidden="true"`。
- 请求只走现成的 hooks 或 `agentteamsApi` / `atFetch`，本批没有直接调用 `fetch`。原版模型页「测试连通性」是唯一一处直接 `fetch`，已改走 `atFetch`（路径相同）。
- 没有文件级的 lint 关闭与 `@ts-nocheck`。行级豁免共 10 处，都带原因：`<!-- prettier-ignore -->` 5 处（行内标签紧贴中文标点或文字，oxfmt 与 eslint 互相改写）、`vue/html-button-has-type` 1 处（原版按钮没写 `type`）、`unicorn/prefer-native-coercion-functions` 1 处（原版的类型谓词）、测试文件里 `vue/one-component-per-file` 2 处与 `no-throw-literal` 1 处。

### 权限门控（三页不同，都与原版一致）

| 页面 | 原版怎么门控 | 等级 1（只读）/ 等级 2（可操作）看到什么 |
| --- | --- | --- |
| 模型页 | 整页按 `useHigressConsoleAccess()`：`authenticated === true && level === 3` 才进管理视图；管理视图内部的按钮不再判断等级 | 整页换成降级视图（原因框 + 只读路由目录），没有任何写入口，不请求 `/api/higress/*` |
| MCP 页 | 四个文件都不读 `userLevel`，没有任何按钮按等级隐藏或禁用 | 与管理员完全相同的按钮；点「保存」「删除」后服务端 403，界面无提示（原版问题行为） |
| 技能页 | 没有读 `userLevel` | 与管理员完全相同的按钮；写操作全部由服务端 403 拒绝，各处的界面表现见技能页表格 |

### 轮询（都在 hooks 里，页面自己不设定时器）

| 页面 | 查询与间隔 |
| --- | --- |
| 模型页 | 会话 30s、提供商 30s、路由 30s、Consumer 30s、基础设施 30s、Manager 15s、Worker 15s；提供商与路由两个查询在无权限时不启用 |
| MCP 页 | MCP 列表与「谁接了它」目录都只在挂载时请求一次，**不轮询** |
| 技能页 | 技能列表、MCP 列表、Nacos 配置都**不轮询**；常驻渲染的分发弹窗里 `useWorkers()` 每 15s 轮询（弹窗没开也在轮询，原版如此） |

## 验证情况

### 门禁（2026-11-30，对本批 51 个文件）

| 项 | 结果 |
| --- | --- |
| `pnpm -C apps/web-antdv-next typecheck:at` | 整体退出码 0；按本批路径 grep 无输出 |
| `oxlint --type-aware` | 退出码 0，无输出 |
| `oxfmt --check` | `All matched files use the correct format.` |
| `eslint` | 退出码 0，无输出 |
| `stylelint`（28 个 `.vue`） | 退出码 0，无输出 |
| `vitest run`（18 个测试文件） | `Test Files  18 passed (18)`、`Tests  224 passed (224)` |

四个 fixer 各跑一遍后文件校验和无变化，再各跑一遍不带 fix 的检查得到上表结果。

用例数：模型页 28（迁移 15 + 新增 13）、MCP 页 65（迁移 10 + 新增 55）、技能页 131（迁移 20 + 新增 111）。原版 11 个测试文件的 45 条用例全部迁移。

### 浏览器验证（真实浏览器 + 模拟服务，一次性 playwright 脚本，不在仓库里）

环境：模拟服务 `127.0.0.1:18831`、前端 `vite --mode agentteams --port 6031`、chromium 1223 无头。三个账号 admin（3）/ operator（2）/ viewer（1）都实际登录走过。各页最后一次浏览器验证都在该页源码最后一次改动之后。

**做了的：**

- **模型页（admin）**：提供商新建 / 编辑 / 删除、路由新建 / 编辑 / 删除、切换提供商、Consumer 新建（含自动绑定）/ 删除，每项写入后刷新页面确认仍在（或已不在）；删除确认框文案；勾了故障转移没填健康检查模型的校验；带映射新建后自动建路由；「测试连通性」结果条；运行时卡片展开 / 收起；参考面板展开；限流规则添加 / 切换 / 导出文件内容 / 刷新后丢失；`?manager=default&returnTo=workbench%2Fspace` 真实保存（五个写请求）后跳回，再回模型页确认提供商、路由、别名绑定都在。
- **模型页（viewer、operator）**：降级视图，原因「模型网关管理需要 L1 管理员权限。」，只读路由目录表格，没有任何写入口，没有 `/api/higress/*` 请求。
- **MCP 页（admin）**：列表、引导面板展开、名称 / URL 校验文案、新建、表单内「测试」、保存后刷新仍在、编辑后刷新为新值、搜索与两种空态、行内「测试连接」、「刷新」、删除确认与删除后刷新不在。
- **MCP 页（viewer、operator）**：写按钮全部可见可点（原版无门控）；保存 → 403，弹窗停在原处无提示；删除 → 403，确认框关闭、行还在、无提示；控制台有未捕获的 `ApiError`。
- **技能页（admin，完整流程连续 3 遍全部通过）**：4 条技能 + 3 条 MCP 行；内置 / Nacos 行 2 个按钮、自定义行 4 个；首屏请求 `GET /mcps/`、`GET /skills/?page=1&pageSize=20`、`GET /skills/nacos/config/`；搜索（`?search=deploy&page=1&pageSize=20`）与「没有匹配的技能」；来源筛选（MCP 行不受影响）；上传：没选文件 / 没解析时「上传」禁用，坏包报「技能包不是合法的 ZIP 文件：invalid zip data」，换文件后旧的解析错误留到下次解析（原版行为），解析预览显示名称与描述，`POST /skills/` 201 后弹窗关闭、新行出现、刷新后仍在；同名再传 → 409 → 冲突确认框文案，「取消」只关确认框，「覆盖上传」→ 201，行显示新描述，刷新后仍是新描述；详情（自定义与 Nacos 各一条）与 Esc 关闭；编辑：名称禁用且带出，不改直接保存不发 PUT，改描述与版本 → `PUT` 200，行更新，刷新后仍是新值，再次打开版本是新值；分发：0 个已选时禁用，选 / 取消选，执行后依次 `GET …/download/`、`POST /workers/coder/skills/?restart=false`、`GET /workers/coder/`、`PUT /workers/coder/`、`POST /workers/coder/restart/`，结束文案，「完成」关闭，重开已清空；Nacos：字段带出（密码是打码值），改别名保存 → `PUT` 200，弹窗不关（原版行为），刷新后别名仍是新值，「同步」→ `POST` 200，弹窗不关并显示新的同步时间；页头「刷新」只请求 MCP；删除确认文案，「取消」保留行，「删除」→ `DELETE` 200，行消失，刷新后仍不在。
- **技能页（viewer、operator，两者除提示里的等级数字外完全相同）**：「上传技能」「配置 Nacos」可点，自定义行仍是 4 个按钮；工具栏「刷新」请求技能与 MCP；上传 → 403，弹窗留着，红框只有「上传技能失败: 403 」（原因丢失，见「发现的问题」）；编辑 → 403，弹窗留着并显示服务端原因，行不变；删除 → 403，确认框关闭、行还在、无提示；Nacos 保存 → 403，弹窗内红框；Nacos 同步 → 403，无提示；分发到 `tester` → 上传那一步 403，绿框「已分发到 0 个 Worker，1 个失败」加一条失败明细（原版行为）。

控制台：admin 下三页的 error 级输出只有每页都有的 `GET /api/dashboard/theme/` 404（外壳发的请求，不是本批文件）和技能页冲突上传那次 409（浏览器自己打印的 `Failed to load resource`）。只读账号下另有各次 403 的 `Failed to load resource`，以及 MCP 页保存 / 删除、技能页删除 / Nacos 保存 / Nacos 同步被拒时未捕获的 `ApiError`（原版这几处同样不 catch）。warning 级输出只有外壳的 `[StorageManager] empty prefix…` 和两条插件激活日志，与本批无关。

**没有做浏览器验证的（只有单元测试覆盖）：**

- 模型页：自动建路由的两条 toast、保存中的 `role="status"` 进度文字、「使用已配置的模型」预设、未登录状态、只读路由目录的 403 / 404 两个分支、各写操作的失败路径。
- MCP 页：`McpSelector`（本页不挂载）、目录接口 404 时隐藏「已配置 Worker」行、请求头行的两个怪癖。
- 技能页：拖放上传、分页（需要 20 条以上技能）、列表读取失败的红框、`SkillSelector` 与 `SkillDistributeDialog`（本页不挂载）、分发内置 / Nacos 技能、spec 写入失败与重启失败两个分支。
- 原版没有跑起来做并排对比；「与原版一致」的依据是逐行读源码 + 迁移的原版用例。模型页有三条"原版实际表现"是按 Radix / react-query 源码推断的，已在该页标明。

浏览器验证期间碰到的两件与页面代码无关的事，如实记下：

- 第一次点「解析预览」时按钮一直转圈：vite 开发服务器首次动态加载 `@/lib/skill-package` 时才去预构建 `fflate`（日志 `new dependencies optimized: fflate … reloading`），页面被整页重载。之后不再出现。只影响开发服务器的第一次。
- 19:07–19:13Z 之间技能页有过几次整页重挂载（上传弹窗中途消失两次、Nacos 同步后弹窗关闭一次）。当时外壳任务正在改 `at-page.vue`、`agent-teams-dashboard.vue`（vite 日志有对应的 HMR 记录），其中两次没能对上日志。之后用给搜索框打标记的办法做重挂载检测：单独的 6 次刷新、75 秒静置，以及外壳任务结束后连续 3 遍完整流程，都没有再出现。原因没有完全钉死，只能说之后没有复现。

## 模型页（`sections/models-section` + `sections/manager-model-setup`）

源 `S/models-section.tsx`（718 行，一个文件里 13 个组件）与 `S/manager-model-setup.tsx`（93 行，2 个组件）。按 PORTING-GUIDE 的拆分规则，主组件用同名 `.vue`，其余用 `<文件名>-<子名>.vue`，纯函数 / 类型 / 常量放同名 `.ts`：

| 原版组件 / 导出 | 目标文件 |
| --- | --- |
| `ModelsSection`（含 `ResourceError`、`ProviderTable`、`RouteTable`、`LoadingRow`、`EmptyRow` 五个文件内小组件，直接并入模板） | `models-section.vue`（默认导出） |
| `newProviderForm`、`newRouteForm`、`mappingRules`、`providerToForm`、`routeToForm`、`RateLimitConfig`、`DEFAULT_RATE_LIMIT` | `models-section.ts` |
| `MappingEditor` | `models-section-mapping-editor.vue` |
| `ProviderDialog`（含 `FormErrors`） | `models-section-provider-dialog.vue` |
| `RouteDialog`（含 `FormErrors`） | `models-section-route-dialog.vue` |
| `ConsumerNamesInput` | `models-section-consumer-names-input.vue` |
| `RouteProviderSwitchDialog` | `models-section-route-provider-switch-dialog.vue` |
| `ModelsSessionFallback` | `models-section-session-fallback.vue` |
| `ConsumerSection` | `models-section-consumer-section.vue` |
| `RuntimeStatusCard` | `models-section-runtime-status-card.vue` |
| `RateLimitSection` | `models-section-rate-limit-section.vue` |
| `HigressReferencePanel` | `models-section-higress-reference-panel.vue` |
| `ManagerModelSetup` | `manager-model-setup.vue`（默认导出） |
| `SetupForm` | `manager-model-setup-form.vue` |

### 功能点对照（模型页）

权限：整页只按 `useHigressConsoleAccess()` 门控（`/api/auth/session` 的 `authenticated === true && level === 3` 才进管理视图）。管理视图内部的按钮不再判断等级；等级 1 / 2 与未登录一律整页换成降级视图，没有任何写入口。

轮询（都在 hooks 里，页面自己不设定时器）：会话 30s、提供商 30s、路由 30s、Consumer 30s、基础设施 30s、Manager 15s、Worker 15s；提供商与路由两个查询在 `canManage` 为假时不启用（不发请求）。

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| `models-section.tsx`（`ModelsSection`） | `models-section.vue` | 门控：`canManage` 为假 → 整页渲染 `ModelsSessionFallback`（传 `reason`、`isLoading`）；为真 → 管理视图 | 已转写 | 浏览器验证：admin 进管理视图；viewer、operator 进降级视图且没有任何 `/api/higress/*` 请求 |
| 同上 | 同上 | 页首 `SectionHeader`：标题「模型管理」、说明「管理 Higress 提供商、路由、模型别名与 Consumer 凭证」；其下依次 `ManagerModelSetup`、`RuntimeStatusCard`、提供商卡、路由卡、别名绑定卡、`ConsumerSection`、`RateLimitSection`、`HigressReferencePanel` | 已转写 | 顺序与原版一致 |
| 同上 | 同上 | 提供商卡标题「AI 模型提供商」+「共 N 个提供商」；「添加提供商」按钮：删除请求进行中 `disabled`；点击 → 打开新建提供商弹窗 | 已转写 | |
| 同上 | 同上 | 提供商列表加载失败 → 表格上方红框「加载失败：{error.message}」 | 已转写 | |
| 同上 | 同上 | 提供商表：加载中 → 一行「加载中...」（旋转图标）；空 → 「暂无 AI 提供商配置」（带图标，`py-8`）；有数据 → 名称 / 类型徽标（`PROVIDER_TYPES` 的 label，查不到显示原值）/ 协议（空则 `openai/v1`）/「{tokenCount} 个」 | 已转写 | |
| 同上 | 同上 | 提供商行「编辑」（`title="编辑提供商"`、`aria-label="编辑 {name}"`）：删除进行中 `disabled`；点击 → 以该行打开编辑弹窗 | 已转写 | |
| 同上 | 同上 | 提供商行「删除」（`title="删除提供商"`、`aria-label="删除 {name}"`）：删除进行中 `disabled`；点击 → 打开删除确认框（类型 provider） | 已转写 | |
| 同上 | 同上 | 路由卡标题「AI 路由」+ InfoTip（`label="AI 路由分发说明"`）+「共 N 条路由」；「添加路由」按钮：删除进行中或没有任何提供商时 `disabled`；点击 → 打开新建路由弹窗 | 已转写 | |
| 同上 | 同上 | 没有提供商 → 路由卡内提示「请先创建至少一个提供商后再添加路由。」；路由列表加载失败 → 红框「加载失败：{error.message}」 | 已转写 | |
| 同上 | 同上 | 路由表：加载中 / 空（「暂无 AI 路由」）/ 有数据 → 名称、路径（`pathPredicate.matchValue`）、上游徽标「{provider} ({weight}%)」、认证列：已启用 → 「已启用」徽标 + 每个授权 Consumer 一个徽标，名单为空显示「未限定 Consumer」；未启用 → 「未启用」 | 已转写 | |
| 同上 | 同上 | 路由行「切换提供商」（`aria-label="切换 {name} 提供商"`）、「编辑」（`aria-label="编辑 {name}"`）、「删除」（`aria-label="删除 {name}"`）：删除进行中均 `disabled`；点击分别打开切换弹窗 / 编辑弹窗 / 删除确认框（类型 route） | 已转写 | |
| 同上 | 同上 | 「请求模型别名绑定」卡：数据 = `buildModelBindings(Manager 与 Worker 的 model, 路由, 提供商)`；空 → 「暂无请求模型别名绑定」；每行别名 / 路由（空 `-`）/ 提供商（空 `-`）/ 目标模型（空 `-`）/ 状态徽标：`conflict` → 「冲突」；`available` → 「可用」；`passthrough` → 「未配置」；有提供商无目标模型 → 「未匹配」；其余 → 「未绑定」；五种徽标各带原版 `title` 文案 | 已转写 | |
| 同上 | 同上 | 三个弹窗的挂载 key：`provider-{name 或 new}-{是否打开}`、`route-{name 或 new}-{是否打开}`、`switch-{name 或 none}`（每次打开 / 关闭都重建，表单状态不残留）；`RouteDialog` 的 `fallbackConfigWritable` = 任一路由带 `fallbackConfigWritable` | 已转写 | |
| 同上 | 同上 | 删除确认框标题「确认删除提供商」/「确认删除路由」；正文：删提供商且仍被路由引用 → 「以下路由仍引用该提供商：{路由名用「、」连接}。删除后这些路由将失效。」，否则「将删除 {name}，此操作无法撤销。」 | 已转写 | |
| 同上 | 同上 | 确认框「取消」→ 关闭，不发请求；「删除」→ `DELETE /api/higress/ai-providers/{name}/` 或 `/api/higress/ai-routes/{name}/`，成功后 hook 失效提供商 / 路由 / 绑定查询，列表重取，该行消失 | 已转写 | 浏览器验证：删除后刷新页面该行不在 |
| 同上 | 同上 | 点「删除」后确认框**立即关闭**，请求在后台继续；请求进行中页面上所有编辑 / 删除 / 添加按钮 `disabled` | 已转写 | 原版问题行为，保留。原版靠 Radix 在点击处理函数之后紧接着调 `onOpenChange(false)`（那一刻闭包里的 `deleting` 还是 false）；vue-query 的 `isPending` 在 `mutate()` 里同步变 true，照搬判断会让确认框停住，所以 `confirmDelete` 末尾显式关闭。按 Radix / react-query 源码推断，未运行原版验证 |
| 同上 | 同上 | 删除失败：没有 toast、没有即时提示，行保留；错误文字（`error.message`，红色 `<p>`）留在确认框里，**下次打开任一删除确认框时才看得到**，直到下一次删除请求发出才清掉 | 已转写 | 原版问题行为，保留，有用例钉住 |
| `models-section.tsx`（`MappingEditor`） | `models-section-mapping-editor.vue` | 标题（默认「模型映射」，可由 `label` 覆盖）+ InfoTip（`label="模型映射填写说明"`）；「添加映射」→ 末尾加一空行；有行时显示表头「请求模型别名 / 供应商实际模型」（仅 `md` 以上）；每行两个输入框（`aria-label="请求模型别名"`、`aria-label="供应商实际模型"`，placeholder「例: deepseek-chat」）+ 删除按钮（`aria-label="删除模型映射"`）→ 删除该行 | 已转写 | `value` + `onChange` → `v-model:value` |
| `models-section.tsx`（`ProviderDialog`） | `models-section-provider-dialog.vue` | 标题：新建「创建提供商」/ 编辑「编辑提供商 - {name}」+ InfoTip（`label="提供商配置步骤"`，三步）；说明「配置 AI 模型供应商，填入 API Key 后即可在路由中引用」 | 已转写 | |
| 同上 | 同上 | 「名称 *」：编辑态或保存中 `disabled`，placeholder「例如 my-provider」；「类型 *」原生 `select`（`PROVIDER_TYPES`）；「协议」原生 `select`（`openai/v1` / `original`）+ 提示「绝大多数用 openai/v1」；「网关路径前缀」（空值显示 `/v1`） | 已转写 | 原版就是原生 `select`，不是封装的 Select |
| 同上 | 同上 | 凭据输入（`type="password"`，placeholder「sk-... 或 ark-...」）：标签新建态「API Key *（多个用逗号分隔）」，编辑态「新增 Token（当前 N 个，留空保留）」；InfoTip（`label="API Key 测试说明"`） | 已转写 | |
| 同上 | 同上 | 「测试连通性」：测试中，或（凭据为空且非编辑态）时 `disabled`；点击 → `POST /api/agentteams/models/probe`，body `{ type, protocol, token（逗号前第一段）, baseUrl（空则不带）}`；测试中图标旋转、凭据输入框 `disabled` | 已转写 | 原版直接用 `fetch`，现走 `atFetch`（路径相同，不带尾斜杠）。浏览器验证：结果条「连接成功 (HTTP 200) (148ms)」 |
| 同上 | 同上 | 测试结果条：成功绿底 / 失败红底，显示 `message`，`latencyMs` 非空追加「({n}ms)」，末尾 InfoTip（`label="连通性测试范围"`）；请求抛错 → `error.message`，非 Error → 「请求失败」；响应体原样当结果用（不看 HTTP 状态） | 已转写 | 最后一条是原版行为：非 2xx 的响应体没有 `message` 时结果条是空的红条，保留 |
| 同上 | 同上 | 「自定义 Base URL」：仅当类型在 `PROVIDERS_NEED_BASE_URL` 里才显示，placeholder「https://api.example.com/v1」，InfoTip（`label="Base URL 填写说明"`）；编辑态若 `rawConfigs.openaiCustomServicePort` 是数字且 URL 没带端口 → 把端口拼回 URL 显示 | 已转写 | 迁移用例覆盖端口回填 |
| 同上 | 同上 | 「启用 Token 故障转移」复选框（`id="provider-failover"`）：勾选后出现失败阈值 / 成功阈值 / 检查间隔（秒）/ 健康检查模型四项（数字项 `min="1"`，默认 1 / 1 / 30 / 空） | 已转写 | |
| 同上 | 同上 | 模型映射编辑器，标题「模型映射（请求别名 → 实际模型）」 | 已转写 | |
| 同上 | 同上 | 「创建提供商」/「保存修改」：凭据输入按逗号拆分去空；先本地校验（`validateProviderForm`：名称空、类型空、新建无凭据、故障转移阈值 < 1、健康检查模型空、映射不合法），有错 → 红框逐条列出，不发请求，表单内容保留 | 已转写 | 浏览器验证：勾了故障转移但没填健康检查模型 → 「健康检查模型不能为空」，弹窗不关 |
| 同上 | 同上 | 新建：`POST /api/higress/ai-providers/`；成功 → 关闭弹窗、列表重取；失败 → 红框显示 `error.message`，弹窗不关 | 已转写 | 浏览器验证：新行出现，刷新后仍在 |
| 同上 | 同上 | 编辑：`PUT /api/higress/ai-providers/{name}/`；凭据输入留空 → 请求里不带 `tokens`（服务端保留旧值）；成功 → 关闭、列表重取；失败 → 红框 | 已转写 | 浏览器验证：改协议 + 新增 2 个 Token，刷新后表格与再次打开的表单都是新值 |
| 同上 | 同上 | 新建成功后自动接线：该提供商已被某路由引用 → 不做；没填模型映射 → `toast.info`「提供商 {name} 已创建。请手动创建 AI 路由并配置模型映射，或添加模型映射后重试。」；填了映射 → 自动 `POST /api/higress/ai-routes/` 建路由 `agentteams-{name}`（路径前缀取表单值，上游权重 100 带同一份映射，模型匹配 = 各别名的 EXACT 规则，去掉空值、含 `*`、以 `~` 开头的；启用 key-auth 认证） | 已转写 | 浏览器验证：带映射新建后 `agentteams-pw-auto` 路由出现，刷新后仍在 |
| 同上 | 同上 | 自动建路由的两条 toast（成功「已自动创建路由 …」、失败「服务商已创建，但自动接入路由失败：…」）实际不会弹：新建成功先关闭弹窗，弹窗组件随 key 变化卸载，按次传入的回调不再触发；路由创建请求本身照常完成 | 已转写 | 原版问题行为，保留（react-query 与 vue-query 对已卸载观察者的处理一致）。按源码推断，未运行原版验证 |
| 同上 | 同上 | 「取消」→ 关闭；保存中「取消」与提交按钮 `disabled`、提交按钮带旋转图标；保存中按 Esc / 点遮罩仍可关闭弹窗（原版没拦） | 已转写 | 最后一条是原版行为，保留 |
| `models-section.tsx`（`RouteDialog`） | `models-section-route-dialog.vue` | 标题：新建「创建 AI 路由」/ 编辑「编辑路由 - {name}」；说明「路由决定请求模型别名如何匹配到上游提供商。每个上游可配置独立的模型映射。」 | 已转写 | |
| 同上 | 同上 | 「路由名称 *」：编辑态或保存中 `disabled`，placeholder「例如 agentteams-ark」；「路径匹配类型」固定只有「前缀（PRE）」一项；「路径匹配 *」 | 已转写 | |
| 同上 | 同上 | 新建态初值：路径 `/v1`；只有一个提供商时上游预选它（权重 100），否则上游为空（权重 100）；启用认证 + key-auth | 已转写 | |
| 同上 | 同上 | 「上游提供商与权重」+ InfoTip（`label="上游权重说明"`）；「添加上游」→ 加一行（提供商空、权重 0）；每行：提供商原生 `select`（`aria-label="上游提供商"`，已被其他行选中的选项 `disabled`）、权重数字框（`aria-label="上游权重"`，0–100）、删除按钮（`aria-label="删除上游"`，只剩一行时 `disabled`）、该上游自己的模型映射编辑器（标题「上游模型映射（仅对此上游生效，覆盖提供商级别映射）」） | 已转写 | |
| 同上 | 同上 | 「请求模型匹配」+ InfoTip（`label="模型匹配规则说明"`，三段）；没有规则 → 斜体提示「尚未添加匹配规则，当前为通配符路由（不推荐）」；「添加匹配」→ 加一行 EXACT 空值；每行：类型 `select`（`aria-label="模型匹配类型"`：精确（EXACT）/ 前缀（PRE））、值输入框（`aria-label="模型匹配值"`，placeholder 随类型变：「例: deepseek-chat」/「例: kimi-」）、删除按钮（`aria-label="删除模型匹配"`） | 已转写 | |
| 同上 | 同上 | 「启用认证」复选框（`id="route-auth"`）+ InfoTip（`label="路由认证与授权说明"`）；启用后出现「Key Auth」复选框（`id="key-auth"`，勾选 = `['key-auth']`，取消 = `[]`）和「授权 Consumer（逗号分隔）」输入框（`id="route-consumers"`，placeholder「worker-alice, manager」）+ InfoTip（`label="Consumer 授权说明"`） | 已转写 | 迁移用例覆盖 `authConfig` 缺 `allowedCredentialTypes` 的旧路由能打开 |
| `models-section.tsx`（`ConsumerNamesInput`） | `models-section-consumer-names-input.vue` | 文本框自管原始文本（只在挂载时取一次初值，保留用户输入的逗号与空格）；每次输入向外回传「按逗号拆分、去空白、去空项、去重」后的名单；清空 → 回传 `[]` | 已转写 | `value` + `onChange` → `v-model:value`（只用到 `update:value`） |
| `models-section.tsx`（`RouteDialog`） | `models-section-route-dialog.vue` | 「回退配置」：`fallbackConfigWritable` 为真 → JSON 文本域（placeholder `{\n  "maxRetries": 2\n}`，编辑态预填格式化后的现值）；为假 → 只读摘要「{summarizeFallbackConfig}。当前 Higress Console API 版本仅提供只读摘要。」 | 已转写 | |
| 同上 | 同上 | 「创建路由」/「保存修改」：先本地校验（`validateRouteForm` + 回退配置 JSON 解析，非法 → 「回退配置必须是有效 JSON」），有错 → 红框逐条列出，不发请求，输入保留 | 已转写 | 迁移用例覆盖 |
| 同上 | 同上 | 新建：`POST /api/higress/ai-routes/`；编辑：`PUT /api/higress/ai-routes/{name}/`；成功 → 关闭、列表重取；失败 → 红框显示 `error.message`，弹窗不关；保存中两个按钮 `disabled` + 旋转图标 | 已转写 | 浏览器验证：新建路由刷新后仍在；编辑授权 Consumer 后刷新，表格显示 worker-alice、worker-bob 两个徽标 |
| `models-section.tsx`（`RouteProviderSwitchDialog`） | `models-section-route-provider-switch-dialog.vue` | 标题「切换提供商 - {路由名}」；「当前上游提供商：{用「、」连接，空则 -}」+ InfoTip（`label="切换提供商说明"`） | 已转写 | |
| 同上 | 同上 | 「目标提供商 *」原生 `select`（`aria-label="目标提供商"`）：候选 = `tokenCount > 0` 且不在当前路由上游里的提供商，选项文案「{name}（{类型 label}，{N} Token）」；没有候选 → 琥珀色提示「没有可切换的提供商（当前路由已使用全部可用提供商）。请先添加新的提供商。」 | 已转写 | |
| 同上 | 同上 | 「切换并保存」：未选或保存中 `disabled`；点击 → `PUT /api/higress/ai-routes/{name}/`：原有上游全部保留（含各自模型映射），目标权重 100、其余 0；目标不在路由里则追加为新上游（映射为空）；`modelPredicates`、`authConfig`、`fallbackConfig`、`domains` 原样带回；成功 → 关闭；失败 → 红框 `error.message` | 已转写 | 浏览器验证：保存后刷新显示「pw-prov (0%) onboarding-manager (100%)」这类新权重 |
| `models-section.tsx`（`ModelsSessionFallback`） | `models-section-session-fallback.vue` | 标题「Higress Console 管理」、说明「模型提供商和 AI 路由由外部 Higress Console 管理」；原因框：检查中「正在检查 Higress Console 状态...」；否则 `reason`（未登录「请先登录后再使用模型管理。」/ 非 3 级「模型网关管理需要 L1 管理员权限。」），都没有时「需要有效的 Higress Console 会话」 | 已转写 | 浏览器验证：viewer、operator 均显示「模型网关管理需要 L1 管理员权限。」 |
| 同上 | 同上 | 只读路由目录（`useGatewayRouteCatalog()`）：`off`（接口 404）→ 不显示；`noAccess`（接口 403）→ 琥珀色提示「仅 L1 管理员可查看只读路由目录（当前会话无权限）。恢复 Console 会话后即可管理。」；否则卡片「模型网关路由（只读降级视图）」：加载中 / 空（「暂无 AI 路由（网关未配置路由）」）/ 表格（路由名、上游「{provider} ({weight}%)」徽标、授权 Consumer 徽标） | 已转写 | 浏览器验证了表格分支；403 / 404 两个分支只有单元测试（模拟服务默认对 1、2 级也返回 200，见报告） |
| `models-section.tsx`（`ConsumerSection`） | `models-section-consumer-section.vue` | 标题「Consumers（认证凭证）」；「添加 Consumer」→ 展开 / 收起页内新增表单（不是弹窗） | 已转写 | |
| 同上 | 同上 | 新增表单：「名称」（placeholder「consumer-name」）、「API Key (可选)」（`type="password"`，placeholder「留空自动生成」）；「创建」：名称为空或创建中 `disabled`（创建中按钮只剩旋转图标）；「取消」→ 收起 | 已转写 | |
| 同上 | 同上 | 创建：`POST /api/agentteams/gateway/consumers/`，body `{ name, credential_key（空则不带）}`；成功 → 响应带 `api_key` 则显示密钥横幅并 toast「Consumer "{name}" 已创建，请及时复制 API Key」，否则 toast「Consumer "{name}" 已创建」；清空输入、收起表单；随后自动 `POST …/consumers/{name}/bind/`，成功 toast「Consumer "{name}" 已自动绑定到 AI 路由」，失败 toast「自动绑定失败：{message}」；创建失败 toast `error.message`（非 Error 时「创建失败」） | 已转写 | 浏览器验证：POST 201 + bind 200，新行出现，刷新后仍在（状态 bound） |
| 同上 | 同上 | 密钥横幅：「Consumer "{name}" 已创建」+ 完整密钥 +「API Key 仅在本次显示，关闭后将无法再次查看，请立即复制保存。」；「复制」（`aria-label="复制 API Key"`）→ 写剪贴板，toast「API Key 已复制」/ 失败「复制失败，请手动选中复制」；「关闭」→ 横幅消失（密钥只在内存里） | 已转写 | |
| 同上 | 同上 | `listUnsupported` → 琥珀色提示「当前 Controller 版本缺少 GET /api/v1/gateway/consumers 接口，无法获取 Consumer 列表，仍可创建新 Consumer。」；列表加载失败 → 红色提示「Consumer 列表加载失败: {formatErrorMessage}」 | 已转写 | |
| 同上 | 同上 | Consumer 表：加载中 / 空（「暂无 Consumer」）/ 每行名称、状态徽标（有值才显示）、「绑定」（`title="绑定到 AI 路由"`、`aria-label="绑定 {name}"`）、「删除」（`aria-label="删除 {name}"`）；绑定或删除请求进行中两个按钮都 `disabled` | 已转写 | |
| 同上 | 同上 | 「绑定」→ `POST …/consumers/{name}/bind/`，成功 toast「Consumer "{name}" 已绑定到 AI 路由」，失败 toast `error.message`（非 Error「绑定失败」） | 已转写 | |
| 同上 | 同上 | 「删除」→ 确认框「确认删除 Consumer」/「将删除 {name} 的认证凭证。依赖该凭证的调用将无法通过 Higress 认证。」；「取消」→ 关闭；「删除」→ `DELETE …/consumers/{name}/`，成功 toast「Consumer 已删除」并列表重取，失败 toast `error.message`（非 Error「删除失败」）；点「删除」后确认框立即关闭 | 已转写 | 「立即关闭」与提供商 / 路由删除同理，是原版实际表现，显式保留。浏览器验证：DELETE 204，刷新后该行不在 |
| `models-section.tsx`（`RuntimeStatusCard`） | `models-section-runtime-status-card.vue` | 没有 `higress` 数据 → 不渲染；摘要行：闪电图标（`healthy` 绿 / 否则琥珀）、「运行时模型访问方式」、摘要文案（external + reachable「Manager/Worker 经 Higress Gateway 访问模型：{endpoint}」；external 其余「外部适配模式尚未配置可用的 Gateway 数据平面地址」；嵌入 + reachable「嵌入模式经 Gateway 访问：{endpoint}」；嵌入其余「Controller 直连 LLM Provider（未启用 Gateway 数据平面）」，同文案作 `title`）、模式徽标「外部适配」/「嵌入直连」 | 已转写 | |
| 同上 | 同上 | 展开按钮（`aria-label` 在「展开详情」/「收起详情」间切换）→ 展开 Gateway 数据平面与 Console 管理端两栏：地址（未配置显示「未配置」）、状态图标 + 状态字、`httpStatus` 有值显示「HTTP {n}」、`error` 有值红字显示；底部说明一段 | 已转写 | 浏览器验证展开 / 收起 |
| `models-section.tsx`（`RateLimitSection`） | `models-section-rate-limit-section.vue` | 标题「限流策略 (Rate Limit)」；「添加限流规则」→ 展开 / 收起新增表单；有规则时才出现「导出配置」；没有规则且表单收起 → 「暂无限流规则。点击「添加限流规则」为 AI 路由配置请求频率限制。」 | 已转写 | 规则只存在页面内存里，不发请求、刷新即丢（原版如此） |
| 同上 | 同上 | 新增表单：「目标路由 *」原生 `select`（当前路由列表）、RPS（默认 10）、RPM（默认 600）、突发容量（默认 20）、「按 Consumer 限流（不同 Consumer 独立计数）」复选框（默认勾）；数字框非数字 / 清空 → 0；「添加」：未选路由 `disabled`，点击 → 加入规则列表、表单恢复默认并收起；「取消」→ 收起 | 已转写-有偏差 | 原版是 React 受控数字框，清空后显示 0、输入 1.5 显示 1；这里是原生 `input`，在 `intValue` 里把值写回 DOM 对齐这一表现。浏览器验证清空后显示 0 |
| 同上 | 同上 | 规则行：开关按钮（`role="switch"`、`aria-checked`、`aria-label="限流规则 {路由名} 启用状态"`）→ 切换启用（停用后整行变淡）；路由名 +「按 Consumer」徽标；`rps > 0` 显示「{n} req/s」、`rpm > 0` 显示「{n} req/min」、`burst > 0` 显示「突发: {n}」；行内 RPS 数字框（`title="RPS"`）可直接改；删除按钮 → 移除该规则 | 已转写 | 浏览器验证添加、切换、显示 7 req/s |
| 同上 | 同上 | 「导出配置」→ 下载 `higress-rate-limit-config.json`：只含已启用规则，每条 `{ routeName, pluginName: 'wasm-rate-limit', config: { rule_name: 'rate-limit-{路由名}', limit_by_header（按 Consumer 才有，值 `x-consumer-name`）, rate / rpm / burst（> 0 才有，字符串）, show_limit_quota_header: true } }` | 已转写 | 浏览器验证：下载文件名与内容逐字段核对过 |
| 同上 | 同上 | 有规则时底部说明框（两段，含 `wasm-rate-limit` 行内 code） | 已转写 | |
| `models-section.tsx`（`HigressReferencePanel`） | `models-section-higress-reference-panel.vue` | 默认收起；标题按钮「Higress 网关对接参考」带 `aria-expanded`，点击展开 / 收起；展开内容：数据面端点 4 条、认证方式 4 条、健康探测与默认域名两段（多处行内 `code`） | 已转写 | 三处加了 `<!-- prettier-ignore -->`（行内 `code` 紧贴中文标点，oxfmt 与 eslint 互相改写），上方有原因注释。浏览器验证展开 |
| `manager-model-setup.tsx`（`ManagerModelSetup`） | `manager-model-setup.vue` | 读当前 hash，按 `resolveHash(…, section === 'models')` 取参数；有 `manager` 才渲染表单（以 `manager` 为 key）；`returnTo` 取参数值，没有则 `hashForSection('chat')` | 已转写-有偏差 | 原版订阅 `window.location.hash` 的 `hashchange`；这里读 `@/core/router-bridge` 的虚拟 hash（`useHash()`），取值规则一致。浏览器地址是 `/agentteams/console/resources/models?manager=default&returnTo=workbench%2Fspace` |
| `manager-model-setup.tsx`（`SetupForm`） | `manager-model-setup-form.vue` | 卡片「为 Manager 配置模型」+ 提示「保存并验证后返回对话，已输入的草稿会保留。」 | 已转写 | |
| 同上 | 同上 | 「模型服务」原生 `select`（`id="setup-provider"`）：通义 Token 套餐（默认）/ 阿里云百炼 / 其他 OpenAI 兼容服务；存在可用别名（`useModelSelection().options` 里 `binding.available`）时多一项「使用已配置的模型」；切换预设 → 服务地址与模型名换成该预设的值；切到「使用已配置的模型」→ 模型名取第一个可用别名 | 已转写 | |
| 同上 | 同上 | 「模型名称」（`id="setup-model"`）：普通预设是输入框；「使用已配置的模型」时是可用别名的 `select` | 已转写 | |
| 同上 | 同上 | 「API Key」（`id="setup-api-key"`，`type="password"`，`autocomplete="off"`）：非「使用已配置的模型」时显示；「服务地址（Base URL）」（`id="setup-base-url"`，placeholder「https://example.com/v1」）：仅「其他 OpenAI 兼容服务」时显示 | 已转写 | |
| 同上 | 同上 | 「保存并开始对话」：保存中、模型名为空、或（非已配置模式下服务地址或 API Key 为空）时 `disabled`；保存中文案「配置中…」，所有输入 `disabled`，显示进度行（`role="status"`） | 已转写 | |
| 同上 | 同上 | 保存：`configureManagerModel(manager, { model, baseUrl?, apiKey? }, 进度回调)`（建 / 改 `onboarding-{manager}` 提供商与路由 → 改 Manager 模型 → 绑定 manager Consumer → 网关探测）；成功 → 清空 API Key，失效 `['manager-model-status', manager]`、`['agentteams-managers']`、`['agentteams-models']`、`['agentteams-ai-routes']` 四个查询，然后跳到 `returnTo`；失败 → `role="alert"` 红字显示 `error.message`（非 Error「配置失败，请重试。」），表单保持、输入保留 | 已转写 | 浏览器验证：自定义服务保存后发出 POST 提供商 / POST 路由 / PUT Manager / 绑定 / 探测五个写请求，跳到 `/agentteams/workbench/space`；回到模型页刷新后 `onboarding-default` 提供商与路由都在，绑定表出现新别名「可用」 |
| 同上 | 同上 | 「返回对话」：保存中 `disabled`；点击 → 跳到 `returnTo` | 已转写-有偏差 | 原版 `window.location.hash = returnTo`；这里 `setHash(returnTo)`（路由桥），落点相同。浏览器验证 |

### 保留的原版问题行为（模型页）

下面几条是照原版实际表现保留的，没有修。前三条的「原版实际表现」是按 Radix 与 react-query 源码推断的，没有把原版跑起来验证。

1. 提供商 / 路由 / Consumer 的删除确认框在点「删除」那一刻就关闭，不等请求结果。
2. 提供商 / 路由删除失败没有任何即时提示；错误文字要到下次打开删除确认框才出现。
3. 新建提供商后自动建路由的成功 / 失败 toast 不会弹（弹窗已卸载）；路由本身会建。
4. 提供商 / 路由 / 切换三个弹窗在保存进行中仍可用 Esc 或点遮罩关闭。
5. 「测试连通性」不看 HTTP 状态码，响应体直接当结果显示。
6. 限流规则只在页面内存里，刷新即丢，「导出配置」是唯一出口。

### 测试（模型页）

3 个文件 28 条。

| 测试文件 | 用例数 | 来源 |
| --- | --- | --- |
| `models-section.test.ts` | 13 | 迁移原版 `models-section.test.tsx` 全部 13 条（hooks 用假实现；Dialog / AlertDialog 用真实封装，原版是换成直通） |
| `manager-model-setup.test.ts` | 4 | 迁移原版 2 条（保存成功后回到来源对话并失效四个查询；验证失败时表单保持并报错）；新增 2 条（没有 `?manager=` 不渲染；没有 `returnTo` 时回到对话页） |
| `models-section.save.test.ts` | 11 | 新增。「保存后实际生效」7 条：真实 hooks + 有状态假服务端（只替换 `fetch`），覆盖编辑提供商、新建提供商、编辑路由授权 Consumer、切换路由提供商、新建后删除路由、删除提供商失败（钉住原版问题行为）、新建并删除 Consumer——每条都断言写请求发出、列表重新读取、页面与再次打开的表单显示新值。「权限门控」4 条：等级 1（降级视图 + 只读目录、无写入口、不请求管理接口）、等级 2 且目录 403、未登录且目录 404、等级 3（写入口齐全） |

## MCP 服务器页（`sections/mcps/`）

源目录 `ref/dashboard/src/components/dashboard/sections/mcps/`，目标目录 `apps/web-antdv-next/src/agentteams/components/dashboard/sections/mcps/`。

对外接口差异见文首。本页 `已转写-有偏差` 1 行（弹窗内「测试」的取值方式）。

### 功能点对照（MCP 页）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| `mcp-servers-section.tsx` | `mcp-servers-section.vue` | 列表数据：`useMcpServers()`，query key `['agentteams-mcps']`，`placeholderData: []`；**不轮询**（原版没有 `refetchInterval`） | 已转写 | 用例断言挂载后 `GET /api/agentteams/mcps/` 只发 1 次 |
| 同上 | 同上 | 「谁接了它」数据：`useMcpCatalog()`，挂载时请求一次 `GET /api/agentteams/mcp-catalog`，不轮询，保存 / 删除后不重取 | 已转写 | |
| 同上 | 同上 | 页首说明行「登记已接入的 MCP 地址」+ InfoTip（`label="MCP 登记说明"`，两段文案） | 已转写 | InfoTip 内 `block` span 的文案改成独占一行，首尾多出的空白在块级元素里不渲染 |
| 同上 | 同上 | 引导面板 `<McpOnboardingPanel />` 位于说明行之下 | 已转写 | |
| 同上 | 同上 | 「刷新」按钮：点击 → `refetch()`；`isRefetching` 为真时 `disabled` 且图标加 `animate-spin` | 已转写 | 无权限条件 |
| 同上 | 同上 | 「登记 MCP 地址」按钮：点击 → 清空 `editingServer`、打开弹窗（新建态）。**无 `userLevel` 判断**，只读 / 操作员同样可见可点 | 已转写 | 原版问题行为，保留 |
| 同上 | 同上 | 搜索框（placeholder「搜索 MCP 服务器...」）：按 `name` / `url` / `description` 不区分大小写包含过滤；空串不过滤 | 已转写 | |
| 同上 | 同上 | 空态一（目录为空）：标题「暂无 MCP 服务器配置」、说明「登记一条网关上的 MCP 地址，Worker 才能引用它」、动作按钮「登记 MCP 地址」→ 打开新建弹窗 | 已转写 | |
| 同上 | 同上 | 空态二（搜索无结果）：标题「没有匹配的 MCP 服务器」，无说明、无动作按钮 | 已转写 | |
| 同上 | 同上 | 列表项：图标块 `title="已在目录登记；网关接入、授权与可用性需在 Worker 编辑页验证"`；名称；`transport` 徽标；`type` 徽标（有值才显示）；URL（`title` 为完整 URL）；描述（有值才显示） | 已转写 | |
| 同上 | 同上 | 「已配置 Worker（未验证）：」行：`!catalog.off` 且该服务有接线 Worker 时显示；徽标文案 `名字` 或 `名字 · 团队`；目录接口 404（`off`）时整行隐藏 | 已转写 | |
| 同上 | 同上 | 行内「测试连接」按钮（`title="测试连接"`）：点击 → `agentteamsApi.testMcpServer({ url, transport, headers, timeout })`；进行中该行按钮 `disabled`、图标换成旋转的 `RefreshCw`；同一时刻只记一个 `testingServer` | 已转写 | 无权限条件 |
| 同上 | 同上 | 测试结果行：成功 → 绿色「连接成功: {message}」；失败 → 红色图标 +「连接失败: {message}」；请求抛错 → `error.message`，空串或非 Error →「测试失败」（接口 400 时消息取响应 `message`，否则「连通性测试失败」，由 `lib/agentteams-api` 决定） | 已转写 | 结果按服务名保留在页面内，不随刷新清除。原版问题行为，保留：非 SSE 的测试成功时服务端 `message` 自带「连接成功: 」，这一行实际显示「连接成功: 连接成功: …」（原版路由 `mcps/test/route.ts` 就是这样返回的） |
| 同上 | 同上 | 行内「编辑」按钮（`title="编辑"`）：点击 → 以该行数据打开编辑弹窗。**无 `userLevel` 判断** | 已转写 | 原版问题行为，保留 |
| 同上 | 同上 | 行内「删除」按钮（`title="删除"`）：点击 → 打开确认框。**无 `userLevel` 判断** | 已转写 | 原版问题行为，保留 |
| 同上 | 同上 | 弹窗挂载 key：`dialogOpen ? (editingServer?.name ?? 'new') : 'closed'`（每次打开重建表单） | 已转写 | |
| 同上 | 同上 | 弹窗关闭（`update:open(false)`）→ `dialogOpen=false`、清空 `editingServer` | 已转写 | |
| 同上 | 同上 | 弹窗 `success` → `refetch()` + 关闭弹窗 + 清空 `editingServer`；连同 hook 内对 `['agentteams-mcps']` 的失效，列表显示的是服务端返回的状态 | 已转写 | 用例用有状态假服务端验证：服务端改写了 URL，列表显示改写后的值 |
| 同上 | 同上 | 删除确认框：标题「确认删除」；正文「仅删除目录登记，不撤销网关授权，也不修改 Worker 配置。受影响 Worker：{名字用「、」连接}。 确定要删除 MCP 服务器"{name}"吗？此操作不可撤销。」（「。」后的空格是原版 JSX 换行留下的，保留）；没有接线 Worker 或目录不可用时名字位置显示「未查询到，请核对 Worker 配置」 | 已转写 | |
| 同上 | 同上 | 确认框「取消」→ 关闭，不发请求 | 已转写 | |
| 同上 | 同上 | 确认框「删除」→ `DELETE /api/agentteams/mcps/{name}/`，成功后 hook 失效 `['agentteams-mcps']`，列表重取，该行消失 | 已转写 | |
| 同上 | 同上 | 删除失败：没有 try/catch、没有 toast；确认框在点击时已关闭，列表不变，用户看不到任何提示 | 已转写 | 原版问题行为，保留。Vue 下这个 rejection 进 `app.config.errorHandler`，原版是未处理的 Promise rejection |
| `mcp-server-dialog.tsx` | `mcp-server-dialog.vue` | 标题：有 `server` →「编辑 MCP 服务器」，否则「添加 MCP 服务器」；标题旁 InfoTip（`label="MCP 目录配置说明"`，三段文案） | 已转写 | |
| 同上 | 同上 | 「服务器名称」：新建态可输入，placeholder `my-mcp-server`，标签带红色 `*`；编辑态 `disabled`，标签不带 `*` | 已转写 | |
| 同上 | 同上 | 名称校验：空 →「请输入服务器名称」；新建态不匹配 `^[A-Za-z0-9][A-Za-z0-9._-]*$` →「仅允许字母、数字、点、下划线、连字符」（编辑态只校验必填） | 已转写 | |
| 同上 | 同上 | 「服务器类型」下拉（placeholder「选择类型」）：`Streamable HTTP 代理` / `SSE 代理` / `REST to MCP`，对应值 `streamable-http-proxy` / `sse-proxy` / `rest-to-mcp`；可不选 | 已转写 | |
| 同上 | 同上 | 「超时 (ms)」数字输入，placeholder `5000`，无校验 | 已转写 | |
| 同上 | 同上 | 「服务端点 URL」：placeholder `https://example.com/mcp`；空 →「请输入服务端点 URL」；不匹配 `^https?:\/\/.+` →「须为有效的 HTTP(S) 地址」 | 已转写 | |
| 同上 | 同上 | 校验时机：点「保存」才首次校验；之后每次输入即时重校验；校验失败时聚焦第一个出错的输入框（先名称后 URL），不发请求 | 已转写 | react-hook-form 的 onSubmit 模式手写等价实现 |
| 同上 | 同上 | 「传输方式」下拉：`SSE` / `Streamable HTTP (推荐)`；默认 `sse`，编辑态取登记值；旁边 InfoTip（`label="传输方式说明"`） | 已转写 | |
| 同上 | 同上 | 「自定义请求头」：「添加」加一空行；每行「Header 名称」+「值」+「移除」；InfoTip（`label="自定义请求头说明"`）；编辑态按登记的 headers 预填 | 已转写 | |
| 同上 | 同上 | 请求头行的两个原版怪癖：先填值后填名称，值丢失；两行同名共用一个值 | 已转写 | 原版问题行为，保留，有用例钉住 |
| 同上 | 同上 | 「描述（可选）」文本域，placeholder「MCP 服务器用途描述...」，2 行 | 已转写 | |
| 同上 | 同上 | URL 旁「测试」按钮：URL 不以 `http` 开头 → 不发请求，显示「请输入有效的 HTTP(S) URL 后再测试」；否则 `POST /api/agentteams/mcps/test/`，带 `url`、`transport`、`timeout`（表单值为有限正数则用它，否则 8000）、`headers`（去空名后非空才带） | 已转写-有偏差 | 原版用 `document.getElementById('url' / 'timeout')` 读 DOM，现读表单状态；两者的值始终一致，结果无差别 |
| 同上 | 同上 | 「测试」进行中：按钮 `disabled`，图标换成旋转的 `Loader2` | 已转写 | |
| 同上 | 同上 | 测试结果条：成功绿底、失败红底；显示 `message`；`latencyMs` 非空时追加「({n}ms)」；请求抛错 → `error.message`，非 Error →「测试请求失败」；再次点「测试」先清空上次结果 | 已转写 | |
| 同上 | 同上 | 「保存」（新建）：`POST /api/agentteams/mcps/`，body `{ name, url, transport, type, timeout, description, headers }`；未填的可选项为 `type: ''`、`timeout: NaN`（序列化成 `null`）、`description: ''`；没有请求头行时 `headers` 不出现 | 已转写 | 空可选项的取值是 react-hook-form 的行为，原样保留 |
| 同上 | 同上 | 「保存」（编辑）：`PUT /api/agentteams/mcps/{name}/`，body `{ url, transport, type, timeout, headers, description }` | 已转写 | |
| 同上 | 同上 | 编辑时把请求头行全部移除再保存：请求里没有 `headers` 键，服务端按「未传则沿用旧值」合并，**旧 headers 保留，界面上清不掉** | 已转写 | 原版问题行为，保留。原版路由 `mcps/[name]/route.ts` 与模拟服务行为一致 |
| 同上 | 同上 | 保存中：按钮 `disabled`，文案「保存中...」 | 已转写 | |
| 同上 | 同上 | 保存成功：hook 失效 `['agentteams-mcps']` → 触发 `success` → 重置表单并 `update:open(false)` | 已转写 | 没有成功 toast（原版也没有） |
| 同上 | 同上 | 保存失败（含 403）：没有 try/catch、没有 toast、没有表单内错误；弹窗保持打开，按钮恢复「保存」 | 已转写 | 原版问题行为，保留。Vue 下 rejection 进 `app.config.errorHandler` |
| 同上 | 同上 | 「取消」/ 右上角关闭 / 遮罩 / Esc：重置全部字段、校验错误、请求头行、测试结果，并 `update:open(false)` | 已转写 | |
| 同上 | 同上 | `DialogContent` 类 `sm:max-w-lg max-w-[95vw] overflow-hidden`；表单区 `max-h-[70vh] overflow-y-auto pr-1` | 已转写 | |
| `mcp-selector.tsx` | `mcp-selector.vue` + `mcp-selector.ts` | 顶部 InfoTip（`label="MCP 分配与授权说明"`，三段文案） | 已转写 | |
| 同上 | 同上 | `value` 为空 → 显示「暂未选择 MCP 服务器」；非空 → 每项一个 chip（名称 + 移除按钮） | 已转写 | |
| 同上 | 同上 | chip 的移除按钮（`type="button"`）：点击 → `update:value(去掉该项后的 value)` | 已转写 | |
| 同上 | 同上 | 触发按钮：`value` 为空 →「选择 MCP 服务器...」，否则「{n} 个 MCP 服务器已选择...」；点击打开弹窗 | 已转写 | |
| 同上 | 同上 | 打开弹窗时：草稿置为当前 `value`；若 `value` 为空且有 `defaultSelectedNames`，草稿预置目录中同名的条目（未知名字忽略）；搜索词清空 | 已转写 | 预置的是目录原始对象，见文首「对外接口差异」里 `McpSelector` 一行 |
| 同上 | 同上 | 弹窗内搜索（placeholder「搜索 MCP 服务器...」）：按名称 / URL 不区分大小写包含过滤；已在 `value` 里的条目不出现在候选中 | 已转写 | |
| 同上 | 同上 | 候选为空：有搜索词 →「没有匹配的 MCP 服务器」；无搜索词 →「暂无已登记的 MCP 地址，请先到资产中心 → 工具登记」 | 已转写 | |
| 同上 | 同上 | 候选项：图标块 `title="仅表示已登记地址；可用性与授权需在 Worker 编辑页验证"`、名称、`transport` 徽标、URL（`title` 为完整 URL）；点击切换勾选，勾选态加 `bg-primary/5 border border-primary/20` 和对勾 | 已转写 | |
| 同上 | 同上 | 勾选时写入草稿的是三字段投影 `{ name, url, transport }`，其中 `streaminghttp` → `http`，其余原样；不带 `headers` | 已转写 | |
| 同上 | 同上 | 草稿非空时底部显示「已选择 ({n}):」和各项名称徽标 | 已转写 | |
| 同上 | 同上 | 「确定 ({n} 个)」→ `update:value(草稿)` 并关闭；「取消」→ 关闭，不回传 | 已转写 | |
| 同上 | 同上 | `DialogContent` 类 `w-full min-w-0 max-w-[95vw] overflow-y-auto sm:max-w-md` | 已转写 | |
| `mcp-onboarding-panel.tsx` | `mcp-onboarding-panel.vue` | 默认收起；标题按钮「接入与授权流程（登记 ≠ 可用）」带 `aria-expanded`，点击展开 / 收起，箭头图标随之切换 | 已转写 | 按钮没有 `type` 属性，与原版一致 |
| 同上 | 同上 | 展开内容：四步有序列表（网关接入 / Consumer 授权 / 登记地址 / 调用验证，含两处行内 `code`）+ 末段「四态相互独立…不能替代第 4 步。」 | 已转写 | 逐字比对有用例。`<ol>` 前加了 `<!-- prettier-ignore -->`（行内标签紧贴中文标点，oxfmt 与 eslint 互相改写；仓库里 `sidebar.vue`、`settings/backend-tab.vue` 同样处理） |

权限门控汇总：原版 MCP 页的四个文件都不读 `userLevel`，没有任何按钮按等级隐藏或禁用；转写后同样没有。只读（1）与操作员（2）点「保存」「删除」后由服务端返回 403，界面无提示（见上表「保存失败」「删除失败」两行）。「测试连接」不受等级限制。

### 保留的原版问题行为（MCP 页）

1. 整页没有前端等级门控，只读 / 可操作账号能点开所有写操作，结果由服务端 403 决定。
2. 保存失败（含 403）没有任何提示，弹窗停在原处；删除失败没有任何提示，确认框照常关闭。
3. 请求头行：先填值后填名称，值丢失；两行同名共用一个值。
4. 编辑时把请求头行全部移除再保存，服务端的旧 headers 清不掉。
5. 行内「测试连接」成功时显示「连接成功: 连接成功: …」（前缀重复）。
6. 「谁接了它」目录只在挂载时读一次，保存 / 删除后不重取。
7. `McpSelector` 默认预选后不改动直接确定，回传的是目录原始对象而不是三字段投影。

### 测试（MCP 页）

全部在 `sections/mcps/` 下，5 个文件 65 条，全部通过。

| 测试文件 | 用例数 | 来源 |
| --- | --- | --- |
| `mcp-onboarding-panel.test.ts` | 2 | 迁移 1（默认收起、展开后四步与四态文案）；新增 1（正文逐字比对、再次收起） |
| `mcp-selector.test.ts` | 4 | 迁移 4（与原版一样把 Dialog 换成直通） |
| `mcp-selector.dialog.test.ts` | 9 | 新增 9（真实 Dialog + 真实 `useMcpServers`，只替换 `fetch`）：占位与候选渲染、勾选确认回传投影、chip 移除、取消不回传且重开重置、搜索与两种空文案、空目录、默认预选回传原始对象、取消再勾选回传投影、`value` 非空不叠加默认 |
| `mcp-server-dialog.test.ts` | 23 | 迁移 4（字段控件形态）；新增 19：四条校验文案与触发时机、空可选项的请求体、请求头行增删与两个怪癖、保存失败不关窗无提示、保存中文案、取消 / 关闭重置、表单内「测试」的各分支、编辑态预填与更新请求体、清空超时 / 请求头后的请求体、更新失败 |
| `mcp-servers-section.test.ts` | 27 | 迁移 1（编辑并保存；断言改为实际发出的 PUT 请求）；新增 26：列表渲染与只请求一次、接线 Worker 行与 404 隐藏、搜索与两种空态、刷新的禁用与旋转、新建 / 编辑 / 删除后列表重取并显示服务端返回值、保存中文案、重开编辑显示服务端值、编辑清空请求头后服务端仍保留旧值、删除确认两种文案、行内测试连接各分支；`userLevel` 1 与 2 各 5 条（按钮全部可见可用、新建 / 编辑 / 删除收到 403 后的界面状态、测试连接不受限） |

新增用例里「保存后实际生效」一组用的是真实 hooks 加一个有状态的假服务端（拦 `fetch`，按原版路由的语义实现增删改查、PUT 合并和 403 响应体），不是对 `mutateAsync` 的桩。

## 技能页（`sections/skills/` + `sections/resource-center-section`）

源：`ref/dashboard/src/components/dashboard/sections/skills/` 与 `ref/dashboard/src/components/dashboard/sections/resource-center-section.tsx`。
目标：`apps/web-antdv-next/src/agentteams/components/dashboard/sections/skills/` 与 `apps/web-antdv-next/src/agentteams/components/dashboard/sections/resource-center-section.vue`。
下表里的文件名都省略这两个目录前缀。

对外接口差异见文首。本页 `已转写-有偏差` 共 5 行，原因只有两类，见本节末尾「偏差汇总（技能页）」。

### 通用说明（技能页）

- 这一页**没有任何前端等级门控**：原版没有读 `userLevel`，转写后也没有加。只读（1）/ 可操作（2）/ 管理员（3）看到的按钮与可用状态完全相同，拒绝全部由服务端 403 给出。
- 文案、Tailwind 类名、`title`、`accept`、`placeholder` 逐字与源一致（类名顺序可能被 lint 调整）。装饰性图标按 B3 约定显式补了 `aria-hidden="true"`（`lucide-react` 默认自带）。
- 模板里跨行的文字节点首尾可能多出一个空白（B3 约定）。本目录逐处核对过：除下面两处外，多出的空白都落在块级元素或 flex 子项的首尾，不渲染。两处会渲染成可见空格的已按原版去掉：分发弹窗 Worker 行的 `(运行时)` 用 `v-text` 输出；技能选择弹窗「已选择 (N):」与「全部取消」按钮之间用 `<!-- prettier-ignore -->` 保持紧贴。
- 请求全部走现成的 hooks 或 `agentteamsApi`（内部是 `atFetch`），本目录没有直接调用 `fetch`。

### 功能点对照（技能页）

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| `resource-center-section.tsx` | `resource-center-section.vue` | 页头：标题「技能」、说明「浏览、管理和分配团队可用的技能」 | 已转写 | 页面入口，默认导出 |
| 同上 | 同上 | MCP 数据：`useMcpServers()`，key `['agentteams-mcps']`，挂载请求一次，**不轮询**；结果作为 `mcpServers` 传给 `SkillCenter` | 已转写 | |
| 同上 | 同上 | 页头「刷新」按钮：点击 → 只调 `refetchMcpServers()`；MCP 查询 `isRefetching` 时禁用且图标旋转。**不会**重新读取技能列表 | 已转写 | 原版问题行为，保留 |
| 同上 | 同上 | `SkillCenter` 发 `refresh` → 同一个 `handleRefresh`（重新读取 MCP 列表） | 已转写 | |
| `skills/index.ts` | `skills/index.ts` | 目录出口：`NacosConfigDialog`、`SkillCenter`、`SkillSelector`、`SkillUploadDialog` | 已转写-有偏差 | `export *` → 具名再导出默认导出，见「对外接口差异」 |
| `skills/skill-center.tsx` | `skills/skill-center.vue` | 技能列表数据：`useSkills(search \|\| undefined, 来源为「全部」时 null 否则来源, page, 20)` → `GET /skills?[search=…&][source=…&]page=N&pageSize=20`；key `['agentteams-skills', 查询串]`；**不轮询** | 已转写 | 首屏请求 `page=1&pageSize=20` |
| 同上 | 同上 | 挂载即发生的其他请求：两个常驻子弹窗在关闭状态下也调 hook —— `NacosConfigDialog` 的 `useNacosConfig()`（读一次，不轮询）、`SkillDistributeToWorkerDialog` 的 `useWorkers()`（**每 15 秒轮询**，`retry: 1`） | 已转写 | 原版同样常驻渲染。15 秒间隔来自 hook，本目录没有用假时钟单独验证 |
| 同上 | 同上 | 工具栏「刷新」：点击 → 技能列表 `refetch()` 并发 `refresh`（外层随之重新读取 MCP）；技能查询 `isRefetching` 时禁用且图标旋转 | 已转写 | |
| 同上 | 同上 | 工具栏「配置 Nacos」：无条件可点 → 打开 Nacos 配置弹窗 | 已转写 | |
| 同上 | 同上 | 「上传技能」：无条件可点 → 打开上传弹窗 | 已转写 | |
| 同上 | 同上 | 搜索框（占位「搜索技能...」）：输入 → 更新关键字并回到第 1 页；技能由服务端搜索；MCP 行在本地按名称 / 地址（不分大小写，包含）过滤 | 已转写 | |
| 同上 | 同上 | 来源下拉（全部 / 内置 / 自定义 / Nacos）：切换 → 带 `source=` 重新请求并回到第 1 页，同时本地再按来源过滤一遍；MCP 行不受来源筛选影响 | 已转写 | |
| 同上 | 同上 | 读取失败：红色错误框「获取技能列表失败」+ `error.message`（没有时「无法连接后端服务，请检查 API 状态」）；此时表格（含 MCP 行）、空态、分页都不显示 | 已转写 | 实际文案形如 `API Error 502: {"error":"controller down"}` |
| 同上 | 同上 | 空态（未出错且技能行、MCP 行都为空）：当前结果没有技能且没有登记 MCP → 「暂无技能」+ 说明「技能可以从本地包上传，也可以下发给 Worker」+「上传技能」按钮（点了打开上传弹窗）；否则「没有匹配的技能」，无说明无按钮 | 已转写 | 判断用的是当前查询结果：没有登记 MCP 时搜不到东西也显示「暂无技能」（原版行为） |
| 同上 | 同上 | 表格列：技能名称 / 描述 / 来源 / 文件数 / 操作。来源徽标：Nacos → 描边徽标，文字为别名（没有别名显示「Nacos」），`title` 为别名；内置 → 描边「内置」；其余 → 「自定义」 | 已转写 | |
| 同上 | 同上 | 行操作：「分发」（`title="分发到 Worker"`）与「详情」每条技能都有；「编辑」「删除」只在 `source === 'custom'` 时渲染。不看 `userLevel` | 已转写 | 除「分发」外的图标按钮原版没有 `title` / `aria-label`，保持 |
| 同上 | 同上 | MCP 行：排在技能行之后；名称、地址（`title` 为地址）、徽标「MCP」、文件数「—」、操作列显示 `transport` 文字，没有按钮；翻页时每一页都带着 | 已转写 | |
| 同上 | 同上 | 分页：未出错且 `total > 20` 才显示；「共 N 项，第 p/t 页」；「上一页」在 `page <= 1` 时禁用；「下一页」在 `page >= 总页数` 时禁用；总页数 `max(1, ceil(total / 20))` | 已转写 | |
| 同上 | 同上 | 上传成功（`@success`）：返回的技能 `source === 'custom'` 才 `refetch()`；无论如何关闭上传弹窗 | 已转写 | hook 本身也会使 `['agentteams-skills']` 失效，所以列表总会刷新 |
| 同上 | 同上 | 编辑：点「编辑」→ 打开编辑弹窗（`:key` 为技能名）；弹窗发 `update:open(false)` → 清掉当前编辑项；发 `success` → 走工具栏刷新同一条路径（技能列表重新读取 + 发 `refresh`） | 已转写 | |
| 同上 | 同上 | 详情：点「详情」→ 打开详情弹窗；关闭 → 清掉。分发：点「分发」→ 打开分发弹窗，`skillName` 为该技能名（没有选中时传 `''`） | 已转写 | |
| 同上 | 同上 | 删除确认框：标题「确认删除」；正文 `确定要删除技能"<名称>"吗？此操作不可撤销。` + 「注意：已使用此技能的 Worker 可能受影响。」；「取消」→ 关闭不发请求；「删除」→ `DELETE /skills/<名称>`，成功后关闭，hook 使 `['agentteams-skills']` 失效，该行消失 | 已转写 | |
| 同上 | 同上 | 删除被服务端拒绝：确认框照常关闭，界面没有任何提示，行还在；错误只作为未处理的拒绝抛出 | 已转写-有偏差 | 原版问题行为，保留。偏差见「偏差汇总（技能页）」的偏差 1 |
| `skills/skill-upload-dialog.tsx` | `skills/skill-upload-dialog.vue` | 标题「上传技能包」；标签「技能包 (ZIP) *」；文件框 `accept=".zip"`；未选文件显示「拖拽 ZIP 文件到此处，或点击选择」「须包含 SKILL.md（含 name / description 字段）」 | 已转写 | 除 `accept` 与解析外没有前端的大小 / 类型校验（原版如此） |
| 同上 | 同上 | 选文件 / 拖放文件：记下文件并清掉预览（解析错误不清）；拖入时边框高亮（`border-primary bg-primary/5`），拖出 / 放下后恢复 | 已转写 | |
| 同上 | 同上 | 已选文件：显示文件名与 `(size / 1024).toFixed(1) KB`；「解析预览」按钮，解析中禁用且只显示转圈 | 已转写 | |
| 同上 | 同上 | 解析预览：读文件字节 → 动态加载 `@/lib/skill-package` 的 `parseSkillPackage`；成功显示「技能名称」「描述」两行；失败显示红框（原因取异常消息，不是 Error 时「技能包格式无效」）并清掉预览 | 已转写 | |
| 同上 | 同上 | 「上传」按钮：有文件、有预览、不在上传中才可点；上传中显示转圈 +「上传中...」；点击 → `POST /skills`（表单带 `file`，不带 `overwrite`） | 已转写 | |
| 同上 | 同上 | 上传结果：服务端 409 且带 `conflict` → 弹出冲突确认并发 `conflict(已存在的技能)`；否则发 `success(技能)`。上传失败：异常被吞掉，红框显示 `error.message`（没有时「上传失败」），不发事件 | 已转写 | 成功（含冲突）后 hook 使 `['agentteams-skills']` 失效 |
| 同上 | 同上 | 冲突确认框：标题「技能已存在」；正文 `技能 <名称> 已存在[（版本 X）]。` + 「上传新版本将覆盖已有技能的所有文件。是否继续？」；「取消」→ 只关确认框，上传弹窗与已选文件保留；「覆盖上传」→ 关确认框并带 `overwrite=true` 重传 | 已转写 | |
| 同上 | 同上 | 「取消」/ 右上角关闭 / 点遮罩：清掉文件、预览、解析错误、冲突状态并发 `update:open(false)` | 已转写 | 成功后不走这条路径，见「对外接口差异」 |
| `skills/skill-edit-dialog.tsx` | `skills/skill-edit-dialog.vue` | 标题「编辑技能」；「技能名称」只读（禁用输入框）；「描述」（占位「输入技能描述...」）与「版本」（占位「例如: 1.0.0」）带出当前值 | 已转写 | 初值只取一次，见「对外接口差异」 |
| 同上 | 同上 | 「保存」：`skill` 为空 → 什么都不做。只提交改动过的字段：描述变了 → `description`（清空则提交空字符串）；版本变了 → `version`（清空则该字段为 `undefined`） | 已转写 | 原版问题行为，保留：只清空版本时照样发一次 `PUT /skills/<名称>`，请求体是 `{}`，服务端的版本不会被清掉 |
| 同上 | 同上 | 什么都没改 → 不发请求，直接发 `update:open(false)` 与 `success`。有改动 → `PUT /skills/<名称>`；成功后发 `update:open(false)` 再发 `success`，hook 使 `['agentteams-skills']` 失效 | 已转写 | |
| 同上 | 同上 | 保存中：「保存」禁用并显示转圈。失败：弹窗内红字显示异常消息（不是 Error 时「保存失败」），弹窗不关、不发事件；再次点保存先清掉旧错误 | 已转写 | 实际文案形如 `更新技能失败: 403 {…}` |
| 同上 | 同上 | 「取消」/ 关闭 → 只发 `update:open(false)` | 已转写 | |
| `skills/skill-detail-dialog.tsx` | `skills/skill-detail-dialog.vue` | `skill` 为空不渲染。标题为技能名（等宽）；依次显示：描述（空则「无」）、来源（自定义 / 内置 / `Nacos (<别名>)`，没有别名 `Nacos (—)`）、版本（空则「—」）、文件数、创建时间（`toLocaleString('zh-CN')`）；「关闭」→ `update:open(false)` | 已转写 | |
| `skills/skill-selector.tsx` | `skills/skill-selector.vue` | 数据：`useSkills(search \|\| undefined, 筛选为「全部」时 null 否则筛选)` → `GET /skills?[search=…&][source=…&]page=1&pageSize=200`；组件一挂载就请求（弹窗没开也请求），不轮询 | 已转写 | |
| 同上 | 同上 | 弹窗外：已选标签（只显示当前查询结果里有的已选项），点标签上的 X → 移除该项；没有已选且传了 `placeholder` → 显示占位文字；触发按钮文字：没有已选「选择技能...」，否则「N 个技能已选择，点击查看更多...」（N 为 `value.length`） | 已转写 | 已选的名字不在当前结果里时：计数算它但没有标签（原版行为） |
| 同上 | 同上 | 弹窗：标题「选择技能」；搜索框（占位「搜索技能...」）与来源下拉（全部 / 自定义 / Nacos）改变即重新请求；可选列表只列未选的技能，每行名称、描述、来源徽标（Nacos →「Nacos」，其余包括内置 →「自定义」）；点一行 → 发 `update:value`（追加在末尾） | 已转写 | 内置技能显示「自定义」是原版行为。行按钮原版没写 `type`，保持（带行级 eslint 豁免与原因） |
| 同上 | 同上 | 列表区的三种提示：读取失败「加载失败: <原因>」；服务端一条都没有「暂无可用技能」；有但都已选「没有匹配的技能」 | 已转写 | 「加载中...」分支照搬，但 hook 带占位数据，这个分支在原版与转写版里都走不到 |
| 同上 | 同上 | 已选区（有已选且在当前结果里才显示）：「已选择 (N):」+「全部取消」（→ `update:value([])`）；点已选标签 → 移除该项 | 已转写 | |
| 同上 | 同上 | 底部「取消」与「确定（N 个）」：都只是关弹窗，不发事件、不撤销选择、不清搜索词；右上角关闭 / 点遮罩：关弹窗并清掉搜索词与来源筛选 | 已转写 | 两种关闭方式不一致是原版行为，保留 |
| `skills/skill-distribute-dialog.tsx` | `skills/skill-distribute-dialog.vue` | 标题「向 Worker 分发技能包」；「选择 Worker *」下拉：`-- 选择 Worker --` + `useWorkers()` 的 Worker 名（15 秒轮询）；「技能包 (ZIP) *」文件区（`accept=".zip"`、可拖放、提示文案同上传弹窗；选中后显示文件名与大小） | 已转写 | 原版与转写版都没有地方引用这个组件 |
| 同上 | 同上 | 选中 Worker 后读取该 Worker 已有技能：`useWorkerSkills(worker)` → `GET /workers/<名称>/skills?runtime=<运行时>`；有技能才显示「该 Worker 已有技能」与徽标 | 已转写 | |
| 同上 | 同上 | 「分发技能」：选了 Worker、选了文件、不在上传中才可点；上传中显示转圈 +「上传中...」；点击 → `useUploadWorkerSkill`：`POST /workers/<名称>/skills?restart=false` → 读最新 Worker → `spec.skills` 里没有才 `PUT /workers/<名称>` 合并写回 → `POST /workers/<名称>/restart` | 已转写 | 成功后 hook 使 `['agentteams-worker-skills', <名称>]` 与 `['agentteams-workers']` 失效，已有技能随之刷新；弹窗不自动关闭 |
| 同上 | 同上 | 结果框三种：全部成功 → 绿框（技能名 / 描述 / 说明）；文件与 spec 都写好但重启未确认 → 黄框「技能已就位，但 Worker 重启未确认」「<技能名> · 文件与 spec.skills 已写入」+ 原因（没有时「稍后会自动 reload，或手动触发 ensure-ready。」）；spec 写入失败 → 黄框「技能文件已上传，但声明式分配更新失败」「<技能名> · N 个文件」+ 原因（没有时「请稍后重试，或手动刷新 Worker 详情。」） | 已转写 | 绿框第三行显示的是上传那一步返回的说明，不是重启的说明（hook 行为） |
| 同上 | 同上 | 上传失败：红框显示 `error.message`（没有时「上传失败」），同时抛出未处理的拒绝 | 已转写-有偏差 | 原版问题行为（`handleUpload` 没有 catch），保留。偏差见「偏差汇总（技能页）」的偏差 1 |
| 同上 | 同上 | 「取消」/ 关闭：清掉已选 Worker 与文件并发 `update:dialogOpen(false)` | 已转写 | |
| `skills/skill-distribute-to-worker-dialog.tsx` | `skills/skill-distribute-to-worker-dialog.vue`、`…-step-item.vue`、`….ts` | 标题「分发技能到 Worker」；「技能」块显示 `skillName`；「目标 Worker * (N 个已选)」；Worker 列表来自 `useWorkers()`，每行 `名称(运行时)`，点一下选中（底色 + 对勾）、再点取消；没有 Worker 显示「暂无可用的 Worker」 | 已转写 | 拆成三个文件 |
| 同上 | 同上 | 主按钮：文字 `分发到 N 个 Worker`（N 为 0 时留空）；没有选中或进行中禁用；进行中显示转圈 +「下载中...」/「上传中...」/「重启中...」 | 已转写 | |
| 同上 | 同上 | 第 1 步 下载：先 `GET /skills/<名称>/download`，失败再试 Nacos 下载端点；两者都失败 → 红框显示后者的原因（不是 Error 时「下载技能失败」），回到可重试状态，不写任何东西 | 已转写 | |
| 同上 | 同上 | 第 2 步 逐个上传：`POST /workers/<名称>/skills?restart=false`，带上该 Worker 在列表里的运行时；成功后**重新读取**该 Worker 的 `spec.skills`，已包含则不写，否则追加后 `PUT /workers/<名称>`；状态依次为 等待 → 上传中 → 已上传 | 已转写 | 保留了原版关于「为什么要重新读取」的三段注释 |
| 同上 | 同上 | 上传失败 → 该 Worker 记「失败」，说明为异常消息（不是 Error 时「上传失败」），继续下一个；spec 读取 / 写入失败 → 记「部分失败」，说明 `文件已上传，但 spec.skills 更新失败: <原因>`，不参与重启，继续下一个 | 已转写 | |
| 同上 | 同上 | 第 3 步 重启：只重启「文件与 spec 都就位」的 Worker，`POST /workers/<名称>/restart`；成功记「完成」（说明取返回的 `note`，没有时「已重启」）；失败记「失败」，说明 `文件与 spec.skills 已就绪，但重启失败: <原因>` | 已转写 | |
| 同上 | 同上 | 进行中：Worker 列表换成逐个 Worker 的状态徽标（等待 / 上传中 / 已上传 / 重启中 / 完成 / 部分失败 / 失败，配色同原版），下方显示三步进度（下载技能包 / 上传到 N 个 Worker / 重启 Worker：未到灰圈、进行中转圈加粗、已过绿勾） | 已转写 | |
| 同上 | 同上 | 结束：绿框 `技能 "<名称>" 已分发到 N 个 Worker[，M 个失败][，K 个部分失败]`；有失败 / 部分失败时逐条列出（部分失败在前，黄色；失败在后，红色），每条带 Worker 名与说明；按钮变成「关闭」与「完成」 | 已转写 | 全部失败时绿框照样显示「已分发到 0 个 Worker，…」（原版行为） |
| 同上 | 同上 | 「取消」/「关闭」/「完成」/ 右上角关闭：清掉选择、步骤、错误、结果并发 `update:open(false)` | 已转写 | 原版问题行为，保留：进行中关闭不会中止已经开始的请求；分发结束后不使任何查询失效 |
| 同上 | 同上 | 上传返回的技能名为空：不读取也不更新 spec，不重启，该 Worker 停在「上传中」状态，结束时不计入完成 / 失败 | 已转写 | 原版问题行为，保留 |
| `skills/nacos-config-dialog.tsx` | `skills/nacos-config-dialog.vue`、`skills/nacos-config-dialog-content.vue` | 配置数据：`useNacosConfig()`，key `['agentteams-nacos-config']`，不轮询。弹窗打开时才渲染表单；表单以「地址 / 命名空间 / 别名 / 协议 / 路径前缀 / 模式 / 用户名 / 密码」拼成的 key 重建：这八项里任何一项在服务端变了，表单按新值重来；没变则保留未保存的输入 | 已转写 | 拆成两个文件 |
| 同上 | 同上 | 标题「Nacos 注册中心配置」。字段与初值：注册中心 URL *（空）、显示别名（空）、协议（HTTP / HTTPS，默认 HTTP）、模式（服务发现 (Nacos 2.x) / Skill 注册中心 (Nacos 3.2+)，默认服务发现）、API 路径前缀（默认 `/nacos`，**只在模式为服务发现时显示**）、命名空间（默认 `public`）、用户名（可选）、密码（可选，密码框）；各字段说明与占位文字照原版 | 已转写 | 密码框带出的是服务端返回的打码值 |
| 同上 | 同上 | 「保存」：URL 为空或保存中禁用；保存中显示「保存中...」；点击 → `PUT /skills/nacos/config`，提交全部字段，别名 / 用户名 / 密码为空时不带；模式切到 Skill 注册中心后路径前缀仍按原值提交。成功后 hook 使 `['agentteams-nacos-config']` 失效；**弹窗不关** | 已转写 | 没有前端的 URL 格式校验，格式不对由服务端 400 给出（原版如此） |
| 同上 | 同上 | 保存失败：红框显示 `error.message`（没有时「保存失败」），同时抛出未处理的拒绝 | 已转写-有偏差 | 原版问题行为（`handleSave` 没有 catch），保留。偏差见「偏差汇总（技能页）」的偏差 1。实际文案形如 `更新 Nacos 配置失败: 400 {…}` |
| 同上 | 同上 | 「同步」：服务端没有配置或同步中禁用；同步中图标旋转；点击 → `POST /skills/nacos/sync`；成功后 hook 使 `['agentteams-nacos-config']` 与 `['agentteams-skills']` 失效（列表多出同步来的技能，同步时间更新） | 已转写 | |
| 同上 | 同上 | 同步失败：界面没有任何提示，只抛出未处理的拒绝 | 已转写-有偏差 | 原版问题行为（没有 catch，也没有读同步的错误状态），保留。偏差见「偏差汇总（技能页）」的偏差 1 |
| 同上 | 同上 | 上次同步状态：有 `lastSyncStatus` 才显示徽标（成功「上次同步成功」/ 否则「上次同步失败」）与时间（`toLocaleString('zh-CN')`）；有 `lastSyncError` 时单独一个红框，保留换行 | 已转写 | |
| 同上 | 同上 | 「取消」/ 关闭 → 只发 `update:open(false)` | 已转写 | |
| `skills/skill-center.test.tsx` | `skills/skill-center.test.ts` | 1 条用例逐条迁移 | 已转写 | |
| `skills/nacos-config-dialog.test.tsx` | `skills/nacos-config-dialog.test.ts` | 1 条用例逐条迁移，另补 9 条 | 已转写 | |
| `skills/skill-upload-dialog.test.tsx` | `skills/skill-upload-dialog.test.ts` | 5 条用例逐条迁移，另补 10 条 | 已转写 | 迁移的「enables upload button…」原版只等到按钮出现，这里补了一句按钮可用的断言 |
| `skills/skill-distribute-dialog.test.tsx` | `skills/skill-distribute-dialog.test.ts` | 7 条用例逐条迁移 | 已转写 | 新增用例放在 `skill-distribute-dialog.effects.test.ts` |
| `skills/skill-distribute-to-worker-dialog.test.tsx` | `skills/skill-distribute-to-worker-dialog.test.ts` | 6 条用例逐条迁移，另补 8 条 | 已转写 | |

### 测试（技能页）

共 10 个测试文件、131 条用例（迁移 20 条，新增 111 条），全部通过。

| 测试文件 | 用例数 | 来源 | 覆盖 |
| --- | --- | --- | --- |
| `skills/skill-center.test.ts` | 1 | 迁移 1 | 打开编辑带出字段、取消后丢弃改动 |
| `skills/nacos-config-dialog.test.ts` | 10 | 迁移 1 + 新增 9 | 默认值、保存提交的字段、模式切换、保存中 / 失败、同步、上次同步状态、取消、表单按 key 重建 |
| `skills/skill-upload-dialog.test.ts` | 15 | 迁移 5 + 新增 10 | 选文件 / 拖放、解析成功与失败、上传参数、冲突确认两个分支、上传失败、取消 |
| `skills/skill-distribute-dialog.test.ts` | 7 | 迁移 7 | 标题、关闭不渲染、下拉、占位、两种禁用、取消按钮 |
| `skills/skill-distribute-dialog.effects.test.ts` | 10 | 新增 10 | 真实 hooks + 假服务端：已有技能读取与刷新、成功 / 幂等 / 上传中、三种半成功与失败提示、等级 1 / 2 被 403、取消 |
| `skills/skill-distribute-to-worker-dialog.test.ts` | 14 | 迁移 6 + 新增 8 | 逐 Worker 合并 spec、幂等、部分失败、上传失败、下载回退、进行中的状态与进度、重启失败、空技能名、完成后清理 |
| `skills/skill-edit-dialog.test.ts` | 15 | 新增 15 | 真实 `useUpdateSkill` + 假服务端：只提交改动字段、清空描述 / 版本、无改动、保存中、等级 1 / 2 被 403、Nacos 技能被拒、初值只取一次 |
| `skills/skill-detail-dialog.test.ts` | 7 | 新增 7 | 各字段与兜底文案、三种来源、关闭 |
| `skills/skill-selector.test.ts` | 15 | 新增 15 | 真实 `useSkills` + 假服务端：占位与触发文字、选择 / 移除 / 全部取消、搜索与来源筛选的请求参数、两种空提示、读取失败、两种关闭方式的差别、等级 1 / 2 无门控 |
| `resource-center-section.test.ts` | 37 | 新增 37 | 整页，真实 hooks + 真实接口层 + 有状态假服务端：列表 10、上传 6、编辑 3、删除 4、Nacos 配置 5、详情与分发 5、等级门控 4 |

两个验收重点落在哪些用例上：

- **保存后实际生效**（写请求发出去 → 假服务端状态改变 → 查询失效重新读取 → 界面显示服务端的新值）：`resource-center-section.test.ts` 的上传（新行出现、覆盖后描述与文件数更新）、编辑（列表与详情显示新值）、删除（行消失）、Nacos 保存（重新打开显示新值、同步状态被清）、Nacos 同步（列表多出技能、同步时间更新）、分发（服务端 Worker 的 `spec.skills` 与文件、重启记录都变了）；`skill-distribute-dialog.effects.test.ts` 的已有技能刷新；`skill-edit-dialog.test.ts` 逐字段核对服务端状态。
- **只读（1）/ 可操作（2）下的门控**：`resource-center-section.test.ts`「等级门控」一组断言三种等级下整页与 Nacos 弹窗的按钮、输入框可用状态完全相同，以及只读账号上传 / 保存 Nacos / 分发被 403 后界面的表现与服务端无变化；编辑、删除、同步、分发弹窗各有等级 1 或 2 被拒的用例。

假服务端（`skills/skills-test-server.ts`）的返回值与状态码照模拟服务 `http://127.0.0.1:18831` 上用 admin / operator / viewer 三个账号 curl 实测的结果写。

### 偏差汇总（技能页）

- **偏差 1（4 行）：未处理的拒绝走的通道不同。** 原版有四处事件处理函数没有 catch（删除技能、保存 Nacos 配置、Nacos 同步、`SkillDistributeDialog` 上传），失败时在浏览器里是一次 `unhandledrejection`。Vue 会接住事件处理函数返回的 Promise，把错误送到 `app.config.errorHandler`（没配置时打印到控制台）。界面上的结果与原版一致。`resource-center-section.test.ts` 有一条用例把整页放进 `SectionErrorBoundary` 里触发删除被拒，确认不会被换成「该模块遇到了问题」；应用级 `errorHandler` 若以后加了全局提示，这四处会跟着弹，需要留意。
- **偏差 2（1 行）：`skills/index.ts` 的导出形式**，见文首「对外接口差异」。

### 保留的原版问题行为（技能页）

1. 整页没有前端等级门控，只读账号能点开所有写操作，结果由服务端 403 决定。
2. 页头「刷新」只重新读取 MCP 列表，不刷新技能；工具栏「刷新」才两者都刷新。
3. 删除失败没有任何界面反馈；Nacos 同步失败没有任何界面反馈；Nacos 保存成功后弹窗不关。
4. 上传被拒（非 409）时错误框只有状态码没有原因，例如 `上传技能失败: 403 `：接口层 `createSkill` 先 `r.json()` 再 `r.text()`，响应体已经被读过。与 Nacos 技能同名时冲突确认 →「覆盖上传」→ 就是这个结果。
5. 上传成功后上传弹窗不清状态，再次打开还带着上一次的文件与预览。
6. 编辑：只清空版本时发出请求体为 `{}` 的 PUT，版本清不掉。
7. 技能选择器：内置技能徽标显示「自定义」；已选但不在当前查询结果里的技能没有标签；底部按钮与右上角关闭对搜索词的处理不一致；「加载中...」走不到。
8. 分发到 Worker：分发内置技能时两个下载端点都 404，显示 `下载 Nacos 技能失败: 404 …`；全部失败时仍显示绿色的「已分发到 0 个 Worker」；进行中关闭弹窗不中止请求；结束后不使查询失效。
9. 没有登记 MCP 时，搜索没有结果显示的是「暂无技能」而不是「没有匹配的技能」。

## 发现的问题（都不在本批文件里，没有改）

### 接口层 / hooks

1. `lib/agentteams-api.ts` 的 `createSkill`：非 409 的失败先 `r.json()` 再 `r.text()`，响应体已被读过，所以错误消息只剩状态码（`上传技能失败: 403 `），服务端给的原因丢了。原版接口层同样如此，页面照原样显示。
2. `lib/agentteams-api.ts` 的 `createMcpServer` / `updateMcpServer` 入参类型只有 `name` / `url` / `transport` / `description`，而 `hooks/use-agentteams-mcps.ts` 里两个 mutation 的入参类型还带 `headers` / `timeout` / `type`。运行时整个对象原样 `JSON.stringify` 发出去，功能没问题，只是类型比实际窄。
3. `lib/agentteams-api.ts` 的 `updateNacosConfig` 标注返回 `Promise<NacosConfig>`，实际响应是 `{ success: true, config }`（原版路由与模拟服务都是）。页面不用这个返回值，没有影响。

### UI 封装

4. `components/ui/dialog/dialog.test.ts` 的用例「扫描覆盖到实际调用方（防止正则失效后静默通过）」目前失败：`AssertionError: expected 32 to be greater than 40`（19:29Z 复跑；同文件其余 10 条通过，本批的弹窗都过了宽度扫描）。阈值取决于已转写页面的数量，页面转完后应会自己变绿，需要主控确认。

### 外壳

5. 每个页面都有一次 `GET /api/dashboard/theme/` → 404（模拟服务没有这个路由），控制台一条 error。
6. 控制台警告 `[StorageManager] empty prefix combined with LocalStorageDriver — clear()/keys() will affect every localStorage entry.`
7. 浏览器验证早期见过 `<TooltipProvider>` ← `<AgentTeamsDashboard>` ← `<AtPage>` 的 Vue 警告（KeepAlive / Transition 下非元素根），19:30Z 复查三页已经没有，应是外壳任务修掉了。
8. 技能页验证期间的几次整页重挂载，见「验证情况」末尾。

### 模拟服务（没有改）

本批三页用到的接口都用三个账号 curl 过，响应字段与页面 / hooks 读取的一致，没有发现会让页面出错的不一致。下面几条是覆盖面或语义上值得知道的：

9. `GET /api/agentteams/gateway/ai-routes` 在默认模式下对等级 1 / 2 也返回 200，所以浏览器里模型页降级视图只能走到「表格」分支；「403 → 无权限提示」「404 → 不显示」两个分支只有单元测试。模拟服务有开关 `gateway.aiRoutesMode=forbidden`，本次没有切。
10. 内置技能（`web-search`）的两个下载端点都返回 404 `{"error":"技能不存在"}`，所以在技能页分发内置技能必然显示 `下载 Nacos 技能失败: 404 …`。没有核对真实后端是否如此。
11. 等级 2 的不对称：operator `POST /workers/:name/restart` 返回 200，而 `POST /workers/:name/skills` 与 `PUT /workers/:name` 返回 403。分发流程在上传那一步就停了，页面上看不出差别。
12. 向不存在的 Worker 上传技能包返回 200。
13. Nacos 同步给技能盖的 `sourceAlias` 是同步那一刻的别名；之后改别名再同步（`synced: 0`）不会重盖。同步还会新增一条 `nacos-incident-report`。
14. MCP 连通性测试成功时返回的 `message` 自带「连接成功: 」前缀，列表行再拼一次前缀——这与原版路由 `mcps/test/route.ts` 一致，是原版问题行为，不是模拟服务的问题（已记在 MCP 页「保留的原版问题行为」）。

## 需要主控或其他任务配合的事

- Worker / Team 页引用 `McpSelector` 时注意文首表格里「默认预选回传原始登记对象」那一条；引用 `SkillEditDialog` 时必须自己换 `:key`；引用 `SkillUploadDialog` 时要在 `success` 里自己把 `open` 置回 `false`。
- 技能页与 MCP 页有 6 处写操作失败时走 `app.config.errorHandler`（原版是 `unhandledrejection`）：MCP 保存、MCP 删除、技能删除、Nacos 保存、Nacos 同步、`SkillDistributeDialog` 上传。应用级 `errorHandler` 若以后加全局提示，这几处会跟着弹，而原版这几处是没有任何提示的。
- 上面第 1、2、3、4 条由主控决定是否处理。
