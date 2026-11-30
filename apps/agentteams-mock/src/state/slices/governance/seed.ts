import type { SeedEnv } from '../../seed-env';
import type {
  AuditEventRecord,
  ControllerAuditEvent,
  DiagnosticsState,
  GovernanceSlice,
  LogLine,
  ObservabilityConfig,
  ReplayBundle,
  SpeechState,
  TraceObservation,
  TraceRecord,
} from './types';

import { roomId } from '../../seed/directory';
import { loadMatrixFixture } from '../../seed/matrix-fixture';
import { auditForRoom } from './audit';
import { exportFileContent, exportFileKey } from './matrix-export';

/**
 * 盘点 04 §4.9–§4.11 的时间写死在 2026-11 下旬。种子时间要相对 `bootMs`，
 * 所以把盘点里的「现在」（2026-11-30T02:00:00Z）对齐到启动时刻，先后次序与间隔不变。
 */
const INVENTORY_NOW = Date.parse('2026-11-30T02:00:00.000Z');

/** HITL 审计与种子回放包所在的房间（Matrix 夹具里带两条种子确认）。 */
export const SEED_REPLAY_ROOM = roomId('alpha-lead-dm');
export const SEED_REPLAY_ID = '9f2c4a7e1b3d5f60718293a4b5c6d7e8';

interface SeedClock {
  /** 启动时刻之前 `seconds` 秒。 */
  ago(seconds: number): number;
  /** 盘点里的 ISO 时间 → 平移后的 ISO。 */
  iso(inventoryIso: string): string;
}

function clockOf(env: SeedEnv): SeedClock {
  return {
    ago: (seconds) => env.bootMs - Math.round(seconds * 1000),
    iso: (inventoryIso) =>
      new Date(
        env.bootMs - (INVENTORY_NOW - Date.parse(inventoryIso)),
      ).toISOString(),
  };
}

function hitlDetails(fields: Record<string, number | string>): string {
  return JSON.stringify(fields);
}

/**
 * 本地审计 12 条（旧 → 新）。来源：`0000` 模拟经 #62 写入；`0001` #68 显式写入；
 * `0002` / `0003` / `0008` / `0009` 代理自动审计；`0004`–`0007`、`0010` 由 #60 写入；
 * `0011` 权限拒绝。可见范围：admin 12 条，operator（L2）只见自己的 2 条，viewer（L1）403。
 */
