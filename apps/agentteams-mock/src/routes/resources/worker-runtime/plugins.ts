import type { MockContext } from '../../../context';
import type { WorkerLookup } from '../../../state/resource-lookup';
import type { PluginEntry } from '../../../state/slices/worker-runtime/types';
import type { Ctx, JsonObject } from '../../../types';

import { param, readJson } from '../../../http/respond';
import { findTeam, findWorker } from '../../../state/resource-lookup';
import {
  ensureWorker,
  isOffline,
  runtimeOf,
} from '../../../state/slices/worker-runtime/store';
import { isRecord } from '../../../types';
import { proxyTarget, TEAM, upstream, WORKER } from './shared';

/**
 * 盘点 03 §5.9 / §5.10 / §6（modules）：Worker 插件、Team 模块聚合与批量安装、网关探测。
 *
 * 五条都是 `proxyToAgentTeams` 薄代理：BFF 不校验名称，应答是 Controller 的 JSON 加代理头。
 * Team 的模块视图不单独存储，每次由成员 Worker 的插件清单现算。
 */

/** 模块名 → 插件 id（发布索引条目的 `pluginId`）；不在表里的两边同名。 */
const MODULE_PLUGIN_IDS: Record<string, string> = {
  'agentteams-matrix': 'agentteams-matrix-channel',
  'qwenpaw-qwencode-bridge': 'qwen-code-bridge',
};

function pluginIdOf(module: string): string {
  return Object.hasOwn(MODULE_PLUGIN_IDS, module)
    ? (MODULE_PLUGIN_IDS[module] ?? module)
    : module;
}

function moduleOf(pluginId: string): string {
  const pair = Object.entries(MODULE_PLUGIN_IDS).find(
    ([, id]) => id === pluginId,
  );
  return pair ? pair[0] : pluginId;
}

function noPluginEndpoint(c: Ctx, worker: WorkerLookup): Response {
  return upstream(c, { message: unavailable(worker) }, 404);
}

function unavailable(worker: WorkerLookup): string {
  return `plugins endpoint not available (runtime ${worker.runtime})`;
}

function textField(body: unknown, key: string): string {
  const value = isRecord(body) ? body[key] : undefined;
  return typeof value === 'string' ? value.trim() : '';
}

/** 按插件 id upsert；返回被替换掉的旧版本（新装为 undefined）。 */
function upsertPlugin(
  plugins: PluginEntry[],
  id: string,
  version: string,
): string | undefined {
  const existing = plugins.find((plugin) => plugin.id === id);
  if (!existing) {
    plugins.push({ id, version, loaded: true, enabled: true });
    return undefined;
  }
  const previous = existing.version;
  existing.version = version;
  existing.loaded = true;
  existing.enabled = true;
  return previous;
}

// ---------------------------------------------------------------------------
// §5.9 Worker 插件
// ---------------------------------------------------------------------------

function listPlugins(ctx: MockContext, c: Ctx): Response {
  const target = proxyTarget(ctx, c);
  if (target instanceof Response) return target;
  const { plugins } = target.record;
  if (!plugins) return noPluginEndpoint(c, target.worker);
  return upstream(c, plugins);
}

async function installPlugin(ctx: MockContext, c: Ctx): Promise<Response> {
  const name = param(c, 'name');
  const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
  if (denied) return denied;
  const target = proxyTarget(ctx, c);
  if (target instanceof Response) return target;

  const body = await readJson(c);
  const module = textField(body, 'module');
  const version = textField(body, 'version');
  if (!module) return upstream(c, { message: 'module is required' }, 400);
  if (!version) return upstream(c, { message: 'version is required' }, 400);

  const { plugins } = target.record;
  if (!plugins) return noPluginEndpoint(c, target.worker);
  if (isOffline(ctx.state, name)) {
    return upstream(c, { error: 'worker not running' }, 502);
  }
  const previous = upsertPlugin(plugins, pluginIdOf(module), version);
  const result: JsonObject = { installed: true, loaded: true };
  if (previous !== undefined && previous !== version) {
    result.previous_version = previous;
  }
  return upstream(c, result);
}

// ---------------------------------------------------------------------------
// §6 Team 模块
// ---------------------------------------------------------------------------

interface ModuleMember {
  loaded: boolean;
  version: string;
  worker: string;
}

interface TeamMember {
  plugins: null | PluginEntry[];
  worker: WorkerLookup;
}

type TeamTarget = Response | { members: TeamMember[]; team: string };

/** Controller 不可达 → 502；Team 不存在 → 404；否则给出组长在前的成员清单。 */
function teamTarget(ctx: MockContext, c: Ctx): TeamTarget {
  const down = ctx.controllerDown(c);
  if (down) return down;
  const team = findTeam(ctx.state, param(c, 'name'));
  if (!team) return upstream(c, { message: 'team not found' }, 404);
  const names = [team.leaderName, ...team.workerNames].filter(
    (name, index, all) => name !== '' && all.indexOf(name) === index,
  );
  const members: TeamMember[] = [];
  for (const name of names) {
    const worker = findWorker(ctx.state, name);
    if (!worker) continue;
    members.push({ worker, plugins: ensureWorker(ctx.state, worker).plugins });
  }
  return { team: team.name, members };
}

