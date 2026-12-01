# 逐页功能对照清单（总表）

这是按「菜单 → 页面」排的总索引。每一行指向分批写的对照文档，那里有逐个功能点的对照表、已知偏差和测试对照；这里只回答四件事：原版的这个页面现在在哪、路由是什么、有哪些弹窗和关键交互、验证到了什么程度。

约定：

- 源端路径相对 `agentteams-dashboard/src/`（固定版本 `89abfcb`），转写后的路径相对 `apps/web-antdv-next/src/agentteams/`，两边目录 1:1 对应，文件名 `.tsx` → `.vue`。
- 路由是规范路径，前缀 `/agentteams/`，对应原版 `/#/` 后面那一段。宿主后端菜单用的路径和组件名见 [host-menu.md](../host-menu.md)。
- 「最低等级」是页面在菜单里的可见门槛：3 管理员、2 团队成员、1 观察者。等级只决定界面，真正的拦截在后端。
- 验证状态分两档：
  - **浏览器实测**：在模拟服务上用无头 Chromium 实际点过，含保存后刷新确认生效。
  - **仅单元测试**：组件测试通过，没有在浏览器里点过。
- 可重复执行的验收用例在 [acceptance/cases.md](../acceptance/cases.md)。

## 1. 菜单与页面

### 1.1 助手 / 我的团队（房间聊天）

| 页面 | 路由 | 源端入口 | 转写入口 | 对照文档 |
| --- | --- | --- | --- | --- |
| 助手 | `workbench/space`（深链 `?room=`、`?q=`） | `components/dashboard/sections/chat/ChatSection.tsx`（`view=assistants`） | `…/chat/ChatSection.vue` | C4a–C4e |
| 我的团队 | `workbench/teams`（深链 `?room=`） | 同上（`view=teams`） | 同上 | C4a–C4e |

| 功能块 | 包含 | 对照文档 | 验证状态 |
| --- | --- | --- | --- |
| 房间入口与切换 | 会话列表、房间搜索、会话切换器、切房保留草稿与滚动位置、深链打开房间（含未登录带深链、登录后落位） | [C4e](./C4e-chat-room.md)、[C4c](./C4c-chat-periphery.md) | 浏览器实测（三个账号；两视图与跨视图） |
| 收发与同步 | 输入框（@ 提及、文件引用、粘贴 / 拖拽附件、语音输入）、流式回复、打字指示、同步状态条、断线重连与补拉 | [C4e](./C4e-chat-room.md)、[C4c](./C4c-chat-periphery.md) | 浏览器实测（收发、流式、断线四种情形、拖拽与选文件上传、下载字节比对）；粘贴上传、上传失败后的「重试」、语音输入没点过 |
| 消息内容 | Markdown、代码高亮、Mermaid、A2UI 消息、媒体查看器 | [C4a](./C4a-chat-content.md)、[C4e](./C4e-chat-room.md) | 浏览器实测；KaTeX 样式表没有引入（原版同），公式有结构没排版 |
| 消息卡片 | 确认卡、人工介入卡、评审报告卡、附件卡（下载 / 存到我的文件）、Agent 在线卡、活动轨迹 | [C4b](./C4b-chat-cards.md)、[C4e](./C4e-chat-room.md) | 附件卡下载、Agent 在线卡浏览器实测；确认卡、人工介入卡、评审报告卡仅单元测试 |
| 气泡与结构 | 消息气泡、思考卡、流式卡、虚拟列表、回到底部、未读分隔线 | [C4d1](./C4d1-chat-bubble.md)、[C4d2](./C4d2-chat-structure.md)、[C4e](./C4e-chat-room.md) | 浏览器实测（首屏落位、贴底跟随、向上翻页、时间线跳转、房间内搜索、跳转途中滚轮打断）；与原版的一处差别：跳到远处的消息是直接到位，不是一路平滑滚过去（近处仍是平滑） |
| 周边 | 房间拓扑、成员面板、服务器能力浮层、Manager 模型门、Matrix 登录表单、文件引用选择弹窗 | [C4c](./C4c-chat-periphery.md)、[C4e](./C4e-chat-room.md) | 房间头、上下文面板（成员 / 话题 / 任务 / 文件）浏览器实测；其余仅单元测试 |

### 1.2 工作台

