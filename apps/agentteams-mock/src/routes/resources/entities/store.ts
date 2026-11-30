import type { ContentfulStatusCode } from 'hono/utils/http-status';

import type { MockContext } from '../../../context';
import type { MockState } from '../../../state/index';
import type {
  McpServerRef,
  TeamRow,
  Transition,
  WorkerRow,
} from '../../../state/slices/resources';
import type { Ctx, JsonObject } from '../../../types';

import { json } from '../../../http/respond';
import { workerRoomIdFor } from '../../../matrix/provision';
import { READY_PHASES } from '../../../state/resource-lookup';
import { mxid } from '../../../state/seed/directory';
import {
  defaultImage,
  imageTag,
} from '../../../state/slices/resources/seed-workers';
import { LLM_FIELDS } from '../../../state/slices/resources/types';
import { isRecord } from '../../../types';

/** 源 `SLEEPING_PHASES`（盘点 03 §6.0）；`READY_PHASES` 在 `resource-lookup`，各域共用。 */
export const SLEEPING_PHASES: ReadonlySet<string> = new Set([
  'Sleeping',
  'Stopped',
]);

/** `proxyToAgentTeams` 给每个响应补的三个防缓存头。 */
export const PROXY_HEADERS: Readonly<Record<string, string>> = {
  'cache-control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
  pragma: 'no-cache',
  expires: '0',
};

/** Controller 代理路由的 JSON 响应。 */
export function proxied(
  c: Ctx,
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return json(c, body, status, { ...PROXY_HEADERS, ...headers });
}

/** 源对上游 204 原样回空体、不带任何头。 */
export function noContent(c: Ctx): Response {
  return c.body(null, 204 as ContentfulStatusCode);
}

/** Controller 自己的错误体形状：`{ message }`。 */
export function upstreamError(
  c: Ctx,
  status: number,
  message: string,
): Response {
  return proxied(c, { message }, status);
}

export function iso(ms: number): string {
  return new Date(ms).toISOString();
}

// ---------------------------------------------------------------- 主表（容错读取）

type FieldKind = 'array' | 'boolean' | 'nullable' | 'string';
type Shape = Readonly<Record<string, FieldKind>>;

const WORKER_SHAPE: Shape = {
  phase: 'string',
  state: 'string',
  containerManaged: 'boolean',
  containerState: 'string',
  image: 'string',
  matrixUserID: 'string',
  message: 'string',
  model: 'string',
  role: 'string',
  roomID: 'string',
  runtime: 'string',
  team: 'string',
};

const TEAM_SHAPE: Shape = {
  teamName: 'string',
  description: 'string',
  admin: 'nullable',
  humanMembers: 'array',
  leaderHeartbeat: 'nullable',
  workerIdleTimeout: 'string',
  teamRoomID: 'string',
  leaderDMRoomID: 'string',
};

function blankWorker(name: string): WorkerRow {
  return {
    name,
    phase: 'Running',
    state: 'Running',
    containerManaged: true,
    model: '',
    runtime: 'openclaw',
    image: defaultImage('openclaw'),
    containerState: 'running',
    matrixUserID: mxid(name),
    roomID: '',
    message: '',
    team: '',
    role: '',
  };
}

function blankTeam(name: string): TeamRow {
  return {
    name,
    teamName: name,
    description: '',
    admin: null,
    humanMembers: [],
    leaderHeartbeat: null,
    workerIdleTimeout: '720m',
    teamRoomID: '',
    leaderDMRoomID: '',
  };
}

function fits(value: unknown, kind: FieldKind): boolean {
  switch (kind) {
    case 'array': {
      return Array.isArray(value);
    }
    case 'boolean': {
      return typeof value === 'boolean';
    }
    case 'nullable': {
      return value === null || isRecord(value);
    }
    case 'string': {
      return typeof value === 'string';
    }
  }
}

function wellFormed(table: unknown, shape: Shape): boolean {
  if (!isRecord(table)) return false;
  return Object.entries(table).every(
    ([name, row]) =>
      isRecord(row) &&
      row.name === name &&
      Object.entries(shape).every(([key, kind]) => fits(row[key], kind)),
  );
}

/**
 * `PATCH /__mock/state/resources` 可以把主表换成数组或只给一部分字段；
 * 这里把它修回「按名字索引、必填字段齐全」的对象，路由就不用到处判空。
 */
