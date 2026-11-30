# 01 认证 / 权限 / 请求层盘点（AgentTeams Dashboard v1.4.1 @ 89abfcb）

> 源码根：`<源端仓库>`（下文路径均相对该目录）。
> 只读调研，未改源码。行号以该 commit 为准。"未核实/不明确"项集中在第 8 节。

## 0. 结论速览

| 主题 | 结论 |
|---|---|
| 等级定义 | 存在**两套相反的标尺**。Human CRD `permissionLevel`：1=L1 管理员、2=L2 团队成员、3=L3 Worker 级。Dashboard 会话 `level`（前端 `userLevel`、头 `x-agentteams-user-level`、rbac-engine）：**3=管理员、2=操作者（头部文案"团队成员"）、1=观察者**。映射 `mapCrLevelToDashLevel`：CRD 1→3、2→2、其余→1（`src/lib/dashboard-session.ts:190-194`）。 |
| "只读"的含义 | 会话 level 1 只有 `view`；level 2 多 `wake/sleep/ensure-ready`；全部 `create/update/delete/manage` 需要 level 3（`src/lib/rbac-engine.ts:25-31`）。 |
| UI 只读的三种实现 | (a) 按 `userLevel` 隐藏/禁用/横幅；(b) 响应体能力位（`envEditable`、`canConfigure`、`capabilities.*.canEdit`）；(c) **反应式**：读/写收到 403 后把面板翻成只读并显示内联提示。没有全局 403 处理。 |
| 很多按钮不设门 | "创建 Agent / 创建团队 / 创建用户"、列表批量唤醒/休眠/删除等**不按 `userLevel` 隐藏**，低等级点击后由 BFF 返回 403，经 toast 展示。 |
| 请求层 | 没有统一的 axios 实例；全局**猴补 `window.fetch`**（`installClientAuthFetch`）注入 Bearer 并处理 401；另有 `apiUrl()`、`requestJson()`、`proxyRequest()`、`conditionalFetch()` 及若干各自为政的封装；67 个文件 167 处直接 `fetch(`。 |
| 401 | 不直接登出：先探 `/api/auth/session`，确认会话已死才清理并跳 `/?reason=unauthorized&from=data401`，10 秒内不二次跳转。 |
| 前端默认 level | store 默认 `userLevel: 3`；有状态模式 `data.level ?? 3`、无状态 `?? 1`；导航在 level 未知时全量显示（测试明确 "fail-open UI, server enforces"）。 |

## 1. 部署 / 认证模式

### 1.1 模式开关（全部是服务端环境变量）

| 模式 | 开关 | 位置 | 效果 |
|---|---|---|---|
| 有状态（默认） | 无 | `src/lib/dashboard-session.ts` | HttpOnly 签名 cookie `at_dash_sess` + 进程内存会话表（最多 1000 条，7 天）。容器重启后全员重新登录。 |
| 无状态 / "static mode" / F7 | `DASHBOARD_STATELESS=1` | `src/lib/static-mode.ts` `isStatelessAuthMode()` | 服务端零凭据；浏览器 Bearer token 即凭据，每请求由 middleware 解析身份（5 分钟缓存）。 |
| 关闭认证 | `AGENTTEAMS_AUTH_DISABLED=true` | `src/middleware.ts:90-102` | 注入用户 `AGENTTEAMS_LOCAL_USER ?? 'local-admin'`、等级 `AGENTTEAMS_LOCAL_USER_LEVEL ?? 3`（非数字→3），响应头 `x-agentteams-auth-mode: disabled`。 |
| 共享模式 | `DASHBOARD_SHARED_MODE=1` | `src/lib/backend-config.ts:671` `isSharedMode()` | 会话密钥只认 env（缺失即拒绝登录）；登录后仅 level 3 可保存后端配置；未设 `DASHBOARD_SETUP_TOKEN` 时登录前写入口关闭。 |
| Higress 外部适配 | `AGENTTEAMS_HIGRESS_ADAPTER_MODE=external` | `src/app/api/higress/access.ts` | `/api/higress/*` 改为要求有效的 Higress Console 会话。 |
| 部署形态 | `AGENTTEAMS_DEPLOYMENT_MODE` / `AGENTTEAMS_KUBE_MODE` / SA token 文件 | `src/app/api/agentteams/mode/route.ts` | `embedded` 或 `k8s`。 |

### 1.2 `GET /api/agentteams/mode`（公开，无需登录）

`src/app/api/agentteams/mode/route.ts:25-32`：

```json
{ "mode": "embedded", "source": "env", "authMode": "stateful" }
```

```json
{ "mode": "k8s", "source": "filesystem", "authMode": "stateless",
  "defaultHomeservers": ["http://matrix:6167"] }
```

- `mode`：`AGENTTEAMS_DEPLOYMENT_MODE ∈ {embedded,k8s}` → `source:'env'`；否则 `AGENTTEAMS_KUBE_MODE`（`incluster`/`k8s`→k8s，`embedded`→embedded，`source:'env'`）；否则存在 `/var/run/secrets/kubernetes.io/serviceaccount/token` → `k8s`，否则 `embedded`（`source:'filesystem'`）。
- `authMode`：`'stateless' | 'stateful'`。
- `defaultHomeservers`：仅无状态时出现，值为 `serverHomeserverCandidates()`（上例数组内容为示意）。

### 1.3 客户端如何选登录流程

`src/app/page.tsx`：

1. L61 `fetch(apiUrl('/api/agentteams/mode'), {credentials:'same-origin'})`。
2. `authMode === 'stateless'` → 无状态分支（L74 起）→ `StatelessLoginPage`。
3. 否则有状态分支（L113 起）→ `BackendSetupPage` / `LoginPage` / `SetupWizard` / `AgentTeamsDashboard`。

`mode`（embedded/k8s）只影响两处展示：`src/hooks/use-deployment-mode.ts`（query key `['agentteams-mode']`，retry 1）的消费者 `agent-teams-dashboard.tsx:110` 与 `overview-section.tsx:350`（L679 `mode !== 'k8s'`、L687/L700 `mode !== 'embedded'` 区块）。`nav-items.ts` 中没有任何导航项或创建动作设置 `modes:`，即导航目前不随部署形态变化。

### 1.4 middleware 覆盖范围（决定 mock 的鉴权边界）

`src/middleware.ts`，matcher：`['/dashboard', '/dashboard/:path*', '/api/agentteams/:path*']`。

- `/dashboard[/...]` → 重定向到根（L55-60）。`OPTIONS` 直接放行（L64）。
- **只有 `/api/agentteams/*` 走 middleware**。`/api/auth/*`、`/api/matrix/*`、`/api/higress/*`、`/api/dashboard/*`、`/api/self-update`、`/api/dashboard-build` 在各自 route 内自行鉴权或公开。
- `PUBLIC_PATHS`（L18-32，`startsWith` 匹配）：`/api/agentteams/setup/ensure-ai`、`/api/agentteams/setup/backends`（因此 `/setup/backends/test` 也公开）、`/api/agentteams/mode`、`/api/agentteams/healthz`。`setup/status` **不**公开。
- middleware 删除客户端自带的 `x-agentteams-user` / `x-agentteams-user-level`，再注入可信值。

| 分支 | 条件 | 响应 |
|---|---|---|
| 无状态降级 | `statelessDegradedResponse(pathname)` 命中（L113） | `501 {success:false, error:'「<label>」需要服务端凭据，当前为无状态部署（服务端零凭据），该功能不可用', code:'STATIC_MODE_UNAVAILABLE', capability}` |
| 无状态无 Bearer | L110-140 | `401 {error:'Unauthorized'}` |
| 无状态后端不可达 | 身份解析 `unreachable` | `503 {error:'无法解析身份（后端不可达）', detail}` |
| 无状态凭据无效 | 身份解析 `invalid` | `401 {error:'凭据无效或已失效，请重新登录', detail}` |
| 无状态成功 | | 透传，响应头 `x-agentteams-auth-mode: stateless` |
| 有状态无会话 | L142-153 | `401 {error:'Unauthorized'}` |

无状态降级前缀（`src/lib/static-mode.ts` `STATIC_DEGRADED_PREFIXES`，仅当无状态且未设 `AGENTTEAMS_AUTH_TOKEN` / `AGENTTEAMS_AUTH_TOKEN_FILE` 时生效）：

| 前缀 | capability | label |
|---|---|---|
| `/api/agentteams/storage/` | storage | 对象存储（MinIO） |
| `/api/higress/ai-routes` | gateway | 网关 AI 路由管理（Higress Console） |
| `/api/higress/ai-providers` | gateway | 网关模型提供方管理（Higress Console） |
| `/api/agentteams/wen-tian/logs` | logs | 节点日志 |
| `/api/agentteams/logs/` | logs | 组件日志 |
| `/api/agentteams/debug-log` | logs | 调试日志 |
| `/api/agentteams/agentspecs/` | nacos | Nacos Agent 目录 |
| `/api/agentteams/skills/nacos` | nacos | Nacos 技能目录 |
| `/api/agentteams/models/probe` | sglang | SGLang 模型探测 |
| `/api/agentteams/infrastructure` | infrastructure | 基础设施健康探测 |

已核实：`statelessDegradedResponse` 只在 `middleware.ts:113` 被调用，而 matcher 不含 `/api/higress/*`，所以表中两条 `/api/higress/*` **实际不会触发**。客户端代码没有任何地方引用 `STATIC_MODE_UNAVAILABLE`（501 只会以通用错误文案呈现）。

### 1.5 无状态身份解析阶梯

`src/lib/static-identity.ts`，`StaticIdentity {name; level: 3|2|1; teams}`，缓存 5 分钟，读取请求头 `x-agentteams-homeserver`：

| 顺序 | 探测 | 结果 |
|---|---|---|
| 1 | `/api/v1/me` 成功 | 按返回的 Human 取 name / level / teams |
| 2 | `/api/v1/humans` 可读 | level 3，name `'admin'` |
| 3 | `/api/v1/teams` 非空 | level 2 |
| 4 | `/api/v1/workers` 非空 → level 1；为空 → level 2、teams `[]` | |
| 5 | 全部拒绝 | `invalid`：'该凭据在当前 Controller 上无可用权限（token 可能已过期或账号未创建 Human CR）' |
| — | 网络错误 | `unreachable` |

## 2. 登录流程（端到端）

### 2.1 入口状态机 `src/app/page.tsx`

**有状态分支**

| 步骤 | 请求 | 判定 | 结果 |
|---|---|---|---|
| 1 | L113 `GET /api/auth/session` | `authenticated !== true` | 进入 2 |
| 2 | L122 `?setup=1` → `forceSetup`；L127 `reason==='unauthorized' && from==='data401'` → `dataPlaneRejected` | | |
| 3 | L133 `GET /api/agentteams/setup/backends` | L137 `forceSetup \|\| configured === false` | `BackendSetupPage onDone={handleLoginSuccess} reconfigure={forceSetup}`（L237），否则 `LoginPage` |
| 4 | 已登录：L149 `setUserLevel(data.level ?? 3)`、L152 `setSessionUser(data.username)` | | |
| 5 | L154 `GET /api/agentteams/setup/status/` | `setupRequired` | `SetupWizard onComplete={() => window.location.reload()}`（L249），否则 `AgentTeamsDashboard` |

