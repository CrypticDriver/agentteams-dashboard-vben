import type { SeedWorkerRef } from '../../seed/directory';
import type { WorkerRow } from './types';

import { mxid, SEED_DIRECTORY } from '../../seed/directory';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const DEFAULT_IMAGE_TAG = '1.4.1';

export function defaultImage(runtime: string): string {
  return `agentteams/${runtime}-worker:${DEFAULT_IMAGE_TAG}`;
}

/** 镜像 tag（`repo:tag` 的冒号之后；没有 tag 时为空串）。 */
export function imageTag(image: string): string {
  const slash = image.lastIndexOf('/');
  const colon = image.lastIndexOf(':');
  return colon > slash ? image.slice(colon + 1) : '';
}

type Extra = Partial<WorkerRow>;

/**
 * 目录之外追加的 Worker（盘点 03 §11.14 的 UI 分支）。
 * 它们没有 Matrix 房间，`roomID` 一律空串；MXID 仍按 `mxid(name)` 生成。
 * 不写进 `SEED_DIRECTORY`：Matrix 夹具的测试逐字比对那张表。
 */
const EXTRA_REFS: SeedWorkerRef[] = [
  ref('gamma-lead', 'qwenpaw', 'gamma', 'team_leader'),
  ref('deployer', 'openclaw', 'gamma', 'worker'),
  ref('delta-lead', 'qwenpaw', 'delta', 'team_leader'),
];

const STANDALONE: { name: string; runtime: string }[] = [
  { name: 'night-owl', runtime: 'qwenpaw' },
  { name: 'legacy-bot', runtime: 'copaw' },
  { name: 'newbie', runtime: 'deepseek-harness' },
  { name: 'scout', runtime: 'openhuman' },
];

function ref(
  name: string,
  runtime: string,
  team: string,
  role: SeedWorkerRef['role'],
): SeedWorkerRef {
  return { name, runtime, team, role, matrixUserID: mxid(name), roomID: '' };
}

/** 每个种子 Worker 在目录字段之外的取值（时间相对 `bootMs`）。 */
function overrides(bootMs: number): Record<string, Extra> {
  const ago = (ms: number): string => new Date(bootMs - ms).toISOString();
  return {
    // 负责人，任务进行中：覆盖 exposedPorts / skills / agents / mcpServers / LLM 调优 / env。
    'alpha-lead': {
      model: 'qwen3-coder-plus',
      modelProvider: 'qwen',
      exposedPorts: [
        { port: 3000, domain: 'alpha-lead-3000.local.agentteams.io' },
      ],
      skills: ['coding-cli', 'web-research'],
      agents: '# AGENTS\n- 先读 MEMORY.md 再开工\n- 提交前跑一遍单测',
      mcpServers: [
        {
          name: 'github',
          url: 'https://mcp.example.com/github/sse',
          transport: 'sse',
        },
        { name: 'ctx7', url: 'http://mcp', transport: 'http' },
      ],
      stateStartedAt: ago(2 * HOUR),
      lastActivityAt: ago(MINUTE),
      lastTaskSummary: '重构登录页表单校验',
      agentStatus: 'running',
      runningTaskCount: 1,
      lastRunAt: ago(4 * MINUTE),
      lastFinishAt: ago(40 * MINUTE),
      llmMaxRetries: '5',
      env: { HTTP_PROXY: 'http://proxy.internal:3128', FEATURE_FLAG: 'on' },
    },
    // phase=Ready + 10 分钟内刚完成任务 → 会话态 done。
    coder: {
      phase: 'Ready',
      model: 'qwen3-max',
      modelProvider: 'qwen',
      stateStartedAt: ago(5 * HOUR),
      lastActivityAt: ago(3 * MINUTE),
      lastTaskSummary: '回归测试登录流程',
      mcpServers: [
        {
          name: 'github-mcp',
          url: 'https://mcp.example.com/github',
          transport: 'streaminghttp',
        },
      ],
      lastRunAt: ago(12 * MINUTE),
      lastFinishAt: ago(3 * MINUTE),
    },
    // 团队里的休眠成员（不计入 active）。
    reviewer: {
      phase: 'Sleeping',
      state: 'Sleeping',
      containerState: 'exited',
      model: 'qwen3-coder-plus',
      stateStartedAt: ago(6 * HOUR),
      lastActivityAt: ago(6 * HOUR),
      lastTaskSummary: '补充告警规则',
      mcpServers: [
        {
          name: 'github-mcp',
          url: 'https://mcp.example.com/github',
          transport: 'streaminghttp',
        },
      ],
      lastRunAt: ago(7 * HOUR),
      lastFinishAt: ago(6 * HOUR),
    },
    tester: {
      model: 'glm-5.2',
      stateStartedAt: ago(3 * HOUR),
      lastActivityAt: ago(25 * MINUTE),
      lastTaskSummary: '跑通冒烟用例',
      lastRunAt: ago(50 * MINUTE),
      lastFinishAt: ago(25 * MINUTE),
    },
    // agentStatus=disabled（心跳上报被关）。
    'beta-lead': {
      model: 'qwen3-max',
      agentStatus: 'disabled',
      mcpServers: [
        {
          name: 'filesystem-sse',
          url: 'http://mcp-fs.internal:9000/sse',
          transport: 'sse',
        },
      ],
      stateStartedAt: ago(DAY),
      lastActivityAt: ago(2 * HOUR),
    },
    'gamma-lead': {
      model: 'qwen3-max',
      stateStartedAt: ago(8 * HOUR),
      lastActivityAt: ago(35 * MINUTE),
    },
    // Failed + 多行 message + 空 version → 所在团队 Degraded。
    deployer: {
      phase: 'Failed',
      containerState: 'dead',
      model: 'qwen3-max',
      image: 'agentteams/openclaw-worker:9.9.9',
      message:
        'ImagePullBackOff: 拉取镜像 agentteams/openclaw-worker:9.9.9 失败\nmanifest unknown: manifest tagged by "9.9.9" is not found\n已重试 5 次',
      version: '',
      stateStartedAt: ago(25 * MINUTE),
      lastActivityAt: ago(3 * HOUR),
    },
    // Updating 的负责人 → 所在团队 Failed。
    'delta-lead': {
      phase: 'Updating',
      containerState: 'restarting',
      model: 'qwen3-coder-plus',
      image: 'agentteams/qwenpaw-worker:1.4.2-rc1',
      message: 'pulling image agentteams/qwenpaw-worker:1.4.2-rc1 (layer 3/7)',
      stateStartedAt: ago(90 * SECOND),
      lastActivityAt: ago(10 * MINUTE),
      lastFinishAt: ago(2 * HOUR),
    },
    // 未入队的休眠 Worker。
    'night-owl': {
      phase: 'Sleeping',
      state: 'Sleeping',
      containerState: 'exited',
      model: 'qwen3-coder-plus',
      skills: ['coding-cli'],
      // 只在 Worker spec 里、登记表里没有的 Server（MCP 部署目录的 worker-spec 来源）。
      mcpServers: [
        {
          name: 'legacy-search',
          url: 'http://search.internal:8080/sse',
          transport: 'sse',
        },
      ],
      stateStartedAt: ago(6 * HOUR),
      lastActivityAt: ago(6 * HOUR),
      lastTaskSummary: '巡检告警规则',
      lastRunAt: ago(7 * HOUR),
      lastFinishAt: ago(6 * HOUR),
    },
    // Pending：刚创建、还没有房间。
    newbie: {
      phase: 'Pending',
      containerState: 'created',
      model: 'deepseek-chat',
      stateStartedAt: ago(30 * SECOND),
    },
    scout: {
      model: 'qwen-plus',
      stateStartedAt: ago(4 * HOUR),
      lastActivityAt: ago(15 * MINUTE),
    },
  };
}