function seedAudit(env: SeedEnv, clock: SeedClock): AuditEventRecord[] {
  const suffix = env.options.confirmationSuffix;
  const answered = `conf-seed-answered${suffix}`;
  const pending = `conf-seed-pending${suffix}`;
  const admin = { actor: 'admin', actor_level: 3 };
  const operator = { actor: 'operator', actor_level: 2 };
  const rows: Omit<AuditEventRecord, 'id'>[] = [
    {
      timestamp: clock.ago(864_000),
      ...admin,
      entity_type: 'manager',
      entity_name: 'default',
      action: 'restart.failed',
      details: 'manager 重启失败：容器退出码 137',
      severity: 'error',
    },
    {
      timestamp: clock.ago(428_400),
      ...admin,
      entity_type: 'system',
      entity_name: 'observability',
      action: 'observability.configure',
      details: 'Controller 可观测配置已保存',
      severity: 'info',
    },
    {
      timestamp: clock.ago(331_200),
      ...admin,
      entity_type: 'worker',
      entity_name: 'tester',
      action: 'wake',
      details: 'POST /api/v1/workers/tester/wake → upstream 502',
      severity: 'warning',
    },
    {
      timestamp: clock.ago(259_200),
      ...admin,
      entity_type: 'system',
      entity_name: '/api/v1/projects/scifi-drama-20260825/pause',
      action: 'create',
      details:
        'POST /api/v1/projects/scifi-drama-20260825/pause → upstream 200',
      severity: 'info',
    },
    {
      timestamp: clock.ago(66_600),
      ...admin,
      entity_type: 'system',
      entity_name: 'conf-seed-drop-index-01',
      action: 'hitl.request',
      details: hitlDetails({
        confirmation_id: 'conf-seed-drop-index-01',
        room_id: SEED_REPLAY_ROOM,
        tool_name: 'drop_index',
        question: '是否删除 orders 表的旧索引？',
      }),
      severity: 'info',
    },
    {
      timestamp: clock.ago(64_800),
      ...admin,
      entity_type: 'system',
      entity_name: 'conf-seed-drop-index-01',
      action: 'hitl.expire',
      details: hitlDetails({
        confirmation_id: 'conf-seed-drop-index-01',
        room_id: SEED_REPLAY_ROOM,
        tool_name: 'drop_index',
      }),
      severity: 'warning',
    },
    {
      timestamp: clock.ago(5000),
      ...admin,
      entity_type: 'system',
      entity_name: answered,
      action: 'hitl.request',
      details: hitlDetails({
        confirmation_id: answered,
        room_id: SEED_REPLAY_ROOM,
        tool_name: 'ask_human',
        question: '发布策略选哪种？',
      }),
      severity: 'info',
    },
    {
      timestamp: clock.ago(4900),
      ...admin,
      entity_type: 'system',
      entity_name: answered,
      action: 'hitl.answer',
      details: hitlDetails({
        confirmation_id: answered,
        room_id: SEED_REPLAY_ROOM,
        tool_name: 'ask_human',
        answer: '蓝绿发布',
        elapsed_ms: 100_000,
      }),
      severity: 'info',
    },
    {
      timestamp: clock.ago(2408.42),
      ...operator,
      entity_type: 'worker',
      entity_name: 'coder',
      action: 'sleep',
      details: 'POST /api/v1/workers/coder/sleep → upstream 200',
      severity: 'info',
    },
    {
      timestamp: clock.ago(2400),
      ...operator,
      entity_type: 'worker',
      entity_name: 'coder',
      action: 'wake',
      details: 'POST /api/v1/workers/coder/wake → upstream 200',
      severity: 'info',
    },
    {
      timestamp: clock.ago(900),
      ...admin,
      entity_type: 'system',
      entity_name: pending,
      action: 'hitl.request',
      details: hitlDetails({
        confirmation_id: pending,
        room_id: SEED_REPLAY_ROOM,
        tool_name: 'ask_human',
        question: '灰度比例选多少？',
      }),
      severity: 'info',
    },
    {
      timestamp: clock.ago(540),
      actor: 'viewer',
      actor_level: 1,
      entity_type: 'system',
      entity_name: 'github-mcp',
      action: 'rbac.deny.create',
      details: '权限等级 1 不允许 "create" mcp 操作',
      severity: 'warning',
    },
  ];
  return rows.map((row, index) => ({
    id: `audit-seed-${String(index).padStart(4, '0')}`,
    ...row,
  }));
}

/** Controller 审计（#61 切到 `controller: 'ok'` 时返回；新 → 旧）。 */
function seedControllerAudit(clock: SeedClock): ControllerAuditEvent[] {
  return [
    {
      ts: clock.iso('2026-11-28T09:40:00.000Z'),
      kind: 'capability',
      actor: 'admin',
      target: 'operator',
      targetTeam: 'alpha',
      action: 'grant',
      capability: 'worker.manage',
      before: [],
      after: ['coder'],
    },
    {
      ts: clock.iso('2026-11-27T02:00:00.000Z'),
      kind: 'approval_level',
      actor: 'admin',
      target: 'viewer',
      targetTeam: 'alpha',
      action: 'set',
      before: ['2'],
      after: ['1'],
    },
    {
      ts: clock.iso('2026-11-26T06:00:00.000Z'),
      kind: 'channel',
      actor: 'admin',
      target: 'beta-lead',
      targetTeam: 'beta',
      action: 'update',
      detail: 'channel credential rotated: feishu',
    },
    {
      ts: clock.iso('2026-11-25T03:00:00.000Z'),
      kind: 'source',
      actor: 'admin',
      action: 'add',
      detail: 'external source added: nacos',
    },
  ];
}

/**
 * 种子回放包：对夹具房间 `!alpha-lead-dm` 做一次与 #63 相同的导出
 * （仅 `m.room.message`、脱敏），审计取该房间的全部本地记录（新 → 旧）。
 */
