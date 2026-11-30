import type { JsonObject } from '../types';
import type { MockState } from './index';

import { isRecord } from '../types';
import { SEED_DIRECTORY } from './seed/directory';

/**
 * 跨域只读查询：别的域（配置面、运行面、humans、平台域 …）要知道「这个 Worker / Team
 * 存不存在、是什么 runtime、在哪个团队、在不在运行、声明了哪些 MCP Server」时用这里的函数，
 * 不直接读 `state.resources` 的内部结构。
 *
 * 数据来自 `state.resources.workers` / `state.resources.teams`（按名字索引的对象，或数组）；
 * 这两张表还没实现时回落到 `SEED_DIRECTORY`，所以各域可以并行开发。
 * 本文件由 B4a 维护：主表结构变了就改这里的实现，**导出的签名不变**。
 */
export interface WorkerMcpServer {
  name: string;
  transport: string;
  url: string;
}

export interface WorkerLookup {
  /** Worker spec 里声明的 MCP Server（`PUT /workers/:name` 的 `mcpServers`）。 */
  mcpServers: WorkerMcpServer[];
  name: string;
  /** 主表的 phase；缺失按 `Running`（与主表补缺省值的口径一致）。 */
  phase: string;
  /** `''` = 不属于任何团队。 */
  role: string;
  /** Worker 自己的 Matrix 房间；`''` = 没有（聊天入口禁用）。 */
  roomID: string;
  runtime: string;
  /** `''` = 不属于任何团队。 */
  team: string;
}

export interface TeamLookup {
  /** 团队管理员（Human 名字）；`''` = 没有。 */
  adminName: string;
  humanMembers: string[];
  /** 负责人私聊房间；`''` = 没有。 */
  leaderDMRoomID: string;
  leaderName: string;
  name: string;
  /** 显示名（Team 行的 `teamName`）；`''` = 没有，用 `name`。 */
  teamName: string;
  /** 团队房间；`''` = 没有。 */
  teamRoomID: string;
  workerNames: string[];
}

/** 源 `READY_PHASES`（盘点 03 §6.0）：容器在跑、能接请求的 phase。 */
export const READY_PHASES: ReadonlySet<string> = new Set([
  'Active',
  'Ready',
  'Running',
]);

/**
 * 「Worker 在运行」的统一口径：phase 属于 `READY_PHASES`。
 * Sleeping / Stopped / Pending / Updating / Failed 都算没在运行。
 */
export function isWorkerRunning(worker: WorkerLookup): boolean {
  return READY_PHASES.has(worker.phase);
}

function rowsOf(collection: unknown): JsonObject[] | undefined {
  let values: undefined | unknown[];
  if (Array.isArray(collection)) values = collection;
  else if (isRecord(collection)) values = Object.values(collection);
  return values?.filter((row): row is JsonObject => isRecord(row));
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function mcpServersOf(value: unknown): WorkerMcpServer[] {
  if (!Array.isArray(value)) return [];
  const servers: WorkerMcpServer[] = [];
  for (const item of value as unknown[]) {
    if (!isRecord(item) || typeof item.name !== 'string') continue;
    servers.push({
      name: item.name,
      transport: text(item.transport),
      url: text(item.url),
    });
  }
  return servers;
}

function workerRows(state: MockState): WorkerLookup[] {
  const resources: unknown = state.resources;
  const rows = rowsOf(isRecord(resources) ? resources.workers : undefined);
  if (!rows) {
    return SEED_DIRECTORY.workers.map((worker) => ({
      mcpServers: [],
      name: worker.name,
      phase: 'Running',
      role: worker.role,
      roomID: worker.roomID,
      runtime: worker.runtime,
      team: worker.team,
    }));
  }
  return rows.map((row) => ({
    mcpServers: mcpServersOf(row.mcpServers),
    name: text(row.name),
    phase: text(row.phase) || 'Running',
    role: text(row.role),
    roomID: text(row.roomID),
    runtime: text(row.runtime),
    team: text(row.team),
  }));
}

function teamRows(state: MockState): TeamLookup[] {
  const resources: unknown = state.resources;
  const rows = rowsOf(isRecord(resources) ? resources.teams : undefined);
  if (!rows) {
    return SEED_DIRECTORY.teams.map((team) => ({
      adminName: team.admin?.name ?? '',
      humanMembers: [],
      leaderDMRoomID: team.leaderDMRoomID,
      leaderName: team.leaderName,
      name: team.name,
      teamName: team.teamName,
      teamRoomID: team.teamRoomID,
      workerNames: [...team.workerNames],
    }));
  }
  const workers = workerRows(state);
  return rows.map((row) => {
    const name = text(row.name);
    // 成员关系以 Worker 的 team / role 为准（盘点 03 §6.0），Team 行里的字段只作兜底。
    const members = workers.filter((worker) => worker.team === name);
    const leader = members.find((worker) => worker.role === 'team_leader');
    const admin: unknown = row.admin;
    const humans: unknown = row.humanMembers;
    return {
      adminName: isRecord(admin) ? text(admin.name) : '',
      humanMembers: Array.isArray(humans)
        ? (humans as unknown[]).filter(
            (item): item is string => typeof item === 'string',
          )
        : [],
      leaderDMRoomID: text(row.leaderDMRoomID),
      leaderName: leader?.name ?? text(row.leaderName),
      name,
      teamName: text(row.teamName),
      teamRoomID: text(row.teamRoomID),
      workerNames: members
        .filter((worker) => worker.role !== 'team_leader')
        .map((worker) => worker.name),
    };
  });
}

export function listWorkers(state: MockState): WorkerLookup[] {
  return workerRows(state);
}

export function findWorker(
  state: MockState,
  name: string,
): undefined | WorkerLookup {
  return workerRows(state).find((worker) => worker.name === name);
}

export function listTeams(state: MockState): TeamLookup[] {
  return teamRows(state);
}

export function findTeam(
  state: MockState,
  name: string,
): TeamLookup | undefined {
  return teamRows(state).find((team) => team.name === name);
}
