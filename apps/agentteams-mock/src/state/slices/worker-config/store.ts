import type {
  CodingCliEntry,
  CodingCliSettingsDoc,
  CodingCliState,
  LoopCustomMode,
  LoopStatus,
  MemberConfigEntry,
  RuntimeConfigEntry,
  ToolEntry,
  WorkerConfigSlice,
} from './types';

import {
  CODING_CLI_IDS,
  hermesValues,
  loopCustomFixture,
  openclawPendingRunning,
  openclawPendingValues,
  openclawValues,
  runtimeConfigFixture,
  toolsFixture,
} from './fixtures';

/**
 * 按 Worker 名取 / 懒创建配置面数据。
 *
 * 种子只预置目录里的五个 Worker；其它任何 Worker（B4a 新建的、别的种子里的）第一次被访问时
 * 按 runtime 生成确定性的缺省数据。具名夹具（盘点 §11.7 的四个角色）按名字套用，
 * 同时认目录名与盘点文档里的原名。
 */
type Profile = 'alice' | 'bob' | 'dave' | 'erin';

const PROFILES: Record<string, { profile: Profile; runtime: string }> = {
  'alpha-lead': { profile: 'alice', runtime: 'qwenpaw' },
  'alice-dev': { profile: 'alice', runtime: 'qwenpaw' },
  coder: { profile: 'bob', runtime: 'openclaw' },
  'bob-qa': { profile: 'bob', runtime: 'openclaw' },
  'beta-lead': { profile: 'erin', runtime: 'openclaw' },
  'erin-fail': { profile: 'erin', runtime: 'openclaw' },
  tester: { profile: 'dave', runtime: 'hermes' },
  'dave-lead': { profile: 'dave', runtime: 'hermes' },
};