function seedReplay(
  env: SeedEnv,
  clock: SeedClock,
  audit: AuditEventRecord[],
): ReplayBundle[] {
  const room = loadMatrixFixture().rooms.find(
    (item) => item.room_id === SEED_REPLAY_ROOM,
  );
  if (!room) return [];
  const events = room.events
    .filter((event) => (event.type ?? 'm.room.message') === 'm.room.message')
    .map((event) => ({
      event_id: event.id,
      type: 'm.room.message',
      sender: event.sender,
      origin_server_ts: env.bootMs - event.ago_s * 1000,
      content: event.content,
    }))
    .toSorted((a, b) => a.origin_server_ts - b.origin_server_ts);
  return [
    {
      replayId: SEED_REPLAY_ID,
      createdAt: new Date(clock.ago(600)).toISOString(),
      room: SEED_REPLAY_ROOM,
      exportedBy: 'admin',
      messages: events.length,
      files: {
        [exportFileKey(room.name ?? '', room.room_id)]: exportFileContent(
          events,
          true,
        ),
      },
      auditEvents: auditForRoom(audit.toReversed(), SEED_REPLAY_ROOM),
    },
  ];
}

export function defaultObservabilityConfig(): ObservabilityConfig {
  return {
    backend: 'langfuse',
    agentloop: { region: '', workspace: '', project: '', logstore: '' },
    enabled: true,
    captureContent: false,
    mode: 'collector',
    langfuseUrl: 'http://langfuse.internal:3000',
    publicUrl: 'https://langfuse.example.com',
    projectId: 'p-1',
    publicKey: 'pk-lf-1234',
    collectorEndpoint: 'http://otel-collector.internal:4318',
    revision: '7',
    secretKey: 'sk-lf-seed-secret',
    collectorHeaders: '',
  };
}

interface SeedObservation extends Omit<
  TraceObservation,
  'endTime' | 'startTime'
> {
  endOffsetMs: number;
  startOffsetMs: number;
}

interface SeedTrace extends Omit<TraceRecord, 'observations' | 'timestamp'> {
  ageMinutes: number;
  observations: SeedObservation[];
}

