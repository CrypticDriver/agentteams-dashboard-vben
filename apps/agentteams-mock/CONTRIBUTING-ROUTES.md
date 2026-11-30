# 往 agentteams-mock 里加路由

本文说明怎么在骨架上补业务路由：文件放哪、怎么注册、怎么声明权限、状态放哪、怎么写测试。账号、种子、控制端点、已实现端点清单在 [README.md](./README.md)。

接口契约以源工程 `ref/dashboard/src/app/api/**` 为准，盘点文档（03 / 04）是索引；两者不一致时按源实现，并在 README §8.1 记一行。

本文最初是骨架阶段写给各域实现者的；六个域现在都已落地，文中的机制仍然有效，凡是已经和现状不一样的地方都改成了现状。各域自己的约定见 `docs/*.md`。

## 1. 一眼看懂

加一条路由要动的地方：

| 做什么 | 改哪里 |
| --- | --- |
| 写路由 | `src/routes/resources/<域>/…`（盘点 03：`entities`、`worker-config`、`worker-runtime`、`people`）或 `src/routes/platform/<域>/…`（盘点 04：`models-assets`、`projects-governance`）。每个域一个同名入口文件导出 `register(ctx)`，域内再按资源拆文件 |
| 挂上去 | 同目录 `index.ts` 的 `register()` 里调用一次 |
| 定义状态与种子 | `src/state/slices/<slice>.ts`（现有 14 个 slice，见 §5.1），种子细节放同名子目录 |
| 新增 slice（可选） | `src/state/slices/<域>.ts` + `src/state/index.ts` 的 `sliceFactories` 加一行 |
| 写测试 | `test/<域>-<资源>.test.ts`；跨域联动的写进 `test/integration-*.test.ts` |
| 登记 | README §6 的端点清单补一行 |

其余骨架文件（`src/app.ts`、`src/context.ts`、`src/http/**`、`src/routes/index.ts`、`src/matrix/**`、`src/state/events.ts`）正常情况下不用改。确实要改（例如新增公开路径前缀，见 §4.1）时，在交付说明里写明改了什么。

不用自己做的事（管线已经做了）：尾斜杠与 base path、请求日志、故障注入、`/api/agentteams/*` 的登录守卫、无状态部署的 501 降级、已注册路径上没注册的方法回 405、异常转 JSON、跨域。

## 2. 完整例子

下面三段代码是骨架阶段在本包里实际跑通过的示范（类型检查、三道 lint、测试都过），之后撤回。**字段、状态码、文件位置、断言里的数字只是为了演示机制，不是契约，也不是现在的实现**：真实的 Worker 路由在 `src/routes/resources/entities/workers.ts`，状态在 `src/state/slices/resources.ts`，比这里复杂得多（过渡态、事件、审计、Matrix 房间）。

### 2.1 状态与种子：`src/state/slices/resources.ts`

```ts
import type { SeedEnv } from '../seed-env';

import { SEED_DIRECTORY } from '../seed/directory';

export interface WorkerRecord {
  name: string;
  runtime: string;
  team: string;
  matrixUserID: string;
  roomID: string;
  phase: 'Running' | 'Sleeping';
  createdAt: string;
}

export interface ResourcesSlice {
  workers: WorkerRecord[];
}

export function seedResources(env: SeedEnv): ResourcesSlice {
  if (env.options.seed === 'empty') return { workers: [] };
  return {
    workers: SEED_DIRECTORY.workers.map((ref, index) => ({
      name: ref.name,
      runtime: ref.runtime,
      team: ref.team,
      matrixUserID: ref.matrixUserID,
      roomID: ref.roomID,
      phase: 'Running',
      // 时间一律从 env.bootMs 推，不要 Date.now()。
      createdAt: new Date(env.bootMs - (index + 1) * 86_400_000).toISOString(),
    })),
  };
}
```

### 2.2 路由：`src/routes/resources/workers.ts`

