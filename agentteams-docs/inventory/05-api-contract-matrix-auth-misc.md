# 05 — API 契约：Matrix / Auth / Dashboard / Higress / Self-update（mock server 规格）

> 源码基准：`<源端仓库>`（AgentTeams Dashboard v1.4.1，Next.js）。
> 本文所有路径相对该目录。只读调研，未改动源码。
> 标注「未确定」的条目表示源码中未读到或无法由源码确定，mock 实现时不要臆测。
> 标注「mock 建议」的条目是为有状态 mock 提出的实现选择，不是源码事实。

## 目录

- 0. 全局约定（URL 规范化、凭据模型、错误体、路由总表）
- 1. Matrix 路由（21 个 route+method）
- 2. Auth 路由（3 个）
- 3. Dashboard 路由（6 个）
- 4. Higress 路由（8 个）
- 5. Self-update / Dashboard-build（2 个）
- 6. Matrix 同步协议（客户端实际用法）
- 7. 故障与恢复行为
- 8. 房间模型与种子数据提案
- 9. 可脚本化的 mock 行为（`/__mock/*`）
- 10. 未确定项汇总

---

## 0. 全局约定

### 0.1 URL 规范化（mock 必须兼容）

`src/lib/api-base.ts:11` 的 `apiUrl(path)`：

```ts
const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
const [pathname, query] = path.split('?', 2);
const normalized = pathname.endsWith('/') ? pathname : `${pathname}/`;
return `${base}${normalized}${query ? `?${query}` : ''}`;
```

含义：

- 几乎所有前端请求的 **pathname 以 `/` 结尾**（Next.js `trailingSlash: true`，不带斜杠的 POST 会被 308）。mock 必须同时接受带/不带尾斜杠两种形式，例如 `/api/matrix/sync/?homeserver=…`、`/api/matrix/rooms/!abc%3Asrv/send/?homeserver=…`、`/api/matrix/media/v3/download/srv/MEDIAID/?homeserver=…`（媒体路径最后一段后面也有 `/`，解析 mediaId 时要去掉）。
- 可能带前缀 `NEXT_PUBLIC_BASE_PATH`（例如 `/dashboard`）。Vue 端是否保留 base path「未确定」，mock 建议支持可配置前缀。
- 例外（不经 `apiUrl`，无尾斜杠）：`src/hooks/use-update-check.ts` 直接 `fetch('/api/dashboard-build')`、`fetch('/api/self-update')`。
- roomId / eventId / userId 进入路径时均经 `encodeURIComponent`（`!` 不被编码，`:` → `%3A`，`$` → `%24`，`@` → `%40`）。

### 0.2 凭据模型

| 路由族 | 凭据 | 携带方式 | 说明 |
|---|---|---|---|
| `/api/matrix/*`（除 login / static-login / media） | Matrix access token | 请求头 `Authorization: Bearer <access_token>` | 唯一凭据；**不**受 Dashboard 会话门禁（`src/middleware.ts` 的 matcher 只覆盖 `/api/agentteams/*`）。homeserver 通过查询参数 `?homeserver=<url>` 传递（不是请求头）。 |
| `/api/matrix/media/**` | 可选 | `Authorization` 有则透传，无则不带 | 浏览器 `<img>/<video>/<a>` 与 `fetch(url)` 预览均不带 Authorization（capability-URL 模型，靠 mediaId 不可猜测）。只有 `save-to-human-files.tsx:37` 带 `Authorization: Bearer`。 |
| `/api/matrix/login`、`/api/matrix/static-login` | 无（用户名密码在 body） | — | homeserver 在 body 里。 |
| `/api/matrix/delete-devices` | Matrix access token | `Authorization: Bearer` | homeserver 在 body 里。 |
| `/api/auth/*` | Dashboard 会话 cookie `at_dash_sess`（HttpOnly） | Cookie；同时 `client-auth-fetch.ts` 的 fetch 补丁会给同源 `/api/agentteams/`、`/api/auth/` 请求注入 `Authorization: Bearer <at_cfg.controller_token 或 Matrix accessToken>` 与 `x-agentteams-homeserver: <homeserver>` | 有状态模式靠 cookie；无状态模式（`DASHBOARD_STATELESS=1`）靠注入的 Bearer + homeserver 头。 |
| `/api/dashboard/plugins*` | `at_dash_sess` 会话 | Cookie | `getSessionFromRequest`；写操作要求 level ≥ 3。 |
| `/api/dashboard/latest-versions`、`/runtime`、`/theme`、`/api/dashboard-build` | 无 | — | 公开。 |
| `/api/higress/*` | `at_dash_sess` 会话且 level = 3（有状态）；或无状态身份 level 3；或 external 模式下有效 `_hi_sess` | Cookie / 注入头 | 见 4.0。 |
| `/api/self-update` | 管理员（L1 账号管理员 = level 3） | 会话 | 见 5。 |

会话 cookie（`src/lib/dashboard-session.ts`）：

```
Set-Cookie: at_dash_sess=<signed>; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800[; Secure]
清除：    at_dash_sess=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0
```

`SESSION_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000`。`Secure` 是否出现取决于 `DASHBOARD_COOKIE_SECURE` 与实际传输协议（纯 HTTP 下不发）。Higress Console cookie 名为 `_hi_sess`。

权限等级：`3 = Admin`、`2 = Operator`、`1 = Observer`（Controller CR 的 `permissionLevel` 取值相反，映射 `{1:3, 2:2, 3:1}`）。

### 0.3 homeserver 校验（所有 `/api/matrix/*` 共用）

`src/app/api/matrix/proxy-helper.ts`：

- `getMatrixHomeserver(request)`：读 `?homeserver=`；缺失抛 `Error('Missing homeserver URL. Provide via ?homeserver= parameter.')`；随后 `validateHomeserverUrl(url, { requireAllowlist: true })`。
- `getAccessToken(request)`：只读 `Authorization` 头，去掉 `Bearer ` 前缀；缺失抛 `Error('Missing access token. Provide via Authorization header.')`。
- 白名单默认主机（`src/lib/homeserver-allowlist.ts`）：`localhost`、`127.0.0.1`、`::1`、`agentteams-controller`、`matrix-local.agentteams.io`、`matrix.org`、`client.matrix.org`；可由环境变量 `MATRIX_HOMESERVER_ALLOWLIST` 扩展。拒绝时消息 `Homeserver URL rejected: <reason>`。
- `proxyToMatrix(request, homeserver, path, accessToken, { method, forwardBody = true, timeout = 30000 })`：上游带 `Authorization: Bearer <token>` + `Content-Type: application/json`；上游 204 → 空体 204；其余原样透传 **状态码 + `content-type` + 原始 body**（即 Matrix 标准错误体 `{ "errcode": "M_…", "error": "…" }` 会原样到达浏览器）；fetch 失败 → **502** `{ "error": "Matrix request timeout" }`（超时）或 `{ "error": "<err.message>" }`。

各路由对「缺 homeserver / 缺 token / 白名单拒绝」这类前置异常的状态码不一致（按源码逐个确认）：

| 前置异常状态码 | 路由 |
|---|---|
| **400** `{ "error": "<message>" }` | `sync`、`joined-rooms`、`members`、`messages`、`read-marker`(GET/PUT)、`receipt`、`relations`、`state`、`search` |
| **502** `{ "error": "<message>" }` | `send`、`redact`、`typing`、`upload` |
| 400 / 403 分支 | `join`、`leave`、`state-event`：非法 roomId → 400 `{ "errcode": "M_INVALID_ROOM_ID", "error": "invalid room id" }`；白名单拒绝 → 403 `{ "errcode": "M_FORBIDDEN", "error": "<reason>" }`；其它 → 400 `{ "error": "<message>" }` |
| 401 | `delete-devices`：缺 Authorization → 401 |
| 400 / 403 | `media`：缺 homeserver → 400；白名单拒绝 → 403 `{ "error", "reason" }` |

### 0.4 客户端通用错误处理（Matrix）

`src/lib/matrix-api.ts` 的 `throwIfNotOk(res, fallback)`：非 2xx 时解析 JSON，抛 `MatrixRequestError(message = data.error || fallback, errcode = data.errcode, status = res.status, retryAfterMs = data.retry_after_ms)`。

- `isRateLimited` = `errcode === 'M_LIMIT_EXCEEDED' || status === 429`。
- `getRateLimitRetryDelay(err)` = `min(retryAfterMs, 5 * 60 * 1000)`，无 `retry_after_ms` 时 `30 * 1000`。
- 所有 `matrixApi.*` 的 fetch **不传 AbortSignal**（切房间/卸载不会中止在途请求）。
- React Query 全局默认（`src/lib/query-provider.tsx`）：`staleTime: 10000`、`retry: 1`、`refetchOnWindowFocus: false`。
- `src/lib/client-auth-fetch.ts` 的 401 自动登出逻辑（`AUTH_BOUNCE_WINDOW_MS = 10_000`，跳转 `/?reason=unauthorized&from=data401`）**只作用于 `/api/agentteams/*`**；`/api/matrix/*` 的 401 永远不会触发自动登出。

### 0.5 路由总表（40 个 route+method）

| # | METHOD 路径 | 节 |
|---|---|---|
| 1 | `POST /api/matrix/login` | 1.1 |
| 2 | `POST /api/matrix/static-login` | 1.2 |
| 3 | `GET /api/matrix/sync` | 1.3 |
| 4 | `GET /api/matrix/joined-rooms` | 1.4 |
| 5 | `POST /api/matrix/rooms/[roomId]/join` | 1.5 |
| 6 | `POST /api/matrix/rooms/[roomId]/leave` | 1.6 |
| 7 | `GET /api/matrix/rooms/[roomId]/members` | 1.7 |
| 8 | `GET /api/matrix/rooms/[roomId]/messages` | 1.8 |
| 9 | `GET /api/matrix/rooms/[roomId]/read-marker` | 1.9 |
| 10 | `PUT /api/matrix/rooms/[roomId]/read-marker` | 1.10 |
| 11 | `POST /api/matrix/rooms/[roomId]/receipt` | 1.11 |
| 12 | `PUT /api/matrix/rooms/[roomId]/redact/[eventId]` | 1.12 |
| 13 | `GET /api/matrix/rooms/[roomId]/relations/[eventId]/[relType]` | 1.13 |
| 14 | `PUT /api/matrix/rooms/[roomId]/send` | 1.14 |
| 15 | `POST /api/matrix/rooms/[roomId]/state-event` | 1.15 |
| 16 | `GET /api/matrix/rooms/[roomId]/state` | 1.16 |
| 17 | `PUT /api/matrix/rooms/[roomId]/typing/[userId]` | 1.17 |
| 18 | `POST /api/matrix/rooms/[roomId]/upload` | 1.18 |
| 19 | `GET /api/matrix/search` | 1.19 |
| 20 | `POST /api/matrix/delete-devices` | 1.20 |
| 21 | `GET /api/matrix/media/[...path]` | 1.21 |
| 22 | `POST /api/auth/login` | 2.1 |
| 23 | `POST /api/auth/logout` | 2.2 |
| 24 | `GET /api/auth/session` | 2.3 |
| 25 | `GET /api/dashboard/latest-versions` | 3.1 |
| 26 | `GET /api/dashboard/plugins` | 3.2 |
| 27 | `POST /api/dashboard/plugins` | 3.3 |
| 28 | `DELETE /api/dashboard/plugins/[id]` | 3.4 |
| 29 | `GET /api/dashboard/runtime` | 3.5 |
| 30 | `GET /api/dashboard/theme` | 3.6 |
| 31 | `GET /api/higress/ai-providers` | 4.1 |
| 32 | `POST /api/higress/ai-providers` | 4.2 |
| 33 | `PUT /api/higress/ai-providers/[name]` | 4.3 |
| 34 | `DELETE /api/higress/ai-providers/[name]` | 4.4 |
| 35 | `GET /api/higress/ai-routes` | 4.5 |
| 36 | `POST /api/higress/ai-routes` | 4.6 |
| 37 | `PUT /api/higress/ai-routes/[name]` | 4.7 |
| 38 | `DELETE /api/higress/ai-routes/[name]` | 4.8 |
| 39 | `POST /api/self-update` | 5.1 |
| 40 | `GET /api/dashboard-build` | 5.2 |

说明：`docs/trust-boundary.md` 里说的「19 个 Matrix 路由」指路由文件数；按 method 计是 21 个（`read-marker` 有 GET+PUT，另有 `static-login`、`delete-devices`、`state-event`）。

**不存在的路由**（mock 不需要实现，Vue 端也不要调用）：`createRoom`、`invite`、`kick`、reactions、缩略图 `thumbnail` 专用入口（媒体统一走 `download`）、`GET /api/higress/ai-providers/[name]`、`GET /api/higress/ai-routes/[name]`（`higressApi.getProvider/getRoute` 在客户端有定义但全仓库无调用，且服务端没有对应 GET handler）。

---

## 1. Matrix 路由

统一约定（下文不再逐条重复）：

- 请求头：`Authorization: Bearer <access_token>`；有 JSON body 时加 `Content-Type: application/json`（`buildHeaders(accessToken, extra)`）。
- 查询参数：`homeserver=<url>`（例 `http://agentteams-controller:6167`）。
- 上游错误体原样透传：`{ "errcode": "M_UNKNOWN_TOKEN", "error": "…" }`、`{ "errcode": "M_FORBIDDEN", … }`、`{ "errcode": "M_LIMIT_EXCEEDED", "error": "…", "retry_after_ms": 2000 }` 等，`Content-Type: application/json`。
- 权限门禁：无 Dashboard 门禁；由 homeserver 按 token 判定（401 无效 token、403 非房间成员）。
- mock 建议的 token 失效体：`401 { "errcode": "M_UNKNOWN_TOKEN", "error": "Invalid access token", "soft_logout": false }`。

### 1.1 `POST /api/matrix/login`

- **调用方**：`matrixApi.login`（`src/lib/matrix-api.ts:194`）← `useMatrixStore.login`（`src/lib/matrix-store.ts:55`）← `useMatrixLogin`（`src/hooks/use-matrix.ts:692`）← `MatrixLoginForm`（`src/components/dashboard/sections/chat/matrix-login-form.tsx`，由 `ChatAuthBadge` 的对话框「连接你的 Agent」打开，触发按钮「连接对话」；homeserver 输入框 placeholder `http://agentteams-controller:6167`）。
- **请求头**：`Content-Type: application/json`（无 Authorization）。
- **Body**：`{ "homeserver": "http://agentteams-controller:6167", "username": "admin", "password": "…" }`
- **上游**：`POST {homeserver}/_matrix/client/v3/login`，body `{ "type": "m.login.password", "identifier": { "type": "m.id.user", "user": "<username>" }, "password": "…" }`，超时 15 s。
- **200**（上游 JSON 原样）：

```json
{
  "access_token": "mock_tok_admin_0001",
  "user_id": "@admin:agentteams.local",
  "home_server": "agentteams.local",
  "device_id": "MOCKDEVADMIN1"
}
```

- **错误**：
  - 400 `{ "error": "Missing required fields: homeserver, username, password" }`
  - 403 `{ "error": "Homeserver URL rejected: <reason>", "reason": "<reason>" }`（白名单）
  - 400 `{ "error": "Invalid homeserver URL" }`
  - 上游非 2xx（典型 403）：`{ "error": "<data.error || data.errmsg || 'Login failed'>", "code": "<data.errcode>" }`，状态码同上游。例：`403 { "error": "Invalid username or password", "code": "M_FORBIDDEN" }`
  - 502 `{ "error": "<err.message>" }`（网络/超时）
- **客户端失败处理**：`throwIfNotOk(res, 'Login failed')`；`useMatrixLogin` 失败时抛 `Error('Login failed')`。
- **状态副作用（mock）**：为该用户签发新 access_token + device_id；store 侧 `login()` 把 `syncToken` 置 `null`、`isLoggedIn = true`，触发同步循环重启（见 6.1）。

### 1.2 `POST /api/matrix/static-login`

- **调用方**：`loginWithFailover`（`src/components/auth/stateless-login-page.tsx:55`），仅无状态部署（`/api/agentteams/mode` 返回 `authMode: 'stateless'` 且带 `defaultHomeservers`）。
- **请求头**：`Content-Type: application/json`。
- **Body**：`{ "homeserver": "…", "username": "…", "password": "…", "device_name": "…"? }`
- **上游**：同 1.1，外加 `initial_device_display_name`（默认 `'dashboard'`）。
- **200**：上游 JSON；客户端读取 `access_token`、`user_id`、`device_id` → `setMatrixAuth`。
- **错误**：
  - 400 缺字段（同 1.1 文案）
  - 403 `{ "error": "登录被拒绝：服务端未配置 MATRIX_HOMESERVER_ALLOWLIST（无状态部署必须显式列出允许的 homeserver 主机）", "reason": "allowlist-not-configured" }`
  - 403 `{ "error": "Homeserver URL rejected: …", "reason": "…" }` / 400 `{ "error": "Invalid homeserver URL" }`
  - 上游非 2xx：`{ "error", "code" }`，状态码同上游
  - 502 `{ "error": "<message>", "reason": "unreachable" }`
- **客户端失败处理**：502 → 换下一个 homeserver，提示 `${homeserver} 不可达（${data.error || '网络错误'}）`；其它非 2xx → `data.error || 登录失败 (HTTP ${status})`。
- **状态副作用**：同 1.1。

### 1.3 `GET /api/matrix/sync`

- **调用方**：`matrixApi.sync`（`src/lib/matrix-api.ts:204`）← 全局同步循环 `useGlobalMatrixSync`（`src/hooks/use-global-matrix-sync.ts:343`，挂载于 `src/components/dashboard/agent-teams-dashboard.tsx:138`）。详细协议见第 6 节。
- **查询参数**（客户端拼接顺序 `homeserver, timeout, since, filter`）：
  - `homeserver`（必填）
  - `timeout`：客户端固定 `25000`；服务端夹到 `0..60000`，缺省 `'30000'`
  - `since`：首次轮询不带；之后为上次响应的 `next_batch`
  - `filter`：JSON 字符串（见 6.2）；homeserver 以 `M_UNKNOWN` 拒绝过滤器后不再带
- **上游**：`GET /_matrix/client/v3/sync`，代理超时 60000 ms。
- **200**：见 6.3 的完整示例。
- **错误**：400 `{ "error": "<message>" }`（缺 homeserver/token/白名单）；上游错误原样；502 `{ "error": "Matrix request timeout" }` 或 `{ "error": "<message>" }`。
- **客户端失败处理**：`throwIfNotOk(res, 'Sync failed')`；见 7.1。
- **状态副作用（mock）**：长轮询；按 `since` 返回增量；无 `since` 返回全量初始快照。

### 1.4 `GET /api/matrix/joined-rooms`

- **调用方**：`matrixApi.getJoinedRooms`（`matrix-api.ts:217`）←
  - `useChatRoomAccess`（`src/hooks/use-chat-room-access.ts:11`；queryKey `['chat-room-access', homeserver, userId, syncGeneration]`；`staleTime 15000`、`refetchInterval 15000`、`retry 1`）
  - `loadHistorical`（`use-global-matrix-sync.ts:184`）
- **200**：`{ "joined_rooms": ["!ops:agentteams.local", "!alpha-team:agentteams.local"] }`，响应头 `Cache-Control: private, no-store`。
- **错误**：400 前置异常；上游错误原样（401 等）。
- **UI 影响（关键）**：`ChatSection` 用 `withLeaderAccess(rooms, joinedRooms, state)` 给**每个**房间打 `access`：`state === 'joined'` 时在 `joined_rooms` 里的为 `'joined'`，否则 `'not-joined'`；然后 `availableRooms` 只保留 `access === 'joined'` 的房间。**不在 `joined_rooms` 里的房间不会出现在会话列表**；该接口报错时 `state = 'error'`，所有房间消失并显示「对话成员身份暂时无法核验，请重试。」+「重新核验」。
- **状态副作用**：只读。mock 返回 token 用户当前 membership = `join` 的房间。

### 1.5 `POST /api/matrix/rooms/[roomId]/join`

- **调用方**：`matrixApi.joinRoom`（`matrix-api.ts:224`，body `{}`，fallback `'Failed to join room'`）← `InviteInbox.callJoin`（`src/components/dashboard/sections/chat/chat-room-sidebar.tsx:141`）。
- **roomId 校验**：`/^![A-Za-z0-9._=\/+-]+:[A-Za-z0-9.-]+(?::\d+)?$/` 或 `/^#[A-Za-z0-9._-]+:[A-Za-z0-9.-]+(?::\d+)?$/`，否则 400 `{ "errcode": "M_INVALID_ROOM_ID", "error": "invalid room id" }`。
- **上游**：`POST /_matrix/client/v3/join/{roomId}`。
- **200**：`{ "room_id": "!beta-team:agentteams.local" }`。
- **错误**：403 `{ "errcode": "M_FORBIDDEN", "error": "<reason>" }`（白名单；或上游拒绝）；400 `{ "error": "<message>" }`。
- **审计**：服务端落 `matrix.invite.accept`（`logs/audit.log.jsonl`，mock 可忽略）。
- **状态副作用（mock）**：membership invite → join；下一次 `/sync` 必须把该房间从 `rooms.invite` 移到 `rooms.join`（带全量 state + 近期 timeline）；`/joined-rooms` 包含它。客户端在 `rooms.join` 里首次见到该房间时会 `invalidate ['chat-room-access']` 等并补采房间名。

### 1.6 `POST /api/matrix/rooms/[roomId]/leave`

- **调用方**：`matrixApi.leaveRoom`（`matrix-api.ts:241`，body `{}`）← `InviteInbox.callLeave`（`chat-room-sidebar.tsx:166`，用于拒绝邀请）；成功后 `useInviteStore.dropByRoomId`。
- **上游**：`POST /_matrix/client/v3/rooms/{roomId}/leave`。
- **200**：`{}`。
- **错误**：同 1.5。**审计** `matrix.invite.reject`。
- **状态副作用（mock）**：membership → leave；下一次 `/sync` 在 `rooms.leave` 里给出该 roomId（客户端据此 `seenJoinedRooms.delete`、invalidate `['matrix-state', rid]`、丢弃邀请、并 invalidate `['chat-room-access']` 与 `['agentteams-teams'|'agentteams-workers'|'agentteams-humans']`）。

### 1.7 `GET /api/matrix/rooms/[roomId]/members`

- **调用方**：`matrixApi.getRoomMembers`（`matrix-api.ts:385`）← `useMatrixRoomMembers`（`use-matrix.ts:377`，queryKey `['matrix-members', roomId]`，`staleTime 30000`）← `ChatRoom.tsx:199`。
- **上游**：`GET /_matrix/client/v3/rooms/{roomId}/members`。
- **200**：

```json
{
  "chunk": [
    {
      "type": "m.room.member",
      "event_id": "$m_admin_join",
      "sender": "@admin:agentteams.local",
      "state_key": "@admin:agentteams.local",
      "origin_server_ts": 1764460800000,
      "content": { "membership": "join", "displayname": "Admin" }
    },
    {
      "type": "m.room.member",
      "event_id": "$m_coder_join",
      "sender": "@coder:agentteams.local",
      "state_key": "@coder:agentteams.local",
      "origin_server_ts": 1764460801000,
      "content": { "membership": "join", "displayname": "coder" }
    }
  ]
}
```

- **客户端读取**：只取 `content.membership === 'join'` 的条目；`userId = state_key`；`displayName = content.displayname`，缺省取 localpart。用于 @ 提及候选、成员面板、`memberMap`（把正文/HTML 里的 userId 换成显示名）。失败时回退到 `/state` 里的 `m.room.member`。
- **错误**：400 前置；403 `M_FORBIDDEN`（非成员）。

### 1.8 `GET /api/matrix/rooms/[roomId]/messages`

- **调用方**：
  - `matrixApi.getRoomMessages`（`matrix-api.ts:255`）← `useMatrixRoomMessages`（`use-matrix.ts:342`，infinite query `['matrix-messages', roomId]`，`dir: 'b', limit: 50, from: pageParam`，`staleTime 5000`）← `ChatRoom.tsx:198`
  - `loadHistorical`（`use-global-matrix-sync.ts:192`，前 10 个已加入房间，`dir: 'b', limit: 30`）
  - `fetchProjectRoomTs`（`src/lib/project-room-ts.ts:26`，`dir: 'b', limit: 1`，取 `chunk[0].origin_server_ts`）
  - `fetchRoomFiles`（`src/components/dashboard/sections/chat/views/room-files-panel.tsx:99`，`?dir=b&limit=200`，经 `matrixProxyFetch`）
  - 工件评论面板（`src/components/dashboard/sections/projects/artifact-comment-panel.tsx:22`，`?dir=b&limit=200`）
- **查询参数**：`dir`（缺省 `b`）、`limit`（缺省 `50`）、`from`（分页 token，可缺省）。
- **上游**：`GET /_matrix/client/v3/rooms/{roomId}/messages`。
- **200**：

```json
{
  "chunk": [
    {
      "type": "m.room.message",
      "event_id": "$ev_0042",
      "room_id": "!coder:agentteams.local",
      "sender": "@coder:agentteams.local",
      "origin_server_ts": 1764489600000,
      "content": { "msgtype": "m.text", "body": "done" }
    }
  ],
  "start": "t42",
  "end": "t12"
}
```

- **顺序与分页**：`dir=b` 时 `chunk` 为**新→旧**；`end` 是更早一页的 `from`。客户端 `getNextPageParam = lastPage.end || undefined` —— **到达历史起点时 `end` 必须缺省或为空串**，否则会无限请求。触发加载更早：虚拟列表 `startReached`（`structures/ScrollPanel.tsx:275`，`hasNextPage && !isFetchingNextPage`）或按钮「加载更早消息」（`structures/MessageList.tsx:284`；加载中文案「正在加载更早的消息...」）。
- **chunk 内容要求**：必须包含 `m.room.message`（含编辑事件 `m.replace`、线程回复 `m.thread`）与 `m.room.redaction`；其它类型（成员、房间名等状态事件）客户端忽略，可带可不带。客户端**不读** `unsigned`、不读 bundled `m.relations`。
- **错误 → UI 文案**（`ChatRoom.tsx` 的 `messagesLoadError`）：401 或 `errcode === 'M_UNKNOWN_TOKEN'` →「登录已过期，请重新登录后再试」；403 →「当前登录账号不在该房间，或无权读取消息」；404 →「房间不存在或已被删除」；429 →「刷新过于频繁，请稍后重试」；其它 → `消息加载失败：${message || '未知错误'}`。横幅带「重试」（refetch）与关闭。
- **状态副作用**：只读。**发送成功后客户端立即 invalidate `['matrix-messages', roomId]` 并重拉本接口**，所以 mock 的 `/messages` 必须在 `/send` 返回时已包含刚发送的事件。

### 1.9 `GET /api/matrix/rooms/[roomId]/read-marker`

- **调用方**：`matrixApi.getReadMarker`（`matrix-api.ts:328`）← `useMatrixReadMarker`（`use-matrix.ts:462`，queryKey `['matrix-read-marker', roomId]`，`staleTime 30000`）← `ChatRoom.tsx:183`。
- **查询参数**：`homeserver`、`userId`（缺失 → 400 `{ "error": "Missing userId parameter" }`）。
- **上游**：`GET /_matrix/client/v3/user/{userId}/rooms/{roomId}/account_data/m.fully_read`。
- **200**：`{ "event_id": "$ev_0030" }`。
- **无标记时**：真实 homeserver 返回 `404 { "errcode": "M_NOT_FOUND", "error": "…" }`，代理原样透传，客户端 query 进入 error（全局 `retry: 1`），`readEventId` 为 `undefined`。mock 建议：种子里给每个房间预置读标记；对从未设置过的房间返回 404 `M_NOT_FOUND` 以保持真实行为。
- **客户端用途**：`readEventId` ≠ 最新事件时，进入房间落在未读分隔线（锚点 `read-marker-${readEventId}`），否则落在底部。

### 1.10 `PUT /api/matrix/rooms/[roomId]/read-marker`

- **调用方**：`matrixApi.setReadMarker`（`matrix-api.ts:343`）← `useMatrixSetReadMarker`（`use-matrix.ts:476`，成功后 invalidate `['matrix-read-marker', roomId]`）← `ChatRoom.markAllRead`。
- **查询参数**：`homeserver`、`userId`。**Body**：`{ "event_id": "$ev_0042" }`（缺失 → 400 `{ "error": "Missing event_id" }`）。
- **上游**：`POST /_matrix/client/v3/rooms/{roomId}/read_markers`，body `{ "m.fully_read": "<event_id>" }`。
- **200**：`{}`。
- **客户端失败处理**：`errcode === 'M_BAD_JSON'` 静默忽略；其它错误不打断 UI。
- **状态副作用（mock）**：更新 `(userId, roomId)` 的 `m.fully_read`；随后 1.9 必须返回新值（客户端会重拉）。注意 `event_id` 可能是**线程回复或编辑事件**的 id（取自 `chatIr.latestEventId`），mock 不要求它是顶层消息。

### 1.11 `POST /api/matrix/rooms/[roomId]/receipt`

- **调用方**：`matrixApi.sendReadReceipt`（`matrix-api.ts:367`）← `useMatrixSendReadReceipt`（`use-matrix.ts:495`，失败只 `console.warn`）← `ChatRoom.markAllRead`。
- **Body**：`{ "eventId": "$ev_0042" }`（缺失 → 400 `{ "error": "Missing eventId" }`）。
- **上游**：`POST /_matrix/client/v3/rooms/{roomId}/receipt/m.read/{eventId}`。
- **200**：`{}`。
- **状态副作用（mock，关键）**：
  1. 记录该用户在该房间的 `m.read` 位置；
  2. **把该用户在该房间的 `unread_notifications.notification_count` / `highlight_count` 归零**（之后的 `/sync` 要体现）。客户端在 `clearUnread` 后有 `UNREAD_GRACE_MS = 30_000` 的宽限期忽略非零未读；若 mock 不归零，30 秒后未读徽标会重新出现；
  3. 向房间其他成员的 `/sync` 推送 `m.receipt` ephemeral 事件（见 6.3），驱动对方的「已读 ✓✓」。

