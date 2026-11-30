import type { MockContext } from '../../../context';
import type {
  ManagerConfig,
  ManagerRow,
  ManagerSpec,
} from '../../../state/slices/people';
import type { Ctx, JsonObject } from '../../../types';

import { proxyAuditPath } from '../../../http/registrar';
import { json, param, query, readJson } from '../../../http/respond';
import { DASHBOARD_VERSION, mxid, roomId } from '../../../state/seed/directory';
import { dockerTime } from '../../../state/slices/people';
import { isRecord } from '../../../types';
import { rejectExternalModel } from './external-guard';
import {
  controllerError,
  isValidNameSegment,
  noContent,
  proxied,
  stringList,
} from './shared';

/**
 * 盘点 03 §8：Managers。除 `logs` 外全部是 Controller 透传 + RBAC：
 *   GET 列表 / 详情 / model-status / plugins 无等级门；POST = `create team *`；
 *   PUT / plugins/install / restart = `update team <name>`；DELETE = `delete team <name>`；
 *   gateway-probe = level-only `update gateway.consumer`；logs = level-only `manage container-log`。
 * POST / PUT 在 RBAC 之后、透传之前过外部 Higress 守卫（`./external-guard`）。
 */

const INVALID_NAME = '非法 Manager 名';
const LOG_TAIL_DEFAULT = 300;
const LOG_TAIL_MAX = 2000;
const MANAGER_STATES = new Set(['Running', 'Sleeping', 'Stopped']);
const CONFIG_KEYS = [
  'heartbeatInterval',
  'workerIdleTimeout',
  'notifyChannel',
] as const;

/** 源 `managerContainerName`：`default` 用共享容器名。 */
function containerName(name: string): string {
  return name === 'default'
    ? 'agentteams-manager'
    : `agentteams-manager-${name}`;
}

/** 源 `clampLogTail`：缺省 / 非法 → 300，上限 2000。 */
function clampLogTail(raw: string | undefined): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return LOG_TAIL_DEFAULT;
  return Math.min(parsed, LOG_TAIL_MAX);
}

/**
 * `config` 整对象替换，只留下非空的键、原样回显——不替客户端补默认值。
 * 前端保存后用 `managerConfigApplied(请求, 回读)` 逐键比较（空串 ≡ 缺省）：
 * 回读里多出一个默认值，「清空某一项」就会被判成「配置未回读确认」。
 * 盘点 03 §8 的详情夹具也只回显了给过的键（`"config":{"heartbeatInterval":"15m"}`）。
 */
function configOf(value: JsonObject): ManagerConfig {
  const config: ManagerConfig = {};
  for (const key of CONFIG_KEYS) {
    const item = value[key];
    if (typeof item === 'string' && item.trim() !== '') config[key] = item;
  }
  return config;
}

function envOf(value: JsonObject): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string') env[key] = item;
  }
  return env;
}

function emptySpec(): ManagerSpec {
  return {
    soul: '',
    agents: '',
    skills: [],
    mcpServers: [],
    env: {},
    config: {},
  };
}