function baseRow(seed: SeedWorkerRef): WorkerRow {
  return {
    name: seed.name,
    phase: 'Running',
    state: 'Running',
    containerManaged: true,
    model: 'qwen3-max',
    runtime: seed.runtime,
    image: defaultImage(seed.runtime),
    containerState: 'running',
    matrixUserID: seed.matrixUserID,
    roomID: seed.roomID,
    message: '',
    team: seed.team,
    role: seed.role,
    skills: [],
    agents: '',
    mcpServers: [],
    version: DEFAULT_IMAGE_TAG,
    agentStatus: 'idle',
    runningTaskCount: 0,
    env: {},
    envEditable: true,
  };
}

/** 旧 Controller 的行：没有 vNext 字段、没有 env、容器不受管。 */
function legacyRow(): WorkerRow {
  return {
    name: 'legacy-bot',
    phase: 'Stopped',
    state: 'Stopped',
    containerManaged: false,
    model: 'qwen-plus',
    runtime: 'copaw',
    image: 'agentteams/copaw-worker:1.2.0',
    containerState: '',
    matrixUserID: mxid('legacy-bot'),
    roomID: '',
    message: '',
    team: '',
    role: '',
    skills: [],
    agents: '',
    mcpServers: [],
    version: '1.2.0',
    envEditable: false,
  };
}

export function seedWorkerRows(bootMs: number): Record<string, WorkerRow> {
  const extra = overrides(bootMs);
  const out: Record<string, WorkerRow> = {};
  for (const seed of [...SEED_DIRECTORY.workers, ...EXTRA_REFS]) {
    out[seed.name] = { ...baseRow(seed), ...extra[seed.name] };
  }
  for (const item of STANDALONE) {
    if (item.name === 'legacy-bot') {
      out[item.name] = legacyRow();
      continue;
    }
    const row = baseRow({
      name: item.name,
      runtime: item.runtime,
      team: '',
      // 目录类型只有两种角色；未入队的行在下面改成空串。
      role: 'worker',
      matrixUserID: mxid(item.name),
      roomID: '',
    });
    out[item.name] = { ...row, role: '', ...extra[item.name] };
  }
  // 没给 agentStatus 的 Pending 行不带任务态字段（还没有心跳）。
  const pending = out.newbie;
  if (pending) {
    Reflect.deleteProperty(pending, 'agentStatus');
    Reflect.deleteProperty(pending, 'runningTaskCount');
  }
  return out;
}

export function seedSouls(): Record<string, string> {
  return {
    'alpha-lead':
      '# LEAD SOUL (seed)\n你是 alpha 的负责人，负责拆解任务并验收。',
    coder: '',
    reviewer: '# REVIEW SOUL\n负责评审与告警规则。',
    tester: '',
    'beta-lead': '# LEAD SOUL\nbeta 负责人。',
    'gamma-lead': '',
    deployer: '',
    'delta-lead': '',
    'night-owl': '# OPS SOUL\n负责巡检与告警。',
    'legacy-bot': '',
    newbie: '',
    scout: '',
  };
}

export function seedSoulBackups(
  bootMs: number,
): Record<string, { at: string; soul: string }> {
  return {
    'alpha-lead': {
      soul: 'old soul',
      at: new Date(bootMs - DAY).toISOString(),
    },
  };
}