const SEED_TRACES: SeedTrace[] = [
  {
    id: 'tr-0001',
    name: 'worker-turn',
    ageMinutes: 40,
    userId: 'coder',
    sessionId: 'sess-login-01',
    tags: ['agentteams', 'worker-turn', 'team:alpha'],
    metadata: {
      'agentteams.task.id': 't2',
      'agentteams.project.id': 'proj-login',
      'agentteams.upstream.trace_id': '4bf92f3577b34da6a3ce929d0e0e4736',
    },
    latency: 12.4,
    totalCost: 0.0183,
    observations: [
      {
        id: 'ob-1-1',
        parentObservationId: null,
        name: 'turn',
        type: 'SPAN',
        startOffsetMs: 0,
        endOffsetMs: 12_400,
        level: 'DEFAULT',
      },
      {
        id: 'ob-1-2',
        parentObservationId: 'ob-1-1',
        name: 'chat glm-5.2',
        type: 'GENERATION',
        startOffsetMs: 200,
        endOffsetMs: 5000,
        level: 'DEFAULT',
        model: 'glm-5.2',
        usage: { input: 1820, output: 412, total: 2232 },
        calculatedTotalCost: 0.0183,
        costDetails: { input: 0.0091, output: 0.0092, total: 0.0183 },
        input: [{ role: 'user', content: '实现 /login 限流' }],
        output: { role: 'assistant', content: '先读取现有鉴权代码。' },
      },
      {
        id: 'ob-1-3',
        parentObservationId: 'ob-1-1',
        name: 'read_file',
        type: 'TOOL',
        startOffsetMs: 5100,
        endOffsetMs: 5400,
        level: 'DEFAULT',
        input: { path: 'src/auth/login.ts' },
        output: 'export async function login() { /* … */ }',
      },
    ],
  },
  {
    id: 'tr-0002',
    name: 'worker-turn',
    ageMinutes: 35,
    userId: 'coder',
    sessionId: 'sess-login-01',
    tags: ['agentteams', 'worker-turn', 'team:alpha'],
    metadata: {
      'agentteams.task.id': 't2',
      'agentteams.project.id': 'proj-login',
    },
    latency: 3.05,
    totalCost: null,
    observations: [
      {
        id: 'ob-2-1',
        parentObservationId: null,
        name: 'turn',
        type: 'SPAN',
        startOffsetMs: 0,
        endOffsetMs: 3050,
        level: 'DEFAULT',
      },
      {
        id: 'ob-2-2',
        parentObservationId: 'ob-2-1',
        name: 'chat glm-5.2',
        type: 'GENERATION',
        startOffsetMs: 100,
        endOffsetMs: 1900,
        level: 'DEFAULT',
        model: 'glm-5.2',
        usage: { input: 2400, output: 96, total: 2496 },
        calculatedTotalCost: null,
      },
      {
        id: 'ob-2-3',
        parentObservationId: 'ob-2-1',
        name: 'deploy_preview',
        type: 'SPAN',
        startOffsetMs: 2000,
        endOffsetMs: 2300,
        level: 'DEFAULT',
        metadata: { 'gen_ai.operation.name': 'execute_tool' },
        input: { env: 'staging' },
      },
      {
        id: 'ob-2-4',
        parentObservationId: 'ob-2-3',
        name: 'http POST /deploy',
        type: 'SPAN',
        startOffsetMs: 2050,
        endOffsetMs: 2300,
        level: 'ERROR',
        statusMessage: 'upstream 502',
        metadata: { 'http.response.status_code': 502 },
      },
    ],
  },
  {
    id: 'tr-0003',
    name: 'worker-turn',
    ageMinutes: 300,
    userId: 'tester',
    sessionId: 'sess-qa-01',
    tags: ['agentteams', 'worker-turn', 'team:alpha'],
    metadata: {
      'agentteams.task.id': 't9',
      'agentteams.project.id': 'proj-login',
    },
    latency: 0.82,
    totalCost: 0.0021,
    observations: [
      {
        id: 'ob-3-1',
        parentObservationId: null,
        name: 'chat qwen-max',
        type: 'GENERATION',
        startOffsetMs: 0,
        endOffsetMs: 820,
        level: 'DEFAULT',
        model: 'qwen-max',
        usage: { input: 310, output: 44, total: 354 },
        calculatedTotalCost: 0.0021,
        costDetails: { input: 0.0015, output: 0.0006, total: 0.0021 },
      },
    ],
  },
  {
    id: 'tr-0004',
    name: null,
    ageMinutes: 2880,
    userId: 'beta-lead',
    sessionId: null,
    tags: ['agentteams', 'team:beta'],
    metadata: {},
    latency: null,
    totalCost: null,
    observations: [],
  },
];

function seedTraces(env: SeedEnv): TraceRecord[] {
  return SEED_TRACES.map((seed) => {
    const { ageMinutes, observations, ...rest } = seed;
    const start = env.bootMs - ageMinutes * 60_000;
    return {
      ...rest,
      timestamp: new Date(start).toISOString(),
      observations: observations.map((observation) => {
        const { endOffsetMs, startOffsetMs, ...fields } = observation;
        return {
          ...fields,
          startTime: new Date(start + startOffsetMs).toISOString(),
          endTime: new Date(start + endOffsetMs).toISOString(),
        };
      }),
    };
  });
}

export const LOG_COMPONENTS = [
  'controller',
  'manager',
  'matrix',
  'minio',
  'higress',
] as const;

