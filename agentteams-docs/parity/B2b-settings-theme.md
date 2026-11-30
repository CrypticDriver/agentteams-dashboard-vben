# B2b · 设置弹窗与主题系统 对照清单

范围：源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`（下文路径都省略这两个前缀；`D/` = `components/dashboard/`，`ST/` = `components/dashboard/settings/`）。

- `D/settings-dialog.tsx`（+ 测试）
- `ST/` 下 7 个 tab：backend-tab、client-config-tab、management-tab、plugins-tab、speech-settings、theme-tab、update-tab（+ 原版 4 份测试）
- `components/theme/theme-provider.tsx`（+ 测试）、原版 `<head>` 内联初始化脚本、`app/globals.css` 里的 `.warm` / `.high-contrast` 调色板与主题相关的类
- 为了「主题只作用在模块范围内」对基础层 `lib/theme/**`、`styles/**` 做的改动

没有 `未转写` 项。带偏差的见各行备注与文末「已知偏差汇总」。

## 通用约定（下表不再逐行重复）

- 一个源文件里有多个组件时拆成多个 `.vue`（主组件同名，其余 `<文件名>-<子名>.vue`）；类型、常量、纯函数放同名 `.ts`。导入组件必须写 `.vue`。
- 文案、Tailwind 类名、`aria-*` / `role` / `data-testid`、`id` 逐字与源一致。已用脚本把 8 个源文件里所有含中文的文案片段（去掉注释后按文件去重共 302 段）与目标文件逐段比对，无缺失。
- `@lucide/vue` 的图标不像 `lucide-react` 那样自动带 `aria-hidden`，装饰性图标都显式补了 `aria-hidden="true"`。
- 请求全部走 `@/core/request` 的 `atFetch`（或已转写的 hook / lib），没有直接 `fetch`。
- 原版的「问题行为」保留并在备注里写明，不顺手修。唯一的例外是会让配置在宿主里读不到的写法（`settings-dialog` 的缺省地址，偏差 15）。

## 一、主题方案

### 1. 约束与结论

| 约束 | 做法 | 验证 |
| --- | --- | --- |
| `html.dark` 只有宿主偏好设置一个写入方 | 本模块不写 `dark` 类、`data-theme`、`color-scheme`、根字号。要切明暗就调 `updatePreferences({ theme: { mode } })`；本模块当前的明暗从 `preferences.theme.mode` 推导（`auto` 时取系统偏好） | `theme-provider.test.ts`：never writes html.dark itself / follows the host / pushes the base |
| 高对比、暖色、企业主题、自定义颜色 / 圆角 / 间距 / 字体 / 背景真实生效，但只在模块范围内 | 标记写在 `<html>` / `<body>` 上（名字都是本模块自己的），变量写进一条受管规则 `html:root .at-root { … }`，所有样式规则都限定在 `.at-root` 里 | `apply.test.ts`、`theme-provider.test.ts`、`theme-tab.test.ts`（逐项改 → 断言作用域变量 / 标记 → 模拟刷新后仍在） |
| 首帧不闪 | `ensureThemeInstalled()` 第一次调用时**同步**应用一次（等价于原版内联脚本） | `theme-provider.test.ts`：applies synchronously on the first call and is idempotent |
| 公共接口固定 | `@/components/theme/theme-provider`（`.ts`）导出 `useTheme()`、`SYSTEM_THEME_ID`、`ensureThemeInstalled(options?)`，另有测试用的 `__resetThemeForTests()` | 类型检查 + 测试 |

### 2. 写到哪里

`.at-root` 出现在两处：模块页面根（`shell/at-page.vue`）和所有传送到 body 的弹层根（`components/ui` 的弹层根都带 `at-root at-ui-popup`）。两处都在 `<html>` 之内，所以「标记挂 `<html>`、规则限定 `.at-root`」对页面和弹层同时生效，对宿主其它页面无效。

| 内容 | 原版写在 | 现在写在 | 说明 |
| --- | --- | --- | --- |
| 明暗 | `html.dark`、`color-scheme` | 不写；经宿主偏好设置切换 | 见下节 |
| 当前主题 id | `html[data-theme]` | `html[data-at-theme]` | `data-theme` 是宿主内置主题的标记，不能占用 |
| 高对比 / 暖色 | `html.high-contrast` / `html.warm` | 同名类，仍在 `<html>` 上 | 类本身不带样式；调色板规则是 `.warm .at-root`、`.high-contrast .at-root`（`styles/tokens.css`） |
| 主题变量（`variables`） | `<html>` 内联 | `<style id="at-theme-scope">` 里的受管规则 `html:root .at-root {}`，用 CSSOM `setProperty` 逐条写 | 优先级 (0,2,1)，高于 `styles/tokens.css` 里的调色板规则，与样式表加载先后无关。不拼样式文本，导入的 JSON 里带 `}` 也逃不出规则 |
| 宿主的基础 token（`--primary`、`--background`、`--border` 等） | 完整颜色 | 换算成 HSL 三元组再写（`lib/theme/color.ts` 的 `toHslTriplet`，例：`#1677ff` → `215.02 100% 54.31%`） | 宿主消费处是 `hsl(var(--primary))`，直接写 `#1677ff` 会让整条声明作废 |
| 只有本模块有的变量（`--chart-*`、`--status-*`、`--sidebar-*`、`--at-*`） | `<html>` 内联 | 作用域规则里写一份，同时照原版内联在 `<html>` 上 | 挂在 body 下的取色探针也能读到；这些名字宿主没有定义 |
| 圆角 | `--radius` 内联 | 作用域内 `--radius: <n>rem` |  |
| 字号 | 根字号（所有 rem 一起缩放） | 作用域内 `--at-font-scale` + `--spacing: calc(<间距>rem * 比例)`；`html[data-at-font-scale]` 作标记，`styles/tokens.css` 里的 `html[data-at-font-scale] .at-root` 规则按比例缩放 `--text-xs`…`--text-9xl` 与 `font-size` | 改不了根字号，见偏差 3 |
| 间距 | `--spacing` 内联 | 作用域内 `--spacing` |  |
| 字体 | `font-family` 内联 | 作用域内 `font-family` 与 `--font-family`（宿主 `font-sans` 取后者） |  |
| 动画速度 | `html[data-animation-speed]` + body 类 | 同原版（`animate-none` / `animate-slow` / `animate-fast`） | 规则是 `.animate-none .at-root *` 等 |
| 背景效果 | `html[data-bg-type]` + body 类（`bg-gradient` / `bg-mesh` / `bg-noise` / `bg-particles`）+ `<html>` 内联效果变量 | 同原版 | 类仍加在 `<body>` 上当标记，背景画在 `.at-root.at-page` 上（偏差 9） |
| 表面透明度 / 模糊 | `html[data-surface-transparency]`、`data-backdrop-blur`、`--surface-transparency`、`--glass-blur`、`body.glass-surfaces` | 同原版 |  |
| 噪点 / 粒子密度 | `html[data-noise-opacity]`、`data-particle-density` | 同原版 |  |
| 自定义 body 类 | `<body>` 上加类 + `html[data-body-class]` 记账 | 同原版 | 切到不带 body 类的主题时清掉旧类 |

卸载（`clearTheme()`）只清本模块写过的东西：宿主偏好设置也在 `<html>` 上内联 `--primary` 等变量，不会被误删。

### 3. 明暗与宿主对齐

- 用户在本模块选主题（或企业配置下发默认 / 锁定主题）：按主题的 `base` 把宿主切到 `dark` / `light`；选「跟随系统」把宿主切到 `auto`。编辑当前自定义主题的「基础模式」同样推给宿主。
- 用户在宿主切明暗（或安装时两边不一致）：本模块跟随——选中主题的 `base` 对不上时改选内置的 `dark` / `light`（宿主是 `auto` 时改选「跟随系统」）。这一步只改本模块的选中项，不回写宿主，两边不会互相打架。
- 企业锁定：选中项不可改，也不把宿主改回去；锁定主题的变量照常生效，`resolvedTheme.base` 如实报告宿主当前明暗。
- 选中的主题 id 当前不存在（企业主题尚未加载等）：保留用户的选择，等定义到位后以宿主为准对齐一次。

### 4. 独立模式

`isStandalone()` 下也只给 `.at-root` 换肤，Vben 布局本身（顶栏、侧栏）不换。原因：要给布局换肤就得把变量写到 `<html>` 上，与嵌入模式是两套写法；而且宿主 `--primary-50..700`、antdv-next 的 JS token 都由宿主偏好设置派生，本模块覆盖 CSS 变量够不着。记为偏差 4。

## 二、对照表

### 主题

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| components/theme/theme-provider.tsx | components/theme/theme-provider.ts | `useTheme()` 返回 `theme` / `resolvedTheme` / `themes` / `setTheme` / `locked` / `loadingEnterprise`；选内置主题即时应用，不用刷新；自定义主题的变量应用到文档；选择持久化（`theme-store`），重新初始化后恢复；企业配置经 `GET /api/dashboard/theme`（`credentials: same-origin`）加载一次：404 / 非 2xx / 抛错都按「没有企业配置」处理，非法主题条目跳过并 `console.warn`；企业默认主题在用户选「跟随系统」时生效；企业锁定时强制用默认主题；`disableEnterprise` 不发请求直接按无企业配置处理；系统明暗偏好变化时「跟随系统」重新解析；固定主题不随时间 / 休眠改变 | 已转写-有偏差 | Provider 组件改为一次性安装 `ensureThemeInstalled()`（幂等）；`useTheme()` 未安装时自己安装而不是抛错（偏差 5）。明暗与宿主的对齐是新增逻辑（上文第 3 节）。企业锁定容忍宿主切明暗、未知主题 id 保留、安装时不一致以宿主为准（偏差 6） |
| components/theme/theme-provider.test.tsx | components/theme/theme-provider.test.ts | 原版 8 条全部转写（含 3 条「keeps…」回归用例）+ 补 14 条：宿主对齐、同步首帧、幂等、持久化重放、企业配置各分支 | 已转写-有偏差 | 共 22 条。两条随方案改了断言：`applies a custom theme variables inline` → 断言变量在模块作用域规则里；`useTheme throws outside a provider` → `useTheme installs the theme on first use instead of throwing`（偏差 5）。断言 `html.dark` 的地方改成断言宿主 `preferences.theme.mode`（`html.dark` 由宿主写，单测里不跑宿主的 DOM 同步） |
| app/layout.tsx 内联脚本 + lib/theme/init-script.ts | lib/theme/init-script.ts；运行时等价物是 `ensureThemeInstalled()` | 首帧前按持久化的主题打标记、写自定义变量 | 已转写-有偏差 | `buildThemeInitScript` 按新写法保留并有测试，但宿主 `index.html` 没有内联它；首帧不闪由 `ensureThemeInstalled()` 同步应用保证（偏差 8） |
| lib/theme/apply.ts | lib/theme/apply.ts | `applyTheme(theme)`：标记、变量、圆角、字号、间距、字体、动画速度、背景类型与效果变量、表面透明度、模糊、噪点、粒子、body 类；切主题时清掉上一个主题的全部痕迹；`clearTheme()` | 已转写-有偏差 | 写入位置见上文第 2 节；新增 `THEME_SCOPE_STYLE_ID`、`THEME_SCOPE_SELECTOR`、`getScopedDeclarations()` |
| （原版无） | lib/theme/color.ts | 完整颜色 → HSL 三元组（`toHslTriplet`）；自己算不出来的值（`color-mix(…)`、`var(…)`、颜色名等）退回 CSS 相对颜色语法 `from <颜色> h s l`，交给浏览器算；判断宿主 HSL token 与模块自有变量 | 新增 | 嵌入宿主所必需 |
| app/globals.css（`.warm`、`.high-contrast`、主题相关类） | styles/tokens.css、styles/classes.css | 暖色 / 高对比调色板；高对比的 `:focus-visible` 描边；动画速度修饰；渐变 / 网格 / 噪点 / 粒子背景；玻璃表面；背景效果生效时 `bg-background` 透明 | 已转写-有偏差 | 规则全部限定在 `.at-root` 内；基础 token 取值换成 HSL 三元组；背景画在页面根而不是 `<body>`（偏差 9）；Geist 字体变量指向宿主字体栈（偏差 10） |

### 设置弹窗

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| D/settings-dialog.tsx | D/settings-dialog.vue | 无 props，由 `useAgentTeamsStore().settingsOpen` 驱动；弹窗发出 `update:open(false)`（关闭按钮、Esc、点遮罩都走这一个回调）→ `closeSettings()`。Tab 顺序：管理、连接、（无状态部署才有）客户端、后端、外观、Beta功能、插件、更新，默认「管理」。挂载时探测 `GET /api/agentteams/mode`（`credentials: same-origin`），`authMode === 'stateless'` 才显示「客户端」tab，失败按否。**连接页**：L1（`userLevel >= 3`）显示「Controller 地址」输入框（`#controller-url`）与「重置为默认」按钮（草稿回到构建期缺省地址 `VITE_AT_CONTROLLER_URL`，没配就是空；只改草稿不保存），非 L1 显示说明文字；连接状态徽章（已连接 / 未连接）+ 检查中转圈；连接错误；已连接且有延迟时显示「连接延迟」；上次连接时间；Matrix Homeserver 只读框（取自基础设施接口）或两种提示；「自动重连」开关直接写 store；开启后出现「重连间隔 (秒)」输入（≥5 的整数才写入，换算成毫秒）；连接历史列表（成功 / 失败圆点、时间、地址、延迟、错误）。**底部**：「测试连接」按输入框里的草稿测，不保存——L1 且非空时请求 `/api/agentteams/healthz/?controllerUrl=<编码>`，否则 `/api/agentteams/healthz/`；响应体 `ok` → 测试成功，其它 → 响应异常，非 2xx → `HTTP <状态码>`，抛错 → 错误信息（非 Error 时「连接失败」）；测试中按钮禁用并转圈；结果块显示延迟、错误、测试地址与时间；改地址或点重置清掉结果。「保存」→ `setControllerUrl(草稿)` + `closeSettings()`。**Beta功能**：「任务看板」开关直接写 store。**后端**：`BackendTab` + `SpeechSettings`（`canManage = isL1`）。**外观**：`ThemeTab`。**插件**：懒加载的插件广场（加载中显示「加载插件…」）+ `PluginsTab`；广场的 `navigate` → `navigateFromSettings`。**更新**：`UpdateTab` | 已转写-有偏差 | `lazy` + `<Suspense>` → `defineAsyncComponent`（`loadingComponent` 同一句文案，`delay: 0`）。`handleOpen(true)` 分支原版就不会触发（受控弹窗只在关闭时回调），所以未保存的地址草稿和测试结果在关闭重开后仍在——保留；弹窗内容关闭即销毁，重开回到「管理」tab，与原版一致。模式探测与连接测试走 `atFetch`。缺省地址去掉了原版的 `typeof process !== 'undefined' &&` 判断（偏差 15）。**依赖别的任务的文件**：`D/sections/plugins/plugin-gallery.vue` 目前不存在（见「需要配合的事项」） |
| D/settings-dialog.test.tsx | D/settings-dialog.test.ts | 原版 2 条（没有「模块」tab / 模块更新入口；保留既有 tab 集合）+ 补 15 条：随 store 开合（关闭只测了关闭按钮这一条路径）、tab 顺序与各 tab 内容、懒加载占位、重开回到「管理」且草稿仍在、「客户端」tab 门控（两向）、保存后新地址进 store + 持久化 + 后续 `checkConnection()` 请求带新地址、测试连接各分支、重置为空、配了构建期缺省地址时重置回到它、非 L1、状态显示、Homeserver、自动重连与间隔、任务看板开关 → 导航项可见性 | 已转写 | 用真实 store 而不是替身，才能验证「保存后生效」。**当前在默认 vitest 配置下跑不起来**：缺 `plugin-gallery.vue`，Vite 解析导入失败（`vi.mock` 不能替不存在的文件解析路径）。用仓库外的临时配置把这一个路径解析成虚拟模块后 17 条全过；文件落地后无需改动即可在默认配置下运行 |

### 各 tab

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| ST/management-tab.tsx | ST/management-tab.vue、ST/management-tab.ts | 标题「运行与治理」+ 说明「查看系统运行情况与操作记录。」；入口按钮 = `navItems.filter((item) => (!workspaceMenuFor(item.id) \|\| item.id === 'tracing') && isNavItemVisible(item, undefined, true, userLevel))`，即没有归进工作台菜单的内置入口加上 tracing，再按任务看板开关与用户级别过滤；每个按钮带图标与 `item.label`，点击 → `navigateFromSettings(item.id)`：先 `closeSettings()` 再 `setActiveSection(section)`。下面挂 `PluginNavItems`（`active-section` 取当前 section，`collapsed = false`），它的 `nav-click` 同样接 `navigateFromSettings` | 已转写 | `navigateFromSettings` 放在 `.ts`，设置弹窗的插件广场共用 |
| ST/management-tab.test.tsx | ST/management-tab.test.ts | 原版 3 条：点「审计」切页并关设置；插件页面入口可达；上游 tracing 入口可达。补 1 条：非管理员看不到管理员入口 | 已转写 | 共 4 条 |
| ST/backend-tab.tsx | ST/backend-tab.vue、ST/backend-tab.ts | **读取**：进入时 `GET /api/agentteams/setup/backends/`（`cache: 'no-store'`）回填每个后端内网 / 外网两个槽位的地址、认证方式（服务自身认证 / Basic / Bearer）、用户名；已存秘密不回显，输入框占位「已保存 · 留空保持」并带「凭据已保存」徽章；嵌入式探测健康且未配内网地址时预填内置默认并标「嵌入式探测」；必需后端没有任何候选地址时标「无可用地址（影响登录/数据面）」。切认证方式：只有同类型的已存秘密才允许留空保持。**测试**：每个后端卡片一个「测试」按钮（`aria-label="测试 <名称>"`；测试中或两个槽位都空时禁用）→ `POST /api/agentteams/setup/backends/test/`，体 `{ backends }`，带草稿地址与凭据，未改的秘密发 `***`；失败提示「测试失败（HTTP n）」/「测试无结果返回」/「测试请求失败（网络错误）」；成功把结果行并入：三态图标、`<延迟>ms · 说明`、地址、「在生效」徽章，以及「当前候选顺序：a → b · 生效：x」。**保存**：「保存配置」先过 `validateDraft`（「Basic 认证需要填写用户名」/「请填写网关密码」/「请填写网关 Bearer token」，拦住不发请求）→ `POST /api/agentteams/setup/backends/`；秘密留空发 `***` 保持旧值；切回「服务自身认证」保存为纯 URL（清凭据）。`res.ok && data.ok` 时：重新读取回填（这次不做嵌入式预填）、**失效 `['agentteams-infrastructure']` 查询**、自动跑一轮测试，并按返回的 `switched` / `effective` 出提示「…：已切换到最快可达地址」/「…：当前生效地址已是最快，保持不变」。失败显示 `data.error`，没有则「保存失败（HTTP n）」；请求抛错显示「保存请求失败」；失败时不重读、不失效、不自动测试。任何编辑都会清掉「已保存」、错误、切换提示和该后端的测试结果行 | 已转写 | 保留的原版行为：手动「测试」成功也会置 `saved`，于是显示「已保存，立即生效」；首次读取失败时一直停在加载态（原版没有重试入口，也没有「刷新」按钮）。说明段落加了 `prettier-ignore`（`<code>` 紧贴中文标点，自动折行会把标签拆开，与 `vue/html-closing-bracket-newline` 互相改写），文字与原版逐字一致 |
| ST/backend-tab.test.tsx | ST/backend-tab.test.ts | 原版 5 条：回填已存 Basic / Bearer；秘密留空发 `***`；切回服务自身认证存为纯 URL；测试带草稿凭据；Basic 无秘密拦住保存。补 4 条：**保存生效**（用真实 `useInfrastructure()` 订阅同一查询，保存后断言查询被失效并**重新请求**，并按 `switched` / `effective` 出提示）；保存失败不重读 / 不失效 / 不自动测试；嵌入式预填 + 必需后端告警 + 空地址不能测；切认证方式时的留空保持规则 | 已转写 | 共 9 条 |
| ST/client-config-tab.tsx | ST/client-config-tab.vue | 仅无状态部署显示（由 `settings-dialog` 门控）。**Matrix 账号**：已登录时显示用户 id、服务器 / 设备与「已登录」徽章，否则显示未登录提示。「撤销此设备（退出登录）」：撤销中或没有设备 id 时禁用（没有设备 id 时另有说明文字）；点击 → `window.confirm` → `POST /api/matrix/delete-devices`，头 `Authorization: Bearer <accessToken>`，体 `{ homeserver, deviceId }` → 成功后 `logout()` 并 `window.location.replace(entryUrl())`；失败显示 `data.error`，没有则「撤销失败 (HTTP n)」，会话保留。**地址配置**：从 `at_cfg` 回填「Matrix 服务器地址」「Controller 地址」（多行文本框，一行一个）、「Controller 管理员 token」（密码框）、SGLang 勾选框 + 地址文本框（勾选后才出现、才参与校验与保存）。「保存地址配置」：逐条校验，非法时提示「Matrix 地址 x：<原因>」/「地址 x：<原因>」且不落盘；通过后 `updateClientConfig(…)`，显示「已保存（数据面请求立即生效）」 | 已转写-有偏差 | 撤销成功后跳 `entryUrl()`（宿主里的模块入口）而不是原版的 `/`（偏差 11） |
| （原版无测试） | ST/client-config-tab.test.ts | 补 8 条；其中「保存后生效」断言 `getSessionAdapter().getAuthHeaders()` 带上新 Token，清空后回退 Matrix 凭据 | 新增 |  |
| ST/plugins-tab.tsx | ST/plugins-tab.vue | **列表**：名称、版本、状态徽章（已安装 / 加载中 / 运行中 / 已停用 / 错误）、来源徽章（只有「内置」与「URL」两种）、说明、错误行；未就绪显示「正在发现并加载插件…」，就绪且为空显示「暂无插件」。**开关**（`aria-label="启用插件 <名称>"`，操作中禁用）：启用 → `pluginManager.enable`，之后记录状态是错误则 toast「插件激活失败: …」，否则成功 toast；停用 → `pluginManager.disable` + toast。**从 URL 安装**：输入框「从 URL 安装插件」+「安装」→ `pluginManager.installFromUrl(url)`；成功 toast 并清空输入，失败 toast 且保留输入。**上传 zip**：「选择插件包（zip）并安装」→ `POST /api/dashboard/plugins`（`FormData` 字段 `file`，`credentials: 'same-origin'`）；失败提示 `data.error`，没有则「上传失败: HTTP n」；没有返回地址提示「服务端未返回 manifestUrl」；成功后 `installFromUrl(manifestUrl, { persist: false })`。**下载清单**（按钮 `title="下载 plugin.json"`）：生成 `<id>-<version>.plugin.json` + toast。**重新加载 / 卸载**：只有 `source.kind === 'url'` 的插件有；内置插件没有 | 已转写 | 保留的原版行为：`pluginManager.enable` 自己抛错时没有 toast（原版只有 try / finally）。上传的插件卸载时的服务端删除在 `pluginManager` 里面（不在这个 tab），测试里断言了它被调用。zip 上传依赖后端接口（偏差 12） |
| （原版无测试） | ST/plugins-tab.test.ts | 补 10 条（见左列各分支），断言落在扩展点仓库、持久化内容、请求上 | 新增 |  |
| ST/speech-settings.tsx | ST/speech-settings.vue | prop `canManage`。非管理员：只显示「请联系管理员配置百炼语音服务。」，不出表单、不发请求。管理员：进入时 `GET /api/agentteams/speech/config`（`cache: 'no-store'`），期间显示「加载语音配置…」；字段「百炼 API Key」（密码框，占位随 `apiKeyConfigured` 变，已存的密钥不回显）、「语音服务地址」、「语音识别模型」。「保存语音配置」（保存中或地址 / 模型为空时禁用）→ `PUT` 同一地址，体 `{ baseUrl, model, apiKey? }`（密钥输入非空才带，留空即保持已存值）；成功后清空密钥输入并显示「已保存，立即生效」，改任一字段清掉这句提示。「移除 API Key」（没有已存密钥时禁用）→ `PUT { baseUrl, model, clearApiKey: true }`，用的是已存的地址与模型而不是草稿。读取失败：显示 `role="alert"` 的错误与「重新加载语音配置」按钮 | 已转写 |  |
| ST/speech-settings.test.tsx | ST/speech-settings.test.ts | 原版 4 条：保存后清空密钥输入；普通保存保持已存密钥 + 显式移除；非管理员不出表单、不读凭据；读取完成前不能保存 + 读取失败可重试。补 1 条：保存后再编辑清掉「已保存」提示 | 已转写 | 共 5 条 |
| ST/theme-tab.tsx | ST/theme-tab.vue、ST/theme-tab-card.vue、ST/theme-tab-icon.vue、ST/theme-tab-editor.vue、ST/theme-tab.ts | **主题列表**：「跟随系统」卡片 + 全部可选主题卡片（文字取 `nameZh \|\| name`，徽章「内置」/「企业」/「自定义」）；当前项高亮；点击即 `setTheme` 并应用。企业锁定时显示「企业配置已锁定主题切换」，卡片、「新建」、「导入 JSON」、删除按钮禁用（「导出」不禁用，原版如此）。**新建**：id 取 `slugifyThemeId('my-theme', 已占用)`，名称「我的主题」，`base` 取当前 `resolvedTheme.base`，变量取 `DARK_PRESET` / `LIGHT_PRESET`，`radius 0.625`、`fontSize 16`；加入并选中，toast「已创建自定义主题，现在可以调整各项参数」。**导入 JSON**（隐藏的文件输入，`aria-label="导入主题配置文件"`）：解析校验 → 加入并选中，toast「主题「x」导入成功」；失败 toast `ThemeConfigError` 的消息（如「文件不是合法的 JSON」），其它异常 toast「导入失败」。**自定义主题列表**：每行图标、名称、「暗色底」/「亮色底」徽章；「导出」只出现在当前选中的那一行 → 下载 `agentteams-theme-<id>.json`；每行都有删除按钮（`aria-label="删除主题 <name>"`）→ `removeCustomTheme`（删的是当前选中项时回退到 `light`）+ toast「已删除自定义主题」；没有自定义主题时显示空状态文字。**编辑器**（只在选中的是自定义主题时出现，`data-testid="theme-editor"`）：主题名称；基础模式（改了会把宿主切到对应明暗）；快速配色方案（翠绿 / 深海 / 琥珀 / 紫罗兰 / 石板，toast「已应用配色方案」）；分组颜色（取色器 + 文本框，值不是 `#rrggbb` 时取色器显示 `#888888`）；视觉效果：动画速度、背景效果（纯色 / 渐变 / 网格 / 噪点 / 粒子）、渐变方向 + 3 个渐变颜色（仅渐变 / 网格）、噪点透明度（仅噪点）、粒子密度（仅粒子）；表面透明度与毛玻璃模糊；排版设置：字体风格；布局参数：圆角大小 / 字号 / 间距基准；高级选项：自定义 Body 类名（清空即移除）。每次改动即时写 store 并应用 | 已转写-有偏差 | 7 处滑块的强调色类 `accent-[var(--primary)]` → `accent-[hsl(var(--primary))]`（宿主 `--primary` 是三元组，偏差 13）。保留的原版行为：渐变色数组按下标直接赋值可能产生空位；名称清空时回退显示 `name`；锁定只靠按钮禁用，编辑器本身不锁 |
| ST/theme-tab.test.tsx | ST/theme-tab.test.ts | 原版 8 条 + 补 19 条：每一类编辑项「改 → 作用域变量 / 标记变化 → 模拟刷新（重置安装 + 从 localStorage 重放 store + 重新安装）后仍在」；导入导出；删除回退；企业锁定 | 已转写 | 27 条。原版断言 `html.dark` 的用例改成断言宿主偏好模式 |
| ST/update-tab.tsx | ST/update-tab.vue | 显示页面自己的版本、构建号前 16 位、构建时间；「检查更新」触发检查，检查中禁用并转圈；「已是最新版本」；页面落后于服务器：显示新版本号、服务器构建号与时间、「立即更新」→ `applyUpdate()`；上游有新版本：L1 显示说明 +「热更新」→ `updateContainer()`，非 L1 显示联系管理员的提示；热更新进行中的提示；错误信息 | 已转写 | 逻辑全在已转写的 `hooks/use-update-check`。能否真的检查 / 热更新取决于后端（偏差 12） |
| （原版无测试） | ST/update-tab.test.ts | 补 5 条：各阶段显示、按钮接线、热更新按钮只给 L1 | 新增 | hook 用替身 |

## 三、已知偏差汇总

1. **主题标记改名**：`html[data-theme]` → `html[data-at-theme]`。`data-theme` 是宿主内置主题的标记。依赖旧属性名的选择器 / 探针要改。
2. **不写 `html.dark` / `color-scheme`**：明暗经宿主偏好设置切换。后果：在本模块选主题会改变宿主其它页面的明暗（这是「唯一写入方」的必然结果）；在宿主切明暗会让本模块的选中项改成内置 `dark` / `light`（或「跟随系统」）。
3. **字号是作用域内模拟**：原版改根字号，所有 rem 一起缩放。这里缩放文字档位（`--text-*`）与间距基数（`--spacing`）；圆角、`--container-*`、写死的任意 rem 值不跟着缩放。
4. **独立模式也只给 `.at-root` 换肤**：Vben 布局（顶栏、侧栏）不跟主题走。
5. **`useTheme()` 不抛错**：原版在 Provider 外调用会抛错；这里未安装时自动安装。
6. **宿主对齐带来的三种新情况**：企业锁定主题下宿主被切到另一种明暗 → 变量照常生效，`resolvedTheme.base` 报告宿主当前明暗；持久化的主题 id 当前不存在 → 保留选择；安装时持久化的固定主题与宿主明暗不一致 → 本模块跟随宿主（改选内置主题）。
7. **antdv-next 的 JS token、宿主 `--primary-50..700` 不随作用域变量变**：它们由宿主偏好设置派生。直接用 antdv-next 组件默认色的地方不会跟自定义主色走；`components/ui` 包装层用的是 CSS 变量，会跟。
8. **内联初始化脚本未接入宿主 `index.html`**：`buildThemeInitScript` 保留可用，首帧由 `ensureThemeInstalled()` 同步应用保证。模块样式表本身是进页面才加载的，提前打标记没有额外收益。
9. **背景效果画在页面根上**：渐变 / 网格 / 噪点 / 粒子画在 `.at-root.at-page`，不是整个 `<body>`；`<body>` 上的类只当标记。挂在 `<body>` 上、不在 `.at-root` 里的取色探针读到的是宿主调色板（模块自有变量除外，它们在 `<html>` 上有内联）。
10. **Geist 字体未加载**：`--font-geist-sans` 指向宿主字体栈，`--font-geist-mono` 指向系统等宽。
11. **客户端 tab 撤销设备后的去向**：`entryUrl()`（宿主里的模块入口），不是站点根 `/`。
12. **依赖后端能力的入口**：检查更新 / 热更新用 `/api/dashboard-build`、`/api/self-update`（原版由 Next 服务端提供）；插件 zip 上传与服务端卸载用 `/api/dashboard/plugins`；企业主题用 `/api/dashboard/theme`。纯前端部署下后端没有这些路由时：更新 tab 报「检查更新失败」、zip 上传提示服务端错误、企业主题按「没有企业配置」处理。前端行为已按原版转写并有测试，**真实后端联调未做**。
13. **`accent-[var(--primary)]` → `accent-[hsl(var(--primary))]`**：主题编辑器的滑块强调色。
14. **Vue 文本节点空白折叠**：模板里文字与行内标签之间跨行时保留一个空格（JSX 会去掉）。块级元素边界上不可见；断言一律先折叠空白。
15. **设置弹窗的缺省 Controller 地址去掉了 `typeof process` 判断**：原版写 `typeof process !== 'undefined' && process.env.NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL`。宿主构建只替换完整的 `process.env.NEXT_PUBLIC_*` 成员表达式（见 `core/env.ts`），浏览器里没有 `process`，保留那层判断会让 `VITE_AT_CONTROLLER_URL` 永远读不到、「重置为默认」永远回到空。有测试钉住。

## 四、需要配合的事项

- **外壳（B2a）**：在模块页面与登录页的 setup 里调用 `ensureThemeInstalled()`；全局挂一个 `<SettingsDialog />`（`D/settings-dialog.vue`，无 props）。写本文档时（2026-11-30）看到的接线：`shell/at-page.vue` 在 setup 里调用了 `ensureThemeInstalled()`（登录门 `entry-gate-view.vue` 也渲染在它里面），`D/agent-teams-dashboard.vue` 挂了 `<SettingsDialog v-if="shellActive" />`。这两处不是本任务的文件，只做了静态确认，没有在浏览器里跑整页验证。
- **插件广场所属任务**：提供 `D/sections/plugins/plugin-gallery.vue`——默认导出的 SFC，事件 `navigate(section: string)`（对应原版 `onNavigate`）。文件落地前：`settings-dialog.vue` 的类型检查报 TS2307，`settings-dialog.test.ts` 在默认配置下无法收集，构建也会在这个导入上失败。
- **主控**：`components/ui/dialog/dialog.test.ts` 的「扫描覆盖到实际调用方」要求 `D/` 下弹窗标签数 > 40，`D/` 下一有 `.vue` 就启用；页面未全部落地前会失败（最后一次运行扫到 2 处：`expected 2 to be greater than 40`），与本任务对 `lib/theme` / `styles` 的改动无关。
- **取色探针**：需要读主题基础色（`--primary`、`--background` 等）的探针元素要放在 `.at-root` 里面。
