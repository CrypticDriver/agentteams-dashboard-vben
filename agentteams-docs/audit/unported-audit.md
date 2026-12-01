# 漏项审计：原版有、目标没有对应物的东西

- 快照时间：2026-11-30 22:40 UTC 左右。审计期间仍有别的任务在改目标工程（C4e chat room、C7c team-agents/resources、D1 e2e），本文是这一刻的快照。
- 原版：`ref/dashboard/src`（下称 `S`）；目标模块根：`apps/web-antdv-next/src/agentteams`（下称 `M`）；目标应用：`apps/web-antdv-next`（下称 `A`）。
- 本次审计只读，除本文件外没有改任何文件。

## 方法与没查完的范围（先读这一段）

| 项 | 怎么查的 | 局限 |
| --- | --- | --- |
| 源文件对应关系 | 脚本按 PORTING-GUIDE §1 的规则（同名 `.vue` / 同名 `.ts` / `<原名>-<子组件>.vue` / `ui/<name>/` 目录）把 `S` 的每个文件映射到 `M`，无对应物的 78 个逐个人工归类 | 「有对应物」只表示文件在，不表示文件内容逐行等价 |
| 是否被挂载 | 两边各建 import 图，从入口算可达性（原版入口：`app/layout.tsx`、`app/page.tsx`、`app/replay/[id]/page.tsx`、`app/tracing-demo/page.tsx`；目标入口：`views/agentteams/**`、路由模块、`bootstrap.ts`、`shell/section-registry.ts` 的 `SECTION_FILES`） | 只到文件级：文件被 import 不等于模板里真的渲染。关键入口组件另做了挂载点逐项对照（第 4 节），但 `v-if` 条件、props 是否等价没有逐条核 |
| 导出符号 | `lib/**`、`hooks/**` 全量、`components/**`、`plugins/**` 全量，按**名字**比对 | 没有比对函数体、签名、返回值 |
| 测试 | 按文件名找同名目标测试；没有同名的逐个找顶替者，用 `it(` 条数与用例标题判断，部分读了断言 | 「已顶上」是按用例标题和抽读断言判断的，不是逐条断言比对；有同名测试的 280 个文件只查了条数是否缩水，没有逐条读 |
| 弹层 / 标签 | 对每对文件比 `Dialog/Drawer/Sheet/Popover/Tooltip/Select/DropdownMenu` 等标签的出现次数和 JSX 自定义标签集合 | 机械比对，只看了差分出来的 6 处 |
| 静态资源 | `public/` 全部 4 个文件 + 构建期生成的语音资源，`cmp` 比对并查引用方 | 无 |

审计过程中在仓库外建过一个临时分析脚本 `/tmp/at-audit/graph.py`（字面上超出了「只新建这一份文档」），已在结束前删除，仓库内无残留。

口径数字：`S` 下 `.ts/.tsx/.css/.json` 共 1198 个；去掉 `app/api/**`、`middleware*`、`instrumentation.ts` 后 903 个（其中测试及测试辅助 321 个）。无对应物 78 个 = 非测试 38 + 测试 40。原版测试文件 430 个（服务端 110），目标 `M` 下测试文件 382 个。

---

## 0. 需要动作的条目（按影响从大到小）

