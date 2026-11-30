# C7b · Millforge（千锻：团队模块构建 / 注入）对照清单

## 对外接口差异

本批有两个文件会被后续批次直接引用：`millforge-dialog.vue`（容器页 `team-agents-section`）与 `millforge-entry-card.vue`（`interactive-team-topology`、Worker 的 Qwen Code 桥卡片）。**这两个文件的接口已定，不再变。** 其余组件只在千锻弹窗内部使用。

### 组件

| 组件 | 原版 | 现在 |
| --- | --- | --- |
| `MillforgeDialog` | `millforge-dialog.tsx` **具名导出**。props：`open: boolean`、`team: TeamResponse`、`workers: WorkerResponse[]`、`canInstall: boolean`、`modelAliases?: readonly string[]`、`onOpenChange(open)`、`onInjected?()` | `millforge-dialog.vue` **默认导出**。props 同名同类型：`open`、`team`、`workers`、`canInstall`（模板里写 `can-install`）、`modelAliases?`（`model-aliases`）。事件：`update:open`（参数 `open: boolean`，即可写 `v-model:open`，对应 `onOpenChange`）、`injected`（无参数，对应 `onInjected`）。无插槽、无 `defineExpose`。源调用点 `team-agents-section.tsx:876` 对应写法：`<MillforgeDialog open :team="millforgeTeam" :workers="workers ?? []" :can-install="userLevel >= 3" :model-aliases="modelOptions.map((o) => o.alias)" @update:open="(open) => !open && (millforgeTeam = null)" @injected="refresh" />` |
| `MillforgeDialog` 的挂载语义 | `open` 为真才渲染主体，主体以 `team.name` 作 `key` | 同原版：主体 `v-if="open"` + `:key="team.name"`。关闭或换团队后内部状态（源 / 包 / 编译结果 / 注入结果 / 自定义表单 / 历史）整体丢弃，再开重新读取 |
| `MillforgeDialog` 的权限 | 弹窗内部不读会话级别。`canInstall` 只管「模块更新」tab 的安装按钮；源配置 / 导入 / 编译 / 注入 / 回滚 / 生成提示词 / 校验在弹窗内**没有任何前端门控**，靠调用方（入口卡 `disabled`）和后端 RBAC | 同原版，未加严未放宽。容器页转写时须照旧传 `can-install="userLevel >= 3"`，入口卡照旧传 `disabled` |
| `MillforgeEntryCard` | `millforge-entry-card.tsx` **具名导出**。props：`onClick()`、`disabled?: boolean`（默认 `false`）、`disabledReason?: string` | `millforge-entry-card.vue` **默认导出**。props：`disabled?`（默认 `false`）、`disabledReason?`（`disabled-reason`）。事件：`click`（无参数，对应 `onClick`）。根节点是 `<section>`，没有声明 `class` prop（原版也不收 `className`）。源调用点 `interactive-team-topology.tsx:191` 对应写法：`<MillforgeEntryCard :disabled="(userLevel ?? 0) < 3" disabled-reason="千锻注入需管理员（L1）权限" @click="onOpenMillforge(team)" />` |
| `MillforgeEntryCard` 的图片 | `next/image`，`src="/millforge-logo.svg"`、`unoptimized` | 普通 `<img>`，图片文件搬到 `shell/assets/millforge-logo.svg` 并在组件里 import（与 `sidebar.vue` 引 `agentteams-logo.svg` 的做法一致），部署在子路径下也能取到 |
| `MillforgeSourcePack` / `MillforgeTemplatePicker` / `MillforgeHistory` | 具名导出，`{ core }` | 默认导出，`:core` |
| `MillforgeBuildPreview` | 具名导出，`{ build }` | 默认导出，`:build` |
| `MillforgeCustomTab` | 具名导出，`{ core, fallbackTeamName }` | 默认导出，`:core` `:fallback-team-name` |
| `MillforgeInjectPanel` | 具名导出，`{ core, workers, teamName, modelAliases? }`（`modelAliases` 默认 `[]`） | 默认导出，`:core` `:workers` `:team-name` `:model-aliases`（默认 `[]`） |
| `MillforgeModulesTab` | 具名导出，`{ defaultTeam, canInstall }` | 默认导出，`:default-team` `:can-install` |
| 源文件里的内部组件 | `MillforgeDialogBody`（在 `millforge-dialog.tsx` 内）、`ModuleRow`（在 `millforge-modules-tab.tsx` 内）、`StatusCell`（在 `millforge-inject-panel.tsx` 内） | 拆成子 SFC：`millforge-dialog-body.vue`（props `team` / `workers` / `canInstall` / `modelAliases?`，事件 `injected`）、`millforge-modules-tab-module-row.vue`（props `entry` / `rawEntry` / `installed` / `canInstall`，事件 `start(PendingInstall)`，对应原版 `onStart`）、`millforge-inject-panel-status-cell.vue`（props `entry`）。都只供本目录内部使用 |
| `millforge-modules-tab.tsx` 里的类型 / 常量 / 纯函数 | 文件内部声明（不导出）：`TargetKind`、`CHANNELS`、`TARGET_LABELS`、`InstalledRow`、`STATE_LABELS`、`STATE_CLASSES`、`isUnsupported`、`loadInstalled`、`PendingInstall` | 移到同名 `millforge-modules-tab.ts` 并导出（父子两个 SFC 共用）。新增类型别名 `ReleaseChannel`（= 原版内联的 `NonNullable<MillforgeIndexQuery['channel']>`）。**同名 `.vue` 与 `.ts` 并存，导入组件必须写 `./millforge-modules-tab.vue`** |

