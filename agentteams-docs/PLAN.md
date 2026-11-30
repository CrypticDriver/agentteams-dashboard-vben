# AgentTeams Dashboard v1.4.1 → Vue 3（Vben 5 / web-antdv-next）实施计划

**目标**：把 AgentTeams Dashboard v1.4.1（源提交 `89abfcb`）的完整前端转写为 Vue 3 + TypeScript，落在 `apps/web-antdv-next`，每个页面有独立路由，可独立运行，也可被宿主用一套菜单直接打开。

**架构**：前端调用原版 Next.js 代理层（BFF）的同一套接口契约（`/api/agentteams/*`、`/api/matrix/*`、`/api/auth/*`、`/api/dashboard/*`、`/api/higress/*`、`/api/self-update`、`/api/dashboard-build`）。请求、登录态、权限集中在 `src/agentteams/core`。独立运行与验收用有状态模拟服务 `apps/agentteams-mock` 实现同一契约。接入真实后端时，把原版 Next 服务当纯接口服务跑，或由宿主实现同一契约。

**技术栈**：Vue 3.5、antdv-next、Tailwind 4、Pinia（zustand 兼容层）、`@tanstack/vue-query`、vue-router、vitest、Playwright。

**约定**：`agentteams-docs/PORTING-GUIDE.md`（所有任务必读）。**盘点**：`agentteams-docs/inventory/01–06`。

## 全局约束

- 范围以源提交为准：全部菜单、页面、弹窗、交互。
- 只用公开源码与模拟数据。
- 保留原版菜单层级（区 → 分组 → 页面），每个页面一个独立路由。
- 验收以操作结果与原版一致为准；重点：配置保存后实际生效、只读权限、聊天切房与断线重连、文件上传下载。
- 提交门禁不跳过：oxlint、oxfmt、eslint、stylelint、全仓类型检查、commitlint。

## 目录结构

```
apps/web-antdv-next/
  .env.agentteams                    独立运行模式的环境变量
  vitest.config.ts / vitest.setup.ts 模块单测配置（jsdom + 别名）
  tsconfig.agentteams.json           模块范围类型检查（typecheck:at）
  src/agentteams/                    模块根，别名 @/*
    core/      request / session / access / zstore / query-client / toast / env / router-bridge / runtime
    shell/     at-page（鉴权门 + 横幅 + 工具条）/ section-registry / standalone-layout
    styles/    模块 token 与自定义类（限定在 .at-root 作用域）
    lib/ hooks/ components/ plugins/   与源工程路径 1:1
    routes.ts  页面清单（section id ↔ 路径 ↔ 标题 ↔ 图标 ↔ 最低级别），路由与菜单都由它生成
  src/router/routes/modules/agentteams.ts   路由模块
  src/views/agentteams/<区>/<组>/<页>/index.vue  薄路由页（宿主后端菜单 component 字段可直接指向）
apps/agentteams-mock/                模拟服务（hono），含 /__mock/reset、/__mock/state、故障注入
apps/agentteams-e2e/                 Playwright 验收用例
agentteams-docs/                     启动说明、对照清单、验收用例、宿主接入说明、盘点、计划
```

## 路由清单（与原版 hash 路径一致，前缀 `/agentteams`）

路径按原版 `SECTION_TO_HASH`（`lib/nav-hash.ts`）；侧栏按原版 `workspace-navigation.tsx` 实际渲染的菜单。两者是两套层级，互不推导（例如 Tracing 的路径在 `console/governance` 下，侧栏在「工作台」里）。清单数据在 `apps/web-antdv-next/src/agentteams/routes.ts`。