### 1.12 `PUT /api/matrix/rooms/[roomId]/redact/[eventId]`

- **调用方**：`matrixApi.redactMessage`（`matrix-api.ts:501`，body `reason ? { reason } : {}`，fallback `'Failed to delete message'`）← `useMatrixRedactMessage`（`use-matrix.ts:527`，成功后 invalidate `['matrix-messages', roomId]` 与 `['matrix-thread', roomId]`）← `ChatRoom` 删除动作（确认文案「确定删除这条消息吗？此操作不可撤销。」）。
- **上游**：`PUT /_matrix/client/v3/rooms/{roomId}/redact/{eventId}/{txnId}`，txnId 由服务端生成 `agentteams_${Date.now()}_${rand6}`；超时 15 s。
- **200**：`{ "event_id": "$redaction_0001" }`。
- **错误**：上游原样；异常 → 502 `{ "error": "<message>" }`。
- **状态副作用（mock，关键）**：
  - 追加一个 `m.room.redaction` 事件，**顶层字段 `redacts` = 被删事件 id**（客户端 `formatMatrixEvents` 只读顶层 `redacts`）；
  - 把被删事件的 `content` 清空为 `{}`（`formatMatrixEvent` 对无 `msgtype`/`body`/`m.relates_to` 的内容返回 null）；
  - **经 `/sync` 到达的 `m.room.redaction` 不会被合并进已打开房间的缓存**（`mergeTimelineEvents` 只处理 `m.room.message`）。删除方靠 invalidate 后重拉 `/messages` 生效；**其他在线成员要等下一次 `/messages` 重拉才看到删除**（源码现状，mock 不需要补偿）。

### 1.13 `GET /api/matrix/rooms/[roomId]/relations/[eventId]/[relType]`

- **调用方**：`matrixApi.getRoomRelations`（`matrix-api.ts:311`，fallback `'Failed to get thread relations'`）← `useMatrixThreadMessages`（`use-matrix.ts:442`，queryKey `['matrix-thread', roomId, threadId]`，`relType = 'm.thread'`，`limit: 50`，`staleTime 5000`）← `ThreadPanel.tsx`。
- **查询参数**：`limit`（缺省 30）、`from`。
- **上游**：`GET /_matrix/client/v1/rooms/{roomId}/relations/{eventId}/{relType}?dir=b&limit=…[&from=…]`。
- **200**：

```json
{
  "chunk": [
    {
      "type": "m.room.message",
      "event_id": "$th_reply_2",
      "room_id": "!alpha-team:agentteams.local",
      "sender": "@reviewer:agentteams.local",
      "origin_server_ts": 1764489720000,
      "content": {
        "msgtype": "m.text",
        "body": "LGTM",
        "m.relates_to": { "rel_type": "m.thread", "event_id": "$th_root" }
      }
    }
  ],
  "next_batch": "r20"
}
```

- **客户端读取**：只用 `chunk`（逐条 `formatMatrixEvent`，按时间升序排序）；`ThreadPanel` 不翻页，`next_batch` 未使用。**线程根事件本身不在 `chunk` 里**（根由主时间线提供）。
- **UI 文案**：「加载话题回复...」、「话题加载失败」+「重试」、「暂无回复，成为第一个回复的人」、`${n} 条回复`、`发送失败: …`。

### 1.14 `PUT /api/matrix/rooms/[roomId]/send`

- **调用方**：
  - `matrixApi.sendMessage`（`matrix-api.ts:440`）← `useMatrixSendMessage`（`use-matrix.ts:409`）← `useOutboundMessages.sendOutbound`（主输入框）、`useFileUpload`（附件消息）、`ThreadPanel`（话题回复）
  - `matrixApi.editMessage`（`matrix-api.ts:476`）← `useMatrixEditMessage`（`use-matrix.ts:511`）
  - `sendArtifactComment` / `sendCommentDispatch` / `sendRoomText`（`src/lib/artifact-comment.ts:177`、`:240`、`:253`，经 `matrixProxyFetch`）
- **请求头**：`Authorization: Bearer …`、`Content-Type: application/json`。
- **Body 白名单**（`send/route.ts:15`，其余字段被丢弃）：

| 字段 | 说明 |
|---|---|
| `msgtype` | 缺省 `m.text`；客户端会发 `m.text`、`m.emote`（`/me`）、`m.image`、`m.file` |
| `body` | 必填；缺失 → 400 `{ "error": "Missing message body" }` |
| `format` + `formatted_body` | 两者同时存在才转发；客户端用 `org.matrix.custom.html` |
| `url` | 媒体消息的 `mxc://…` |
| `info` | `{ "mimetype": "...", "size": 123 }` |
| `m.mentions` | `{ "user_ids": ["@coder:…"] }` |
| `m.relates_to` | 见下 |
| `m.new_content` | 编辑的新内容 |
| `com.agentteams.long_message` | `{ version, url, filename, mimetype }` |
| `com.agentteams.file_refs` | `{ "refs": [{ name, key, size?, workspace?: { kind: 'worker'\|'team', ownerName } }] }` |
| `com.agentteams.artifact_comment` | 仅对象 |

  **不在白名单、会被服务端丢弃的字段**：`com.agentteams.answer`（`ANSWER_CONTENT_KEY`）、`com.agentteams.comment_dispatch`。

- **客户端实际会发出的 body 形态**（经 `sendMessage` 的映射：`options.format → format`、`options.formattedBody → formatted_body`、`options.url → url`、`options.info → info`、`options[FILE_REFS_CONTENT_KEY]`、`options.mentions → m.mentions`、`options.relatesTo → m.relates_to`、`options.newContent → m.new_content`）：

```json
// (a) 纯文本
{ "msgtype": "m.text", "body": "帮我看下部署状态" }

// (b) 带 @ 提及（主输入框）。注意：主输入框路径把 mentions 放进 extra 的 'm.mentions' 键，
//     sendMessage 只读 options.mentions，因此 m.mentions 实际不会上线；提及只体现在 formatted_body。
{
  "msgtype": "m.text",
  "body": "@coder 请修复登录页",
  "format": "org.matrix.custom.html",
  "formatted_body": "<a href=\"https://matrix.to/#/%40coder%3Aagentteams.local\">coder</a> 请修复登录页"
}

// (c) 行内回复
{ "msgtype": "m.text", "body": "好的", "m.relates_to": { "m.in_reply_to": { "event_id": "$ev_0040" } } }

// (d) 话题回复（ThreadPanel）
{ "msgtype": "m.text", "body": "补充一点", "m.relates_to": { "rel_type": "m.thread", "event_id": "$th_root" } }

// (e) 确认/干预答复（引用被答复的卡片事件）
{ "msgtype": "m.text", "body": "/approve", "m.relates_to": { "rel_type": "m.reference", "event_id": "$ev_confirm" } }

// (f) 话题内的确认答复（唯一会带 m.mentions 的路径：ThreadPanel.handleSendConfirmation）
{
  "msgtype": "m.text",
  "body": "@coder /approve",
  "m.mentions": { "user_ids": ["@coder:agentteams.local"] },
  "m.relates_to": { "rel_type": "m.thread", "event_id": "$th_root" }
}

// (g) 编辑（editMessage）
{
  "msgtype": "m.text",
  "body": "* 修正后的内容",
  "m.new_content": { "msgtype": "m.text", "body": "修正后的内容" },
  "m.relates_to": { "rel_type": "m.replace", "event_id": "$ev_0041" }
}

// (h) 图片 / 文件（useFileUpload，先 1.18 上传拿到 content_uri）
{ "msgtype": "m.image", "body": "screenshot.png", "url": "mxc://agentteams.local/AbCdEf123", "info": { "mimetype": "image/png", "size": 48213 } }
{ "msgtype": "m.file",  "body": "report.pdf",     "url": "mxc://agentteams.local/XyZ987",   "info": { "mimetype": "application/pdf", "size": 120044 } }

// (i) 引用工作空间文件
{
  "msgtype": "m.text",
  "body": "请分析\n\n引用的工作空间文件（请读取这些指定文件，不要重新选择文件）：\n- 文件名：\"plan.md\"；Worker工作空间 \"coder\"；文件键：\"docs/plan.md\"",
  "com.agentteams.file_refs": { "refs": [{ "name": "plan.md", "key": "docs/plan.md", "size": 2048, "workspace": { "kind": "worker", "ownerName": "coder" } }] }
}

// (j) /me
{ "msgtype": "m.emote", "body": "waves" }

// (k) 工件评论
{ "msgtype": "m.text", "body": "[工件评论] L12 src/app.ts: 这里要判空", "com.agentteams.artifact_comment": { "artifact": "src/app.ts", "author": "@admin:agentteams.local", "line": 12 } }
```

  Leader 房间（`agentRole === 'leader'`）里，用户没有手动 @ 任何人时，主输入框会经 `buildConfirmationReply(trimmed, workerMatrixUserIds?.[0], workerMatrixUserIds)` 自动给正文加上 `@<leader 的 localpart> ` 前缀并附带该提及（`ChatRoom.tsx:451-454`），线上形态同 (b)。mock 的自动回复（9.4）与任何按正文匹配的逻辑都要先剥掉开头的 `@xxx `。

  编辑时若带格式：`format`/`formatted_body` 同时出现在顶层与 `m.new_content` 内（默认 `org.matrix.custom.html`）。文件引用后缀里的工作空间标签（`Worker`/`团队`）与标点以 `src/lib/file-refs.ts` 为准，`MAX_REFS = 20`。

- **上游**：`PUT /_matrix/client/v3/rooms/{roomId}/send/m.room.message/{txnId}`，txnId **由服务端生成**（`agentteams_${Date.now()}_${rand6}`），客户端不传事务 id；超时 15 s。
- **200**：`{ "event_id": "$ev_0043" }`。
- **错误**：400 缺 body；上游错误原样（401/403/429 `M_LIMIT_EXCEEDED` + `retry_after_ms`）；其它异常（含缺 homeserver/token）→ **502** `{ "error": "<message>" }`。
- **客户端失败处理**（`useOutboundMessages`）：本地气泡置 `status: 'error'`（「发送失败」）；系统提示：限流 → `消息发送失败：服务商限流中，${ceil(retryAfterMs/1000)} 秒后自动重试`（`autoRetry: true`），否则 `消息发送失败：${message}`；相同提示去重；「重新发送」复用原 `clientId`。
- **状态副作用（mock，关键）**：
  1. 生成 `event_id`，`sender` = token 对应用户，`origin_server_ts = Date.now()`，写入房间时间线；
  2. 返回前 `/messages` 就要能读到它（见 1.8）；
  3. 唤醒该房间所有成员（**包括发送者本人**）的 `/sync` 长轮询，事件出现在 `rooms.join[rid].timeline.events`；
  4. 由于没有客户端 txnId，**不做事务去重**——同一请求重发会产生两条消息；客户端靠 `event_id` 去重（本地回显 `local-…` 在发送成功时被移除）。
  5. 对非发送者增加未读计数（见 6.6）。

### 1.15 `POST /api/matrix/rooms/[roomId]/state-event`

- **调用方**（均经 `matrixProxyFetch`，`src/lib/matrix-write.ts`）：
  - `publishLoopToRoom`（`src/components/dashboard/sections/loops-section.tsx:67`）：`{ eventType: LOOP_STATE_EVENT, stateKey: 'loop:<id>:v<version>', content: <LoopDefinition> }`
  - `sendReleaseRecord`（`src/lib/release-record.ts:110`）：`{ eventType: RELEASE_STATE_EVENT, stateKey: '<action>-<Date.now()>', content: { …record, ts } }`
  - `sendSpaceConfig`（`src/lib/release-record.ts:129`）：`{ eventType: SPACE_STATE_EVENT, stateKey: 'auto_release', content: { …config, ts } }`
  - 事件类型常量：`com.agentteams.loop.definition`、`com.agentteams.release`、`com.agentteams.space`。
- **请求头**：`Authorization: Bearer …`、`Content-Type: application/json`，`credentials: 'same-origin'`。
- **Body**：`{ "eventType": "com.agentteams.space", "stateKey": "auto_release", "content": { "auto_release": true, "ts": 1764489600000 } }`
- **校验**：非法 roomId → 400 `M_INVALID_ROOM_ID`；`{ "error": "Missing eventType or content" }`；`{ "error": "eventType must be namespaced under com.agentteams.*" }`；`{ "error": "Invalid JSON body" }`（均 400）；白名单 → 403 `M_FORBIDDEN`。
- **上游**：`PUT /_matrix/client/v3/rooms/{roomId}/state/{eventType}/{stateKey}`，body 为 `content` 本体。
- **200**：`{ "event_id": "$state_0001" }`；上游错误原样（403 = 权限不足）。
- **客户端失败处理**：`detail?.error ?? 发布失败（${status}）` / `release record failed (${status})` / `space config failed (${status})`。
- **审计动作**：`release.<action>` / `space.update` / `loop.update` / `state.update`。
- **状态副作用（mock）**：upsert `(roomId, eventType, stateKey)` 状态事件；之后 `GET /state` 必须返回它。`content` 具体字段属于其它文档（放行/循环功能）范围。

### 1.16 `GET /api/matrix/rooms/[roomId]/state`

- **调用方**：
  - `matrixApi.getRoomState`（`matrix-api.ts:392`）← `useMatrixRoomState`（`use-matrix.ts:393`，queryKey `['matrix-state', roomId]`，`staleTime 60000`）← `ChatRoom.tsx:200`
  - `probeRoomName`（`use-global-matrix-sync.ts:93`）：对缺 `roomName` 或 `memberCount` 的房间逐个探测，并发 `NAME_PROBE_CONCURRENCY = 6`，每会话每房间一次，失败静默
  - `fetchRoomState`（`src/lib/release-record.ts:145`）
- **上游**：`GET /_matrix/client/v3/rooms/{roomId}/state`。
- **200**：**数组**（不是对象）：

```json
[
  { "type": "m.room.create", "state_key": "", "sender": "@manager:agentteams.local", "event_id": "$c1", "origin_server_ts": 1764460000000, "content": { "room_version": "10" } },
  { "type": "m.room.name", "state_key": "", "sender": "@manager:agentteams.local", "event_id": "$n1", "origin_server_ts": 1764460000100, "content": { "name": "研发一组 团队房间" } },
  { "type": "m.room.topic", "state_key": "", "sender": "@manager:agentteams.local", "event_id": "$t1", "origin_server_ts": 1764460000200, "content": { "topic": "Alpha 团队协作" } },
  { "type": "m.room.member", "state_key": "@admin:agentteams.local", "sender": "@admin:agentteams.local", "event_id": "$m1", "origin_server_ts": 1764460000300, "content": { "membership": "join", "displayname": "Admin" } }
]
```

- **客户端读取**：
  - `m.room.name` → `content.name`（trim 后非空）→ `roomMeta.roomName`
  - `m.room.member` 且 `content.membership === 'join'` 的条数 → `memberCount`
  - 当前用户自己的 `m.room.member`：`membership` 已定义且 ≠ `'join'`，或本接口返回 403 → `membershipDenied`，输入框禁用并显示「你尚未加入此房间。请让团队管理员将你添加为团队成员后再聊天。」
  - `/members` 失败时用这里的 `m.room.member` 兜底成员列表
  - `com.agentteams.*` 状态事件由放行/循环功能读取（其它文档范围）
- **错误**：400 前置；403 `M_FORBIDDEN`。

### 1.17 `PUT /api/matrix/rooms/[roomId]/typing/[userId]`

- **调用方**：`matrixApi.sendTyping`（`matrix-api.ts:399`，默认 `timeout 30000`，**永不抛错**）← `useTypingNotification`（`use-matrix.ts:567`，`idleMs = 4000`、`throttleMs = 4000`）← `ChatRoom` 输入框。
- **Body**：`{ "typing": true, "timeout": 30000 }` 或 `{ "typing": false, "timeout": 30000 }`（`matrix-api.ts:414` 固定 `JSON.stringify({ typing, timeout })`，`timeout` 默认 30000，false 时也携带）。
- **上游**：`PUT /_matrix/client/v3/rooms/{roomId}/typing/{userId}`，超时 10 s。
- **200**：`{}`；异常 → 502。
- **节奏**：输入时每 4 s 至多发一次 `typing: true`；停止输入 4 s 后发 `typing: false`；发送消息、切房间/卸载时 `stopTyping()` 发 `typing: false`。
- **状态副作用（mock）**：更新房间 typing 集合并向其他成员的 `/sync` 推 `m.typing` ephemeral（`content.user_ids`）。mock 建议按 `timeout` 自动过期。

### 1.18 `POST /api/matrix/rooms/[roomId]/upload`

- **调用方**：
  - `matrixApi.uploadMedia`（`matrix-api.ts:422`，fallback `'Failed to upload media'`）← `useMatrixUploadMedia`（`use-matrix.ts:545`）← `useFileUpload`（`sections/chat/hooks/useFileUpload.ts`）← 输入框文件选择（`chat-composer.tsx:514`，`<input type="file" multiple accept="image/*,.pdf,.doc,.docx,.txt,.zip,.json,.csv">`）、粘贴（`handlePaste`，剪贴板文件逐个上传）、拖拽（遮罩「松开以上传文件」/ `支持多文件，发送到 ${roomName}`）
  - `RoomFilesPanel` 上传（`views/room-files-panel.tsx:135`，经 `matrixProxyFetch`；失败 `上传失败: ${status}`）
- **请求头**：只有 `Authorization: Bearer …`（`Content-Type` 由浏览器生成 multipart boundary）。
- **Body**：`multipart/form-data`，字段名 `file`（缺失 → 400 `{ "error": "Missing file" }`）。
- **上游**：`POST /_matrix/media/v3/upload?filename=<name>`，超时 60 s。
- **200**：`{ "content_uri": "mxc://agentteams.local/AbCdEf123" }`。
- **错误**：上游非 2xx 时 JSON 原样 + 状态码；异常 → 502 `{ "error": "<message>" }`。
- **客户端大小限制**：`useFileUpload` 与 `chat-composer` 均未见客户端侧大小校验；服务端代理也无限制（上限取决于 homeserver，「未确定」）。
- **后续动作**：`useFileUpload` 成功后立即 `PUT /send`：`{ msgtype: file.type.startsWith('image/') ? 'm.image' : 'm.file', body: file.name, url: content_uri, info: { mimetype: file.type || 'application/octet-stream', size: file.size } }`。本地气泡 id `local-${Date.now()}-${n}`，内容为文件名，`sending` → 成功移除 / 失败 `error`（提示 fallback「上传失败」）。`RoomFilesPanel` 的上传**只上传不发消息**（上传后 invalidate `['room-files', roomId]`）。
- **状态副作用（mock）**：把字节、文件名、MIME 存入内存媒体库，键为 `(serverName, mediaId)`。

### 1.19 `GET /api/matrix/search`

- **调用方**：`matrixApi.searchRoomMessages`（`matrix-api.ts:278`）←
  - `useMatrixRoomSearch`（`use-matrix.ts:277`，queryKey `['matrix-room-search', roomId, term]`，`limit 100`，≥ 2 字符才启用，`staleTime 30000`）← `room-search-bar.tsx:117`（房间内搜索，Ctrl/⌘+F；深链 `#workbench/space/<roomId>?q=<term>`）
  - `useMatrixMessageSearch`（`use-matrix.ts:316`，queryKey `['matrix-message-search', term]`，`roomId = null`，`limit 20`）← `command-palette.tsx:162`（命中使用 `hit.event.room_id` 定位房间）
- **查询参数**：`homeserver`、`search_term`（截断到 256；空 → 400 `{ "errcode": "M_MISSING_PARAM", "error": "search_term is required" }`）、`room_id`（可缺省 = 跨房间）、`limit`（缺省 50，服务端夹到 1..100）、`next_batch`。
- **上游**：`/_matrix/client/v3/search?filter=<JSON>[&next_batch=…]`；filter 由服务端拼装（`buildRoomSearchFilter`）：`{ search_terms: [term], category: 'room', filter: { rooms?: [roomId], types, limit }, order_by: 'recent', room_events: { limit, order_by: 'recent', types, filter } }`。
- **200 — 客户端实际解析的形状**（`parseRoomSearchResponse`，`src/lib/matrix-search.ts`）：

```json
{
  "results": {
    "room_events": {
      "results": [
        {
          "rank": 1.0,
          "event": {
            "type": "m.room.message",
            "event_id": "$ev_0042",
            "room_id": "!coder:agentteams.local",
            "sender": "@coder:agentteams.local",
            "origin_server_ts": 1764489600000,
            "content": { "msgtype": "m.text", "body": "部署完成，耗时 42s" }
          }
        }
      ],
      "hits": 1,
      "next_batch": "s2"
    }
  }
}
```

  也接受旧形状 `results.results` / `results.next_batch`。没有 `event.event_id` 的条目被丢弃。**注意**：客户端读的是顶层 `results`，不是 Matrix 规范的 `search_categories.room_events.results[].result`；mock 若按规范形状返回，客户端得到 0 命中且不报错。mock 建议直接返回上面的形状，且每个 `event` 必须带 `room_id`。
- **「不支持检索」判定**（`detectSearchUnsupported`）：404；或 400/405 且无 errcode；或 400/405 且 errcode ∈ `M_SEARCH_DISABLED`、`M_UNRECOGNIZED`、`M_INVALID_PARAM`、`M_UNKNOWN` → `{ hits: [], unsupported: true, reason: body.error }`，UI 降级为本地已加载消息匹配（`searchInLoadedMessages`，只匹配 `content.body` 子串，大小写不敏感）。其它非 2xx（401/403/5xx）→ 抛 `Room search failed (${status})`。
- **状态副作用**：只读。mock 建议：对 `content.body` 做大小写不敏感子串匹配，只搜 token 用户已加入的房间，按时间倒序。

### 1.20 `POST /api/matrix/delete-devices`

- **调用方**：`handleRevokeDevice`（`src/components/dashboard/settings/client-config-tab.tsx:80`）。确认文案「确定撤销此设备？撤销后本浏览器的登录立即失效，需要重新登录。」；无 deviceId 时提示「当前登录会话没有 device_id（旧会话），请重新登录后再撤销」。
- **请求头**：`Authorization: Bearer <access_token>`（缺失 → 401 `{ "error": "Missing Authorization header (Bearer <access_token>)" }`）、`Content-Type: application/json`。
- **Body**：`{ "homeserver": "…", "deviceId": "MOCKDEVADMIN1" }`；400 `{ "error": "Invalid JSON body" }` / `{ "error": "Missing required fields: homeserver, deviceId" }`。
- **其它错误**：403 `{ "error": "设备吊销被拒绝：…", "reason": "allowlist-not-configured" }`（`MATRIX_HOMESERVER_ALLOWLIST` 未配置；完整文案见源码）；403/400 homeserver 校验；上游非 2xx → `{ "error", "code" }`；502 `{ "error", "reason": "unreachable" }`。
- **上游**：`DELETE /_matrix/client/v3/devices/{deviceId}`。
- **200**：`{ "success": true }`。
- **客户端后续**：成功 → `matrix.logout()` + `window.location.replace('/')`；失败 → `data.error || 撤销失败 (HTTP ${status})`。
- **状态副作用（mock）**：吊销该 device 对应的 access_token（之后所有 `/api/matrix/*` 返回 401 `M_UNKNOWN_TOKEN`）。

### 1.21 `GET /api/matrix/media/[...path]`

- **调用方**（URL 由 `mxcToDownloadUrl(mxc, homeserver, { download? })` 生成，`src/lib/matrix-media.ts`）：
  - `mxc://<server>/<mediaId>` → `apiUrl('/api/matrix/media/v3/download/<server>/<mediaId>?homeserver=<enc>[&download=true]')`，即实际请求 `GET /api/matrix/media/v3/download/<server>/<mediaId>/?homeserver=…`
  - 已是 http(s) 的 URL 原样使用（`download` 时追加 `download=true`）；非 mxc 字符串 → `undefined`
  - 使用点：`markdown-message.tsx` 的 `m.image`（`<img src>` + 「下载」链接 + `MediaViewer` 灯箱，失败文案「图片加载失败，请尝试下载查看」）、`m.video`（`<video controls preload="metadata">`）、`m.audio`（`<audio controls>`）、`m.file`（下载链接；HTML 文件由 `HtmlFileMessage` 用 `fetch(url)` 内联预览，`HTML_INLINE_LIMIT = 512 * 1024`，超限「HTML 文件过大，请下载后查看」，加载中「加载 HTML 预览…」，失败 `预览失败：${error}`）；`attachment-card.tsx`（`com.agentteams.long_message` 全文附件：下载链接 + `fetch(downloadUrl)` 文本预览，`TEXT_MIME = /^(text\/|application\/json|application\/xml|application\/x-|image\/svg)/`，`PREVIEW_LIMIT = 256 * 1024`）；正文里的裸 `mxc://server/id` 被 `linkifyMxcUris` 转成下载链接；`SaveToHumanFiles`（`save-to-human-files.tsx:37`，带 `Authorization` 的 `fetch`，取 blob 后上传到 Human 文件区，按钮文案「保存到我的文件」）。
- **请求头**：通常**没有** Authorization（`<img>`、`<a target="_blank">`、裸 `fetch(url)`）。
- **查询参数**：`homeserver`（必填，缺失 400 `{ "error": "Missing homeserver URL. Provide via ?homeserver= parameter." }`）；其余参数（如 `download=true`）原样透传上游。
- **校验**：白名单 → 403 `{ "error", "reason" }`；`{ "error": "Invalid homeserver URL" }` 400；路径段为空 / `.` / `..` → 400 `{ "error": "Invalid media path" }`。
- **上游**：`GET {homeserver}/_matrix/media/<path>`（即 `/_matrix/media/v3/download/<server>/<mediaId>`）。
- **200**：二进制 body；只透传这些响应头：`content-type`、`content-length`、`content-disposition`、`cache-control`、`etag`、`last-modified`。上游状态码原样（404 等）。
- **错误**：502 `{ "error": "Matrix media request failed" }`。
- **mock 建议**：不要求 token；按上传时的 MIME 返回 `Content-Type`；`download=true` 时返回 `Content-Disposition: attachment; filename*=UTF-8''<encoded name>`，否则 `inline`（真实 homeserver 对 `download` 参数的处理「未确定」，但前端下载链接是 `<a target="_blank">` 且无 `download` 属性，是否触发下载完全取决于此响应头）。未知 mediaId → 404 `{ "errcode": "M_NOT_FOUND", "error": "Not found" }`。客户端不请求缩略图。

---

## 2. Auth 路由

三条路由都不在 `src/middleware.ts` 的 matcher 内（只匹配 `/api/agentteams/*`），自身不要求已登录。

### 2.1 `POST /api/auth/login`

- **调用方**：`LoginPage.handleLogin`（`src/components/auth/login-page.tsx:44`，账号密码）与 `handleTokenLogin`（同文件 `:86`，仅 Controller 管理员 token）。均 `credentials: 'same-origin'`、`Content-Type: application/json`。
- **Body（两种形态）**：

```json
// (a) 账号密码；adminUsername/adminPassword 仅当两者都填写时才发送
{ "username": "admin", "password": "…", "adminUsername": "admin", "adminPassword": "…" }

// (b) 仅 token
{ "controllerToken": "<controller admin token>" }
```

- **分支（`route.ts:266`）**：
  1. `!username && !password && controllerToken`（且非 external 模式）→ token 轨；
  2. 缺 `username` 或 `password` → 400；
  3. external 模式（`AGENTTEAMS_HIGRESS_ADAPTER_MODE === 'external'`）→ 只走 Console 轨，不返回 Matrix 信息；
  4. 默认（embedded）双轨：先 Console 管理员轨（Higress Console `/session/login`），失败再 Matrix Human 轨（Matrix 密码登录 → 用自己的 token 调 Controller `GET /api/v1/me` 得 `{ name, permissionLevel, accessibleTeams }` → 等级映射 `{1:3, 2:2, 3:1}`）。

- **200（三种）**——响应头：`content-type: application/json`、`cache-control: no-store, no-cache, must-revalidate, proxy-revalidate`、`Set-Cookie: at_dash_sess=…`（Console 轨额外转发 Higress Console 的 `_hi_sess` cookie）：

```json
// Console 管理员轨
{
  "success": true,
  "user": { "username": "admin", "level": 3 },
  "mode": "higress",
  "matrix": { "accessToken": "mock_tok_admin_0001", "userId": "@admin:agentteams.local", "deviceId": "MOCKDEVADMIN1", "homeserver": "http://agentteams-controller:6167" }
}
// 注：matrix 在 Matrix 自动登录失败时为 null；external 模式恒为 null。

// Matrix Human 轨
{
  "success": true,
  "user": { "username": "alice", "level": 2 },
  "mode": "matrix",
  "matrix": { "accessToken": "mock_tok_alice_0001", "userId": "@alice:agentteams.local", "deviceId": "MOCKDEVALICE1", "homeserver": "http://agentteams-controller:6167" }
}

// token 轨（无 matrix 字段）
{ "success": true, "user": { "username": "controller-admin", "level": 3 }, "mode": "controller-token" }
```

  `matrix.homeserver` 的解析顺序（`resolveMatrixHomeserver`）：已保存的后端配置 > `NEXT_PUBLIC_MATRIX_API_URL` > `AGENTTEAMS_MATRIX_URL` > `'http://agentteams-controller:6167'`。

