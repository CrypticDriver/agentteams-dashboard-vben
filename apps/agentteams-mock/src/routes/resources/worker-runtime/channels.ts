import type { MockContext } from '../../../context';
import type { ChannelsRecord } from '../../../state/slices/worker-runtime/types';
import type { Ctx, JsonObject } from '../../../types';

import { Buffer } from 'node:buffer';

import { proxyAuditPath } from '../../../http/registrar';
import { param, query, readJson } from '../../../http/respond';
import { listWorkers } from '../../../state/resource-lookup';
import { fakeQrPng } from '../../../state/slices/worker-runtime/png';
import {
  ensureWorker,
  isQwenpaw,
  runtimeOf,
} from '../../../state/slices/worker-runtime/store';
import { isRecord } from '../../../types';
import {
  fail,
  invalidWorkerName,
  isValidNameSegment,
  proxyTarget,
  upstream,
  WORKER,
} from './shared';

/**
 * 盘点 03 §5.1：Worker 频道矩阵（仅 qwenpaw）。
 *
 * 源只有一个白名单 catch-all 路由文件（`channels/[...rest]/route.ts`，10 个端点）。
 * 这里每个端点各注册一条具名路由（故障注入 / 请求日志按名字区分），再加三条
 * catch-all 兜底，全部走同一套「名称 → 路径段 → 端点白名单 → 等级门 → 转发」顺序。
 */

const CHANNELS_PATH = /\/workers\/[^/]+\/channels(?:\/(.*))?$/;
const IS_BUILTIN_KEY = 'isBuiltin';
const PERSISTED_HEADER = 'x-agentteams-minio-persisted';
/** 支持扫码登录的频道（与面板 `QR_CHANNELS` 相同）。 */
const QR_CHANNELS = new Set(['dingtalk', 'feishu', 'qq', 'wechat', 'wecom']);
/** 冲突判定看的「Bot 身份」字段：`app_id` / `client_id` / `bot_token` 这一类（自拟）。 */
const IDENTITY_KEY = /(?:_id|token)$/;