/** 只取自有属性：Worker 名可以是 `constructor` 这类原型链上的键。 */
export function pick<T>(record: Record<string, T>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function profileOf(
  slice: WorkerConfigSlice,
  name: string,
  runtime: string,
): Profile | undefined {
  if (slice.seedMode !== 'default') return undefined;
  const found = pick(PROFILES, name);
  return found?.runtime === runtime ? found.profile : undefined;
}

export function ensureRuntimeConfig(
  slice: WorkerConfigSlice,
  name: string,
): RuntimeConfigEntry {
  const existing = pick(slice.runtimeConfig, name);
  if (existing) return existing;
  const created: RuntimeConfigEntry = {
    config: runtimeConfigFixture(),
    rev: 1,
  };
  slice.runtimeConfig[name] = created;
  return created;
}

export function ensureTools(
  slice: WorkerConfigSlice,
  name: string,
): ToolEntry[] {
  const existing = pick(slice.tools, name);
  if (existing) return existing;
  const created = toolsFixture();
  slice.tools[name] = created;
  return created;
}

export function ensureLoopCustoms(
  slice: WorkerConfigSlice,
  name: string,
): LoopCustomMode[] {
  const existing = pick(slice.loopCustoms, name);
  if (existing) return existing;
  const created =
    profileOf(slice, name, 'qwenpaw') === 'alice' ? loopCustomFixture() : [];
  slice.loopCustoms[name] = created;
  return created;
}

export function ensureLoopStatus(
  slice: WorkerConfigSlice,
  name: string,
): LoopStatus {
  const existing = pick(slice.loopStatus, name);
  if (existing) return existing;
  const created: LoopStatus =
    profileOf(slice, name, 'qwenpaw') === 'alice'
      ? { state: 'idle', mode: { name: 'goal' } }
      : { state: 'idle' };
  slice.loopStatus[name] = created;
  return created;
}

function buildMemberConfig(
  slice: WorkerConfigSlice,
  name: string,
  runtime: string,
): MemberConfigEntry {
  const base = { history: [], rev: 'rev-1', revSeq: 1, runtime };
  if (profileOf(slice, name, runtime) === 'erin') {
    return {
      ...base,
      values: openclawPendingValues(name),
      running: openclawPendingRunning(name),
      applied: 'pending',
      pendingRestart: ['gateway.port', 'channels.telegram.enabled'],
    };
  }
  let values = {};
  if (runtime === 'openclaw') values = openclawValues(name);
  else if (runtime === 'hermes') values = hermesValues();
  return {
    ...base,
    values,
    running: structuredClone(values),
    applied: 'applied',
    pendingRestart: [],
  };
}

/**
 * member-config 条目。只在 `slice.surfaces` 里有该 runtime 时返回；
 * Worker 的 runtime 变了（条目里记的不一样）就按新 runtime 重建。
 */
export function ensureMemberConfig(
  slice: WorkerConfigSlice,
  name: string,
  runtime: string,
): MemberConfigEntry | undefined {
  if (!pick(slice.surfaces, runtime)) return undefined;
  const existing = pick(slice.memberConfig, name);
  if (existing?.runtime === runtime) return existing;
  const created = buildMemberConfig(slice, name, runtime);
  slice.memberConfig[name] = created;
  return created;
}

function emptySettings(): Record<string, CodingCliSettingsDoc> {
  const settings: Record<string, CodingCliSettingsDoc> = {};
  for (const id of CODING_CLI_IDS)
    settings[id] = { exists: false, settings: {} };
  return settings;
}

function notInstalled(): Record<string, CodingCliState> {
  const clis: Record<string, CodingCliState> = {};
  for (const id of CODING_CLI_IDS) clis[id] = { installed: false };
  return clis;
}

function buildCodingCli(profile: Profile | undefined): CodingCliEntry {
  const clis = notInstalled();
  const settings = emptySettings();
  if (profile === 'alice') {
    // 夹具 A：`{clis:[…]}` 形状；密钥存在 settings 里，探测的 auth_configured 由它推出。
    clis['qwen-code'] = { installed: true, version: '0.25.0' };
    clis.qoder = { installed: true, version: '1.2.3' };
    settings['qwen-code'] = {
      exists: true,
      settings: {
        model: { name: 'qwen3-coder-plus' },
        voiceModel: '',
        security: { auth: { apiKey: 'sk-mock-qwen-code' } },
      },
    };
    settings.qoder = {
      exists: true,
      settings: {
        model: { name: 'qwen3-coder' },
        security: { auth: { apiKey: 'sk-mock-qoder' } },
      },
    };
    return { shape: 'list', clis, settings };
  }
  if (profile === 'bob') {
    // 夹具 B：真实 Controller 形状（以 CLI id 为键），鉴权来自环境变量，model 是字符串形态。
    clis.qoder = { installed: true, version: '1.1.71', authMethod: 'env' };
    settings.qoder = { exists: true, settings: { model: 'qwen3-coder' } };
  }
  return { shape: 'map', clis, settings };
}

export function ensureCodingCli(
  slice: WorkerConfigSlice,
  name: string,
  runtime: string,
): CodingCliEntry {
  const existing = pick(slice.codingCli, name);
  if (existing) return existing;
  const created = buildCodingCli(profileOf(slice, name, runtime));
  slice.codingCli[name] = created;
  return created;
}

/** 预置一个 Worker 的全部配置面数据（种子用；路由里按需调各个 ensure）。 */
export function populateWorker(
  slice: WorkerConfigSlice,
  name: string,
  runtime: string,
): void {
  if (runtime === 'qwenpaw') {
    ensureRuntimeConfig(slice, name);
    ensureTools(slice, name);
    ensureLoopCustoms(slice, name);
    ensureLoopStatus(slice, name);
  }
  ensureMemberConfig(slice, name, runtime);
  ensureCodingCli(slice, name, runtime);
}

/** Worker 被删（或同名重建）时清掉它名下的全部配置面数据与安装任务。 */
export function dropWorkerConfig(slice: WorkerConfigSlice, name: string): void {
  const tables: Record<string, unknown>[] = [
    slice.runtimeConfig,
    slice.memberConfig,
    slice.tools,
    slice.loopCustoms,
    slice.loopStatus,
    slice.codingCli,
  ];
  for (const table of tables) Reflect.deleteProperty(table, name);
  for (const [taskId, task] of Object.entries(slice.installTasks)) {
    if (task.worker === name)
      Reflect.deleteProperty(slice.installTasks, taskId);
  }
}