**无状态分支**

| 步骤 | 请求 | 判定 | 结果 |
|---|---|---|---|
| 1 | L74 `GET /api/auth/session`（Bearer 由 fetch 补丁注入） | `authenticated` | L79 `setUserLevel(data.level ?? 1)`、L81 `setSessionUser(data.username)`，再 L84 `GET /api/agentteams/setup/status/`（L87） |
| 2 | | L94 `reason === 'unreachable'` | "后端不可达" 重试卡片（L200 刷新按钮） |
| 3 | | 其它 | L99-100 `staticReason = reason==='invalid' ? 'invalid' : (URL 带 ?reason=unauthorized ? 'unauthorized' : null)` → `StatelessLoginPage`（L216-224） |

登录成功统一 `window.location.reload()`（L184）。`setUserLevel` / `setSessionUser` 全仓只有这里调用。页面挂 `<Toaster position="top-right" richColors />`。

### 2.2 `POST /api/auth/login`（`src/app/api/auth/login/route.ts`，864 行）

请求体两种：

```json
{ "username": "alice", "password": "***", "adminUsername": "admin", "adminPassword": "***" }
```

```json
{ "controllerToken": "<controller admin token>" }
```

（`adminUsername/adminPassword` 可选，仅两者都填时客户端才发送。）

成功响应（均带 `Set-Cookie: at_dash_sess=...` 与 `cache-control: no-store, no-cache, must-revalidate, proxy-revalidate`）：

| 轨道 | 行 | 响应体 |
|---|---|---|
| Console（Higress 管理员账号） | L528-529 | `{success:true, user:{username, level:3}, mode:'higress', matrix:{accessToken,userId,deviceId,homeserver} \| null}`，并转发 Console cookie |
| Controller token | L598-599 | `{success:true, user:{username:'controller-admin', level:3}, mode:'controller-token'}` |
| Matrix（Human 账号） | L857 | `{success:true, user:{username, level}, mode:'matrix', matrix:{accessToken,userId,deviceId,homeserver}}` |

会话内 `teams`：level 3 → `[]`，否则 `human.accessibleTeams`。

失败响应（`{success:false, error, ...}`）：

| 状态 | `error` | 行 |
|---|---|---|
| 400 | `Username and password are required` | L285 |
| 401 | `Invalid username or password` | L292 / L664 / L684 |
| 401 | `Controller 管理员 token 无效` | L572 |
| 401 | `管理员账号验证失败（账号或密码不正确）` | ~L713 |
| 401 | `Invalid Human identity` | L738 / L804 |
| 401 | `旧版 Controller 无法验证该 Matrix 账号的权限：请在「L1 账号管理员验证」中填写管理员账号与密码，或改用 Controller 管理员 token 登录，或升级 Controller 后重试` | ~L792 |
| 502 | `Controller 无法验证用户身份，请确认已升级 Controller 并配置对应 Human` | L724 |
| 502 | `Controller 不可达，无法验证用户身份：请检查 Controller 地址配置，或升级 Controller 后重试` | ~L770 |
| 502 | `Login failed due to an internal server error` | L341 |
| 503 | `认证服务暂时不可用（Matrix 登录超时/不可达），请稍后重试`，附 `retryable:true` | L674-676 |
| 503 | `认证服务暂时不可用（Console 登录超时/不可达），请稍后重试`，附 `retryable:true` | L474-476 |
| 503 | `Session store unavailable: ...` | L439 / L586 / L841 |
| 503 | `Higress Console 部署配置错误（...）` | |

### 2.3 Cookie

`src/lib/dashboard-session.ts`：

- 名称 `at_dash_sess`（L29）；值 `base64url(JSON{sid,user,iat,exp}).<HMAC-SHA256 base64url>`（L225-227）。cookie 内**不含** Controller/Matrix token。
- 设置：`at_dash_sess=<v>; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800[; Secure]`（L304-312；`Secure` 仅 HTTPS 请求且 `DASHBOARD_COOKIE_SECURE !== '0'`）。
- 清除：`at_dash_sess=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`（L315-317）。
- 服务端会话结构（L39-53）：`{sid, user, level:1|2|3, crLevel, teams, credential, consoleCookie?, createdAt}`；`credential` 为 `{kind:'sa'} | {kind:'controller-token', token} | {kind:'matrix', token}`。

### 2.4 `GET /api/auth/session`（`src/app/api/auth/session/route.ts`）

全部 HTTP 200，除非特别注明。

| 模式 | 情况 | 响应体 | 行 |
|---|---|---|---|
| 无状态 | 无 Bearer | `{authenticated:false, reason:'no-credential'}` | L26 |
| 无状态 | 后端不可达 | `{authenticated:false, reason:'unreachable', detail}` | L30 |
| 无状态 | 凭据无效 | `{authenticated:false, reason:'invalid', detail}` | L36 |
| 无状态 | 成功 | `{authenticated:true, username, level, teams, mode:'stateless'}` | L41 |
| 有状态 | 无会话 | `{authenticated:false}` | L51 |
| 有状态 | matrix 凭据，重查 `/api/v1/me` 返回 401/403 | `{authenticated:false}` | L61 / L66 |
| 有状态 | matrix 凭据，重查其它失败 | **503** `{error:'Controller identity lookup failed'}` | |
| 有状态 | matrix 凭据，成功 | `{authenticated:true, username, level, mode:'matrix', higressSession:false}` | L72 |
| 有状态 | sa / controller-token | `{authenticated:true, username, level, mode: kind==='sa' ? 'higress' : 'matrix', higressSession}` | L95-101 |

注意：

- 有状态响应**没有** `teams` 字段；客户端也从不读取 `teams`。
- controller-token 登录后的会话 `mode` 是 `'matrix'`（不是 `'controller-token'`）。
- `higressSession` = 请求上带有有效 Higress Console cookie，或会话绑定的 `consoleCookie` 有效。

### 2.5 有状态登录页 `src/components/auth/login-page.tsx`

- `handleLogin`（L38-74）：
  ```ts
  fetch(apiUrl('/api/auth/login'), {
    method: 'POST', credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password,
      ...(adminUsername && adminPassword ? { adminUsername, adminPassword } : {}) }),
  })
  ```
  `if (!res.ok || !data.success) throw new Error(data.error || 'Login failed')`；`if (data.matrix?.accessToken) setMatrixAuth(data.matrix)`；`setTimeout(() => onLoginSuccess?.(), 100)`。错误内联显示（不走 toast）。
- `handleTokenLogin`（L79-108）：body 只有 `{controllerToken}`。
- 文案 / id：标题"欢迎回到 AgentTeams"；`higress-username`、`higress-password`；折叠区"L1 账号管理员验证"内 `admin-username`、`admin-password`；折叠的 `controller-token-only`；按钮"登录工作区"、"Token 登录"、"配置后端地址"（跳 `/?setup=1`）。
- `dataPlaneRejected` 横幅："登录凭据被 Controller 拒绝，请重新登录。若仍无法访问，请联系管理员检查 Human 权限和后端配置。"
- 测试 `login-page.test.tsx` 明确的行为：全新安装时用户名为空且聚焦密码；token 入口默认折叠；token 登录只提交 `controllerToken`；展示后端返回的错误文本；管理员字段仅两者都填才发送。

### 2.6 无状态登录页 `src/components/auth/stateless-login-page.tsx`

Props：`{onLoginSuccess, reason, detail, defaultHomeservers, fromData401}`。

- `loginWithFailover`（L47-87），对每个 homeserver 依次：
  ```ts
  fetch(apiUrl('/api/matrix/static-login'), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ homeserver, username, password, device_name: 'dashboard' }),
  })
  ```
  成功取 `{accessToken: data.access_token, userId: data.user_id, deviceId: data.device_id}`；**502** → 记 `${homeserver} 不可达（${data.error || '网络错误'}）` 并试下一个；其它状态 → 立即失败 `data.error || 登录失败 (HTTP ${status})`；全部失败默认 '所有 Matrix 地址不可达'。
- `handleLogin`（L115-164）：校验文案 '请先填写 Matrix 服务器地址'、`${url}：${err}`、'登录响应缺少凭据字段'；**登录前**先 `saveClientConfig({matrix_homeservers, controller_urls, controller_token, sglang})` 写 `at_cfg`；成功后 `setMatrixAuth({homeserver, accessToken, userId, deviceId})`，`setTimeout(onLoginSuccess, 100)`。
- 标题"AgentTeams Dashboard · 无状态模式"；id `sl-matrix-urls`、`sl-controller-urls`、`sl-controller-token`、`sl-username`（placeholder "l1 / l2 / l3"）、`sl-password`；L177 "凭据保存在本浏览器（localStorage），服务端零存储"。

### 2.7 Matrix 登录相关端点

| 端点 | 请求体 | 成功 | 失败 |
|---|---|---|---|
| `POST /api/matrix/login` | `{homeserver, username, password}` | 上游 Matrix 原始 JSON（`access_token`, `user_id`, `device_id`） | 400 `{error:'Missing required fields: homeserver, username, password'}`；403 `{error, reason}`；上游错误 `{error, code}`；502 `{error}` |
| `POST /api/matrix/static-login` | `{homeserver, username, password, device_name}` | 同上 | 403 `{error:'登录被拒绝：服务端未配置 MATRIX_HOMESERVER_ALLOWLIST（...）', reason:'allowlist-not-configured'}`；502 `{error, reason:'unreachable'}` |

其它 `/api/matrix/*` 代理要求 `?homeserver=` 查询参数 + `Authorization: Bearer <matrix token>`（超时 30s）。房间 join/leave/state-event 的 403：`{errcode:'M_FORBIDDEN', error}`。

### 2.8 登出

- `POST /api/auth/logout` → `200 {success:true}`，清除 `at_dash_sess` 与 `_hi_sess`。
- 头部 `src/components/dashboard/header.tsx` `handleLogout`：`fetch(apiUrl('/api/auth/logout'), {method:'POST', credentials:'same-origin'}).finally(() => window.location.replace('/'))`。**不清理** `matrix-store` / `at_cfg`（无状态模式下点"退出登录"后浏览器仍持有 Bearer，这一点见第 8 节）。
- 401 弹回路径（第 4.4 节）才会同时 `POST /api/auth/logout/` + `useMatrixStore.getState().logout()`。

### 2.9 首次启动流程

**(A) 后端地址配置（登录前）** `src/components/setup/backend-setup-page.tsx` + `src/app/api/agentteams/setup/backends/route.ts`

