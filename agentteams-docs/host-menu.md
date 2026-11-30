# 宿主模式菜单接入

宿主（yudao）默认模式下侧栏来自后端菜单。AgentTeams 的菜单数据由 `apps/web-antdv-next/src/agentteams/routes.ts` 的 `buildHostMenus()` 导出（纯 JSON），据此写入 `system_menu` 并给角色授权即可。独立运行模式（`VITE_AT_STANDALONE=true`）不走这里，侧栏由静态路由生成。

## 1. `buildHostMenus()` 的输出

返回顶层 6 个节点，字段与 `system_menu` 一一对应（`name` / `path` / `component` / `componentName` / `icon` / `sort` / `type` / `visible` / `keepAlive` / `alwaysShow` / `status` / `permission`）；`parentId` 按 `children` 的嵌套关系在入库时填。

| 顺序 | name | type | 最终路径 | componentName | icon | 子项（按 sort） |
| --- | --- | --- | --- | --- | --- | --- |
| 1000 | 助手 | 2 菜单 | `/agentteams/menu/chat` | `AtMenuChat` | `lucide:bot` | — |
| 1001 | 我的团队 | 2 菜单 | `/agentteams/menu/my-teams` | `AtMenuMyTeams` | `lucide:users` | — |
| 1002 | 工作台 | 1 目录 | `/agentteams/menu/workbench` | `AtMenuGroupWorkbench` | `lucide:hammer` | 待你处理、任务看板、产物、编码执行、自动化、Tracing |
| 1003 | 资产中心 | 1 目录 | `/agentteams/menu/assets` | `AtMenuGroupAssets` | `lucide:library` | 模型、工具、技能、知识库、文件 |
| 1004 | 成员与团队 | 1 目录 | `/agentteams/menu/members` | `AtMenuGroupMembers` | `lucide:users` | 团队与Agent、用户、Managers |
| 1005 | 管理 | 1 目录 | `/agentteams/menu/admin` | `AtMenuGroupAdmin` | `lucide:settings` | 审计、总览、成员与团队（容器页）、插件页面（隐藏） |

- 前五项与原版侧栏（`workspace-navigation.tsx`）的顺序、显示名、图标一致。
- 「管理」是原版侧栏没有的一组：审计、总览在原版的入口是 设置 → 管理，「成员与团队」容器页只能经链接或等级回退到达。不需要这组时可以整组不入库，这几页仍可按规范路径访问（见第 2 节）。
- 「管理」组里的「插件页面」是 `visible: false` 的隐藏项（`path: 'plugin/:routeId'`），只为了让插件注册的页面在宿主里有对应的菜单路由；要用插件页就连同它一起入库并授权。
- 子节点的 `path` 是相对段（就是 section id，如 `tasks`），宿主把它拼成 `父路径/段`，例如 `/agentteams/menu/workbench/tasks`。
- 两个不入库的补充字段：
  - `at`（只有页面节点有）：`{ section, canonicalPath, minLevel?, hiddenByFlag? }`。`minLevel` 是原版会话标尺的最低级别（3 管理员 / 2 团队成员 / 1 观察者），有值的页面只授权给对应角色：文件 ≥ 2，用户、Managers = 3，Tracing ≥ 1。`hiddenByFlag: 'taskBoard'`（任务看板、产物）表示原版在关闭任务看板开关时把它从侧栏隐藏；宿主菜单是静态数据，不会跟着开关变，需要的话按角色不授权。
  - `note`（只有「管理」目录有）：给写 SQL 的人看的说明。

## 2. `/agentteams/menu/…` 与规范路径的关系

每个页面有两条路由，渲染同一个薄视图：

| | 规范路径路由 | 菜单路由 |
| --- | --- | --- |
| 来源 | 模块静态注册（`src/router/routes/modules/agentteams.ts`），任何模式都在 | 宿主按后端菜单生成，只有菜单入库并授权后才有 |
| 路径 | `/agentteams/<原版分层 hash 路径>`，如 `/agentteams/workbench/tasks`、`/agentteams/console/governance/tracing` | `/agentteams/menu/<菜单>/<section>`，如 `/agentteams/menu/workbench/tasks`、`/agentteams/menu/workbench/tracing` |
| 路由名 | `AgentTeams<Section>` | `AtMenu<Section>`（= 菜单的 `componentName`） |
| 进不进侧栏 | 不进（`hideInMenu`） | 进 |