| # | 条目 | 类型 | 影响 | 建议动作 | 详见 |
| --- | --- | --- | --- | --- | --- |
| 1 | 宿主模式下菜单未读数字 / 红点没有接入：`shell/nav-badges.ts` 只被 `shell/standalone-layout.vue` 引用，宿主布局没有任何引用；`host-menu.md` §6 只有接入说明 | 入口 / 挂载 | 嵌入宿主时用户看不到原版侧栏上的未读与待办提示 | 需挂载（由宿主布局按 `host-menu.md` §6 接入，并补一条验证） | 4.3 |
| 2 | 无障碍（axe）测试整类没有：`components/dashboard/a11y-axe.test.tsx`（7 个扫描 + 三主题状态色对比度）、`workers/worker-card.a11y.test.tsx`（2 条）。目标没有任何 axe 用例，`axe-core` 也不在目标依赖里 | 测试 | 无障碍回归没有任何自动把关 | 需补测试（要先加依赖，属主控决定） | 3.2 |
| 3 | `lib/ux-adapt.test.ts`（22 条：44px 触控目标、窄屏抽屉全屏、语义色 token、焦点环、文件页 375 宽）没有迁，也没有别的测试顶上 | 测试 | 触控 / 响应式契约无把关 | 需补测试（原测试是对源码做静态扫描，需按 `.vue` 改写） | 3.2 |
| 4 | `lib/theme/contrast.test.ts`（四主题文本对比度 AA、状态色在卡片底色上的对比度、`@theme inline` 映射）没有迁；目标没有任何读 `styles/tokens.css` 的测试 | 测试 | 主题 token 改坏不会被发现 | 需补测试（基础色由宿主提供，改写成只验 `--status-*` 与 `tailwind-theme.css` 映射） | 3.2 |
| 5 | 删除锁：`sections/resource-deletion-lock.test.tsx` 的 Team 半边（「删除中只保留团队详情可用」）目标完全没有测试；Worker 半边 `worker-card.test.ts` 只断言了遮罩、状态文案、「选择」按钮禁用，没断言「详情仍可点、更多操作禁用」 | 测试 | 删除中的卡片被误操作不会被测试拦住 | 需补测试 | 3.2 |
| 6 | `app/tracing-demo/page.tsx`（演示开关页，带独立标题区的 `TracingSection`）目标没有路由，文档里也没有「不移植」的决定，只有 inventory 02 一句「可做成无布局路由或不移植」 | 源文件 | 低（仅 `AGENTTEAMS_TRACING_DEMO=true` 时可见） | 主控二选一：转写为无布局路由，或在 parity 里记为「不移植」 | 1.3 |
| 7 | 首帧主题脚本没有接入：`lib/theme/init-script.ts` 已拷贝且有测试，但 `A/index.html` 和任何运行时代码都没用它 | 源文件 / 挂载 | 刷新时可能先闪一下默认主题再切到用户主题（没有实际起页面验证） | 需挂载，或确认宿主自己的主题初始化已等效后记为偏差 | 1.2 |
| 8 | 页面标题 / 描述 / 图标没沿用原版：`index.html` 的 description 还是 Vben 默认英文，图标是 Vben 的 `favicon.ico`（原版 `agentteams-logo.svg`）；标题为 `AgentTeams`（原版「AgentTeams Dashboard - AI 集群管理面板」） | 源文件 | 低，仅独立模式有意义 | 主控决定；独立模式建议补齐 | 1.2 |
| 9 | `core/session.ts` 没有专门测试。原 `client-auth-fetch.test.ts` 里「无凭据返回 null」「登出后忽略陈旧 matrix token」两条在目标没有直接断言 | 测试 | 低（优先级逻辑有一处间接覆盖） | 需补测试（小） | 3.3 |
| 10 | 语音识别模型与 wasm 不进 git（`A/public/speech/` 被忽略），靠 `pnpm prepare:speech` 生成。本机已有，换机器 / CI 构建会缺 | 静态资源 | 没跑脚本的环境里语音输入不可用 | 在部署 / CI 清单里注明（无代码动作） | 5 |
| 11 | 回放页改为走 `GET /api/agentteams/replay/export?id=`，需要真实 BFF 把这个读接口放进公开路径；审计兜底改成了有等级门的 `useAuditEvents` | 源文件 | 真实后端不配合时公开回放链接打不开 | 后端 / 联调清单跟进（C9c 已记录） | 1.2 |
| 12 | parity 文档有三处已过时：C7b 第 44、62 行「入口卡图片缺失」（资源已补）；C8b「`HitlInboxCard` 无人挂载」（现已挂在 `overview-section.vue`）；C4b 的 `it.todo`（已补回） | 文档 | 误导后续验收 | 更新文档 | 4.2、5 |
| 13 | `lib/motion.test.ts`（3 条）、`hooks/use-nacos-events.test.ts`（4 条）没有迁。被测对象在原版和目标都没有任何生产引用 | 测试 | 无 | 可不处理（要补也很小） | 3.2 |

不在上表里的都是「无需处理」或「存疑」，后者见第 7 节。

---

## 1. 源文件级

### 1.1 仅服务端（c 类）——无需处理

下面 30 个 `lib` 文件加 `instrumentation.ts` 在目标没有对应物。import 图确认：它们的非测试引用者只有 `app/api/**`、`middleware.ts`、彼此、或服务端组件 `app/replay/[id]/page.tsx`。

`lib/address-probe.ts`、`agentloop-server.ts`、`agentspec-fetcher.ts`、`api-auth.ts`、`approval-docker.ts`、`audit-log.ts`、`audit-normalize.ts`、`backend-config.ts`、`backend-url-resolve.ts`、`build-id.ts`、`dashboard-session.ts`、`homeserver-allowlist.ts`、`hotfix.ts`、`minio-client.ts`、`model-probe-url.ts`、`nacos-fetcher.ts`、`nacos-sync-engine.ts`、`observability-config.ts`、`observability-controller.ts`、`plugins/server-package.ts`、`server-auth.ts`、`skill-center-config.ts`、`skill-center-storage.ts`、`speech-config.ts`、`static-identity.ts`、`static-mode.ts`、`tracing-access.ts`、`tracing-error.ts`、`tracing-scope.ts`、`worker-restart.ts`。