### `useMillforgeCore`

文件名、导出名、其余导出（`MillforgeSourceSeg`、`MillforgeInjectMode`、`MillforgeCreateRow`、`MillforgeCustomState`、`MillforgeCompileOutcome`、`MillforgeCore`、`TeamMember`、`millforgeErrorText`、`formatCompileError`、`buildMapping`）都与原版一致。

| 项 | 原版 | 现在 |
| --- | --- | --- |
| 入参 | `{ team: TeamResponse, workers: WorkerResponse[], onInjected?: () => void }`，每次渲染重新传入 | `{ team: MaybeRefOrGetter<TeamResponse>, workers: MaybeRefOrGetter<WorkerResponse[]>, onInjected?: () => void }`。`team` / `workers` 要随 props 更新就传 getter（`() => props.team`）；传普通值则固定为调用时的值 |
| 调用位置 | 组件函数体内 | 必须在 `setup` 内调用（内部有 `watch`）。调用即发 3 个读请求：`GET /millforge/source`、`GET /millforge/packs`、`GET /millforge/injections`（原版在挂载后的 effect 里发，时机等价） |
| 返回值 | 普通对象，字段是当次渲染的值 | `reactive({...})`：**字段名与原版完全相同（57 个），直接 `core.xxx` 读，不要解构**（解构会丢响应性）。组件间照旧整个 `core` 往下传 |
| 状态字段（只读用） | `teamName`、`source`、`sourceError`、`seg`、`ref`、`importing`、`importMsg`、`packs`、`packsLoading`、`packsError`、`pack`、`activePack`、`index`、`spec`、`comboWarning`、`lang`、`build`、`compiling`、`compileError`、`injectMode`、`mapping`、`createRows`、`applySoul`、`injecting`、`injectError`、`injectResult`、`soulConflicts`、`custom`、`injections`、`injLoading`、`injError` | 同名同类型。`ref` 是字段名（git ref 字符串），不是 Vue 的 `ref` |
| setter | `setRef`、`setPack`、`setSpec`、`setComboWarning`、`setLang`、`setInjectMode`、`setMapping`、`setCreateRows`、`setApplySoul`、`setCustom`（React `useState` 的 setter） | 同名函数。原版里被以「旧值 → 新值」函数形式调用过的 `setPack` / `setSpec` / `setMapping` / `setCreateRows` / `setCustom` 两种写法都接受（传值或传函数）；其余只接受值 |
| 动作 | `changeSeg(seg)`、`persistRepo(repo)`、`persistCustomUrl(url)`、`doImport(): Promise<boolean>`、`loadSource()`、`loadPacks()`、`pickCombo(id)`、`compileWithTemplate(team): Promise<MillforgeCompileOutcome>`、`compileWithTeamJson(team, json)`、`doInject(team, overwrite = false): Promise<MillforgeInjectResult \| null>`、`confirmSoulOverwrite()`、`cancelSoulOverwrite()`、`rollbackSoul(worker): Promise<boolean>`、`genPrompt()`、`parseJson()`、`loadInjections()` | 同名同签名同返回值 |
| 数据不可变约定 | 所有状态都是整体替换 | 对象 / 数组类状态用 `shallowRef` 存，**仍须整体替换**（经 setter），原地改不会触发更新 |

## 范围

源 `ref/dashboard/src/components/dashboard/sections/teams/millforge/` → 目标 `apps/web-antdv-next/src/agentteams/components/dashboard/sections/teams/millforge/`（下文源、目标都只写文件名）。

- 源 11 个文件（9 个组件 `.tsx` + `use-millforge-core.ts` + `millforge-dialog.test.tsx`），3727 行。
- 目标 16 个文件，6866 行：12 个 `.vue`（9 个对应源组件 + 3 个拆出的子 SFC）、2 个 `.ts`（`use-millforge-core.ts`、`millforge-modules-tab.ts`）、2 个测试（迁移的 `millforge-dialog.test.ts` + 新增 `millforge.save.test.ts`）。
- 没有 `未转写` 项；`已转写-有偏差` 1 项（入口卡图片的地址，见偏差 1；图片资源已补）。

## 通用约定（下表不再逐行重复）

