# C9c · 会话回放页 对照清单

## 对外接口差异 / 契约扩展

### 契约扩展结论：按 id 读回放包需要对未登录放开（BFF 一处放行）

| 项 | 原版 | 现在 | 结论 |
| --- | --- | --- | --- |
| 读回放包 | `app/replay/[id]/page.tsx` 是服务端组件，用 `node:fs` 直接读 `<replayDir>/<id>.json`，**不经任何 HTTP 接口** | 浏览器端 `GET /api/agentteams/replay/export?id=<id>`（`atFetch`） | `?id=` **不是 mock 扩展**：原版 `app/api/agentteams/replay/export/route.ts` 的 GET 已有 `?id=` 分支（返回包文件原文；非法 id 400 `invalid replay id`；文件不存在 404 `replay not found`；该分支路由内不看等级）。mock（`routes/platform/projects-governance/replay.ts`）与之一致。**后端无需新增接口** |
| 谁能打开回放页 | `/replay/[id]` **不在** `middleware.ts` 的 matcher（`/dashboard`、`/dashboard/:path*`、`/api/agentteams/:path*`）里 → **不登录也能看**，这就是页面徽标「链接即凭据，请勿外传」的含义 | 回放页不过壳层的入口鉴权门、不套 Vben 布局，没登录直接取 `GET /api/agentteams/replay/export?id=`。接口返回 200 → 直接显示（与原版一致）；返回 401 → 转登录页，登录后回到回放 | **已对齐，前提是 BFF 放行**：原版这个接口在中间件的 `/api/agentteams/*` 登录门之后（页面是服务端直读文件，不走接口），所以真实 BFF 要把「GET + 带 `id` + 不带 `room`」放进公开路径，否则表现是「先登录再看」。mock 默认已放行（`publicReplayRead`，`POST /__mock/deployment {"publicReplayRead": false}` 可切回原版中间件行为），两种情况都在浏览器里验证过 |
| 审计兜底 | 服务端直接调 `listAuditEvents({ limit: 500 })` 读本地审计日志，不看访问者是谁 | 复用 `hooks/use-audit-events.ts` 的 `useAuditEvents({ limit: 500 })` → `GET /api/agentteams/audit?limit=500` | 接口是原版已有的，无扩展；但它有等级门，见下方「已知偏差」第 3 条 |

### 组件接口

| 组件 | 原版 | 现在 |
| --- | --- | --- |
| 页面入口 | `page.tsx` 默认导出的 async 服务端组件，props 是 Next 注入的 `params: Promise<{ id }>` 与 `searchParams?: Promise<{ eventId? }>` | `components/replay/replay-page.vue` 默认导出，**无 props、无事件、无插槽**，单根节点。`id` 取 `useRoute().params.id`，`eventId` 取 `useRoute().query.eventId`（壳层 `at-page.vue` 对回放页传空 props；路由 `/agentteams/replay/:id`，路由名 `AgentTeamsReplay`） |
| `ReplayTimeline` | `replay-timeline.tsx` 的**具名导出**，props `{ events, auditEvents?, highlightEventId? }` | `replay-timeline.vue` 的**默认导出**，props 相同（类型 `ReplayTimelineProps` 在 `replay-timeline.ts`），无事件、无插槽 |
| `isReplayId` | `page.tsx` 文件内私有 | `replay-page.ts` 导出，正则与原版 route 相同：`/^[a-f0-9]{32}$/` |
| 新导出的纯函数 | 原版内联在组件体里 | `replay-page.ts`：`collectReplayEvents`、`filterRoomAuditEvents`、`fetchReplayBundle`、`REPLAY_AUDIT_LIMIT`、类型 `ReplayBundle`；`replay-timeline.ts`：`buildAuditIndex`、`buildReplayRows`、`auditTraceSuffix`、类型 `ReplayTimelineRow`。拆出来只为了能单测，逻辑逐行照搬 |

## 范围

源 `ref/dashboard/src/` → 目标 `apps/web-antdv-next/src/agentteams/`。

- `app/replay/[id]/page.tsx` → `components/replay/replay-page.vue` + `replay-page.ts`
- `app/replay/[id]/replay-timeline.tsx` → `components/replay/replay-timeline.vue` + `replay-timeline.ts`
- 原版这两个文件没有测试；新写 `replay-page.test.ts`（22 例）、`replay-timeline.test.ts`（21 例）

只读使用、未改动：`lib/replay/{assemble-replay,parse-replay,audit-ref}.ts`、`hooks/use-audit-events.ts`、`core/request.ts`、`components/dashboard/sections/chat/views/MessageBubble.vue`、壳层与 mock。