- **错误体**（统一 `{ "success": false, "error": "…" }`，部分带 `retryable: true`）：

| 状态 | error | 触发 |
|---|---|---|
| 400 | `Username and password are required` | 缺用户名或密码（且不是 token 轨） |
| 401 | `Invalid username or password` | Matrix 返回 401/403；或 external 模式 Console 拒绝 |
| 401 | `Invalid Human identity` | `/api/v1/me` 返回 401/403，或 Human 记录缺 name / permissionLevel 不在 1..3 |
| 401 | `管理员账号验证失败（账号或密码不正确）` | 提供了 admin 账号对但 Console 校验失败 |
| 401 | `旧版 Controller 无法验证该 Matrix 账号的权限：请在「L1 账号管理员验证」中填写管理员账号与密码，或改用 Controller 管理员 token 登录，或升级 Controller 后重试` | 旧 Controller（无 `/me`）且无法判定等级 |
| 401 | `Controller 管理员 token 无效` | token 轨校验失败（`GET /api/v1/humans?limit=1` 非 2xx） |
| 502 | `Controller 无法验证用户身份，请确认已升级 Controller 并配置对应 Human` | 所有 Controller 候选地址都无法回答 `/me` |
| 502 | `Controller 不可达，无法验证用户身份：请检查 Controller 地址配置，或升级 Controller 后重试` | 旧 Controller 探测全部不可达 |
| 502 | `Login failed due to an internal server error` | 未捕获异常 |
| 503 | `认证服务暂时不可用（Matrix 登录超时/不可达），请稍后重试`（`retryable: true`） | Matrix 登录超时/网络错误/429/5xx，重试一次后仍失败 |
| 503 | `认证服务暂时不可用（Console 登录超时/不可达），请稍后重试`（`retryable: true`） | Console 瞬时失败且 Matrix 轨返回凭据错误 |
| 503 | `Higress Console 部署配置错误（管理员账号暂时无法登录，这不是账号或密码问题）：<detail>。请将环境变量 AGENTTEAMS_AI_GATEWAY_ADMIN_ALLOWED_HOSTS 设为包含该 Console 主机名（逗号分隔），或通过受保护的「后端配置」页面保存 Console 地址后重建 Dashboard 容器。` | Console 地址配置错误且 Matrix 轨也失败 |
| 503 | `Session store unavailable: <detail>` | 会话存储异常 |

  常量：`MATRIX_LOGIN_TIMEOUT_MS = 8_000`、`LOGIN_RETRY_DELAY_MS = 300`（瞬时失败重试 1 次）。

- **客户端处理**：`!res.ok || !data.success` → 显示 `data.error || 'Login failed'`；成功且 `data.matrix?.accessToken` 存在 → `useMatrixStore.setMatrixAuth(data.matrix)`（写入 `homeserver/accessToken/userId/deviceId`、`isLoggedIn = true`，聊天随即可用）；100 ms 后 `onLoginSuccess()`（重新走 2.3）。
- **状态副作用（mock）**：创建 Dashboard 会话（cookie → `{ user, level, credentialKind }`）；同时为该用户签发 Matrix token（与 1.1 同一套 token 表）。mock 建议账号表：`admin`（level 3，`mode: 'higress'`）、`alice`（level 2，`mode: 'matrix'`）、`observer`（level 1，`mode: 'matrix'`）；任意 `controllerToken === 'mock-controller-token'` → token 轨。

### 2.2 `POST /api/auth/logout`

- **调用方**：`Header` 用户菜单的退出（`src/components/dashboard/header.tsx:102`）；`client-auth-fetch.ts:110`（`/api/agentteams/*` 返回 401 时的清理步骤）。
- **请求**：无 body，`credentials: 'same-origin'`。
- **200**：`{ "success": true }`；响应头 `cache-control: no-store, no-cache, must-revalidate, proxy-revalidate`、`Set-Cookie: at_dash_sess=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`；若请求带了 `_hi_sess` 则再加 `Set-Cookie: _hi_sess=; Path=/; HttpOnly; Max-Age=0`。
- **无错误分支**（无会话也返回 200）。
- **状态副作用（mock）**：销毁服务端会话记录。注意：**不会**使 Matrix access token 失效（Matrix 侧登出由客户端 `useMatrixStore.logout()` 清本地状态完成，没有调用 homeserver 的 `/logout`）。

### 2.3 `GET /api/auth/session`

- **调用方**：
  - `src/app/page.tsx:74`（无状态模式引导）与 `:113`（有状态模式引导）；两者之前都先 `GET /api/agentteams/mode`
  - `useHigressConsoleAccess`（`src/hooks/use-higress-console-access.ts:10`；queryKey `['higress-console-session']`，`refetchInterval 30_000`，`retry: false`；`canManage = authenticated === true && level === 3`；文案「请先登录后再使用模型管理。」/「模型网关管理需要 L1 管理员权限。」）
  - `client-auth-fetch.ts:151`（401 后复核会话）
- **请求头**：cookie；无状态模式下由 fetch 补丁注入 `Authorization: Bearer …` 与 `x-agentteams-homeserver`。
- **200（有状态）**：

```json
// 未登录
{ "authenticated": false }

// 会话凭据为 SA（Console 管理员、旧 Controller 的 L1）
{ "authenticated": true, "username": "admin", "level": 3, "mode": "higress", "higressSession": true }

// 会话凭据为 controller-token（token 登录）：mode 报 'matrix'，higressSession 按实际 Console 会话计算
{ "authenticated": true, "username": "controller-admin", "level": 3, "mode": "matrix", "higressSession": false }

// 会话凭据为 matrix（每次请求都会用该 token 重查 Controller /api/v1/me）
{ "authenticated": true, "username": "alice", "level": 2, "mode": "matrix", "higressSession": false }
```

  注意：`mode` 只有 `'higress' | 'matrix'`（`credential.kind === 'sa' ? 'higress' : 'matrix'`），token 登录的会话在这里也报 `'matrix'`（`controller-token` 不是 `'sa'`）。`higressSession` 表示浏览器（或服务端绑定的）Higress Console 会话是否有效。

- **200（无状态，`DASHBOARD_STATELESS=1`）**：

```json
{ "authenticated": false, "reason": "no-credential" }
{ "authenticated": false, "reason": "unreachable", "detail": "…" }
{ "authenticated": false, "reason": "invalid", "detail": "…" }
{ "authenticated": true, "username": "alice", "level": 2, "teams": ["alpha"], "mode": "stateless" }
```

- **错误**：503 `{ "error": "Controller identity lookup failed" }`（matrix 凭据会话重查 `/me` 失败或非 2xx 且非 401/403）。`/me` 返回 401/403 → 200 `{ "authenticated": false }`。
- **客户端处理（`page.tsx`）**：`authenticated` → `setUserLevel(data.level ?? 1)`、`setSessionUser(data.username)`、进入主界面；无状态下 `reason === 'unreachable'` → 可重试的错误页，`'invalid'` → 登录页并显示原因；有状态未登录 → 检查 `/api/agentteams/setup/backends` 后显示登录页或后端配置页；URL `?reason=unauthorized&from=data401` 表示数据面 401 弹回。
- **状态副作用**：只读。

---

## 3. Dashboard 路由

### 3.1 `GET /api/dashboard/latest-versions`

- **调用方**：`useLatestVersions`（`src/hooks/use-latest-versions.ts:23`；queryKey `['dashboard-latest-versions']`，`refetchInterval 3_600_000`、`staleTime 1_800_000`、`retry 1`；失败文案「无法获取最新版本信息」）← 概览页「运行信息」卡片。
- **门禁**：无。**请求头/参数**：无。
- **200**（服务端从 GitHub REST 拉取并缓存 1 小时；查不到时对应项为 `null`）：

```json
{
  "agentteams": { "version": "1.4.1", "url": "https://github.com/agentscope-ai/AgentTeams/releases/tag/v1.4.1" },
  "dashboard": { "version": "1.4.1", "url": "https://github.com/agentteams-group/agentteams-dashboard/releases/tag/v1.4.1" },
  "repositories": {
    "agentteams": "https://github.com/agentscope-ai/AgentTeams",
    "dashboard": "https://github.com/agentteams-group/agentteams-dashboard"
  }
}
```

- **错误**：无显式错误分支（上游失败 → 字段为 `null`，仍 200）。
- **mock**：返回固定值即可；建议提供开关让 `agentteams`/`dashboard` 为 `null` 以验证「未知」展示。

### 3.2 `GET /api/dashboard/plugins`

- **调用方**：`PluginManager.discoverServerPlugins`（`src/lib/plugins/manager.ts:92`，`credentials: 'same-origin'`；非 2xx 或异常静默忽略）。
- **门禁**：Dashboard 会话 cookie（`getSessionFromRequest`）；无会话 → 401 `{ "error": "Unauthorized" }`。（只认 cookie 会话；无状态模式下此接口的可用性「未确定」。）
- **200**：

```json
{ "plugins": [ { "id": "hello-plugin", "manifestUrl": "/plugins/hello-plugin/plugin.json" } ] }
```

  `manifestUrl = ${NEXT_PUBLIC_BASE_PATH}/plugins/<id>/plugin.json`，是 `public/plugins/` 下的**静态文件**路径。客户端随后对每个 `manifestUrl` 执行 `installFromUrl(url, { persist: false })`（会 GET 该 manifest 及其入口脚本）。mock 若返回非空列表，必须同时提供这些静态文件；最简做法是返回 `{ "plugins": [] }`。

### 3.3 `POST /api/dashboard/plugins`

- **调用方**：`handleUploadPackage`（`src/components/dashboard/settings/plugins-tab.tsx:72`），`multipart/form-data` 字段 `file`（zip），`credentials: 'same-origin'`。
- **门禁**：会话；`session.level < 3` → 403。
- **200**：`{ "manifestUrl": "/plugins/hello-plugin/plugin.json" }`
- **错误**：

| 状态 | body |
|---|---|
| 401 | `{ "error": "Unauthorized" }` |
| 403 | `{ "error": "Forbidden: admin (L3) required" }` |
| 415 | `{ "error": "请使用 multipart/form-data 上传插件包" }` |
| 400 | `{ "error": "无法解析上传内容" }` / `{ "error": "缺少 file 字段" }` / `{ "error": "插件包是空文件" }` / `{ "error": "读取插件包失败" }` / `{ "error": "<PluginManifestError.message>" }` |
| 413 | `{ "error": "插件包超过大小限制（5MB）" }`（`MAX_ZIP_BYTES`） |
| 500 | `{ "error": "上传插件包失败" }` |

- **客户端处理**：失败 → toast `data?.error || 上传失败: HTTP ${status}`；成功但无 `manifestUrl` → 「服务端未返回 manifestUrl」；成功 → `installFromUrl(manifestUrl, { persist: false })`，toast `插件「${name}」上传并安装成功`。
- **状态副作用（mock）**：解包并登记插件，之后 3.2 列出它、`manifestUrl` 可被 GET。完整实现需要解析 zip；mock 建议只做门禁与错误分支，成功路径是否实现由 mock 实现者按验收范围决定（聊天验收不依赖它）。

### 3.4 `DELETE /api/dashboard/plugins/[id]`

- **调用方**：`PluginManager.uninstall`（`src/lib/plugins/manager.ts:332`），仅当插件记录的 `manifestUrl` 匹配 `/\/plugins\/([^/]+)\/plugin\.json$/`；`credentials: 'same-origin'`；非 2xx 只 `console.warn`。
- **门禁**：会话 + level ≥ 3（401 / 403 同 3.3）。
- **200**：`{ "ok": true }`。**错误**：400 `{ "error": "<PluginManifestError.message>" }`；500 `{ "error": "删除插件失败" }`。
- **状态副作用**：删除该插件包。

### 3.5 `GET /api/dashboard/runtime`

- **调用方**：`useDashboardRuntime`（`src/hooks/use-dashboard-runtime.ts:15`；queryKey `['dashboard-runtime']`，`refetchInterval 60_000`，`retry 1`；失败文案「无法获取 Dashboard 运行信息」）。
- **门禁**：无。
- **200**：

```json
{
  "repository": "https://github.com/agentteams-group/agentteams-dashboard",
  "version": "1.4.1",
  "uptimeSeconds": 3721,
  "startedAt": "2026-11-30T02:00:00.000Z"
}
```

  `version` 取自 `package.json`；`uptimeSeconds = floor((now - startedAt) / 1000)`。mock 应按自身启动时间实时计算。

### 3.6 `GET /api/dashboard/theme`

- **调用方**：`fetchEnterpriseConfig`（`src/components/theme/theme-provider.tsx:63`，`credentials: 'same-origin'`）；404 或任何非 2xx / 异常 → 当作「没有企业主题」。
- **门禁**：无。
- **404**：`{ "error": "no theme configuration" }`（既无配置文件也无 `AGENTTEAMS_DEFAULT_THEME` / `AGENTTEAMS_THEME_LOCKED` 环境变量）——**这是默认部署的常态响应**，mock 默认返回它。
- **200**：

```json
{
  "themes": [
    {
      "id": "brand",
      "name": "Brand",
      "nameZh": "品牌主题",
      "base": "light",
      "enterprise": true,
      "variables": { "--primary": "#c0392b" },
      "radius": 0.5
    }
  ],
  "defaultTheme": "brand",
  "locked": false,
  "warnings": ["…"]
}
```

  `warnings` 仅在有主题校验失败时出现；无配置文件但有环境变量时返回 `{ "themes": [], "defaultTheme": "<env>" | null, "locked": <bool> }`。
- **500**：`{ "error": "theme.config.json is not valid JSON" }`。
- **`ThemeDefinition` 字段**（`src/lib/theme/types.ts`）：`id`、`name`、`nameZh?`、`base: 'light' | 'dark'`、`builtin?`、`variables?: Record<'--xxx', string>`、`radius?`（rem）、`fontSize?`（px）、`spacing?`（rem）、`enterprise?`、`fontFamily?: 'geist' | 'system' | 'serif' | 'mono'`、`animationSpeed?: 'none' | 'slow' | 'normal' | 'fast'`、`backgroundType?: 'solid' | 'gradient' | 'mesh' | 'noise' | 'particles'`、`gradientColors?: string[]`、`gradientDirection?`、`surfaceTransparency?`、`backdropBlur?`、`noiseOpacity?`、`particleDensity?`、`bodyClass?`。客户端对每个主题再跑一次 `normalizeThemeDefinition(t, { allowEnterprise: true })`，不合法的被丢弃。主题选择持久化在 localStorage `agentteams-theme`。

---

## 4. Higress 路由

### 4.0 通用

- **客户端**：`src/lib/higress-api.ts` 的 `request()`：`fetch(apiUrl(path), { headers: { 'Content-Type': 'application/json' }, … })`，非 2xx 抛 `Error(data.error || 'Higress API error: ${status}')`。Hook 在 `src/hooks/use-agentteams-models.ts`：`useModels`（provider 列表）与 `useAiRoutes`（路由列表）`refetchInterval 30000`、`retry 1`；增删改 mutation 成功后 invalidate 对应列表。UI：模型管理页（provider 表单 / AI 路由表单）以及首次引导 `configureManagerModel`（`src/lib/configure-manager-model.ts`）。
- **门禁**（`requireHigressConsoleAccess`，`src/app/api/higress/access.ts`）：

| 模式 | 条件 | 失败响应 |
|---|---|---|
| external（`AGENTTEAMS_HIGRESS_ADAPTER_MODE === 'external'`） | 需有效 Higress Console 会话（`_hi_sess`） | 401 `{ "error": "A valid Higress Console session is required" }` |
| stateless | 身份 level = 3 | 403 `{ "error": "Controller administrator access is required" }` |
| stateful（默认） | 有 Dashboard 会话 | 401 `{ "error": "Login required" }` |
| stateful | 会话 level = 3 | 403 `{ "error": "Controller administrator access is required" }` |

  注意门禁失败体是 `{ error }`（没有 `success` 字段），其余错误体是 `{ "success": false, "error": "…" }`。

- **错误体**：
  - 校验失败 → 400 `{ "success": false, "error": "<第一条校验消息>" }`
  - 上游非 2xx → 状态码同上游，`{ "success": false, "error": "<body.message || body.error || 文本 body || 'Higress Console returned HTTP N'>" }`
  - 异常 → 503（`HigressConsoleConfigurationError`）或 502，`{ "success": false, "error": "<err.message || fallback>" }`；fallback 依次为 `Failed to list providers` / `Failed to create provider` / `Failed to update provider` / `Failed to delete provider` / `Failed to list routes` / `Failed to create route` / `Failed to update route` / `Failed to delete route`
- **上游**：路由经 `callControllerGateway(request, '/v1/ai/providers' | '/v1/ai/routes' …)`（`src/app/api/higress/controller-helper.ts`）转发；上游响应可能带 `{ data }` 包装（`unwrapData`），也可能是空 body（此时创建接口回显请求体）。mock 直接持有内存态即可，不需要模拟上游包装。

### 4.1 `GET /api/higress/ai-providers`

- **调用方**：`higressApi.listProviders` ← `useModels`。
- **200**：

```json
{
  "providers": [
    {
      "name": "onboarding-manager",
      "type": "openai",
      "protocol": "openai/v1",
      "tokenCount": 1,
      "tokenFailoverConfig": { "enabled": false, "failureThreshold": 3, "successThreshold": 1, "healthCheckInterval": 5000, "healthCheckModel": "gpt-4o-mini" },
      "rawConfigs": { "openaiCustomUrl": "https://llm.example.com/v1" }
    }
  ]
}
```

  **脱敏规则（`maskProvider`）**：响应里**永远没有** `tokens`，`rawConfigs.apiTokens` 也被移除，改为 `tokenCount`（凭据条数）。mock 必须保存 token 但不回传。

### 4.2 `POST /api/higress/ai-providers`

- **调用方**：`higressApi.createProvider` ← `useCreateModel` / `configureManagerModel`。
- **Body**（`CreateLlmProviderRequest`；`serializeProviderForm` 生成）：

```json
{
  "name": "my-openai",
  "type": "openai",
  "protocol": "openai/v1",
  "tokens": ["sk-xxxx"],
  "tokenFailoverConfig": { "enabled": true, "failureThreshold": 3, "successThreshold": 1, "healthCheckInterval": 5000, "healthCheckModel": "gpt-4o-mini" },
  "rawConfigs": { "openaiCustomUrl": "https://llm.example.com/v1", "pathPrefix": "/api/v3", "modelMapping": { "gpt-4o": "my-gpt4o" } }
}
```

  `rawConfigs.pathPrefix` 仅在 ≠ `/v1` 时发送；`openaiCustomUrl` 主要用于 `PROVIDERS_NEED_BASE_URL = { openai, ollama, vllm, openrouter }`。
- **校验消息**（`validateProviderPayload`，400）：`请求体必须是 JSON 对象`、`name 不能为空`、`type 不能为空`、`type 必须是非空字符串`、`protocol 必须是 openai/v1 或 original`、`tokens 必须是非空字符串数组`、`至少需要一个凭据`、`tokenFailoverConfig 配置无效`、`tokenFailoverConfig.<field> 必须是正整数`、`tokenFailoverConfig.healthCheckModel 不能为空`、`rawConfigs 必须是 JSON 对象`。
- **201**：脱敏后的 provider（同 4.1 单项）。
- **状态副作用**：新增 provider；重名时的上游行为（409 与否）「未确定」，mock 建议 409 `{ "success": false, "error": "provider already exists" }`。

### 4.3 `PUT /api/higress/ai-providers/[name]`

- **调用方**：`higressApi.updateProvider(name, data)` ← `useUpdateModel`。
- **Body**（`UpdateLlmProviderRequest`，字段全可选；服务端合并路径里的 `name` 后以「更新模式」校验 `validateProviderPayload(provider, true)`）：`{ "type": "openai", "protocol": "openai/v1", "tokens": ["sk-new"], "rawConfigs": { … } }`。不带 `tokens` 表示保留原凭据。
- **200**：脱敏后的 provider。**错误**：400 校验；上游 404 等原样包成 `{ success: false, error }`。
- **状态副作用**：合并更新；`tokens` 出现时整体替换凭据并更新 `tokenCount`。

### 4.4 `DELETE /api/higress/ai-providers/[name]`

- **调用方**：`higressApi.deleteProvider` ← `useDeleteModel`。
- **200**：`{ "success": true }`。
- **状态副作用**：删除 provider。被 AI 路由引用时的上游行为「未确定」。

### 4.5 `GET /api/higress/ai-routes`

- **调用方**：`higressApi.listRoutes` ← `useAiRoutes`。
- **200**：

```json
{
  "routes": [
    {
      "name": "onboarding-manager",
      "domains": [],
      "pathPredicate": { "matchType": "PRE", "matchValue": "/v1" },
      "upstreams": [ { "provider": "onboarding-manager", "weight": 100, "modelMapping": {} } ],
      "modelPredicates": [ { "matchType": "EQUAL", "matchValue": "gpt-4o" } ],
      "authConfig": { "enabled": true, "allowedCredentialTypes": ["key-auth"], "allowedConsumers": ["manager"] },
      "fallbackConfig": { "enabled": false }
    }
  ],
  "fallbackConfigWritable": true
}
```

  `fallbackConfigWritable` = 上游 body 的 `fallbackConfigWritable === true`。客户端读路由时把 `modelPredicates[].matchType` 的 `'EQUAL'` 映射回 UI 的 `'EXACT'`（`restoreMatchTypeFromApi`）。

### 4.6 `POST /api/higress/ai-routes`

- **调用方**：`higressApi.createRoute` ← `useCreateAiRoute` / `configureManagerModel`。
- **Body**（`serializeRouteForm`）：

```json
{
  "name": "my-route",
  "domains": [],
  "pathPredicate": { "matchType": "PRE", "matchValue": "/v1" },
  "upstreams": [ { "provider": "my-openai", "weight": 100 } ],
  "modelPredicates": [ { "matchType": "EQUAL", "matchValue": "gpt-4o" } ],
  "authConfig": { "enabled": true, "allowedCredentialTypes": ["key-auth"], "allowedConsumers": ["manager"] },
  "fallbackConfig": { "enabled": true, "maxRetries": 1, "retryOn": ["5xx"], "retryStatusCodes": [429], "fallbacks": [ { "provider": "backup" } ] }
}
```

  `fallbackConfig.fallbacks[]` 的元素结构「未确定」（服务端只校验「对象数组」）。
- **校验消息**（`validateAiRoutePayload`，400）：`name 不能为空`、`pathPredicate 必须是对象`、`pathPredicate 必须使用 PRE 前缀匹配`、`modelPredicates 配置无效（仅支持 EQUAL/PRE）`、`至少需要一个上游`、`上游配置无效`（`weight` 须为 0..100 的整数）、`上游模型映射必须是对象`、`多个上游的权重总和必须为 100`、`authConfig 配置无效`、`启用路由认证时至少需要一种凭据类型`、`fallbackConfig 必须是 JSON 对象`、`fallbackConfig.enabled 必须是布尔值`、`fallbackConfig.maxRetries 必须是非负整数`、`fallbackConfig.retryOn 必须是字符串数组`、`fallbackConfig.retryStatusCodes 必须是整数数组`、`fallbackConfig.fallbacks 必须是对象数组`。
- **201**：路由对象。

### 4.7 `PUT /api/higress/ai-routes/[name]`

- **调用方**：`higressApi.updateRoute(name, data)` ← `useUpdateAiRoute`。
- **Body**：同 4.6（`validateAiRoutePayload(body, true)`，更新模式）。**200**：路由对象。

### 4.8 `DELETE /api/higress/ai-routes/[name]`

- **调用方**：`higressApi.deleteRoute` ← `useDeleteAiRoute`。**200**：`{ "success": true }`。

### 4.9 引导流程对这些路由的调用序列（`configureManagerModel`）

provider 名与路由名均为 `onboarding-${managerName}`；provider `type: 'openai'`、`protocol: 'openai/v1'`；路由 `pathPredicate { matchType: 'PRE', matchValue: '/v1' }`、`authConfig { enabled: true, allowedCredentialTypes: ['key-auth'], allowedConsumers: [..., 'manager'] }`。调用序列（`configure-manager-model.ts:14-30`）：先并发 `GET ai-providers` + `GET ai-routes`；列表里已有同名 provider → `PUT ai-providers/{name}`，否则 `POST ai-providers`（`{ ...provider, name, type: 'openai', tokens: [apiKey] }`）；已有同名路由 → `PUT ai-routes/{name}`，否则 `POST ai-routes`。之后调用的 `updateManagerModel`、`bindConsumer`、`POST /api/agentteams/managers/{m}/gateway-probe`（每 3 s 轮询，最长 90 s）属于其它文档范围。

---

## 5. Self-update / Dashboard-build

### 5.1 `POST /api/self-update`

- **调用方**：`useUpdateCheck.updateContainer`（`src/hooks/use-update-check.ts:177`）——**裸 `fetch('/api/self-update', { method: 'POST' })`，无尾斜杠、无 base path、无 body、无客户端超时**。UI：设置 → 更新 → 热更新。
- **门禁**：`getSessionFromRequest`；无会话或 `level < 3` → 403 `{ "error": "仅管理员（L1）可触发热更新" }`（注意是 403 不是 401）。
- **200**：`{ "ok": true, "version": "1.4.2", "buildId": "abc123" }`；真实服务端在 `RESTART_DELAY_MS = 800` ms 后自杀重启。
- **错误**：

| 状态 | body |
|---|---|
| 502 | `{ "error": "无法获取最新 Release（HTTP <n>）" }` / `{ "error": "无法连接 GitHub，请检查网络后重试" }` / `{ "error": "<热更新异常 message>" }` |
| 404 | `{ "error": "最新 Release 未附带热更新包（dashboard-hotfix-*.tar.gz），请走镜像部署" }` |
| 409 | `{ "error": "已是最新版本（<current>），无需热更新" }` / `{ "error": "热更新进行中，请勿重复触发" }` |

- **客户端后续**：非 2xx → `phase: 'error'`，文案 `body.error` 或 `更新触发失败（${status}）`；fetch 异常 → 「更新触发失败，请稍后重试」。成功 → 每 `UPDATE_POLL_INTERVAL_MS = 2_000` ms 轮询 5.2，直到 `version` 非空、不是 `'unknown'` 且 ≠ 基线版本 → 整页刷新；超过 `UPDATE_TIMEOUT_MS = 5 * 60_000` → 「更新超时：容器仍在旧版本运行，请检查容器状态后重试」。
- **mock 建议**：默认返回 409「已是最新版本」；通过控制端点切换为成功，并在 N 秒后让 5.2 的 `version` 变化。

### 5.2 `GET /api/dashboard-build`

- **调用方**：`useUpdateCheck.check`（`use-update-check.ts:88`，与 GitHub Release 查询并发）与更新轮询（`:197`）——**裸 `fetch('/api/dashboard-build')`**。
- **门禁**：无。
- **200**（响应头 `Cache-Control: no-store`）：

```json
{ "buildId": "a1b2c3d", "builtAt": "2026-11-28T08:00:00.000Z", "version": "1.4.1" }
```

  `builtAt` 可为 `null`；`version = NEXT_PUBLIC_APP_VERSION || '0.0.0'`。
- **客户端判定**：`serverVersion !== '' && serverVersion !== PAGE_VERSION` → `update-available`；`serverVersion === ''` 时退回比较 `buildId`；两边 buildId 都是 `'unknown'` → `uptodate`；请求失败 → 「无法获取服务器构建版本，请稍后重试」。Vue 端的 `PAGE_VERSION` 来源由移植方决定；mock 的 `version` 应与之相同，否则会一直提示有更新。


---

## 6. Matrix 同步协议（客户端实际用法）

本节只描述**这个客户端真正用到的**那部分 Matrix Client-Server 协议。客户端没有 Matrix SDK，全部逻辑是手写的：`src/hooks/use-global-matrix-sync.ts`（唯一的同步循环）、`src/hooks/use-matrix.ts`（查询、合并、格式化）、`src/lib/matrix-sync-buffer.ts`（缓冲与健康诊断）、`src/lib/matrix-api.ts`（fetch 封装）。

### 6.1 同步循环的生命周期

- **唯一入口**：`useGlobalMatrixSync()`，挂在 `src/components/dashboard/agent-teams-dashboard.tsx:138`（Dashboard 根组件，不随聊天页/房间切换重建）。
- **启动条件**：`useEffect` 依赖 `[homeserver, accessToken, isLoggedIn, userId, queryClient]`；`!isLoggedIn || !homeserver || !accessToken` 时不启动。
- **启动动作**（同一 effect 内）：
  1. `void loadHistorical()`：`GET /joined-rooms` → 取 `joined_rooms.slice(0, 10)` → 每个房间并发 `GET /messages?dir=b&limit=30` → 只做 workflow 任务与 HITL 待办的采集（不写消息缓存）→ 再对**全部** `joined_rooms` 做房间名/成员数补采（`GET /state`，并发 `NAME_PROBE_CONCURRENCY = 6`，每会话每房间一次，已有 `roomName` 且 `memberCount` 的跳过）。全部错误静默。
  2. `setTimeout(poll, 500)`：500 ms 后发第一次 `/sync`。