- 文案、Tailwind 类名、`aria-*` / `role` / `data-testid` / 元素 `id` 逐字与源一致。
- 请求只走 `@/lib/agentteams-api` 的 `agentteamsApi.*` 与既有 hooks（`useTeams` / `useWorkers` / `useManagers`），没有直接调用 `fetch`；没有读写地址栏 hash；没有改 hooks / lib / ui 封装 / 共享件。
- 会话级别：3 = 管理员。界面文案里的「管理员（L1）权限」同原版，指 Controller 侧管理员，对应会话级别 3。
- 错误文案两条路径（同原版）：千锻端点（源 / 包 / 导入 / 编译 / 注入 / 回滚 / 提示词 / 校验 / 历史）走 `millforgeErrorText`——404/405 显示「控制器不支持该千锻端点（404/405）——需升级 Controller 后可用」，其余原样显示 `API Error {状态码}: {响应体}`；「模块更新」tab 走 `formatErrorMessage`——4xx 取响应体里的 `message` / `error` / `detail`，5xx 显示「服务器错误 ({状态码}): …」。
- 下拉用 `@/components/ui/select`（未选中 / 空值的写法同其它批次：`value || undefined` + placeholder；原版用 `__none__` 作「不选」项的地方照留）。

## 对照表

### 弹窗骨架与入口

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| millforge-dialog.tsx（`MillforgeDialog`） | millforge-dialog.vue | 1) 标题「千锻 — {团队名}」，副标题「注入 / 自定义团队 / 模块更新 / 注入历史」。2) `data-testid="millforge-dialog"`；桌面端最宽 900px、最高 80vh，手机端全屏。3) 遮罩 / Esc / 关闭按钮 → 发 `update:open(false)`，自身不改 `open`。4) `open` 为真才挂主体，主体以团队名为 key。 | 已转写 | |
| millforge-dialog.tsx（内部 `MillforgeDialogBody`） | millforge-dialog-body.vue | 1) 四个 tab：注入（默认）/ 自定义团队 / 模块更新 / 注入历史；切走的 tab 内容卸载，但 `core` 状态在四个 tab 间共享、不丢。2) 注入 tab 自上而下：源与模板包 → 模板选择 →「编译预览」按钮（`data-testid="millforge-compile"`；没选中模板包或编译中禁用；编译中显示转圈）+ 说明「编译仅预览 SOUL——注入才写入 Worker CR」→ 编译失败时红色提示「编译失败」+ 分段错误文本 → 有 build 时显示「编译预览（build {id} · 模板 \| 自定义（team_json））」+ 预览 + 注入面板。3) 点「编译预览」→ `compileWithTemplate(当前团队名)`。4) 自定义团队 tab 的兜底团队名 = 当前团队名。5) 模块更新 tab 默认目标 = 当前团队，`canInstall` 透传。6) 注入成功（含部分失败）→ 发 `injected`。 | 已转写 | 源内部组件拆出 |
| millforge-entry-card.tsx | millforge-entry-card.vue | 1) 整卡是一个按钮（`data-testid="millforge-card"`，`aria-label="千锻"`）：logo + 「千锻」+「注入 / 自定义 / 模块更新 / 历史」+ 右箭头。2) 点击 → 发 `click`。3) `disabled` 为真：按钮原生禁用 + `aria-disabled="true"` + 半透明、禁用光标，`title` 显示 `disabledReason`；点击不发事件。4) 非禁用：无 `title`、无 `aria-disabled`，悬浮变底色。 | 已转写-有偏差 | logo 改为 import `shell/assets/millforge-logo.svg`（与原版文件字节相同），地址形态不同（见偏差 1） |

