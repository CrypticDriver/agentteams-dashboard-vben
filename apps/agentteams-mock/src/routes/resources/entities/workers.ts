import type { MockContext } from '../../../context';
import type { McpServerRef, WorkerRow } from '../../../state/slices/resources';
import type { Ctx, JsonObject } from '../../../types';

import { Buffer } from 'node:buffer';

import { proxyAuditPath } from '../../../http/registrar';
import { json, param, query, readJson } from '../../../http/respond';
import { sha256 } from '../../../state/slices/catalog/seed-millforge';
import {
  defaultImage,
  imageTag,
} from '../../../state/slices/resources/seed-workers';
import { LLM_FIELDS } from '../../../state/slices/resources/types';
import { isRecord } from '../../../types';
import { guardWorkerStart, guardWorkerWrite } from './higress-guard';
import { restartRunner } from './restart';
import {
  addWorker,
  bumpSpec,
  delayOf,
  iso,
  isRemoving,
  noContent,
  proxied,
  schedule,
  setPhase,
  settle,
  SLEEPING_PHASES,
  sleepWorker,
  upstreamError,
  wakeWorker,
  workerTable,
} from './store';

/** `fields=spec` / `fields=status` 两个投影的列（盘点 03 §3 的建议划分）。 */
const SPEC_KEYS: readonly string[] = [
  'name',
  'model',
  'modelProvider',
  'runtime',
  'image',
  'containerManaged',
  'team',
  'role',
  'skills',
  'mcpServers',
  'agents',
  'version',
  'env',
  'envEditable',
  ...LLM_FIELDS,
];
const STATUS_KEYS: readonly string[] = [
  'name',
  'phase',
  'state',
  'containerState',
  'matrixUserID',
  'roomID',
  'message',
  'exposedPorts',
  'stateStartedAt',
  'lastActivityAt',
  'lastTaskSummary',
  'agentStatus',
  'runningTaskCount',
  'lastRunAt',
  'lastFinishAt',
];

const DESIRED_STATES: ReadonlySet<string> = new Set([
  'Running',
  'Sleeping',
  'Stopped',
]);
const NAME_PATTERN = /^[A-Z0-9][\w.-]*$/i;
const ETAG_PATTERN = /^W\/"([a-f0-9]{32})\.([\w-]+)"$/;
const VARY = 'Authorization, Cookie';

/** 源 `isValidNameSegment`（lib/skill-package.ts）。 */
function isValidNameSegment(value: string): boolean {
  if (value === '' || value === '.' || value === '..') return false;
  if (value.includes('/') || value.includes('\\')) return false;
  return NAME_PATTERN.test(value);
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Worker 行 → 响应体。`keys` 给了就按投影裁列；
 * 非 L3 会话照源 `filterEnvironmentResponse` 去掉 `env` 并把 `envEditable` 置 false。
 */
function view(
  row: WorkerRow,
  level: number | undefined,
  keys?: readonly string[],
): JsonObject {
  const source: JsonObject = { ...row };
  let out = source;
  if (keys) {
    out = {};
    for (const key of keys) {
      if (source[key] !== undefined) out[key] = source[key];
    }
  }
  if (level !== 3) {
    Reflect.deleteProperty(out, 'env');
    out.envEditable = false;
  }
  return out;
}

/** `fields` → 投影列；`undefined` = 全量；`null` = 非法值。 */
function projectionOf(
  fields: string | undefined,
): null | readonly string[] | undefined {
  if (fields === undefined) return undefined;
  const parts = fields.split(',').map((part) => part.trim());
  if (parts.some((part) => part !== 'spec' && part !== 'status')) return null;
  const keys: string[] = [];
  if (parts.includes('spec')) keys.push(...SPEC_KEYS);
  if (parts.includes('status')) {
    keys.push(...STATUS_KEYS.filter((key) => !keys.includes(key)));
  }
  return keys;
}

function stringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return (value as unknown[]).filter(
    (item): item is string => typeof item === 'string',
  );
}

function mcpList(value: unknown): McpServerRef[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: McpServerRef[] = [];
  for (const item of value as unknown[]) {
    if (!isRecord(item) || typeof item.name !== 'string') continue;
    out.push({
      name: item.name,
      url: textOf(item.url),
      transport: textOf(item.transport),
    });
  }
  return out;
}

function stringMap(value: unknown): Record<string, string> | undefined {
  if (!isRecord(value)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string') out[key] = item;
  }
  return out;
}