其中三个被客户端代码**仅以类型**触达，已核对类型在目标有着落：

| 原文件 | 客户端引用者（只 `import type`） | 目标着落 | 动作 |
| --- | --- | --- | --- |
| `lib/audit-log.ts`（`AuditEventRecord`） | `app/replay/[id]/replay-timeline.tsx` | 改用 `hooks/use-audit-events` 的 `AuditEvent`（`components/replay/replay-timeline.ts`、`replay-page.ts`）；两个类型的字段是否一致没有逐字段比 | 无需处理 |
| `lib/observability-config.ts`（`ObservabilityView`） | `sections/tracing-settings-dialog.tsx` | 内联到 `sections/tracing-settings-dialog.ts` | 无需处理 |
| `lib/nacos-sync-engine.ts`（`SyncEvent`） | `hooks/use-nacos-events.ts`（该 hook 两边都无生产引用） | 目标 hook 内自带 | 无需处理 |

### 1.2 有意替代（b 类）

| 原文件 | 目标替代物 | 是否覆盖对外行为 | 证据 | 动作 |
| --- | --- | --- | --- | --- |
| `lib/client-auth-fetch.ts` + `components/client-auth-installer.tsx` | `core/request.ts`（`atFetch`）+ `core/session.ts`（会话适配器） | 覆盖。三个文件全文对读：数据面判定、Bearer 优先级（`at_cfg.controller_token` 先于 matrix token）、`x-agentteams-homeserver` 注入、401 后探测 `/api/auth/session` 加响应体标记、10 秒弹回防抖、先清服务端会话再清浏览器凭据，逐段一致 | 差异：不再补丁 `window.fetch`，只有经 `atFetch` 的请求受益——已查 `M` 内除 `core/request.ts` 外无裸 `fetch(`；会话失效后留在当前地址而不是回 `/`（B2a §2.3 已记录）；新增并发 401 只弹一次 | 无需处理（测试缺口见 3.3） |
| `lib/query-provider.tsx` | `core/query-client.ts`（`installAgentTeams` 里装） | 覆盖 | B2a | 无需处理 |
| `app/layout.tsx`、`app/page.tsx` | `installAgentTeams` + `shell/at-page.vue` + `shell/entry-gate(-view).vue` | 入口分支覆盖：登录页、无状态登录页、后端配置页、初始化向导都由 `shell/entry-gate-view.vue` 挂载。**没覆盖**的是 `layout.tsx` 里三样：首帧主题脚本、页面 metadata（标题 / 描述 / 图标）、Geist 字体 | `A/index.html` 第 7、15、16 行；`styles/tokens.css` 里 `--font-geist-sans: var(--font-family)` 有注释说明不加载 Geist | 见汇总 #7、#8；字体为已注明的有意偏差 |
| `app/globals.css`（541 行） | `styles/{index,tokens,classes,a2ui,tailwind-theme}.css` | 覆盖。选择器里的类、`@keyframes` 无缺；`--status-*` 在 `:root/.dark/.high-contrast` 的值与原版一致；缺的变量只有 `--color-*` 基础色、`--font-sans/mono`、`--radius*`，由宿主 Tailwind 主题提供（`tailwind-theme.css` 注明不改宿主已有的键） | 类名、变量名、keyframes 名的集合差分 | 无需处理 |
| `app/replay/[id]/page.tsx`、`replay-timeline.tsx` | `components/replay/replay-page.{ts,vue}`、`replay-timeline.*`，路由 `replay` | 页面覆盖；数据来源从服务端读盘改为接口（见汇总 #11） | C9c；新测试 `replay-page.test`、`replay-timeline.test` | 页面无需处理；后端跟进 |
| `components/ui/sonner.tsx`（`<Toaster>`） | `core/toast`（底层 antdv-next）。`ui/sonner/{Toaster.vue,index.ts}` 存在但无人引用 | 提示能弹；位置、样式随 antdv-next，不是 sonner | B2a §2.4 | 无需处理 |
| `lib/search-context.tsx`（`SearchProvider`） | `lib/search-context.ts`（`provideSearch()`），外壳里与应用级运行时双向同步 | 覆盖 | `agent-teams-dashboard.vue` 第 108–125 行 | 无需处理 |
| `components/theme/theme-provider.tsx` | `components/theme/theme-provider.ts`（`ensureThemeInstalled`） | 运行时切换覆盖；首帧脚本没接（#7） | — | 见 #7 |
| 原版外壳里的常驻 hook（轮询、Matrix 长轮询、插件系统、阶段监视、待办统计等 12 个） | `core/runtime.ts` | 按名字核对 12 个 hook 都在 `core/runtime.ts` 里调用 | 只核了「调用存在」，没核启停时机 | 无需处理 |