function seedLogs(clock: SeedClock): Record<string, LogLine[]> {
  const line = (
    inventoryIso: string,
    level: string,
    component: string,
    message: string,
  ): LogLine => ({
    timestamp: clock.iso(inventoryIso),
    level,
    component,
    message,
  });
  return {
    controller: [
      line(
        '2026-11-30T01:00:00.123Z',
        'info',
        'controller',
        'reconcile worker coder: ready',
      ),
      line(
        '2026-11-30T01:00:02.456Z',
        'error',
        'controller',
        'failed to list projects: minio timeout',
      ),
      line(
        '2026-11-30T01:00:05.000Z',
        'info',
        'controller',
        'project proj-login: task t2 in_progress',
      ),
    ],
    manager: [
      line(
        '2026-11-30T01:10:00.000Z',
        'info',
        'manager',
        'dispatch t6 -> coder',
      ),
    ],
    matrix: [
      line(
        '2026-11-30T01:12:00.000Z',
        'info',
        'matrix',
        `PUT /_matrix/client/v3/rooms/${roomId('ops')}/send 200`,
      ),
    ],
    minio: [
      line(
        '2026-11-30T01:15:00.000Z',
        'info',
        'minio',
        'PutObject agentteams-fs/shared/README.md 200',
      ),
    ],
    higress: [
      line(
        '2026-11-30T01:20:00.000Z',
        'info',
        'higress',
        'POST /v1/chat/completions 200 route=default-ai-route',
      ),
      line(
        '2026-11-30T01:20:03.000Z',
        'error',
        'higress',
        'upstream connect error: flaky-search',
      ),
    ],
  };
}

const DIAGNOSIS_ANSWER = [
  '## 🩺 诊断结论',
  '',
  '严重程度：🟠 严重',
  '',
  'Controller 访问对象存储超时，导致项目列表间歇性不可用。',
  '',
  '## 📋 诊断概要',
  '',
  '- 01:00:02 起出现 `minio timeout`',
  '',
  '## 🕐 关键事件时间线',
  '',
  '| 时间 | 事件 |',
  '|---|---|',
  '| 01:00:02 | failed to list projects |',
  '',
  '## 🔍 根因分析',
  '',
  'MinIO 响应慢。',
  '',
  '## 🛠️ 修复建议',
  '',
  '1. 检查 MinIO 磁盘与网络。',
  '',
  '## 🛡️ 预防措施',
  '',
  '- 为对象存储加监控告警。',
  '',
  '## ❓ 需要补充的信息',
  '',
  '- MinIO 节点的磁盘使用率。',
  '',
].join('\n');

function seedDiagnostics(clock: SeedClock, empty: boolean): DiagnosticsState {
  return {
    answer: DIAGNOSIS_ANSWER,
    chunkIntervalMs: 20,
    containers: empty
      ? []
      : ['agentteams-controller', 'agentteams-manager', 'coder'],
    containerLog: empty
      ? ''
      : [
          `${clock.iso('2026-11-30T01:00:00.123Z')} reconcile worker coder: ready`,
          `${clock.iso('2026-11-30T01:00:02.456Z')} failed to list projects: minio timeout`,
          '',
        ].join('\n'),
    defaultModel: 'glm-5.2',
    llmConfigured: true,
    summary: empty
      ? { fileCount: 0, totalBytes: 0 }
      : { fileCount: 7, totalBytes: 48_213 },
  };
}

function seedSpeech(): SpeechState {
  return {
    apiKey: '',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    failure: null,
    fixedTranscript: '帮我看一下登录任务的进度',
    model: 'qwen3-asr-flash',
  };
}

export function seedGovernanceSlice(env: SeedEnv): GovernanceSlice {
  const clock = clockOf(env);
  const empty = env.options.seed === 'empty';
  const audit = empty ? [] : seedAudit(env, clock);
  const logs: Record<string, LogLine[]> = empty
    ? Object.fromEntries(LOG_COMPONENTS.map((name) => [name, []]))
    : seedLogs(clock);
  return {
    audit: {
      counter: 0,
      controller: 'unsupported',
      controllerEvents: empty ? [] : seedControllerAudit(clock),
      events: audit,
    },
    diagnostics: seedDiagnostics(clock, empty),
    logs,
    observability: {
      applied: {},
      config: defaultObservabilityConfig(),
      offlineWorkers: [],
      projectName: 'agentteams-prod',
    },
    replay: {
      bundles: empty ? [] : seedReplay(env, clock, audit),
      counter: 0,
    },
    speech: seedSpeech(),
    traces: empty ? [] : seedTraces(env),
  };
}