| 调用 | 行 | 请求 | 响应 |
|---|---|---|---|
| 状态 | L263 | `GET /api/agentteams/setup/backends`（`credentials:'same-origin'`） | 匿名：`{configured, setupTokenRequired, embedded:{defaults, healthy}}`。失败文案 '读取后端配置状态失败，请刷新重试' |
| 预填 | L318 | 同上 + `Authorization: Bearer <setup token>` | 授权后额外带 `backends` / `entries` / `effective`；响应里没有这些字段 = token 被拒 |
| 测试 | L397 | `POST /api/agentteams/setup/backends/test`，body 含 `token` | `{ok:true, results, effective, applied, switched}` |
| 保存 | L521 | `POST /api/agentteams/setup/backends`，body `{token, backends}` | `{ok:true, mode:'update'\|'first-launch', effective, switched, resolved, warnings?}` |

服务端规则（route L201 GET / L317 POST）：

- 预填授权条件：token 门关闭（`DASHBOARD_SETUP_TOKEN_ENFORCE=0`），或有会话，或 setup token 正确（`Authorization: Bearer` 优先，也接受 `?token=`，L241-257）。
- POST 校验：400 `{error: parsed.error ?? 'invalid payload'}` / `{error:'at least one address is required'}`。
- POST 有会话：共享模式且 `session.level < 3` → `403 {error:'shared-mode: only admin (L1) may save backend config'}`（L342-346）；否则**任何已登录用户都可保存**（写审计）。
- POST 无会话：`403 {error:'token-required'}`（L378）/ `403 {error:'invalid-token'}`（L381）。
- 客户端错误映射（L565-566）：`'token-required'` → '缺少首次启动 token'；`'invalid-token'` → '首次启动 token 不正确（见服务器日志 docker logs <容器>，或 env DASHBOARD_SETUP_TOKEN）'。保存按钮"保存并进入登录"。
- setup token 存 sessionStorage `agentteams.setupToken`（L52；保存成功后写入，遇 `invalid-token`/`token-required` 删除）。

**(B) 首次启动向导（登录后）** `src/components/setup/setup-wizard.tsx`

- 触发：`GET /api/agentteams/setup/status/` 返回 `{setupRequired:true}`。上游 404/405/501 时 BFF 返回 `200 {setupRequired:false, degraded:true}`。
- 提交（L52）：`POST /api/agentteams/setup/`，body `{llmProvider, llmApiKey, openaiBaseUrl?}`；`if (!res.ok || !data.success) throw new Error(data.error || 保存失败 (HTTP ${res.status}))`；成功 `setStep(3); onComplete?.()`（步骤 1 直接到 3）。标题"首次启动配置"。
- BFF：上游失败 → `{error: <上游文本>}` + 上游状态码；成功默认 `{success:true}`。

**(C) 登录后的后端页签** `src/components/dashboard/settings/backend-tab.tsx`：L271 `GET /api/agentteams/setup/backends/`（`cache:'no-store'`）、L341 `POST …/test/`、L401 `POST …/backends/`，均不带 token（靠会话）。UI 不按 `userLevel` 设门，共享模式的 403 由服务端给出。

## 3. 权限模型

### 3.1 两套标尺

| Human CRD `permissionLevel`（`human-types.ts:12-16`） | Dashboard 会话 level | rbac-engine 名称（`rbac-engine.ts:124-128`） | 头部文案（`header.tsx:107`） | 允许动作（`rbac-engine.ts:25-31`） |
|---|---|---|---|---|
| 1 = L1 管理员 | **3** | 管理员 | 管理员 | `view, create, update, delete, wake, sleep, ensure-ready, manage` |
| 2 = L2 团队成员 | **2** | 操作者 | 团队成员 | `view, wake, sleep, ensure-ready` |
| 3 = L3 Worker 级 | **1** | 观察者 | 观察者 | `view` |

- 未知 level 按 level 1 处理（`getLevelPermissions`，L33-35）。
- **文案里 L 编号混用**：大多数"L1 管理员"指 CRD 标尺（= 会话 level 3）；但审计页文案 "L3+ 平台管理员 / L2 操作员"、插件路由 "admin (L3) required" 用的是会话标尺。移植时 UI 文案照抄，逻辑一律按会话 level（3 最高）写。

### 3.2 用户如何获得 level

| 途径 | level 来源 |
|---|---|
| Console 管理员账号登录 | 固定 3 |
| Controller token 登录 | 固定 3（用户名 `controller-admin`） |
| Matrix / Human 账号登录 | Controller 返回的 Human CR `permissionLevel` 经 `mapCrLevelToDashLevel` 映射；`teams = accessibleTeams` |
| 无状态 Bearer | `static-identity.ts` 阶梯（1.5 节） |
| 关闭认证 | `AGENTTEAMS_LOCAL_USER_LEVEL ?? 3` |
| 前端 | `page.tsx` 把 `/api/auth/session` 的 `level` 写入 `useAgentTeamsStore().userLevel`（默认 3，`agentteams-store.ts:90`；**不持久化**），`username` 写入 `sessionUser` |

服务端身份头：`x-agentteams-user`、`x-agentteams-user-level`（`server-auth.ts:17-18`）。有用户头但等级头缺失/非法 → level 1（L45-48）。

### 3.3 UI 门控总表（位置 → 条件 → 被拒时行为）

条件中的 `userLevel` 均为会话标尺。

**导航与外壳**

| UI 位置 | 条件 | 被拒时行为 | 源 |
|---|---|---|---|
| 导航项 `managers`、`humans`（已并入 `resources`） | `minLevel: 3` | 不显示 | `nav-items.ts`；`isNavItemVisible` L156 `(userLevel ?? 3) < item.minLevel` |
| 导航项 `files` | `minLevel: 2` | 不显示 | 同上 |
| 导航项 `tracing` | `minLevel: 1` | 实际对所有登录用户可见 | 同上 |
| 其余导航项（`my-workbench` 待你处理、`chat` 助手、`my-teams` 我的团队、`tasks` 任务看板、`artifacts` 产物、`coding-runs` 编码执行、`loops` 自动化、`resources` 成员与团队、`team-agents` 团队与Agent、`skills` 技能、`models` 模型、`tools` 工具、`knowledge` 知识库、`audit` 审计、`overview` 总览） | 无 level 门（`tasks`/`artifacts` 受 `taskBoard` 开关控制） | — | `nav-items.ts` |
| 直接进入受限 section（如恢复 `agentteams-active-section`） | `known.minLevel && userLevel < known.minLevel` | 回落到 `'resources'`；渲染 `ResourcesSection` | `agent-teams-dashboard.tsx:211`、`:270` |
| 头部"创建"下拉（"快速操作"） | `create-human`（"创建 Human"）`minLevel: 3`；`create-worker`"创建 Worker"、`create-team`"创建团队"、`open-chat`"打开协作空间" 无门 | 不显示该项 | `nav-items.ts:183-195`、`header.tsx:110` |
| 侧栏标题 | `userLevel >= 3 ? '管理工作区' : '团队工作区'` | 仅文案 | `sidebar.tsx:31` |
| 头部账号 chip | 有 `sessionUser` 才显示："当前账号"、`{sessionUser} · {levelLabel}`、"退出登录" | | `header.tsx` |
| `useHumans()` / `useManagers()` | `enabled: userLevel >= 3` | 不发请求，列表为空 | `use-agentteams-humans.ts:9`、`use-agentteams-managers.ts:9` |
| 成员与团队页签 | `TABS = workers, teams, humans(minLevel 3), managers(minLevel 3)` | 页签隐藏；当前为隐藏页签时回落 `'workers'` | `sections/resources-section.tsx` |
| 设置 → 管理页签的导航开关列表 | `isNavItemVisible(item, undefined, true, userLevel)` | 不列出受限项 | `settings/management-tab.tsx` |

**设置对话框**（`settings-dialog.tsx:81` `isL1 = userLevel >= 3`；页签：管理 / 连接 / 客户端（仅 `authMode==='stateless'`）/ 后端 / 外观 / Beta功能 / 插件 / 更新）

| UI 位置 | 条件 | 被拒时行为 |
|---|---|---|
| 连接页 "Controller 地址" 输入（`id="controller-url"`） | `isL1` | 换成文字："后端地址由管理员（L1）在「后端」页统一配置；当前身份不支持按请求覆盖 Controller 地址。"；测试连接不带 `?controllerUrl=` |
| 语音设置 `<SpeechSettings canManage={isL1} />`（L394） | `canManage` | 不请求 `/api/agentteams/speech/config`；显示"请联系管理员配置百炼语音服务。" |
| 更新页"热更新"按钮（`update-tab.tsx:28` `isAdmin = userLevel >= 3`） | `isAdmin` | 按钮不显示；文案"当前页面与服务器构建一致；请联系管理员（L1）触发热更新。" |
| 后端页签、插件页签 | **UI 无门** | 服务端 403（见 3.5） |

**Worker / Team / Human / Manager**

