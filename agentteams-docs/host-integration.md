# 宿主接入指南

把 AgentTeams 模块接进宿主（yudao / Vben）时要碰的地方只有三处封装和一个安装入口，都在 `apps/web-antdv-next/src/agentteams/core/` 下。页面和组件不直接发请求、不直接读登录态，全部经过这三处。

| 封装 | 文件 | 管什么 |
| --- | --- | --- |
| 请求 | `core/request.ts` | 模块唯一的请求出口 `atFetch`：接口基址、凭据注入、401 处理 |
| 登录态 | `core/session.ts` | 会话适配器：请求头、当前用户和等级、退出登录、会话失效后去哪 |
| 权限 | `core/access.ts` | 等级判断（管理员 / 可操作 / 只读）和 403 的统一处理 |

菜单怎么入库、徽标怎么接，单独写在 [host-menu.md](./host-menu.md)。

**验证范围先说清楚**：

- 独立运行模式（自带登录页 + 模拟服务）是逐页在浏览器里验证过的。
- 宿主模式（宿主布局 + 宿主菜单 + 模块自带登录门）在浏览器里跑通过主要路径：宿主登录、后端菜单生成路由、页面渲染在宿主布局里、侧栏徽标、规范路径换到菜单路由。宿主后端用的是一个只实现登录 / 权限信息 / 菜单接口的桩，不是真实的 yudao 后端。
- 「宿主自己管登录、关掉模块的登录门」这条路径只有单元测试，没有端到端跑过；下面第 3 节的代码是示意。

## 1. 安装入口

`apps/web-antdv-next/src/bootstrap.ts` 里已经有：

```ts
const { installAgentTeams } = await import('#/agentteams/core/query-client');
installAgentTeams(app, { router });
```

它只做注册（vue-query、接口基址、缺省会话适配器、路由桥），不发请求、不改宿主状态；第一个 AgentTeams 页面挂载时模块才开始拉数据，离开模块页面 5 秒后停。

| 选项 | 缺省 | 说明 |
| --- | --- | --- |
| `router` | — | 传宿主的路由实例。不传的话模块内的页面跳转和深链不工作 |
| `entryGate` | `true` | 模块自带的登录门。宿主自己管登录时传 `false`（见第 3 节） |

## 2. 请求

- 所有接口路径都以 `/api/` 开头，与宿主的 `/admin-api` 不冲突。
- 缺省同源：浏览器请求 `/api/...`，由网关或开发代理转到 AgentTeams 的后端。开发代理在 `vite.config.ts`，设了 `VITE_AT_MOCK_TARGET` 才启用，会转发 `/api`、`/plugins`（服务端安装的插件）和 `/__mock`（模拟服务的控制接口）。
- 后端在别的域名时，设 `VITE_AT_API_BASE=https://…`，或运行时调用：

```ts
import { configureRequest } from '#/agentteams/core/request';

configureRequest({ baseUrl: 'https://at.example.com', crossOriginCredentials: 'include' });
```

  跨域时后端要允许带凭据的 CORS；原版的会话 cookie 是 `SameSite=Lax`，跨站请求不会带，所以跨域部署基本只能走请求头鉴权（第 3 节的 `getAuthHeaders`）。能同源就同源。
- 下载链接、`<img src>` 这类不经 `atFetch` 的地址用 `resolveApiUrl(path)` 取，基址才会生效。
- 401 的处理只针对数据面 `/api/agentteams/*`：收到 401 后先问 `/api/auth/session` 确认会话确实失效，才清理凭据并调用适配器的 `onUnauthorized`；权限不足造成的 401 不会把用户踢出去。`/api/auth/*` 的 401 永远不触发（登录页要就地显示「密码错误」）。10 秒内第二次 401 不再弹回，交给页面显示错误，避免死循环。

## 3. 登录态

### 3.1 缺省行为（不改任何东西）

模块自带登录门：每个 AgentTeams 页面渲染前先探测后端的部署形态和会话，未登录就在页面上盖一层登录页（或后端配置页、首次启动向导），登录成功后整页刷新。凭据按原版存放：会话 cookie `at_dash_sess`，加上浏览器本地保存的 Matrix token。等级和用户名来自 `/api/auth/session`。

这种方式下宿主和 AgentTeams 是两套登录，用户要登录两次。

### 3.2 宿主接管登录

三步：

1. 关登录门：`installAgentTeams(app, { router, entryGate: false })`。
2. 换会话适配器：告诉模块请求带什么头、退出和失效时做什么。
3. 把当前用户名和等级写进模块的 store（页面按原版直接读它）。

```ts
// 示意，未在真实宿主后端上验证。放在宿主登录成功、拿到用户信息之后。
import { resetUnauthorizedState } from '#/agentteams/core/request';
import {
  createDefaultSessionAdapter,
  setSessionAdapter,
} from '#/agentteams/core/session';
import { useAgentTeamsStore } from '#/agentteams/lib/agentteams-store';

setSessionAdapter(
  createDefaultSessionAdapter({
    // 每个数据面请求要补的头，键名小写；请求上已有的同名头不覆盖
    getAuthHeaders: () => ({ authorization: `Bearer ${hostAccessToken()}` }),
    // 用户点「退出登录」
    logout: () => hostLogout(),
    // 会话确认失效之后去哪（缺省是整页回到当前地址显示模块自己的登录页）
    onUnauthorized: () => hostGoLogin(),
    clearCredentials: () => {},
  }),
);

const store = useAgentTeamsStore.getState();
store.setSessionUser(hostUser.username);
store.setUserLevel(mapHostRoleToLevel(hostUser.roles)); // 3 / 2 / 1，见第 4 节

// 宿主内重新登录（没有整页刷新）成功后调用一次，恢复 401 处理
resetUnauthorizedState();
```