- **循环体**：`poll()` 成功或失败后都用 `setTimeout(poll, retryDelay)` 自我续约（成功后 `retryDelay = 1000`，所以两次长轮询之间固定间隔 1 s）。同一时刻最多一个在途 `/sync`（闭包变量 `busy`）。
- **停止**：effect 清理函数 `cancelled = true; clearTimeout(timeoutId); useHitlInboxStore.getState().clearConfirmations()`。在途的 `/sync` **不会被中止**（没有 AbortSignal），只是返回后被 `if (cancelled || isStale()) return` 丢弃。`isStale()` = `useMatrixStore.getState().syncGeneration !== generation`（`logout()` 会递增 `syncGeneration`）。
- **重启即全量**：`syncToken` 是 effect 闭包里的局部变量（`let syncToken: string | undefined`），**从不持久化**（`matrix-store` 里虽有 `syncToken` 字段和 `setSyncToken`，但全仓库无调用）。因此下列情况都会从「无 `since` 的全量初始 sync」重新开始：整页刷新、重新登录、换账号、token 变化、根组件重挂载。
- **切换房间不影响循环**：`since` 贯穿整个会话，不因房间切换重置。

### 6.2 请求

```
GET /api/matrix/sync/?homeserver=<enc>&timeout=25000[&since=<next_batch>][&filter=<enc JSON>]
Authorization: Bearer <access_token>
```

- `timeout` 固定 `25000`（`use-global-matrix-sync.ts:347`）。首次请求也带 `timeout=25000` 且无 `since`——mock 对无 `since` 的请求必须**立即返回**全量快照，不要长挂。
- `since`：上一次成功响应的 `next_batch`，原样回传（不透明字符串）。
- `filter`（URL 编码后的 JSON，内联过滤器，不是 filter id）：

```json
{
  "presence": { "types": [] },
  "account_data": { "types": ["m.fully_read"] },
  "room": {
    "ephemeral": { "types": ["m.typing", "m.receipt"] },
    "timeline": { "lazy_load_members": true },
    "state": { "lazy_load_members": true }
  }
}
```

  过滤器**没有** `timeline.limit`，也没有 `types` 限制——timeline 里会有任意类型事件（消息、成员、房间名、redaction、自定义状态事件）。
- homeserver 以 `errcode === 'M_UNKNOWN'` 拒绝该请求时，客户端置 `filterRejected = true`，此后**永久不带 `filter`**（直到循环重启），见 7.1。mock 要能接受带/不带 filter 两种请求，结果可以相同。

### 6.3 响应

#### 6.3.1 初始 sync（无 `since`）完整示例

```json
{
  "next_batch": "s120",
  "rooms": {
    "join": {
      "!alpha-team:agentteams.local": {
        "summary": { "m.joined_member_count": 7, "m.invited_member_count": 0 },
        "state": {
          "events": [
            { "type": "m.room.create", "state_key": "", "event_id": "$alpha_create", "sender": "@manager:agentteams.local", "origin_server_ts": 1764460000000, "content": { "room_version": "10" } },
            { "type": "m.room.name", "state_key": "", "event_id": "$alpha_name", "sender": "@manager:agentteams.local", "origin_server_ts": 1764460000100, "content": { "name": "alpha 团队房间" } },
            { "type": "m.room.member", "state_key": "@admin:agentteams.local", "event_id": "$alpha_m_admin", "sender": "@manager:agentteams.local", "origin_server_ts": 1764460000200, "content": { "membership": "join", "displayname": "Admin" } },
            { "type": "m.room.member", "state_key": "@coder:agentteams.local", "event_id": "$alpha_m_coder", "sender": "@coder:agentteams.local", "origin_server_ts": 1764460000300, "content": { "membership": "join", "displayname": "coder" } }
          ]
        },
        "timeline": {
          "events": [
            {
              "type": "m.room.message",
              "event_id": "$alpha_0007",
              "sender": "@coder:agentteams.local",
              "origin_server_ts": 1764489600000,
              "content": { "msgtype": "m.text", "body": "登录页已修复，见 PR #12" }
            },
            {
              "type": "m.room.message",
              "event_id": "$alpha_0008",
              "sender": "@reviewer:agentteams.local",
              "origin_server_ts": 1764489660000,
              "content": {
                "msgtype": "m.text",
                "body": "LGTM",
                "m.relates_to": { "rel_type": "m.thread", "event_id": "$alpha_0007" }
              }
            }
          ],
          "limited": true,
          "prev_batch": "t98"
        },
        "ephemeral": {
          "events": [
            { "type": "m.typing", "content": { "user_ids": [] } },
            {
              "type": "m.receipt",
              "content": {
                "$alpha_0007": { "m.read": { "@alice:agentteams.local": { "ts": 1764489630000 } } }
              }
            }
          ]
        },
        "account_data": { "events": [ { "type": "m.fully_read", "content": { "event_id": "$alpha_0006" } } ] },
        "unread_notifications": { "notification_count": 2, "highlight_count": 0 }
      }
    },
    "invite": {
      "!beta-team:agentteams.local": {
        "invite_state": {
          "events": [
            { "type": "m.room.name", "state_key": "", "sender": "@manager:agentteams.local", "content": { "name": "beta 团队房间" } },
            { "type": "m.room.member", "state_key": "@admin:agentteams.local", "sender": "@manager:agentteams.local", "origin_server_ts": 1764489000000, "content": { "membership": "invite" } }
          ]
        }
      }
    },
    "leave": {}
  }
}
```

上例是节选，只为展示形状：按 8.5 的种子，`!alpha-team` 的 `state.events` 应含全部 7 名成员的 `m.room.member`，`timeline.events` 应含该房间全部 9 个种子事件（不足 20 条，`limited: false`、可不带 `prev_batch`），`rooms.join` 里还应有 admin 已加入的其余 6 个房间；`next_batch` 与时间戳为示意值。

#### 6.3.2 增量 sync（带 `since`）示例

```json
// (a) 超时内无任何变化：只有 next_batch（rooms 可缺省）
{ "next_batch": "s120" }

// (b) 某房间来了一条新消息
{
  "next_batch": "s121",
  "rooms": {
    "join": {
      "!coder:agentteams.local": {
        "timeline": {
          "events": [
            { "type": "m.room.message", "event_id": "$coder_0031", "sender": "@coder:agentteams.local", "origin_server_ts": 1764489700000, "content": { "msgtype": "m.text", "body": "处理中..." } }
          ]
        },
        "unread_notifications": { "notification_count": 1, "highlight_count": 0 }
      }
    }
  }
}

// (c) 只有临时事件（对方正在输入 / 对方已读）
{
  "next_batch": "s122",
  "rooms": { "join": { "!coder:agentteams.local": { "ephemeral": { "events": [
    { "type": "m.typing", "content": { "user_ids": ["@coder:agentteams.local"] } },
    { "type": "m.receipt", "content": { "$coder_0030": { "m.read": { "@coder:agentteams.local": { "ts": 1764489701000 } } } } }
  ] } } } }
}

// (d) 被移出房间 / 自己离开 / 拒绝邀请
{ "next_batch": "s123", "rooms": { "leave": { "!beta-team:agentteams.local": {} } } }
```

#### 6.3.3 客户端读取的字段（其余一律忽略）

| 路径 | 读取方式与用途 |
|---|---|
| `next_batch` | 必填。存入闭包 `syncToken`，作为下次 `since`。 |
| `rooms.join` | `Object.entries` 遍历；每个 roomId：首次见到（`seenJoinedRooms` 无此 id）→ `resourcesChanged = true`。 |
| `rooms.join[rid].state.events[]` 与 `timeline.events[]`（合并看） | 存在 `type === 'm.room.member' && state_key === <自己>` → invalidate `['matrix-state', rid]`；存在 `type === 'room.meta'` → `resourcesChanged = true`。 |
| `rooms.join[rid].state.events[]`（**只看 state，不看 timeline**） | 第一个 `type === 'm.room.name'` 且 `content.name` trim 后非空 → `roomMeta.roomName`。 |
| `rooms.join[rid].timeline.events[]` | (1) `origin_server_ts` 最大的那条（**任意类型**）→ `lastMessageTs` + `extractMessagePreview` → `lastMessagePreview`；(2) `m.room.message` 且带 `content['agentteams.workflow']`（任意非数组对象）→ 任务面板 upsert（按 `event_id` 去重）；(3) `ingestHitlTimelineEvents` → 确认/干预待办的登记与消解；(4) 该房间已有 `['matrix-messages', rid]` 缓存 → `mergeTimelineEvents`，否则 `bufferSyncEvents`；(5) 任一事件 `m.relates_to.rel_type === 'm.thread'` → invalidate `['matrix-thread', rid]`。 |
| `rooms.join[rid].ephemeral.events[]` | `m.typing`：`content.user_ids`（**全量替换**该房间的输入中列表）；`m.receipt`：`content[eventId]['m.read'][userId].ts`（按 userId 合并，`ts` 缺省取 `Date.now()`）。 |
| `rooms.join[rid].summary['m.joined_member_count']` | `Number(...) > 0` → `roomMeta.memberCount`（`> 2` 视为群聊）。 |
| `rooms.join[rid].unread_notifications` | 对象存在时 `notification_count → unreadCount`、`highlight_count → unreadHighlightCount`（受 `UNREAD_GRACE_MS` 影响，见 6.6）。 |
| `rooms.invite[rid].invite_state.events[]` | 第一个带 `sender` 的事件 → 邀请人；`m.room.name` 的 `content.name` → 房间名；所有事件 `origin_server_ts` 的最大值 → `originTs`。**没有任何带 `sender` 的事件 → 该邀请被跳过**。 |
| `rooms.leave` | 只用 **key**（roomId）：`Object.keys(...).length > 0` → `resourcesChanged = true`；逐个 `seenJoinedRooms.delete`、invalidate `['matrix-state', rid]`、从邀请收件箱移除。value 不读。 |

`resourcesChanged === true` 时：invalidate `['chat-room-access']`（→ 重拉 1.4 `/joined-rooms`）以及 `['agentteams-teams']`、`['agentteams-workers']`、`['agentteams-humans']`（→ 重拉 Controller 资源列表，属其它文档范围）。**初始 sync 中每个房间都是「首次见到」，所以初始 sync 之后必然触发这一轮重拉。**

**明确不读的字段**：`timeline.limited`、`timeline.prev_batch`、`rooms.join[rid].account_data`、顶层 `account_data` / `presence` / `to_device` / `device_lists`、事件上的 `unsigned`（含 `transaction_id`、`m.relations` 聚合、`age`）、`rooms.leave[rid]` 的内容、`rooms.knock`。读标记不从 sync 取，而是走 1.9。

#### 6.3.4 由「不读 `limited` / `prev_batch`」推出的硬约束

客户端对增量 sync 的 timeline **不做 gap 补洞**：对已打开（有缓存）的房间，收到什么就合并什么；对未打开的房间只缓冲。所以：

- **mock 的增量 sync 必须返回 `since` 之后该用户可见的全部 timeline 事件，不得截断**（不要模拟 `limited: true` 的缺口，除非专门测试「丢消息」故障）。断线重连后的第一个增量响应同理——断线期间产生的所有事件要一次给全。
- 初始 sync 可以只给每个房间最近 N 条（mock 建议 20 条，带 `limited: true` + `prev_batch`，客户端忽略这两个字段）；房间历史由 1.8 `/messages` 提供，与 sync 无缝衔接靠 `event_id` 去重。
- 真实 homeserver 在长时间断线后会返回 `limited: true` 的缺口，此时已打开房间会缺消息直到重拉 `/messages`（源码现状，非 mock 需要修复的问题）。

### 6.4 客户端理解的事件类型与 content 字段

#### 6.4.1 事件信封

客户端用到的事件字段：`event_id`、`type`、`sender`、`origin_server_ts`（number，毫秒）、`content`、`state_key`（状态事件）、`redacts`（**顶层**，redaction 事件）、`room_id`（只有搜索结果需要）。mock 生成的所有 timeline 事件必须带前 5 个字段；`origin_server_ts` 不是 number 的事件不会进入缓冲、也不参与排序。

#### 6.4.2 事件类型

| type | 出现位置 | 客户端行为 |
|---|---|---|
| `m.room.message` | sync timeline、`/messages`、`/relations`、搜索 | 唯一会被渲染成气泡的类型。content 为空（无 `msgtype`、无 `body`、无 `m.relates_to`）视为已删除，不渲染。 |
| `m.room.redaction` | `/messages`（sync timeline 里出现也无害） | 只在 `formatMatrixEvents` 里读顶层 `redacts`，把目标事件从列表剔除。**sync 路径不处理**（见 1.12）。 |
| `m.room.member` | sync state/timeline、`/state`、`/members`、invite_state | 成员列表、成员数、自己 membership 变化的失效触发、邀请人。 |
| `m.room.name` | sync `state.events`、`/state`、invite_state | 房间显示名。 |
| `m.room.topic`、`m.room.create` 等 | `/state` | 不读（可带可不带）。 |
| `m.typing` | sync ephemeral | 输入中提示（过滤掉自己；本地 15000 ms 过期，每 5000 ms 清理一次）。 |
| `m.receipt` | sync ephemeral | 「已读 ✓✓」：任一**其他**用户的回执 `ts >= 我这条消息的 timestamp` 即视为已读（`isMessageReadByOthers`，比较的是时间戳而不是事件顺序）。 |
| `m.fully_read` | 只经 1.9 / 1.10 | 未读分隔线位置。 |
| `room.meta` | sync state/timeline | 只作为「资源变了」的信号触发 Controller 列表重拉；content 不读。产生方「未确定」。 |
| `com.agentteams.release` / `com.agentteams.space` / `com.agentteams.loop.definition` | `/state`（经 1.15 写入） | 放行/空间/循环功能读取，属其它文档。 |

客户端**没有**实现：E2EE（`m.room.encrypted`）、reactions（`m.reaction`）、presence、push、缩略图、建房、邀请他人（`src/lib/matrix-capabilities.ts`：threads 支持；reactions / encryption / push 不支持；search 取决于服务端）。

#### 6.4.3 `m.room.message` 的 content 键

标准键：

| 键 | 说明 |
|---|---|
| `msgtype` | `m.text`、`m.notice`、`m.emote`、`m.image`、`m.file`、`m.video`、`m.audio`。缺省按 `m.text` 渲染。 |
| `body` | 字符串；也容忍数组（逐项 join `\n`）、对象（取 `.text`，否则 JSON 化）、数字/布尔。 |
| `format` / `formatted_body` | 有 `formatted_body` 时走 HTML 渲染分支（经 sanitize），否则 `body` 按 Markdown 渲染（`remarkGfm` + `remarkMath` + `rehypeKatex`；```` ```mermaid ```` 围栏走 `MermaidRenderer`）。**要触发 Markdown/公式/Mermaid 渲染器的种子消息不要带 `formatted_body`。** |
| `url` | `mxc://server/mediaId`，媒体消息必填。 |
| `info` | `{ mimetype?, size?, w?, h? }`。 |
| `m.relates_to` | `{ rel_type: 'm.replace', event_id }`（编辑/流式修订）；`{ rel_type: 'm.thread', event_id }`（话题回复）；`{ 'm.in_reply_to': { event_id } }`（行内回复）；`{ rel_type: 'm.reference', event_id }`（对确认卡的答复）。 |
| `m.new_content` | 编辑的新内容；渲染时 `content = { ...content, ...m.new_content }`（**完整内容，不是增量**；外层的自定义键仍然保留，被 `m.new_content` 同名键覆盖）。 |
| `m.mentions` | `{ user_ids: [...] }`。 |

AgentTeams 自定义键（渲染分派按 `src/lib/a2ui/normalize.ts` 的优先级，**先命中先返回**）：

| 优先级 | 触发条件 | 渲染结果 |
|---|---|---|
| 1 | `content['agentteams.workflow']` 是非数组对象：`{ title?, name?, status?, runId?, run_id?, subagents?: WorkflowItem[], steps?: WorkflowItem[] }`；`WorkflowItem = { id?, name?, title?, status?, assignedTo?, dependsOn?: string[], summary?, deliverableCount?, resultPath? }` | 工作流卡片；同时进任务面板 |
| 2 | `content['org.agentteams.run']` = `{ version: '1', run_id, step_id?, blocks: [...] }` | 结构化块：`text` / `thinking` / `tool_call` / `confirmation`（带 `question`/`options`/`questions` 时即干预卡）/ `error` / `review.report`（字段见 8.4 的种子示例） |
| 3 | 正文含 A2UI 标记：`<!--a2ui:{...}-->` 或 ```` ```a2ui\n[…]\n``` ```` | A2UI v0.9 surface（catalog `agentteams-chat`）；解析失败文案「交互消息解析失败，已降级为文本」 |
| 3b | 非自己发送，正文含 ```` ```team-admin\n{ confirmation_id, question, options[≥1] }\n``` ```` | 干预卡（`tool_name` 强制为 `select_team_admin`） |
| 4 | 正文同时匹配 `/Waiting for approval\s*\/\s*等待审批/i` 与 `/Type\s+\/approve\s+to approve, or send any message to deny\./i` | Tool Guard 确认卡（答复 `/approve` / `拒绝`） |
| 5 | 非自己发送，正文 trim 后**整体等于** `已取消` / `处理异常` / `已处理` | 运行结束提示（`任务已取消` / `任务异常` / `已处理（无回复）`） |
| 6 | 正文内嵌 agentscope Message repr（copaw；解析在 `src/lib/a2ui/agent-repr.ts`，四种形态的逐字样例见 8.4.2） | text / thinking / tool_call |
| 7 | 发送者 runtime ≠ `copaw` 且正文匹配 `/^Thinking:\s*\n+/` | 思考块 |
| 8 | `content['com.agentteams.long_message']` = `{ version, url: 'mxc://…', filename, mimetype }`（三者均为字符串） | 正文照常解析，末尾追加「全文附件」卡；正文尾部形如 `<…已按安全长度截断…>` / `<…truncated…>` 的脚注被剥除 |
| 9 | 正文匹配 `/🔧\s*\*\*([^*\n]+)\*\*\s*\n```[^\n]*\n([\s\S]*?)\n```/g` | Hermes 工具调用卡 |
| 10 | `msgtype === 'm.notice'` 且非自己发送，正文匹配 `/\b(tool\|calling\|invoking)\b/i` | 低置信度工具调用卡 |
| 11 | `msgtype === 'm.notice'` 且非自己发送，正文非空且不匹配 `/^处理中[.。…]*$/` | 思考块 |
| 12 | ```` ```card\n{JSON}\n``` ````（JSON 有 `type === 'tool_call'` 或 `tool_name` → 工具卡，否则通用卡）或 `<details class="thinking">…</details>` | 旧式卡片 / 思考块 |
| 13 | 其它 | 文本（Markdown） |
| 附加 | `content['com.agentteams.file_refs']` = `{ refs: [{ name, key, size?, workspace? }] }`（任何消息都可带） | 在已选块之后追加文件引用 chips |

流式/状态键（`isMatrixStreaming`，任一成立即「流式中」）：`content['org.matrix.msc4357.live']` 存在且非 null；`content['org.agentteams.streaming'] === true`；`content['m.streaming'] === true`；`content.streaming === true`；`(content['org.agentteams.status'] ?? content.status)` 为 `'streaming'` 或 `'in_progress'`。状态徽标值取 `content['org.agentteams.status'] ?? content.status`（任意非空字符串）。run id 取 `content['org.agentteams.run'].run_id`，否则 `content['org.agentteams.run_id']`。

runtime 的来源：由 `sender` 的 MXID 在 Controller 的 Worker/Manager 列表里反查 `runtime`（`'openclaw' | 'copaw' | 'hermes' | 'openhuman' | 'qwenpaw' | 'deepseek-harness'`，Manager 另算），影响规则 7 与 ChatIR 的回合折叠策略（`src/lib/chat-ir/profiles.ts`：`openclaw`/`manager` = `single`，`qwenpaw` = `root`，`hermes`/`copaw`/`openhuman`/未知 = `last-text`）。**种子里发送者的 MXID 必须与 Controller 夹具的 `matrixUserID` 一致，否则 runtime 为未知。**

上表之外还有三条不经 `normalize.ts` 的渲染规则，见 8.3：附件关系事件（第 12 条）、生命周期通知（第 14 条）、渲染期的文本启发式干预卡（第 5 条）。各形态的逐字线上格式见 8.4。

### 6.5 历史分页与话题

- **进入房间**：`GET /messages?dir=b&limit=50`（无 `from`）。响应 `chunk` 新→旧；客户端把所有页 flatten 后按 `origin_server_ts` **升序重排**再渲染（`formatMatrixEvents`），所以 mock 的 chunk 内部顺序只影响分页边界，不影响显示顺序；**时间戳相同的事件顺序不保证**，种子与脚本生成的事件要用严格递增的时间戳。
- **更早一页**：`from = 上一页的 end`；`end` 为空串/缺省表示到头。
- **分页 token（mock 建议）**：用房间内序号，如 `t<index>` 表示「返回序号 < index 的事件」。React Query 的 infinite query 在 invalidate 后会**从第一页起按顺序重拉所有已加载页**，并用新一页的 `end` 作为下一页的 `from`，所以 token 必须是位置稳定的（同一 `from` 在新事件到来后仍指向同一历史位置）。
- **首屏合并缓冲**：仅第一页（`pageParam === undefined`）在拿到响应后执行 `consumeBufferedEvents(roomId)` + `mergeRawEventsInto`（按 `event_id`：已存在则原位替换，不存在则插到最前）。
- **编辑事件必须作为独立事件出现在 `/messages`**：客户端不读 `unsigned['m.relations']` 聚合，折叠完全靠时间线里的 `m.replace` 事件本身。只返回「已应用编辑的根事件」会让客户端显示原文。根事件保持**原始 content**。
- **话题回复必须出现在主时间线 `/messages` 与 sync timeline 里**：主列表靠它们计算根消息的 `replyCount`（「N 条回复」入口）。折叠规则（`formatMatrixEvents`）：
  - 回复者 ≠ 根发送者，且根不是当前用户发的 → 不进主列表，只给根 `replyCount + 1`；
  - 回复者 = 根发送者（Agent 接着自己的占位消息继续说），或根是当前用户自己的消息 → **留在主列表内联显示**；
  - 根不在已加载窗口内 → 这些回复合成一个 `detached` 回合（锚在根 id 上）。
- **话题面板**：`GET /relations/<rootId>/m.thread?limit=50`，只取 `chunk`，按时间升序显示，不翻页；根事件不在 chunk 内。sync 里出现任何 `m.thread` 回复 → invalidate `['matrix-thread', rid]`（只有打开着的面板会重拉）。
- **`/relations` 的 chunk 是否需要包含对话题回复的编辑事件**：「未确定」（真实 homeserver 只返回直接关联到根的事件；mock 建议只返回 `rel_type === 'm.thread'` 且指向该根的 `m.room.message`）。

### 6.6 未读数、已读标记、回执

三套互相独立的状态：

| 状态 | 写 | 读 | UI |
|---|---|---|---|
| 未读计数 | 服务端按回执计算 | sync `unread_notifications` | 侧栏徽标（`unreadCount` / `unreadHighlightCount`） |
| `m.fully_read`（私有读标记） | 1.10 `PUT /read-marker` | 1.9 `GET /read-marker` | 进入房间时的未读分隔线落点 |
| `m.read`（公开回执） | 1.11 `POST /receipt` | sync ephemeral `m.receipt` | 对方看到的「已读 ✓✓」 |

`ChatRoom.markAllRead(targetOverride?)`（`ChatRoom.tsx:343`）一次做三件事：

1. `useRoomMetaStore.clearUnread(roomId)`（本地立即清零并记 `clearedAt`）；
2. `POST /receipt { eventId: targetOverride || chatIr.latestTopLevelEventId || latest }`——回执目标是**最新的非话题事件**；
3. `PUT /read-marker { event_id: targetOverride || chatIr.latestEventId }`——读标记目标是**最新的原始事件**（可能是编辑事件或话题回复的 id）。

   前置短路：`latest === readEventId` 或上一次 `PUT /read-marker` 仍在途 → 整个函数直接返回（三件事都不做）。

触发时机：列表滚到底部（`handleAtBottomChange`）；每次发送成功后（`markAllRead(event_id)`，目标为刚发出的事件）。

`UNREAD_GRACE_MS = 30_000`：`clearUnread` 之后 30 s 内，sync 带来的**非零** `notification_count` / `highlight_count` 被丢弃（零值照常写入）。所以 mock 必须在收到 `/receipt` 后真正把计数归零，否则 30 s 后徽标复现。

mock 建议的计数规则（源码未规定，按 Matrix 惯例简化）：

- `notification_count` = 该用户上次 `/receipt` 之后，房间内**其他人**发送的 `m.room.message` 条数（`m.replace` 修订不计，避免流式修订把计数刷高）；
- `highlight_count` = 其中 `m.mentions.user_ids` 含该用户、或 `body` 含该用户 localpart 的条数；
- 收到该用户对该房间的 `/receipt` → 两个计数直接归零（不比较 eventId 的先后——回执目标是顶层事件，而之后可能还有话题回复）；
- 计数变化时，该房间要出现在下一次增量 sync 的 `rooms.join` 里并带 `unread_notifications`。

进入房间时的落点（`ChatRoom` 初次定位 effect，只执行一次）：消息加载成功且读标记查询**成功或失败**后，若 `readEventId` 存在且 ≠ 最后一条消息 id → 滚到 `read-marker-${readEventId}`（未读分隔线），否则滚到底。读标记 404 时直接到底。

### 6.7 本地回显与去重

- 发送路径（`useOutboundMessages`）：先插入本地气泡 `id = local-${Date.now()}-${n}`、`status: 'sending'` → `PUT /send` → 成功：移除本地气泡、invalidate `['matrix-messages', roomId]`（话题回复再加 `['matrix-thread', roomId, rootId]`）、`markAllRead(event_id)`；失败：本地气泡 `status: 'error'` + 系统提示。
- **没有客户端事务 id**：BFF 自己生成 txnId，客户端不读 `unsigned.transaction_id`。同一条消息会经三条路径到达：`/send` 响应的 `event_id`、sync timeline、重拉的 `/messages`。去重**只靠 `event_id`**（`mergeTimelineEvents` 的 `allEventIds`、`mergeRawEventsInto` 的 `idToIndex`、`formatMatrixEvents` 以 `event_id` 为 key 的 Map）。因此：
  - mock 对同一事件在 `/send` 响应、sync、`/messages`、`/relations`、搜索里必须给出**同一个 `event_id`**；
  - `event_id` 全局唯一，不要复用；
  - `/send` 返回 200 时事件必须已经可被 `/messages` 读到（客户端马上重拉），否则会出现「本地气泡消失 → 消息短暂不见 → sync 到达后再出现」的闪烁。
- 发送失败后的「重新发送」复用原 `clientId` 再发一次 `/send`；mock 不做事务去重——若故障模式是「已写入但响应丢失」，重发会产生两条真实消息（源码现状）。

### 6.8 编辑与流式输出

Agent 的流式回答 = 一条占位消息 + 一串 `m.replace` 修订：

```json
// 1) 占位（根事件）
{ "type": "m.room.message", "event_id": "$s_root", "sender": "@coder:agentteams.local", "origin_server_ts": 1764489700000,
  "content": { "msgtype": "m.text", "body": "处理中..." } }

// 2) 流式修订（每次都带完整的新内容）
{ "type": "m.room.message", "event_id": "$s_rev1", "sender": "@coder:agentteams.local", "origin_server_ts": 1764489701000,
  "content": {
    "msgtype": "m.text", "body": "* 部署已",
    "m.new_content": { "msgtype": "m.text", "body": "部署已", "org.agentteams.streaming": true },
    "m.relates_to": { "rel_type": "m.replace", "event_id": "$s_root" }
  } }

// 3) 终稿修订（不再带任何流式标记）
{ "type": "m.room.message", "event_id": "$s_rev9", "sender": "@coder:agentteams.local", "origin_server_ts": 1764489709000,
  "content": {
    "msgtype": "m.text", "body": "* 部署已完成，耗时 42s。",
    "m.new_content": { "msgtype": "m.text", "body": "部署已完成，耗时 42s。" },
    "m.relates_to": { "rel_type": "m.replace", "event_id": "$s_root" }
  } }
```

mock 必须遵守的点：

- **修订的 `origin_server_ts` 必须严格递增**。`mergeTimelineEvents` 收到修订且根在缓存里时，会把根和旧修订从所在页删掉、把新修订追加进去；之后同一根的多个修订并存于缓存，`formatMatrixEvents` 按时间戳排序后「后处理的覆盖先处理的」。时间戳相同会导致旧修订盖住新修订（显示回退）。
- 修订事件的 `sender` 与根相同；`m.relates_to.event_id` 始终指向**根事件**（不是上一条修订）。
- 流式标记放在 `m.new_content` 里或外层 content 都生效（渲染用的是合并后的 content）；**终稿必须不带任何流式标记**，否则气泡永远显示「生成中」。MSC4357 方式：修订带 `"org.matrix.msc4357.live": {}`，终稿去掉该键。
- 显示时间：他人消息取 `max(根, 修订)` 的时间戳（回答排在过程消息之后）；自己的消息保持根的时间戳。
- 修订折叠后：`isEdited = true`、`revisionCount = 修订数`、`latestEventId = 最后一条修订的 event_id`（读标记会指向它）。
- 终稿之后 `ANSWER_FRAGMENT_MAX_GAP_MS = 10_000` 内、同一发送者紧接着发的**未被修订过的纯文本**顶层消息，会被并入上一条已修订的回答（`mergeAnswerFragments`）；若尾段文本与回答末尾相同则去重。脚本化演示时如果不想被合并，后续消息间隔要 > 10 s 或换发送者。
- 用户自己编辑：`EDIT_WINDOW_MS = 30 min` 内可编辑，body 形如 1.14 示例 (g)。成功后 invalidate `['matrix-messages', roomId]`。

### 6.9 删除

见 1.12。补充协议层要点：redaction 事件形如