### 注入 tab

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| millforge-source-pack.tsx | millforge-source-pack.vue | 1) 源三段切换（`GitHub` / `GitCode` / `自定义`，`aria-pressed` 标当前项）：点 GitHub / GitCode → 立即 `PUT /millforge/source {kind, custom_url: ''}`；点「自定义」只切本地显示、不发请求。2) 非自定义时显示仓库输入框（`aria-label="仓库（org/repo）"`），失焦且内容（去首尾空格）与已存值不同才 `PUT {kind, repo, custom_url: ''}`；自定义时显示 URL 输入框（`aria-label="自定义仓库 URL"`），失焦且有变化才 `PUT {kind, repo, custom_url}`。3) 保存成功 → 以返回值更新选中段、输入框与「派生 URL：…」。4) 保存 / 读取失败 → 红色「源配置失败」+ 错误文本，已显示的值不变。5) ref 输入框（`aria-label="分支 / Tag（ref）"`，默认 `main`）。6) 导入按钮（`data-testid="millforge-import"`）：没有包时文字「导入」、有包时「更新」；点击 `POST /millforge/import {ref}`（ref 去空格，空则 `main`）；进行中禁用并转圈。7) 导入成功 → 绿色提示「导入成功：{pack}（{n} 个文件，commit {前 7 位}[，未含编译器]）」→ 重新读取包列表 → 选中刚导入的包。8) 导入失败 → 导入结果提示与「源配置失败」各显示一次错误文本，不重读包列表。9) 包列表读取失败 →「模板包列表加载失败」。10) 有包：下拉（`#millforge-pack`，标签「模板包（pack）」），选项「{pack}[ · {commit 前 7 位}][（INDEX 解析失败）]」；下方一行「{url} · ref {ref} · 导入时间 {时间}[ · INDEX 解析失败：…]」。11) 没包且已读完：提示「尚未导入模板包——选择源（GitHub / GitCode / 自定义）后点「导入」。」，包列表没报错时追加「若提示控制器不支持，请升级 Controller。」 | 已转写 | 回车提交：原版输入框只有 `onBlur`，没有回车处理，这里也没有（源注释写「失焦/回车」，实际只有失焦） |
| millforge-template-picker.tsx | millforge-template-picker.vue | 1) 整队组合下拉（`#millforge-combo`，仅当 INDEX 有 `teams` 才出现）：选项「{名称}（{行业} · L?/W?/C?[ · 实验]）」；选一项 → 成员数取组合里的数字（解析不出或不大于 0 则沿用当前值）、行业取组合自带或当前值、领域取组合的逗号列表（组合没给则沿用当前值）；若领域不全属于该行业 → 清空领域并提示「整队组合的领域不属于所选行业——已清空 domains（可手动补选）」。下拉里没有「不选」项（同原版，选了组合后界面上不能再清掉）。2) 行业下拉（`#millforge-industry`，含「不选 = 通用」项）：切换行业 → 清掉不属于新行业的已选领域，并清除上面的提示。3) 领域多选（`aria-label="领域（domains，多选）"`）：已选行业且 INDEX 带行业字段时只列该行业的领域，否则全列；无条目时显示「该行业下暂无领域条目」或「选择模板包后可选领域」；勾选 / 取消 → 更新领域并清除提示。4) 成员数三个数字框（`#millforge-member-leader` / `-workers` / `-critic`）：取整并夹到 0–8，非数字按 0；下方显示「合计 N 个角色」，不在 2–8 时变红并提示「角色总数须 2-8」（只提示，不拦编译，同原版）。5) SOUL 语言两段切换（`中文` / `EN`）。6)「浏览模板条目（只读预览）」折叠区：默认收起，点标题展开 / 收起（`aria-expanded`）；分组下拉（`aria-label="模板条目分组"`：skeletons / industry / domain / fragments，默认 industry）+ 条目下拉（`aria-label="模板条目"`，首项「选择条目查看文件预览」= 不选）；选条目 → `GET /millforge/packs/{pack}/file?path=…`，读取中显示「读取中…」，成功显示文件全文，失败显示「读取模板文件失败：{错误}」；未选条目显示「选择上方条目查看文件预览（只读）。」；换分组清空条目；换包 / INDEX 变化复位。 | 已转写 | 原版缺陷照留：读取途中把条目改回「不选」，旧请求被丢弃但「读取中…」状态不会复位，要再选一个条目才恢复 |
| millforge-build-preview.tsx | millforge-build-preview.vue | 1) 每个角色一个 tab「{role}（{kind}）」，默认第一个。2) tab 内：「{行数} / {预算} 行」（超支变红）、「预算内」/「超支」（超支带悬浮说明）、sha256 前 12 位 +「…」（本身是按钮，`title="点击复制完整 sha256"`）、provenance 键值徽标（有才显示）、SOUL 全文。3) 点 sha256 → 把完整 sha256 写剪贴板，成功提示「已复制」，失败提示「复制失败，请手动选择」。4)「fragments 清单（N）」「spawn-specs 清单（N）」逐项列出，为空显示「（无）」。 | 已转写 | |
| millforge-inject-panel.tsx | millforge-inject-panel.vue | 1) 模式两段切换：「更新已选 Worker」（默认）/「新建 Worker 并注入」。2) mapping 模式：每个角色一行（`data-testid="millforge-mapping-{role}"`），下拉选现有 Worker（`aria-label="角色 {role} 的 Worker"`，选项「{name}（{role}[ · {team}]）」，候选是传入的全部 Worker；占位「选择现有 Worker（不选 = 该角色不注入）」）；默认按团队成员预填（leader 角色 → 团队里角色为 team_leader 的成员，其余按序 → 其他成员）。下拉里没有「不注入」项（同原版：预填或选过之后界面上不能改回不选）。3) create 模式：每个角色一行——Worker 名输入框（`aria-label="Worker 名（{role_id}）"`）、角色类型下拉（`aria-label="角色类型（{role_id}）"`：team_leader / worker，默认按角色 kind 取）、模型输入（`aria-label="模型（{role_id}）"`，有别名候选，也可自由输入）。4) 勾选框「写入 SOUL（mapping/新建行）」（默认勾选）+ 说明「core 技能已由 TeamHarness 提供（AgentTeams 1.2.6+），注入只写 SOUL」。5) 任一角色预算超支 → 提示「预算未全绿——后端将拒绝注入…」且注入按钮禁用。6) 注入按钮（`data-testid="millforge-inject"`，文字「注入到「{团队名}」」；预算超支 / 无团队名 / 注入中禁用）。7) mapping 注入：一个都没选 → 就地报错「至少选择 1 个现有 Worker（mapping）」不发请求；否则先 `POST /millforge/inject/preflight {build_id, mapping}`——`conflict_count > 0` 则弹确认框（只列 `state === 'differs'` 的目标），不注入；预检本身失败不拦，继续注入；`POST /millforge/inject {build_id, team, mapping, create_workers: [], core_skill: false, apply_soul, overwrite: false}`。8) 冲突确认框「现有 SOUL 将被覆盖」：逐个列出 Worker、角色、现有来源（「千锻 {build 前 10 位}」或「手工/未知」）、长度、开头片段；「取消」→ 关闭、不注入；「覆盖并注入」→ 跳过预检，带 `overwrite: true` 注入。9) create 注入：没填任何名字 →「请填写至少 1 个新建 Worker 名（create_workers）」；名字不合 `^[a-z0-9][a-z0-9-]{0,63}$` →「Worker 名须小写字母/数字/-（≤64 字符）：…」；都不发请求。通过后不走预检，直接 `POST /millforge/inject {build_id, team, mapping: {}, create_workers: [{name, role_id, role, model?, runtime: 'qwenpaw'}], core_skill: false, apply_soul, overwrite: false}`（没填名的行不发）。10) 请求失败 → 红色「注入失败」+ 错误文本，不出结果表、不发 `injected`。11) 成功 → 标题「注入结果（全部成功）」或「注入结果（部分失败）」（带 `partial` 徽标）；结果表列：Worker / 角色 / 动作（更新 SOUL \| 新建 Worker）/ 状态（成功[（读回验证）] \| 无变化（已跳过）\| 失败）/ 方式（写入 \| 覆盖 \| 跳过 \| 回滚 \| —）/ 错误 / 操作；底部「core 技能：成功[（已挂接：…）] \| 跳过 \| 部分失败[ — 详情]」。12) 结果行是「覆盖」且带 `prev_sha256` → 操作列出「回滚」：`POST /millforge/rollback {worker}`；成功（`verified`）→ 重新读取注入历史；失败 → 错误显示在「注入失败」里。无结果行时显示一行「—」。13) 新 build 产出 → mapping / 新建行按新角色重置，清掉上一次的结果与错误。 | 已转写 | 原版缺陷照留：a) 回滚成功后结果表里那一行仍显示「覆盖」和「回滚」按钮（不更新本表）；b) 回滚遇 404（后端 `no backup`）会显示成「控制器不支持该千锻端点…」；c) 注入的目标团队固定是弹窗所属团队，与「自定义团队」表单里填的团队名无关 |
| millforge-inject-panel.tsx（内部 `StatusCell`） | millforge-inject-panel-status-cell.vue | `status === 'unchanged'` →「无变化（已跳过）」；`status === 'ok'` →「成功」，`verified` 为真时追加「（读回验证）」；其余 →「失败」（红） | 已转写 | 源内部组件拆出 |