```ts
import type { MockContext } from '../../context';

import { json, param, query, readJson } from '../../http/respond';
import { isRecord } from '../../types';

export function register(ctx: MockContext): void {
  const { api, state } = ctx;

  api.get(
    '/api/agentteams/workers',
    (c) => {
      // 代理到 Controller 的路由：Controller 被拨成不可达时回源工程的 502 体。
      const down = ctx.controllerDown(c);
      if (down) return down;
      const team = query(c, 'team');
      // 每次请求现取 state.resources（reset 会整个换掉 slice，不要在外层缓存）。
      const workers = state.resources.workers.filter(
        (worker) => team === undefined || worker.team === team,
      );
      return json(c, { workers, total: workers.length });
    },
    { name: 'workers.list' },
  );

  api.put(
    '/api/agentteams/workers/:name',
    async (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const worker = state.resources.workers.find((w) => w.name === name);
      if (!worker) {
        return json(c, { message: `worker ${name} not found` }, 404);
      }
      const body = await readJson(c);
      if (!isRecord(body)) return json(c, { error: 'Invalid JSON body' }, 400);
      if (typeof body.runtime === 'string') worker.runtime = body.runtime;
      return json(c, worker);
    },
    { name: 'workers.update' },
  );

  api.post(
    '/api/agentteams/workers/:name/sleep',
    (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'sleep', 'worker', name);
      if (denied) return denied;
      const worker = state.resources.workers.find((w) => w.name === name);
      if (!worker) {
        return json(c, { message: `worker ${name} not found` }, 404);
      }
      // 延迟生效的状态变化走受管定时器：reset 时自动取消。
      ctx.timers.set(() => {
        const current = state.resources.workers.find((w) => w.name === name);
        if (current) current.phase = 'Sleeping';
      }, 300);
      return json(c, { name, phase: worker.phase }, 202);
    },
    { name: 'workers.sleep' },
  );
}
```

挂载：`src/routes/resources/index.ts`

```ts
import type { MockContext } from '../../context';

import { register as registerWorkers } from './workers';

export function register(ctx: MockContext): void {
  registerWorkers(ctx);
}
```

### 2.3 测试：`test/workers.test.ts`

```ts
import type { MockAppInstance } from '../src/app';

import { afterEach, describe, expect, it } from 'vitest';

import { at, bodyOf, createTestApp, list, loginAs, waitFor } from './helpers';

let mock: MockAppInstance;

afterEach(() => {
  mock.ctx.reset();
});

describe('workers（示例）', () => {
  it('列表按团队过滤；只读账号改不了；休眠延迟生效', async () => {
    mock = createTestApp();
    const admin = await loginAs(mock.app, 'admin');
    const viewer = await loginAs(mock.app, 'viewer');

    const alpha = await admin.get('/api/agentteams/workers/?team=alpha');
    expect(alpha.status).toBe(200);
    expect(at(alpha.body, 'total')).toBe(4);
    expect(list(alpha.body, 'workers').map((w) => at(w, 'name'))).toContain(
      'coder',
    );

    const denied = await viewer.put('/api/agentteams/workers/coder/', {
      body: { runtime: 'hermes' },
    });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({
      success: false,
      error: '权限等级 1 不允许 "update" 操作',
      action: 'update',
      resourceType: 'worker',
      resourceName: 'coder',
    });

    const sleep = await admin.post('/api/agentteams/workers/coder/sleep/');
    expect(sleep.status).toBe(202);
    await waitFor(
      () =>
        mock.ctx.state.resources.workers.find((w) => w.name === 'coder')
          ?.phase === 'Sleeping',
    );

    // 用控制面直接改状态，再看业务接口读到的值。
    await admin.call('PATCH', '/__mock/state/system', {
      body: { controller: { healthy: false } },
    });
    const down = await admin.get('/api/agentteams/workers/');
    expect(down.status).toBe(502);

    // cluster-status 自动按 state.resources.workers 计数。
    await admin.post('/__mock/deployment', {
      body: { controllerHealthy: true },
    });
    expect(
      at(
        await bodyOf(admin.get('/api/agentteams/cluster-status/')),
        'totalWorkers',
      ),
    ).toBe(5);
  });
});
```

## 3. 注册路由

```ts
ctx.api.get | post | put | patch | delete (path, handler, { name });
```

