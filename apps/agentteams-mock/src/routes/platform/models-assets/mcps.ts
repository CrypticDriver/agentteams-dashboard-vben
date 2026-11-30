import type { MockContext } from '../../../context';
import type { McpEndpoint } from '../../../state/slices/assets';
import type { Ctx, JsonObject } from '../../../types';

import { methodNotAllowed } from '../../../http/registrar';
import { json, param, readJson } from '../../../http/respond';
import { findWorker, listWorkers } from '../../../state/resource-lookup';
import {
  getObject,
  listKeys,
  objectText,
  putText,
  removeObject,
} from '../../../state/slices/assets/object-store';
import { MCP_REGISTRY_PREFIX } from '../../../state/slices/assets/types';
import { isRecord } from '../../../types';
import {
  assetsOf,
  asString,
  isoNow,
  isValidName,
  minioUnconfigured,
  storageOf,
  upstreamNotFound,
} from './shared';

const MCP_PROTOCOL_VERSION = '2025-03-26';
const DEFAULT_TIMEOUT_MS = 10_000;
const MAX_TIMEOUT_MS = 30_000;
const MAX_HEADER_COUNT = 32;
const MAX_HEADER_VALUE_LENGTH = 4096;
const TRANSPORTS = new Set(['sse', 'streaminghttp']);
const TRANSPORT_ERROR = 'transport 须为 "sse" 或 "streaminghttp"';

function registryKey(name: string): string {
  return `${MCP_REGISTRY_PREFIX}${name}.json`;
}

type RegistryRow = JsonObject & { name: string };

function parseObject(raw: string): JsonObject | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

function isRegistryRow(value: JsonObject | undefined): value is RegistryRow {
  return (
    value !== undefined &&
    typeof value.name === 'string' &&
    Boolean(value.name && value.url && value.transport)
  );
}

/** 登记表 = 主桶 `mcp-servers/*.json`；损坏或字段不全的对象跳过（与源一致）。 */
function readRegistry(ctx: MockContext): RegistryRow[] {
  const storage = storageOf(ctx);
  const servers: RegistryRow[] = [];
  for (const key of listKeys(
    storage,
    storage.mainBucket,
    MCP_REGISTRY_PREFIX,
  )) {
    if (!key.endsWith('.json')) continue;
    const name = key.slice(MCP_REGISTRY_PREFIX.length, -5);
    if (!isValidName(name)) continue;
    const object = getObject(storage, storage.mainBucket, key);
    const config = object ? parseObject(objectText(object)) : undefined;
    if (isRegistryRow(config)) servers.push(config);
  }
  return servers.toSorted((a, b) => a.name.localeCompare(b.name));
}

function readServer(ctx: MockContext, name: string): JsonObject | undefined {
  const storage = storageOf(ctx);
  const object = getObject(storage, storage.mainBucket, registryKey(name));
  return object ? parseObject(objectText(object)) : undefined;
}

function writeServer(ctx: MockContext, name: string, config: JsonObject) {
  const storage = storageOf(ctx);
  putText(
    storage,
    storage.mainBucket,
    registryKey(name),
    JSON.stringify(config, null, 2),
    'application/json',
    ctx.clock.now(),
  );
}

function isHttpUrl(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith('http');
}

/** 源 `sanitizeHeaders`：只留字符串值，最多 32 个，值截到 4096。 */
function sanitizeHeaders(input: unknown): Record<string, string> {
  if (!isRecord(input)) return {};
  const out: Record<string, string> = {};
  let count = 0;
  for (const [key, value] of Object.entries(input)) {
    if (typeof value !== 'string') continue;
    if (count >= MAX_HEADER_COUNT) break;
    out[key] = value.slice(0, MAX_HEADER_VALUE_LENGTH);
    count += 1;
  }
  return out;
}