### 自定义团队 tab

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| millforge-custom-tab.tsx | millforge-custom-tab.vue | 1) 表单五项（`#millforge-custom-members` / `-tasks` / `-runtime` / `-team` / `-pains`）：成员、任务类型、运行时（候选取可创建的 Worker 运行时，也可自由输入）、团队名、最痛的 3 个问题。前端不做必填校验（同原版，由后端判）。2)「生成提示词」（`data-testid="millforge-prompt"`；没有模板包或进行中禁用）→ `POST /millforge/prompt`，带模板包名与表单五项（`members` / `task_types` / `runtime` / `pains` / `team_name`）；成功显示「提示词（发给 LLM）」+ 全文 +「复制」（写剪贴板，提示「已复制」/「复制失败，请手动选择」）；失败显示「生成提示词失败」+ 错误。3) 粘贴框（`aria-label="LLM 返回的 JSON"`；改动内容即清掉上次校验结果与错误）+「校验」（`data-testid="millforge-parse"`；没有模板包或进行中禁用）：空文本 →「校验失败：先粘贴 LLM 返回的 JSON 文本」不发请求；否则 `POST /millforge/parse-team-json`，带模板包名与粘贴文本。4) 请求失败 →「校验失败」+ 错误；返回 `ok: false` →「校验未通过（N 处）」+ 逐条「{path} — {message}」；返回 `ok: true` →「校验通过（N 个角色）——…」并出现「编译（team_json）」（`data-testid="millforge-compile-json"`；没有模板包或编译中禁用）。5)「编译（team_json）」→ `POST /millforge/compile {pack, team, lang, team_json}`，`team` = 表单团队名（去空格），空则用弹窗所属团队名，再空用 `team`；结果进同一个 build，回「注入」tab 即可看到预览与注入面板。 | 已转写 | |