- **所有 `/api/*` 路由都经 `ctx.api` 注册，不要直接 `app.get`。** 绕过它就没有请求日志、故障注入和登录守卫，`GET /__mock/routes` 里也看不到。
- `path` 用 hono 语法、不带尾斜杠：`/api/agentteams/workers/:name`。带和不带尾斜杠的请求都会命中，设了 base path 时带前缀的也会命中，不用重复注册。
- 多段通配用 `/:rest{.+}`（例子见 `src/routes/dashboard.ts` 的插件静态文件路由）。
- `handler` 的类型是 `Handler = (c: Ctx) => Response | Promise<Response>`（`src/types.ts`）。
- `name` 是请求日志的 `route` 字段，也是故障规则 `match.route` 的匹配对象。按 `<域>.<资源>.<动作>` 起名（`workers.list`、`teams.members.add`），全局唯一。不给时缺省为 `"<METHOD> <path>"`。
- 同一个「方法 + 路径」只注册一次，先注册的生效。
- 静态路径和参数路径撞车时（`/workers/batch` 与 `/workers/:name`），把静态的那条先注册。
- 整条路径都没注册的 `/api/*` 由骨架回 `501 { code: "MOCK_UNIMPLEMENTED", … }` 并记进 `GET /__mock/unimplemented`。这张表就是待办清单：每补一条，它少一行。
- 路径已注册、只是这个方法没注册时回 **405、空体**（Next.js 对没有导出对应方法的 route 文件就是这么回的），请求日志里的路由名是 `method-not-allowed`，不进 unimplemented 表。`/api/agentteams/*` 下登录守卫排在 405 之前，没登录先得 401。HEAD 按 GET 处理。
- 第三个参数还可以带 `audit: 'proxy'`，见 §6「审计联动」。
- `ctx.api.beforeEach(hook)` 登记一个在每个 `/api/*` 请求进入 handler 之前跑的钩子，资源域用它把到期的过渡态落地（`src/routes/resources/entities/store.ts` 的 `settle`）。

### 3.1 读请求、写响应：`src/http/respond.ts`

| 函数 | 说明 |
| --- | --- |
| `json(c, body, status = 200, headers = {})` | JSON 响应。状态码可以是任意数字，`body` 可以是 `unknown` |
| `text(c, body, status = 200, headers = {})` | `text/plain; charset=utf-8` |
| `binary(c, bytes, headers, status = 200)` | 字节流（下载类接口），`content-type` 与 `content-disposition` 自己给 |
| `readJson(c)` | 读 JSON 请求体；空体或不是合法 JSON 时返回 `undefined`，由路由决定回什么错 |
| `param(c, name)` | 路径参数，已解码；缺失为空串 |
| `query(c, name)` | 查询参数；缺失或空串为 `undefined` |
| `bearerToken(c)` | `Authorization: Bearer` 的值 |
| `unauthorized(c)` | `401 { error: "Unauthorized" }` |

统一用这些函数，不要直接 `c.json()`：hono 的类型不收 501 这类状态码，也不收 `unknown` 的响应体。

`src/types.ts` 的 `isRecord(value)` 用来把 `unknown` 收窄成对象，配合 `readJson` 使用。

深层函数里发现契约错误、不方便层层返回时，`throw new HttpError(status, body)`（`src/http/errors.ts`），管线会转成对应响应。其它异常一律变成 `500 { error: "mock internal error", detail }`，所以看到这个体就是 mock 自己的 bug。

multipart 请求用 `await c.req.formData()`。管线只自动记录 JSON 请求体，multipart 的要自己写一份摘要：`c.set('logBody', { file: file.name, size: file.size })`。

## 4. 登录与权限

### 4.1 登录守卫（自动）

`/api/agentteams/*` 下的每条已注册路由，在进入 handler 之前已经过了登录守卫（等价源工程 `src/middleware.ts`）：

| 情况 | 响应 |
| --- | --- |
| 没登录 | `401 { error: "Unauthorized" }` |
| 无状态部署，凭据无效 | `401 { error: "凭据无效或已失效，请重新登录", detail }` |
| 无状态部署，后端不可达 | `503 { error: "无法解析身份（后端不可达）", detail }` |
| 无状态部署，访问需要服务端凭据的能力 | `501 { success: false, error, code: "STATIC_MODE_UNAVAILABLE", capability }` |

最后一行按路径前缀自动判定，B5 不用自己写。已登记的前缀：`/api/agentteams/storage/`、`/wen-tian/logs`、`/logs/`、`/debug-log`、`/agentspecs/`、`/skills/nacos`、`/models/probe`、`/infrastructure`（表在 `src/http/guards.ts` 的 `STATELESS_DEGRADED`）。