function describeHttpFailure(status: number, transport: string): string {
  if (status === 401 || status === 403) {
    return `鉴权失败 (${status})：请检查登记配置中的 Authorization 等请求头`;
  }
  if (status === 404) return '端点不存在 (404)：请检查 MCP Server 地址路径';
  if (status === 405) {
    const verb = transport === 'sse' ? 'GET' : 'POST';
    return `方法不被允许 (405)：端点不接受 ${verb} 握手，请检查 transport 类型（sse / streaminghttp）`;
  }
  return `连接失败 (${status})`;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** 没登记行为的 URL：按主机名里的关键字决定（盘点 04 #15 的建议规则）。 */
function fallbackEndpoint(url: string): McpEndpoint {
  const host = hostOf(url);
  if (host.includes('unreachable'))
    return { mode: 'unreachable', latencyMs: 35 };
  if (host.includes('timeout')) return { mode: 'timeout', latencyMs: 0 };
  return {
    mode: 'ok',
    serverName: 'mock-mcp-server',
    latencyMs: 120,
    ...(host.includes('unauthorized') ? { requiredAuthorization: '*' } : {}),
  };
}

function authorizationOf(headers: Record<string, string>): string {
  const entry = Object.entries(headers).find(
    ([key]) => key.toLowerCase() === 'authorization',
  );
  return entry?.[1] ?? '';
}

function failure(status: number, transport: string, latencyMs: number) {
  return {
    success: false,
    message: describeHttpFailure(status, transport),
    statusCode: status,
    latencyMs,
  };
}

function handshakeDetail(endpoint: McpEndpoint): string {
  const version = endpoint.protocolVersion ?? MCP_PROTOCOL_VERSION;
  return endpoint.serverName
    ? `${endpoint.serverName} (协议 ${version})`
    : `协议 ${version}`;
}

/** 源 `POST /mcps/test` 握手之后的各个分支，换成对被模拟端点的判定。 */
function probeEndpoint(
  endpoint: McpEndpoint,
  transport: 'sse' | 'streaminghttp',
  headers: Record<string, string>,
  timeoutMs: number,
): JsonObject {
  const { latencyMs } = endpoint;
  if (endpoint.mode === 'unreachable') {
    return { success: false, message: '无法连接: fetch failed', latencyMs };
  }
  if (endpoint.mode === 'timeout') {
    return {
      success: false,
      message: `连接超时（${timeoutMs}ms）`,
      latencyMs: timeoutMs,
    };
  }
  const status = endpoint.mode === 'status' ? (endpoint.status ?? 500) : 200;
  if (status < 200 || status > 299)
    return failure(status, transport, latencyMs);

  const required = endpoint.requiredAuthorization;
  const given = authorizationOf(headers);
  if (required && (required === '*' ? !given : given !== required)) {
    return failure(401, transport, latencyMs);
  }
  if (endpoint.transport && endpoint.transport !== transport) {
    return failure(405, transport, latencyMs);
  }

  const sse = transport === 'sse';
  if (endpoint.handshakeError) {
    return {
      success: false,
      message: sse
        ? `SSE 通道打开但握手异常: ${endpoint.handshakeError}`
        : `连接成功但 MCP 握手失败: ${endpoint.handshakeError}`,
      statusCode: status,
      latencyMs,
    };
  }
  const detail = handshakeDetail(endpoint);
  return {
    success: true,
    message: sse ? `SSE 通道已打开: ${detail}` : `连接成功: ${detail}`,
    statusCode: status,
    latencyMs,
  };
}

interface CatalogServer {
  name: string;
  source: string;
  timeout?: number;
  transport: string;
  trusted?: boolean;
  url: string;
  workers: { name: string; team?: string }[];
}

/**
 * 部署目录（Controller `GET /api/v1/mcp-servers`）：登记表 ∪ 只在 Worker spec 里出现的 Server，
 * 每次请求实时派生，登记表增删改之后这里立刻跟着变。
 *
 * 接入关系 = 各 Worker spec 的 `mcpServers`（主表，经 `resource-lookup`）∪ 开关 `mcp.workerRefs`
 * 里额外加的名字。所以在 Worker 编辑对话框里给 Worker 加 / 减 MCP，这里立刻跟着变。
 */
function buildCatalog(ctx: MockContext): CatalogServer[] {
  const { mcp } = assetsOf(ctx);
  const workers = listWorkers(ctx.state);
  // Worker spec 里出现过的 Server：名字 → 第一处声明的 transport / url。
  const declared = new Map<string, { transport: string; url: string }>();
  for (const worker of workers) {
    for (const server of worker.mcpServers) {
      if (!declared.has(server.name)) {
        declared.set(server.name, {
          transport: server.transport,
          url: server.url,
        });
      }
    }
  }
  const workersOf = (server: string) => {
    const names = workers
      .filter((worker) =>
        worker.mcpServers.some((entry) => entry.name === server),
      )
      .map((worker) => worker.name);
    const extra = Object.hasOwn(mcp.workerRefs, server)
      ? (mcp.workerRefs[server] ?? [])
      : [];
    for (const name of extra) {
      if (!names.includes(name)) names.push(name);
    }
    const out: { name: string; team?: string }[] = [];
    for (const name of names) {
      const worker = findWorker(ctx.state, name);
      if (!worker) continue;
      out.push(worker.team ? { name, team: worker.team } : { name });
    }
    return out;
  };

  const servers: CatalogServer[] = [];
  const seen = new Set<string>();
  for (const config of readRegistry(ctx)) {
    seen.add(config.name);
    const workers = workersOf(config.name);
    servers.push({
      name: config.name,
      source: workers.length > 0 ? 'both' : 'registry',
      transport: asString(config.transport),
      url: asString(config.url),
      ...(typeof config.timeout === 'number'
        ? { timeout: config.timeout }
        : {}),
      ...(mcp.trusted.includes(config.name) ? { trusted: true } : {}),
      workers,
    });
  }
  // 只在 Worker spec 里的 Server：`mcp.workerSpecServers` 可以补充 / 覆盖它的元数据（如 timeout）。
  const specOnly = new Set([
    ...declared.keys(),
    ...Object.keys(mcp.workerSpecServers),
  ]);
  for (const name of specOnly) {
    if (seen.has(name)) continue;
    const refs = workersOf(name);
    // Worker spec 里的 Server 只因为有 Worker 引用才存在。
    if (refs.length === 0) continue;
    const override = Object.hasOwn(mcp.workerSpecServers, name)
      ? mcp.workerSpecServers[name]
      : undefined;
    const spec = override ?? declared.get(name);
    if (!spec) continue;
    servers.push({
      name,
      source: 'worker-spec',
      transport: spec.transport,
      url: spec.url,
      ...(override?.timeout === undefined ? {} : { timeout: override.timeout }),
      ...(mcp.trusted.includes(name) ? { trusted: true } : {}),
      workers: refs,
    });
  }
  return servers.toSorted((a, b) => a.name.localeCompare(b.name));
}

/** 盘点 04 B 组（#9–#15）：MCP 部署目录、登记表 CRUD、连接测试。 */
export function registerMcps(ctx: MockContext): void {
  const { api } = ctx;

  // Worker 删掉之后，它在各 Server 上的接入关系一并清掉。
  ctx.events.on('worker.deleted', ({ name }) => {
    const refs = assetsOf(ctx).mcp.workerRefs;
    for (const server of Object.keys(refs)) {
      refs[server] = (refs[server] ?? []).filter((worker) => worker !== name);
    }
  });

  // #9
  api.get(
    '/api/agentteams/mcp-catalog',
    (c) => {
      const down = ctx.controllerDown(c);
      if (down) return down;
      if (!assetsOf(ctx).mcp.catalogSupported) return upstreamNotFound(c);
      return json(c, { servers: buildCatalog(ctx) });
    },
    { name: 'mcp.catalog.list', audit: 'proxy' },
  );

  // #10
  api.get(
    '/api/agentteams/mcps',
    (c) => {
      if (!storageOf(ctx).configured) return minioUnconfigured(c);
      return json(c, { servers: readRegistry(ctx) });
    },
    { name: 'mcp.servers.list' },
  );

  // #11 —— 没有重名检查：同名直接覆盖，createdAt 也重置。
  api.post(
    '/api/agentteams/mcps',
    async (c) => {
      if (!storageOf(ctx).configured) return minioUnconfigured(c);
      const body = await readJson(c);
      if (!isRecord(body)) return json(c, { error: '请求体格式错误' }, 400);
      const rawName = body.name;
      const denied = ctx.rbac.levelOnly(
        c,
        'create',
        'mcp',
        typeof rawName === 'string' ? rawName : 'new-mcp',
      );
      if (denied) return denied;
      if (typeof rawName !== 'string' || !isValidName(rawName)) {
        return json(
          c,
          {
            error:
              'MCP 服务器名称不合法（仅允许字母、数字、点、下划线、连字符）',
          },
          400,
        );
      }
      if (!isHttpUrl(body.url)) {
        return json(
          c,
          { error: 'MCP 服务器 URL 须为有效的 HTTP(S) 地址' },
          400,
        );
      }
      if (
        typeof body.transport !== 'string' ||
        !TRANSPORTS.has(body.transport)
      ) {
        return json(c, { error: TRANSPORT_ERROR }, 400);
      }
      const now = isoNow(ctx);
      const config: JsonObject = {
        name: rawName,
        url: body.url,
        transport: body.transport,
        type: body.type || undefined,
        timeout: body.timeout || undefined,
        headers: body.headers || undefined,
        description: body.description || undefined,
        createdAt: now,
        updatedAt: now,
      };
      writeServer(ctx, rawName, config);
      return json(c, { success: true, ...config }, 201);
    },
    { name: 'mcp.servers.create' },
  );

  // #15 —— 必须先于 `/mcps/:name` 注册。
  api.post(
    '/api/agentteams/mcps/test',
    async (c) => {
      const denied = ctx.rbac.levelOnly(c, 'view', 'mcp', 'test');
      if (denied) return denied;
      const body = await readJson(c);
      if (!isRecord(body)) {
        return json(c, { success: false, message: '请求体不是合法 JSON' }, 400);
      }
      const url = typeof body.url === 'string' ? body.url.trim() : '';
      if (!/^https?:\/\//i.test(url)) {
        return json(
          c,
          {
            success: false,
            message: 'MCP Server 地址不合法（需以 http:// 或 https:// 开头）',
          },
          400,
        );
      }
      const transport = body.transport === 'sse' ? 'sse' : 'streaminghttp';
      const headers = sanitizeHeaders(body.headers);
      const { timeout } = body;
      const timeoutMs =
        typeof timeout === 'number' && Number.isFinite(timeout) && timeout > 0
          ? Math.min(Math.round(timeout), MAX_TIMEOUT_MS)
          : DEFAULT_TIMEOUT_MS;
      const endpoints = assetsOf(ctx).mcp.endpoints;
      const endpoint = Object.hasOwn(endpoints, url)
        ? endpoints[url]
        : undefined;
      return json(
        c,
        probeEndpoint(
          endpoint ?? fallbackEndpoint(url),
          transport,
          headers,
          timeoutMs,
        ),
      );
    },
    { name: 'mcp.servers.test' },
  );

  const guardName = (c: Ctx): Response | undefined => {
    // 源里静态段 `mcps/test/route.ts`（只导出 POST）压过 `mcps/[name]`：
    // 名字恰好是 `test` 的 Server 经这三条读 / 改 / 删不到，Next 直接回 405。
    if (param(c, 'name') === 'test') return methodNotAllowed();
    if (!storageOf(ctx).configured) return minioUnconfigured(c);
    if (!isValidName(param(c, 'name'))) {
      return json(c, { error: 'Invalid MCP server name' }, 400);
    }
    return undefined;
  };

  // #12
  api.get(
    '/api/agentteams/mcps/:name',
    (c) => {
      const invalid = guardName(c);
      if (invalid) return invalid;
      const config = readServer(ctx, param(c, 'name'));
      if (!config) return json(c, { error: 'MCP 服务器不存在' }, 404);
      return json(c, config);
    },
    { name: 'mcp.servers.get' },
  );

  // #13
  api.put(
    '/api/agentteams/mcps/:name',
    async (c) => {
      const invalid = guardName(c);
      if (invalid) return invalid;
      const name = param(c, 'name');
      const denied = ctx.rbac.levelOnly(c, 'update', 'mcp', name);
      if (denied) return denied;
      const body = await readJson(c);
      if (!isRecord(body)) return json(c, { error: '请求体格式错误' }, 400);
      const existing = readServer(ctx, name);
      if (!existing) return json(c, { error: 'MCP 服务器不存在' }, 404);

      const url = body.url ?? existing.url;
      const transport = body.transport ?? existing.transport;
      if (!isHttpUrl(url)) {
        return json(c, { error: 'URL 须为有效的 HTTP(S) 地址' }, 400);
      }
      if (typeof transport !== 'string' || !TRANSPORTS.has(transport)) {
        return json(c, { error: TRANSPORT_ERROR }, 400);
      }
      const pick = (field: string) =>
        body[field] === undefined ? existing[field] : body[field];
      const updated: JsonObject = {
        ...existing,
        url,
        transport,
        type: pick('type'),
        timeout: pick('timeout'),
        headers: pick('headers'),
        description: pick('description'),
        updatedAt: isoNow(ctx),
      };
      writeServer(ctx, name, updated);
      return json(c, { success: true, ...updated });
    },
    { name: 'mcp.servers.update' },
  );

  // #14 —— 不存在也回 200（S3 删除不存在的键不报错）。
  api.delete(
    '/api/agentteams/mcps/:name',
    (c) => {
      const invalid = guardName(c);
      if (invalid) return invalid;
      const name = param(c, 'name');
      const denied = ctx.rbac.levelOnly(c, 'delete', 'mcp', name);
      if (denied) return denied;
      const storage = storageOf(ctx);
      removeObject(storage, storage.mainBucket, registryKey(name));
      return json(c, { success: true });
    },
    { name: 'mcp.servers.delete' },
  );
}