/** `channels/` 之后的路径段（逐段解码，等价 Next 的 `[...rest]`）；解码失败 → undefined。 */
function restSegments(c: Ctx): string[] | undefined {
  const match = CHANNELS_PATH.exec(c.get('apiPath') ?? c.req.path);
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

/** 源 `resolveEndpoint`：rest 对应哪个方法的端点；不在白名单 → undefined。 */
function endpointMethod(rest: string[]): 'GET' | 'POST' | undefined {
  const [first, second, third] = rest;
  if (rest.length === 0) return 'GET';
  if (first === 'types' || first === 'schemas') {
    return rest.length === 1 ? 'GET' : undefined;
  }
  if (rest.length === 1) return 'GET';
  if (rest.length === 2) {
    if (second === 'health' || second === 'qrcode') return 'GET';
    if (second === 'restart' || second === 'conflict-check') return 'POST';
    return undefined;
  }
  if (rest.length === 3 && second === 'qrcode' && third === 'status') {
    return 'GET';
  }
  return undefined;
}

interface ChannelTarget {
  channels: ChannelsRecord;
  name: string;
}

/** 「转发」之后 Controller 那一侧的前置：不可达 502 → 无此 Worker 404 → 无频道路由 404。 */
function channelTarget(ctx: MockContext, c: Ctx): ChannelTarget | Response {
  const target = proxyTarget(ctx, c);
  if (target instanceof Response) return target;
  const { channels } = target.record;
  if (!isQwenpaw(target.worker) || channels === null) {
    // 非 qwenpaw，或 QwenPaw 构建里没有 channel 路由 → 面板显示「未提供频道端点」横幅。
    return upstream(c, { detail: 'not found' }, 404);
  }
  return { name: target.worker.name, channels };
}

function isKnownChannel(channels: ChannelsRecord, channel: string): boolean {
  return (
    Object.hasOwn(channels.configs, channel) || channels.types.includes(channel)
  );
}

function configOf(channels: ChannelsRecord, channel: string): JsonObject {
  return Object.hasOwn(channels.configs, channel)
    ? (channels.configs[channel] ?? {})
    : { enabled: false };
}

function channelNotFound(c: Ctx, channel: string): Response {
  return upstream(c, { detail: `Channel not found: ${channel}` }, 404);
}

function listChannels(channels: ChannelsRecord): JsonObject {
  const out: JsonObject = {};
  for (const [key, config] of Object.entries(channels.configs)) {
    out[key] = channels.builtin.includes(key)
      ? { ...config, [IS_BUILTIN_KEY]: true }
      : { ...config };
  }
  return out;
}

function health(channels: ChannelsRecord, channel: string): JsonObject {
  const override = Object.hasOwn(channels.healthOverride, channel)
    ? channels.healthOverride[channel]
    : undefined;
  if (override) return { ...override };
  const enabled = configOf(channels, channel).enabled === true;
  return { channel, status: enabled ? 'healthy' : 'disabled', detail: '' };
}

function startQr(
  ctx: MockContext,
  c: Ctx,
  target: ChannelTarget,
  channel: string,
): Response {
  if (!QR_CHANNELS.has(channel)) {
    return upstream(
      c,
      { detail: `QR code login is not supported for channel: ${channel}` },
      404,
    );
  }
  const slice = runtimeOf(ctx.state);
  slice.counters.qrToken += 1;
  const token = `qr-${slice.counters.qrToken}`;
  slice.qrSessions[token] = { worker: target.name, channel, polls: 0 };
  const png = fakeQrPng(`${target.name}/${channel}/${token}`);
  return upstream(c, {
    qrcode_img: Buffer.from(png).toString('base64'),
    poll_token: token,
  });
}

function pollQr(
  ctx: MockContext,
  c: Ctx,
  target: ChannelTarget,
  channel: string,
): Response {
  const token = query(c, 'token');
  if (token === undefined) {
    return upstream(c, { message: 'token is required' }, 400);
  }
  const slice = runtimeOf(ctx.state);
  const session = Object.hasOwn(slice.qrSessions, token)
    ? slice.qrSessions[token]
    : undefined;
  if (
    !session ||
    session.worker !== target.name ||
    session.channel !== channel
  ) {
    return upstream(c, { status: 'expired', credentials: {} });
  }
  session.polls += 1;
  if (session.polls <= slice.toggles.qrWaitingPolls) {
    return upstream(c, { status: 'waiting', credentials: {} });
  }
  const outcome = slice.toggles.qrOutcome;
  return upstream(c, {
    status: outcome,
    credentials:
      outcome === 'success' ? { ...slice.toggles.qrCredentials } : {},
  });
}

function dispatchGet(ctx: MockContext, c: Ctx, rest: string[]): Response {
  const target = channelTarget(ctx, c);
  if (target instanceof Response) return target;
  const { channels } = target;
  const [first = '', second, third] = rest;
  if (rest.length === 0) return upstream(c, listChannels(channels));
  if (rest.length === 1 && first === 'types') {
    return upstream(c, [...channels.types]);
  }
  if (rest.length === 1 && first === 'schemas') {
    return upstream(c, channels.schemas);
  }
  if (second === 'qrcode') {
    return third === 'status'
      ? pollQr(ctx, c, target, first)
      : startQr(ctx, c, target, first);
  }
  if (!isKnownChannel(channels, first)) return channelNotFound(c, first);
  if (second === 'health') return upstream(c, health(channels, first));
  // 单频道读回：最近一次 PUT 的内容原样返回，不带 isBuiltin、不打码。
  return upstream(c, { ...configOf(channels, first) });
}

function handleGet(ctx: MockContext, c: Ctx): Response {
  if (!isValidNameSegment(param(c, 'name'))) return invalidWorkerName(c);
  const rest = restSegments(c);
  if (!rest || rest.some((segment) => !isValidNameSegment(segment))) {
    return fail(c, '非法路径段', 400);
  }
  if (endpointMethod(rest) !== 'GET') return fail(c, '不支持的端点', 400);
  return dispatchGet(ctx, c, rest);
}

/** 写请求在 BFF 本地校验就结束了：没有到上游，不记审计。 */
function localFail(c: Ctx, response: Response): Response {
  proxyAuditPath(c, null);
  return response;
}

async function handlePut(ctx: MockContext, c: Ctx): Promise<Response> {
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return localFail(c, invalidWorkerName(c));
  const rest = restSegments(c);
  const [channel = ''] = rest ?? [];
  if (rest?.length !== 1 || !isValidNameSegment(channel)) {
    return localFail(c, fail(c, '不支持的端点', 400));
  }
  const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
  if (denied) return denied;

  const target = channelTarget(ctx, c);
  if (target instanceof Response) return target;
  const body = await readJson(c);
  if (body === undefined) {
    return upstream(c, { message: 'request body is required' }, 400);
  }
  if (!isRecord(body)) {
    return upstream(
      c,
      { message: 'channel config must be a JSON object' },
      400,
    );
  }
  const { channels } = target;
  if (!isKnownChannel(channels, channel)) return channelNotFound(c, channel);

  // 整对象替换；列表里的只读标记不落库。
  const next: JsonObject = { ...body };
  Reflect.deleteProperty(next, IS_BUILTIN_KEY);
  channels.configs[channel] = next;
  Reflect.deleteProperty(channels.healthOverride, channel);
  return upstream(c, { ...next }, 200, { [PERSISTED_HEADER]: 'true' });
}

/** 另一个 qwenpaw Worker 的同名频道已启用且 Bot 身份字段相同 → 冲突。 */
function conflictAgents(
  ctx: MockContext,
  current: string,
  channel: string,
  payload: JsonObject,
): JsonObject[] {
  const identity = Object.entries(payload).filter(
    ([key, value]) =>
      IDENTITY_KEY.test(key) && typeof value === 'string' && value !== '',
  );
  if (identity.length === 0) return [];
  const agents: JsonObject[] = [];
  for (const worker of listWorkers(ctx.state)) {
    if (worker.name === current || !isQwenpaw(worker)) continue;
    const other = ensureWorker(ctx.state, worker).channels;
    if (!other || !Object.hasOwn(other.configs, channel)) continue;
    const config = other.configs[channel] ?? {};
    if (config.enabled !== true) continue;
    if (identity.some(([key, value]) => config[key] === value)) {
      agents.push({ agent_id: worker.name, agent_name: worker.name });
    }
  }
  return agents;
}

async function handlePost(ctx: MockContext, c: Ctx): Promise<Response> {
  const name = param(c, 'name');
  if (!isValidNameSegment(name)) return localFail(c, invalidWorkerName(c));
  const rest = restSegments(c);
  const [channel = '', action = ''] = rest ?? [];
  if (
    rest?.length !== 2 ||
    !isValidNameSegment(channel) ||
    !isValidNameSegment(action)
  ) {
    return localFail(c, fail(c, '非法路径段', 400));
  }
  if (endpointMethod(rest) !== 'POST') {
    return localFail(c, fail(c, '不支持的端点', 400));
  }
  const denied = ctx.rbac.serverSide(c, 'update', 'worker', name);
  if (denied) return denied;

  const target = channelTarget(ctx, c);
  if (target instanceof Response) return target;
  const { channels } = target;
  if (!isKnownChannel(channels, channel)) return channelNotFound(c, channel);

  if (action === 'restart') {
    Reflect.deleteProperty(channels.healthOverride, channel);
    return upstream(c, { channel, status: 'restarted', detail: '' });
  }
  const body = await readJson(c);
  const payload = isRecord(body) ? body : configOf(channels, channel);
  const agents = conflictAgents(ctx, target.name, channel, payload);
  return upstream(c, { conflict: agents.length > 0, agents });
}

export function registerChannels(ctx: MockContext): void {
  const base = `${WORKER}/channels`;
  const get = (c: Ctx) => handleGet(ctx, c);
  const put = (c: Ctx) => handlePut(ctx, c);
  const post = (c: Ctx) => handlePost(ctx, c);

  ctx.api.get(base, get, { name: 'workerRuntime.channels.list' });
  // 静态段先于 `:ch`。
  ctx.api.get(`${base}/types`, get, { name: 'workerRuntime.channels.types' });
  ctx.api.get(`${base}/schemas`, get, {
    name: 'workerRuntime.channels.schemas',
  });
  ctx.api.get(`${base}/:ch/health`, get, {
    name: 'workerRuntime.channels.health',
  });
  ctx.api.get(`${base}/:ch/qrcode/status`, get, {
    name: 'workerRuntime.channels.qrcodeStatus',
  });
  ctx.api.get(`${base}/:ch/qrcode`, get, {
    name: 'workerRuntime.channels.qrcode',
  });
  ctx.api.get(`${base}/:ch`, get, { name: 'workerRuntime.channels.get' });
  ctx.api.put(`${base}/:ch`, put, {
    name: 'workerRuntime.channels.update',
    audit: 'proxy',
  });
  ctx.api.post(`${base}/:ch/conflict-check`, post, {
    name: 'workerRuntime.channels.conflictCheck',
    audit: 'proxy',
  });
  ctx.api.post(`${base}/:ch/restart`, post, {
    name: 'workerRuntime.channels.restart',
    audit: 'proxy',
  });

  // 其余段组合 / 方法不符：按源的顺序回 400（走不到转发，所以不记审计）。
  ctx.api.get(`${base}/:rest{.+}`, get, {
    name: 'workerRuntime.channels.unsupportedGet',
  });
  ctx.api.put(`${base}/:rest{.+}`, put, {
    name: 'workerRuntime.channels.unsupportedPut',
  });
  ctx.api.put(base, put, { name: 'workerRuntime.channels.unsupportedPutRoot' });
  ctx.api.post(`${base}/:rest{.+}`, post, {
    name: 'workerRuntime.channels.unsupportedPost',
  });
  ctx.api.post(base, post, {
    name: 'workerRuntime.channels.unsupportedPostRoot',
  });
}