| 页面 | 路由 | 最低等级 | 源端入口 | 转写入口 | 弹窗与关键交互 | 对照文档 | 验证状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 待你处理 | `workbench/me` | 1 | `sections/my-workbench-section.tsx` | `sections/my-workbench-section.vue` | 待办收件箱（确认 / 驳回 / 超时设置）、暂停项目恢复、跳到对应房间 | [C8b](./C8b-artifacts-loops-workbench.md) | 浏览器实测 |
| 任务看板 | `workbench/tasks`（深链 `?project=`） | 1 | `sections/tasks-section.tsx` | `sections/tasks-section.vue` | 项目卡片、DAG 视图、计划预览、任务详情侧栏、取消 / 暂停 / 恢复 / 重新规划、事件 / 时间线 / 派生会话面板 | [C8a](./C8a-tasks-projects.md) | 浏览器实测（三个账号） |
| 产物 | `workbench/tasks/artifacts` | 1 | `sections/artifacts-section.tsx` | `sections/artifacts-section.vue` | 目录树、预览、下载 | [C8b](./C8b-artifacts-loops-workbench.md) | 浏览器实测 |
| 编码执行 | `workbench/tasks/coding-runs` | 1 | `sections/coding-runs-section.tsx` | `sections/coding-runs-section.vue` | 运行列表、运行元信息 | [C8b](./C8b-artifacts-loops-workbench.md) | 浏览器实测 |
| 自动化 | `workbench/loop`（深链 `?loop=`） | 1 | `sections/loops-section.tsx` | `sections/loops-section.vue` | 画布编辑、试运行弹窗、发布 / 回滚（仅等级 3 可点） | [C8b](./C8b-artifacts-loops-workbench.md) | 浏览器实测 |
| Tracing | `console/governance/tracing` | 1 | `sections/tracing-section.tsx` | `sections/tracing-section.vue` | 链路列表与详情、设置弹窗（仅等级 3） | [C9a](./C9a-knowledge-audit-tracing.md) | 浏览器实测 |

「任务看板」和「产物」受「显示任务看板」开关控制，关掉后从菜单里消失，与原版一致。

### 1.3 资产中心

| 页面 | 路由 | 最低等级 | 源端入口 | 转写入口 | 弹窗与关键交互 | 对照文档 | 验证状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 模型 | `console/resources/models`（深链 `?manager=`、`?returnTo=`） | 1 | `sections/models-section.tsx` | `sections/models-section.vue` | 供应商弹窗、路由弹窗、切换路由供应商弹窗、消费者与限流、映射编辑、Manager 模型初始化 | [C1](./C1-assets.md) | 浏览器实测（三个账号，保存后刷新仍在） |
| 工具（MCP） | `console/resources/tools` | 1 | `sections/mcps/mcp-servers-section.tsx` | `sections/mcps/mcp-servers-section.vue` | MCP 服务器新建 / 编辑弹窗、启停、删除确认 | [C1](./C1-assets.md) | 浏览器实测 |
| 技能 | `console/resources/skills` | 1 | `sections/resource-center-section.tsx` | `sections/resource-center-section.vue` | 上传、详情、编辑、分发到团队 / Worker、Nacos 配置弹窗 | [C1](./C1-assets.md) | 浏览器实测；拖拽上传和分页没点过 |
| 知识库 | `console/resources/knowledge` | 1 | `sections/knowledge-section.tsx` | `sections/knowledge-section.vue` | 记忆 / 摘要浏览、知识图谱（2D / 3D） | [C9a](./C9a-knowledge-audit-tracing.md) | 浏览器实测 |
| 文件 | `console/resources/files` | 2 | `sections/files-section.tsx` | `sections/files-section.vue` | 上传 / 下载、新建文件夹、重命名、移动、删除与撤销、回收站、文本编辑（冲突提示）、预览、配额 | [C2](./C2-files.md) | 浏览器实测（上传下载做了 sha256 往返比对） |

### 1.4 成员与团队

| 页面 | 路由 | 最低等级 | 源端入口 | 转写入口 | 弹窗与关键交互 | 对照文档 | 验证状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 团队与 Agent | `console/resources/team-agents`（深链 `?tab=`） | 1 | `sections/team-agents/team-agents-section.tsx` | `sections/team-agents/team-agents-section.vue` | 三栏：列表 / 团队拓扑 / 内联详情；其余见下表 | [C7c](./C7c-team-agents-resources.md) | 浏览器实测（三个账号，保存后刷新仍在） |
| 用户 | `console/resources/humans` | 3 | `sections/humans-section.tsx` | `sections/humans-section.vue` | 新建、编辑、详情、删除、访问权限、模型访问、工作区访问、配额、目录选择 | [C3](./C3-humans.md) | 浏览器实测 |
| Managers | `console/resources/managers` | 3 | `sections/managers-section.tsx` | `sections/managers-section.vue` | 新建、编辑、详情、模型、技能、MCP、环境变量、文档 | [C6](./C6-managers.md) | 浏览器实测（管理员；另两个等级进不来） |