/** `env` 与 `llm*`：创建与更新共用（空串 = 清除）。 */
function applyTuning(worker: WorkerRow, body: JsonObject): void {
  const env = stringMap(body.env);
  if (env) worker.env = env;
  for (const key of LLM_FIELDS) {
    const value = body[key];
    if (typeof value !== 'string') continue;
    if (value === '') Reflect.deleteProperty(worker, key);
    else worker[key] = value;
  }
}

/** `POST /workers` 的 Controller 侧校验；通过返回 null。 */
function createError(
  body: JsonObject,
  table: Record<string, WorkerRow>,
): null | { message: string; status: number } {
  const name = textOf(body.name);
  if (name === '') return { status: 400, message: 'name is required' };
  if (textOf(body.runtime) === '') {
    return { status: 400, message: 'runtime is required' };
  }
  if (!NAME_PATTERN.test(name)) {
    return { status: 400, message: `invalid worker name: ${name}` };
  }
  if (name.length < 3 || name.length > 20) {
    return {
      status: 400,
      message: `failed to provision worker ${name}: access key length should be between 3 and 20`,
    };
  }
  if (body.state !== undefined && !DESIRED_STATES.has(textOf(body.state))) {
    return {
      status: 400,
      message: 'state must be Running, Sleeping or Stopped',
    };
  }
  if (table[name]) {
    return { status: 409, message: `worker ${name} already exists` };
  }
  return null;
}

/** `PUT /workers/:name` 的合并语义（盘点 03 §3）。 */
function applyUpdate(
  ctx: MockContext,
  worker: WorkerRow,
  body: JsonObject,
): void {
  const { state } = ctx;
  const before = { image: worker.image, runtime: worker.runtime };

  if (typeof body.model === 'string') worker.model = body.model;
  if (typeof body.modelProvider === 'string') {
    if (body.modelProvider === '') {
      Reflect.deleteProperty(worker, 'modelProvider');
    } else {
      worker.modelProvider = body.modelProvider;
    }
  }
  const runtime = textOf(body.runtime);
  const image = textOf(body.image);
  if (runtime !== '' && runtime !== worker.runtime) {
    worker.runtime = runtime;
    // 换 runtime 而没指定镜像 → 换成该 runtime 的默认镜像。
    if (image === '') worker.image = defaultImage(runtime);
  }
  if (image !== '') worker.image = image;
  if (typeof body.agents === 'string') worker.agents = body.agents;
  if (typeof body.containerManaged === 'boolean') {
    worker.containerManaged = body.containerManaged;
  }
  const skills = stringList(body.skills);
  if (skills) worker.skills = skills;
  const mcpServers = mcpList(body.mcpServers);
  if (mcpServers) worker.mcpServers = mcpServers;
  applyTuning(worker, body);
  // SOUL 只写不回读。
  if (typeof body.soul === 'string') {
    state.resources.souls[worker.name] = body.soul;
  }

  // 改期望状态 ≡ wake / sleep。
  const desired = textOf(body.state);
  if (desired === 'Running') wakeWorker(ctx, worker);
  else if (desired !== '') sleepWorker(ctx, worker, desired);

  if (before.image !== worker.image || before.runtime !== worker.runtime) {
    if (SLEEPING_PHASES.has(worker.state)) {
      // 容器没在跑：下次唤醒直接用新镜像。
      worker.version = imageTag(worker.image);
    } else {
      worker.containerState = 'restarting';
      worker.message = '';
      worker.stateStartedAt = iso(ctx.clock.now());
      setPhase(ctx, worker, 'Updating');
      schedule(
        ctx,
        'worker',
        worker.name,
        'update',
        delayOf(state, 'updateMs', 0),
      );
    }
  }
  if (before.runtime !== worker.runtime) {
    ctx.events.emit('worker.runtime-changed', {
      name: worker.name,
      previous: before.runtime,
      runtime: worker.runtime,
    });
  }
  bumpSpec(state);
}