```json
{ "type": "m.room.redaction", "event_id": "$redaction_0001", "sender": "@admin:agentteams.local",
  "origin_server_ts": 1764489800000, "redacts": "$alpha_0005", "content": { "reason": "…" } }
```

- 必须出现在 `/messages` 的 chunk 里（至少与被删事件同页或更新的页；被删事件本身 content 也要清空为 `{}`，两者任一成立客户端都会隐藏该消息，两者都做最稳）。
- 被删的是话题根时，其回复变成 `detached` 回合（根不在 `messages` Map 里）。
- sync timeline 可以带 redaction 事件（会更新 `lastMessageTs`，预览为空则不改预览），但已打开房间的缓存不会因此移除消息。

### 6.10 媒体

- 上传：1.18，返回 `content_uri`（`mxc://<serverName>/<mediaId>`）。
- 引用：消息 `content.url`；`com.agentteams.long_message.url`；正文里的裸 `mxc://server/id`（被 `linkifyMxcUris` 转成下载链接）。
- 下载：1.21，`/api/matrix/media/v3/download/<serverName>/<mediaId>/?homeserver=…[&download=true]`，通常不带 Authorization。
- 不请求缩略图；图片消息 `<img>` 直接加载原图。`info.w/h` 可选。
- `m.file` 且文件名/MIME 为 HTML → `fetch(url)` 内联预览（`HTML_INLINE_LIMIT = 512 * 1024` 字节）；`long_message` 附件 MIME 匹配 `/^(text\/|application\/json|application\/xml|application\/x-|image\/svg)/` → `fetch` 文本预览（`PREVIEW_LIMIT = 256 * 1024`）。这两处是**同源 fetch 读 body**，mock 的媒体响应必须可被 fetch 读取（同源或带 CORS 头），`Content-Type` 要正确。
- 房间文件面板（`['room-files', roomId]`）= `GET /messages?dir=b&limit=200` 后在客户端筛出带 `url` 的媒体消息；没有独立的「文件列表」接口。

### 6.11 加入 / 离开 / 邀请

- 邀请只从 sync 的 `rooms.invite` 来（`useInviteStore`，内存态，不持久化）。**增量 sync 里只在邀请新出现时带一次即可**；初始 sync 必须带上所有未处理邀请（刷新页面后收件箱靠它恢复）。
- 接受：`POST /join` → 成功后客户端**不在本地移除邀请**（`callJoin` 只清 pending 态）→ 下一次 sync 该房间出现在 `rooms.join`（带全量 state、`summary`、近期 timeline）时才 `dropByRoomId` → 同时触发 `resourcesChanged` → 重拉 `/joined-rooms` 与 Controller 列表 → 房间出现在会话列表（前提：Controller 夹具或 `m.room.name` 能把它归类，见 8.1）。**mock 若在 `/join` 之后不把房间放进下一次 sync 的 `rooms.join`，邀请会一直留在收件箱。**
- 拒绝：`POST /leave` → 本地移除邀请 → 下一次 sync `rooms.leave` 带该 roomId。
- 被踢/被移出（客户端没有对应操作，由服务端脚本触发）：sync `rooms.leave` 带 roomId，且 `/joined-rooms` 不再包含它 → 房间从会话列表消失；若当前正开着该房间，`['matrix-state', rid]` 失效重拉，403 或自己的 membership ≠ `join` → `membershipDenied`（输入框禁用）。
- 客户端没有「主动退出已加入房间」的 UI 入口（`leaveRoom` 只被邀请收件箱调用）。

### 6.12 搜索

见 1.19。协议层只需记住三点：响应形状是 `results.room_events.results[].event`（非规范的 `search_categories`）；跨房间搜索每条命中要带 `room_id`；「不支持」用 404 或 400 `M_SEARCH_DISABLED` / `M_UNRECOGNIZED` 表达，客户端降级为本地匹配而不是报错。

### 6.13 mock 的同步引擎实现建议

（以下均为 mock 建议。）

- **全局单调序号**：任何「sync 可见的变化」都分配递增序号 `seq`：timeline 事件、成员变化、typing 集合变化、回执、未读计数变化、邀请。`next_batch = "s<当前最大 seq>"`。
- **初始 sync**（无 `since`）：立即返回。对 token 用户每个 `join` 房间给出 `state.events`（`m.room.create`、`m.room.name`、全部 `m.room.member`）、`summary`、最近 20 条 timeline、当前 typing、各成员最新 `m.read`、`unread_notifications`；每个 `invite` 房间给出 `invite_state`；`leave` 为空。
- **增量 sync**（`since = s<N>`）：若存在 `seq > N` 且对该用户可见的变化 → 立即返回；否则挂起，直到有新变化或 `min(timeout, 60000)` ms 到期，到期返回 `{ "next_batch": "s<当前最大 seq>" }`。
- **唤醒范围**：新事件唤醒该房间所有 `join` 成员（**含发送者本人**）；typing / 回执只需唤醒其他成员（发给本人也无害，客户端会过滤自己的 typing，自己的回执不参与 ✓✓ 判定）。
- **无法识别的 `since`**（例如 mock 重置后客户端仍带旧 token，见 9.1）：按初始 sync 处理（全量快照）。客户端按 `event_id` 去重，不会出现重复气泡。真实 homeserver 对未知 token 的行为「未确定」。
- **响应幂等**：同一 `since` 重复请求必须得到「至少包含」上次结果的响应（客户端在响应丢失后会用旧 `since` 重试）。不要在「发出响应」时推进任何服务端游标——游标只由请求里的 `since` 决定。
- **房间改名**：初始 sync 把 `m.room.name` 放在 `state.events`。会话中途改名按 Matrix 规范出现在 `timeline.events`；由于客户端只从 `state.events` 读房间名，**已见过的房间不会实时改名**（源码现状；补采 `GET /state` 每会话每房间只做一次）。如需演示实时改名，可让 mock 同时在 `state.events` 放一份。
- **token 校验**：除 media 外所有 Matrix 路由先校验 Bearer token，无效 → `401 { "errcode": "M_UNKNOWN_TOKEN", "error": "Invalid access token", "soft_logout": false }`；非成员访问房间 → `403 { "errcode": "M_FORBIDDEN", "error": "User not in room" }`。

---

## 7. 故障与恢复行为

### 7.1 同步循环的错误处理（`use-global-matrix-sync.ts:442-460`）

状态变量（闭包内）：`busy`、`syncToken`、`cancelled`、`retryDelay`（初值 `1000`）、`filterRejected`（初值 `false`）。

| 事件 | 客户端动作 |
|---|---|
| `/sync` 2xx | `syncToken = resp.next_batch`；`retryDelay = 1000`；处理响应；`recordSyncSuccess(maxEventTs)`（`error = null`、`failCount = 0`、`lastSyncAt = now`）；1000 ms 后发下一次。 |
| `/sync` 抛错且 `err.errcode === 'M_UNKNOWN'` 且 `filterRejected === false` | `recordSyncFailure(message)`；`filterRejected = true`；`console.warn('Matrix sync filter rejected by homeserver; falling back to unfiltered sync')`；`retryDelay = 1000`；1000 ms 后**不带 filter** 重试。只发生一次。 |
| 其它任何失败（网络错误、502、5xx、401、403、429、JSON 解析失败、`M_UNKNOWN` 第二次出现） | `recordSyncFailure(message)`（`failCount + 1`）；`retryDelay = Math.min(retryDelay * 2, 5000)` → 等待序列 **2000 → 4000 → 5000 → 5000 …** ms；`syncToken` **保持不变**。 |
| effect 清理 / `syncGeneration` 变化 | 不再续约；在途响应被丢弃。 |

要点：

- **没有重试上限，没有 401 特判**：token 失效后循环每 5 s 重试一次直到用户手动重新登录；不会自动登出，不会弹登录框（`/api/matrix/*` 不在 `client-auth-fetch` 的 401 弹回范围内）。
- **没有客户端超时**：`fetch` 无 AbortSignal。服务端挂住不回，客户端就一直等；真实 BFF 的代理超时是 60000 ms（到点返回 `502 { "error": "Matrix request timeout" }`）。
- **错误消息来源**：`MatrixRequestError.message = body.error || 'Sync failed'`；网络层失败是浏览器的 `TypeError`（如 `Failed to fetch`）。该消息显示在状态徽标的 tooltip 里。
- **限流不特殊处理**：`/sync` 返回 429 时不读 `retry_after_ms`，仍按上面的 2000/4000/5000 退避。
- `M_UNKNOWN` 回退的副作用：任何以 `errcode: 'M_UNKNOWN'` 返回的 sync 错误（不一定是 filter 问题）都会让客户端在本次循环生命周期内永久去掉 filter。

### 7.2 状态展示

**同步状态徽标**（`sync-status-chip.tsx`，聊天头部；每 5000 ms 重新计算；`syncStatusOf`）：

| 状态 | 判定（按顺序） | 文案 / 颜色 |
|---|---|---|
| `error` | `d.error && d.failCount >= 2` | `断开`（红） |
| `idle` | `d.lastSyncAt === 0` | `连接中` |
| `live` | `now - d.lastSyncAt < 45_000` | `实时`（绿） |
| `stale` | 其它 | `延迟`（琥珀） |

Tooltip 三行：`最后同步：${ago}`、`最后事件：${ago}`、`错误：${d.error}（连续 ${d.failCount} 次）` 或 `错误：无`；`ago` 形如 `—` / `12s 前` / `3min 前` / `2h 前`。

由此得到的可观测时序（mock 故障注入的验收依据）：

- **单次失败不变色**（`failCount = 1` 仍是 `实时`）；第 2 次连续失败（约在首次失败后 2 s）起显示 `断开`（徽标 5 s 才刷新一次，肉眼延迟最多 5 s）。
- 恢复后第一个成功批次立即清 `error`，徽标在下一次 5 s 刷新时回到 `实时`。
- **请求被挂住**（既不成功也不失败）：`lastSyncAt` 停止更新，45 s 后变 `延迟`；直到请求返回（成功 → `实时`；失败 → 进入退避）。
- 诊断对象是模块级单例，不随登出重置；登出后重新登录前会保留上一次的 `lastSyncAt`。

**Matrix 未登录横幅**（`matrix-status-banner.tsx`）：仅当 `!isLoggedIn` 时显示「对话连接已断开，重新连接后即可继续与 Agent 协作。」+ 按钮「重新连接」（打开 Matrix 登录对话框）。**同步失败本身不会触发这个横幅**。`connection-banner.tsx` 只反映 Controller 连通性，与 Matrix 无关。

### 7.3 断线重连：「不丢不重」成立的条件

客户端的恢复策略只有一条：**拿着旧的 `since` 一直重试**。恢复后的第一个成功响应被当作普通增量批次处理。

不丢消息依赖：

1. 服务端对旧 `since` 返回断线期间的**全部**事件（客户端不处理 `limited` 缺口，见 6.3.4）；
2. 已打开/近期访问过的房间（有 `['matrix-messages', rid]` 缓存）：`mergeTimelineEvents` 直接并入缓存；
3. 没有缓存的房间：`bufferSyncEvents` 缓冲，进入房间时由第一页 `/messages` 的 queryFn 重放。缓冲有两个上限：`BUFFER_CAP_PER_ROOM = 200`（只留最后 200 条）、`BUFFER_TTL_MS = 10 * 60 * 1000`（入缓冲时 `origin_server_ts` 早于 10 分钟前的事件直接丢弃）。被丢弃的事件不会丢失显示——进入房间时 `/messages` 本来就会返回它们；缓冲只是为了覆盖「`/messages` 响应与 sync 之间的竞态」。

不重复依赖：所有合并路径按 `event_id` 去重（6.7）。同一事件被 sync 重复下发（例如响应丢失后重试）不会产生重复气泡；但**任务面板**的 workflow upsert 用 `markEventSeen(event_id)` 去重，HITL 待办用确认 id upsert，重复下发也安全。

不在「不丢」保证内的情况（源码现状，mock 可用来构造对照用例）：

- 整页刷新 / 重新登录：`since` 丢失 → 全量初始 sync；已渲染的内容全部重新从 `/messages` 拉取，不存在丢失。
- 断线期间其他成员的**删除**：sync 路径不处理 redaction，要等该房间 `/messages` 被重拉（发送/编辑/删除后的 invalidate、重新进入房间且缓存已过 `staleTime 5000`）。
- 断线期间的 typing：`m.typing` 是全量替换语义，恢复后以最新一次为准；本地 15 s 过期兜底。
- React Query 层（`/messages`、`/members`、`/state`、`/read-marker` 等）：失败后按全局 `retry: 1` 重试一次，然后进入 error 态等待用户点「重试」或下一次 invalidate；`refetchOnWindowFocus: false`。`refetchOnReconnect` 与 `gcTime` 未在源码覆盖（React Query 默认值生效）。

### 7.4 各操作的失败表现

| 操作 | 失败时客户端行为 | 文案 |
|---|---|---|
| 加载消息（1.8） | `retry: 1` 后横幅 + 「重试」 | 401/`M_UNKNOWN_TOKEN`「登录已过期，请重新登录后再试」；403「当前登录账号不在该房间，或无权读取消息」；404「房间不存在或已被删除」；429「刷新过于频繁，请稍后重试」；其它 `消息加载失败：${message \|\| '未知错误'}` |
| 发送消息（1.14） | 本地气泡 `status: 'error'`，可「重新发送」；输入框与草稿在点击发送时已清空，不回填 | 限流（429 或 `M_LIMIT_EXCEEDED`）：`消息发送失败：服务商限流中，${ceil(retryAfterMs/1000)} 秒后自动重试`（延迟 = `min(retry_after_ms, 300000)`，缺省 30000）；其它 `消息发送失败：${message}` |
| 上传（1.18） | 本地气泡（文件名）`error` | `error.message`，fallback「上传失败」 |
| 上传成功但随后 `/send` 失败 | 同发送失败；媒体已留在服务端（孤儿），重发会再次上传 | 同上 |
| 编辑 / 删除（1.14 / 1.12） | mutation 抛错，原消息不变；聊天区顶部出现可关闭的 `actionError` 条 | 编辑：`err.message`，非 Error 时「编辑消息失败」；删除：`err.message`（`throwIfNotOk` 的 fallback 为 `'Failed to delete message'`） |
| 读标记 PUT（1.10） | `M_BAD_JSON` 静默；其它静默吞掉 | 无 |
| 回执（1.11） | `console.warn` | 无 |
| typing（1.17） | 永不抛错 | 无 |
| 成员（1.7） | 回退到 `/state` 的 `m.room.member` | 无 |
| 房间状态（1.16） | 403 → `membershipDenied` | 「你尚未加入此房间。请让团队管理员将你添加为团队成员后再聊天。」 |
| 已加入房间（1.4） | `state = 'error'`，会话列表清空 | 「对话成员身份暂时无法核验，请重试。」+「重新核验」 |
| 话题（1.13） | 面板内错误态 | 「话题加载失败」+「重试」；发送失败 `发送失败: …` |
| 搜索（1.19） | 「不支持」→ 本地匹配；其它 → 抛 `Room search failed (${status})` | 见 1.19 |
| 媒体（1.21） | `<img>` onError | 「图片加载失败，请尝试下载查看」；HTML 预览 `预览失败：${error}` |
| 接受/拒绝邀请（1.5 / 1.6） | 邀请保留在收件箱，行内显示错误 | `err.message`（fallback `'Failed to join room'` 等） |

### 7.5 切换房间

- **选择持久化**：`localStorage['chat-selection:v1:${encodeURIComponent(homeserver)}:${encodeURIComponent(userId)}'`（视图不是 `'all'` 时再加 `:${view}`）存上次选中的 roomId。刷新后自动选择顺序：待处理的 HITL 深链房间 → 记住的 roomId（仍在可用列表里）→ `preferredAgentRoom`（level ≥ 3 优先 `operations` 房间，否则按 `parentTeam ?? name` 排序的第一个 leader 房间）。`roomAccess.state === 'checking'` 且列表里存在 leader 房间时不做自动改选（`ChatSection.tsx:260`）。
- **组件重建**：`<ChatPanel key={selectedRoom.id}>`（`ChatSection.tsx:369`）——每次切房间整个聊天面板卸载重挂；`ChatStore`（`currentRoomId`、`autoScroll`、`newMessagesCount`）随之重置。
- **进入房间时的请求**（并发，顺序不保证）：
  1. `GET /api/matrix/rooms/<rid>/messages/?homeserver=…&dir=b&limit=50`
  2. `GET /api/matrix/rooms/<rid>/members/?homeserver=…`
  3. `GET /api/matrix/rooms/<rid>/state/?homeserver=…`
  4. `GET /api/matrix/rooms/<rid>/read-marker/?homeserver=…&userId=<enc>`

  （另有 Controller 侧查询，属其它文档。）之后落点定位（6.6）；若落在底部 → `POST /receipt` + `PUT /read-marker` → 重拉 `GET /read-marker`。
- **缓存复用**：各查询的 `staleTime`：messages 5000、thread 5000、members 30000、state 60000、read-marker 30000 ms。在 React Query 缓存存活期内回到同一房间：先显示缓存（**其间 sync 已持续把新事件并入该缓存**），过期则后台重拉。缓存被回收后回到房间：重新 `GET /messages`，并重放缓冲事件。
- **在途请求不取消**：离开房间时旧房间的请求继续完成并写入各自 queryKey 的缓存（key 含 roomId，不会串房间）。mock 不能假设「切走后旧请求会断开」。
- **离开房间的副作用**：若正在输入中 → `PUT /typing { typing: false, timeout: 30000 }`（`stopTyping` 在卸载时执行；未处于 typing 状态则不发）。不发任何「离开」类请求，不重置 `since`。
- **草稿**：`localStorage['agentteams-chat-draft:${roomId}']`，按房间保存（纯空白不落盘），切回来恢复；**点击发送时立即清除**（`handleSend` 里 `clearDraft()`，不等 `/send` 成功——发送失败时内容只保留在失败气泡里，靠「重新发送」恢复）。编辑会话用 `setValueLocal`，不写草稿。
- **新消息提示**：停在底部时自动滚动；不在底部时累加 `newMessagesCount`，显示 `${n} 条新消息`。
- **未读徽标**：切到房间并滚到底即 `markAllRead`；其它房间的徽标由 sync 的 `unread_notifications` 驱动。

### 7.6 登出、换账号、设备吊销

- **Dashboard 登出**（2.2）：清 `at_dash_sess`；`useMatrixStore.logout()` 清本地 Matrix 凭据并 `syncGeneration + 1` → 同步循环停止。**不调用 homeserver 的 `/logout`**，Matrix token 在服务端仍然有效。
- **Matrix 重新连接**（1.1）：`login()` 写入新 token、`syncToken: null`、`isLoggedIn = true` → effect 依赖变化 → 新循环从全量初始 sync 开始。
- **吊销设备**（1.20）：成功后客户端主动 `matrix.logout()` + `window.location.replace('/')`。若 token 是被**别处**吊销的：sync 进入 5 s 重试循环、徽标 `断开`、tooltip 显示 `Invalid access token`；其它 Matrix 请求各自报 401（消息区显示「登录已过期，请重新登录后再试」）；没有自动恢复路径。
- **换账号**：`userId` / `accessToken` 变化 → 循环重建；`chat-selection` 的 key 含 homeserver + userId，选择记忆按账号隔离；`matrix-store` 持久化在 `localStorage['matrix-store']`（`homeserver, accessToken, userId, deviceId, isLoggedIn, syncToken`）。

### 7.7 验收场景与 mock 需要支撑的最小行为

| 场景 | 客户端可见的正确结果 | mock 必须做到 |
|---|---|---|
| 切换房间 | 每个房间显示自己的历史；切回后不重复、不缺消息；未读徽标清零后不反弹 | `/messages` 分页 token 位置稳定；`/receipt` 后未读归零；sync 增量覆盖所有房间而非仅当前房间 |
| 断线（sync 连续失败） | 约 2 s 后徽标 `断开`；已加载内容仍可浏览；发送失败有错误气泡 | 可按需让 `/sync`（及可选的其它路由）返回 502 / 网络错误 / 挂起 |
| 重连 | 徽标回 `实时`；断线期间别人发的消息全部出现且只出现一次；失败气泡可重新发送 | 对旧 `since` 返回完整增量；`event_id` 稳定；不因失败请求推进游标 |
| 发送消息 | 本地气泡 → 被服务端事件替换（无闪烁、无重复）；侧栏预览与排序更新 | `/send` 返回前事件已入库；唤醒发送者自己的 sync；同一 `event_id` |
| Agent 回复（脚本） | 占位「处理中...」→ 流式增长 → 终稿；typing 提示出现并消失 | 按严格递增时间戳发 `m.replace` 序列；终稿去掉流式标记；推 `m.typing` |
| 上传文件 | `sending` 态本地气泡（内容为文件名）→ 图片/文件消息；图片可预览，文件可下载 | `/upload` 存字节并返回 `mxc://`；`/media/v3/download/...` 按原 MIME 返回，`download=true` 带 `Content-Disposition: attachment` |
| 下载 | 新标签页打开或触发下载；HTML/文本附件可内联预览 | 媒体接口无需 token；可被同源 `fetch` 读取 |

---

## 8. 房间模型与种子数据提案

本节 8.1 是源码事实；8.2 起的夹具内容全部是「mock 建议」。夹具注释里的「预期渲染」由阅读 `normalize.ts` / `assemble.ts` / `MessageBubble.tsx` 推导得出，**未在浏览器中逐条实测**。

### 8.1 房间分类与可见性（源码事实）

**Matrix 侧没有「房间类型」**：homeserver 只给出 roomId、成员、`m.room.name`。一个房间属于哪一类，完全由 **Controller 资源里出现的 roomId** 决定（`src/components/dashboard/sections/chat/room-builders.ts` 的 `buildRooms`，按下列顺序扫描，**同一 roomId 先命中先得**）：

| 顺序 | 来源字段（Controller） | `type` | 其它属性 | 显示名 |
|---|---|---|---|---|
| 1a | `team.leaderDMRoomID` | `manager` | `agentRole: 'leader'`、`parentTeam`、`workerName = team.leaderName`、`memberCount: 2`、`workerMatrixUserIds = [leader 的 matrixUserID]` | `${team.teamName \|\| team.name}助手` |
| 1b | `team.teamRoomID` | `team` | `memberCount = team.workerNames.length + 1`、`workerMatrixUserIds = team.workerNames 对应 Worker 的 matrixUserID` | `roomName \|\| ${team.name} 团队房间` |
| 2 | `worker.roomID` | `worker` | `workerMatrixUserIds = [worker.matrixUserID]` | `roomName \|\| ${worker.name} 房间` |
| 3 | `manager.roomID` / `manager.leaderDMRoomID` | `manager` | `agentRole`：该 Manager 领导某团队 → `undefined`，否则 `'operations'`；`workerMatrixUserIds = []` | `rid === manager.roomID` → `平台助手`；否则 `roomName \|\| ${manager.name} 对话` |
| 4 | `human.rooms[]` | `human` | `workerMatrixUserIds = []` | `roomName \|\| displayName \|\| name` |
| 5 | `workflow.source_room_id` | `project` | `parentTeam = workflow.team_id` | `roomName \|\| workflow.title \|\| 项目 ${project_id}` |
| 6 | 其它已加入房间，且 `roomMeta` 里有 `roomName`（来自 sync `state.events` 的 `m.room.name` 或 `GET /state` 补采） | `unknown` | — | `roomName` |

- `roomName` = `useRoomMetaStore` 里的 `m.room.name`；`memberCount` 在 sync `summary['m.joined_member_count']` 到达后写入 `roomMeta`（`> 2` 视为群聊）。Controller 推导的 `memberCount` 与 sync 的计数不一致时界面取哪个「未确定」。
- 列表排序 `sortRoomsByRecency`（按 `lastMessageTs`）；预览 `extractMessagePreview`：媒体消息显示 `[图片]` / `[文件]` / `[音频]` / `[视频]`，文本截断 `PREVIEW_MAX = 72`。
- `workerMatrixUserIds` 决定确认/干预答复是否自动加 `@localpart ` 前缀（`confirmation-reply.ts` 的 `buildConfirmationReply`：列表为空 → 原样发送；否则目标 = 卡片发送者（若在列表中）否则列表第一个）。

**两个聊天入口，各自过滤**（`ChatSection`；v1.4.1 中 `view` 不会是 `'all'`）：

| 入口 | `view` | 标题 | 列出的房间 | 附加 |
|---|---|---|---|---|
| `chat` | `assistants` | 助手 | `agentRole === 'operations'` 的房间（**仅 level ≥ 3**）；`agentRole === 'leader'` 且 `teamRole === 'admin'` 的房间（`team.admin ? team.admin.name === 会话用户名 : userLevel >= 3`） | — |
| `my-teams` | `teams` | 我的团队 | `type === 'team'` 与 `type === 'project'` | 邀请收件箱在这里显示 |

- 两个入口都要求该 roomId 在 `GET /joined-rooms` 的结果里（`use-chat-room-access`，每 15 s 轮询 + sync 触发的失效）。Controller 里有、但 Matrix 没加入的房间不列出。
- `type` 为 `worker` / `human` / `unknown` 的房间**不出现在任何列表**，只能经深链 `openChatRoom(roomId)` 打开（例如 Worker 详情页的「聊天」按钮）。
- 自动选房顺序见 7.5。

**邀请**：只来自 sync `rooms.invite`；接受后要在列表里出现，除了 6.11 的 sync 条件外，还要求该 roomId 能被上表归类（通常是某个 `team.teamRoomID`）。

### 8.2 与 Controller 夹具的交叉引用契约

聊天功能同时读两套数据。两套夹具由不同文档描述（Controller 资源见 `03-api-contract-resources.md` / `04-api-contract-platform.md`，那两份文档里的示例 ID 如 `!wAlice:matrix.local`、`!proj-cyber:example.org` 只是逐条示例，并非统一种子），**mock 必须用同一份种子生成两侧数据**，保证下列字段逐字相等：

| Controller 字段 | 必须等于 | 不一致的后果 |
|---|---|---|
| `manager.roomID` | Matrix 房间 `!ops:agentteams.local` | 「平台助手」不出现 |
| `manager.matrixUserID`、`worker.matrixUserID` | Matrix 事件的 `sender` | runtime 反查失败 → 不折叠为回合、规则 7 / copaw 判定失效 |
| `manager.runtime`、`worker.runtime` | 见 8.5 用户表 | 回合折叠策略与预期不同 |
| `team.leaderDMRoomID`、`team.teamRoomID` | Matrix roomId | 团队助手 / 团队房间不出现 |
| `team.leaderName`、`team.workerNames`（不含 leader，沿用 03 文档 6.0 的约定） | Worker `name` | `workerMatrixUserIds` 为空 → 答复不带 `@` 前缀 |
| `team.admin.name` | Dashboard 会话用户名（2.1 的 `user`） | 团队助手对该用户不可见 |
| `worker.roomID` | Matrix roomId 或空串 | 深链打不开 |
| `human.rooms[]` | Matrix roomId | 房间归类为 `unknown` 或不可归类 |
| `workflow.source_room_id` / `team_id` / `project_id` | Matrix roomId / 团队名 / 工作流卡片的 `runId` | 项目房间不出现；工作流卡片的实时覆盖层 404 后退回消息快照（无害） |
| Human 的 `matrixUserID` | Matrix 登录返回的 `user_id` | `requested_of`、`isMe` 判定错位 |

本节种子要求 Controller 侧至少有如下记录（只列聊天相关字段，其余字段按 03/04 文档补齐）：

```json
{
  "managers": [
    { "name": "default", "runtime": "openclaw", "matrixUserID": "@manager:agentteams.local", "roomID": "!ops:agentteams.local" }
  ],
  "workers": [
    { "name": "alpha-lead", "runtime": "qwenpaw",  "team": "alpha", "role": "team_leader", "matrixUserID": "@alpha-lead:agentteams.local", "roomID": "" },
    { "name": "coder",      "runtime": "openclaw", "team": "alpha", "role": "worker",      "matrixUserID": "@coder:agentteams.local",      "roomID": "!coder:agentteams.local" },
    { "name": "reviewer",   "runtime": "copaw",    "team": "alpha", "role": "worker",      "matrixUserID": "@reviewer:agentteams.local",   "roomID": "" },
    { "name": "tester",     "runtime": "hermes",   "team": "alpha", "role": "worker",      "matrixUserID": "@tester:agentteams.local",     "roomID": "" },
    { "name": "beta-lead",  "runtime": "openclaw", "team": "beta",  "role": "team_leader", "matrixUserID": "@beta-lead:agentteams.local",  "roomID": "" }
  ],
  "teams": [
    { "name": "alpha", "teamName": "Alpha 团队", "leaderName": "alpha-lead", "workerNames": ["coder", "reviewer", "tester"],
      "admin": { "name": "admin" }, "teamRoomID": "!alpha-team:agentteams.local", "leaderDMRoomID": "!alpha-lead-dm:agentteams.local" },
    { "name": "beta", "teamName": "Beta 团队", "leaderName": "beta-lead", "workerNames": [],
      "admin": null, "teamRoomID": "!beta-team:agentteams.local", "leaderDMRoomID": "" }
  ],
  "humans": [
    { "name": "admin",    "displayName": "Admin",    "matrixUserID": "@admin:agentteams.local",    "rooms": [] },
    { "name": "alice",    "displayName": "Alice",    "matrixUserID": "@alice:agentteams.local",    "rooms": ["!alice-notes:agentteams.local"] },
    { "name": "observer", "displayName": "Observer", "matrixUserID": "@observer:agentteams.local", "rooms": [] }
  ],
  "workflows": [
    { "project_id": "proj-login", "title": "登录页重构", "team_id": "alpha", "source_room_id": "!proj-login:agentteams.local" }
  ]
}
```