| section | 路径 | 侧栏位置 |
| --- | --- | --- |
| chat | `/agentteams/workbench/space`（深链 `?room=<roomId>`、`?q=`） | 助手（一级直达，Bot） |
| my-teams | `/agentteams/workbench/teams`（`?room=<roomId>`） | 我的团队（一级直达，Users） |
| my-workbench | `/agentteams/workbench/me` | 工作台（Hammer） / 待你处理 |
| tasks | `/agentteams/workbench/tasks`（`?project=`） | 工作台 / 任务看板（受 `taskBoardVisible` 控制） |
| artifacts | `/agentteams/workbench/tasks/artifacts` | 工作台 / 产物（受 `taskBoardVisible` 控制） |
| coding-runs | `/agentteams/workbench/tasks/coding-runs` | 工作台 / 编码执行 |
| loops | `/agentteams/workbench/loop`（`?loop=`） | 工作台 / 自动化 |
| tracing | `/agentteams/console/governance/tracing` | 工作台 / Tracing（level ≥ 1） |
| models | `/agentteams/console/resources/models`（`?manager=`、`?returnTo=`） | 资产中心（Library） / 模型 |
| tools | `/agentteams/console/resources/tools` | 资产中心 / 工具 |
| skills | `/agentteams/console/resources/skills` | 资产中心 / 技能 |
| knowledge | `/agentteams/console/resources/knowledge` | 资产中心 / 知识库 |
| files | `/agentteams/console/resources/files`（原版没有分层 hash） | 资产中心 / 文件（level ≥ 2） |
| team-agents | `/agentteams/console/resources/team-agents`（`?tab=agents\|teams`） | 成员与团队（Users） / 团队与Agent |
| humans | `/agentteams/console/resources/humans` | 成员与团队 / 用户（level 3；页面标题仍是 Humans） |
| managers | `/agentteams/console/resources/managers` | 成员与团队 / Managers（level 3） |
| audit | `/agentteams/console/governance/audit`（`?entity=`） | 不在侧栏（原版入口：设置 → 管理）；宿主菜单「管理」组 |
| overview | `/agentteams/console/system/overview` | 不在侧栏（原版入口：设置 → 管理）；宿主菜单「管理」组 |
| resources | `/agentteams/console/resources`（`?tab=workers\|teams\|humans\|managers`） | 不在侧栏（容器页，经链接或等级回退到达）；宿主菜单「管理」组 |
| workers、teams | 别名路由 `/agentteams/console/resources/workers`、`/teams`（重定向到 team-agents 并带 `?tab=`） | 不在侧栏（旧 section 别名） |
| 插件页 | `/agentteams/plugin/:routeId?plugin=<pluginId>` | 不在侧栏（原版入口：设置 → 管理 的插件菜单）；宿主菜单「管理」组里的隐藏项 |
| replay | `/agentteams/replay/:id`（`?eventId=`） | 不在侧栏（回放页） |
| tracing-demo | `/agentteams/tracing-demo` | 不在侧栏（链路追踪演示页，仅 `VITE_AT_TRACING_DEMO=true` 时注册） |

侧栏顺序：助手、我的团队、工作台、资产中心、成员与团队；组内顺序即上表顺序。分组目录路由是 `/agentteams/group/<workbench\|assets\|members>`，访问时重定向到组内第一页。宿主（后端菜单）模式的接入方式见 `host-menu.md`。

## 分波执行（并行子任务，目录互不重叠）

### 波次 0（主控，已完成）
依赖入 catalog 并安装；`@/*` 别名（tsconfig + vite）；`tsconfig.agentteams.json` 与 `typecheck:at`；应用级 vitest 配置与 `test:at`；根 vitest 排除本模块。

### 波次 A（基础）
| 任务 | 负责目录 | 产出 |
| --- | --- | --- |
| A1 核心与路由 | `M/core`（除 zstore）、`M/shell`、`M/styles`、`M/routes.ts`、`src/router/routes/modules/agentteams.ts`、`src/views/agentteams/**`、独立运行模式涉及的宿主文件、`.env.agentteams` | `atFetch`、会话适配、权限谓词、toast、query client、env 注入、section↔路由桥、路由与菜单、独立运行可启动（页面未转写处显示占位） |
| A2 lib 与 store | `M/core/zstore.ts`、`M/lib/**` | zustand 兼容层；lib 拷贝并通过严格类型；13 个 store；混合文件里的纯导出拆分；lib 单测迁移并通过 |
| A3 模拟服务骨架 | `apps/agentteams-mock/**` | 服务骨架、鉴权/会话/setup、Matrix（含 sync 长轮询与机器人回复）、dashboard/higress/杂项接口、`/__mock/*` |
| A4 UI 封装 | `M/components/ui/**` | 24 个 shadcn 兼容封装 + README + 单测 |