export function registerWorkers(ctx: MockContext): void {
  const { state } = ctx;

  const restart = restartRunner(ctx);

  /** BFF 本地就结束的响应（env 门、外部 Higress 守卫）：没到上游，不记代理审计。 */
  const local = (c: Ctx, response: Response): Response => {
    proxyAuditPath(c, null);
    return response;
  };

  /** env 门（盘点 03 §1.8）：body 带 `env` 且不是 L3 → 403。 */
  const envGate = (c: Ctx, body: unknown): null | Response => {
    if (!isRecord(body) || !Object.hasOwn(body, 'env')) return null;
    if (ctx.identity(c)?.level === 3) return null;
    return local(c, json(c, { error: '环境变量仅允许管理员修改' }, 403));
  };

  /** 取一个可操作的 Worker；不存在 404，正在删除 409。 */
  const lookup = (c: Ctx, name: string): Response | WorkerRow => {
    const worker = workerTable(state)[name];
    if (!worker) return upstreamError(c, 404, 'worker not found');
    if (isRemoving(state, name)) {
      return upstreamError(c, 409, `worker ${name} is being deleted`);
    }
    return worker;
  };

  ctx.api.get(
    '/api/agentteams/workers',
    (c) => {
      const down = ctx.controllerDown(c);
      if (down) return down;
      settle(ctx);

      const fields = query(c, 'fields');
      const keys = projectionOf(fields);
      if (keys === null) {
        return upstreamError(c, 400, `invalid fields parameter: ${fields}`);
      }
      const team = query(c, 'team');
      const rows = Object.values(workerTable(state)).filter(
        (worker) => team === undefined || worker.team === team,
      );
      const identity = ctx.identity(c);
      const level = identity?.level;
      const body = {
        workers: rows.map((row) => view(row, level, keys)),
        total: rows.length,
      };
      if (fields !== 'spec') return proxied(c, body);

      // 条件读只对 `fields=spec` 生效；ETag 的作用域含调用方身份（源 agentteams-proxy.ts）。
      const scope = sha256(
        JSON.stringify([team ?? '', identity?.username ?? '', level ?? null]),
      ).slice(0, 32);
      const digest = sha256(
        JSON.stringify(rows.map((row) => view(row, 3, keys))),
      ).slice(0, 12);
      const upstream = `"spec-${state.resources.specVersion}-${digest}"`;
      const etag = `W/"${scope}.${Buffer.from(upstream, 'utf8').toString('base64url')}"`;
      const match = ETAG_PATTERN.exec(c.req.header('if-none-match') ?? '');
      if (
        match &&
        match[1] === scope &&
        Buffer.from(match[2] ?? '', 'base64url').toString('utf8') === upstream
      ) {
        return c.body(null, 304, {
          ETag: etag,
          'Cache-Control': 'private, no-store',
          Vary: VARY,
        });
      }
      return proxied(c, body, 200, { ETag: etag, Vary: VARY });
    },
    { name: 'workers.list', audit: 'proxy' },
  );

  ctx.api.post(
    '/api/agentteams/workers',
    async (c) => {
      const body = await readJson(c);
      const gated = envGate(c, body);
      if (gated) return gated;
      const denied = ctx.rbac.serverSide(c, 'create', 'worker', '*');
      if (denied) return denied;
      const guarded = guardWorkerWrite(c, state, body);
      if (guarded) return local(c, guarded);
      const down = ctx.controllerDown(c);
      if (down) return down;
      settle(ctx);

      if (!isRecord(body)) return upstreamError(c, 400, 'invalid request body');
      const failure = createError(body, workerTable(state));
      if (failure) return upstreamError(c, failure.status, failure.message);

      const row = addWorker(ctx, {
        name: textOf(body.name),
        runtime: textOf(body.runtime),
        model: textOf(body.model),
        modelProvider: textOf(body.modelProvider),
        image: textOf(body.image),
        soul: textOf(body.soul),
        agents: textOf(body.agents),
        skills: stringList(body.skills),
        mcpServers: mcpList(body.mcpServers),
        state: body.state === undefined ? undefined : textOf(body.state),
        containerManaged:
          typeof body.containerManaged === 'boolean'
            ? body.containerManaged
            : undefined,
      });
      applyTuning(row, body);
      return proxied(c, view(row, ctx.identity(c)?.level), 201);
    },
    { name: 'workers.create', audit: 'proxy' },
  );

  ctx.api.get(
    '/api/agentteams/workers/:name',
    (c) => {
      const down = ctx.controllerDown(c);
      if (down) return down;
      settle(ctx);
      const worker = workerTable(state)[param(c, 'name')];
      if (!worker) return upstreamError(c, 404, 'worker not found');
      return proxied(c, view(worker, ctx.identity(c)?.level));
    },
    { name: 'workers.get', audit: 'proxy' },
  );

  ctx.api.put(
    '/api/agentteams/workers/:name',
    async (c) => {
      const name = param(c, 'name');
      const body = await readJson(c);
      const gated = envGate(c, body);
      if (gated) return gated;
      const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
      if (denied) return denied;
      const guarded = guardWorkerWrite(c, state, body);
      if (guarded) return local(c, guarded);
      const down = ctx.controllerDown(c);
      if (down) return down;
      settle(ctx);

      if (!isRecord(body)) return upstreamError(c, 400, 'invalid request body');
      const worker = lookup(c, name);
      if (worker instanceof Response) return worker;
      if (body.state !== undefined && !DESIRED_STATES.has(textOf(body.state))) {
        return upstreamError(
          c,
          400,
          'state must be Running, Sleeping or Stopped',
        );
      }
      applyUpdate(ctx, worker, body);
      return proxied(c, view(worker, ctx.identity(c)?.level));
    },
    { name: 'workers.update', audit: 'proxy' },
  );

  ctx.api.delete(
    '/api/agentteams/workers/:name',
    (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'delete', 'worker', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      settle(ctx);

      const worker = workerTable(state)[name];
      if (!worker) return upstreamError(c, 404, 'worker not found');
      // 重复删除幂等。
      if (isRemoving(state, name)) return noContent(c);
      if (worker.team !== '') {
        return upstreamError(
          c,
          409,
          `worker ${name} is a member of team ${worker.team}; remove it from the team first`,
        );
      }
      // 删除异步可见：到点才从列表里消失（UI 的「删除中」遮罩）。
      schedule(ctx, 'worker', name, 'remove', delayOf(state, 'deleteMs', 0));
      return noContent(c);
    },
    { name: 'workers.delete', audit: 'proxy' },
  );

  ctx.api.post(
    '/api/agentteams/workers/:name/wake',
    (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'wake', 'worker', name);
      if (denied) return denied;
      settle(ctx);
      const guarded = guardWorkerStart(c, state, workerTable(state)[name]);
      if (guarded) return local(c, guarded);
      const down = ctx.controllerDown(c);
      if (down) return down;

      const worker = lookup(c, name);
      if (worker instanceof Response) return worker;
      return proxied(c, { name, phase: wakeWorker(ctx, worker) });
    },
    { name: 'workers.wake', audit: 'proxy' },
  );

  ctx.api.post(
    '/api/agentteams/workers/:name/sleep',
    (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'sleep', 'worker', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      settle(ctx);

      const worker = lookup(c, name);
      if (worker instanceof Response) return worker;
      return proxied(c, { name, phase: sleepWorker(ctx, worker) });
    },
    { name: 'workers.sleep', audit: 'proxy' },
  );

  ctx.api.post(
    '/api/agentteams/workers/:name/ensure-ready',
    (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'ensure-ready', 'worker', name);
      if (denied) return denied;
      settle(ctx);
      const guarded = guardWorkerStart(c, state, workerTable(state)[name]);
      if (guarded) return local(c, guarded);
      const down = ctx.controllerDown(c);
      if (down) return down;

      // 旧 Controller 没有这个端点（UI 据此隐藏按钮）。
      if (state.resources.toggles.ensureReadyUnsupported) {
        return upstreamError(c, 404, '404 page not found');
      }
      const worker = lookup(c, name);
      if (worker instanceof Response) return worker;
      return proxied(c, { name, phase: wakeWorker(ctx, worker) });
    },
    { name: 'workers.ensure-ready', audit: 'proxy' },
  );

  // BFF 本地编排（sleep → wake → ensure-ready → 轮询），不是薄代理：路由本身不带
  // `audit: 'proxy'`，由编排里的每一步各记一条（见 ./restart.ts）。
  ctx.api.post(
    '/api/agentteams/workers/:name/restart',
    async (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) {
        return json(c, { error: '非法 Worker 名' }, 400);
      }
      const denied = ctx.rbac.serverSide(c, 'wake', 'worker', name);
      if (denied) return denied;

      const outcome = await restart(c, name);
      if (!outcome.ok) {
        return json(
          c,
          { error: outcome.error ?? 'Worker 重启失败', phase: outcome.phase },
          502,
        );
      }
      return json(c, {
        success: true,
        note: 'Worker 已重启并确认就绪',
        phase: outcome.phase,
      });
    },
    { name: 'workers.restart' },
  );
}