| UI 位置 | 条件 | 被拒时行为 | 源 |
|---|---|---|---|
| 列表页"创建 Agent / 创建团队 / 创建用户"、菜单"导出 JSON / 上传包 / JSON 应用"、批量条（唤醒/休眠/删除） | **无 level 门** | 请求被 BFF 403，mutation `onError` toast：`…失败: 权限等级 N 不允许 "action" 操作` | `workers-section.tsx`、`teams-section.tsx`、`humans-section.tsx`、`managers-section.tsx`、`team-agents-section.tsx` |
| Worker 详情"删除" | `userLevel >= 3` | 不显示 | `workers/worker-detail-panel.tsx:639` |
| Worker 详情 唤醒/休眠、重启、Ensure Ready、编辑模型 | **无 level 门** | 服务端 403 → toast | 同上 |
| Worker 运行时配置面 / QwenPaw 面板 | `canWrite={userLevel >= 3}`；`noWrite = !canWrite \|\| readOnly` | 横幅"只读：团队 Leader 或策略限制" / "只读：运行配置需要 L1 写权限（团队 Leader / 策略限制）"；读 403："当前账号无权限读取运行时配置面" / "当前账号无权限读取该 Worker 配置"；写 403 翻转 `readOnly` | `worker-detail-panel.tsx:343`、`:356`；`worker-runtime-config-surface.tsx`；`qwenpaw-runtime-config-panel.tsx` |
| Worker MCP 面板编辑入口 | `canEdit={userLevel >= 2}` | 无编辑入口；读 403："当前账号无权限读取 worker 自注册 MCP，仅显示 CRD 声明" | `worker-detail-panel.tsx:394`；`worker-mcp-panel.tsx:149` |
| Worker 详情 "Tracing" 链接 | `userLevel >= 3` 才请求 `/api/agentteams/observability` | 不请求、不显示链接 | `worker-detail-panel.tsx:239-244` |
| Worker 工具面板 | 反应式：PATCH 403 | 开关回滚、面板只读；toast '当前角色仅可查看，不能修改工具设置'；横幅"当前角色仅可查看工具设置，不能修改。" | `worker-tools-panel.tsx` |
| Worker 编码 CLI 面板 | 反应式：403 → 只读；404 → 不可用 | "当前角色仅可查看，不能修改编码 CLI。" | `worker-coding-cli-panel.tsx` |
| Worker 环境变量 | 响应体 `worker.envEditable` | "当前 Controller 或账号不支持编辑环境变量。" / "需要管理员权限及支持环境变量编辑的 Controller。" | `worker-env-card.tsx`、`worker-edit-dialog.tsx` |
| Worker 审批级别 | 反应式：GET 404 → 隐藏；403 → 琥珀提示 `l2_hint ?? error`；其它 → `加载失败（${status}）` | | `hooks/use-worker-approval.ts` |
| Worker 工作区文件 | 反应式 | "该 Worker 暂不支持工作区文件（Controller 未开放端点或无权限）。" | `worker-workspace-files-panel.tsx` |
| 团队设置"删除团队" | `userLevel >= 3` | 换成文字"删除团队需要管理员（L1）权限。" | `teams/team-settings-panel.tsx:570` |
| 团队拓扑 千锻注入卡 | `disabled={(userLevel ?? 0) < 3}` | 禁用，`disabledReason="千锻注入需管理员（L1）权限"` | `team-agents/interactive-team-topology.tsx:193` |
| 团队拓扑 Ensure Ready | `(userLevel ?? 0) >= 3 && …` | 不显示 | 同上 `:215` |
| 千锻模块页安装/更新 | `canInstall={userLevel >= 3}` | 禁用 + "更新需要管理员（L1）权限。" | `team-agents-section.tsx:880` |
| Manager 详情 | `canWrite = userLevel >= 3` | 唤醒/休眠、重启、"保存配置"隐藏；配置卡 `disabled`；日志卡不启用；横幅"只读：编辑 Manager 配置需要 L1 管理员权限（Controller 管理员 token）。当前会话仅可查看状态与摘要。"；日志 403 "无权限查看日志：需要 L1 管理员权限" | `managers/manager-detail-panel.tsx:155` |
| Manager 操作错误文案 | 403 / 404 / 409 | '无权限：Manager 配置需要 L1 管理员权限（Controller 管理员 token）' / 'Manager 不存在，或当前 Controller 不支持该操作（404）' / '操作冲突（409）：Manager 正在调谐或已有并发修改，请稍后重试' | `manager-drawer-logic.ts` |
| Human 抽屉 | `canManage = userLevel >= 3` | 横幅"只读（403）：配置人员需要 L1 管理员（Controller 管理员 token）。"；卡片"访问与权限 / 模型授权 / 工作区访问"与"删除人员" `disabled`；"工作区容量配额"卡仍可点开 | `humans/human-drawer.tsx:143` |
| Human 各对话框 | `!canManage`（模型授权另加 `locked`） | "只读（403）：需要 L1 管理员权限（Controller 管理员 token）才能保存。" / "只读（403）：需要 L1 管理员权限才能修改配额。" / "只读（403）：需要 L1 管理员权限才能修改工作区访问。" / "只读（403）：当前授权由上游继承或策略限制。" 或 "…需要 L1 管理员权限才能修改模型授权。"；保存失败前缀 '403 无权限：' 或 '保存失败：' | 同目录对话框 |

**其它业务区**

| UI 位置 | 条件 | 被拒时行为 | 源 |
|---|---|---|---|
| 自动化 "发布" / "回滚" | `userLevel >= 3` | `disabled`，title '发布/回滚仅管理员（§7.2）'；函数内再挡一次并 toast '发布/回滚仅管理员可操作（PRD §7.2）'。草稿保存/导出无门 | `sections/loops-section.tsx:157`、`:192`、`:503-515` |
| 评审报告卡"放行" | `roomId && userLevel >= 2` | 不显示 | `chat/review-report-card.tsx:228` |
| 评审报告卡"自动放行"开关 | `roomId && userLevel >= 3`（aria-label "自动放行（按空间，管理员）"） | 不显示 | 同上 `:249` |
| 干预卡（指定答复人） | `forbidden = requestedOf && requestedOf !== currentUserId && !(userLevel >= 3)` | 控件禁用；"该提问指定由 {requested_of} 答复（管理员可代答）。" | `chat/intervention-card.tsx:144` |
| 项目"放行 / 撤销" | `canAct = Boolean(roomId) && userLevel >= 2` | 不显示（注释"观察者只读"） | `projects/release-controls.tsx:62` |
| 文件区"选择人员" | `canAdmin = userLevel >= 3` | 换成 chip "当前用户：{humanName \|\| '未识别'}" + 徽标"只读提示"；人名取自 `sessionUser` 的 localpart | `sections/files-section.tsx:184`、`:150-154` |
| 文件区配额对话框 | `canAdmin` | "仅管理员可修改"，输入与"保存"禁用 | 同上 |
| 文件区回收站 | `canAdmin` | " · 彻底删除仅管理员可用"；彻底删除按钮禁用（title '仅管理员'）；无"覆盖恢复" | 同上 |
| 文件区列表 403/404 | 反应式（`statusOf` 把 403 与 404 都归为 '404'） | "无权限或不存在（该文件区不可见）" | 同上 `:156-158` |
| 文件区 上传/重命名/移动/编辑/删除 | **level 2 无 UI 门** | 服务端决定 | 同上 |
| 聊天"保存到个人文件" / 个人文件选择 | `userLevel >= 3` 用 `listHumans()` 按 `matrixUserID` 找自己；否则从 `sessionUser` 取名 | | `chat/save-to-human-files.tsx:29`、`chat/components/PersonalFilePicker.tsx:24` |
| 聊天房间列表 | `room.access === 'joined' && (userLevel >= 3 \|\| room.agentRole !== 'operations')` | 运维房间对非管理员隐藏 | `chat/ChatSection.tsx:138-140` |
| 聊天团队角色标签 | `room.team.admin ? admin.name === sessionUser : userLevel >= 3` → "管理员" / "成员" | 仅标签 | 同上；`conversation-switcher.tsx:35`、`chat-room-sidebar.tsx:468` |
| 聊天默认房间 | level ≥3 优先运维房间，否则按团队名第一个 leader 房间 | | `agent-conversations.ts:27-36` |
| 聊天 leader 私聊可达性 | `use-chat-room-access.ts`：`'disconnected' \| 'error' \| 'joined' \| 'checking'`，15s 刷新；`canOpenConversation = room.access === 'joined'` | 文案 `LEADER_ACCESS_LABELS`：'正在核验私聊权限' / '尚未加入私聊，请联系团队管理员' / '私聊权限暂时无法核验' / '连接对话后核验私聊权限' | `agent-conversations.ts` |
| 聊天房间投影失败 | 401/403；502 | `${label} 投影失败（${status}）：当前账号无权查看，相关房间不会出现在侧栏。请用管理员身份重登。` / `…Controller 不可达，相关房间暂未加载。` | `ChatSection.tsx` `projectionHint` |
| 聊天消息读取 | 401 或 `M_UNKNOWN_TOKEN`；403 | '登录已过期，请重新登录后再试' / '当前登录账号不在该房间，或无权读取消息' | `chat/ChatRoom.tsx:214-215` |
| 模型页（Higress 管理） | `canManage = authenticated === true && level === 3`（每 30s 查 `/api/auth/session`；**不看** `higressSession`） | 不请求 `/api/higress/*`；显示 `ModelsSessionFallback`："Higress Console 管理" + 原因（'请先登录后再使用模型管理。' / '模型网关管理需要 L1 管理员权限。'），并尝试只读目录 `GET /api/agentteams/gateway/ai-routes` | `hooks/use-higress-console-access.ts:23`；`sections/models-section.tsx` |
| 模型页只读路由目录 | 404 → 隐藏；403 → "仅 L1 管理员可查看只读路由目录（当前会话无权限）。恢复 Console 会话后即可管理。"；200 → "模型网关路由（只读降级视图）" | | `hooks/use-gateway-route-catalog.ts` |
| Tracing 设置入口 | 响应体 `resources.data?.canConfigure` | 不显示入口；"请联系管理员完成配置。" | `sections/tracing-section.tsx` |
| 审计页 | 导航无门；`GET /api/agentteams/audit` 403 | 提示：`服务端识别到权限等级 L${observedLevel}，审计视图要求 ≥ L${requiredLevel ?? 2}。L3+ 平台管理员可在 Higress Console 提权；L2 操作员只能看到自己执行的事件`；无身份头时 '服务端未收到身份头 — 当前可能处于 AGENTTEAMS_AUTH_DISABLED 本地模式或 Higress session 未透传' | `sections/audit-section.tsx`；`hooks/use-audit-events.ts:64` |
| 其它 403 反应式文案 | | "无权限查看"（`project-spawns-panel.tsx`）；'无权限读取 meta'（`meta-editor.tsx`）；知识库 401 '登录已过期，请刷新页面重新登录'（`knowledge/api.ts`） | |

### 3.4 题目点名的几个概念的实际情况

| 概念 | 实际 |
|---|---|
| `src/lib/workspace-access.ts` | Human CR 的数据模型：`spec.workspaceAccess = {grants:[{team, paths, mode:'read'\|'readwrite'}], restrictions:[{team, paths, mode:'none'\|'read'}]}`。由管理员在 Human 对话框里编辑，**本身不是 UI 门**。 |
| `src/lib/model-access.ts` | `spec.modelAccess.scopes`；`ModelAccessCapability {canEdit, inherit?, inheritedFrom?, reason?}`；`allSurfacesLocked`。服务端返回的 `capabilities.*.canEdit` 决定模型授权对话框是否 `locked`。 |
| `use-chat-room-access.ts` | Matrix 房间加入状态探测，见上表；与 level 无关。 |
| Higress console access | 见上表 + 3.5 `requireHigressConsoleAccess`。读也要 level 3。 |
| 资源删除锁 / 删除保护 | **客户端代码里不存在该概念**（grep 无结果）。`confirm-delete-dialog.tsx` 只是普通确认框："确认删除" / `确定要删除{resourceType} "{itemName}" 吗？此操作不可撤销。` / "取消" / "删除" / "删除中..."。 |
| L2 的团队范围可见性 | 客户端**不按** session `teams` 过滤；范围完全由 Controller 按用户 token 返回的数据决定（会话 `teams` 注释为 "informational — Controller enforces"）。 |

### 3.5 服务端（BFF）强制 —— mock 需要复现的部分

**通用 helper**（`src/lib/server-auth.ts`）

| helper | 行 | 拒绝时 |
|---|---|---|
| `enforceServerSideRbac(request, action, 'worker'\|'team', name)` | L110-129 | `403 {success:false, error:'权限等级 ${level} 不允许 "${action}" 操作', action, resourceType, resourceName}` |
| `enforceLevelOnlyRbac(request, action, resourceType, name)` | L138-170 | `403 {success:false, error:'权限等级 ${level} 不允许 "${action}" ${resourceType} 操作', action, resourceType, resourceName}` |

- 两者在**请求没有身份头时返回 null（放行）**（L121-122、L147-148）；鉴权由 middleware 兜底。
- `buildHuman` 不设置 `accessibleTeams/accessibleWorkers`（L53-61），所以 BFF 层实际只做**等级**判断，不做团队/Worker 范围判断。
- 拒绝时写审计事件 `rbac.deny.${action}`，`severity:'warning'`。
- 测试确认：观察者 delete → 403；操作者 wake 放行；无状态模式同样执行等级检查。