## 逐条对照

| 源文件 | 目标文件 | 功能点 / 交互（逐条） | 状态 | 备注 |
| --- | --- | --- | --- | --- |
| `app/replay/[id]/page.tsx` | `replay-page.ts` | `isReplayId`：只认 32 位小写十六进制 | 已转写 | 与原版 route 的 `REPLAY_ID_PATTERN` 同一个正则 |
| `app/replay/[id]/page.tsx` | `replay-page.vue` | id 不合法 →「无效的回放链接。」（类 `mx-auto max-w-3xl p-8 text-sm text-muted-foreground`） | 已转写 | 不发任何请求。浏览器已验证 |
| `app/replay/[id]/page.tsx` | `replay-page.ts` `fetchReplayBundle` / `replay-page.vue` | 读包失败（文件不存在 / JSON 解析失败）→「回放不存在或已被清理。」 | 已转写-有偏差 | 读法从 fs 改成 `GET …/replay/export?id=`。非 2xx（含 400 / 401 / 404 / 5xx）、请求抛错、响应不是 JSON 一律显示这句——原版只有「文件读不到 / 不是 JSON」这一种来源。浏览器已验证 404 |
| （原版没有） | `replay-page.vue` | 取包期间显示「正在加载回放…」 | 已转写-有偏差 | **新增的客户端状态**：原版服务端渲染，没有加载中。样式沿用另两句提示的类，带 `data-replay-loading="true"` |
| `app/replay/[id]/page.tsx` | `replay-page.ts` `collectReplayEvents` | `bundle.files` 按文件名 `localeCompare` 排序 → 逐个取内容（字符串或 `{ content }`）→ 非空才 `parseReplayJsonl` → 合并后按 `origin_server_ts` 升序 | 已转写 | `sort` 换成 `toSorted`（不改入参），结果相同；稳定排序，时间戳相同的保持文件名顺序 |
| `app/replay/[id]/page.tsx` | `replay-page.vue` | 包自带 `auditEvents` 时原样使用 | 已转写 | 此时不请求审计接口。浏览器已验证 |
| `app/replay/[id]/page.tsx` | `replay-page.vue` + `replay-page.ts` `filterRoomAuditEvents` | 包里 `auditEvents` 为空 / 缺失 → 取最多 500 条审计，留下 `parseAuditRef(ev).roomId === bundle.room \|\| ev.entity_name === bundle.room` 的；失败静默 | 已转写-有偏差 | 过滤条件、上限 500 照搬；数据来源从服务端直读改成审计接口，见「已知偏差」第 3、4 条。403 / 5xx / 抛错都不影响页面。浏览器已验证（admin） |
| `app/replay/[id]/page.tsx` | `replay-page.vue` | 外层容器 `mx-auto max-w-4xl space-y-6 p-6` | 已转写 | 类名逐字 |
| `app/replay/[id]/page.tsx` | `replay-page.vue` | 吸顶头部（`sticky top-0 z-10 …backdrop-blur…`） | 已转写-有偏差 | 类名逐字。原版相对窗口吸顶；现在滚动容器是壳层的 `.at-root.at-page`（`overflow-y-auto`），相对它吸顶，位于 Vben 顶栏 / 标签栏之下。浏览器实测滚到底头部仍在原位 |
| `app/replay/[id]/page.tsx` | `replay-page.vue` | 标题「会话回放（只读）」 | 已转写 |  |
| `app/replay/[id]/page.tsx` | `replay-page.vue` | 副标题「房间 `<房间 id>` · 导出时间 … · 共 N 个原始事件」，房间 id 等宽加粗 | 已转写-有偏差 | N 是合并后的原始事件数（不是气泡数），同原版。导出时间 `new Date(createdAt).toLocaleString()`：原版在服务端按**服务器**的区域和时区格式化，现在按**浏览器**的 |
| `app/replay/[id]/page.tsx` | `replay-page.vue` | 两枚徽标「已默认 PII 脱敏」「链接即凭据，请勿外传」 | 已转写 | 类名逐字。第二枚的字面含义与现状不符，见「已知偏差」第 1 条 |
| `app/replay/[id]/page.tsx` | `replay-page.vue` | `<main>` 里渲染 `ReplayTimeline`，传 `events` / `auditEvents` / `highlightEventId`（没有 `eventId` 时是 `null`） | 已转写 |  |
| （Next 路由行为） | `replay-page.vue` | 路由 id 变化 → 重新取包；只有 `?eventId=` 变化 → 不重新取包，只换高亮 | 已转写-有偏差 | 原版每次导航都重新服务端渲染。现在用 `watch(id)`，过期响应丢弃 |
| `app/replay/[id]/replay-timeline.tsx` | `replay-timeline.vue` | `assembleReplayTimeline(events)` 组装时间线 | 已转写 | 直接用已转写的 `lib/replay/assemble-replay.ts` |
| `app/replay/[id]/replay-timeline.tsx` | `replay-timeline.ts` `buildAuditIndex` | 审计索引：`ref.eventId` / `ref.confirmationId` / `ref.taskId` 各建一个键，重复键后者覆盖前者 | 已转写 |  |
| `app/replay/[id]/replay-timeline.tsx` | `replay-timeline.vue` | 没有可展示消息 →「该回放包中未包含可展示的时间线消息。」 | 已转写 | 类名逐字 |
| `app/replay/[id]/replay-timeline.tsx` | `replay-timeline.ts` `buildReplayRows` | 续接：与上一条同一发送者且间隔 < 300 000 ms | 已转写 |  |
| `app/replay/[id]/replay-timeline.tsx` | `replay-timeline.ts` `buildReplayRows` | 高亮：`highlightEventId` 等于消息的 `id` / `eventId` / `canonicalEventId`，或在 `sourceEventIds` 里 | 已转写 | 浏览器已验证 |
| `app/replay/[id]/replay-timeline.tsx` | `replay-timeline.ts` `buildReplayRows` | 审计归因：索引按 `message.id` → `eventId` → `canonicalEventId` 依次找；都没有时取第一条 `hitl.*` / `release.*` 且与消息时间差 < 5000 ms 的 | 已转写 | 两条路径浏览器都看到了（按 event_id 精确命中 1 处；按时间就近 2 处） |
| `app/replay/[id]/replay-timeline.tsx` | `replay-timeline.vue` | 行容器：`key = id \|\| eventId \|\| 下标`，`id = id \|\| eventId`，类 `transition-colors rounded-lg`，高亮时加 `bg-primary/5 ring-1 ring-primary/30 p-1.5` | 已转写 |  |
| `app/replay/[id]/replay-timeline.tsx` | `replay-timeline.vue` | **定位到高亮消息**：原版只给行容器一个 `id`，**没有** `scrollIntoView`，也没有把 `eventId` 写进 URL hash | 已转写 | 照搬：只高亮、不滚动。从审计页深链进来、目标消息在首屏之外时要手动滚（浏览器实测 `!proj-login` 回放的目标行在 3491px 处，打开后不会自动滚过去）。原版同样如此。要不要加自动滚动由主控定，见「已知偏差」第 2 条 |
| `app/replay/[id]/replay-timeline.tsx` | `replay-timeline.vue` | `MessageBubble` 只传 `message`、`showSender = !isContinuation`、`isContinuation`、`currentUserId = ""`，不传任何回调 | 已转写 | 不传回调 → 回复 / 编辑 / 删除 / 重发 / 取消发送 / 查看工作目录等入口都不渲染；`currentUserId` 为空 → 没有一条消息算「我发的」。浏览器已验证（含悬停） |
| `app/replay/[id]/replay-timeline.tsx` | `replay-timeline.vue` | 审计标记：盾牌图标 + 「审计追溯：**操作人**（缺省「系统」）(动作) · 时间」，时间 `toLocaleTimeString('zh-CN')` | 已转写-有偏差 | 类名逐字；图标补了 `aria-hidden="true"`。「操作人」与「(动作)」之间的空白由模板换行提供，渲染出来仍是一个空格。时间在浏览器时区下格式化（原版该组件服务端先渲染一遍） |