function listTeamModules(ctx: MockContext, c: Ctx): Response {
  const target = teamTarget(ctx, c);
  if (target instanceof Response) return target;

  // Map 保留首次出现的顺序：模块按「成员顺序 × 各自插件清单顺序」排。
  const modules = new Map<string, ModuleMember[]>();
  const errors: JsonObject[] = [];
  for (const { worker, plugins } of target.members) {
    if (!plugins) {
      errors.push({ worker: worker.name, error: unavailable(worker) });
      continue;
    }
    for (const plugin of plugins) {
      const key = moduleOf(plugin.id);
      const members = modules.get(key) ?? [];
      members.push({
        worker: worker.name,
        version: plugin.version,
        loaded: plugin.loaded,
      });
      modules.set(key, members);
    }
  }

  const body: JsonObject = {
    team: target.team,
    modules: [...modules.entries()].map(([module, members]) => {
      const versions: Record<string, number> = {};
      for (const member of members) {
        versions[member.version] = (versions[member.version] ?? 0) + 1;
      }
      return {
        module,
        versions,
        consistent: Object.keys(versions).length === 1,
        members,
      };
    }),
  };
  if (errors.length > 0) body.errors = errors;
  return upstream(c, body);
}

async function installTeamModule(ctx: MockContext, c: Ctx): Promise<Response> {
  const denied = ctx.rbac.serverSide(c, 'update', 'team', param(c, 'name'));
  if (denied) return denied;
  const target = teamTarget(ctx, c);
  if (target instanceof Response) return target;

  const body = await readJson(c);
  const version = textField(body, 'version');
  if (!version) return upstream(c, { message: 'version is required' }, 400);

  // 路径里的模块名说了算（body 的 `module` 只是冗余）。
  const pluginId = pluginIdOf(param(c, 'module'));
  const updated: string[] = [];
  const failed: Record<string, string> = {};
  for (const { worker, plugins } of target.members) {
    if (!plugins) {
      failed[worker.name] = unavailable(worker);
    } else if (isOffline(ctx.state, worker.name)) {
      failed[worker.name] = 'worker not running';
    } else {
      upsertPlugin(plugins, pluginId, version);
      updated.push(worker.name);
    }
  }
  const result: JsonObject = { updated, target_version: version };
  if (Object.keys(failed).length > 0) result.failed = failed;
  return upstream(c, result);
}

// ---------------------------------------------------------------------------
// §5.10 网关探测
// ---------------------------------------------------------------------------

async function gatewayProbe(ctx: MockContext, c: Ctx): Promise<Response> {
  const name = param(c, 'name');
  const denied = ctx.rbac.levelOnly(c, 'update', 'gateway.consumer', name);
  if (denied) return denied;
  const target = proxyTarget(ctx, c);
  if (target instanceof Response) return target;

  const body = await readJson(c);
  const kind = textField(body, 'kind');
  if (kind !== 'model' && kind !== 'mcp') {
    return upstream(c, { message: 'kind must be "model" or "mcp"' }, 400);
  }
  const server = textField(body, 'server');
  if (kind === 'mcp' && !server) {
    return upstream(c, { message: 'server is required for kind "mcp"' }, 400);
  }
  // 探的是「已保存的 spec」：spec 的 `mcpServers` 里没有这个名字就不用探了（文案为 mock 自拟）。
  if (
    kind === 'mcp' &&
    !target.worker.mcpServers.some((entry) => entry.name === server)
  ) {
    return upstream(c, {
      success: false,
      message: `mcp server ${server} not found`,
    });
  }
  if (isOffline(ctx.state, name)) {
    return upstream(c, { error: 'probe failed: worker not running' }, 502);
  }
  const failures = runtimeOf(ctx.state).probeFailures;
  const reason = Object.hasOwn(failures, name) ? failures[name] : '';
  if (reason) return upstream(c, { error: `probe failed: ${reason}` }, 502);
  return upstream(c, { success: true, message: 'verified' });
}

export function registerPlugins(ctx: MockContext): void {
  ctx.api.get(`${WORKER}/plugins`, (c) => listPlugins(ctx, c), {
    name: 'workerRuntime.plugins.list',
  });
  ctx.api.post(`${WORKER}/plugins/install`, (c) => installPlugin(ctx, c), {
    name: 'workerRuntime.plugins.install',
    audit: 'proxy',
  });

  ctx.api.get(`${TEAM}/modules`, (c) => listTeamModules(ctx, c), {
    name: 'workerRuntime.teamModules.list',
  });
  ctx.api.post(
    `${TEAM}/modules/:module/install`,
    (c) => installTeamModule(ctx, c),
    { name: 'workerRuntime.teamModules.install', audit: 'proxy' },
  );

  // 源走 `proxyToAgentTeams`，写方法照常记审计：审计跳过名单里的是 `/probe`，
  // 而上游路径是 `…/gateway-probe`（`-probe`，不含 `/probe`），所以并不会被跳过。
  ctx.api.post(`${WORKER}/gateway-probe`, (c) => gatewayProbe(ctx, c), {
    name: 'workerRuntime.gatewayProbe.run',
    audit: 'proxy',
  });
}