### 模块更新 tab

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| millforge-modules-tab.tsx（`MillforgeModulesTab`） | millforge-modules-tab.vue | 1) 发布通道下拉（`aria-label="发布通道"`：alpha / beta / stable，默认 beta）：切换 → `GET /millforge/index?source=github&channel={通道}`（60s 内同通道不重读）。2) 目标类型下拉（`aria-label="目标类型"`：团队 / Worker / Manager，默认团队）。3) 目标下拉（标签与 `aria-label` 随类型变）：团队默认当前团队（列表里没有也照用）；Worker / Manager 默认不选，显示「选择目标」；无候选时禁用并显示「暂无可选目标」；未选目标时提示「请选择一个目标以查看已安装版本。」且不发已装清单请求。候选来自 `useTeams` / `useWorkers` / `useManagers`，按名称排序。4) 已装清单：团队 `GET /teams/{name}/modules`，Worker `GET /workers/{name}/plugins`，Manager `GET /managers/{name}/plugins`。5)「刷新」→ 同时重读索引与已装清单，读取中禁用并转圈。6) 索引读取中显示「正在读取发布索引…」；索引 404/405 →「控制器不支持」+「当前 Controller 未提供 /millforge/index（404/405）…」，其它错误 →「发布索引读取失败」+ 错误文本，均带「重试」。7) 已装清单 404/405 →「控制器不支持」+「当前 Controller 未提供 {类型} 模块读端点（404/405）…」，其它错误 →「已安装模块读取失败」+ 错误文本，均带「重试」。8) 索引无模块 →「索引中暂无模块」；已装但索引里没有的模块列在「索引外的已安装模块（只读）」（「{module}[@{版本}]」）。9) CodingCLI 桥模块（`qwenpaw-qwencode-bridge` / `qwen-code-bridge`）在索引与已装两侧都过滤掉。10) 行里点动作按钮 → 弹确认框：标题「安装 {module}」或「更新 {module}」，正文写明目标、当前版本、目标版本与通道；「取消」关闭；「确认更新」→ 团队 `POST /teams/{name}/modules/{module}/install`、Worker `POST /workers/{name}/plugins/install`、Manager `POST /managers/{name}/plugins/install`，请求体都是 `{module, source: 'github', channel, version}`；进行中两个按钮禁用，弹窗不可关。11) 成功 → 提示「模块「{module}」已更新[（N 个成员）]」（N = 返回的 `updated` 个数，0 则不带括号）→ 关闭确认框 → 重新读取已装清单。12) 失败 → 提示「模块更新失败：{错误}」，确认框保留，不重读。 | 已转写 | 两个读查询自带「失败重试 1 次」（同原版），所以失败提示约 1 秒后才出现 |
| millforge-modules-tab.tsx（内部 `ModuleRow`） | millforge-modules-tab-module-row.vue | 1) 行（`data-testid="module-row-{module}"`）：模块名、pluginId（与模块名不同才显示）、类型徽标（runner 显示「runner（不可安装）」）、状态徽标（可更新 / 已是最新 / 未安装 / 未知 / 版本不一致）、「团队内版本不一致」（`consistent === false`）、「未加载」（`loaded === false`）、「当前 {版本}」「最新 {版本}」。2) 团队目标下逐成员列出「{worker} {版本}」+ 加载状态点。3) 有 `note` 则显示。4) 状态为可更新 / 未安装 / 版本不一致、非 runner、且索引有版本条目时：版本下拉（`aria-label="{module} 版本"`，选项带「（当前）」「（不可用）」后缀，不可用项禁用）+ 一个动作按钮，文字按所选版本与当前版本的关系取「安装」/「更新」/「降级」，版本不一致时固定「统一到此版本」。5) 动作按钮在 `!canInstall`、未选版本、所选项不可用时禁用；`!canInstall` 且可操作状态下显示「更新需要管理员（L1）权限。」。6) 其它提示：「runner 模块不通过插件安装。」「索引中无版本条目（制品/校验字段缺失），暂不可安装。」「已是最新，无需操作。」「索引未给出可更新版本。」。7) 版本候选或当前版本变化 → 重新取默认所选版本。 | 已转写 | 源内部组件拆出；`onStart` → `start` 事件 |
| millforge-modules-tab.tsx（文件内类型 / 常量 / 纯函数） | millforge-modules-tab.ts | `TargetKind`、`ReleaseChannel`、`CHANNELS`、`TARGET_LABELS`、`InstalledRow`、`STATE_LABELS`、`STATE_CLASSES`、`PendingInstall`；`isUnsupported`（404/405 判定）；`loadInstalled`（团队：`versions` 取各版本键、带 `consistent` / `members`；Worker / Manager：模块名取 `id` 或 `name`，丢弃都为空的条目） | 已转写 | 逻辑未改，只是从组件文件移出并导出 |

