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
- 路由桥（`core/router-bridge.ts`）按路由名认页，不按路径：访问规范路径时，如果对应的 `AtMenu*` 路由已注册，就原地换到菜单路由（保留 query 和 hash，不新增历史记录），于是侧栏高亮、面包屑、标签页都落在菜单项上；模块内部的跳转（`setActiveSection`、深链、插件 `navigate`）同样优先走菜单路由。整页加载时宿主的首次导航可能在路由桥装好之前就结束了，这种情况下导航结束后会补换一次（地址栏先是规范路径，随即换成菜单路径）。菜单路由不存在（没入库、当前角色没授权、独立模式）时停在规范路径，页面照常渲染，只是侧栏没有对应的高亮项。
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

## 6. 菜单徽标（数字与红点）

原版侧栏上的未读数字和红点做成了可复用的函数，在 `apps/web-antdv-next/src/agentteams/shell/nav-badges.ts`。两种模式都已接好：

- 独立模式：`shell/standalone-layout.vue`。
- 宿主模式：`src/layouts/basic.vue` 里挂了一个无界面组件 `shell/host-nav-badges.ts`，它把徽标写到宿主自己的侧栏菜单上。菜单里没有本模块的页面时这个组件不加载，对宿主没有任何影响。

宿主模式的验证范围：在浏览器里跑过后端菜单和静态菜单（第 5 节）两种方式，宿主后端用的是一个只实现登录、权限信息、菜单接口的桩，不是真实的 yudao 后端。验证到的行为：侧栏数字与独立模式一致；点到宿主自己的页面约 5 秒后徽标清掉，回到本模块页面后恢复；宿主自己菜单项上的徽标不受影响。

### 6.1 提供了什么

| 导出 | 作用 |
| --- | --- |
| `useNavBadges()` | 返回 `{ countMap, sectionsWithNotifications, agentRooms, workerCount, teamCount, managerCount }`，都是 `ComputedRef`。在组件 `setup` 或 `effectScope` 里调用。只读运行时和 store，自己不发请求、不占用运行时；运行时没在跑时数字全为零、红点全无 |
| `applyNavBadges(menus, context)` | 给一棵 `MenuRecordRaw` 菜单树打徽标，返回新树，不改入参。规范路径和 `/agentteams/menu/…` 两种路径都认，路径末尾的 `/` 忽略；不认识的菜单项（宿主自己的页面）连同它自己的徽标原样保留；本模块的菜单项每次都重写 `badge` / `badgeType` / `badgeVariants`，计数归零后徽标随之消失 |
| `menuBadge(menuId, context)` / `pageBadge(section, context)` | 单个一级菜单 / 单个子项的徽标，返回 `{ badge?, badgeType, badgeVariants }` 或 `null`。不用 `applyNavBadges` 而要自己画徽标时用 |
| `formatBadgeCount(n)` | 超过 99 写作 `99+` |
| `restoreChatRoom(agentRooms)` | 点「助手」后恢复上次所在的会话，见 6.4 |

`context` 是 `{ activeSection, countMap, sectionsWithNotifications }`；`activeSection` 是当前所在的 section，不在本模块页面时传 `null`。

### 6.2 规则（与原版侧栏一致）

- `countMap` 的键：`chat` = 当前用户可进的助手会话里有未读的房间数（按房间算，不按消息算）；`my-teams` = 已加入且有未读的团队房间数 + 待接受的邀请数；`my-workbench` = 「等我」总数；`team-agents` = 团队数 + Worker 数；`managers` = Manager 数。
- 一级菜单只有「助手」「我的团队」「工作台」显示数字，子项的数字不往上汇总。
- 红点只打在一级菜单上：组内任一 section 在最近 5 分钟内有未读通知、当前不在这个菜单下、且这个菜单没有数字。
- 子项只有数字，没有红点：「待你处理」「团队与Agent」「Managers」。
- 「管理」组原版侧栏没有，不带徽标。
- Vben 的侧栏折叠成只剩图标、或者菜单横排时，Vben 自己不显示 `badge`，这两种形态下数字和红点看不到。

### 6.3 宿主布局里的接法

`src/layouts/basic.vue` 里已经有：

```vue
<script setup>
import { menusIncludeAgentTeams } from '#/agentteams/routes';

const AgentTeamsNavBadges = defineAsyncComponent(
  () => import('#/agentteams/shell/host-nav-badges'),
);
const hasAgentTeamsMenu = computed(() =>
  menusIncludeAgentTeams(accessStore.accessMenus),
);
</script>

<template>
  <BasicLayout>
    <template #extra>
      <AgentTeamsNavBadges v-if="hasAgentTeamsMenu" />
    </template>
  </BasicLayout>
</template>
```

宿主换了布局文件时照这个样子挂一次即可；也可以在布局的 `setup` 里直接调 `useHostNavBadges(options)`，效果相同。