Manager 的真实 `runtime` 取值「未确定」（测试夹具里出现过 `qwenpaw` 与 `openclaw`；`openclaw` 与 `manager` 两个 profile 的折叠参数相同）。

### 8.3 种子约定与渲染注意事项

**时间**：种子事件用 `ago_s`（mock 启动 / reset 时刻之前多少秒）表示时间，`origin_server_ts = boot_ms - ago_s * 1000`。同一房间内 `ago_s` 严格递减（时间严格递增，见 6.5 / 6.8）。需要绝对毫秒时间戳的字段写成 `{ "$ts": <相对 boot_ms 的毫秒偏移> }`，mock 在装载时替换为数字。6.3 / 6.8 / 6.9 示例里的绝对时间戳与 `$coder_0030` 之类的 id 只是协议示例，不属于种子。

**为什么这样摆放**（都来自源码规则，种子改动时要保持）：

1. **要验证 Markdown / 公式 / Mermaid 的消息不带 `formatted_body`**（6.4.3）。
2. **回合折叠**（`src/lib/chat-ir/assemble.ts`）：发送者能在 Controller 反查到 runtime 的消息会被组装成「回合」（过程区 + 回答）。下列消息**不进回合**，单独成块：自己发的、发送者反查不到的（人类用户）、带工作流、带 `url` 的媒体消息、带 file_refs、msgtype 不是 `m.text` / `m.notice`、生命周期通知、以及含任一「不可折叠块」的消息（可折叠块只有 `thinking` / `tool_call` / `text` / `attachment` / `a2ui`；`confirmation`、`error`、`review.report`、`workflow`、`card` 不可折叠）。
3. **同一回合的并入条件**：同一发送者，且（同一 `run_id`）或（同一话题）或（profile `foldsTopLevelProcess = true` 的 runtime —— `hermes` / `copaw` / `openhuman` / 未知 —— 的连续顶层消息，间隔 ≤ `TOP_LEVEL_TURN_MAX_GAP_MS = 10 min`，且回合尚未出现回答）。`openclaw` / `qwenpaw` / `manager` 的顶层消息不互相并入（除非共享 `run_id` 或话题）。
4. **没有回答文本的回合会变成 `interrupted`**：最后一个事件距今超过 `NO_ANSWER_STALE_MS = 5 min`（或该 Worker 有生命周期 paused 通知）即显示为中断。所以种子里每个历史回合都以一段文本结束；只有过程没有回答的消息只应由控制端点在测试中临时注入。回合状态全集：`detached | running | finalized | interrupted | pending`。
5. **文本启发式干预卡**（渲染期，`MessageBubble`）：非自己、非流式消息的每个文本块，若出现「以 `?` / `？` 结尾的行，或以 `:` / `：` 结尾、≤ 40 字且匹配 `/(哪个|哪些|哪种|是否|要不要|选|确认|偏好|倾向|还是)/`、不匹配 `/(步骤|流程|如下|教程|指南)/` 的行」，其**正下方**紧跟 ≥ 2 条连续选项（`1.` / `1、` / `A.` / `①` …），就会被渲染成干预卡（`tool_name: 'agent.question'`，`confirmation_id: heuristic:${eventId}:${idx}`，**不进 HITL 待办**）。因此种子里普通的 Agent Markdown 只用 `-` 列表，只有 `$coder_0004` 故意触发它。
6. **HITL 待办的采集窗口**：只看 sync timeline 与启动时 `loadHistorical`（前 10 个已加入房间、各 30 条）里的事件。确认卡要显示「已答复」，它和**当前用户发的**答复都必须落在初始 sync 的最近 20 条内。答复判定（`src/lib/hitl-inbox.ts`）：正文去掉开头的 `@xxx ` 后，以 `【干预答复】` 开头 → 干预答复；小写后属于 `{/approve, approve, approved, 同意, 批准, 允许}` 或 `{/deny, deny, denied, /reject, reject, rejected, 拒绝, 驳回, 不允许}` → 审批结论。带 `m.in_reply_to` 或 `rel_type: 'm.reference'` 时只消解该事件对应的卡；否则消解同类中最早的一张。
7. **HITL 状态持久化在浏览器**：`localStorage['agentteams-hitl-inbox']`（`resolutions` 最多 `MAX_RESOLUTIONS = 50` 条）。mock reset 后浏览器里旧的消解记录仍在，同一个 `confirmation_id` 会直接显示为已处理。自动化测试要么在每个用例前清 localStorage，要么让 mock 每次 reset 给种子的 `confirmation_id` 加上轮次后缀。
8. **干预卡超时**：`expiresAt = payload.expires_at（> 0 的毫秒时间戳） ?? (待办登记的事件时间戳 ?? 卡片挂载时刻) + timeoutMs`，`timeoutMs` 默认 `DEFAULT_INTERVENTION_TIMEOUT_MS = 30 * 60 * 1000`（可由 `localStorage['agentteams:intervention-timeout-ms']` 改为 10 分钟 / 30 分钟 / 1 小时 / 4 小时）。未显式给 `expires_at` 且事件早于 30 分钟前 → 一打开就是「已过期」。种子用这一点同时提供「有效」与「过期」两种状态。
9. **`requested_of`**：`requested_of` 存在、不等于当前用户、且 `userLevel < 3` → 卡片禁用。
10. **审批卡的已处理状态不持久**：`ConfirmationCard` 点击后的「已批准 / 已拒绝」是组件本地 state，刷新后按钮重新出现（源码现状）。
11. **v1 结构化块里不带问题的 `confirmation`**：归一化后的 payload 是 `{ tool_name, confirmation_id, parameters? … }`，而审批卡读的是 `toolName` / `approveReply` / `rejectReply`，标题会变成「工具审批 - undefined」，点击批准时发出的正文「未确定」。种子因此**不使用**这种形态：审批卡用 Tool Guard 文本，干预卡用带 `question` / `questions` 的结构化块。
12. **附件关系事件**：`m.relates_to.rel_type` 为 `com.agentteams.attachment` 或 `org.agentteams.attachment` 的消息，目标事件在已加载窗口内时不单独显示，其文件卡并入目标消息；目标不在时自己渲染为文件卡。
13. **媒体与回合配对**：同一发送者的顶层媒体消息，若文件名在某个回合文本中出现、且时间落在该回合前后 `MEDIA_PAIR_MAX_GAP_MS = 2 min` 内，会被并入该回合。种子里 Agent 文本不提及媒体文件名，避免意外配对。
14. **生命周期通知**：正文匹配 `/^\s*Worker\s+(.+?)\s+container\s+has\s+been\s+(?:automatically\s+)?(paused|resumed)\b/i` 且发送者匹配 `/^manager\b/i` 的普通 `m.text` 消息渲染为状态行而非气泡。
15. **回答片段合并**：同一发送者在「已修订的回答」之后 `ANSWER_FRAGMENT_MAX_GAP_MS = 10_000` ms 内的纯文本会被并入（6.8），种子里相邻消息间隔都 ≥ 10 s 的地方不受影响；流式链之后的下一条消息间隔 > 10 s。

### 8.4 各渲染器的线上格式（含 8.5 夹具所用的全部形态）

#### 8.4.1 `org.agentteams.run` v1 结构化块

信封：`content['org.agentteams.run'] = { "version": "1", "run_id"?: string, "step_id"?: string, "blocks": [...] }`。`version` 必须是**字符串** `"1"`；缺省 / `null` / `"0"` 走 legacy 解析；其它值（包括数字 `1`）→ 整个信封被忽略，退回正文启发式。`blocks` 不是数组或没有任何合法块 → 同样退回。

**v1 的块字段是平铺的**（`parseV1RunBlocks` 把块对象本身交给 `normalize*Payload`）。`docs/A2UI_CATALOG.md` 里的示例把字段包在 `payload` 里，那种写法在 v1 下会因缺少顶层 `tool_name` / `kind` / `round` 而被丢弃，只有 legacy（无 `version`）解析才接受嵌套的 `payload`。源码注释写明上游目前没有 v1 的生产者（"upstream has no producer yet"）。

```json
{
  "version": "1",
  "run_id": "run-coder-07",
  "step_id": "step-impl",
  "blocks": [
    // text：必须有字符串 text
    { "type": "text", "text": "已完成表单校验重写，单测 12/12 通过。" },

    // thinking：必须有字符串 content
    { "type": "thinking", "content": "先看现有校验逻辑，再决定是否抽公共函数。" },

    // tool_call：必须有非空字符串 tool_name；arguments 必须是对象（否则按 {}）；
    // status ∈ pending | running | succeeded | failed（其它或缺省 → running）；
    // 可选 tool_call_id（非空字符串）、started_at / finished_at（number）、result（任意）
    { "type": "tool_call", "tool_name": "execute_shell_command", "arguments": { "command": "pnpm test login" },
      "status": "succeeded", "tool_call_id": "call-001", "result": "12 passed", "started_at": 1764489600000, "finished_at": 1764489601200 },

    // confirmation：必须有非空字符串 tool_name 与 confirmation_id；
    // 带 question / options / questions 任一 → 干预卡，否则 → 审批卡（见 8.3 第 11 条的问题）
    // 可选：parameters(string)、external_files(string)、expires_at(number)、multi_select(true)、
    //       options[{ id, label, description?, recommended? }]、
    //       questions[{ id?, question, options?, multi_select? }]、answer_schema(object)、requested_of(string)
    { "type": "confirmation", "tool_name": "ask_human", "confirmation_id": "conf-1",
      "question": "发布策略选哪种？",
      "options": [ { "id": "bluegreen", "label": "蓝绿发布", "recommended": true }, { "id": "canary", "label": "金丝雀", "description": "先 10% 流量" } ] },

    // error：kind ∈ cancelled | failed | quiet，title 必须是字符串
    { "type": "error", "kind": "failed", "title": "Worker 容器异常崩溃退出" },

    // review.report：round 为 ≥ 1 的有限数；verdict ∈ pass | revision_needed | blocked；
    // issues 至少一条合法项 { id, severity ∈ blocker | suggestion, anchor?, repro?, owner_node? }；
    // 可选 title、summary、project_id
    { "type": "review.report", "round": 1, "verdict": "revision_needed", "title": "登录页重构审查", "summary": "1 阻断 1 建议",
      "project_id": "proj-login",
      "issues": [ { "id": "i1", "severity": "blocker", "anchor": "src/login/form.tsx:42", "repro": "空密码提交未拦截", "owner_node": "s2" },
                  { "id": "i2", "severity": "suggestion", "anchor": "src/login/styles.css" } ] }
  ]
}
```

- 流式：`text` / `thinking` 块的 `isStreaming` = 块自带 `isStreaming === true`，或（消息处于流式中且块没有 `isStreaming` 键）；`tool_call` 仅在消息流式中且 `status === 'running'` 时为流式。
- 未知 `type` 的块被跳过。
- 工具卡状态显示（`views/toolcalls/tool-call-card.tsx`）：`success` / `succeeded` → 完成；`error` / `failed` → 失败；`running` / `in_progress` → 进行中；`pending` 的显示「未确定」。
- 运行结束块（`run-ending-note.tsx`）：`quiet` → 灰色单行；`cancelled` → 琥珀色条；`failed` → 红色条；显示 `title`。
- 干预卡的答复正文（`intervention-card.tsx` 的 `composeAnswerText`）：`【干预答复】\nA1：<选中项 label 用「、」连接 | 自由文本 | （未作答）>\nA2：…`。
- 同一 run 的多条消息也可以不用信封，只在 content 顶层放 `"org.agentteams.run_id": "<id>"`（`readAgentRunId`：先读 `org.agentteams.run.run_id`，再读它）。

#### 8.4.2 agentscope Message repr（runtime `copaw`）

正文里出现 `object='message' … metadata={}` 的 Python repr 转储（起始 `/(?:sequence_number=\S+\s+)?object='message'\s/`，结束标记 `metadata={}`）即按此解析，一条正文可含多段。下面四种逐字取自测试夹具（`src/lib/a2ui/agent-repr.test.ts`、`normalize-runtime-matrix.test.ts`），种子原样使用：

```text
// type='reasoning' → thinking 块
sequence_number=12 object='message' status='completed' error=None id='msg_aaa' type='reasoning' role='assistant' content=[TextContent(sequence_number=None, object='content', status=None, error=None, type='text', index=0, delta=None, msg_id='msg_aaa', text='先分析需求，再给出方案。')] code=None message=None usage=None metadata={}

// type='function_call' → tool_call 块 { tool_name: 'read_file', arguments: '{"path": "~/SOUL.md"}', status: 'success' }；status='in_progress' → 运行中
sequence_number=13 object='message' status='completed' error=None id='msg_bbb' type='function_call' role='assistant' content=[DataContent(sequence_number=None, object='content', status=None, error=None, type='data', index=0, delta=None, msg_id='msg_bbb', data={'call_id': 'call_1', 'name': 'read_file', 'arguments': '{"path": "~/SOUL.md"}'})] code=None message=None usage=None metadata={}

// type='function_call_output' → tool_call 块 { tool_name: 'read_file', result: '# SOUL\n内容', status: 'success' }（\n 是 Python 字符串里的字面反斜杠 n）
sequence_number=14 object='message' status='completed' error=None id='msg_ccc' type='function_call_output' role='assistant' content=[DataContent(sequence_number=None, object='content', status=None, error=None, type='data', index=0, delta=None, msg_id='msg_ccc', data={'call_id': 'call_1', 'name': 'read_file', 'output': '# SOUL\n内容'})] code=None message=None usage=None metadata={}

// type='message' → text 块（取非空 TextContent 的 text）
sequence_number=88 object='message' status='completed' error=None id='msg_3474e5b2-5d0f-4f3e-bea5-05997607507b' type='message' role='assistant' content=[TextContent(sequence_number=None, object='content', status=None, error=None, type='text', index=0, delta=None, msg_id='msg_3474e5b2-5d0f-4f3e-bea5-05997607507b', text='好的！既然你让我自由发挥，那我就给自己定个实用的人设，有需要随时调整。'), TextContent(sequence_number=None, object='content', status=None, error=None, type='text', index=1, delta=None, msg_id='msg_3474e5b2-5d0f-4f3e-bea5-05997607507b', text='')] code=None message=None usage=None metadata={}
```

repr 文本在回合里不算「可作答文本」；回合里没有别的文本时才退而选它作回答。

#### 8.4.3 其它正文约定格式

| 形态 | 线上格式（正文原文） | 结果 |
|---|---|---|
| Tool Guard 审批 | 见下方代码块；必须同时含 `Waiting for approval / 等待审批` 与 `Type /approve to approve, or send any message to deny.`。字段：`Tool / 工具: <name>`、`Triggered by / 触发来源: <text>`、`Parameters / 参数:` 起到 `💡` / `⚠️` / `❌` 或正文结尾、`Files outside workspace:` 起到 `⚠️` / `❌` 或结尾 | 审批卡 `工具审批 - <toolName>`，按钮 批准 / 拒绝，答复正文 `/approve` / `拒绝`；待办 id = `${roomId}:${eventId}` |
| 团队管理员选择 | ```` ```team-admin\n{"confirmation_id":"…","question":"…","options":[{"id":"…","label":"…"}]}\n``` ````（仅非自己发送；`options` 为空或 JSON 非法 → 保持为文本）；围栏前后的文字保留为文本块 | 干预卡，`tool_name` 固定为 `select_team_admin`（推荐项不预选）；提交后的附加副作用「未确定」 |
| Hermes 工具调用 | ```` 🔧 **web_search**\n```json\n{"query":"发布状态"}\n``` ````（围栏语言标记可有可无；匹配正则见 6.4.3 表第 9 行） | 工具卡；围栏前后的文字保留为文本块 |
| 思考（非 copaw） | `Thinking:\n\n<内容>`；或 `m.notice` 且正文非占位、非工具关键字；或 `<details class="thinking">…</details>` | 思考块 |
| 低置信度工具 | `m.notice`，正文匹配 `/\b(tool\|calling\|invoking)\b/i`，如 `calling list_workers`、`tool: web_search` | 工具卡 |
| 占位 | 正文匹配 `/^处理中[.。…]*$/`（夹具中为 `m.notice` + `处理中...`） | 占位态，不能并入别的回合 |
| 运行结束哨兵 | 正文整体等于 `已取消` / `处理异常` / `已处理`（通常是对占位消息的 `m.replace` 终稿） | `任务已取消` / `任务异常` / `已处理（无回复）` |
| 旧式卡片 | ```` ```card\n{"type":"tool_call","tool_name":"read_file","status":"success"}\n``` ````（有 `type === 'tool_call'` 或 `tool_name` → 工具卡，否则通用卡；通用卡的字段「未确定」） | 工具卡 / 通用卡 |
| A2UI | ```` ```a2ui\n<JSON 对象或数组>\n``` ```` 或 `formatted_body` 里的 `<!--a2ui:<JSON>-->`；catalog id `agentteams-chat`，版本 `v0.9`，自定义组件 `ThinkingBlock`、`ToolCallBlock`、`StreamingText`、`MarkdownBlock`、`CollapsibleBlock`、`StatusBadge`（外加 basic catalog） | A2UI surface；JSON 非法 → 该段保留为文本；流式中未闭合 → 「正在生成交互内容...」 |
| 长消息 | `content['com.agentteams.long_message'] = { "version": 1, "url": "mxc://…", "filename": "…", "mimetype": "…" }` + 正文末尾脚注 `<单条 Matrix 消息已按安全长度截断，完整内容已缓存为 Matrix 附件：<filename>，附件地址：<mxc>。>` | 正文（脚注被剥除）+ 全文附件卡 |
| 附件关系 | `{ "msgtype": "m.file", "body": "full-log.md", "url": "mxc://…", "info": { "mimetype": "text/markdown" }, "m.relates_to": { "rel_type": "com.agentteams.attachment", "event_id": "<目标>" } }` | 见 8.3 第 12 条 |
| 文件引用 | `content['com.agentteams.file_refs'] = { "refs": [...] }` + 正文后缀（格式见 1.14 示例 (i)，由 `withFileReferences` 生成；后缀与 refs 逐字对应时显示时被隐藏） | 引用 chips |
| 工作流卡片 | `content['agentteams.workflow']`（字段见 6.4.3 表第 1 行）。状态归一：`completed` / `success` / `done` → 已完成；`failed` / `error` / `cancelled` / `canceled` → 失败；`in_progress` / `running` → 进行中；空 → 等待中；其它原样显示。`runId` 存在且 `payload.type !== 'workerflow'` 时卡片每 15000 ms 调 Controller 的项目工作流接口（`getProjectWorkflow(runId, { includeTasks: true })`）做实时覆盖，404 / 409 / 400 → 停止轮询并退回消息快照 | 工作流卡片 + 任务面板 |

Tool Guard 正文（逐字取自 `src/lib/hitl-inbox.test.ts`；其中的符号是解析用的分隔符，不可省略 `💡` 行，否则 `Parameters` 会一直匹配到正文结尾）：

```text
⏳ Waiting for approval / 等待审批

Tool / 工具: execute_shell_command
Triggered by / 触发来源: Tool Guard / 工具护栏
Parameters / 参数:
{ "command": "ls" }

💡 Triggered by tool guardrails
Type /approve to approve, or send any message to deny.
```

真实 Tool Guard 消息除上述正则约束外的完整格式、真实生命周期通知的完整措辞「未确定」（只有正则与测试夹具可依）。

### 8.5 种子夹具

读法：

- 事件缺省 `type` 为 `m.room.message`；`ago_s` 见 8.3；`{ "$ts": n }` 装载时替换为 `boot_ms + n`。
- 每个房间的 `state` 由 mock 按 `creator` / `name` / `members` 生成：`m.room.create`、`m.room.name`（`name` 非 null 时）、每个成员一条 `m.room.member`（`content: { membership, displayname }`）。状态事件的时间戳取该房间最早消息之前。
- `read[userId]`：`receipt` = 该用户最新 `m.read` 回执指向的事件；`fully_read` = 1.9 返回的 `event_id`（缺省 → 404 `M_NOT_FOUND`）；`unread` = `[notification_count, highlight_count]` 的初始值，之后按 6.6 的规则增减。未列出的成员按「全部已读、无读标记」处理。
- 运行期新产生的事件 id 用 `$ev_<全局序号>`，上传的媒体 id 用 `up_<序号>`，不与种子 id 冲突。
- `/joined-rooms` 按本节房间出现顺序返回。

#### 8.5.1 用户

```json
{
  "server_name": "agentteams.local",
  "homeserver": "http://agentteams-controller:6167",
  "users": [
    // 人类用户：可登录（1.1 / 2.1）。密码校验规则由 mock 实现者决定（建议任意非空密码通过）。
    { "user_id": "@admin:agentteams.local",    "displayname": "Admin",    "kind": "human", "dashboard_level": 3, "access_token": "mock_tok_admin_0001", "device_id": "MOCKDEVADMIN1" },
    { "user_id": "@alice:agentteams.local",    "displayname": "Alice",    "kind": "human", "dashboard_level": 2, "access_token": "mock_tok_alice_0001", "device_id": "MOCKDEVALICE1" },
    { "user_id": "@observer:agentteams.local", "displayname": "Observer", "kind": "human", "dashboard_level": 1, "access_token": "mock_tok_observer_0001", "device_id": "MOCKDEVOBSRV1" },
    // 机器人：不可登录，只作为事件发送者；runtime 必须与 8.2 的 Controller 夹具一致
    { "user_id": "@manager:agentteams.local",    "displayname": "manager",    "kind": "manager", "runtime": "openclaw" },
    { "user_id": "@alpha-lead:agentteams.local", "displayname": "alpha-lead", "kind": "worker",  "runtime": "qwenpaw" },
    { "user_id": "@coder:agentteams.local",      "displayname": "coder",      "kind": "worker",  "runtime": "openclaw" },
    { "user_id": "@reviewer:agentteams.local",   "displayname": "reviewer",   "kind": "worker",  "runtime": "copaw" },
    { "user_id": "@tester:agentteams.local",     "displayname": "tester",     "kind": "worker",  "runtime": "hermes" },
    { "user_id": "@beta-lead:agentteams.local",  "displayname": "beta-lead",  "kind": "worker",  "runtime": "openclaw" }
  ]
}
```

各账号登录后的预期列表（由 8.1 的规则推出）：

| 账号 | 「助手」 | 「我的团队」 | 邀请 | 仅深链可达 |
|---|---|---|---|---|
| admin（L3） | 平台助手（`!ops`）、Alpha 团队助手（`!alpha-lead-dm`） | alpha 团队房间、登录页重构 | beta 团队房间 | `!coder`、`!alice-notes`、`!lobby` |
| alice（L2） | 空 | alpha 团队房间、登录页重构 | 无 | `!alice-notes`、`!lobby` |
| observer（L1） | 空 | 空 | 无 | `!lobby` |

#### 8.5.2 媒体

```json
{
  "media": [
    // 1x1 RGBA PNG，70 字节（各 chunk CRC 已校验）
    { "mxc": "mxc://agentteams.local/seedImgLogin01", "filename": "login-after.png", "content_type": "image/png",
      "base64": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==" },
    // 下载验收只比对字节与 Content-Type；内容不是可渲染的 PDF
    { "mxc": "mxc://agentteams.local/seedPdfReport01", "filename": "验收报告.pdf", "content_type": "application/pdf",
      "text": "%PDF-1.4\n% agentteams mock seed: acceptance report\n%%EOF\n" },
    { "mxc": "mxc://agentteams.local/seedHtmlPreview01", "filename": "preview.html", "content_type": "text/html; charset=utf-8",
      "text": "<!doctype html><html><head><meta charset=\"utf-8\"><title>登录页预览</title></head><body><h1>登录页预览</h1><p>seed</p></body></html>" },
    { "mxc": "mxc://agentteams.local/seedLongMsg01", "filename": "full-reply.md", "content_type": "text/markdown; charset=utf-8",
      "text": "# 完整变更说明\n\n1. 重写表单校验\n2. 补充 12 条单测\n3. 修复 Safari 白屏\n" },
    { "mxc": "mxc://agentteams.local/seedLogTxt01", "filename": "full-log.txt", "content_type": "text/plain; charset=utf-8",
      "text": "[12:00:01] pnpm test login\n[12:00:09] 12 passed\n" }
  ]
}
```

#### 8.5.3 `!ops:agentteams.local`（平台助手，`manager` / `operations`）

覆盖：Markdown（表格、任务列表、引用）、代码块、Mermaid、公式、`run_id` 回合（思考 + 低置信度工具 + 回答）、过期的团队管理员选择卡、待处理的 Tool Guard 审批卡。