### 1.3 确实没有对应物（a 类）

| 原文件 | 目标 | 证据 | 动作 |
| --- | --- | --- | --- |
| `app/tracing-demo/page.tsx` | 无 | `A/src` 与 mock 里搜不到 `tracing-demo` / `TRACING_DEMO`；docs 只有 inventory 02 第 356–358、1364 行提及 | 主控决定：需转写或记录不移植（汇总 #6） |
| `public/robots.txt` | 无 | 不被客户端引用 | 无需处理（独立部署要防收录时再加） |

除此之外没有发现「原版可达、目标完全没有」的客户端源文件。目标里没有搜到占位实现或 `TODO` 标记的空壳文件。

### 1.4 正由别人转写（d 类）——单列，不算漏项

快照时刻这些文件在目标都已存在，最近修改时间在 21:55–22:37 之间，仍在变动，没有做内容核对。

| 原文件 | 目标现状 | 测试条数（原 → 目标） |
| --- | --- | --- |
| `chat/ChatRoom.tsx` | `ChatRoom.vue` + `ChatRoom.ts` | 13 → 13 |
| `chat/ChatSection.tsx` | `ChatSection.vue` + `ChatSection.ts` | 23 → 23 |
| `chat/ChatPanel.tsx` | `ChatPanel.vue` | 2 → 2 |
| `chat/ChatStore.tsx` | `ChatStore.ts` | — |
| `chat/index.ts` | `index.ts`（两边都无人引用） | — |
| `chat/agent-conversation.module.css` | 同名 | — |
| `team-agents/team-agents-section.tsx` | `team-agents-section.vue` + `.ts` + 9 个 `team-agents-section-*.vue` | 21 → 37（含新增的 `.save.test.ts`） |
| `team-agents/interactive-team-topology.tsx` | `.vue` + `.ts` + `-member-ensure-ready-button.vue` | 14 → 14 |
| `team-agents/team-agents-logic.ts` | 同名 | 15 → 15 |
| `sections/resources-section.tsx` | `resources-section.vue` | 3 → 3 |

目标这些测试里没有 `.todo` / `.skip`。

### 1.5 目标里有文件但没有任何地方引用

这类最容易被当成「已转写」。按原版是否在用分成两组。

**(1) 原版在用、目标有意不渲染（已有文档记录）**

| 目标文件 | 原版用途 | 目标由谁代替 | 遗留偏差 | 动作 |
| --- | --- | --- | --- | --- |
| `components/dashboard/sidebar.vue`、`mobile-sidebar.vue`、`workspace-navigation.vue` | 侧栏 / 移动抽屉 | Vben 菜单 + `shell/standalone-menu.ts` + `shell/nav-badges.ts` | 见 4.3 | 见汇总 #1 |
| `components/client-auth-installer.vue` | 安装 fetch 补丁 | `core/runtime-context.ts` 惰性安装会话适配器 | 无 | 无需处理 |
| `components/ui/sonner/Toaster.vue`、`index.ts` | 提示容器 | `core/toast` | 样式随 antdv-next | 无需处理 |
| `lib/theme/init-script.ts` | 首帧主题脚本 | 无 | 首帧可能闪 | 见汇总 #7 |

**(2) 原版自己就没人引用（原版死代码，目标照搬了文件）——无需处理**

`nav-beta-badge.vue`、`nav-beta-badge-dot.vue`、`use-nav-sections.ts`、`workspace-agent-links.vue`、`chat/human-panel.vue`、`chat/room-topology.vue`、`chat/views/room-files-panel*`、`humans/human-card.vue`、`humans/human-edit-dialog.*`、`humans/human-phase-distribution.vue`、`managers/manager-detail-dialog*.vue`、`projects/project-card.vue`、`projects/workflow-dag-view.vue`、`shared/model-selector.vue`、`skills/index.ts`、`skills/skill-distribute-dialog.vue`、`teams/team-attention-panel*.vue`、`teams/team-detail-dialog*.vue`、`teams/team-health-panel.vue`、`teams/team-topology-overview.vue`、`workers/worker-restart-effective-panel.vue`、`topology/topology-canvas.vue`、`plugins/plugin-detail-blocks.vue`、`hooks/use-agentteams-logs.ts`、`hooks/use-dashboard-runtime.ts`、`hooks/use-nacos-events.ts`、`lib/motion.ts`。

另有两个子组件，所在源文件在用，但这个导出本身原版无使用者：`projects/status-views-degraded-banner.vue`（`DegradedBanner`）、`health-ring-compact.vue`（`HealthRingCompact`，只被死代码 `team-health-panel` 用）。