function rebuild<T extends { name: string }>(
  raw: unknown,
  shape: Shape,
  blank: (name: string) => T,
): Record<string, T> {
  const entries: [string, unknown][] = [];
  if (Array.isArray(raw)) {
    for (const row of raw as unknown[]) {
      if (isRecord(row) && typeof row.name === 'string' && row.name !== '') {
        entries.push([row.name, row]);
      }
    }
  } else if (isRecord(raw)) {
    entries.push(...Object.entries(raw));
  }
  const table: Record<string, T> = {};
  for (const [name, row] of entries) {
    const patch: JsonObject = {};
    if (isRecord(row)) {
      for (const [key, value] of Object.entries(row)) {
        const kind = shape[key];
        if (kind === undefined || fits(value, kind)) patch[key] = value;
      }
    }
    table[name] = { ...blank(name), ...patch, name };
  }
  return table;
}

export function workerTable(state: MockState): Record<string, WorkerRow> {
  const slice = state.resources;
  if (!wellFormed(slice.workers, WORKER_SHAPE)) {
    slice.workers = rebuild(slice.workers, WORKER_SHAPE, blankWorker);
  }
  return slice.workers;
}

export function teamTable(state: MockState): Record<string, TeamRow> {
  const slice = state.resources;
  if (!wellFormed(slice.teams, TEAM_SHAPE)) {
    slice.teams = rebuild(slice.teams, TEAM_SHAPE, blankTeam);
  }
  return slice.teams;
}

export function bumpSpec(state: MockState): void {
  state.resources.specVersion += 1;
}

// ---------------------------------------------------------------- Team 派生视图

export function membersOf(state: MockState, team: string): WorkerRow[] {
  return Object.values(workerTable(state)).filter(
    (worker) => worker.team === team,
  );
}

function derivedMessage(
  phase: string,
  leader: undefined | WorkerRow,
  notReady: WorkerRow[],
): string {
  if (phase === 'Active' || phase === 'Pending') return '';
  if (leader && !READY_PHASES.has(leader.phase)) {
    return `leader ${leader.name} is not ready`;
  }
  const first = notReady[0];
  if (!first) return '';
  const reason = first.message.split(':')[0]?.trim() ?? '';
  return reason === ''
    ? `worker ${first.name} is not ready`
    : `worker ${first.name} is not ready: ${reason}`;
}

/** `TeamResponse`：spec 来自 Team 行，其余全部由成员 Worker 实时派生（盘点 03 §12.3）。 */
export function teamView(state: MockState, team: TeamRow): JsonObject {
  const members = membersOf(state, team.name);
  const leader = members.find((worker) => worker.role === 'team_leader');
  const active = members.filter((worker) => !SLEEPING_PHASES.has(worker.phase));
  const notReady = active.filter((worker) => !READY_PHASES.has(worker.phase));

  let phase = 'Active';
  if (team.pending === true) phase = 'Pending';
  else if (active.length > 0 && notReady.length === active.length) {
    phase = 'Failed';
  } else if (notReady.length > 0) phase = 'Degraded';

  const workerExposedPorts: JsonObject = {};
  for (const worker of members) {
    if (worker.exposedPorts && worker.exposedPorts.length > 0) {
      workerExposedPorts[worker.name] = worker.exposedPorts;
    }
  }

  const view: JsonObject = {
    name: team.name,
    teamName: team.teamName,
    phase,
    description: team.description,
    admin: team.admin,
    humanMembers: team.humanMembers,
    leaderName: leader?.name ?? '',
    leaderHeartbeat: team.leaderHeartbeat,
    workerIdleTimeout: team.workerIdleTimeout,
    teamRoomID: team.teamRoomID,
    leaderDMRoomID: team.leaderDMRoomID,
    leaderReady: leader !== undefined && READY_PHASES.has(leader.phase),
    readyWorkers: members.filter((worker) => READY_PHASES.has(worker.phase))
      .length,
    totalWorkers: members.length,
    message: derivedMessage(phase, leader, notReady),
  };
  if (typeof team.peerMentions === 'boolean') {
    view.peerMentions = team.peerMentions;
  }
  view.workerNames = members
    .filter((worker) => worker !== leader)
    .map((worker) => worker.name);
  view.workerExposedPorts = workerExposedPorts;
  if (team.heartbeatEvery) view.heartbeatEvery = team.heartbeatEvery;
  if (team.subagentModel) view.subagentModel = team.subagentModel;
  for (const key of LLM_FIELDS) {
    const value = team[key];
    if (typeof value === 'string' && value !== '') view[key] = value;
  }
  return view;
}