### 注入历史 tab

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| millforge-history.tsx | millforge-history.vue | 1) 标题「注入历史（最近 50 条）」+「刷新」（`data-testid="millforge-history-refresh"`，读取中禁用并转圈）→ `GET /millforge/injections`。2) 读取失败 → 红色「注入历史读取失败：{错误}」+「重试」，表格不显示。3) 表头：时间 / 团队 / build / 整体 / SOUL / 新建 / core 技能。4) 无记录：读取中显示「读取中…」，否则「暂无注入记录」。5) 每行：时间（`zh-CN` 本地格式，解析不了原样显示，空显示 —）、团队、build 前 10 位 + 「…」、「全部成功」/「部分失败」、SOUL「成功数/总数」、新建「成功数/总数」（无新建显示 —）、core 技能（成功 / 跳过 / 部分失败 / 失败，未知值原样）。 | 已转写 | 原版行为照留：注入完成后历史**不会自动刷新**，只在打开弹窗、点「刷新」/「重试」、回滚成功时重读 |

### 共享状态

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| use-millforge-core.ts | use-millforge-core.ts | 1) 创建即读取源 / 包列表 / 注入历史。2) 源：`seg` 由「本地意图 → `custom_url` 非空 → `kind`」依次决定；`changeSeg` / `persistRepo` / `persistCustomUrl` 在源未读到时不动作；保存成功清本地意图。3) 包：列表变化后，当前所选不在列表里 → 自动选第一个 INDEX 可解析的包（没有则第一个）；列表为空 → 清空所选。4) `doImport`：成功后先重读列表再选中新包，返回 `true`；失败返回 `false`。5) `pickCombo`：见模板选择第 1 条；传入索引里不存在的 id → 只清 `team_combo` 与提示。6) `compileWithTemplate` / `compileWithTeamJson`：没包 → 直接返回错误「尚未导入模板包——先选择源并导入」（不发请求、不改状态；`genPrompt` / `parseJson` 没包时则把这句写进各自的错误区。界面上这几个按钮没包时都是禁用的，这些分支只有直接调函数才走得到）；成功写入 `build`；失败清空 `build`、错误经 `formatCompileError` 美化（422 的 `{stage, error, stderr_tail}` → 「编译失败（{stage}）：{error}」+ 换行 + stderr 末 600 字）。7) `build` 变化 → 重置 `mapping`（`buildMapping`）与 `createRows`，清注入结果与错误。8) `doInject`：见注入面板第 7、9 条。9) `injectResult` 变成新对象 → 调一次 `onInjected`。10) `confirmSoulOverwrite` / `cancelSoulOverwrite` / `rollbackSoul`。11) `genPrompt` / `parseJson`：见自定义团队 tab。12) `loadInjections`：失败清空列表并记错误。13) 纯函数 `millforgeErrorText`、`formatCompileError`、`buildMapping`。 | 已转写 | React 的 `useState` / `useCallback` / `useEffect` / `useRef` 换成 `ref` / `shallowRef` / `computed` / `watch`；返回 `reactive` 对象（见「对外接口差异」） |

## 测试

| 文件 | 条数 | 说明 |
| --- | --- | --- |
| millforge-dialog.test.tsx → millforge-dialog.test.ts | 源 16 / 目标 16 | 逐条迁移，用例名与断言一一对应，没有删减或放宽。写法上的替换：a) 原版把 `@/components/ui/select` 换成原生 `<select>` 的测试替身来读 `.value` / `.options`；这里用真实的 Select 封装，通过「点开 → 读 listbox 里的选项与选中项 → 收起」取同样的信息；b) 断言控件形态时，原版判 `tagName === 'SELECT'`，这里判 `BUTTON` + `data-slot="select-trigger"` + `role="combobox"`；c) `toBeInTheDocument()` → `isConnected === true`；d) `agentteamsApi` 仍整体打桩（同原版）。 |
| （新增）millforge.save.test.ts | 35 | 不打桩 `agentteamsApi` 和 hooks（只打桩 `@/core/toast` 以断言提示），把全局 `fetch` 替换为一个带状态的假后端（行为照模拟服务 `apps/agentteams-mock` 的路由写：编译 / 预检 / 注入 / 回滚 / 历史 / 校验 / 团队与 Worker / Manager 的模块清单与安装），逐条断言请求的方法、URL、请求体，成功后界面与假后端状态、重新读取次数，以及失败分支提示。九组：源配置保存（4）、导入模板包（3）、选模板 → 编译预览（5）、注入到现有 Worker（6）、新建 Worker 并注入（3）、自定义团队（4）、模块更新到团队 / Worker / Manager（6）、注入历史（1）、只读权限（3）。 |

「只读权限」三条覆盖的是原版实际存在的门控：`canInstall=false` 时模块安装按钮禁用且不发写请求；会话级别 < 3 时不请求 `/managers`、Manager 目标无候选；入口卡 `disabled` 时不发 `click`。SOUL 注入的目标只有 Worker（原版如此）；Manager 只出现在「模块更新」的目标里。