export function registerManagers(ctx: MockContext): void {
  const { api } = ctx;

  const notFound = (c: Ctx, name: string): Response =>
    controllerError(c, 404, `manager ${name} not found`);

  /** 详情 = 列表行 + 回显的 spec（没有 spec 记录的 Manager 不回显）。 */
  const detail = (name: string, row: ManagerRow): JsonObject => ({
    ...row,
    ...ctx.state.people.managerSpecs[name],
  });

  const appendLog = (name: string, message: string): void => {
    const logs = ctx.state.people.managerLogs[name];
    if (!logs) return;
    logs.push({
      timestamp: dockerTime(ctx.clock.now()),
      level: 'info',
      component: name,
      message,
    });
  };

  /** 容器起来：延迟之后 phase 落到 `target`（期间被删 / 被改就不动）。 */
  const settleLater = (name: string, target: ManagerRow['phase']): void => {
    ctx.timers.set(() => {
      const row = ctx.state.people.managers[name];
      if (row?.phase !== 'Pending') return;
      row.phase = target;
      if (target === 'Running') {
        row.message = 'ready';
        row.welcomeSent = true;
        appendLog(name, 'manager booted');
      }
    }, ctx.state.people.switches.transitionDelayMs);
  };

  /** 把 body 里的 spec 字段写进 spec 记录（语义见盘点 03 §8 PUT）。 */
  const applySpec = (spec: ManagerSpec, body: JsonObject): void => {
    // soul / agents：只有非空值生效（空串不能清除）。
    if (typeof body.soul === 'string' && body.soul !== '')
      spec.soul = body.soul;
    if (typeof body.agents === 'string' && body.agents !== '') {
      spec.agents = body.agents;
    }
    // skills / mcpServers：出现即整表替换（`[]` 清空）。
    const skills = stringList(body.skills);
    if (skills) spec.skills = skills;
    if (Array.isArray(body.mcpServers)) {
      spec.mcpServers = body.mcpServers
        .filter((item) => isRecord(item))
        .map((item) => structuredClone(item));
    }
    if (isRecord(body.env)) spec.env = envOf(body.env);
    if (isRecord(body.config)) spec.config = configOf(body.config);
  };

  /** 列表行上的四个字段；返回 model 是否变了。 */
  const applyRow = (row: ManagerRow, body: JsonObject): boolean => {
    const before = row.model;
    if (typeof body.model === 'string') row.model = body.model.trim();
    if (typeof body.modelProvider === 'string') {
      if (body.modelProvider.trim() === '') {
        Reflect.deleteProperty(row, 'modelProvider');
      } else {
        row.modelProvider = body.modelProvider.trim();
      }
    }
    if (typeof body.runtime === 'string' && body.runtime !== '') {
      row.runtime = body.runtime;
    }
    if (typeof body.image === 'string' && body.image !== '') {
      row.image = body.image;
    }
    return row.model !== before;
  };

  api.get(
    '/api/agentteams/managers',
    (c) =>
      ctx.controllerDown(c) ??
      proxied(c, Object.values(ctx.state.people.managers)),
    { name: 'managers.list', audit: 'proxy' },
  );

  api.post(
    '/api/agentteams/managers',
    async (c) => {
      const denied = ctx.rbac.serverSide(c, 'create', 'team', '*');
      if (denied) return denied;
      const body = await readJson(c);
      const rejected = rejectExternalModel(ctx, c, body);
      if (rejected) return rejected;
      const down = ctx.controllerDown(c);
      if (down) return down;
      if (!isRecord(body)) {
        return controllerError(c, 400, 'invalid request body');
      }
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (name === '') return controllerError(c, 400, 'name is required');
      if (!isValidNameSegment(name)) {
        return controllerError(c, 400, `invalid manager name: ${name}`);
      }
      const people = ctx.state.people;
      if (people.managers[name]) {
        return controllerError(c, 409, `manager ${name} already exists`);
      }

      const row: ManagerRow = {
        name,
        phase: 'Pending',
        state: 'Running',
        model: '',
        runtime: 'openclaw',
        image: `agentteams/manager:${DASHBOARD_VERSION}`,
        matrixUserID: mxid(`manager-${name}`),
        roomID: roomId(`manager-${name}`),
        version: DASHBOARD_VERSION,
        message: 'provisioning',
        welcomeSent: false,
      };
      applyRow(row, body);
      people.managers[name] = row;
      const spec = emptySpec();
      applySpec(spec, body);
      people.managerSpecs[name] = spec;
      people.managerLogs[name] = [];
      people.managerPlugins[name] = [];
      appendLog(name, 'manager container created');
      settleLater(name, 'Running');
      return proxied(c, detail(name, row), 201);
    },
    { name: 'managers.create', audit: 'proxy' },
  );

  api.get(
    '/api/agentteams/managers/:name',
    (c) => {
      const down = ctx.controllerDown(c);
      if (down) return down;
      const name = param(c, 'name');
      const row = ctx.state.people.managers[name];
      if (!row) return notFound(c, name);
      return proxied(c, detail(name, row));
    },
    { name: 'managers.get', audit: 'proxy' },
  );

  api.put(
    '/api/agentteams/managers/:name',
    async (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'update', 'team', name);
      if (denied) return denied;
      const body = await readJson(c);
      const rejected = rejectExternalModel(ctx, c, body);
      if (rejected) return rejected;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const people = ctx.state.people;
      const row = people.managers[name];
      if (!row) return notFound(c, name);
      if (!isRecord(body)) {
        return controllerError(c, 400, 'invalid request body');
      }
      const desired = body.state;
      if (
        desired !== undefined &&
        (typeof desired !== 'string' || !MANAGER_STATES.has(desired))
      ) {
        return controllerError(
          c,
          400,
          'state must be Running, Sleeping or Stopped',
        );
      }

      if (applyRow(row, body)) {
        // 网关侧的 consumer 授权要过一会儿才生效：探测先失败 N 次（开关，默认 0）。
        people.probeFailuresLeft[name] =
          people.switches.probeFailuresAfterModelChange;
        appendLog(name, `model changed to ${row.model || '(none)'}`);
      }
      if (typeof desired === 'string' && desired !== row.state) {
        // 期望态原样写入；phase 不随之变化（盘点：未确定）。
        row.state = desired;
        appendLog(name, `desired state changed to ${desired}`);
      }
      // 没有 spec 记录 = 这个 Controller 不保存也不回显 spec 字段。
      const spec = people.managerSpecs[name];
      if (spec) applySpec(spec, body);
      return proxied(c, detail(name, row));
    },
    { name: 'managers.update', audit: 'proxy' },
  );

  api.delete(
    '/api/agentteams/managers/:name',
    (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'delete', 'team', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const people = ctx.state.people;
      if (!people.managers[name]) return notFound(c, name);
      Reflect.deleteProperty(people.managers, name);
      Reflect.deleteProperty(people.managerSpecs, name);
      Reflect.deleteProperty(people.managerLogs, name);
      Reflect.deleteProperty(people.managerPlugins, name);
      Reflect.deleteProperty(people.probeFailuresLeft, name);
      ctx.events.emit('manager.deleted', { name });
      return noContent(c);
    },
    { name: 'managers.delete', audit: 'proxy' },
  );

  api.post(
    '/api/agentteams/managers/:name/gateway-probe',
    (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.levelOnly(c, 'update', 'gateway.consumer', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const people = ctx.state.people;
      const row = people.managers[name];
      if (!row) return notFound(c, name);
      if (row.model === '') {
        // 不在客户端的重试集合里 → 立即报错。
        return proxied(c, {
          success: false,
          message: 'manager model is not configured',
        });
      }
      const left = people.probeFailuresLeft[name] ?? 0;
      if (left > 0) {
        people.probeFailuresLeft[name] = left - 1;
        // `HTTP 503` 在客户端的重试集合里（每 3s 重试一次）。
        return proxied(c, {
          success: false,
          message: 'gateway returned HTTP 503',
        });
      }
      return proxied(c, { success: true });
    },
    { name: 'managers.gateway-probe', audit: 'proxy' },
  );

  api.get(
    '/api/agentteams/managers/:name/model-status',
    (c) => {
      const down = ctx.controllerDown(c);
      if (down) return down;
      const name = param(c, 'name');
      const row = ctx.state.people.managers[name];
      if (!row) return notFound(c, name);
      return proxied(c, { configured: row.model !== '', model: row.model });
    },
    { name: 'managers.model-status', audit: 'proxy' },
  );

  api.get(
    '/api/agentteams/managers/:name/plugins',
    (c) => {
      const down = ctx.controllerDown(c);
      if (down) return down;
      const name = param(c, 'name');
      const people = ctx.state.people;
      if (!people.managers[name]) return notFound(c, name);
      const plugins = people.managerPlugins[name];
      // 没有插件表 = 这个 Manager 的 Controller 没有模块读端点（客户端「控制器不支持」）。
      if (!plugins) return controllerError(c, 404, 'not found');
      return proxied(c, plugins);
    },
    { name: 'managers.plugins.list', audit: 'proxy' },
  );

  api.post(
    '/api/agentteams/managers/:name/plugins/install',
    async (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'update', 'team', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const people = ctx.state.people;
      if (!people.managers[name]) return notFound(c, name);
      const plugins = people.managerPlugins[name];
      if (!plugins) return controllerError(c, 404, 'not found');
      const body = await readJson(c);
      if (!isRecord(body)) {
        return controllerError(c, 400, 'invalid request body');
      }
      const module = typeof body.module === 'string' ? body.module.trim() : '';
      if (module === '') return controllerError(c, 400, 'module is required');
      const version = typeof body.version === 'string' ? body.version : '';

      const existing = plugins.find(
        (entry) => entry.id === module || entry.name === module,
      );
      const previous =
        typeof existing?.version === 'string' ? existing.version : undefined;
      if (existing) {
        existing.enabled = true;
        existing.loaded = true;
        if (version !== '') existing.version = version;
      } else {
        plugins.push({
          id: module,
          ...(version === '' ? {} : { version }),
          enabled: true,
          loaded: true,
        });
      }
      appendLog(
        name,
        `plugin ${module}${version === '' ? '' : `@${version}`} installed`,
      );
      return proxied(c, {
        installed: true,
        loaded: true,
        updated: [name],
        ...(previous === undefined ? {} : { previous_version: previous }),
        ...(version === '' ? {} : { target_version: version }),
      });
    },
    { name: 'managers.plugins.install', audit: 'proxy' },
  );

  api.post(
    '/api/agentteams/managers/:name/restart',
    (c) => {
      const name = param(c, 'name');
      // 源：名字校验在 RBAC 之前（BFF 本地 400，没有代理头）。
      if (!isValidNameSegment(name)) {
        proxyAuditPath(c, null);
        return json(c, { error: INVALID_NAME }, 400);
      }
      const denied = ctx.rbac.serverSide(c, 'update', 'team', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const people = ctx.state.people;
      const row = people.managers[name];
      if (!row) return notFound(c, name);
      const identity = ctx.identity(c);
      appendLog(
        name,
        `restart requested by ${identity?.username ?? 'unknown'}`,
      );
      // 容器 stop + start：Pending → 延迟后回到重启前的终态（Failed 的还是 Failed）。
      const target = row.phase === 'Failed' ? 'Failed' : 'Running';
      row.phase = 'Pending';
      settleLater(name, target);
      return proxied(c, { success: true });
    },
    { name: 'managers.restart', audit: 'proxy' },
  );

  // BFF 本地路由（Docker API 透传 + 本地解析）：不经 `proxyToAgentTeams`，不记代理审计。
  api.get(
    '/api/agentteams/managers/:name/logs',
    (c) => {
      const name = param(c, 'name');
      if (!isValidNameSegment(name)) {
        return json(c, { error: INVALID_NAME }, 400);
      }
      const denied = ctx.rbac.levelOnly(c, 'manage', 'container-log', name);
      if (denied) return denied;
      if (!ctx.state.system.controller.healthy) {
        // 源：fetch 抛错 → 502 `{error: err.message}`。
        return json(c, { error: 'fetch failed' }, 502);
      }
      const logs = ctx.state.people.managerLogs[name];
      if (!logs) {
        return json(
          c,
          {
            error: `Docker API 404: No such container: ${containerName(name)}`,
          },
          404,
        );
      }
      const tail = clampLogTail(query(c, 'tail'));
      return json(c, logs.slice(-tail));
    },
    { name: 'managers.logs' },
  );
}
