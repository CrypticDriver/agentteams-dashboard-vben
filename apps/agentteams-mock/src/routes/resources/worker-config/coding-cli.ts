import type { MockContext } from '../../../context';
import type {
  CodingCliEntry,
  CodingCliState,
  InstallTaskEntry,
  WorkerConfigSlice,
} from '../../../state/slices/worker-config';
import type { Ctx, JsonObject } from '../../../types';

import { param, readJson } from '../../../http/respond';
import { findWorker } from '../../../state/resource-lookup';
import {
  CODING_CLI_DEFAULT_VERSION,
  CODING_CLI_IDS,
  CODING_CLI_SETTINGS_PATH,
} from '../../../state/slices/worker-config/fixtures';
import {
  ensureCodingCli,
  pick,
} from '../../../state/slices/worker-config/store';
import { isRecord } from '../../../types';
import {
  BASE,
  invalidWorkerName,
  isValidNameSegment,
  localFail,
  upstream,
} from './shared';

/**
 * 盘点 03 §4.6：Worker 容器内的编码 CLI（探测 / settings / 安装任务）。
 *
 * 源有两个路由文件：`coding-cli/route.ts`（探测）与 `coding-cli/[...rest]/route.ts`
 * （白名单 catch-all，只放行四种固定路径）。这里照同样的校验顺序实现。
 */

const SENTINEL = '***';
/** 视为密钥的键名（自拟规则）：apiKey / api_key / token / secret / password 结尾。 */
const SECRET_KEY = /(?:api[_-]?key|token|secret|password)$/i;
const TASK_ID = /^[\w.:+%=-]+$/;
const REST_OF_PATH = /\/workers\/[^/]+\/coding-cli\/(.*)$/;

function isCodingCliId(value: string): boolean {
  return (CODING_CLI_IDS as readonly string[]).includes(value);
}

/** 源 `isValidTaskId`。 */
function isValidTaskId(value: string): boolean {
  return (
    value !== '.' &&
    value !== '..' &&
    value.length > 0 &&
    value.length <= 128 &&
    TASK_ID.test(value)
  );
}

/** 源 `resolveEndpoint`：rest 对应哪个方法的端点；不在白名单 → undefined。 */
function endpointMethod(rest: string[]): 'GET' | 'POST' | undefined {
  const [cli = '', action] = rest;
  if (rest.length < 2 || !isCodingCliId(cli)) return undefined;
  if (rest.length === 2 && action === 'settings') return 'GET';
  if (rest.length === 2 && action === 'install') return 'POST';
  if (rest.length === 3 && action === 'install') return 'GET';
  return undefined;
}

function unsupportedEndpoint(c: Ctx): Response {
  return localFail(c, '不支持的端点');
}

/** `coding-cli/` 之后的路径段（逐段解码，等价 Next 的 `[...rest]`）；解码失败 → undefined。 */
function restSegments(c: Ctx): string[] | undefined {
  const match = REST_OF_PATH.exec(c.get('apiPath') ?? c.req.path);
  const segments: string[] = [];
  for (const raw of (match?.[1] ?? '').split('/')) {
    if (raw === '') continue;
    try {
      segments.push(decodeURIComponent(raw));
    } catch {
      return undefined;
    }
  }
  return segments;
}

/** 源 `parseNameRest`：名称与每个路径段的校验（先于端点白名单与等级门）。 */
function parseNameRest(c: Ctx): Response | { name: string; rest: string[] } {
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return invalidWorkerName(c);
  const rest = restSegments(c);
  if (!rest) return localFail(c, '非法路径段');
  for (const [index, segment] of rest.entries()) {
    const allowTaskId = index === 2 && rest[1] === 'install';
    const valid = allowTaskId
      ? isValidTaskId(segment)
      : isValidNameSegment(segment);
    if (!valid) {
      return localFail(c, allowTaskId ? '非法任务 ID' : '非法路径段');
    }
  }
  return { name, rest };
}

function isRedacted(value: unknown): boolean {
  return isRecord(value) && value.redacted === true;
}

/** 读 settings：密钥叶子换成 `{redacted, has_value}`（只递归普通对象，不进数组）。 */
function redact(doc: JsonObject): JsonObject {
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(doc)) {
    if (isRecord(value)) out[key] = redact(value);
    else if (typeof value === 'string' && SECRET_KEY.test(key)) {
      out[key] = { redacted: true, has_value: value !== '' };
    } else out[key] = structuredClone(value);
  }
  return out;
}