## 已知偏差汇总

1. **不登录能不能看取决于 BFF**（原版一定能看）。BFF 放行按 id 读时与原版一致；没放行时先出登录页，登录后回到回放。已登录但接口仍返回 401（会话失效且门没重新探测）时页面显示「登录后才能查看该回放。」——原版没有这个状态。
2. **没有自动滚动到高亮消息**。这是照搬原版（原版没有滚动逻辑），不是漏转。若主控希望深链进来自动定位，需要在 `replay-timeline.vue` 加一个挂载后 / 高亮变化后的 `scrollIntoView`，属于超出原版的增强，未做。
3. **审计兜底受审计接口等级门约束**。原版服务端直读，任何访问者都有兜底；现在 `GET /api/agentteams/audit` 要登录且 L2+：未登录得到 401、L1 得到 403 → 静默、没有审计标记；L2 只能看到自己 / 本团队的审计；Controller 源最多 200 条（原版本地日志 500 条）。包里自带 `auditEvents` 的回放不受影响。
4. **审计兜底是渐进显示**。原版首屏就带审计标记；现在先出时间线，审计接口返回后标记再补上。`useAuditEvents` 走全局 queryClient（`staleTime` 10 秒、失败重试 1 次），与审计页共用缓存键 `['audit-events', { limit: 500 }]`。
5. **新增「正在加载回放…」状态**（原版没有）。
6. **时间按浏览器的区域 / 时区格式化**（原版导出时间按服务器的）。
7. **独立模式下已是没有外壳的独立页面**（`shell/standalone-layout.vue` 对回放路由直接渲染路由页面）。宿主模式下回放路由仍挂在宿主布局里（有宿主的菜单、顶栏，并先过宿主自己的登录）；宿主要「不登录凭链接可看」，需要把回放路由注册在宿主布局与登录守卫之外。
8. **「只读」不是绝对的——继承自原版**：消息里的文件附件带「保存到我的文件」按钮（`markdown-message` 内的 `SaveToHumanFiles`，无条件渲染，会写当前账号的 Human 文件区）；另有折叠开关、图片大图、事件 id 复制等纯查看类按钮。原版回放页用同一个 `MessageBubble`，行为相同（原版未登录访问时该按钮的请求会被登录门拦下）。