### 波次 B（依赖 A）
| 任务 | 负责目录 |
| --- | --- |
| B1 composables | `M/hooks/**`（查询键、间隔、失效、乐观更新与原版一致；全局 Matrix 同步） |
| B2a 外壳 | `M/shell/**` 完整化（入口鉴权门单例、页面内外壳）、`M/core/runtime.ts`（应用级运行时，按页面引用计数启停）、`components/auth`、`components/setup`、`components/client-auth-installer`、`components/dashboard` 顶层外壳件（agent-teams-dashboard、header、command-palette、notification-popover、global-work-status、connection/pending banner、footer、nav-items、workspace-navigation、use-active-section、mobile-quick-bar、两个导航图标）、外壳依赖的聊天纯函数文件。侧栏沿用 Vben 菜单，角标/红点/可见性落到菜单上 |
| B2b 设置与主题 | `components/dashboard/settings-dialog`、`settings/**`、`components/theme`、`M/styles/**`（主题作用域：明暗由 Vben preferences 单写，模块特有外观限定在 `.at-root` 与弹层） |
| B2c 插件 | `components/plugins`、`plugins/**`（两个内置插件用 Vue 重写；插件契约改为 Vue 组件）、开发代理 `/plugins` |
| B3 共享小件 | `components/dashboard` 顶层共享件（phase-badge、status-dot、copy-button、confirm-delete-dialog、section-header/empty-state/skeleton/error-boundary、api-error-state、info-tip、health-ring、truncated-id、html-preview、resource-list-menu、project-dag-svg、event-debug-info、topology、knowledge-graph3d）、`components/dashboard/sections/shared`、`components/worker-session-dot` |
| B4/B5 模拟服务业务接口 | `apps/agentteams-mock/src/routes/{resources,platform}/**`（inventory 03 / 04） |

### 波次 C（页面，依赖 B）
按源目录分批，顺序由目录间的导入关系决定（被依赖的先做）。每批同时产出 `agentteams-docs/parity/<批>.md`，其中"对外接口差异"一节供后续批次使用。

| 顺序 | 批次 | 范围 | 依赖 |
| --- | --- | --- | --- |
| 1 | C1 资产 | models-section、manager-model-setup、mcps、skills、resource-center-section | 仅共享件 |
| 1 | C2 文件 | files-section、files | 仅共享件 |
| 1 | C3 用户 | humans-section、humans | 仅共享件 |
| 2 | C4 聊天（3 批） | chat 视图层（markdown-message、消息气泡、EventTile、工具调用、a2ui 渲染器、各类卡片）→ 结构层（时间线、分组、滚动、线程）→ 房间与入口（ChatRoom、ChatSection、输入框、上传、侧栏） | B2a 的聊天纯函数；projects 的 artifact-state-badge、release-controls |
| 2 | C5 Worker（3 批） | workers-section、workers（含 runtime-config） | C1 的 mcp-selector、skill-selector；managers 的 manager-drawer-logic |
| 2 | C6 Manager | managers-section、managers | workers 的 worker-env-editor |
| 3 | C7 团队 | teams-section、teams（含 millforge）、team-agents、resources-section | C1、C5、C6 |
| 3 | C8 任务 | tasks-section、projects、project-\*-panel、artifacts-section、coding-runs-section、loops、my-workbench-section、welcome-steps、demo-space-dialog、hitl-inbox-card、task-selectors | chat 的 markdown-message 与卡片 |
| 3 | C9 知识库与治理 | knowledge-section、knowledge、audit-section、tracing-section、tracing-settings-dialog、overview-section、replay 页 | chat 的 markdown-message；C8 的 hitl-inbox-card |

### 波次 D（验收与文档）
- `apps/agentteams-e2e`：四类重点用例（配置保存生效、只读权限、切房与断线重连、文件上传下载）+ 每页冒烟；
- 启动说明、逐页功能对照清单（合并 parity/*）、验收用例说明、宿主接入说明（菜单 JSON / SQL、会话适配、接口基址）；
- 全量门禁：`check:type`、`build`、`test:at`、e2e；整体代码评审；分批提交。

## 评审关注点（规格没写但容易出事的情况）

1. 会话过期（401）发生在长轮询、上传、轮询并发时：只跳转一次，不循环弹回。
2. 只读账号直接输入管理页 URL：与原版一致地显示无权限/被门控，而不是白屏。
3. 聊天断线期间发送的消息、切房瞬间到达的消息：不串房、不丢、不重复。
4. 大文件与特殊文件名（中文、空格、`#`、`%`）上传下载：路径编码与原版一致。
5. 宿主内嵌时的样式边界：模块的全局类与 token 不影响宿主其他页面，宿主暗色模式切换对模块生效。