公开路径（不需要登录）只有 `/api/agentteams/setup/ensure-ai`、`/setup/backends`、`/mode`、`/healthz`（同文件的 `PUBLIC_PREFIXES`）。和源的 `middleware.ts` 一样按前缀匹配，所以 `/api/agentteams/mode` 这个前缀把 `/models/probe`、`/model-access-tables` 也一并放行了（`test/integration-guards.test.ts` 锁住了这一点）。源里发现别的公开路径或降级前缀时，改这两张表，并在交付说明里写明。

`/api/agentteams/` 之外的前缀（`/api/higress/*`、`/api/dashboard/*` 等）不经守卫，由路由自己判断，写法参考 `src/routes/higress.ts`。

handler 里取身份：

```ts
const identity = ctx.identity(c); // /api/agentteams/* 下一定有值
identity?.username; // Dashboard 用户名
identity?.level; // 3 管理员 / 2 可操作 / 1 只读；可能是 undefined，按 1 处理
identity?.teams;
identity?.matrixUserId;
```

### 4.2 级别门

级别和可做的动作（`src/http/guards.ts` 的 `LEVEL_PERMISSIONS`）：

| 级别     | 动作                                                |
| -------- | --------------------------------------------------- |
| 1 只读   | `view`                                              |
| 2 可操作 | `view`、`wake`、`sleep`、`ensure-ready`             |
| 3 管理员 | 以上全部，加 `create`、`update`、`delete`、`manage` |

注意 Dashboard 级别和 Controller CR 里的 `permissionLevel` 方向相反（CR 里 1 是管理员）。`SEED_DIRECTORY.humans` 里存的是 CR 的值。

源路由里调了哪个函数，这里就用对应的那个，403 体与源逐字一致：

| 源 | mock | 403 的 `error` |
| --- | --- | --- |
| `enforceLevelOnlyRbac(req, action, resourceType, name)` | `ctx.rbac.levelOnly(c, action, resourceType, name)` | `权限等级 N 不允许 "<action>" <resourceType> 操作` |
| `enforceServerSideRbac(req, action, 'worker' \| 'team', name)` | `ctx.rbac.serverSide(c, action, 'worker' \| 'team', name)` | `权限等级 N 不允许 "<action>" 操作` |
| `checkPermissionByLevel(level, action)` | `ctx.rbac.can(level, action)` | 自己拼响应 |

前两个通过时返回 `null`，否则返回现成的响应：

```ts
const denied = ctx.rbac.levelOnly(c, 'update', 'gateway.consumer', name);
if (denied) return denied;
```

403 体完整形状：`{ success: false, error, action, resourceType, resourceName }`。

源路由没有级别门的（很多只读代理、以及由 Controller 自己判权限的接口），mock 也不要加。

测试里用不同级别的账号登录来走各分支，密码都是「用户名 + 123」：`admin`（3）、`operator` / `alice`（2）、`viewer` / `observer`（1）。完整账号表见 README §2。

### 4.3 Controller 不可达

代理到 Controller 的路由，在处理前加一句：

```ts
const down = ctx.controllerDown(c);
if (down) return down;
```

`POST /__mock/deployment { "controllerHealthy": false }` 之后它返回源工程 `proxyToAgentTeams` 的 502 体。不走 Controller 的路由（纯 BFF 逻辑、直连 MinIO / Nacos 的）不要加。

## 5. 状态

### 5.1 slice

状态容器是若干 slice，表在 `src/state/index.ts`：

```ts
export const sliceFactories = {
  auth: seedAuth,
  system: seedSystem,
  matrix: seedMatrix,
  dashboard: seedDashboard,
  higress: seedHigress,
  // 盘点 03（Controller 资源）
  resources: seedResources,
  workerConfig: seedWorkerConfig,
  workerRuntime: seedWorkerRuntime,
  people: seedPeople,
  catalog: seedCatalog,
  // 盘点 04（平台域）
  models: seedModels,
  assets: seedAssets,
  projects: seedProjects,
  governance: seedGovernance,
};
```