## 测试

- `components/replay/replay-page.test.ts`：22 例。`isReplayId`；多文件合并排序与容错；按房间过滤审计；三种文案 + 加载中；头部；`?eventId=` 传递且不重复取包；换 id 重取；包自带审计不请求审计接口；空 / 缺字段回退（请求 URL `/api/agentteams/audit?limit=500`）；审计接口 403 / 500 / 抛错静默；读不到包不请求审计。
- `components/replay/replay-timeline.test.ts`：21 例。审计索引三个维度与覆盖顺序；命中优先级；±5 秒就近归因；续接；高亮四种匹配；key 与锚点；空态；升序渲染；`MessageBubble` 只收到 4 个属性；只读；高亮类与切换；不调用 `scrollIntoView`；审计标记文本 / 类 / 图标；操作人缺省「系统」。

## 浏览器验证记录（mock + Vite dev，admin 登录）

- 导出 `!alpha-lead-dm:agentteams.local`（9 个原始事件 → 6 个气泡）与 `!proj-login:agentteams.local`（25 个原始事件 → 23 个气泡），打开 `/agentteams/replay/<id>`：无 pageerror；头部房间名、导出时间、事件数与包一致；气泡的事件 id 对应的房间事件时间戳单调不减，DOM 位置自上而下。
- 内容：29 个气泡里 22 个能在气泡里找到房间消息原文的开头；其余 7 个的原文是结构化载荷（工具调用、SDK 原始输出、后来被编辑替换的「处理中...」占位），界面渲染成过程面板 / 工具卡片 / 编辑后的正文，这 7 个只做了看图核对，没有自动化逐字比对。
- `?eventId=`：两个回放各取一条，只有目标行带高亮类。不会自动滚动（同原版）。
- 审计标记：mock 种子里没有按事件 id 能命中的审计，用 mock 自带的 `POST /api/agentteams/audit` 造了两条——一条在导出前（进包，按 `event_id` 命中 `$lead_0009`），一条在导出后（包里没有，只能靠兜底读到，标在 `$proj_0024`）。另有两处是种子 `hitl.*` 审计按 5 秒时间窗就近命中。
- 乱写的 32 位 hex →「回放不存在或已被清理。」；`not-a-valid-id` →「无效的回放链接。」。
- **没有在浏览器里验证的**：L1 / L2 账号下的审计兜底（只有单测）；`release.*` 按时间窗就近命中（单测覆盖）；宿主模式下的回放页。
- **未登录访问（后补，mock 18841 + Vite 6041）**：BFF 放行时未登录直接打开种子回放 → 显示回放、无侧栏、无报错，不存在的 id →「回放不存在或已被清理。」，非法 id →「无效的回放链接。」；关掉放行后未登录打开 → 登录页（接口 401），viewer 登录后回到同一地址并显示回放，admin 登录后打开不存在的 id →「回放不存在或已被清理。」。

## mock 缺口

回放相关接口（导出、按 id 读、审计读写）没有发现缺口。验证过程中看到一条与本页无关的 404：`GET /api/dashboard/theme/`。