「团队与 Agent」页内的功能块：

| 功能块 | 弹窗与关键交互 | 对照文档 | 验证状态 |
| --- | --- | --- | --- |
| 团队 | 新建、团队设置（基本信息、成员增减）、拓扑、删除与撤销 | [C7a](./C7a-teams.md)、[C7c](./C7c-team-agents-resources.md) | 浏览器实测；批量改模型下拉没点过 |
| 千锻（Millforge） | 入口卡（仅管理员可点）、弹窗四个页签：注入、自定义团队、模块更新、注入历史 | [C7b](./C7b-millforge.md) | 浏览器实测（打开与数据展示）；注入全流程没走 |
| Agent（Worker）列表 | 新建、休眠 / 唤醒、拉起就绪、删除、卡片 / 表格 / 紧凑视图、排序、导出 JSON、批量选择 | [C5a](./C5a-workers-list.md) | 浏览器实测；批量操作只看了批量条出现与消失 |
| Agent 详情 | 内联详情面板、13 张资源卡弹窗、工作区文件编辑与下载、私聊跳转 | [C5b](./C5b-worker-detail.md) | 浏览器实测；拖拽上传、频道扫码轮询没走 |
| Agent 运行时配置 | 编辑模型弹窗、运行配置（保存后版本号递增）、技能上传 / 编辑 / 查看 | [C5c](./C5c-workers-runtime-config.md) | 浏览器实测（模型、运行配置保存后刷新仍在）；技能上传没走完提交 |

旧地址 `console/resources/workers`、`console/resources/teams` 会落到本页并选中第一个未归属 Agent / 第一个团队。原版的团队卡片页（`teams-section`）和两个详情弹窗（团队详情、Manager 详情）在原版里就没有入口，转写后同样到不了，代码与单元测试都在。

### 1.5 管理（不在侧栏，从顶栏或深链进）

| 页面 | 路由 | 最低等级 | 源端入口 | 转写入口 | 弹窗与关键交互 | 对照文档 | 验证状态 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 总览 | `console/system/overview` | 1 | `sections/overview-section.tsx` | `sections/overview-section.vue` | 指标卡、趋势图、演示空间弹窗 | [C9b](./C9b-overview.md) | 浏览器实测（管理员、观察者） |
| 审计 | `console/governance/audit`（深链 `?entity=`） | 1 | `sections/audit-section.tsx` | `sections/audit-section.vue` | 筛选、回放链接 | [C9a](./C9a-knowledge-audit-tracing.md) | 浏览器实测（观察者看到 403 提示） |
| 成员与团队（容器） | `console/resources`（深链 `?tab=`） | 1 | `sections/resources-section.tsx` | `sections/resources-section.vue` | 页签容器：Agent 列表、Managers、用户；等级不够的页签回落到 Agent 列表 | [C7c](./C7c-team-agents-resources.md) | 浏览器实测 |

### 1.6 独立页面

| 页面 | 路由 | 源端入口 | 转写入口 | 对照文档 | 验证状态 |
| --- | --- | --- | --- | --- | --- |
| 回放 | `replay/:id` | `app/replay/[id]/page.tsx` | `components/replay/replay-page.vue` | [C9c](./C9c-replay.md) | 浏览器实测（含免登录打开） |
| 插件页面 | `plugin/:routeId` | `components/plugins/plugin-route-view.tsx` | `components/plugins/plugin-route-view.vue` | [B2c](./B2c-plugins.md) | 浏览器实测（内置插件） |
| 链路追踪演示 | `tracing-demo`（`VITE_AT_TRACING_DEMO=true` 才注册） | `app/tracing-demo/page.tsx` | `components/tracing-demo/tracing-demo-page.vue` | [B2a](./B2a-shell.md) | 浏览器实测 |

## 2. 外壳与全局交互