其余不可达的是伴生 `.ts`（只放类型或只给测试用：`agent-teams-dashboard.ts`、`phase-badge.ts`、`knowledge-section.ts`、`teams/team-create-dialog.ts`）和目标自有文件（`ui/__demo__/ui-demo.vue`、`workers/qwenpaw-runtime-config-panel.fixtures.ts`、`core/process-env.d.ts`；`styles/tailwind-theme.css` 实际经 `vite.config.ts` 引入，脚本看不到）。

---

## 2. 导出级

| 范围 | 查法 | 结果 |
| --- | --- | --- |
| `lib/**`、`hooks/**`（含全部 store；原版没有 `stores/` 目录，store 都在 `lib/*-store.ts`） | 全量，按导出名比对 | 只缺 `SearchProvider`，由 `provideSearch` 替代（1.2）。无需处理 |
| `components/**`、`plugins/**`（约 807 个导出） | 全量，按导出名比对，差分出 24 个再人工看 | 见下表，没有需要动作的 |

| 差分出的导出 | 结论 | 动作 |
| --- | --- | --- |
| `tool-call-card.tsx` 的 7 个渲染器（`ReadFileToolCall` 等） | 在 `toolcalls/tool-call-card-renderers.ts` 里，`toolcalls/index.ts` 的渲染器映射表 12 个键与原版一致 | 无需处理 |
| `ThemeProvider` | 由 `ensureThemeInstalled` 替代 | 无需处理 |
| `NavBetaDot` | 拆成 `nav-beta-badge-dot.vue`；原版 0 使用者 | 无需处理 |
| `ChatContextPanel`（类型） | d 范围 | 单列 |
| 其余若干 `*Props` 类型 | 原版内 0 使用者，Vue 侧由 `defineProps` 承担 | 无需处理（这一组没有逐个列名） |

局限：只比了名字。同名导出的签名或行为是否改变不在这一节的结论里。

---

## 3. 测试级

没有同名目标测试的原版测试共 40 个（不含 `app/api/**`、`middleware*` 下的 110 个服务端测试）。

### 3.1 服务端测试（c 类）——无需处理，26 个

| 原测试 | 条数 | 说明 |
| --- | --- | --- |
| `lib/` 下 24 个：address-probe 5、agentloop-server 7、agentspec-fetcher 6、api-auth 3、audit-log 10、audit-normalize 9、backend-config 67、backend-url-resolve 11、build-id 3、dashboard-session 26、homeserver-allowlist 27、hotfix 8、minio-client 12、model-probe-url 7、observability-config 2、observability-controller 2、plugins/server-package 10、server-auth 19、skill-center-storage 7、static-identity 13、static-mode 5、tracing-access 5、tracing-scope 1、worker-restart 5 | 265 | 被测对象是服务端库 |
| `__tests__/integration/model-skill-audit.test.ts` | 17 | 测 `app/api` 路由 |
| `__tests__/integration/storage-regression.test.ts` | 13 | 测 minio / skill 服务端库 |

`lib/observability-config(.test)` 在已知清单里：它是服务端库，客户端只用到一个类型，归这一类。

### 3.2 确实没有顶替的（需补测试）

| 原测试 | 条数 | 覆盖的行为 | 目标有没有别的测试顶上 | 动作 |
| --- | --- | --- | --- | --- |
| `components/dashboard/a11y-axe.test.tsx` | 7 + 对比度参数化 | 对外壳、主要卡片、弹窗跑 axe；三主题状态色对比度 | 已有同名 `components/dashboard/a11y-axe.test.ts`：7 条扫描 + 3 条对比度（共 10 条）全部迁移并通过，没有扫出 critical / serious 违规。同原版，扫的是各页初始渲染的容器，弹层没有打开扫 | 已补（见第 8 节 #2） |
| `workers/worker-card.a11y.test.tsx` | 2 | Worker 卡片 axe 扫描 | 已有同名 `sections/workers/worker-card.a11y.test.ts`：2 条迁移并通过（同原版，只断言 critical，关掉 color-contrast 规则） | 已补（见第 8 节 #2） |
| `lib/ux-adapt.test.ts` | 22 | 源码静态扫描：44px 触控、窄屏抽屉全屏、语义色 token、焦点环、文件页 375 宽 | 没有 | 需补测试（改写） |
| `lib/theme/contrast.test.ts` | — | 四主题文本 AA、状态色在 `--card` 上的对比度、`@theme inline` 映射 | 没有。`lib/theme/color.test.ts` 测的是颜色换算函数，不顶替 | 需补测试（改写） |
| `sections/resource-deletion-lock.test.tsx` | 2 | 删除中：Worker / Team 卡片只保留「详情」可用 | Worker：`worker-card.test.ts` 第 196 行起部分覆盖（遮罩、状态文案、「选择」禁用）；Team：没有，`team-card.vue` 没有任何测试挂载它 | 需补测试 |
| `lib/motion.test.ts` | 3 | 动效常量 | 没有；`lib/motion.ts` 两边都无引用 | 可不处理 |
| `hooks/use-nacos-events.test.ts` | 4 | Nacos 事件 hook | 没有；hook 两边都无生产引用 | 可不处理 |