// ---------------------------------------------------------------- 延迟迁移

function transitionsOf(state: MockState): Transition[] {
  const slice = state.resources;
  if (!Array.isArray(slice.transitions)) slice.transitions = [];
  return slice.transitions;
}

/** 该 Worker 正处在「已删、还没消失」的窗口里。 */
export function isRemoving(state: MockState, name: string): boolean {
  return transitionsOf(state).some(
    (item) =>
      item.target === 'worker' && item.name === name && item.kind === 'remove',
  );
}

/** 取消某个资源还没到期的迁移（删除不可取消）。 */
export function cancelPending(
  state: MockState,
  target: Transition['target'],
  name: string,
): void {
  state.resources.transitions = transitionsOf(state).filter(
    (item) =>
      item.target !== target || item.name !== name || item.kind === 'remove',
  );
}

export function delayOf(
  state: MockState,
  key: keyof MockState['resources']['timing'],
  fallback: number,
): number {
  const timing: unknown = state.resources.timing;
  const value = isRecord(timing) ? timing[key] : undefined;
  return typeof value === 'number' && value >= 0 ? value : fallback;
}

/** 彻底移除一个 Worker（主表、SOUL、备份），并广播 `worker.deleted`。 */
export function removeWorker(ctx: MockContext, name: string): void {
  const { state } = ctx;
  const slice = state.resources;
  const table = workerTable(state);
  const row = table[name];
  if (!row) return;
  const { roomID } = row;
  Reflect.deleteProperty(table, name);
  Reflect.deleteProperty(slice.souls, name);
  Reflect.deleteProperty(slice.soulBackups, name);
  slice.transitions = transitionsOf(state).filter(
    (item) => item.target !== 'worker' || item.name !== name,
  );
  bumpSpec(state);
  ctx.events.emit('worker.deleted', { name, roomID });
}

/**
 * 改主表的 phase 并广播 `worker.phase-changed`（没变就不发）。
 * 主表 phase 的所有写入都走这里，别的域才能跟上。
 */
export function setPhase(
  ctx: MockContext,
  worker: WorkerRow,
  phase: string,
): void {
  const previous = worker.phase;
  if (previous === phase) return;
  worker.phase = phase;
  ctx.events.emit('worker.phase-changed', {
    name: worker.name,
    phase,
    previous,
  });
}

/** 「容器起来了」的落地：按期望状态落到 Running 或 Sleeping / Stopped。 */
function land(ctx: MockContext, worker: WorkerRow): void {
  if (SLEEPING_PHASES.has(worker.state)) {
    worker.containerState = 'exited';
    setPhase(ctx, worker, worker.state);
    return;
  }
  worker.containerState = 'running';
  setPhase(ctx, worker, 'Running');
  // 进程重新起来了：「重启后生效」的配置由订阅方据此清空。
  ctx.events.emit('worker.restarted', { name: worker.name });
}

function applyTransition(ctx: MockContext, item: Transition): void {
  const { state } = ctx;
  if (item.target === 'team') {
    const team = teamTable(state)[item.name];
    if (team && item.kind === 'unpend') Reflect.deleteProperty(team, 'pending');
    return;
  }
  if (item.kind === 'remove') {
    removeWorker(ctx, item.name);
    return;
  }
  const worker = workerTable(state)[item.name];
  if (!worker) return;
  if (item.kind === 'update') {
    worker.message = '';
    worker.version = imageTag(worker.image);
  }
  land(ctx, worker);
}

/**
 * 把到期的迁移落地。每个 workers / teams handler 开头调一次（按模拟时钟判到期），
 * 受管定时器到点也会调（带 `forcedId`，不看时钟——固定时钟下真实时间照样推进）。
 */
export function settle(ctx: MockContext, forcedId?: number): void {
  const { state } = ctx;
  const now = ctx.clock.now();
  const queue = transitionsOf(state);
  const due = queue.filter((item) => item.at <= now || item.id === forcedId);
  if (due.length === 0) return;
  state.resources.transitions = queue.filter((item) => !due.includes(item));
  for (const item of due) applyTransition(ctx, item);
}