要点：

- 第 3 步不能省。不写的话 store 停在初始值（等级 3、用户名为空）：所有人都按管理员显示，工具栏里的账号菜单也不出现。
- 后端必须认宿主带过去的凭据。原版代理层认的是自己的会话 cookie 或 `Authorization: Bearer <Controller token / Matrix token>`；要让它认宿主的 token，需要在代理层或网关上做一次换票，这是后端的工作，前端这边只负责把头带上。
- 聊天（Matrix）另有一份凭据：原版登录接口在响应里下发 Matrix token，前端存在本地用来建立聊天同步。宿主接管登录后，这份 token 也要由后端在某个接口里给出并写入 `useMatrixStore`，否则聊天页连不上。这一步没有现成封装，需要结合后端的换票方式再定。

## 4. 权限

等级是原版的会话标尺，三档：

| 等级 | 含义 | 界面表现 |
| --- | --- | --- |
| 3 | 管理员 | 全部功能 |
| 2 | 团队成员 | 能操作自己有权的资源；看不到「用户」「Managers」 |
| 1 | 观察者 | 只读；看不到「文件」；写操作的按钮禁用或不出现 |

- 代码里统一用 `core/access.ts`：`isAdmin(level)`（≥ 3）、`canOperate(level)`（≥ 2）、组合式 `useAccess()`。
- 等级只决定界面怎么显示，真正的拦截在后端。后端回 403 时，页面用 `useReadOnlyOn403()` 就地切到只读并显示后端给的原因，不会白屏或弹回登录。
- 宿主的角色怎么映射到 3 / 2 / 1 由宿主决定（上面的 `mapHostRoleToLevel`）。菜单层面的可见性在宿主模式下由后端菜单的角色授权控制，`host-menu.md` 第 1 节列了每个页面的最低等级。

## 5. 环境变量

写在 `apps/web-antdv-next/.env*` 或构建环境里。

| 变量 | 缺省 | 作用 |
| --- | --- | --- |
| `VITE_AT_STANDALONE` | 空 | `true` = 独立运行模式（`.env.agentteams` 已设） |
| `VITE_AT_API_BASE` | 空（同源） | 接口基址 |
| `VITE_AT_MOCK_TARGET` | 独立模式下 `http://127.0.0.1:8787` | 开发代理目标，只在 `vite dev` 时有用 |
| `VITE_AT_STATIC_MENU` | 空 | `true` = 宿主模式下不用后端菜单，直接用模块的静态菜单 |
| `VITE_AT_BASE_PATH` | 空 | 对应原版 `NEXT_PUBLIC_BASE_PATH`：后端接口挂在子路径下时用 |
| `VITE_AT_CONTROLLER_URL` | 空 | 对应原版 `NEXT_PUBLIC_AGENTTEAMS_CONTROLLER_URL` |
| `VITE_AT_ARTIFACT_PREVIEW_MAX_BYTES` | 空（用代码缺省） | 产物预览的大小上限 |
| `VITE_AT_PLUGIN_DEV_URLS` | 空 | 插件开发时的远程入口地址 |
| `VITE_AT_TRACING_DEMO` | 空 | `true` = 注册链路追踪演示页 `/agentteams/tracing-demo`（对应原版 `AGENTTEAMS_TRACING_DEMO`，平时不需要） |
| `VITE_AT_BUILD_ID` / `VITE_AT_BUILT_AT` | git 短 sha / 构建时刻 | 「关于」里显示的构建标识 |

## 6. 需要后端或网关配合的点

| 事项 | 说明 |
| --- | --- |
| 回放页免登录 | 原版的回放页 `/replay/<id>` 是服务端直接读文件，不需要登录（链接即凭据）。转写后改为前端请求 `GET /api/agentteams/replay/export?id=<id>`。要保持免登录，代理层需要对「GET + 带 `id` + 不带 `room`」这一种请求放行；不放行也能用，未登录的人打开链接会先看到登录页，登录后回到回放 |
| 路由回落 | 页面路径都在 `/agentteams/` 下，是 history 路由；静态服务器要把未命中的路径回落到 `index.html` |
| `/plugins/` | 服务端安装的插件从 `/plugins/<id>/` 加载，要和 `/api` 一样代理到后端 |
| 语音输入资源 | `pnpm -C apps/web-antdv-next prepare:speech` 生成的 `public/speech/` 要随静态资源一起部署（约 63 MB，可选） |
| 旧链接 | 原版的地址是 `/#/workbench/tasks` 这种 hash 形式，新地址是 `/agentteams/workbench/tasks`。旧的 hash 链接不会自动跳到对应页面，需要的话在网关上做一次重定向 |

## 7. 宿主模式下的已知限制

- 回放页在宿主模式下渲染在宿主布局里，并且先过宿主自己的登录；免登录的回放只在独立运行模式下成立。
- 任务看板带 `?project=` 的每个链接会在宿主的标签栏里各开一个标签。
- 侧栏徽标缺省只在打开着本模块页面时有数，离开约 5 秒后清掉；要常驻更新见 `host-menu.md` 第 6.3 节的 `holdRuntime`。
- 模块页面没有开 keep-alive（菜单的 `keepAlive` 都是 `false`），开启后的行为没有验证过。
- 设置弹窗由模块的页面外壳渲染，只有当前在模块页面里时才弹得出来。
- 原版支持的第三方 React 插件不能直接运行（插件接口换成了 Vue 组件）；内置插件已全部转写。