### 3.3 已由改名 / 拆分 / 合并的测试顶上——无需处理

| 原测试 | 条数 | 目标顶替者 | 条数 | 备注 |
| --- | --- | --- | --- | --- |
| `hooks/use-agentteams-mutations.test.ts` | 2 | `lib/api-key-mask.test.ts` + `hooks/use-agentteams-mutations-hooks.test.ts` | 2 + 2 | 纯函数挪到 lib |
| `hooks/use-matrix.test.ts` | 39 | `lib/matrix-events.test.ts` + `hooks/use-matrix-hooks.test.ts` | 39 + 8 | 同上 |
| `hooks/use-projects.test.ts` | 7 | `lib/project-board.test.ts` | 7 | 同上 |
| `components/ui/combobox.test.tsx` | 11 | `components/ui/combobox/combobox.test.ts` | 13 | 路径变了 |
| `components/ui/dialog.test.tsx` | 5 | `components/ui/dialog/dialog.test.ts` | 10 | 含一处 `it.skipIf` |
| `chat/components/FileRefPickerDialog.test.tsx` | 3 | 并入 `FileRefPickerDialog.test.ts` | 7 | 原版同时有 `.test.ts`(4) 和 `.test.tsx`(3)，C4c 已记录 |
| `lib/client-auth-fetch.test.ts` | 17 | `core/request.test.ts` | 36 | 两条关于 Bearer 取值的没有直接断言（汇总 #9）；优先级回落有 `settings/client-config-tab.test.ts` 间接覆盖 |

有同名测试但条数变少的只有一个：`workers/worker-drawer.test.tsx` 9 → 5，缺的用例已逐条同名迁到 `worker-detail-panel.test.ts`，无需处理。目标测试里没有 `.todo` / `.skip`（除上面那处 `skipIf`）。

### 3.4 已知清单核对

发起方给的清单逐项属实，归类如上。清单之外补充的：两个 integration 测试、`client-auth-fetch.test.ts`、两个 `ui/` 改路径的测试、`FileRefPickerDialog.test.tsx`（合并，不是缺）、24 个服务端 lib 测试。

---

## 4. 界面入口级

### 4.1 菜单与页面

| 项 | 原版 | 目标 | 结论 |
| --- | --- | --- | --- |
| section 注册 | `sectionMap` 21 个键 | `shell/section-registry.ts` 的 `SECTION_FILES` 21 个键，键集合相同，对应文件都在 | 一致 |
| 路由 | hash 路由 + `replay/[id]` + `tracing-demo` | `routes.ts`：21 个 section + `replay` + `plugin`；`views/agentteams/**` 19 页 + plugin + replay | 只缺 `tracing-demo`（汇总 #6） |
| 一级菜单 | `workspaceMenus` 5 个：助手、我的团队、工作台、资产中心、成员与团队 | `routes.ts` 6 个 id：`chat`、`my-teams`、`workbench`、`assets`、`members`、`admin` | 前 5 个对应；`admin`（管理）是新增。每个菜单下的子项归属没有逐项比 |
| 设置入口 | 顶栏按钮（`header.tsx` 第 314 行）+ 侧栏 / 移动侧栏底部按钮 | 顶栏按钮（`header.vue` 第 400 行）+ 独立模式布局里的入口（`shell/standalone-layout.vue` 第 109 行） | 有入口；宿主模式下只剩顶栏按钮 |

### 4.2 弹窗 / 抽屉 / 浮层的挂载点

| 组件 | 原版挂在哪 | 目标挂在哪 | 结论 |
| --- | --- | --- | --- |
| `SettingsDialog` | 外壳 | 外壳（只在当前显示的那份外壳里挂） | 一致 |
| `CommandPalette`、`NotificationPopover`、`PluginToolbarButtons` | `header` | `header.vue` | 一致 |
| `PluginNavItems` | `settings/management-tab` | 同 | 一致 |
| `PluginWidgetsGrid`、`HitlInboxCard` | `overview-section` | `overview-section.vue` | 一致（C8b 说未挂载已过时） |
| `WelcomeSteps` → `DemoSpaceDialog` | `my-workbench-section` → `welcome-steps` | 同 | 一致 |
| `TracingSettingsDialog` | `tracing-section` | 同 | 一致 |
| `WorkerDrawer`、`HumanDrawer`、`TeamDrawer` | 各自 section | 同 | 一致 |
| `MobileQuickBar` | 外壳 | 外壳，仅独立模式 | 宿主模式下没有（有意，已注释） |
| `PluginDetailBlocks` | **原版也没有挂载点** | 无 | 见下 |