**按等级的路由族**

| 最低会话 level | 路由 / 动作 |
|---|---|
| 3 | workers / teams / humans / managers 的创建、更新、删除；channels；coding-cli 写；files/upload；loops/custom；plugins/install；runtime-config PUT；skills 写；tools PATCH；workspace-files PUT；gateway-probe；modules install；quota；manager restart；manager logs GET（`manage`）；members config PUT / rollback；gateway consumers；mcps 写；nacos config / sync；packages；projects pause / resume / replan / cancel；millforge 写；storage 写 / presign POST / upload；`logs/[component]` GET；debug-log；wen-tian/logs；audit POST；observability GET / PUT / POST；speech/config GET / PUT；worker `env` 写 |
| 2 | workers `wake`、`restart`、`runtime-config/restart`（动作均为 `wake`）、`sleep`、`ensure-ready`；audit GET；replay/export；speech POST（付费识别） |
| 1 | 各类 GET；`mcps/test` POST |

**非通用形状的拒绝体**

| 路由 | 状态与响应体 |
|---|---|
| `/api/higress/ai-providers`、`/api/higress/ai-routes`（**含 GET**）`requireHigressConsoleAccess`（`src/app/api/higress/access.ts`） | 有状态无会话 `401 {error:'Login required'}`；`level !== 3` → `403 {error:'Controller administrator access is required'}`；外部适配模式 `401 {error:'A valid Higress Console session is required'}` |
| `/api/agentteams/audit` GET | level <2 → `403 {success:false, error:'需要审计权限', observedLevel, requiredLevel:2}`；成功 `{success:true, source:'controller'\|'local', scope:'all'\|'team'\|'self', team?, note?, events}`；上游失败 `502 {success:false, source:'controller', error, upstreamStatus}` |
| `/api/agentteams/observability` | `401 {error:'请先登录'}`；`403 {error:'仅管理员可以配置可观测'}` |
| `/api/agentteams/speech/config` | `403 {error:'仅管理员可配置语音服务'}` |
| `/api/agentteams/speech` POST | `403 {error:'当前账号无权使用付费语音识别'}` |
| `/api/agentteams/replay/export` | `401 {error:'登录后才能导出会话回放'}` |
| worker env 写 | `403 {error:'环境变量仅允许管理员修改'}` |
| worker 读（非 level 3） | 响应中 `env` 被删除，`envEditable=false` |
| `/api/agentteams/files/upload` | `403 {error:'禁止写入敏感文件路径'}` |
| skills 写（Nacos 来源） | 'Nacos 来源的技能不可编辑' / '…不可删除' |
| `/api/agentteams/traces` | 响应 `canConfigure: identity.level === 3`；详情的 `backendUrl` / `langfuseUrl` 非 level 3 置 null；`tracing-access.ts`：`401 '请先登录'`；level <3 且有状态非 matrix 会话 → `401 '请重新登录以确认资源访问范围'` |
| `/api/agentteams/workers/{name}/approval` | GET `200 {approval_level, source}`；`403 {error, l2_hint}`；`404 {error:'Worker 不存在或无权限访问'}`。PUT `200 {ok, level, verified, source}`；`403 {error: detail \|\| '无权限设置该级别（L2 不能设 OFF；team leader 只读）'}`；409 |
| `/api/dashboard/plugins` GET | 无会话 `401 {error:'Unauthorized'}`；成功 `{plugins}` |
| `/api/dashboard/plugins` POST、`/api/dashboard/plugins/[id]` DELETE | `401 {error:'Unauthorized'}`；`session.level < 3` → `403 {error:'Forbidden: admin (L3) required'}` |
| `/api/self-update` POST | `!session \|\| session.level < 3` → `403 {error:'仅管理员（L1）可触发热更新'}` |
| `/api/agentteams/setup/backends` POST | 见 2.9 |

**公开端点**：`/api/agentteams/mode`、`/api/agentteams/healthz`（纯文本 `ok`）、`/api/agentteams/setup/ensure-ai`、`/api/agentteams/setup/backends*`（token 门）、`/api/dashboard/runtime`、`/api/dashboard/theme`（无配置时 `404 {error:'no theme configuration'}`，否则 `{themes, defaultTheme, locked}`）、`/api/dashboard/latest-versions`、`/api/dashboard-build`（`{buildId, builtAt, version}`，`Cache-Control: no-store`）。

**BFF 代理的通用错误体**（`src/app/api/agentteams/proxy-helper.ts`，超时 10s、同地址 300ms 后重试一次、多候选地址故障转移）：

- HTML 兜底：`502 {message:'上游返回了 HTML 页面而非 API 数据（常见原因：目标 Worker 不存在，请求被网关兜底到了控制台页面，或上游登录态失效）', upstream_status}`
- 全部不可达：`502 {error:'后端地址全部不可达 (all N backend address(es) unreachable)', details:[{url, error}]}`
- ETag：`W/"<32hex scope>.<base64url 上游 etag>"`，支持 304。
- `?controllerUrl=` 覆盖只对登录前或 level 3 且主机在允许列表内生效。

## 4. 客户端请求层

### 4.1 组成一览

| 文件 | 导出 | 作用 |
|---|---|---|
| `src/lib/api-base.ts` | `apiUrl`、`extractErrorDetail`、`requestJson` | URL 构造 + 最小 JSON GET |
| `src/lib/api-error.ts` | `ApiError`、`NetworkError`、`isUnsupportedEndpointError`、`formatErrorMessage`、`shortErrorMessage`、`loadErrorMessage`、`describeWorkerDeleteError` | 错误类型与文案 |
| `src/lib/client-auth-fetch.ts` | `installClientAuthFetch`、`activeClientBearerToken` | 全局 `window.fetch` 补丁：注入凭据 + 401 处理 |
| `src/lib/conditional-fetch.ts` | `conditionalFetch`、`currentReadScope`、`clearConditionalResponses` | ETag 条件请求 + 身份切换保护 |
| `src/lib/agentteams-api.ts` | `proxyRequest`（L982-1038）、`healthRequest`（L1040-1047）+ 各资源函数 | `/api/agentteams/*` 主封装 |
| `src/lib/matrix-api.ts` / `matrix-write.ts` | `buildHeaders`、`buildMatrixUrl`、`throwIfNotOk`、`MatrixRequestError`、`matrixProxyUrl` | `/api/matrix/*` |
| `src/lib/higress-api.ts` | `request<T>`（L446-459） | `/api/higress/*` |
| `src/lib/member-config-api.ts` + `member-config-errors.ts` | `call<T>`、`MemberConfigError`、`classifyWriteError`、`classifyLoadError` | 成员配置面 |
| `src/lib/human-files-api.ts` + `files-model.ts` | `describeHumanFileError`、`ERROR_TEXT` | 个人文件区 |
| `src/lib/client-config-store.ts` | `loadClientConfig`、`saveClientConfig` | 无状态模式客户端配置 `at_cfg` |
| `src/lib/query-provider.tsx` | React Query 默认 | `staleTime: 10000, retry: 1, refetchOnWindowFocus: false` |
| `src/components/client-auth-installer.tsx` | 在 layout 中调用 `installClientAuthFetch()` | |

### 4.2 URL 构造 `apiUrl(path)`

`${NEXT_PUBLIC_BASE_PATH || ''}${pathname 末尾补 '/'}${?query}`。强制尾斜杠的原因（源码注释）：Next 配了 `trailingSlash: true`，不带斜杠的 POST 会被 308。

但有 17 个位置的调用**不经 `apiUrl`**，使用裸路径（无 basePath、无尾斜杠），见 5.2。mock 必须同时接受带/不带尾斜杠两种形式。

### 4.3 注入的请求头与 credentials

`installClientAuthFetch`（`client-auth-fetch.ts:189-262`）对所有 `fetch` 生效：

- `isDataPlaneUrl(url)` = 原始 url 以 `/api/agentteams/` 或 `/api/auth/` 开头（L87-89；**不感知 basePath**，配置了 basePath 时该判断不成立——见第 8 节）。绝对 URL 需同源。
- 无 `authorization` 头时注入 `Authorization: Bearer <token>`（L223-226）。token 优先级（L78-85）：`at_cfg.controller_token` → `matrix-store.accessToken`（需 `isLoggedIn`）。已有 `authorization` 不覆盖。
- 无 `x-agentteams-homeserver` 且 Matrix 已登录时注入该头（L230-235）。
- `/api/matrix/*`、`/api/higress/*`、`/api/dashboard/*` **不注入**；Matrix 封装自己带 `Authorization: Bearer <matrix token>`。
- 有状态模式下注入的头被服务端忽略（服务端会话凭据优先）。
- `credentials`：没有统一设置。显式写 `credentials:'same-origin'` 的文件（grep 结果）：`app/page.tsx`（6 处）、`auth/login-page.tsx`、`dashboard/header.tsx`、`settings-dialog.tsx`、`settings/plugins-tab.tsx`、`setup/backend-setup-page.tsx`（4 处）、`theme/theme-provider.tsx`、`hooks/use-audit-events.ts`、`hooks/use-higress-console-access.ts`、`lib/capability-probe.ts`、`lib/client-auth-fetch.ts`（登出与会话探测）、`lib/hitl-audit.ts`、`lib/matrix-write.ts`、`lib/plugins/api.ts`、`lib/plugins/manager.ts`、`plugins/wen-tian/lib/diagnostics.ts`；`lib/plugins/loader.ts:60` 用 `credentials:'omit'`；其余（含 `proxyRequest`、`requestJson`）不设置，走浏览器默认 `same-origin`。Vue 端若前后端同源无需特殊处理；跨源部署 mock 时需统一 `credentials:'include'` + CORS。
- `Content-Type: application/json`：`proxyRequest` 在 body 不是 `FormData` 时自动加；`higress-api` 的 `request` 总是加；其它调用点自行设置。

### 4.4 401 / 403 处理

**401**（`client-auth-fetch.ts:240-259`）触发条件全部满足才处理：同源数据面 URL、状态 401、url 以 `/api/agentteams/` 开头、`authenticatedRequest`（请求带 `authorization` 或 store 中有 `sessionUser`）、当前未在跳转中。

1. `bouncedRecently()`：sessionStorage `at_auth_bounce_at` 距今 < `AUTH_BOUNCE_WINDOW_MS = 10_000` → 原样返回 401 给调用方。
2. `shouldClearSession`：用**未打补丁**的 fetch、相同请求头探测 `GET apiUrl('/api/auth/session')`（`credentials:'same-origin'`, `cache:'no-store'`）：

   | 探测结果 | 判定 |
   |---|---|
   | `authenticated: true` | valid → 不清理，401 原样返回 |
   | `authenticated: false` 且 `reason` 不是 `'unreachable'` / `'no-credential'` | invalid → 清理 |
   | 非 2xx、抛错、或上述两种 reason | unknown → 看 401 响应体（小写）是否包含 `unauthorized` / `session` / `at_dash_sess` / `not authenticated` / `invalid session` 任一 |