| 选项（组件 prop 同名） | 缺省 | 说明 |
| --- | --- | --- |
| `holdRuntime` | `false` | 缺省只有打开着本模块页面时徽标才有数，离开约 5 秒后清掉（徽标数据来自应用级运行时 `core/runtime.ts`，它只在本模块页面打开时才跑）。设为 `true` 后布局存活期间一直占用运行时，在宿主自己的页面上徽标也在更新；代价是健康检查、Worker / 团队 / Manager / 用户列表的轮询和 Matrix 长轮询在整个登录期间常驻。这个选项只有单元测试，没有在浏览器里验证过 |
| `restoreChat` | `true` | 点「助手」后恢复上次所在的会话，见 6.4 |

工作方式和几个边界：

- 每次都拿 store 里现有的菜单算一遍，只有徽标真的变了才写回 `accessStore`。所以宿主在别处重新生成菜单（切换租户、刷新权限）后会自动跟上，不需要通知本模块。
- 菜单里没有本模块的菜单项时一次都不写；宿主自己菜单项上的 `badge` 原样保留。
- 菜单的可见性在宿主模式下由后端菜单的角色授权决定，这里不做裁剪。独立模式用的是 `shell/standalone-menu.ts` 的 `filterStandaloneMenus(menus, { level, taskBoardVisible })`（按清单里的 `minLevel` / `hiddenByFlag`），它按规范路径认页面，静态菜单模式（第 5 节）的路径也是规范路径，想按等级裁剪时可以复用（没有在静态菜单模式下验证过）。
- 要自己画徽标（不用 Vben 的 `badge` 字段）时，用 6.1 的 `useNavBadges()` 加 `menuBadge()` / `pageBadge()`。

### 6.4 点「助手」恢复上次会话

原版点侧栏的「助手」时，如果上次所在的房间仍是可进的助手会话，会直接回到那个房间。Vben 的菜单项渲染成 `<a role="menuitem" :href>`，并在自己的点击处理里 `stopPropagation`，布局拿不到「菜单被点」的事件。所以两种模式都是在 document 的捕获阶段监听点击，用 `shell/standalone-menu.ts` 的 `isMenuItemClick(event, href)` 认出「助手」菜单项，推迟到菜单完成跳转后调 `restoreChatRoom(agentRooms.value)`。宿主模式下由 `host-nav-badges` 一并处理（后端菜单的 `/agentteams/menu/chat` 和静态菜单的规范路径都认），不想要时传 `restoreChat: false`：点「助手」就只是进到聊天页，打开哪个房间由聊天页自己决定。

宿主模式下这一条的验证：恢复逻辑有单元测试；浏览器里只核对了监听认的标记（`a[role="menuitem"]` 与 `href`）和 Vben 实际渲染出来的一致，没有单独做「切房 → 离开 → 点助手 → 回到原房间」的端到端用例。

## 7. 入口鉴权门与会话

- 模块自带一道入口鉴权门（`shell/entry-gate.ts`）：每个 AgentTeams 页面渲染前先探测部署模式和会话，未登录时用一个盖满视口的覆盖层显示登录页 / 后端配置页 / 首次启动向导，登录成功后整页刷新。缺省开启。
- 宿主自己管登录时关掉它：`installAgentTeams(app, { router, entryGate: false })`（在 `src/bootstrap.ts` 里）。关掉后页面直接渲染，不发探测请求。
- 关掉之后，会话要由宿主提供：调用 `core/session.ts` 的 `setSessionAdapter(createDefaultSessionAdapter({ ...覆盖项 }))`，覆盖请求头、退出登录、401 之后去哪。另外，转写后的组件按原版直接读 `useAgentTeamsStore` 的 `userLevel` / `sessionUser`，所以宿主还要把等级和用户名写进这个 store（`setUserLevel` / `setSessionUser`）；不写的话 store 停在初始值（`userLevel` 为 3 即管理员，`sessionUser` 为 `null`）：所有人都按管理员显示，页面工具栏里的账号菜单因为没有用户名而不出现。
- 当前 `bootstrap.ts` 没有传 `entryGate`，也就是门是开着的；「宿主管登录 + 关门」这条路径只有单元测试（开关本身），没有端到端验证过。

## 8. 侧栏上其他原版行为的落点

原版侧栏不再渲染，下面这些在独立模式的布局里已经落到 Vben 的布局上；宿主布局要保持一致时按同样的口径取值：

| 原版 | 取值 / 入口 |
| --- | --- |
| 品牌区副标题 | `userLevel >= 3` 是「管理工作区」，否则「团队工作区」 |
| 账号菜单里的角色名 | `userLevel` 为 3「管理员」、2「团队成员」、其余「观察者」 |
| 侧栏底部的「设置」 | `useAgentTeamsStore.getState().openSettings()`。设置弹窗由本模块的页面外壳渲染，只有当前路由是本模块的 section 页面时才弹得出来；在宿主自己的页面或回放页上调用没有可见效果 |
| 退出登录 | `getSessionAdapter().logout()` |
| 当前 section 变化的通知 | 插件事件 `host:section-changed`，由 `installAgentTeams` 在 `router.afterEach` 里统一发出，宿主不用管 |

宿主模式下，页面内的工具栏会自带账号菜单（用户名 · 角色、退出登录；store 里有用户名时才出现）和「打开设置」按钮，所以上表的角色名、「设置」、退出登录三项在宿主模式下不接也不缺功能，副标题则没有对应的显示位置；独立模式下账号菜单在 Vben 顶栏的用户下拉里，工具栏里不再重复。