关于 `plugin-detail-blocks.vue`：发起方说「还没挂进四个详情弹窗」。核对结果是这个组件在原版就没有任何非测试引用（inventory 02 第 944、1019 行也这么记），所以不是相对原版的漏挂。「四个」指的是组件注释里列的插件扩展位：Worker、Team、Manager、Human 四类详情；其中 `team-detail-dialog`、`manager-detail-dialog` 本身在原版也是死代码。动作：无需处理；如果要让插件详情扩展位真的生效，那是新增功能，挂载点应是 `worker-detail-panel.vue`、`team-drawer.vue`、`human-drawer.vue`，由主控决定。

同类（文件在但没人挂）的完整清单见 1.5。

机械差分出来的 6 处已人工看完，都不是漏项：`overview` 的 Tooltip 挪到子组件；`workers/runtime-config/schema-field` 的两个 `Select` 分支合并成一个 `kind === 'select'`（`schema-field.ts` 第 65、84 行两种情况都归到它）；`EventTile` 仍渲染 `MessageBubble`；`toolcalls` 渲染器挪文件；两个内置插件拆文件。

### 4.3 侧栏交给 Vben 菜单后的遗留偏差

| 偏差 | 来源 | 动作 |
| --- | --- | --- |
| 宿主模式菜单徽标未接入 | 仅 `standalone-layout.vue` 引用 `nav-badges`；B2a §5 自述「没有实现也没有验证」 | 需挂载（汇总 #1） |
| Vben 侧栏折叠成图标或菜单横排时徽标看不到 | B2a §2.2、`host-menu.md` 第 82 行 | 已记录的框架限制，主控知悉 |
| 外壳里保留的「侧栏内上下键移动焦点」对 Vben 菜单项不生效（代码找的是 `aside [data-nav-section]`） | `agent-teams-dashboard.vue` 第 247–262 行 | 已记录；键盘可达性靠 Vben 菜单自身 |
| 退出登录多一次 Vben 确认框 | B2a §2.2 | 无需处理 |

---

## 5. 静态资源

| 原资源 | 客户端引用者 | 目标 | 证据 | 动作 |
| --- | --- | --- | --- | --- |
| `public/agentteams-logo.svg` | 登录页、侧栏、移动侧栏；`layout.tsx` 的页面图标 | `M/shell/assets/agentteams-logo.svg`，被 `login-page.vue` 等引用 | `cmp` 字节相同 | 无需处理（页面图标见汇总 #8） |
| `public/millforge-logo.svg` | Millforge 入口卡 | `M/shell/assets/millforge-logo.svg`，被 `millforge-entry-card.vue` 引用 | `cmp` 字节相同；C7b 第 44、62 行「裂图」已过时 | 更新文档 |
| `public/logo.svg` | 无 | 无 | 全库搜不到引用 | 无需处理 |
| `public/robots.txt` | 非客户端引用 | 无 | — | 无需处理 |
| `public/speech/ff41770/**`（构建期由 `scripts/prepare-speech-assets.mjs` 生成，原版仓库里也没有） | `voice-input` | `A/scripts/prepare-speech-assets.mjs` + `package.json` 的 `prepare:speech`；`voice-input.vue` 第 231 行用 `${basePath}/speech/ff41770`；本机 `A/public/speech/` 下 7 个模型文件、2 个 wasm、2 个 LICENSE 齐全 | `A/.gitignore` 忽略该目录 | 部署清单注明（汇总 #10） |

结论：被客户端引用的资源目标都有。

---

## 6. 发起方前提里与实际不符的地方

| 前提 | 实际 |
| --- | --- |
| `plugin-detail-blocks.vue` 还没挂进四个详情弹窗 | 原版也没挂，不是漏项（4.2） |
| （来自旧 parity 文档）`HitlInboxCard` 无人挂载、入口卡图片缺失、C4b 有 `it.todo` | 三项现在都已解决，文档没更新（汇总 #12） |

## 7. 存疑

