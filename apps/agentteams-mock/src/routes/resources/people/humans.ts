import type { MockContext } from '../../../context';
import type { HumanRecord } from '../../../state/slices/people';
import type { Ctx, JsonObject } from '../../../types';

import { param, readJson } from '../../../http/respond';
import { findTeam, findWorker } from '../../../state/resource-lookup';
import { mxid } from '../../../state/seed/directory';
import { emptyFileArea } from '../../../state/slices/people';
import { isRecord } from '../../../types';
import {
  controllerError,
  isValidNameSegment,
  noContent,
  proxied,
  stringList,
} from './shared';

/**
 * 盘点 03 §7.1：Human CRUD。源里全部是 Controller 透传 + RBAC：
 *   GET 列表 / 详情无等级门；POST = `create team *`；PUT / PATCH = `update team <name>`；
 *   DELETE = `delete team <name>`。错误体 `{message}` 是 Controller 的形状（文案自拟）。
 */

const LIST_FIELDS = [
  'accessibleTeams',
  'accessibleWorkers',
  'groupAllowFrom',
] as const;
const TEXT_FIELDS = ['email', 'note'] as const;
const OBJECT_FIELDS = ['modelAccess', 'workspaceAccess'] as const;

/** 列表行：不带初始密码，也不带 modelAccess / workspaceAccess（只在详情里）。 */
function listRow(human: HumanRecord): JsonObject {
  const row: JsonObject = { ...human, initialPassword: '' };
  Reflect.deleteProperty(row, 'modelAccess');
  Reflect.deleteProperty(row, 'workspaceAccess');
  return row;
}

function isLevel(value: unknown): value is number {
  return value === 1 || value === 2 || value === 3;
}