```json
{
  "room_id": "!ops:agentteams.local", "name": null, "creator": "@manager:agentteams.local",
  "members": ["@admin:agentteams.local", "@manager:agentteams.local"],
  "read": { "@admin:agentteams.local": { "receipt": "$ops_0013", "fully_read": "$ops_0013", "unread": [1, 0] } },
  "events": [
    { "id": "$ops_0001", "sender": "@admin:agentteams.local", "ago_s": 86400, "content": { "msgtype": "m.text", "body": "列一下当前所有 Worker 的状态" } },
    // Markdown：标题、GFM 表格、任务列表、引用。无 formatted_body。
    { "id": "$ops_0002", "sender": "@manager:agentteams.local", "ago_s": 86380, "content": { "msgtype": "m.text",
      "body": "## Worker 状态\n\n| Worker | Runtime | 状态 |\n|---|---|---|\n| coder | openclaw | Running |\n| reviewer | copaw | Running |\n| tester | hermes | Sleeping |\n\n- [x] 已同步团队 `alpha`\n- [ ] 待同步团队 `beta`\n\n> 数据来自 Controller 快照。" } },
    { "id": "$ops_0003", "sender": "@admin:agentteams.local", "ago_s": 86000, "content": { "msgtype": "m.text", "body": "给个健康检查脚本" } },
    // 代码块（bash + json）
    { "id": "$ops_0004", "sender": "@manager:agentteams.local", "ago_s": 85980, "content": { "msgtype": "m.text",
      "body": "保存为 `check.sh` 后执行。\n\n```bash\n#!/usr/bin/env bash\nset -euo pipefail\ncurl -fsS \"$CONTROLLER_URL/healthz\" && echo OK\n```\n\n返回示例。\n\n```json\n{ \"status\": \"ok\", \"workers\": 3 }\n```" } },
    { "id": "$ops_0005", "sender": "@admin:agentteams.local", "ago_s": 85000, "content": { "msgtype": "m.text", "body": "画一下消息链路" } },
    // Mermaid
    { "id": "$ops_0006", "sender": "@manager:agentteams.local", "ago_s": 84980, "content": { "msgtype": "m.text",
      "body": "消息链路。\n\n```mermaid\nsequenceDiagram\n  participant U as 用户\n  participant D as Dashboard\n  participant M as Matrix\n  participant W as Worker\n  U->>D: 发送消息\n  D->>M: PUT /send\n  M-->>W: sync\n  W-->>M: 回复\n  M-->>D: sync\n```" } },
    { "id": "$ops_0007", "sender": "@admin:agentteams.local", "ago_s": 84000, "content": { "msgtype": "m.text", "body": "同步失败后的退避时间怎么算" } },
    // 公式（行内 $…$ 与块级 $$…$$）
    { "id": "$ops_0008", "sender": "@manager:agentteams.local", "ago_s": 83980, "content": { "msgtype": "m.text",
      "body": "第 $n$ 次连续失败后的等待时间为 $t_n = \\min(1000 \\cdot 2^{n}, 5000)$ 毫秒。\n\n$$\nT_{total} = \\sum_{n=1}^{N} t_n\n$$" } },
    { "id": "$ops_0009", "sender": "@admin:agentteams.local", "ago_s": 7300, "content": { "msgtype": "m.text", "body": "检查一下 alpha 团队的 Worker" } },
    // 以下三条共享 run_id → 折叠为一个回合：过程区（思考 1、工具 1）+ 回答（$ops_0012），状态 finalized
    { "id": "$ops_0010", "sender": "@manager:agentteams.local", "ago_s": 7290, "content": { "msgtype": "m.text",
      "body": "Thinking:\n\n需要先列出 Worker，再逐个检查容器状态。", "org.agentteams.run_id": "run-ops-01" } },
    { "id": "$ops_0011", "sender": "@manager:agentteams.local", "ago_s": 7280, "content": { "msgtype": "m.notice",
      "body": "calling list_workers", "org.agentteams.run_id": "run-ops-01" } },
    { "id": "$ops_0012", "sender": "@manager:agentteams.local", "ago_s": 7270, "content": { "msgtype": "m.text",
      "body": "alpha 团队共 3 个 Worker：coder、reviewer 运行中，tester 已休眠。", "org.agentteams.run_id": "run-ops-01" } },
    // 团队管理员选择 → 文本块 + 干预卡（select_team_admin）。事件早于 30 分钟且无 expires_at → 打开即「已过期」
    { "id": "$ops_0013", "sender": "@manager:agentteams.local", "ago_s": 7200, "content": { "msgtype": "m.text",
      "body": "beta 团队还没有管理员。\n\n```team-admin\n{\"confirmation_id\":\"admin-beta-1\",\"question\":\"选择 beta 团队管理员\",\"options\":[{\"id\":\"alice\",\"label\":\"Alice（alice）\"},{\"id\":\"admin\",\"label\":\"Admin（admin）\"}]}\n```" } },
    // Tool Guard 审批卡（待处理）。待办 id = "!ops:agentteams.local:$ops_0014"。
    // 本房间 workerMatrixUserIds 为空 → 点击批准发出的正文就是 "/approve"，并带 m.relates_to { rel_type: "m.reference", event_id: "$ops_0014" }
    { "id": "$ops_0014", "sender": "@manager:agentteams.local", "ago_s": 600, "content": { "msgtype": "m.text",
      "body": "⏳ Waiting for approval / 等待审批\n\nTool / 工具: execute_shell_command\nTriggered by / 触发来源: Tool Guard / 工具护栏\nParameters / 参数:\n{ \"command\": \"kubectl rollout restart deploy/login -n alpha\" }\n\n💡 Triggered by tool guardrails\nType /approve to approve, or send any message to deny." } }
  ]
}
```

#### 8.5.4 `!alpha-lead-dm:agentteams.local`（Alpha 团队助手，`manager` / `leader`）

覆盖：qwenpaw 回合（占位根 + 自己的话题过程 + 根的 `m.replace` 终稿）、已答复的干预卡、待处理的多问题干预卡（含多选、`requested_of`、显式 `expires_at`）。

```json
{
  "room_id": "!alpha-lead-dm:agentteams.local", "name": null, "creator": "@manager:agentteams.local",
  "members": ["@admin:agentteams.local", "@alpha-lead:agentteams.local"],
  "read": { "@admin:agentteams.local": { "receipt": "$lead_0008", "fully_read": "$lead_0008", "unread": [1, 0] } },
  "events": [
    // Leader 房间里客户端自动加 "@alpha-lead " 前缀（1.14）
    { "id": "$lead_0001", "sender": "@admin:agentteams.local", "ago_s": 5400, "content": { "msgtype": "m.text", "body": "@alpha-lead 安排一下登录页重构的发布",
      "format": "org.matrix.custom.html", "formatted_body": "<a href=\"https://matrix.to/#/%40alpha-lead%3Aagentteams.local\">alpha-lead</a> 安排一下登录页重构的发布" } },
    // qwenpaw：占位根
    { "id": "$lead_0002", "sender": "@alpha-lead:agentteams.local", "ago_s": 5395, "content": { "msgtype": "m.notice", "body": "处理中..." } },
    // 根发送者自己的话题回复 → 留在主列表并入同一回合的过程区
    { "id": "$lead_0003", "sender": "@alpha-lead:agentteams.local", "ago_s": 5390, "content": { "msgtype": "m.notice",
      "body": "Thinking:\n\n先确认发布窗口，再拆分任务。", "m.relates_to": { "rel_type": "m.thread", "event_id": "$lead_0002" } } },
    { "id": "$lead_0004", "sender": "@alpha-lead:agentteams.local", "ago_s": 5385, "content": { "msgtype": "m.notice",
      "body": "tool: web_search", "m.relates_to": { "rel_type": "m.thread", "event_id": "$lead_0002" } } },
    // 根的终稿修订 → 回答 = 根（qwenpaw 的 answer 策略是 root），回合 finalized；根显示「已编辑」、revisionCount 1
    { "id": "$lead_0005", "sender": "@alpha-lead:agentteams.local", "ago_s": 5370, "content": { "msgtype": "m.text",
      "body": "* 发布计划已拟定：周四 20:00 灰度 10%，周五全量。",
      "m.new_content": { "msgtype": "m.text", "body": "发布计划已拟定：周四 20:00 灰度 10%，周五全量。" },
      "m.relates_to": { "rel_type": "m.replace", "event_id": "$lead_0002" } } },
    // 干预卡（单问题、带推荐项）。已被下一条答复 → 对 admin 显示「已答复」
    { "id": "$lead_0006", "sender": "@alpha-lead:agentteams.local", "ago_s": 5000, "content": { "msgtype": "m.text",
      "body": "发布策略选哪种？蓝绿发布 / 金丝雀",
      "org.agentteams.run": { "version": "1", "run_id": "run-lead-01", "blocks": [
        { "type": "confirmation", "tool_name": "ask_human", "confirmation_id": "conf-seed-answered",
          "question": "发布策略选哪种？",
          "options": [ { "id": "bluegreen", "label": "蓝绿发布", "recommended": true }, { "id": "canary", "label": "金丝雀", "description": "先 10% 流量" } ],
          "expires_at": { "$ts": 86400000 } } ] } } },
    // 用户答复：正文前缀 "@alpha-lead " 由 buildConfirmationReply 加上（本房间 workerMatrixUserIds = [leader]）。
    // 真实客户端还会带 format / formatted_body（提及链接），种子省略。
    { "id": "$lead_0007", "sender": "@admin:agentteams.local", "ago_s": 4900, "content": { "msgtype": "m.text",
      "body": "@alpha-lead 【干预答复】\nA1：蓝绿发布",
      "m.relates_to": { "rel_type": "m.reference", "event_id": "$lead_0006" } } },
    { "id": "$lead_0008", "sender": "@alpha-lead:agentteams.local", "ago_s": 4880, "content": { "msgtype": "m.text", "body": "收到，按蓝绿发布执行。" } },
    // 干预卡（两个问题，第二个多选；指定由 admin 答复；24 小时后过期）→ 待处理，计入待办
    { "id": "$lead_0009", "sender": "@alpha-lead:agentteams.local", "ago_s": 900, "content": { "msgtype": "m.text",
      "body": "需要你确认两件事：灰度比例、通知范围。",
      "org.agentteams.run": { "version": "1", "run_id": "run-lead-02", "blocks": [
        { "type": "confirmation", "tool_name": "ask_human", "confirmation_id": "conf-seed-pending",
          "questions": [
            { "id": "q1", "question": "灰度比例选多少？",
              "options": [ { "id": "p10", "label": "10%", "recommended": true }, { "id": "p30", "label": "30%" }, { "id": "p50", "label": "50%" } ] },
            { "id": "q2", "question": "需要通知哪些人？", "multi_select": true,
              "options": [ { "id": "alice", "label": "Alice" }, { "id": "oncall", "label": "值班运维" } ] }
          ],
          "requested_of": "@admin:agentteams.local",
          "expires_at": { "$ts": 86400000 } } ] } } }
  ]
}
```

#### 8.5.5 `!alpha-team:agentteams.local`（团队房间）

覆盖：提及（`formatted_body`）、行内回复、`m.emote`、用户编辑、可供删除测试的消息、生命周期通知、话题回复（折叠为「1 条回复」）、未读 2、未读分隔线、他人回执。与 6.3.1 的示例一致（7 名成员）。

```json
{
  "room_id": "!alpha-team:agentteams.local", "name": "alpha 团队房间", "creator": "@manager:agentteams.local",
  "members": ["@admin:agentteams.local", "@alice:agentteams.local", "@manager:agentteams.local", "@alpha-lead:agentteams.local",
              "@coder:agentteams.local", "@reviewer:agentteams.local", "@tester:agentteams.local"],
  "read": {
    "@admin:agentteams.local": { "receipt": "$alpha_0006", "fully_read": "$alpha_0006", "unread": [2, 0] },
    "@alice:agentteams.local": { "receipt": "$alpha_0007", "fully_read": "$alpha_0007", "unread": [1, 0] }
  },
  "events": [
    // 提及：有 formatted_body → 走 HTML 渲染分支
    { "id": "$alpha_0001", "sender": "@alice:agentteams.local", "ago_s": 7200, "content": { "msgtype": "m.text",
      "body": "@coder 登录页在 Safari 下白屏，麻烦看一下", "format": "org.matrix.custom.html",
      "formatted_body": "<a href=\"https://matrix.to/#/%40coder%3Aagentteams.local\">coder</a> 登录页在 Safari 下白屏，麻烦看一下" } },
    // 行内回复
    { "id": "$alpha_0002", "sender": "@coder:agentteams.local", "ago_s": 7140, "content": { "msgtype": "m.text",
      "body": "收到，正在排查。", "m.relates_to": { "m.in_reply_to": { "event_id": "$alpha_0001" } } } },
    { "id": "$alpha_0003", "sender": "@admin:agentteams.local", "ago_s": 7000, "content": { "msgtype": "m.emote", "body": "正在围观" } },
    // 用户编辑：原消息 + m.replace。显示「修复后请同步到 staging 和 preprod」+ 已编辑
    { "id": "$alpha_0004", "sender": "@admin:agentteams.local", "ago_s": 6900, "content": { "msgtype": "m.text", "body": "修复后请同步到 staging" } },
    { "id": "$alpha_0004_e1", "sender": "@admin:agentteams.local", "ago_s": 6880, "content": { "msgtype": "m.text",
      "body": "* 修复后请同步到 staging 和 preprod",
      "m.new_content": { "msgtype": "m.text", "body": "修复后请同步到 staging 和 preprod" },
      "m.relates_to": { "rel_type": "m.replace", "event_id": "$alpha_0004" } } },
    // 留给删除测试（6.9 的示例删的就是它）
    { "id": "$alpha_0005", "sender": "@admin:agentteams.local", "ago_s": 6600, "content": { "msgtype": "m.text", "body": "临时口令 123456（稍后删除）" } },
    // 生命周期通知 → 状态行
    { "id": "$alpha_0006", "sender": "@manager:agentteams.local", "ago_s": 3700, "content": { "msgtype": "m.text",
      "body": "Worker tester container has been automatically paused due to idle timeout. It will be automatically resumed when a task is assigned." } },
    { "id": "$alpha_0007", "sender": "@coder:agentteams.local", "ago_s": 3600, "content": { "msgtype": "m.text", "body": "登录页已修复，见 PR #12" } },
    // 话题回复：回复者 ≠ 根发送者 → 不进主列表，$alpha_0007 显示「1 条回复」
    { "id": "$alpha_0008", "sender": "@reviewer:agentteams.local", "ago_s": 3540, "content": { "msgtype": "m.text",
      "body": "LGTM", "m.relates_to": { "rel_type": "m.thread", "event_id": "$alpha_0007" } } }
  ]
}
```

admin 进入该房间：未读分隔线落在 `$alpha_0006` 之后；滚到底后 `POST /receipt`（目标 `$alpha_0007`，最新的非话题事件）与 `PUT /read-marker`（目标 `$alpha_0008`，最新原始事件）。

#### 8.5.6 `!proj-login:agentteams.local`（项目房间）

覆盖：工作流卡片、v1 结构化块（思考 + 成功 / 失败工具 + 文本）、图片 / PDF / HTML 文件、hermes 回合、copaw repr 回合、审查报告、附件关系、长消息附件、文件引用、A2UI（回合内）、结构化错误块、运行结束哨兵、旧式卡片与 `<details>` 思考、提及带来的高亮未读。

```json
{
  "room_id": "!proj-login:agentteams.local", "name": "登录页重构", "creator": "@alpha-lead:agentteams.local",
  "members": ["@admin:agentteams.local", "@alice:agentteams.local", "@alpha-lead:agentteams.local",
              "@coder:agentteams.local", "@reviewer:agentteams.local", "@tester:agentteams.local"],
  "read": {
    "@admin:agentteams.local": { "receipt": "$proj_0021", "fully_read": "$proj_0021", "unread": [3, 1] },
    "@alice:agentteams.local": { "receipt": "$proj_0022", "fully_read": "$proj_0022", "unread": [2, 0] }
  },
  "events": [
    // 工作流卡片 + 任务面板条目。runId 等于 Controller 的 project_id（8.2）
    { "id": "$proj_0001", "sender": "@alpha-lead:agentteams.local", "ago_s": 10800, "content": { "msgtype": "m.text", "body": "工作流启动",
      "agentteams.workflow": {
        "title": "登录页重构", "status": "in_progress", "runId": "proj-login",
        "subagents": [
          { "name": "coder", "status": "completed", "summary": "重写表单校验", "deliverableCount": 2 },
          { "name": "reviewer", "status": "running" },
          { "name": "tester", "status": "" }
        ],
        "steps": [
          { "id": "s1", "title": "规划", "status": "completed" },
          { "id": "s2", "title": "实现", "status": "completed", "assignedTo": "coder", "dependsOn": ["s1"] },
          { "id": "s3", "title": "评审", "status": "running", "assignedTo": "reviewer", "dependsOn": ["s2"] },
          { "id": "s4", "title": "测试", "status": "", "assignedTo": "tester", "dependsOn": ["s3"] }
        ] } } },
    // v1 结构化块：一条消息即一个回合。过程区：思考 1、工具 2（1 成功 1 失败）；回答：text 块
    { "id": "$proj_0002", "sender": "@coder:agentteams.local", "ago_s": 10700, "content": { "msgtype": "m.text", "body": "已完成表单校验重写，单测 12/12 通过。",
      "org.agentteams.run": { "version": "1", "run_id": "run-coder-07", "step_id": "s2", "blocks": [
        { "type": "thinking", "content": "先看现有校验逻辑，再决定是否抽公共函数。" },
        { "type": "tool_call", "tool_name": "read_file", "arguments": { "path": "src/legacy/login.js" }, "status": "failed",
          "tool_call_id": "call-001", "result": "ENOENT: no such file or directory" },
        { "type": "tool_call", "tool_name": "execute_shell_command", "arguments": { "command": "pnpm test login" }, "status": "succeeded",
          "tool_call_id": "call-002", "result": "12 passed", "started_at": { "$ts": -10705000 }, "finished_at": { "$ts": -10701000 } },
        { "type": "text", "text": "已完成表单校验重写，单测 12/12 通过。" } ] } } },
    // 图片
    { "id": "$proj_0003", "sender": "@coder:agentteams.local", "ago_s": 10400, "content": { "msgtype": "m.image", "body": "login-after.png",
      "url": "mxc://agentteams.local/seedImgLogin01", "info": { "mimetype": "image/png", "size": 70, "w": 1, "h": 1 } } },
    // 普通文件（下载）
    { "id": "$proj_0004", "sender": "@alice:agentteams.local", "ago_s": 10200, "content": { "msgtype": "m.file", "body": "验收报告.pdf",
      "url": "mxc://agentteams.local/seedPdfReport01", "info": { "mimetype": "application/pdf", "size": 57 } } },
    // HTML 文件 → 内联预览（fetch）
    { "id": "$proj_0005", "sender": "@coder:agentteams.local", "ago_s": 10000, "content": { "msgtype": "m.file", "body": "preview.html",
      "url": "mxc://agentteams.local/seedHtmlPreview01", "info": { "mimetype": "text/html", "size": 141 } } },
    // hermes：连续三条顶层消息折叠为一个回合（思考 → 工具 → 回答）
    { "id": "$proj_0006", "sender": "@tester:agentteams.local", "ago_s": 9000, "content": { "msgtype": "m.notice", "body": "正在整理思路，然后给出结论" } },
    { "id": "$proj_0007", "sender": "@tester:agentteams.local", "ago_s": 8990, "content": { "msgtype": "m.text",
      "body": "🔧 **web_search**\n```json\n{\"query\":\"Safari 17 白屏 polyfill\"}\n```" } },
    { "id": "$proj_0008", "sender": "@tester:agentteams.local", "ago_s": 8980, "content": { "msgtype": "m.text", "body": "回归通过：Chrome、Safari、Firefox 三端登录正常。" } },
    // copaw：四条 repr（思考 → 工具调用 → 工具输出 → 文本），折叠为一个回合；正文逐字取自 8.4.2
    { "id": "$proj_0009", "sender": "@reviewer:agentteams.local", "ago_s": 8000, "content": { "msgtype": "m.text",
      "body": "sequence_number=12 object='message' status='completed' error=None id='msg_aaa' type='reasoning' role='assistant' content=[TextContent(sequence_number=None, object='content', status=None, error=None, type='text', index=0, delta=None, msg_id='msg_aaa', text='先分析需求，再给出方案。')] code=None message=None usage=None metadata={}" } },
    { "id": "$proj_0010", "sender": "@reviewer:agentteams.local", "ago_s": 7995, "content": { "msgtype": "m.text",
      "body": "sequence_number=13 object='message' status='completed' error=None id='msg_bbb' type='function_call' role='assistant' content=[DataContent(sequence_number=None, object='content', status=None, error=None, type='data', index=0, delta=None, msg_id='msg_bbb', data={'call_id': 'call_1', 'name': 'read_file', 'arguments': '{\"path\": \"~/SOUL.md\"}'})] code=None message=None usage=None metadata={}" } },
    { "id": "$proj_0011", "sender": "@reviewer:agentteams.local", "ago_s": 7990, "content": { "msgtype": "m.text",
      "body": "sequence_number=14 object='message' status='completed' error=None id='msg_ccc' type='function_call_output' role='assistant' content=[DataContent(sequence_number=None, object='content', status=None, error=None, type='data', index=0, delta=None, msg_id='msg_ccc', data={'call_id': 'call_1', 'name': 'read_file', 'output': '# SOUL\\n内容'})] code=None message=None usage=None metadata={}" } },
    { "id": "$proj_0012", "sender": "@reviewer:agentteams.local", "ago_s": 7985, "content": { "msgtype": "m.text",
      "body": "sequence_number=88 object='message' status='completed' error=None id='msg_3474e5b2-5d0f-4f3e-bea5-05997607507b' type='message' role='assistant' content=[TextContent(sequence_number=None, object='content', status=None, error=None, type='text', index=0, delta=None, msg_id='msg_3474e5b2-5d0f-4f3e-bea5-05997607507b', text='好的！既然你让我自由发挥，那我就给自己定个实用的人设，有需要随时调整。'), TextContent(sequence_number=None, object='content', status=None, error=None, type='text', index=1, delta=None, msg_id='msg_3474e5b2-5d0f-4f3e-bea5-05997607507b', text='')] code=None message=None usage=None metadata={}" } },
    // 审查报告卡（不可折叠块 → 单独成块）
    { "id": "$proj_0013", "sender": "@reviewer:agentteams.local", "ago_s": 7800, "content": { "msgtype": "m.text", "body": "审查报告（第 1 轮）：需修订，1 阻断 1 建议。",
      "org.agentteams.run": { "version": "1", "run_id": "run-review-01", "blocks": [
        { "type": "review.report", "round": 1, "verdict": "revision_needed", "title": "登录页重构审查", "summary": "1 阻断 1 建议", "project_id": "proj-login",
          "issues": [
            { "id": "i1", "severity": "blocker", "anchor": "src/login/form.tsx:42", "repro": "空密码提交未拦截", "owner_node": "s2" },
            { "id": "i2", "severity": "suggestion", "anchor": "src/login/styles.css" } ] } ] } } },
    // 附件关系：目标 $proj_0002 在窗口内 → 本事件不单独显示，文件卡并入 $proj_0002
    { "id": "$proj_0014", "sender": "@coder:agentteams.local", "ago_s": 7700, "content": { "msgtype": "m.file", "body": "full-log.txt",
      "url": "mxc://agentteams.local/seedLogTxt01", "info": { "mimetype": "text/plain" },
      "m.relates_to": { "rel_type": "com.agentteams.attachment", "event_id": "$proj_0002" } } },
    // 长消息：正文（脚注被剥除）+ 全文附件卡（text/markdown → 可文本预览）
    { "id": "$proj_0015", "sender": "@coder:agentteams.local", "ago_s": 7500, "content": { "msgtype": "m.text",
      "body": "以下是完整变更说明的开头部分。\n\n<单条 Matrix 消息已按安全长度截断，完整内容已缓存为 Matrix 附件：full-reply.md，附件地址：mxc://agentteams.local/seedLongMsg01。>",
      "com.agentteams.long_message": { "version": 1, "url": "mxc://agentteams.local/seedLongMsg01", "filename": "full-reply.md", "mimetype": "text/markdown" } } },
    // 用户消息带文件引用：正文后缀与 refs 逐字对应 → 只显示「请按这个计划补测试」+ 引用 chip
    { "id": "$proj_0016", "sender": "@admin:agentteams.local", "ago_s": 7000, "content": { "msgtype": "m.text",
      "body": "请按这个计划补测试\n\n引用的工作空间文件（请读取这些指定文件，不要重新选择文件）：\n- 文件名：\"plan.md\"；Worker工作空间 \"coder\"；文件键：\"docs/plan.md\"",
      "com.agentteams.file_refs": { "refs": [ { "name": "plan.md", "key": "docs/plan.md", "size": 2048, "workspace": { "kind": "worker", "ownerName": "coder" } } ] } } },
    // A2UI（文本 + a2ui + 文本）。作为 coder 的回合：a2ui 与首段文本在过程区，末段文本为回答
    { "id": "$proj_0017", "sender": "@coder:agentteams.local", "ago_s": 6800, "content": { "msgtype": "m.text",
      "body": "发布前检查清单。\n\n```a2ui\n[{\"version\":\"v0.9\",\"createSurface\":{\"surfaceId\":\"chat-message\",\"catalogId\":\"agentteams-chat\"}},{\"version\":\"v0.9\",\"updateComponents\":{\"surfaceId\":\"chat-message\",\"components\":[{\"id\":\"root\",\"component\":\"MarkdownBlock\",\"content\":\"**发布检查**：构建通过，等待评审。\"}]}}]\n```\n\n清单已生成，评审通过后即可发布。" } },
    // 结构化错误块 → 红色「运行失败」条（不可折叠块 → 单独成块）
    { "id": "$proj_0018", "sender": "@coder:agentteams.local", "ago_s": 6500, "content": { "msgtype": "m.text", "body": "运行失败",
      "org.agentteams.run": { "version": "1", "run_id": "run-coder-08", "blocks": [ { "type": "error", "kind": "failed", "title": "Worker 容器异常崩溃退出" } ] } } },
    // 运行结束哨兵：占位 + 终稿「已取消」→「任务已取消」
    { "id": "$proj_0019", "sender": "@tester:agentteams.local", "ago_s": 6000, "content": { "msgtype": "m.notice", "body": "处理中..." } },
    { "id": "$proj_0019_r1", "sender": "@tester:agentteams.local", "ago_s": 5990, "content": { "msgtype": "m.text", "body": "* 已取消",
      "m.new_content": { "msgtype": "m.text", "body": "已取消" }, "m.relates_to": { "rel_type": "m.replace", "event_id": "$proj_0019" } } },
    // 旧式卡片：文本 + 工具卡 + 文本（正文逐字取自 MessageBubble.test.tsx）
    { "id": "$proj_0020", "sender": "@coder:agentteams.local", "ago_s": 5500, "content": { "msgtype": "m.text",
      "body": "准备执行\n```card\n{\"type\":\"tool_call\",\"tool_name\":\"read_file\",\"status\":\"success\"}\n```\n执行完成" } },
    // 旧式思考块 + 回答文本
    { "id": "$proj_0021", "sender": "@coder:agentteams.local", "ago_s": 5200, "content": { "msgtype": "m.text",
      "body": "<details class=\"thinking\">先分析再回答</details>\n\n本次变更无需回滚。" } },
    // 以下三条对 admin 未读；$proj_0022 提及 admin → highlight
    { "id": "$proj_0022", "sender": "@alice:agentteams.local", "ago_s": 1200, "content": { "msgtype": "m.text", "body": "@admin 可以合并了吗",
      "format": "org.matrix.custom.html", "formatted_body": "<a href=\"https://matrix.to/#/%40admin%3Aagentteams.local\">admin</a> 可以合并了吗",
      "m.mentions": { "user_ids": ["@admin:agentteams.local"] } } },
    { "id": "$proj_0023", "sender": "@alpha-lead:agentteams.local", "ago_s": 600, "content": { "msgtype": "m.text", "body": "评审意见已处理完毕，等待管理员合并。" } },
    { "id": "$proj_0024", "sender": "@reviewer:agentteams.local", "ago_s": 300, "content": { "msgtype": "m.text", "body": "第 2 轮复审通过。" } }
  ]
}
```

该房间共 25 个事件：初始 sync 只下发最后 20 个（`$proj_0006` 起），更早的经 `/messages` 取得；`loadHistorical`（limit 30）能采到 `$proj_0001` 的工作流进任务面板。

#### 8.5.7 `!coder:agentteams.local`（Worker 房间，仅深链）

覆盖：已完成的流式链（占位 + 3 次修订）、文本启发式干预卡；也是脚本化 Agent 回复（9.3）的默认目标房间。

```json
{
  "room_id": "!coder:agentteams.local", "name": null, "creator": "@manager:agentteams.local",
  "members": ["@admin:agentteams.local", "@coder:agentteams.local"],
  "read": { "@admin:agentteams.local": { "receipt": "$coder_0004", "fully_read": "$coder_0004", "unread": [0, 0] } },
  "events": [
    { "id": "$coder_0001", "sender": "@admin:agentteams.local", "ago_s": 4000, "content": { "msgtype": "m.text", "body": "部署 staging" } },
    { "id": "$coder_0002", "sender": "@coder:agentteams.local", "ago_s": 3990, "content": { "msgtype": "m.notice", "body": "处理中..." } },
    { "id": "$coder_0002_r1", "sender": "@coder:agentteams.local", "ago_s": 3989, "content": { "msgtype": "m.text", "body": "* 部署已",
      "m.new_content": { "msgtype": "m.text", "body": "部署已", "org.agentteams.streaming": true },
      "m.relates_to": { "rel_type": "m.replace", "event_id": "$coder_0002" } } },
    { "id": "$coder_0002_r2", "sender": "@coder:agentteams.local", "ago_s": 3988, "content": { "msgtype": "m.text", "body": "* 部署已完成，",
      "m.new_content": { "msgtype": "m.text", "body": "部署已完成，", "org.agentteams.streaming": true },
      "m.relates_to": { "rel_type": "m.replace", "event_id": "$coder_0002" } } },
    // 终稿：无流式标记。折叠后 $coder_0002 显示「部署已完成，耗时 42s。」，revisionCount 3，latestEventId = $coder_0002_r3
    { "id": "$coder_0002_r3", "sender": "@coder:agentteams.local", "ago_s": 3987, "content": { "msgtype": "m.text", "body": "* 部署已完成，耗时 42s。",
      "m.new_content": { "msgtype": "m.text", "body": "部署已完成，耗时 42s。" },
      "m.relates_to": { "rel_type": "m.replace", "event_id": "$coder_0002" } } },
    { "id": "$coder_0003", "sender": "@admin:agentteams.local", "ago_s": 3000, "content": { "msgtype": "m.text", "body": "数据库迁移怎么做" } },
    // 文本启发式：问句行正下方 3 条编号选项 → 干预卡（confirmation_id "heuristic:$coder_0004:<idx>"，不进待办）
    { "id": "$coder_0004", "sender": "@coder:agentteams.local", "ago_s": 2990, "content": { "msgtype": "m.text",
      "body": "迁移前需要你做个决定。\n\n请选择迁移方式？\n1. 在线迁移（不停机，约 20 分钟）\n2. 停机迁移（约 5 分钟）\n3. 暂不迁移" } }
  ]
}
```

#### 8.5.8 `!alice-notes:agentteams.local`（Human 房间，仅深链）

```json
{
  "room_id": "!alice-notes:agentteams.local", "name": null, "creator": "@alice:agentteams.local",
  "members": ["@alice:agentteams.local", "@admin:agentteams.local"],
  "read": {},
  "events": [
    { "id": "$notes_0001", "sender": "@alice:agentteams.local", "ago_s": 50000, "content": { "msgtype": "m.text", "body": "备忘：周四 20:00 发布窗口" } },
    { "id": "$notes_0002", "sender": "@admin:agentteams.local", "ago_s": 49000, "content": { "msgtype": "m.text", "body": "收到" } }
  ]
}
```

`read` 为空 → 两人对该房间的 `GET /read-marker` 都返回 404，用于覆盖「无读标记直接到底」分支。

#### 8.5.9 `!lobby:agentteams.local`（未归类房间，仅深链）

覆盖：`unknown` 类型（靠 `m.room.name` 才有名字）、长历史分页（3 页）、搜索语料、人类发送者的 A2UI（不经回合折叠，单独成块）、已删除消息、level 1 账号唯一可进的房间。

```json
{
  "room_id": "!lobby:agentteams.local", "name": "公共大厅", "creator": "@admin:agentteams.local",
  "members": ["@admin:agentteams.local", "@alice:agentteams.local", "@observer:agentteams.local"],
  "read": {
    "@admin:agentteams.local":    { "receipt": "$lobby_last", "fully_read": "$lobby_last", "unread": [0, 0] },
    "@alice:agentteams.local":    { "receipt": "$lobby_last", "fully_read": "$lobby_last", "unread": [0, 0] },
    "@observer:agentteams.local": { "receipt": "$lobby_last", "fully_read": "$lobby_last", "unread": [0, 0] }
  },
  "generated_events": {
    // 生成 120 条历史消息：i = 1..120
    //   id      = "$lobby_h" + 三位补零的 i（$lobby_h001 … $lobby_h120）
    //   sender  = i 为奇数 → @alice:agentteams.local，偶数 → @observer:agentteams.local
    //   ago_s   = 90000 - (i - 1) * 60
    //   content = { "msgtype": "m.text", "body": "历史消息 #" + 三位补零的 i }
    "count": 120
  },
  "events": [
    // 人类发送者（Controller 里查不到 runtime）→ 不进回合，A2UI surface 单独成块；正文逐字取自 MessageBubble.test.tsx
    { "id": "$lobby_a2ui", "sender": "@alice:agentteams.local", "ago_s": 2000, "content": { "msgtype": "m.text",
      "body": "```a2ui\n[{\"version\":\"v0.9\",\"createSurface\":{\"surfaceId\":\"chat-message\",\"catalogId\":\"agentteams-chat\"}},{\"version\":\"v0.9\",\"updateComponents\":{\"surfaceId\":\"chat-message\",\"components\":[{\"id\":\"root\",\"component\":\"MarkdownBlock\",\"content\":\"A2UI 已渲染\"}]}}]\n```" } },
    // 已删除的消息：content 为空 + redaction 事件 → 不显示
    { "id": "$lobby_r1", "sender": "@observer:agentteams.local", "ago_s": 1500, "content": {} },
    { "id": "$lobby_redaction_1", "type": "m.room.redaction", "sender": "@observer:agentteams.local", "ago_s": 1490,
      "redacts": "$lobby_r1", "content": { "reason": "发错了" } },
    { "id": "$lobby_last", "sender": "@observer:agentteams.local", "ago_s": 1400, "content": { "msgtype": "m.text", "body": "大家好" } }
  ]
}
```

分页预期（`limit=50`、token 方案见 6.5）：第一页含最近 50 个事件（4 个手写事件 + `$lobby_h120`…`$lobby_h075`），之后两页各 50 / 24 条，最后一页 `end` 缺省。

#### 8.5.10 `!beta-team:agentteams.local`（待处理邀请）

```json
{
  "room_id": "!beta-team:agentteams.local", "name": "beta 团队房间", "creator": "@manager:agentteams.local",
  "members": ["@manager:agentteams.local", "@beta-lead:agentteams.local"],
  "invites": [ { "user_id": "@admin:agentteams.local", "inviter": "@manager:agentteams.local", "ago_s": 300 } ],
  "read": {},
  "events": [
    { "id": "$beta_0001", "sender": "@manager:agentteams.local", "ago_s": 400, "content": { "msgtype": "m.text", "body": "欢迎加入 beta 团队。" } }
  ]
}
```

admin 的初始 sync 在 `rooms.invite` 里带它（形状见 6.3.1）。接受后：`/joined-rooms` 包含它 → 下一次 sync 的 `rooms.join` 带全量 state / `summary`（3 人）/ timeline → 因为 Controller 的 `beta.teamRoomID` 指向它，房间出现在「我的团队」。拒绝后：下一次 sync 的 `rooms.leave` 带它。

### 8.6 渲染器覆盖对照

| 渲染器 / 行为 | 种子事件 |
|---|---|
| Markdown（表格、任务列表、引用、行内代码） | `$ops_0002` |
| 代码块 | `$ops_0004` |
| Mermaid | `$ops_0006` |
| 公式（KaTeX） | `$ops_0008` |
| 思考块：`Thinking:` 前缀 / `m.notice` / `<details>` / v1 块 / copaw repr | `$ops_0010`、`$lead_0003` / `$proj_0006` / `$proj_0021` / `$proj_0002` / `$proj_0009` |
| 工具卡：v1 块（成功、失败）/ Hermes / copaw repr（调用、输出）/ 低置信度 notice / 旧式 card | `$proj_0002` / `$proj_0007` / `$proj_0010`、`$proj_0011` / `$ops_0011`、`$lead_0004` / `$proj_0020` |
| 工作流卡片 + 任务面板 | `$proj_0001` |
| 审批卡（Tool Guard） | `$ops_0014` |
| 干预卡：单问题已答复 / 多问题待处理 / 团队管理员选择（过期）/ 文本启发式 | `$lead_0006` + `$lead_0007` / `$lead_0009` / `$ops_0013` / `$coder_0004` |
| 审查报告 | `$proj_0013` |
| 运行结束：结构化错误块 / 文本哨兵 | `$proj_0018` / `$proj_0019` + `$proj_0019_r1` |
| A2UI：回合内 / 单独成块 | `$proj_0017` / `$lobby_a2ui` |
| 附件：图片 / PDF / HTML 内联预览 / 长消息全文附件 / 附件关系 / 文件引用 chips | `$proj_0003` / `$proj_0004` / `$proj_0005` / `$proj_0015` / `$proj_0014` / `$proj_0016` |
| 话题回复（折叠为回复数）/ 发送者自己的话题过程（内联） | `$alpha_0008` / `$lead_0003`、`$lead_0004` |
| 编辑：用户编辑 / Agent 占位 + 终稿 / 流式修订链 | `$alpha_0004_e1` / `$lead_0005` / `$coder_0002_r1..r3` |
| 删除：已删除 / 供测试删除 | `$lobby_r1` + `$lobby_redaction_1` / `$alpha_0005` |
| 提及（HTML 分支）、行内回复、`m.emote` | `$alpha_0001`、`$proj_0022` / `$alpha_0002` / `$alpha_0003` |
| 生命周期通知 | `$alpha_0006` |
| 回合折叠：`run_id` / qwenpaw 根 + 话题 / hermes 顶层连续 / copaw 顶层连续 | `$ops_0010..0012` / `$lead_0002..0005` / `$proj_0006..0008` / `$proj_0009..0012` |
| 未读徽标、高亮、未读分隔线、他人已读 | `!ops` 1、`!alpha-lead-dm` 1、`!alpha-team` 2、`!proj-login` 3（高亮 1）；`!alpha-team` 分隔线在 `$alpha_0006`；alice 对 `$alpha_0007` 的回执 |
| 分页、搜索 | `!lobby`（124 个事件） |
| 邀请 | `!beta-team` |

种子**不含**、需由控制端点在测试中注入的状态：进行中的流式回答、`m.typing`、只有过程没有回答的回合（`pending` → 5 分钟后 `interrupted`）、根不在窗口内的话题回复（`detached`）、通用 ```` ```card ```` 卡片（字段「未确定」）、`m.video` / `m.audio` 消息（种子未提供媒体字节）。