`MockState` 的类型、`GET | PATCH /__mock/state/<slice>`、reset 都从这张表推出来。要新增 slice 时在表里加一行。

规则：

1. **slice 必须能 JSON 序列化。** 不放 `Map`、`Set`、`Buffer`、定时器句柄、函数。文件内容用字符串或 base64。
2. **种子是确定的。** id 写死，时间从 `env.bootMs` 推，不用 `Date.now()` 和 `Math.random()`。测试里有一条「reset 两次、同一请求序列的响应逐字节相同」，会把不确定的种子抓出来。
3. **`env.options.seed === 'empty'` 时给空集合。** 这是「全新环境」场景。
4. **运行期生成的 id 也要确定。** 在 slice 里放一个计数器（`nextId: 1`），不要用随机数或时间戳。
5. **不要在模块级或 `register()` 外层缓存 slice 引用。** reset 会把 `ctx.state.resources` 整个换成新对象。在 `register()` 里解构 `const { state } = ctx` 没问题（`state` 这个对象不变），但 `const workers = state.resources.workers` 只能写在 handler 里面。
6. **当前时间用 `ctx.clock.now()`。** 测试用固定时钟（`2026-01-15T08:00:00Z`），`/__mock/clock` 可以拨表。
7. **延迟行为用 `ctx.timers.set(fn, ms)`，不要裸 `setTimeout`。** 受管定时器在 reset 时自动取消，也不会拖住进程退出。回调里重新从 `state` 取对象，不要闭包住旧对象。
8. **slice 之外的运行期对象**（缓存、句柄）用 `ctx.onReset(() => …)` 登记清理。

`SeedEnv` 的字段（`src/state/seed-env.ts`）：`bootMs`、`baseSeq`、`resetSeq`、`options: { seed, dropSessions, confirmationSuffix }`、`defaults`、`previous`（上一轮的 state，需要跨 reset 保留数据的 slice 自己取）。

### 5.2 种子要和 Matrix 夹具对上

聊天页会拿 Worker / Team / Human 的 `matrixUserID`、`roomID` 去对 Matrix 房间，对不上就是空白或错位。这些值的唯一来源是 `src/state/seed/directory.ts`：

- `SEED_DIRECTORY.managers / workers / teams / humans / workflows`：名字、runtime、所属团队、MXID、房间 ID；
- `mxid('coder')` → `@coder:agentteams.local`，`roomId('alpha-team')` → `!alpha-team:agentteams.local`；
- `SEED_ACCOUNTS`：登录账号与级别。

资源夹具从这里取这几个字段，再补齐其余字段，**不要另写一份 MXID 或房间 ID**。对照表见 README §3.4。盘点 03 §12 的示例夹具用的是另一套名字（如 `alice-dev`、`alpha-team`），以 `SEED_DIRECTORY` 为准；要加新的 Worker / Team 时，先在 `SEED_DIRECTORY` 里加，再考虑要不要给它配 Matrix 房间。

### 5.3 已有的联动

- `GET /api/agentteams/cluster-status` 的三个计数：`state.resources.workers / teams / humans` 存在时（数组取长度，对象取键数）按它实时计数（缺省种子是 12 / 4 / 13），否则退回 `state.system.cluster` 里的固定值。
- **资源事件**（`src/state/events.ts`）：Worker / Team / Human / Manager 的创建、删除、phase 变化、重启、runtime 变化由 `entities` 与 `people` 域通过 `ctx.events.emit(…)` 发出，其它域用 `ctx.events.on(…)` 订阅来做级联清理和联动。新域需要「Worker 被删后清掉自己的数据」时订阅 `worker.deleted`，不要去改删除路由。直接 `PATCH /__mock/state/resources` 改出来的变化不发事件。
- **按名字查资源**用 `src/state/resource-lookup.ts`，不要各域自己遍历 `state.resources`；「Worker 是否在跑」这类判断也在那里，配置面与运行面的「未运行」分支都跟着它走。
- **Matrix 房间**的创建、成员退出、重名复用都在 `src/matrix/provision.ts`，规则见 README §8.2。
- 上面这些联动的对外表现列在 README §7。
- 部署形态开关都在 `state.system.deployment`：`mode`（`embedded | k8s`）、`authMode`、`higressAdapterMode`（`embedded | external`）、`sharedMode`、`authDisabled`。路由需要分支时直接读。
- 盘点 03 §12.8 设想的开关在骨架里的对应：