export function registerHumans(ctx: MockContext): void {
  const { api } = ctx;

  /** 新出现的 team / worker 引用必须存在；已有的引用（可能已悬空）不重复校验。 */
  const danglingRef = (
    body: JsonObject,
    current: HumanRecord | undefined,
  ): string | undefined => {
    const teams = stringList(body.accessibleTeams) ?? [];
    const knownTeams = current?.accessibleTeams ?? [];
    for (const team of teams) {
      if (!knownTeams.includes(team) && !findTeam(ctx.state, team)) {
        return `team ${team} not found`;
      }
    }
    const workers = stringList(body.accessibleWorkers) ?? [];
    const knownWorkers = current?.accessibleWorkers ?? [];
    for (const worker of workers) {
      if (!knownWorkers.includes(worker) && !findWorker(ctx.state, worker)) {
        return `worker ${worker} not found`;
      }
    }
    return undefined;
  };

  /**
   * 合并语义：缺省键不变、出现的键整体替换、`[]` 清空、`null` 删除。
   * 只读键（name / phase / matrixUserID / initialPassword / rooms / message / systemAdmin /
   * capabilities）与不认识的键一律忽略——`writeHumanConfig` 会把整条记录原样 PUT 回来。
   */
  const applyBody = (human: HumanRecord, body: JsonObject): void => {
    if (typeof body.displayName === 'string' && body.displayName !== '') {
      human.displayName = body.displayName;
    }
    if (isLevel(body.permissionLevel)) {
      human.permissionLevel = body.permissionLevel;
    } else if (body.permissionLevel === null) {
      Reflect.deleteProperty(human, 'permissionLevel');
    }
    for (const key of LIST_FIELDS) {
      const list = stringList(body[key]);
      if (list) human[key] = list;
      else if (body[key] === null) Reflect.deleteProperty(human, key);
    }
    for (const key of TEXT_FIELDS) {
      const value = body[key];
      if (typeof value === 'string' && value !== '') human[key] = value;
      else if (value === null || value === '') {
        Reflect.deleteProperty(human, key);
      }
    }
    for (const key of OBJECT_FIELDS) {
      const value = body[key];
      if (isRecord(value)) human[key] = structuredClone(value);
      else if (value === null) Reflect.deleteProperty(human, key);
    }
  };

  const update = async (c: Ctx, method: 'PATCH' | 'PUT'): Promise<Response> => {
    const name = param(c, 'name');
    const denied = ctx.rbac.serverSide(c, 'update', 'team', name);
    if (denied) return denied;
    const down = ctx.controllerDown(c);
    if (down) return down;
    const people = ctx.state.people;
    const fallback = people.switches.humanPutStatus;
    if (method === 'PUT' && (fallback === 404 || fallback === 405)) {
      // 旧 Controller：没有 PUT，客户端回落 PATCH。
      return controllerError(
        c,
        fallback,
        fallback === 405 ? 'method not allowed' : 'not found',
      );
    }
    const human = people.humans[name];
    if (!human) return controllerError(c, 404, `human ${name} not found`);
    const raw = await readJson(c);
    if (!isRecord(raw)) return controllerError(c, 400, 'invalid request body');
    // `spec.*` 与顶层等价；同名时顶层优先。
    const body: JsonObject = {
      ...(isRecord(raw.spec) ? raw.spec : {}),
      ...raw,
    };
    if (
      body.permissionLevel !== undefined &&
      body.permissionLevel !== null &&
      !isLevel(body.permissionLevel)
    ) {
      return controllerError(c, 400, 'permissionLevel must be 1, 2 or 3');
    }
    const dangling = danglingRef(body, human);
    if (dangling) return controllerError(c, 400, dangling);
    applyBody(human, body);
    return proxied(c, human);
  };

  api.get(
    '/api/agentteams/humans',
    (c) =>
      ctx.controllerDown(c) ??
      proxied(
        c,
        Object.values(ctx.state.people.humans).map((human) => listRow(human)),
      ),
    { name: 'humans.list', audit: 'proxy' },
  );

  api.post(
    '/api/agentteams/humans',
    async (c) => {
      const denied = ctx.rbac.serverSide(c, 'create', 'team', '*');
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const body = await readJson(c);
      if (!isRecord(body)) {
        return controllerError(c, 400, 'invalid request body');
      }
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      if (name === '') return controllerError(c, 400, 'name is required');
      if (!isValidNameSegment(name)) {
        return controllerError(c, 400, `invalid human name: ${name}`);
      }
      const people = ctx.state.people;
      if (people.humans[name]) {
        return controllerError(c, 409, `human ${name} already exists`);
      }
      if (
        body.permissionLevel !== undefined &&
        !isLevel(body.permissionLevel)
      ) {
        return controllerError(c, 400, 'permissionLevel must be 1, 2 or 3');
      }
      const dangling = danglingRef(body, undefined);
      if (dangling) return controllerError(c, 400, dangling);

      people.counters.human += 1;
      const human: HumanRecord = {
        name,
        displayName: name,
        phase: 'Pending',
        permissionLevel: 2,
        matrixUserID: mxid(name),
        initialPassword: `Init-${name}-${String(people.counters.human).padStart(4, '0')}`,
        rooms: [],
        message: '',
        accessibleTeams: [],
        accessibleWorkers: [],
      };
      applyBody(human, body);
      people.humans[name] = human;
      // 文件区按名字保留：同名重建时接着用之前的对象 / 回收站 / 配额。
      people.fileAreas[name] ??= emptyFileArea();

      ctx.timers.set(() => {
        const current = ctx.state.people.humans[name];
        if (current?.phase === 'Pending') current.phase = 'Active';
      }, people.switches.transitionDelayMs);
      return proxied(c, human, 201);
    },
    { name: 'humans.create', audit: 'proxy' },
  );

  api.get(
    '/api/agentteams/humans/:name',
    (c) => {
      const down = ctx.controllerDown(c);
      if (down) return down;
      const name = param(c, 'name');
      const human = ctx.state.people.humans[name];
      if (!human) return controllerError(c, 404, `human ${name} not found`);
      return proxied(c, human);
    },
    { name: 'humans.get', audit: 'proxy' },
  );

  api.put('/api/agentteams/humans/:name', (c) => update(c, 'PUT'), {
    name: 'humans.update',
    audit: 'proxy',
  });

  api.patch('/api/agentteams/humans/:name', (c) => update(c, 'PATCH'), {
    name: 'humans.patch',
    audit: 'proxy',
  });

  api.delete(
    '/api/agentteams/humans/:name',
    (c) => {
      const name = param(c, 'name');
      const denied = ctx.rbac.serverSide(c, 'delete', 'team', name);
      if (denied) return denied;
      const down = ctx.controllerDown(c);
      if (down) return down;
      const people = ctx.state.people;
      const human = people.humans[name];
      if (!human) return controllerError(c, 404, `human ${name} not found`);
      if (human.systemAdmin === true) {
        return controllerError(c, 403, 'system admin human cannot be deleted');
      }
      // 文件区 / 回收站 / 配额对象保留（删除对话框的文案如此）。
      Reflect.deleteProperty(people.humans, name);
      ctx.events.emit('human.deleted', { name });
      return noContent(c);
    },
    { name: 'humans.delete', audit: 'proxy' },
  );

  // 团队 / Worker 被删后，把悬空的授权引用清掉（回调里重新取 state）。
  ctx.events.on('team.deleted', ({ name }) => {
    for (const human of Object.values(ctx.state.people.humans)) {
      if (human.accessibleTeams?.includes(name)) {
        human.accessibleTeams = human.accessibleTeams.filter(
          (team) => team !== name,
        );
      }
    }
  });
  ctx.events.on('worker.deleted', ({ name }) => {
    for (const human of Object.values(ctx.state.people.humans)) {
      if (human.accessibleWorkers?.includes(name)) {
        human.accessibleWorkers = human.accessibleWorkers.filter(
          (worker) => worker !== name,
        );
      }
    }
  });
}