3. 清理：`redirecting = true` → 写 `at_auth_bounce_at` → `POST apiUrl('/api/auth/logout/')`（`credentials:'same-origin'`）→ `useMatrixStore.getState().logout()` → `window.location.replace('/?reason=unauthorized&from=data401')`。

`/api/auth/*` 的 401 永不触发跳转（登录页密码错误要内联显示）。测试覆盖了每个分支：`/api/auth/*` 401 不跳；10 秒内不二次跳；匿名探测 401 不刷新；有状态会话过期且无 Bearer 仍会跳转。

**403**：**没有全局处理**。三种落点：(a) mutation `onError` → toast；(b) 面板自己识别 403 翻只读；(c) 列表查询失败 → `ApiErrorState` 或内联文案。

### 4.5 错误类与文案

`src/lib/api-error.ts`：

| 符号 | 行为 |
|---|---|
| `ApiError(message, status, endpoint, cause)` | `isClientError`（400-499）、`isServerError`（≥500）、`isNetworkError`（status 0） |
| `NetworkError` | message '网络请求失败，请检查连接'，status 0 |
| `isUnsupportedEndpointError` | status 404 / 405 |
| `errorBodyDetail` | 解析 `^(API Error\|HTTP) \d{3}: <body>`，依次取 body 的 `message` → `error` → `detail`，并取 `upstream_status` |
| `formatErrorMessage(err, fallback='操作失败')` | 网络错 → message；4xx → `${text}${upstream}`；5xx → `服务器错误 (${status}): ${text}${upstream}`；`（upstream N）` 仅在与 status 不同时附加 |
| `shortErrorMessage` | 去掉 ` from <url>` 后缀 |
| `loadErrorMessage(e, noun)` | 404 → 'Controller 升级后自动生效'，否则 `${noun}：${short}` |
| `describeWorkerDeleteError` | 409 且含 `member of team X` → `Worker "x" 属于团队 "y"，请先在团队详情中将其移出后再删除` |

各封装抛出的形状：

| 封装 | 失败时 |
|---|---|
| `requestJson`（`api-base.ts`） | `fetch(url, {cache:'no-store', signal})`；AbortError 原样抛；其它异常 → `NetworkError(url)`；`!res.ok` → `ApiError('${detail} from ${url}', status, url)`（detail 取 body `message` 再 `error`）；200 但 `text/html` → `ApiError('API returned non-JSON response (${contentType}): ${text.slice(0,200)}')`；JSON 解析失败 → `ApiError('Failed to parse API JSON response: ${message}')` |
| `proxyRequest`（`agentteams-api.ts:982-1038`） | 经 `conditionalFetch(apiUrl('/api/agentteams${path}'))`；异常 → `NetworkError(path, err)`；`!res.ok` → `ApiError('API Error ${status}: ${text \|\| statusText}', status, path)`；204 → `undefined`；非 JSON content-type → `ApiError('API returned non-JSON response (...)')`；解析后再比对 scope，变了 → 409 '账号或连接已切换，请重新读取' |
| `healthRequest` | `/api/agentteams/healthz/[?controllerUrl=]`；失败 `Health check failed: ${status}` |
| `fetchWorkerMcp`（L2181-2195） | 不抛错，降级为 `{available:false, reason, items:[]}`：404 → `controller_too_old`；401 → `no_token`；403 → `forbidden`；400/503 → `unsupported` |
| `higress-api` `request` | `throw new Error(data.error \|\| 'Higress API error: ${status}')`（普通 `Error`，**不带 status**） |
| `member-config-api` `call` | `MemberConfigError(status, 'HTTP ${status}: ${text}', code?, text)`；分类：403 → `forbidden`；404/405/501 → `gone`；502 → `retryable`；code `stale_rev` / `unknown_field` / `no_writable_keys` / `invalid_value` / `runtime_unknown` |
| `matrix-api` `throwIfNotOk` | `MatrixRequestError(error, errcode, status, retryAfterMs)`（L164-180）；`isRateLimited` = `M_LIMIT_EXCEEDED` 或 429；重试延迟默认 30s |
| `human-files-api` | `describeHumanFileError`：403 → `{kind:'forbidden', message:'无权限访问该文件区'}`；404 → `{kind:'hidden', message:'不存在或不可见'}`。`files-model.ts` `ERROR_TEXT`：`{400:'路径非法', 403:'无权限', 404:'无权限或不存在', 409:'目标路径已存在', 412:'内容冲突（etag 不匹配）——刷新后重试', 503:'存储暂不可用，请稍后重试'}` |

**UI 呈现**

- `src/components/dashboard/api-error-state.tsx`：`ApiErrorState({message, onRetry})`，默认文案 '无法连接到 AgentTeams Controller，请检查网络连接和 Controller 地址配置'，按钮"连接设置" / "重试"。
- mutation 模式（`src/hooks/use-agentteams-mutations.ts`）：`onSuccess` → `invalidateQueries` + `toast.success('Worker "x" 创建成功')` + `addNotification({type:'success', ...})` + `auditMutation(entity, name, action)`；`onError` → `toast.error('Worker "x" 创建失败: ${formatErrorMessage(err)}')` + 通知 + `auditMutation(..., 'create-failed', msg, 'error')`。删除用 `describeWorkerDeleteError`。未设门按钮的 403 就是这样变成 toast 的。
- toast 库 sonner（`<Toaster position="top-right" richColors />`）；另有通知 store（`agentteams-notifications`）与审计 store（`agentteams-audit`）。

### 4.6 ETag / 条件请求 `src/lib/conditional-fetch.ts`

- 仅对"稳定读"启用（L26-31）：`/api/agentteams/(version|skills|mcps)` 与 `/api/agentteams/workers?fields=spec`。
- 内存缓存 `Map<url, {etag, body, contentType}>`，上限 64（L67），不落盘。
- 命中时带 `If-None-Match`；304 且缓存仍在 → 用缓存体构造 `Response`；缓存丢失或并发写 → 去掉校验头重发一次（L54-62）。
- `currentReadScope()`（L16-24）= `JSON.stringify([controllerUrl, sessionUser, userLevel, homeserver, userId, accessToken, syncGeneration, loadClientConfig()])`。请求前后 scope 不一致 → `ApiError('账号或连接已切换，请重新读取', 409, url)`。
- 非 GET：请求前后各清一次缓存（L40-44）。`init.cache === 'reload'` 跳过缓存。所有请求强制 `cache:'no-store'`。

### 4.7 AbortSignal / 超时 / 重试

- **没有全局客户端超时**，也没有全局重试；唯一的重试是 React Query `retry: 1`。
- 使用 AbortController 的位置：`hooks/use-update-check.ts:51-53`（超时包装）、`tracing-section.tsx`、`project-spawns-panel.tsx:157`/`:441`、`files-section.tsx:889`、`project-timeline-panel.tsx:47`、`voice-input.tsx:63`/`:141`、`speech-settings.tsx:49`、`human-files-api.ts`（上传/下载 signal）、`requestJson` 的可选 `signal`。
- 服务端侧：BFF 代理 10s 超时 + 300ms 后同地址重试一次；Matrix 代理 30s。

### 4.8 连接健康探测

- `useAgentTeamsStore.checkConnection()`（`agentteams-store.ts:97-150`）：`fetch(apiUrl('/api/agentteams/healthz/[?controllerUrl=]'))`；成功条件 `res.ok && text.trim() === 'ok'`（**纯文本**）；失败文案 '连接失败' 或异常 message；记录延迟；`connectionHistory` 最多 5 条。
- `src/components/dashboard/connection-banner.tsx`：`!isConnected` 时显示"未连接到 AgentTeams Controller"、`({controllerUrl})`、`- {connectionError}`、`autoReconnect` 时倒计时 `{n}s`、"连接中..."，按钮"重试"（调 `checkConnection`）/ "设置"。
- **观察到的事实**：`checkConnection()` 只在 dashboard 挂载时调用一次（`agent-teams-dashboard.tsx:163-166`）和手动"重试"（banner L42）；banner 的 interval 只更新倒计时显示，源码中没有按 `reconnectInterval` 周期重探的定时器。设置对话框提供 `autoReconnect` 开关与间隔秒数（`settings-dialog.tsx:305-318`）。
- 设置 → 连接页的"测试连接"：仅 `isL1 && tempUrl.trim()` 时带 `?controllerUrl=`；错误文案 '响应异常' / `HTTP ${status}` / '连接失败'。

## 5. 直接调用 `fetch(` 的位置（客户端代码）

统计口径：PCRE `(?<![\w.])fetch\(`（排除 `refetch(`、`x.fetch(`），排除 `src/app/api`、`*.test.*`、`middleware.ts`、注释行，以及仅服务端使用的 lib（`agentloop-server.ts`、`agentspec-fetcher.ts`、`approval-docker.ts`、`backend-config.ts`、`backend-url-resolve.ts`、`hotfix.ts`、`nacos-fetcher.ts`、`nacos-sync-engine.ts`、`static-identity.ts`、`skill-center-storage.ts`、`worker-restart.ts`）。

合计 **167 处 / 67 个文件**（另有 `client-auth-fetch.ts` 内经 `originalFetch` 的调用不计）。其中 64 行在同一行内写了 `apiUrl(`，103 行没有（URL 在变量里，或裸路径）。

### 5.1 按文件计数