| 功能 | 源端入口 | 转写入口 | 对照文档 | 验证状态 |
| --- | --- | --- | --- | --- |
| 登录页、无状态登录页 | `components/auth/` | `components/auth/` | [B2a](./B2a-shell.md) | 登录页浏览器实测；无状态登录页仅单元测试 |
| 后端配置页、首次启动向导 | `components/setup/` | `components/setup/` | [B2a](./B2a-shell.md) | 仅单元测试 |
| 侧栏菜单、徽标、红点 | `components/dashboard/agent-teams-dashboard.tsx` | `shell/standalone-layout.vue`、`shell/nav-badges.ts`、`shell/host-nav-badges.ts` | [B2a](./B2a-shell.md) | 浏览器实测（独立模式与宿主模式） |
| 顶栏：全部刷新、连接状态、账号菜单、通知浮层 | `components/dashboard/header.tsx` | `components/dashboard/header.vue`、`components/dashboard/notification-popover.vue` | [B2a](./B2a-shell.md) | 浏览器实测（通知浮层只看了打开与空态） |
| 命令面板 | `components/dashboard/command-palette.tsx` | `components/dashboard/command-palette.vue` | [B2a](./B2a-shell.md) | 浏览器实测（Ctrl+K 打开、搜「模型」、回车跳到模型页） |
| 设置弹窗：管理、连接、客户端、后端、外观、Beta 功能、插件、更新 | `components/dashboard/settings-dialog.tsx`、`components/dashboard/settings/` | 同名 `.vue` | [B2b](./B2b-settings-theme.md)、[B2c](./B2c-plugins.md) | 浏览器实测：七个页签都能打开；关掉「任务看板」后菜单少两项、刷新仍然如此、直接链接仍可打开。「客户端」页签按原版只在无状态部署下出现，没看到；后端地址保存没点 |
| 主题（跟随系统、冷灰白、深石墨、高对比度、暖白、自定义主题） | `lib/theme/` | `lib/theme/`、`styles/` | [B2b](./B2b-settings-theme.md) | 浏览器实测：四个内置主题切换后立即生效、刷新仍在，宿主明暗跟着变；自定义主题的新建与导入仅单元测试 |
| 插件体系（导航项、工具栏按钮、小组件、详情块） | `components/plugins/`、`lib/plugins/` | 同名目录 | [B2c](./B2c-plugins.md) | 浏览器实测（内置插件）；第三方 React 插件不能直接运行 |
| 共享组件（确认删除、空状态、知识图谱等） | `components/dashboard/`、`components/shared/` | 同名目录 | [B3](./B3-shared.md) | 仅单元测试为主 |
| 数据层 hooks | `hooks/` | `hooks/` | [B1](./B1-hooks.md) | 单元测试 |
| 请求、登录态、权限封装 | `lib/api.ts` 等散落处 | `core/request.ts`、`core/session.ts`、`core/access.ts` | [host-integration.md](../host-integration.md) | 单元测试 + 浏览器实测（独立模式） |

## 3. 四个重点验收项对应的页面

| 验收项 | 覆盖页面 | 验证状态 |
| --- | --- | --- |
| 配置保存后实际生效 | 模型、MCP、技能、Managers、用户、Tracing 设置、设置弹窗、团队与 Agent | 浏览器实测（保存 → 刷新 → 仍在） |
| 只读权限 | 全部页面，观察者与团队成员两个账号 | 浏览器实测。聊天里没有按等级的「房间内只读」，等级只决定看得到哪些房间；未加入房间时输入框禁用（用故障注入验的） |
| 聊天切房与断线重连 | 助手、我的团队 | 浏览器实测（切房草稿与消息不串房；同步 5xx、同步被拦、浏览器离线、发送 5xx 四种断线，恢复后补齐且不重复） |
| 文件上传下载 | 文件页；聊天附件 | 都是浏览器实测（上传后取回的字节与原文件一致）；聊天里粘贴上传和失败后的「重试」没点过 |

## 4. 跨页面的已知偏差

逐页的偏差在各自文档的「偏差」一节。影响面跨页面的几条：

- 原版就没有按等级收起的写操作按钮（MCP、技能、任务看板的若干按钮），转写后照原样保留：只读账号看得到、点了后端回 403，页面就地提示。
- 图表库 recharts 换成 echarts，画布库换成 `@vue-flow`，聊天虚拟列表 `react-virtuoso` 换成 `virtua`；外观和交互对齐，像素级不保证一致。聊天里跳到远处的消息（时间线刻度、搜索命中、未读分割线）是直接到位，原版是平滑滚过去；目标就在附近时两边都是平滑滚动。
- 回放页原版是服务端读文件，转写后改为前端请求接口；免登录需要代理层放行，见 host-integration.md 第 6 节。
- 第三方 React 插件不能直接运行，插件接口换成了 Vue 组件；内置插件已全部转写。
- 模拟服务没有实现的路径：文件预签名直传、`.html` 产物样例、外置部署形态。这些分支只有单元测试。