---

## 9. 可脚本化的 mock 行为（`/__mock/*`）

本节全部是 **mock 建议**（源码里没有对应物）。目的：让第 7.7 节的验收场景可以由测试脚本确定性地驱动。

### 9.0 通用约定

- 路径前缀 `/__mock`，不在 `/api` 下，不带 base path；带 / 不带尾斜杠都接受；不鉴权；只在 mock 进程里存在。
- 请求体与响应体均为 JSON。成功 `200 { "ok": true, … }`；参数错误 `400 { "ok": false, "error": "<原因>" }`；目标不存在 `404 { "ok": false, "error": "…" }`。
- 用户一律用完整 MXID；房间 id 在路径里要 URL 编码（`!coder%3Aagentteams.local`）。
- **所有注入都走与真实路由相同的写入路径**：分配全局 `seq`、唤醒相关用户挂起的 `/sync`、按 6.6 更新未读、可被 `/messages` / `/relations` / 搜索读到。不允许存在「只推 sync、不入库」的旁路（会破坏 6.7 的去重前提）。
- 注入事件的时间戳缺省取 `max(Date.now(), 该房间最后一个事件的 ts + 1)`，保证同房间严格递增（6.5 / 6.8）。

### 9.1 状态与观测

| 端点 | 请求体 | 行为 |
|---|---|---|
| `POST /__mock/reset` | `{ "seed"?: "default" \| "empty", "dropSessions"?: false, "confirmationSuffix"?: "" }` | 重新装载 8.5 种子（`empty` = 只有用户、没有房间），`boot_ms = now`；清空媒体库里上传的文件、全部故障规则、请求日志；9.2 的开关恢复默认。**`seq` 不归零而是继续递增**，并记下 `resetSeq`：之后任何 `since` 小于 `resetSeq` 的 `/sync` 都按「无法识别的 since」返回全量快照（6.13）。挂起中的 `/sync` 立即以全量快照返回。`dropSessions: false`（缺省）保留已签发的 Matrix token 与 Dashboard 会话，避免每次 reset 都要重新登录；`true` 时清空，只有 8.5.1 的种子 token 恒有效。`confirmationSuffix` 非空时追加到种子里所有 `confirmation_id` 之后（8.3 第 7 条：浏览器的 HITL 消解记录按 id 持久化）。Controller 侧夹具（03 / 04 号文档）应在同一次 reset 里一起复位，保持 8.2 的交叉引用。 |
| `GET /__mock/state` | — | `{ ok, boot_ms, seq, resetSeq, config, faults: [...], users: [{ user_id, tokens: [...] }], rooms: [{ room_id, name, joined: [...], invited: [...], event_count, last_event_id, typing: [...], unread: { "<userId>": [n, h] }, fully_read: { "<userId>": "<eventId>" }, receipts: { "<userId>": "<eventId>" } }], media: [{ mxc, filename, content_type, size }], pendingSyncs: [{ user_id, since, waited_ms }] }` |
| `GET /__mock/rooms/:roomId/events` | 查询参数 `from_seq?` | 该房间的完整服务端时间线（旧→新），每项为下发给客户端的事件原样外加 `seq`。用于断言「服务端只有一条」（重复发送类用例）。 |
| `GET /__mock/requests` | 查询参数 `route?`、`user?`、`after?`（日志序号） | 最近 1000 条业务请求：`[{ n, ts, method, route, room_id?, user_id?, query, body?, status, fault?: "<规则 id>" }]`。`body` 只记 JSON（multipart 记 `{ filename, content_type, size }`）。用于断言客户端行为，例如「滚到底后发了 `/receipt`，`eventId` 是最新的非话题事件」「断线期间 `/sync` 的 `since` 没有变」「离开房间时发了 `typing: false`」。 |
| `DELETE /__mock/requests` | — | 清空请求日志。 |

提示：reset 之后浏览器端仍保留旧的 React Query 缓存、`localStorage['matrix-store']`、草稿、房间选择与 HITL 记录。自动化用例在 reset 后应整页刷新；需要干净状态时再清 `localStorage`。

`route` 的取值（故障规则与请求日志共用）：`matrix.login`、`matrix.static-login`、`matrix.sync`、`matrix.joined-rooms`、`matrix.join`、`matrix.leave`、`matrix.members`、`matrix.messages`、`matrix.read-marker.get`、`matrix.read-marker.put`、`matrix.receipt`、`matrix.redact`、`matrix.relations`、`matrix.send`、`matrix.state-event`、`matrix.state`、`matrix.typing`、`matrix.upload`、`matrix.search`、`matrix.delete-devices`、`matrix.media`、`auth.login`、`auth.logout`、`auth.session`、`dashboard.latest-versions`、`dashboard.plugins.list`、`dashboard.plugins.create`、`dashboard.plugins.delete`、`dashboard.runtime`、`dashboard.theme`、`higress.ai-providers.list` / `.create` / `.update` / `.delete`、`higress.ai-routes.list` / `.create` / `.update` / `.delete`、`self-update`、`dashboard-build`（与 0.5 的 40 个条目一一对应）。

### 9.2 故障注入

`POST /__mock/faults` 新增一条规则，返回 `{ ok: true, id }`；`GET /__mock/faults` 列出；`DELETE /__mock/faults/:id` 删除一条；`DELETE /__mock/faults` 清空。

```json
{
  "match": { "route": "matrix.sync", "user_id": "@admin:agentteams.local", "room_id": "!coder:agentteams.local" },
  "action": "status",
  "status": 502,
  "body": { "error": "Matrix request timeout" },
  "delay_ms": 0,
  "times": 3,
  "for_ms": null
}
```

- `match.route` 必填，可用 `*` 通配后缀（`matrix.*`、`*`）；`user_id` / `room_id` 可选（缺省匹配全部）。媒体路由没有 token，`user_id` 条件对它不生效。
- `times`：命中多少次后自动失效；`for_ms`：从创建起多少毫秒后自动失效；两者都缺省 = 一直有效直到被删除。多条规则同时匹配时取最早创建的一条。
- `action`：

| action | 行为 | 客户端看到的 |
|---|---|---|
| `status` | 不执行业务逻辑，直接返回 `status` + `body`（JSON） | HTTP 错误。常用体见下表 |
| `drop` | 不执行业务逻辑，不写响应，直接断开连接 | 浏览器 `TypeError`（`Failed to fetch`） |
| `hang` | 挂住请求不响应；规则失效或被删除时，再按正常逻辑处理并返回 | 请求一直 pending（客户端没有超时，7.1） |
| `delay` | 等 `delay_ms` 后按正常逻辑处理 | 慢响应 |
| `lost-response` | **正常执行业务逻辑（状态已改变）**，然后不写响应直接断开 | 浏览器 `TypeError`，但服务端已生效 |

常用预设（`status` 动作的 `status` / `body`）：

| 用途 | status | body |
|---|---|---|
| BFF 代理超时（真实文案） | 502 | `{ "error": "Matrix request timeout" }` |
| 上游 5xx | 500 | `{ "errcode": "M_UNKNOWN", "error": "Internal server error" }`（注意：对 `matrix.sync` 用 `M_UNKNOWN` 会触发 7.1 的去 filter 回退，不想触发就不要带这个 errcode） |
| 限流 | 429 | `{ "errcode": "M_LIMIT_EXCEEDED", "error": "Too Many Requests", "retry_after_ms": 2000 }` |
| 非成员 | 403 | `{ "errcode": "M_FORBIDDEN", "error": "User not in room" }` |
| 房间不存在 | 404 | `{ "errcode": "M_NOT_FOUND", "error": "Room not found" }` |
| 过滤器被拒 | 400 | `{ "errcode": "M_UNKNOWN", "error": "Invalid filter" }` |

与 token / 能力相关的开关（不是一次性故障，放在配置里）：

| 端点 | 请求体 | 行为 |
|---|---|---|
| `POST /__mock/tokens/revoke` | `{ "user_id"?: "…", "access_token"?: "…" }` | 吊销指定 token（或该用户的全部 token，种子 token 也算）。之后所有带该 token 的 Matrix 请求返回 `401 { "errcode": "M_UNKNOWN_TOKEN", "error": "Invalid access token", "soft_logout": false }`；挂起中的 `/sync` 立即以 401 返回。对应 7.6「token 在别处被吊销」。重新登录（1.1 / 2.1）签发新 token 后恢复。 |
| `POST /__mock/config` | 下列键的任意子集 | 合并写入并返回完整配置。 |

`/__mock/config` 的键与缺省值：

| 键 | 缺省 | 含义 |
|---|---|---|
| `rejectSyncFilter` | `false` | `true` 时任何带 `filter` 参数的 `/sync` 返回 `400 { "errcode": "M_UNKNOWN", "error": "Invalid filter" }`（不带 filter 的正常）。用于验证 7.1 的一次性回退，以及刷新页面后再次回退。 |
| `searchMode` | `"ok"` | `"ok"` 正常；`"not-found"` → 1.19 返回 404；`"disabled"` → `400 { "errcode": "M_SEARCH_DISABLED", "error": "Search is disabled" }`（两者都让客户端降级为本地匹配）；`"error"` → 500（客户端抛 `Room search failed (500)`）。 |
| `syncTimelineLimit` | `20` | 初始 sync 每个房间下发的 timeline 条数（6.13）。增量 sync 永不截断（6.3.4），此键不影响增量。 |
| `syncHoldMaxMs` | `60000` | 增量 sync 无变化时的最长挂起时间上限（实际取 `min(timeout, syncHoldMaxMs)`）。调小可加快「空批次」类用例。 |
| `uploadMaxBytes` | `null` | 非空时，超过该大小的上传返回 `413 { "errcode": "M_TOO_LARGE", "error": "Upload too large" }`。真实 homeserver 的上限「未确定」。 |
| `selfUpdate` | `{ "mode": "uptodate" }` | 见 9.5。 |
| `autoReply` | `{ "enabled": false }` | 见 9.4。 |

### 9.3 事件与房间状态注入

| 端点 | 请求体 | 行为 |
|---|---|---|
| `POST /__mock/rooms/:roomId/events` | 单个事件对象，或 `{ "events": [ … ] }` | 以任意成员身份写入任意事件。事件对象：`{ "sender": "<MXID>", "type"?: "m.room.message", "content": { … }, "state_key"?: "…", "redacts"?: "<eventId>", "event_id"?: "…", "ts"?: <毫秒> , "ago_s"?: <秒> }`。返回 `{ ok, event_ids: [...], seq }`。`event_id` 缺省 `$ev_<seq>`；显式给出且已存在 → 400（6.7：id 不可复用）。`ts` / `ago_s` 用于回填历史时间（例如注入一条 6 分钟前的「只有过程没有回答」的消息来得到 `interrupted` 回合，或一张 31 分钟前的干预卡来得到过期状态）；回填时由调用方保证不与已有事件同毫秒。 |
| | | 特殊类型的附带效果：`m.room.redaction`（带顶层 `redacts`）→ 同时把目标事件的 `content` 清空为 `{}`（6.9）；带 `state_key` 的事件 → 更新房间状态（`m.room.name` 改名、`m.room.member` 改成员关系，等同下面的 invite / kick / join）；`type: "room.meta"`（非状态事件，`content: { name?, memberCount? }`）→ 按 6.4.2 原样下发。 |
| `POST /__mock/rooms` | `{ "room_id": "!x:agentteams.local", "name"?: "…", "creator": "<MXID>", "members": ["<MXID>", …], "invites"?: [{ "user_id", "inviter" }] }` | 运行期新建房间。已加入成员在下一次 sync 的 `rooms.join` 里拿到全量 state + `summary`。房间要出现在会话列表，还需要 Controller 夹具指向它（8.1 / 8.2）；否则只能深链打开。 |
| `POST /__mock/rooms/:roomId/invite` | `{ "user_id", "inviter" }` | 写入 `membership: "invite"`；被邀请者下一次 sync 的 `rooms.invite` 带该房间（形状见 6.3.1）。 |
| `POST /__mock/rooms/:roomId/kick` | `{ "user_id", "by"?: "<MXID>" }` | 写入 `membership: "leave"`；该用户下一次 sync 的 `rooms.leave` 带该房间，`/joined-rooms` 不再包含，之后对该房间的请求返回 403 `M_FORBIDDEN`（6.11）。 |
| `POST /__mock/rooms/:roomId/typing` | `{ "user_id", "typing": true, "timeout_ms"?: 30000 }` | 更新该房间的 typing 集合并向其他成员下发全量 `m.typing`；`timeout_ms` 到期自动移除并再下发一次。 |
| `POST /__mock/rooms/:roomId/receipt` | `{ "user_id", "event_id" }` | 以该用户身份写 `m.read` 回执并下发 `m.receipt`（用于验证当前用户消息上的已读标记），同时把该用户在该房间的未读清零。 |
| `POST /__mock/rooms/:roomId/unread` | `{ "user_id", "notification_count", "highlight_count" }` | 直接设置未读计数并下发（用于徽标 / 30 s 宽限期用例，不必真的造消息）。 |
| `POST /__mock/rooms/:roomId/stream` | 见下 | 脚本化的流式回答。 |

`/stream` 请求体：

```json
{
  "sender": "@coder:agentteams.local",
  "placeholder": "处理中...",
  "placeholder_msgtype": "m.notice",
  "chunks": ["部署已", "部署已完成，", "部署已完成，耗时 42s。"],
  "interval_ms": 400,
  "typing": true,
  "finalize": true,
  "streaming_flag": "org.agentteams.streaming",
  "thread_root": null,
  "run_id": null
}
```

执行序列（立即返回 `{ ok, stream_id, root_event_id }`，后续异步进行）：

1. `typing: true` 时先把 `sender` 加入 typing 集合；
2. 写占位根事件：`{ msgtype: placeholder_msgtype, body: placeholder }`（`thread_root` 非空时带 `m.relates_to: { rel_type: "m.thread", event_id: thread_root }`；`run_id` 非空时带 `org.agentteams.run_id`）；
3. 每隔 `interval_ms` 写一条 `m.replace` 修订，形状同 6.8：外层 `body: "* " + chunk`，`m.new_content: { msgtype: "m.text", body: chunk, [streaming_flag]: true }`，`m.relates_to` 指向**根**。`chunks[i]` 是**到此为止的完整文本**，不是增量。`streaming_flag` 取 `"org.matrix.msc4357.live"` 时该键的值写 `{}`；
4. `finalize: true` 时最后一个 chunk 的修订**不带**流式标记（终稿）；`false` 时最后一条仍带标记，回答停在「生成中」，之后可用 `POST /__mock/streams/:streamId/finish`（`{ "body"?: "…" }`，缺省用最后一个 chunk）补终稿，或用 `…/abort`（写一条终稿修订，正文为 `已取消`，得到「任务已取消」）；
5. 结束时把 `sender` 移出 typing 集合。

各修订的 `origin_server_ts` 严格递增；修订不计入未读（6.6）。

### 9.4 自动回复（可选，缺省关闭）

`POST /__mock/config { "autoReply": { "enabled": true, "rooms"?: ["!coder:agentteams.local"], "delay_ms": 500, "interval_ms": 400 } }`。`rooms` 缺省 = 全部房间。

触发：人类用户经 1.14 发出一条**非 `m.replace`** 的消息。回复者：两人房间（一个人类 + 一个机器人）里是那个机器人；多人房间里只有 `m.mentions.user_ids` 命中的第一个机器人回复，没有提及则不回复。`delay_ms` 之后按用户正文（先去掉开头的 `@xxx `）选择：

| 用户正文 | 回复 |
|---|---|
| 属于批准关键词集合（8.3 第 6 条） | 一条普通文本「已批准，继续执行。」 |
| 属于拒绝关键词集合 | 一条普通文本「已拒绝，操作已取消。」 |
| 以 `【干预答复】` 开头 | 一条普通文本「收到，按你的选择继续。」 |
| 其它 | 走 9.3 的流式序列：占位 `处理中...` → 两条流式修订 → 终稿 `已收到：<用户正文前 50 个字符>` |

回复文案是 mock 自定的占位，不代表真实 Agent 行为。验收里「Agent 回复」类用例也可以不开自动回复，改由测试脚本显式调用 `/stream`，时序更可控。

### 9.5 Self-update 脚本

`POST /__mock/config { "selfUpdate": { … } }`：

| `mode` | 5.1 `POST /api/self-update` 的结果 | 5.2 `GET /api/dashboard-build` |
|---|---|---|
| `"uptodate"`（缺省） | `409 { "error": "已是最新版本（1.4.1），无需热更新" }` | 版本不变 |
| `"success"`，附 `{ "version": "1.4.2", "buildId": "abc123", "apply_after_ms": 4000 }` | `200 { "ok": true, "version": "1.4.2", "buildId": "abc123" }` | `apply_after_ms` 之后 `version` / `buildId` 变为新值（客户端每 2 s 轮询，见 5.1） |
| `"stuck"` | 同 `success` 的 200 | 永不变化（验证 5 分钟超时文案；用例里可配合假时钟） |
| `"no-asset"` | `404 { "error": "最新 Release 未附带热更新包（dashboard-hotfix-*.tar.gz），请走镜像部署" }` | 不变 |
| `"busy"` | `409 { "error": "热更新进行中，请勿重复触发" }` | 不变 |
| `"github-down"` | `502 { "error": "无法连接 GitHub，请检查网络后重试" }` | 不变 |

门禁（无会话或 level < 3 → 403）始终先于上述分支。reset 把构建版本恢复为初始值。

### 9.6 验收场景对应的脚本

| 场景（7.7） | 脚本 | 断言 |
|---|---|---|
| 断线 | `POST /__mock/faults { "match": { "route": "matrix.sync" }, "action": "status", "status": 502, "body": { "error": "Matrix request timeout" } }` | 第 2 次失败后徽标 `断开`；`GET /__mock/requests?route=matrix.sync` 里各次请求的 `since` 相同，间隔约 2 s / 4 s / 5 s / 5 s |
| 断线期间有新消息 | 保持上面的规则，`POST /__mock/rooms/!coder%3A…/events` 以 coder 身份写 3 条；再以 alice 身份向 `!alpha-team` 写 1 条 | 客户端此时看不到 |
| 重连 | `DELETE /__mock/faults` | 下一次 `/sync` 成功；4 条消息各出现一次；`!alpha-team` 徽标 +1；徽标回到 `实时` |
| 响应丢失后的重试 | 对 `matrix.sync` 加 `{ "action": "lost-response", "times": 1 }`，期间注入 1 条消息 | 客户端用旧 `since` 重试，消息只显示一次（6.13「响应幂等」） |
| sync 被挂住 | `{ "match": { "route": "matrix.sync" }, "action": "hang", "for_ms": 60000 }` | 45 s 后徽标 `延迟`；规则到期后恢复 `实时`，期间注入的消息不丢 |
| 发送失败与重发 | `{ "match": { "route": "matrix.send" }, "action": "status", "status": 500, "body": { "error": "boom" }, "times": 1 }` | 失败气泡 + 「重新发送」；重发后 `GET /__mock/rooms/…/events` 只有 1 条 |
| 已写入但响应丢失 | `{ "match": { "route": "matrix.send" }, "action": "lost-response", "times": 1 }` | 失败气泡与 sync 送达的真实消息并存；点「重新发送」后服务端有 2 条（源码现状，6.7） |
| 限流 | `{ "match": { "route": "matrix.send" }, "action": "status", "status": 429, "body": { "errcode": "M_LIMIT_EXCEEDED", "error": "Too Many Requests", "retry_after_ms": 2000 }, "times": 1 }` | 文案「消息发送失败：服务商限流中，2 秒后自动重试」 |
| 上传失败 / 上传成功但发送失败 | 对 `matrix.upload` 或 `matrix.send` 加一次性 500 | 7.4 的对应文案；后者在 `GET /__mock/state` 的 `media` 里留下孤儿文件 |
| 媒体加载失败 | `{ "match": { "route": "matrix.media" }, "action": "status", "status": 404, "body": { "errcode": "M_NOT_FOUND", "error": "Not found" } }` | 「图片加载失败，请尝试下载查看」 |
| token 被吊销 | `POST /__mock/tokens/revoke { "user_id": "@admin:agentteams.local" }` | 徽标 `断开`，tooltip 含 `Invalid access token`；消息区「登录已过期，请重新登录后再试」；重新连接后恢复 |
| 过滤器回退 | `POST /__mock/config { "rejectSyncFilter": true }` 后刷新页面 | 第一次 `/sync` 带 `filter` 得 400；1 s 后的请求不带 `filter` 且成功 |
| 切换房间不串、不重 | 在 `!ops` 停留时向 `!coder` 注入 2 条，再深链进入 `!coder` | 两条各一次，按时间排在种子消息之后；回到 `!ops` 内容不变 |
| 流式回答 | `POST /__mock/rooms/!coder%3A…/stream`（上面的示例体） | 占位 → 文本逐步变长 → 终稿无「生成中」；typing 提示出现后消失；未读只 +1 |
| 接受 / 拒绝邀请 | 种子自带 `!beta-team` 的邀请；追加邀请用 `…/invite` | 接受后房间进入「我的团队」、邀请消失；拒绝后邀请消失且 `rooms.leave` 带该房间 |
| 被移出房间 | `POST /__mock/rooms/!alpha-team%3A…/kick { "user_id": "@admin:agentteams.local" }` | 房间从列表消失；若正开着，输入框禁用并显示「你尚未加入此房间…」 |
| 他人删除消息 | 以 alice 身份注入 `m.room.redaction`（`redacts: "$alpha_0001"`） | 已打开的房间不会立即移除（7.3）；重新拉取 `/messages` 后消失 |
| 搜索降级 | `POST /__mock/config { "searchMode": "disabled" }` | 房间内搜索退回本地匹配，不报错 |

---

## 10. 未确定项汇总

以下各项在源码里读不到或无法仅凭源码确定；mock 与移植实现都不应自行假设，需要时向真实环境或上游确认。

**真实后端行为**

- 真实 homeserver 的 server name 与房间 id 命名规则（本文的 `agentteams.local`、`!ops:…` 等均为 mock 取值）。
- 真实 homeserver 对未知 / 过期 `since` 的响应。
- 真实 homeserver 的上传大小上限与超限错误体。
- 媒体下载的 `download=true` 参数在上游的实际效果（`Content-Disposition` 取值）。
- `/relations` 的 chunk 是否包含对话题回复的编辑事件。
- 会话中途的 `m.room.name` 变更由谁、以何种事件位置下发；`room.meta` 事件的生产者。
- `org.agentteams.run` 结构化块、附件关系事件（`com.agentteams.attachment` / `org.agentteams.attachment`）在真实部署里由哪个组件、在什么时机产生。
- Tool Guard 消息除两条判定正则与字段行之外的完整格式；生命周期通知除正则与测试夹具之外的完整措辞。
- Manager 在 Controller 里上报的实际 `runtime` 取值。
- Higress：重名 Provider / Route 时上游的状态码与错误体；`fallbackConfig.fallbacks[]` 的元素形状。
- `/api/dashboard/plugins` 在无状态部署模式下的行为。

**客户端渲染细节（本次未逐行核对的组件）**

- `thinking-card.tsx`、`streaming-card.tsx`、`review-report-card.tsx` 的具体展示细节；通用 ```` ```card ```` 卡片读取哪些字段。
- 工具卡 `status: 'pending'` 的显示样式。
- `room-search-bar.tsx` 除已引用位置（`:117`、`:262`）之外的交互细节。
- 公式分隔符：只确认用了 `remarkMath` + `rehypeKatex`，除默认的 `$…$` / `$$…$$` 之外是否另有处理未核对。
- v1 结构化块里不带问题的 `confirmation` 点击批准时发出的正文（8.3 第 11 条）。
- `select_team_admin` 干预卡提交后除发送答复消息之外的副作用。
- 已过期的干预卡是否仍计入「等我」总数（`selectPendingTally` 只按待办表计数，过期项何时被移出待办未核对）。
- 房间成员数在 Controller 推导值与 sync `summary` 不一致时以哪个为准。
- React Query 的 `refetchOnReconnect`、`gcTime` 取默认值，源码未显式设置；由此产生的重拉时机未实测。
- 8.5 夹具里「预期渲染」的注释是按源码规则推导的，没有在真实 Dashboard 里逐条目视验证。

**移植侧待定**

- Vue 端是否保留 `NEXT_PUBLIC_BASE_PATH` 式的 base path 与尾斜杠约定（0.1）。
- Vue 端是否保留「助手 / 我的团队」两个视图的划分（8.1）。
- Vue 端 `PAGE_VERSION` 的来源（5.2）。
- mock 的密码校验规则、Dashboard 会话 cookie 的具体编码（2.1 / 2.3 只规定了形状与语义）。