| 条目 | 卡在哪 |
| --- | --- |
| 首帧主题脚本没接入到底会不会闪 | 没有起服务，无法实际看首帧；也没核对宿主（Vben）自己的主题初始化是否会把 AgentTeams 主题一并处理 |
| `core/runtime.ts` 对原版外壳常驻副作用的覆盖 | 只按 hook 名字核了 12 个都被调用；「刷新所有数据」的范围、运行时 5 秒后停的时机与原版是否等价没有逐条核，依据的是 B2a 自述和 `nav-badges.test`、`runtime.test` 的存在 |
| 有同名对应物的约 820 个文件内部是否有漏掉的分支 | 不在本次方法能发现的范围内：本次只能发现「整个文件 / 整个导出 / 整个测试文件 / 整个挂载点」级别的缺失 |
| d 范围文件 | 仍在被修改，只列了存在与测试条数 |

---

## 8. 处理结果（审计之后）

对应第 0 节的编号。「未做」的是还排着的，不是决定不做。

| # | 结果 | 说明 |
| --- | --- | --- |
| 1 | 已做 | 宿主布局 `src/layouts/basic.vue` 挂了 `shell/host-nav-badges.ts`，有单元测试；浏览器里用宿主后端桩跑过后端菜单和静态菜单两种方式。联调中另修了两处：整页加载规范路径不换到菜单路由、运行时停了以后红点残留。详见 `parity/B2a-shell.md` 6.1、`host-menu.md` 第 6 节 |
| 2 | 已做 | `axe-core` 已装进 `A` 的开发依赖。`components/dashboard/a11y-axe.test.ts`：原版 10 条（7 条扫描 + 3 条按主题的状态色对比度）全部迁移并通过；`sections/workers/worker-card.a11y.test.ts`：2 条迁移并通过。断言与原版相同（前者 critical / serious 为零，后者 critical 为零），没有扫出这两级违规，没有标预期失败或跳过的用例。对比度 3 条里 `--card` 的取值来源与 `lib/theme/contrast.test.ts` 相同（亮色、深色读宿主设计变量文件，高对比度读 `styles/tokens.css`）；`contrast.test.ts` 没有导出计算函数，这里照抄了一份。局限：同原版，只扫各页初始渲染出来的容器，弹层没有打开扫；jsdom 没有布局，axe 的 color-contrast 规则给不出结论，页面上的实际对比度不靠这组用例把关。axe 另有两处标为「需人工判断」（不算违规，原版同样的写法）：任务看板里没有 role 的 `div` 带 `aria-label="任务状态汇总"`，Worker 列表「更多」按钮的 `aria-label` 与可见文字不一致；Worker 列表分组标题 `h3` 有一条 moderate 的标题层级提示，不在断言范围内 |
| 3 | 已做 | `lib/ux-adapt.test.ts`：原版 22 条全部迁移，源码扫描改为扫 `.vue`，另加 1 条扫描器自检；全部通过 |
| 4 | 已做 | `lib/theme/contrast.test.ts`：状态色、高对比度主题的对比度断言已迁移并通过。冷灰白 / 深石墨的 14 条正文文本对没有迁，这两套主题的基础色现在归宿主的设计变量管；`lib/motion.test.ts` 3 条一并迁移。原版把等宽字体映射到 Geist Mono，转写后用系统等宽字体（Geist 字体本来就不加载，观感无差别） |
| 5 | 已做 | `sections/resource-deletion-lock.test.ts`：删除中的 Worker 卡片「详情仍可点、更多操作禁用」、团队卡片「只保留团队详情可用」两条原样迁移并通过。只在单元测试环境里验了按钮状态，没有在浏览器里对着删除中的卡片点过 |
| 6 | 已做 | 转写为无布局路由 `/agentteams/tracing-demo`，`VITE_AT_TRACING_DEMO=true` 时才注册；有测试，浏览器已验 |
| 7 | 记为偏差 | 不接首帧脚本：模块的样式表进页面才加载，提前打标记没有收益；首帧由 `ensureThemeInstalled()` 同步应用主题。`parity/B2b-settings-theme.md` 偏差 8 已有记录（没有单独起页面看首帧） |
| 8 | 已做 | 独立模式下标题、描述、图标沿用原版（`vite.config.ts` 的 `agentteams-standalone-html` 插件）；宿主模式用宿主自己的 |
| 9 | 已做 | `core/session.test.ts` 34 条：凭据优先级 4 条原样迁移，其余按会话适配器改写。其中 1 条标为预期失败，对应已记录的偏差：数据面 401 弹回后留在当前地址，原版回到 `/`（`parity/B2a-shell.md` 第 1 节） |
| 10 | 已写进文档 | `README.md` 第 4 节、`host-integration.md` 第 6 节 |
| 11 | 已写进文档 | `host-integration.md` 第 6 节「回放页免登录」 |
| 12 | 已做 | 三处过时描述已更正 |
| 13 | 已做 | `hooks/use-nacos-events.test.ts` 4 条迁移并通过 |