function hasSecret(doc: JsonObject): boolean {
  return Object.entries(doc).some(([key, value]) => {
    if (isRecord(value)) return hasSecret(value);
    return typeof value === 'string' && value !== '' && SECRET_KEY.test(key);
  });
}

/** 写 settings：深合并、不删键；`"***"`（或原样送回的脱敏占位）= 保持原值。 */
function mergeSettings(target: JsonObject, patch: JsonObject): void {
  for (const [key, value] of Object.entries(patch)) {
    if (key === '__proto__') continue;
    if (value === SENTINEL || isRedacted(value)) continue;
    if (!isRecord(value)) {
      target[key] = structuredClone(value);
      continue;
    }
    const current = Object.hasOwn(target, key) ? target[key] : undefined;
    if (isRecord(current)) {
      mergeSettings(current, value);
    } else {
      const created: JsonObject = {};
      target[key] = created;
      mergeSettings(created, value);
    }
  }
}

function cliState(entry: CodingCliEntry, cli: string): CodingCliState {
  const existing = pick(entry.clis, cli);
  if (existing) return existing;
  const created: CodingCliState = { installed: false };
  entry.clis[cli] = created;
  return created;
}

function settingsDoc(entry: CodingCliEntry, cli: string) {
  const existing = pick(entry.settings, cli);
  if (existing) return existing;
  const created = { exists: false, settings: {} };
  entry.settings[cli] = created;
  return created;
}

/** 鉴权方式：环境变量优先，其次 settings 里存了非空密钥；都没有 → undefined。 */
function authMethod(entry: CodingCliEntry, cli: string): string | undefined {
  const method = cliState(entry, cli).authMethod;
  if (method) return method;
  return hasSecret(settingsDoc(entry, cli).settings) ? 'settings' : undefined;
}

function probeBody(entry: CodingCliEntry): unknown {
  if (entry.shape === 'list') {
    return {
      clis: CODING_CLI_IDS.map((id) => {
        const { installed, version } = cliState(entry, id);
        return {
          id,
          installed,
          ...(version === undefined ? {} : { version }),
          auth_configured: authMethod(entry, id) !== undefined,
        };
      }),
    };
  }
  const out: JsonObject = {};
  for (const id of CODING_CLI_IDS) {
    const { installed, version } = cliState(entry, id);
    const method = authMethod(entry, id);
    out[id] = {
      cli: id,
      installed,
      ...(version === undefined ? {} : { version }),
      ...(method === undefined ? {} : { auth: { configured: true, method } }),
    };
  }
  return out;
}

function taskBody(task: InstallTaskEntry): JsonObject {
  return {
    task_id: task.taskId,
    state: task.state,
    ...(task.exitCode === undefined ? {} : { exit_code: task.exitCode }),
    ...(task.stderrTail === undefined ? {} : { stderr_tail: task.stderrTail }),
  };
}

/** 任务落地：失败分支只改任务；成功则把安装状态写回该 Worker 的探测数据。 */
function settle(slice: WorkerConfigSlice, task: InstallTaskEntry): void {
  if (task.state !== 'running') return;
  if (
    task.action === 'install' &&
    task.version === slice.switches.installFailVersion
  ) {
    task.state = 'failed';
    task.exitCode = 1;
    task.stderrTail = 'npm ETARGET';
    return;
  }
  task.state = 'done';
  task.exitCode = 0;
  const entry = pick(slice.codingCli, task.worker);
  if (!entry) return;
  const cli = cliState(entry, task.cli);
  if (task.action === 'install') {
    cli.installed = true;
    cli.version =
      task.version ?? pick(CODING_CLI_DEFAULT_VERSION, task.cli) ?? 'latest';
  } else {
    // 卸载只去掉二进制；已保存的鉴权（settings / 环境变量）保留。
    cli.installed = false;
    Reflect.deleteProperty(cli, 'version');
  }
}

/** 按时钟到期的任务一并落地（不依赖有人轮询）。 */
function settleDue(slice: WorkerConfigSlice, now: number): void {
  for (const task of Object.values(slice.installTasks)) {
    if (
      task.state === 'running' &&
      now - task.startedAt >= slice.switches.installDurationMs
    ) {
      settle(slice, task);
    }
  }
}