| 盘点 03 的写法 | 骨架里的实现 |
| --- | --- |
| 请求头 `x-mock-level` | 不支持。用不同级别的账号登录 |
| `platform.healthy = false` | `state.system.controller.healthy`，`POST /__mock/deployment { controllerHealthy }`，路由里 `ctx.controllerDown(c)` |
| `platform.setupRequired` | `POST /__mock/setup { setupRequired }` |
| `platform.mode` | `POST /__mock/deployment { mode }` |
| `toggles.stateless` | `POST /__mock/deployment { authMode: "stateless" }`，501 降级由守卫自动处理 |
| `toggles.higressAdapterMode` | `POST /__mock/deployment { higressAdapterMode }` |
| `toggles.sharedMode` | `POST /__mock/deployment { sharedMode }` |

域内需要新开关时，放进自己的 slice，用 `PATCH /__mock/state/<slice>` 切换，不用新增控制端点。针对单条路由的错误（某接口回 500、超时、断连）不用写开关，`POST /__mock/fault` 已经能对任意路由名或路径前缀注入。

## 6. 契约上容易踩的点

出自盘点 03 §1 与 §12.7，实现前请读原文：

- **错误体有好几种形状**，客户端按 `message` → `error` → `detail` 的顺序取文案：BFF 自己的 `{ error }`、级别门的 `{ success: false, error, action, … }`、Controller 透传的 `{ message }`、HTML 兜底的 `{ message, upstream_status }`、无状态的 `{ …, code: "STATIC_MODE_UNAVAILABLE" }`、member-config 的 `{ error: <错误码> }`。每条路由用哪种，看源路由。
- **2xx 且不是 204 的响应必须是 `application/json`**（`healthz`、`status`、下载类接口除外），否则客户端抛 `API returned non-JSON response`。删除和动作类接口要么回 204，要么回 JSON。
- **删除仍属于某团队的 Worker 回 409**，`message` 里必须含 `member of team <团队名>`，客户端用正则取团队名。
- **`?controllerUrl=` 一律忽略。**
- **ETag 条件读**（`/workers?fields=spec`、`/version`、`/skills`、`/mcps`）可以不做，客户端没有 ETag 时每次全量读。要做的话 304 不带体，ETag 整串比较。
- **审计联动**：源的 `proxyToAgentTeams` 对 POST / PUT / PATCH / DELETE 追加审计记录。源路由走的是 `proxyToAgentTeams` 时，注册时带上 `{ name, audit: 'proxy' }`，管线在 handler 返回后按源 `proxy-helper.ts` 的规则（方法、排除表、状态码）自动记一条。上游路径与 BFF 路径不同、或一次请求里代理了不止一步时，在 handler 里调 `proxyAuditPath(c, upstreamPath)`（`src/http/registrar.ts`；传 `null` 表示这次不记）。源路由自己调 `appendAuditLog` 的（不经代理），用 `src/state/slices/governance/audit.ts` 的 `appendAudit`。细节见 `docs/b5b-projects-governance.md` §3。
- **不存在的路由**保持不注册。路径上有别的方法已注册的（`GET /teams/:name`）得到 405，与源一致；整条路径都没有的（`GET /workers/:name/status`）得到 501 而不是源的 404。客户端不调用这些路径；需要严格 404 时显式注册一条回 404 的路由。

## 7. 测试

`test/helpers.ts` 提供：

| 名称 | 说明 |
| --- | --- |
| `createTestApp(options?)` | 固定时钟、机器人延迟很短的实例。`options.extend` 可以临时挂路由 |
| `loginAs(app, username)` | 返回已登录的 `Client`，密码缺省是「用户名 + 123」 |
| `new Client(app)` | 未登录的客户端 |
| `client.get / post / put / delete(path, { body, headers })` | 返回 `{ status, body, text, headers }`；对象体按 JSON 发 |
| `client.call(method, path, options)` | 其它方法（`PATCH`） |
| `statusOf(p)`、`bodyOf(p)`、`textOf(p)` | 只取状态码 / 解析后的体 / 原文 |
| `at(value, ...path)`、`list(value, ...path)`、`text(value, ...path)` | 从 `unknown` 里按路径取值 |
| `waitFor(() => 条件)` | 轮询等定时器生效 |
| `mxid(name)`、`roomId(name)` | 拼 MXID / 房间 ID |