| 分组 | 文件（`src/` 下） | 次数 |
|---|---|---|
| 入口 / 认证 | `app/page.tsx` | 6 |
| | `components/auth/login-page.tsx` | 2 |
| | `components/auth/stateless-login-page.tsx` | 1 |
| | `components/dashboard/header.tsx` | 1 |
| 首次启动 | `components/setup/backend-setup-page.tsx` | 4 |
| | `components/setup/setup-wizard.tsx` | 1 |
| 设置 | `components/dashboard/settings-dialog.tsx` | 2 |
| | `components/dashboard/settings/backend-tab.tsx` | 3 |
| | `components/dashboard/settings/client-config-tab.tsx` | 1 |
| | `components/dashboard/settings/plugins-tab.tsx` | 1 |
| | `components/dashboard/settings/speech-settings.tsx` | 2 |
| 主题 | `components/theme/theme-provider.tsx` | 1 |
| sections | `components/dashboard/sections/artifacts-section.tsx` | 2 |
| | `…/sections/audit-section.tsx` | 1 |
| | `…/sections/knowledge-section.tsx` | 1 |
| | `…/sections/knowledge/api.ts` | 2 |
| | `…/sections/models-section.tsx` | 1 |
| | `…/sections/tracing-section.tsx` | 1 |
| | `…/sections/tracing-settings-dialog.tsx` | 1 |
| | `…/sections/projects/artifact-link.tsx` | 2 |
| chat | `…/sections/chat/attachment-card.tsx` | 1 |
| | `…/sections/chat/manager-model-gate.tsx` | 1 |
| | `…/sections/chat/markdown-message.tsx` | 1 |
| | `…/sections/chat/save-to-human-files.tsx` | 1 |
| | `…/sections/chat/views/worker-files-panel.tsx` | 1 |
| | `…/sections/chat/voice-input.tsx` | 2 |
| workers | `…/sections/workers/worker-channels-panel.tsx` | 11 |
| | `…/sections/workers/worker-chats-panel.tsx` | 3 |
| | `…/sections/workers/worker-checkpoints-card.tsx` | 2 |
| | `…/sections/workers/worker-coding-cli-panel.tsx` | 6 |
| | `…/sections/workers/worker-detail-panel.tsx` | 2 |
| | `…/sections/workers/worker-gateway-probe.tsx` | 1 |
| | `…/sections/workers/worker-tools-panel.tsx` | 2 |
| | `…/sections/workers/worker-workspace-files-panel.tsx` | 3 |
| hooks | `hooks/use-agentteams-models.ts` | 1 |
| | `hooks/use-audit-events.ts` | 1 |
| | `hooks/use-dashboard-runtime.ts` | 1 |
| | `hooks/use-deployment-mode.ts` | 1 |
| | `hooks/use-gateway-route-catalog.ts` | 1 |
| | `hooks/use-higress-console-access.ts` | 1 |
| | `hooks/use-latest-versions.ts` | 1 |
| | `hooks/use-mcp-catalog.ts` | 1 |
| | `hooks/use-task-board.ts` | 1 |
| | `hooks/use-update-check.ts` | 3 |
| | `hooks/use-worker-approval.ts` | 2 |
| lib | `lib/agentteams-api.ts` | 22 |
| | `lib/agentteams-projects-api.ts` | 1 |
| | `lib/agentteams-store.ts` | 1 |
| | `lib/api-base.ts` | 1 |
| | `lib/capability-probe.ts` | 1 |
| | `lib/conditional-fetch.ts` | 3 |
| | `lib/configure-manager-model.ts` | 1 |
| | `lib/higress-api.ts` | 1 |
| | `lib/hitl-audit.ts` | 1 |
| | `lib/human-files-api.ts` | 14 |
| | `lib/matrix-api.ts` | 17 |
| | `lib/matrix-write.ts` | 1 |
| | `lib/member-config-api.ts` | 1 |
| | `lib/meta-api.ts` | 1 |
| | `lib/plugins/api.ts` | 3 |
| | `lib/plugins/loader.ts` | 1 |
| | `lib/plugins/manager.ts` | 3 |
| | `lib/qwenpaw-loops.ts` | 1 |
| | `lib/qwenpaw-runtime-config.ts` | 2 |
| | `lib/worker-config-apply.ts` | 2 |
| 内置插件 | `plugins/wen-tian/diagnostics-page.tsx` | 1 |
| | `plugins/wen-tian/lib/diagnostics.ts` | 1 |

说明：`lib/agentteams-api.ts` 的 22 处是 `proxyRequest` 之外的直连（packages、skills、mcps、nacos config/sync/full-sync、restart、下载等）；大部分资源函数走 `proxyRequest`，其内部 `fetch` 计在 `conditional-fetch.ts` 的 3 处里。

### 5.2 未经 `apiUrl` 的裸路径（无 basePath、无尾斜杠）

| 位置 | 路径 |
|---|---|
| `sections/models-section.tsx:216` | `/api/agentteams/models/probe` |
| `sections/audit-section.tsx:48` | `/api/agentteams/replay/export?room=…` |
| `hooks/use-agentteams-models.ts:90` | `/api/agentteams/sglang-models` |
| `hooks/use-update-check.ts:177` | `POST /api/self-update` |
| `hooks/use-update-check.ts:197` | `/api/dashboard-build` |
| `sections/workers/worker-detail-panel.tsx:244` | `/api/agentteams/observability` |
| `hooks/use-audit-events.ts:64` | `/api/agentteams/audit` |
| `hooks/use-gateway-route-catalog.ts:51` | `/api/agentteams/gateway/ai-routes` |
| `hooks/use-mcp-catalog.ts:51` | `/api/agentteams/mcp-catalog` |
| `lib/hitl-audit.ts:22` | `/api/agentteams/hitl/audit` |
| `hooks/use-worker-approval.ts:82`、`:151` | `/api/agentteams/workers/{name}/approval` |
| `sections/workers/worker-workspace-files-panel.tsx:57`（`base` 变量） | `/api/agentteams/workers/{w}/workspace-files` |
| `sections/workers/worker-chats-panel.tsx:196` | `/api/agentteams/workers/{w}/chats` |
| `sections/workers/worker-tools-panel.tsx:46` | `/api/agentteams/workers/{w}/tools` |
| `sections/workers/worker-coding-cli-panel.tsx:232` | `/api/agentteams/workers/{w}/coding-cli` |
| `sections/workers/worker-checkpoints-card.tsx:51` | `/api/agentteams/workers/{w}/checkpoints` |
| `sections/workers/worker-channels-panel.tsx:79` | `/api/agentteams/workers/{w}/channels` |

## 6. localStorage / sessionStorage / cookie 键

### 6.1 localStorage

| 键 | 内容 / 用途 | 源 |
|---|---|---|
| `agentteams-store` | zustand persist v4；`{controllerUrl, autoReconnect, reconnectInterval, lastConnectedAt, taskBoardVisible, classicNavigation}`。`userLevel` / `sessionUser` **不持久化** | `lib/agentteams-store.ts:188-190` |
| `matrix-store` | `{homeserver, accessToken, userId, deviceId, isLoggedIn, syncToken}`；Matrix 凭据，无状态模式下即数据面 Bearer | `lib/matrix-store.ts:36` |
| `at_cfg` | 无状态客户端配置 `{matrix_homeservers, controller_urls, controller_token, sglang:{enabled, urls}}`；`controller_token` 优先作为 Bearer | `lib/client-config-store.ts:34` |
| `agentteams-active-section` | 上次停留的 section | `nav-items.ts` `STORAGE_KEY`；`hooks/use-active-section.ts:146` |
| `agentteams-theme` | `{themeId, customThemes}`（zustand 信封 `{"state":{...},"version":N}`）；`<head>` 内联脚本 `buildThemeInitScript` 也读它 | `theme/types.ts:52` |
| `agentteams-audit` | 本地审计 store v1（`events`） | audit-store |
| `agentteams-notifications` | 通知 store v1 | notification-store |
| `agentteams-hitl-inbox` | v1：`confirmations`、`resolutions` | hitl inbox store |
| `agentteams-plugins` | `{installedUrls, disabledIds}` | `PLUGIN_REGISTRY_STORAGE_KEY` |
| `agentteams-plugin-state:<pluginId>` | 插件沙箱状态 | plugins |
| `agentteams-loop-drafts` | 自动化草稿 | `sections/loops-section.tsx:37` |
| `agentteams-welcome-steps-done`、`agentteams-welcome-steps-done_progress` | 欢迎引导完成状态 / 进度 | `welcome-steps` L9-10 |
| `agentteams.chatSidebarWidth` | 聊天侧栏宽度 | `chat-room-sidebar.tsx:11` |
| `chat-sidebar-sort` | 聊天侧栏排序 | `chat-room-sidebar.tsx:77` |
| `chat-selection:v1:<enc homeserver>:<enc userId>` | 记住的会话房间 | `agent-conversations.ts` `conversationStorageKey`；`ChatSection.tsx:162`、`:263` |
| `agentteams-chat-draft:<roomId>` | 未发送草稿 | `usePersistedDraft` |
| `agentteams:kb:worker`、`agentteams:kb:graph-mode`、`agentteams:kb:team` | 知识库选择 | `knowledge/shared.ts:12` |
| `agentteams_reduced_motion` | 减少动效 | `motion.ts:42` |
| `agentteams:toolcall-ledger:v1` | 工具调用计数账本 | `tool-call-counter` L7 |
| `agentteams:intervention-timeout-ms` | 干预超时 | `intervention-timeout` L21 |
| `agentteams:workers-view-mode` | Worker 列表卡片/表格视图 | `workers-section.tsx:180`（`useViewMode`；managers/teams 调用 `useViewMode('card')` 不带键，不持久化） |
| `agentteams:tasks-view`、`agentteams:tasks-selected-project` | 任务看板视图 / 选中项目 | `tasks-section.tsx:567-568` |
| `dashboard.filesView`、`dashboard.filesSort` | 文件区视图 / 排序 | `files-model.ts:203`、`:103` |

### 6.2 sessionStorage

| 键 | 用途 | 源 |
|---|---|---|
| `at_auth_bounce_at` | 401 弹回时间戳（10s 防循环） | `client-auth-fetch.ts:53` |
| `agentteams.setupToken` | 首次启动 setup token（标签页级） | `backend-setup-page.tsx:52` |
| `agentteams-chunk-heal` | chunk 加载失败一次性自愈刷新标记 | `section-error-boundary` L17 |

### 6.3 Cookie

| 名称 | 属性 | 说明 |
|---|---|---|
| `at_dash_sess` | HttpOnly、SameSite=Lax、Path=/、Max-Age=604800、按需 Secure | 服务端设置与清除；JS 不可读 |
| Higress Console cookie（如 `_hi_sess`） | 登录时由 BFF 转发上游 `Set-Cookie` | 登出时清 `_hi_sess`；识别正则 `/^(_?hi(gress)?\|session\|connect\.sid)/i`（`src/lib/api-auth.ts`） |

客户端 JS 没有任何 `document.cookie` 读写（grep 无结果）。

## 7. 建议的 mock 用户 / 凭据（最小集）

用户名、密码、token 均为本报告建议值（源码中不存在）；响应形状取自源码。

### 7.1 有状态模式（`GET /api/agentteams/mode` → `{mode:'embedded', source:'env', authMode:'stateful'}`）

| # | 登录方式 | 凭据 | `POST /api/auth/login` 响应 | `GET /api/auth/session` 响应 | 覆盖的分支 |
|---|---|---|---|---|---|
| U1 | 账号密码（Console 轨道） | `admin` / `admin123` | `200 {success:true, user:{username:'admin', level:3}, mode:'higress', matrix:{accessToken:'mx-admin', userId:'@admin:mock', deviceId:'D1', homeserver:'http://mock-matrix'}}` + `Set-Cookie: at_dash_sess=…` | `{authenticated:true, username:'admin', level:3, mode:'higress', higressSession:true}` | 全功能；humans/managers 页签；模型页 Higress 管理；发布/回滚；删除；热更新 |
| U2 | Controller token | `mock-controller-token` | `200 {success:true, user:{username:'controller-admin', level:3}, mode:'controller-token'}`（无 `matrix`） | `{authenticated:true, username:'controller-admin', level:3, mode:'matrix', higressSession:false}` | token 登录；未连 Matrix 时聊天区的 `disconnected` 态 |
| U3 | 账号密码（Matrix 轨道，CRD L2） | `operator` / `operator123` | `200 {success:true, user:{username:'operator', level:2}, mode:'matrix', matrix:{…}}` | `{authenticated:true, username:'operator', level:2, mode:'matrix', higressSession:false}` | level 2：`files` 可见、放行/撤销、MCP 编辑入口、唤醒/休眠成功、创建/删除 403 toast、humans/managers 隐藏、模型页降级、审计 `scope:'team'` |
| U4 | 账号密码（Matrix 轨道，CRD L3） | `viewer` / `viewer123` | `200 {success:true, user:{username:'viewer', level:1}, mode:'matrix', matrix:{…}}` | `{authenticated:true, username:'viewer', level:1, mode:'matrix', higressSession:false}` | **只读验收主账号**：一切写操作 403；`files` 隐藏；审计 403 提示；唤醒/休眠 403 |