- 之所以有两套：yudao 子菜单的路径恒为"父路径/自身 path"，而原版的路径层级和侧栏层级不是一回事（Tracing 的路径在 `console/governance` 下，侧栏在「工作台」里），用后端菜单拼不出规范路径。顶层前缀用 `/agentteams/menu` 是为了和规范路径、静态目录路由（`/agentteams/group/<id>`）都不相撞。
- 路由桥（`core/router-bridge.ts`）按路由名认页，不按路径：访问规范路径时，如果对应的 `AtMenu*` 路由已注册，就原地换到菜单路由（保留 query 和 hash，不新增历史记录），于是侧栏高亮、面包屑、标签页都落在菜单项上；模块内部的跳转（`setActiveSection`、深链、插件 `navigate`）同样优先走菜单路由。菜单路由不存在（没入库、当前角色没授权、独立模式）时停在规范路径，页面照常渲染，只是侧栏没有对应的高亮项。
- 对外的链接、文档、深链一律写规范路径（完整清单见 `PLAN.md` 的「路由清单」）；不要把 `/agentteams/menu/…` 写进外部链接，它取决于菜单怎么入库。
- 深链参数两条路由通用（`?room=`、`?q=`、`?project=`、`?loop=`、`?tab=`、`?entity=` 等，见「路由清单」）；插件页是 `…/plugin/<routeId>?plugin=<pluginId>`。

## 3. `component` 与 `componentName`

- 页面节点（type 2）的 `component` 填 `src/views/` 下薄路由页的相对路径，不带 `.vue`，例如 `agentteams/workbench/space/chat/index`、`agentteams/console/governance/tracing/index`、`agentteams/plugin/index`。目录是按规范路径的 区/组/页 排的，和菜单层级无关，以 `buildHostMenus()` 的输出为准，不要按菜单位置去猜。
- 目录节点（type 1）的 `component` 留空，宿主会给带子项的顶层菜单套上 `BasicLayout`。
- `componentName` 必须原样使用：页面是 `AtMenu<Section 的 PascalCase>`（`AtMenuChat`、`AtMenuMyWorkbench`、`AtMenuTeamAgents` …），插件页是 `AtMenuPlugin`。宿主用它当路由名，路由桥靠这个名字把菜单路由和页面对上；改了名字页面仍能打开，但规范路径不会跳到菜单路由，模块内跳转后侧栏高亮会丢。目录的 `componentName`（`AtMenuGroup*`）只要求全局不重名。
- `keepAlive` 全部是 `false`。打开后的行为（页面被缓存时路由桥、轮询是否正常）没有验证过，入库时保持 `false`。

## 4. 图标

- `icon` 是 Iconify 名，格式 `lucide:<kebab-case>`（`lucide:bot`、`lucide:layout-dashboard`），与原版使用的 lucide 图标同名。
- 前三个分组下的子项 `icon` 是空串：原版侧栏的子项只有文字，没有图标，宿主对空串不渲染图标。「管理」组的子项带图标（原版 设置 → 管理 的按钮有图标）。
- 宿主渲染字符串图标走 Iconify，默认在线加载图标数据；内网部署需要宿主按自己的方式提供离线图标集（或换成宿主已内置的图标名）。静态菜单模式不受影响，它直接用随包内置的图标组件。

## 5. 不用后端菜单的做法

构建时设 `VITE_AT_STATIC_MENU=true`，模块的静态路由会直接出现在宿主侧栏里（同样的六组，路径是规范路径，分组目录是 `/agentteams/group/<id>`），不需要入库。这种方式没有按角色授权，`minLevel` 不足的页面仍然显示在菜单里，进入后由页面自己的等级回退处理；需要按角色区分菜单的环境用后端菜单。