约定：

- 每个文件开头固定这三行，保证定时器和挂起的请求不泄漏到下一个用例：

  ```ts
  let mock: MockAppInstance;

  afterEach(() => {
    mock.ctx.reset();
  });
  ```

- 测试直接走 `app.request()`，不起端口。
- 请求路径带尾斜杠（前端就是这么发的）。
- 准备数据有两种办法：`PATCH /__mock/state/<slice>`（深合并：对象递归合并，数组整体替换），或者直接改 `mock.ctx.state`。
- 每条路由至少覆盖：正常路径、级别不够的 403（有级别门时）、资源不存在、请求体非法。
- 不要断言某条路径「没实现」。`test/skeleton.test.ts` 用的是 `/api/agentteams/zz-not-implemented` 这种不会有人实现的路径，就是为了后续补路由时不用回头改它。

### 7.1 lint 会拦的写法

这些规则来自仓库配置，改不了，提前避开：

| 写法 | 改成 |
| --- | --- |
| `(await client.get(x)).status` | `await statusOf(client.get(x))`，或先赋给变量 |
| `expect(x, '说明').toBe(y)` | 去掉第二个参数，说明写成注释 |
| `if (…) expect(…)` | 不要在条件里写断言 |
| `describe('URL 形式')`、`it('AI 路由 …')` | 标题以中文或小写单词开头。自动修复会把首个拉丁字母改成小写，`URL` 变 `uRL` |
| `delete obj[key]` | `Reflect.deleteProperty(obj, key)` |
| `function f(options = { a: 1 })` | 参数缺省值不用对象字面量，在函数体里合并 |
| `console.log` | `process.stdout.write` |
| 直接用 `Buffer`、`process` | `import { Buffer } from 'node:buffer'`、`import process from 'node:process'` |
| `list.filter(…)[0]` | `list.find(…)` |
| `process.exit()` | 设 `process.exitCode` 后自然退出 |
| 带字母的十六进制字面量（`0x4e`） | 用十进制。oxlint 要大写、oxfmt 改回小写，两边来回打架 |
| 嵌套三元表达式 | 拆成变量或 `if`。oxlint 要加括号、oxfmt 会去掉 |

另外按 PORTING-GUIDE：不写 `// @ts-nocheck`，不写文件级 `eslint-disable`，不铺 `any`。确实需要时用行级 disable 并写明原因。

## 8. 提交前的门禁

```bash
PKG=<仓库根>/apps/agentteams-mock

# 类型与测试
pnpm -C $PKG typecheck
pnpm -C $PKG test

# 三道 lint，在仓库根目录跑，只针对本包的文件
cd <仓库根>
FILES=$(find apps/agentteams-mock -path '*/node_modules' -prune -o -type f \( -name '*.ts' -o -name '*.mjs' \) -print | sort)
pnpm exec oxlint --fix --type-aware $FILES
pnpm exec oxfmt $FILES
pnpm exec eslint --fix $FILES

# 再不带修复跑一遍确认干净（前一步的格式化可能把 lint 修过的地方改回去）
pnpm exec oxlint --type-aware $FILES
pnpm exec oxfmt --check $FILES
pnpm exec eslint $FILES
```

再起一次真实进程看一眼（换个端口，避免和别人的实例冲突）：

```bash
AT_MOCK_PORT=18787 pnpm -C $PKG start
curl -s http://127.0.0.1:18787/__mock/routes | head        # 新路由在不在
curl -s http://127.0.0.1:18787/__mock/unimplemented         # 前端还撞了哪些没实现的路径
```

验完把进程杀掉。

## 9. 交付时顺手做的事

- README §6 的端点清单补上新路由（方法 + 路径、路由名、测试文件）。
- 源与盘点文档不一致的地方记进 README §8.1；没有源码可对、自己定的行为记进 §8.2；命名与简化记进 §8.4。域内细节写进 `docs/<域>.md`。
- 改了骨架文件（`src/http/**`、`src/context.ts`、`src/app.ts`、`src/routes/index.ts`）的，在交付说明里列出来。