错误 / 边界用例：

| # | 触发 | 响应 | 覆盖的分支 |
|---|---|---|---|
| E1 | 任意错误密码 | `401 {success:false, error:'Invalid username or password'}` | 登录页内联错误 |
| E2 | 错误 token | `401 {success:false, error:'Controller 管理员 token 无效'}` | token 登录错误 |
| E3 | 用户名 `timeout` | `503 {success:false, error:'认证服务暂时不可用（Matrix 登录超时/不可达），请稍后重试', retryable:true}` | 可重试错误 |
| E4 | 用户名 `legacy`（未带 admin 字段） | `401 {success:false, error:'旧版 Controller 无法验证该 Matrix 账号的权限：请在「L1 账号管理员验证」中填写管理员账号与密码，或改用 Controller 管理员 token 登录，或升级 Controller 后重试'}`；带正确 `adminUsername/adminPassword` 后成功 | "L1 账号管理员验证"折叠区 |
| E5 | 缺字段 | `400 {success:false, error:'Username and password are required'}` | |
| E6 | 会话过期（mock 提供开关或短 TTL） | 数据面 `401 {error:'Unauthorized'}`；`/api/auth/session` → `{authenticated:false}` | 401 探测 → 登出 → `/?reason=unauthorized&from=data401` → 登录页横幅 |
| E7 | 数据面 401 但会话仍有效（如某 worker 的 skills 路径） | 数据面 `401 {error:'upstream denied'}`；`/api/auth/session` → `authenticated:true` | **不**跳转，401 原样交给页面 |
| E8 | `/api/auth/session` 不返回 `level` | `{authenticated:true, username:'nolevel'}` | 前端回落到 3（有状态）——用于验证 Vue 端是否修正该 fail-open |
| E9 | 未登录 | `/api/auth/session` → `{authenticated:false}`；`/api/agentteams/*`（非公开）→ `401 {error:'Unauthorized'}` | 登录页 |
| E10 | 首次启动：后端未配置 | `/api/agentteams/setup/backends` → `{configured:false, setupTokenRequired:true, embedded:{defaults:{…}, healthy:false}}`；setup token `mock-setup-token`；错误 token → `403 {error:'invalid-token'}`；缺 token → `403 {error:'token-required'}` | `BackendSetupPage` |
| E11 | 首次启动：LLM 未配置 | 登录后 `/api/agentteams/setup/status/` → `{setupRequired:true}`；`POST /api/agentteams/setup/` → `{success:true}` | `SetupWizard` |

### 7.2 无状态模式（`/api/agentteams/mode` → `{mode:'k8s', source:'env', authMode:'stateless', defaultHomeservers:['http://mock-matrix']}`）

`POST /api/matrix/static-login`，body `{homeserver, username, password, device_name:'dashboard'}`：

| 用户 | 密码 | 响应 | 之后 `GET /api/auth/session`（`Authorization: Bearer <token>`） |
|---|---|---|---|
| `l1` | `l1pass` | `200 {access_token:'mx-l1', user_id:'@l1:mock', device_id:'D-l1'}` | `{authenticated:true, username:'l1', level:3, teams:[], mode:'stateless'}` |
| `l2` | `l2pass` | `200 {access_token:'mx-l2', …}` | `{authenticated:true, username:'l2', level:2, teams:['team-a'], mode:'stateless'}` |
| `l3` | `l3pass` | `200 {access_token:'mx-l3', …}` | `{authenticated:true, username:'l3', level:1, teams:['team-a'], mode:'stateless'}` |
| 错误密码 | | 非 502 的错误状态 + `{error:'…'}`（客户端只读 `data.error`，任何非 502 状态都视为最终失败；`static-login` 对上游密码错误的确切状态码/字段本次未逐行核对，建议 mock 用 `403 {error:'Invalid username or password', code:'M_FORBIDDEN'}`） | — |
| homeserver `http://down` | | `502 {error:'…', reason:'unreachable'}` | 触发多 homeserver 故障转移 |

会话探测的三种失败：无 Bearer → `{authenticated:false, reason:'no-credential'}`；token `mx-expired` → `{authenticated:false, reason:'invalid', detail:'…'}`；token `mx-unreachable` → `{authenticated:false, reason:'unreachable', detail:'…'}`（前端显示"后端不可达"卡片）。`at_cfg.controller_token = 'mock-controller-token'` 时按 level 3 解析（验证 token 优先级）。

### 7.3 mock 服务端规则（与等级相关）

1. 身份解析：`at_dash_sess` cookie（有状态）或 `Authorization: Bearer`（无状态）。`/api/agentteams/*` 除 1.4 的公开路径外，无身份一律 `401 {error:'Unauthorized'}`。
2. 等级拒绝统一用 3.5 的两种 403 体：`{success:false, error:'权限等级 N 不允许 "action" 操作', action, resourceType, resourceName}`（worker/team）或 `…"action" <resourceType> 操作`（全局资源）。动作到等级的映射按 `LEVEL_PERMISSIONS`。
3. `GET /api/agentteams/humans`、`/managers`：前端在 level <3 时根本不请求；mock 对 level <3 返回 403 即可。
4. Worker 读：level <3 删除 `env` 字段并置 `envEditable:false`；level 3 返回 `envEditable:true`。
5. `/api/higress/*`：level 3 才 200，否则 `403 {error:'Controller administrator access is required'}`；未登录 `401 {error:'Login required'}`。
6. `/api/agentteams/gateway/ai-routes`：level 3 → `{routes:[{name, upstreams:[{provider, weight}], allowedConsumers}]}`；否则 403（模型页降级视图的提示分支）。
7. `/api/agentteams/audit`：level 1 → `403 {success:false, error:'需要审计权限', observedLevel:1, requiredLevel:2}`；level 2 → `scope:'team'` 或 `'self'`；level 3 → `scope:'all'`。
8. `/api/agentteams/traces`：`canConfigure` = level 3。
9. L2/L3 的列表数据按团队裁剪（例如只返回 `team-a` 的 worker/team），模拟 Controller 的范围控制；前端不做过滤。
10. `/api/agentteams/healthz` 返回 `text/plain` 的 `ok`。
11. 所有路径同时接受带尾斜杠与不带尾斜杠（5.2）。
12. `/api/dashboard/plugins` POST / DELETE、`/api/self-update`：level <3 → 403（体见 3.5）。
13. 审批级别 `/api/agentteams/workers/{name}/approval`：level 2 的 PUT 设为 OFF → `403 {error:'无权限设置该级别（L2 不能设 OFF；team leader 只读）'}`；GET 可给一个 `403 {error, l2_hint}` 的 worker 用于琥珀提示分支。

## 8. 源码中不明确 / 未核实的点

| # | 事项 | 状态 |
|---|---|---|
| 1 | 文案中的 "L1/L2/L3" 混用两套标尺（审计页、插件路由用会话标尺，其余用 CRD 标尺） | 已确认是源码现状，非笔误推断；移植时照抄文案 |
| 2 | 审计 hook 把 403 改写为 `error:'需要管理员权限'`、`requiredLevel` 缺省 3，与服务端 `'需要审计权限'` / `requiredLevel:2` 不一致 | 源码事实；哪个是预期未知 |
| 3 | `isDataPlaneUrl` 用未加 basePath 的前缀判断；`NEXT_PUBLIC_BASE_PATH` 非空时 Bearer 注入与 401 处理是否还能生效 | 仅静态阅读，未运行验证 |
| 4 | `/api/dashboard/plugins`、`/api/self-update` 只认 cookie 会话（`getSessionFromRequest`），无状态模式下应不可用 | 静态阅读结论，未运行验证 |
| 5 | 头部"退出登录"不清 `matrix-store` / `at_cfg`；无状态模式下退出后是否立刻又被识别为已登录 | 静态阅读推断为"会"，未运行验证 |
| 6 | `autoReconnect` / `reconnectInterval` 只驱动倒计时显示，未找到周期性调用 `checkConnection` 的代码 | grep 两处调用点；若有其它间接触发未发现 |
| 7 | `STATIC_DEGRADED_PREFIXES` 中两条 `/api/higress/*` 不会触发 | 已核实调用点与 matcher |
| 8 | 登录后 `POST /api/agentteams/setup/backends` 在非共享模式下任何登录用户都可保存，UI 后端页签也不设门 | 源码事实；是否为有意设计未知 |
| 9 | 有状态 `/api/auth/session` 不返回 `teams`；客户端任何模式都不消费 `teams` | 已核实 |
| 10 | "资源删除锁 / 删除保护" | 客户端无此概念；若验收用例提到，需向需求方确认出处 |
| 11 | BFF 等级 helper 在无身份头时放行 | 源码事实（依赖 middleware）；mock 不应照搬，建议无身份即 401 |
| 12 | `SetupWizard` 步骤从 1 直接 `setStep(3)` | 源码事实；步骤 2 是否为遗留未知 |
| 13 | 7.1 中 E3/E4/E7/E8 的触发方式（特殊用户名、开关） | 本报告为 mock 设计的约定，非源码行为 |

## 9. 移植要点（对应"请求、登录态、权限统一封装"）

1. **不要移植 `window.fetch` 猴补**。把 Bearer / `x-agentteams-homeserver` 注入、401 探测与弹回（含 10s 防循环、`/api/auth/*` 豁免）收敛到一个请求实例的拦截器；167 处直连全部改走该实例。
2. **保留 `apiUrl` 的尾斜杠语义**或让 mock 两种都接受；裸路径 17 处统一改造。
3. **错误类型**：保留 `ApiError{status, endpoint}` / `NetworkError` 与 `formatErrorMessage` 的文案规则（toast 文案依赖它）；`higress-api` 的普通 `Error` 建议补上 status。
4. **登录态 store**：`{userLevel, sessionUser}` 来自 `/api/auth/session`，不持久化；默认值建议改为未知而非 3，并在未知时不渲染受限入口（源码是 fail-open，验收测只读权限时这是风险点）。
5. **权限封装**：把 3.3 的门控归并成少量能力谓词（如 `isAdmin = level >= 3`、`canOperate = level >= 2`），再加"403 → 面板只读"的通用组合函数；服务端能力位（`envEditable`、`canConfigure`、`capabilities.*.canEdit`）原样透传使用。
6. **只读验收的实际表现**取决于三类行为并存：隐藏、禁用 + 横幅、点击后 403 toast。若验收要求"只读账号看不到写按钮"，需要在移植时把目前未设门的创建/批量按钮补上门控——这属于对源行为的改动，应先与需求方确认。