export function registerCodingCli(ctx: MockContext): void {
  const { api, state } = ctx;
  const probePath = `${BASE}/workers/:name/coding-cli`;
  const restPath = `${probePath}/:rest{.+}`;

  /** Worker 不存在 / 被开关标为不可用 → 404 `{"detail":"not found"}`。 */
  function entryOf(c: Ctx, name: string): CodingCliEntry | Response {
    const slice = state.workerConfig;
    const worker = findWorker(state, name);
    if (!worker || slice.switches.codingCliUnavailable.includes(name)) {
      return upstream(c, { detail: 'not found' }, 404);
    }
    settleDue(slice, ctx.clock.now());
    return ensureCodingCli(slice, name, worker.runtime);
  }

  api.get(
    probePath,
    (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) return invalidWorkerName(c);
      const down = ctx.controllerDown(c);
      if (down) return down;
      const entry = entryOf(c, name);
      if (entry instanceof Response) return entry;
      return upstream(c, probeBody(entry));
    },
    { name: 'workerConfig.codingCli.probe', audit: 'proxy' },
  );

  function getTask(
    c: Ctx,
    name: string,
    cli: string,
    taskId: string,
  ): Response {
    const slice = state.workerConfig;
    const task = pick(slice.installTasks, taskId);
    if (!task || task.worker !== name || task.cli !== cli) {
      return upstream(c, { error: 'task not found' }, 404);
    }
    task.polls += 1;
    if (task.polls >= slice.switches.installPollsToDone) settle(slice, task);
    return upstream(c, taskBody(task));
  }

  api.get(
    restPath,
    (c) => {
      const parsed = parseNameRest(c);
      if (parsed instanceof Response) return parsed;
      const { name, rest } = parsed;
      if (endpointMethod(rest) !== 'GET') return unsupportedEndpoint(c);
      const down = ctx.controllerDown(c);
      if (down) return down;
      const entry = entryOf(c, name);
      if (entry instanceof Response) return entry;
      const [cli = '', , taskId] = rest;
      if (taskId !== undefined) return getTask(c, name, cli, taskId);
      const doc = settingsDoc(entry, cli);
      return upstream(c, {
        cli,
        path: pick(CODING_CLI_SETTINGS_PATH, cli) ?? '',
        exists: doc.exists,
        settings: redact(doc.settings),
      });
    },
    { name: 'workerConfig.codingCli.get', audit: 'proxy' },
  );

  api.put(
    restPath,
    async (c) => {
      const parsed = parseNameRest(c);
      if (parsed instanceof Response) return parsed;
      const { name, rest } = parsed;
      const [cli = '', action] = rest;
      if (rest.length !== 2 || action !== 'settings' || !isCodingCliId(cli)) {
        return unsupportedEndpoint(c);
      }
      const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const entry = entryOf(c, name);
      if (entry instanceof Response) return entry;

      const patch = await readJson(c);
      if (!isRecord(patch)) {
        return upstream(c, { error: 'settings patch must be an object' }, 400);
      }
      const doc = settingsDoc(entry, cli);
      mergeSettings(doc.settings, patch);
      doc.exists = true;
      return upstream(c, { ok: true });
    },
    { name: 'workerConfig.codingCli.settings.put', audit: 'proxy' },
  );

  api.post(
    restPath,
    async (c) => {
      const parsed = parseNameRest(c);
      if (parsed instanceof Response) return parsed;
      const { name, rest } = parsed;
      if (endpointMethod(rest) !== 'POST') return unsupportedEndpoint(c);
      const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const entry = entryOf(c, name);
      if (entry instanceof Response) return entry;

      const [cli = ''] = rest;
      const body = await readJson(c);
      const action = isRecord(body) ? body.action : undefined;
      if (action !== 'install' && action !== 'uninstall') {
        return upstream(
          c,
          { error: 'action must be "install" or "uninstall"' },
          400,
        );
      }
      const version = isRecord(body) ? body.version : undefined;
      if (version !== undefined && typeof version !== 'string') {
        return upstream(c, { error: 'version must be a string' }, 400);
      }
      const slice = state.workerConfig;
      const busy = Object.values(slice.installTasks).some(
        (task) =>
          task.worker === name && task.cli === cli && task.state === 'running',
      );
      if (busy) return upstream(c, { error: 'busy' }, 409);

      const task: InstallTaskEntry = {
        taskId: `${cli}-${action}-${slice.nextTaskId}`,
        worker: name,
        cli,
        action,
        ...(action === 'install' && version ? { version } : {}),
        state: 'running',
        polls: 0,
        startedAt: ctx.clock.now(),
      };
      slice.nextTaskId += 1;
      slice.installTasks[task.taskId] = task;
      return upstream(c, taskBody(task), 202);
    },
    { name: 'workerConfig.codingCli.install', audit: 'proxy' },
  );
}