## 偏差与未验证

### 偏差

1. **入口卡 logo 的地址**（`已转写-有偏差`）。原版是 `public/` 下的绝对地址 `/millforge-logo.svg`；目标把图片放进 `shell/assets/` 后 import，渲染出的 `src` 是打包后的资源地址，图片内容相同。
2. 四处模板用了 `<!-- prettier-ignore -->` 单行写法（`millforge-build-preview.vue`、`millforge-custom-tab.vue`、`millforge-template-picker.vue` 的 `<pre>`；`millforge-inject-panel.vue` 的「core 技能」一行；`millforge-modules-tab.vue` 的确认框正文）。原因：这些位置行内标签紧贴文本，oxfmt 与 `eslint --fix` 会互相改写，无法同时通过；单行写法同时保证文本与原版逐字一致（没有多出的空格）。`millforge-inject-panel.vue` 为此新增三个计算属性（`coreSkillStatus` / `coreSkillAssignedText` / `coreSkillDetailText`），取值与原版内联表达式相同。
3. 结构性改写（不影响行为）：三个内部组件拆成子 SFC、`millforge-modules-tab.ts` 拆出；部分 JSX 内联回调提成 `<script setup>` 里的具名函数（如 `onTabChange`、`onUrlBlur`、`onRepoBlur`、`onConflictOpenChange`、`onPendingOpenChange`、`onConfirm`）；常量提到 `<script setup>` 顶部。

### 照留的原版缺陷 / 行为

- 弹窗内除「模块更新」的安装按钮外没有前端权限门控（见「对外接口差异」）。
- 注入后历史不自动刷新；回滚成功后结果表不更新；回滚 404 显示成「控制器不支持」；模板条目读取途中取消选择会卡在「读取中…」。
- 成员总数不在 2–8 只提示、不拦编译。
- 源配置输入框只在失焦时保存，没有回车保存。

### 未验证（这批没有做浏览器实测）

- 所有视觉与布局：弹窗尺寸与手机端全屏、tab 换行、表格横向滚动、长 SOUL 文本的滚动与换行。
- 真实浏览器下的下拉 / 组合输入弹层在弹窗内的层级与定位、键盘操作、焦点回落。
- 剪贴板复制（`navigator.clipboard`）的成功与失败提示——单测没有覆盖这两条提示。
- 时间列的本地化显示（`toLocaleString('zh-CN')`）。
- 对着模拟服务 `apps/agentteams-mock` 跑真实请求：save 测试用的是按其路由代码手写的假后端，没有启动模拟服务联调。
- 两个读查询的失败重试间隔（约 1 秒）在真实页面上的观感。
- 入口卡与弹窗被容器页引用后的实际效果（容器页属于后续批次）。

## 共享层 / 模拟服务问题

1. **资源已补**：`ref/dashboard/public/millforge-logo.svg` 已搬到 `src/agentteams/shell/assets/millforge-logo.svg`，由 `millforge-entry-card.vue` import。
2. **测试辅助函数的行为差异（提醒，不是缺陷）**：`@/components/ui/_shared/test-helpers` 的 `userClick` 用合成事件派发，**会绕过按钮的原生 `disabled`**——Vue 的点击监听照常触发（React 自己会拦掉禁用按钮上的点击，所以原版测试里不会出现这种情况）。要证明「禁用按钮点不动」须用原生 `el.click()`。本批 save 测试里两处因此改用 `el.click()`；其它批次如果用 `userClick` 点禁用按钮来断言「无反应」，会得到假失败。
3. **模拟服务缺的接口：没有发现。** 千锻弹窗用到的端点在 `apps/agentteams-mock` 里都有对应路由：`GET/PUT /millforge/source`、`POST /millforge/import`、`GET /millforge/packs`、`GET /millforge/packs/{pack}/file`、`POST /millforge/compile`、`POST /millforge/inject/preflight`、`POST /millforge/inject`、`POST /millforge/rollback`、`POST /millforge/prompt`、`POST /millforge/parse-team-json`、`GET /millforge/injections`、`GET /millforge/index`、`GET /teams/{name}/modules`、`POST /teams/{name}/modules/{module}/install`、`GET /workers\|managers/{name}/plugins`、`POST /workers\|managers/{name}/plugins/install`。以上结论来自阅读路由代码，没有启动模拟服务逐个请求验证。
4. 模拟服务里触发失败分支的约定（供验收用例参考）：编译时团队名以 `-fail` 结尾 → 422 `{stage: 'compile', error: 'boom', stderr_tail: 'line1'}`；以 `-overbudget` 结尾 → 第一个角色 260 行、`budget_ok: false`。由于弹窗里「编译预览」固定用弹窗所属团队名，要在界面上走到这两个分支，需要一个名字带这两个后缀的团队，或经「自定义团队」tab 填这样的团队名后用 team_json 编译。