/** 登记一条延迟迁移；同一资源上后写的覆盖先写的，但盖不掉删除。 */
export function schedule(
  ctx: MockContext,
  target: Transition['target'],
  name: string,
  kind: Transition['kind'],
  delayMs: number,
): void {
  const { state } = ctx;
  if (target === 'worker' && isRemoving(state, name)) return;
  cancelPending(state, target, name);
  const slice = state.resources;
  const id = slice.nextSeq;
  slice.nextSeq += 1;
  transitionsOf(state).push({
    id,
    at: ctx.clock.now() + delayMs,
    target,
    name,
    kind,
  });
  ctx.timers.set(() => settle(ctx, id), delayMs);
}

// ---------------------------------------------------------------- Worker 写操作

export interface NewWorker {
  agents?: string;
  containerManaged?: boolean;
  image?: string;
  mcpServers?: McpServerRef[];
  model?: string;
  modelProvider?: string;
  name: string;
  role?: string;
  runtime: string;
  skills?: string[];
  soul?: string;
  state?: string;
  team?: string;
}

/** 新建 Worker：Pending → 到点后按期望状态落到 Running / Sleeping / Stopped。 */
export function addWorker(ctx: MockContext, input: NewWorker): WorkerRow {
  const { state } = ctx;
  const image = input.image || defaultImage(input.runtime);
  const row: WorkerRow = {
    name: input.name,
    phase: 'Pending',
    state: input.state ?? 'Running',
    containerManaged: input.containerManaged ?? true,
    model: input.model ?? '',
    runtime: input.runtime,
    image,
    containerState: 'created',
    matrixUserID: mxid(input.name),
    // 房间由 Matrix 侧订阅 `worker.created` 后按这个 ID 建（matrix/provision.ts）。
    roomID: workerRoomIdFor(state, input.name),
    message: '',
    team: input.team ?? '',
    role: input.role ?? '',
    skills: input.skills ?? [],
    agents: input.agents ?? '',
    mcpServers: input.mcpServers ?? [],
    version: imageTag(image),
    agentStatus: 'idle',
    runningTaskCount: 0,
    env: {},
    envEditable: true,
    stateStartedAt: iso(ctx.clock.now()),
  };
  if (input.modelProvider) row.modelProvider = input.modelProvider;
  workerTable(state)[input.name] = row;
  state.resources.souls[input.name] = input.soul ?? '';
  bumpSpec(state);
  ctx.events.emit('worker.created', {
    name: input.name,
    runtime: input.runtime,
  });
  schedule(ctx, 'worker', input.name, 'start', delayOf(state, 'createMs', 0));
  return row;
}

/** wake / ensure-ready 的状态效应；返回调用后的 phase。 */
export function wakeWorker(ctx: MockContext, worker: WorkerRow): string {
  // Failed 是粘性的；Running / Ready / Updating 幂等。
  if (worker.phase !== 'Pending' && !SLEEPING_PHASES.has(worker.phase)) {
    return worker.phase;
  }
  worker.state = 'Running';
  worker.containerState = 'created';
  worker.stateStartedAt = iso(ctx.clock.now());
  setPhase(ctx, worker, 'Pending');
  schedule(
    ctx,
    'worker',
    worker.name,
    'start',
    delayOf(ctx.state, 'wakeMs', 0),
  );
  return worker.phase;
}

/** sleep 的状态效应（`state` 可取 Sleeping / Stopped）；返回调用后的 phase。 */
export function sleepWorker(
  ctx: MockContext,
  worker: WorkerRow,
  state = 'Sleeping',
): string {
  if (worker.phase === 'Failed') return worker.phase;
  cancelPending(ctx.state, 'worker', worker.name);
  worker.state = state;
  worker.containerState = 'exited';
  worker.agentStatus = 'idle';
  worker.runningTaskCount = 0;
  worker.stateStartedAt = iso(ctx.clock.now());
  setPhase(ctx, worker, state);
  return worker.phase;
}

/**
 * 把一个 Worker 的容器原地重启并立刻落到运行态（Controller 的
 * `POST /api/v1/workers/{name}/restart`，以及 BFF 重启编排的最后一步）。
 * Failed 是粘性的：重启救不回来，原样返回，不发 `worker.restarted`。
 * 返回调用后的 phase。
 */
export function restartWorker(ctx: MockContext, worker: WorkerRow): string {
  if (worker.phase === 'Failed') return worker.phase;
  cancelPending(ctx.state, 'worker', worker.name);
  worker.state = 'Running';
  worker.message = '';
  worker.version = imageTag(worker.image);
  worker.stateStartedAt = iso(ctx.clock.now());
  land(ctx, worker);
  return worker.phase;
}
