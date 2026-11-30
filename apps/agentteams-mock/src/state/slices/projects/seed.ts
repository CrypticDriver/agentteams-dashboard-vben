import type { SeedEnv } from '../../seed-env';
import type {
  ArtifactRecord,
  AttentionItem,
  CodingRunRecord,
  MetaRecord,
  ProjectRecord,
  ProjectsConfig,
  ProjectsSlice,
  ProjectTask,
  SignalEvent,
  SnapshotRecord,
  SpawnMessages,
  TaskMetaRecord,
  TaskTransition,
  WorkerSpawns,
} from './types';

import { roomId, SEED_DIRECTORY } from '../../seed/directory';

/**
 * 盘点 04 §4.7 / §4.8 的时间写死在 2026-11 下旬。种子时间要相对 `bootMs`，
 * 所以把盘点里的「现在」（2026-11-30T02:00:00Z）对齐到启动时刻，先后次序与间隔不变。
 * 嵌在 id / 文件名里的时间（`quick-20261115-080000`、`run-20261128-094000.log`）不动。
 */
const INVENTORY_NOW = Date.parse('2026-11-30T02:00:00.000Z');

/** 盘点里的名字 → 种子目录里的名字（04 §4.1 的换名约定）。 */
const TEAM_ALPHA = 'alpha';
const TEAM_BETA = 'beta';
const LEAD = 'alpha-lead';
const CODER = 'coder';
const QA = 'tester';
const WRITER = 'beta-lead';

const WORKFLOW_REF = SEED_DIRECTORY.workflows[0];
/** 项目 A：与 Matrix 夹具交叉引用的那个项目（id / 标题 / 团队 / 房间逐字取自种子目录）。 */
export const PROJECT_A = WORKFLOW_REF?.project_id ?? 'proj-login';
const PROJECT_A_TITLE = WORKFLOW_REF?.title ?? '登录页重构';
const PROJECT_A_ROOM = WORKFLOW_REF?.source_room_id ?? roomId('proj-login');
export const PROJECT_B = 'scifi-drama-20260825';
export const PROJECT_C = 'quick-20261115-080000';
export const PROJECT_D = 'proj-20261129-090000';

type Shift = (inventoryIso: string) => string;

/** 毫秒为 0 时输出 `…:00Z`（与 Controller 的 RFC3339 写法一致）。 */
export function isoSeconds(ms: number): string {
  return new Date(ms).toISOString().replace('.000Z', 'Z');
}

function shiftOf(env: SeedEnv): Shift {
  return (inventoryIso) =>
    isoSeconds(env.bootMs - (INVENTORY_NOW - Date.parse(inventoryIso)));
}

/** 一行流转：`[时间, from, to, action, actor, note?]`，`seq` 按任务从 1 起编。 */
type Step = [string, string, string, string, string, string?];

function history(shift: Shift, steps: Step[]): TaskTransition[] {
  return steps.map(([ts, from, to, action, actor, note], index) => ({
    ts: shift(ts),
    from,
    to,
    action,
    actor,
    ...(note === undefined ? {} : { note }),
    seq: index + 1,
  }));
}

const CREATED: Step = [
  '2026-11-20T02:00:00Z',
  '',
  'planned',
  'create',
  'manager',
];
const ASSIGNED: Step = [
  '2026-11-20T06:35:00Z',
  'planned',
  'assigned',
  'assign',
  'manager',
];

function tasksOfA(shift: Shift): ProjectTask[] {
  return [
    {
      task_id: 't1',
      title: '需求梳理',
      status: 'completed',
      assigned_to: LEAD,
      depends_on: [],
      summary: '需求文档已确认',
      result_status: 'SUCCESS',
      spec_path: 'spec.md',
      result_path: 'result.md',
      deliverables: ['docs/report.md', 'img/pic.png', 'data.json'],
      history: history(shift, [
        CREATED,
        ['2026-11-20T02:05:00Z', 'planned', 'assigned', 'assign', 'manager'],
        ['2026-11-20T02:10:00Z', 'assigned', 'in_progress', 'start', LEAD],
        ['2026-11-20T06:00:00Z', 'in_progress', 'submitted', 'submit', LEAD],
        [
          '2026-11-20T06:30:00Z',
          'submitted',
          'completed',
          'complete',
          'manager',
          '验收通过',
        ],
      ]),
    },
    {
      task_id: 't2',
      title: '实现登录',
      status: 'in_progress',
      assigned_to: CODER,
      depends_on: ['t1'],
      summary: '登录接口返工中：补限流',
      spec_path: 'spec.md',
      deliverables: [],
      history: history(shift, [
        CREATED,
        ASSIGNED,
        ['2026-11-20T06:40:00Z', 'assigned', 'in_progress', 'start', CODER],
        ['2026-11-26T10:00:00Z', 'in_progress', 'submitted', 'submit', CODER],
        [
          '2026-11-27T02:00:00Z',
          'submitted',
          'revision',
          'request_revision',
          'manager',
          '登录失败未做限流',
        ],
        ['2026-11-28T09:30:00Z', 'revision', 'assigned', 'assign', 'manager'],
        ['2026-11-28T09:40:00Z', 'assigned', 'in_progress', 'start', CODER],
      ]),
    },
    {
      task_id: 't3',
      title: '接口文档',
      status: 'submitted',
      assigned_to: LEAD,
      depends_on: ['t1'],
      summary: '接口文档初稿已提交，待验收',
      deliverables: ['docs/api.md', 'scripts/gen_openapi.py'],
      history: history(shift, [
        CREATED,
        ASSIGNED,
        ['2026-11-22T01:00:00Z', 'assigned', 'in_progress', 'start', LEAD],
        ['2026-11-27T08:00:00Z', 'in_progress', 'submitted', 'submit', LEAD],
      ]),
    },
    {
      task_id: 't4',
      title: '安全审查',
      status: 'revision',
      assigned_to: QA,
      depends_on: ['t1'],
      summary: '审查报告被退回',
      result_status: 'REVISION_NEEDED',
      result_path: 'review.md',
      deliverables: ['security/方案.pdf'],
      history: history(shift, [
        CREATED,
        ASSIGNED,
        ['2026-11-22T01:00:00Z', 'assigned', 'in_progress', 'start', QA],
        ['2026-11-26T06:30:00Z', 'in_progress', 'submitted', 'submit', QA],
        [
          '2026-11-26T07:00:00Z',
          'submitted',
          'revision',
          'request_revision',
          'manager',
          '缺少越权访问用例',
        ],
      ]),
    },
    {
      task_id: 't5',
      title: '压测',
      status: 'blocked',
      assigned_to: QA,
      depends_on: ['t1'],
      summary: '压测环境配额不足',
      result_status: 'BLOCKED',
      deliverables: [],
      history: history(shift, [
        CREATED,
        ASSIGNED,
        ['2026-11-23T02:00:00Z', 'assigned', 'in_progress', 'start', QA],
        [
          '2026-11-25T03:10:00Z',
          'in_progress',
          'blocked',
          'block',
          QA,
          '压测环境配额不足',
        ],
      ]),
    },
    {
      task_id: 't6',
      title: '部署预发环境',
      status: 'assigned',
      assigned_to: CODER,
      depends_on: ['t1'],
      deliverables: [],
      history: history(shift, [
        CREATED,
        ['2026-11-28T09:30:00Z', 'planned', 'assigned', 'assign', 'manager'],
      ]),
    },
    {
      task_id: 't7',
      title: '生成报告',
      status: 'planned',
      depends_on: ['t2', 't3', 't4', 't5', 't6'],
      deliverables: [],
      history: history(shift, [CREATED]),
    },
    {
      task_id: 't8',
      title: '旧版迁移脚本',
      status: 'cancelled',
      assigned_to: CODER,
      depends_on: ['t1'],
      cancel_reason: '方案变更，不再需要',
      deliverables: [],
      history: history(shift, [
        CREATED,
        ASSIGNED,
        [
          '2026-11-24T02:00:00Z',
          'assigned',
          'cancelled',
          'cancel',
          'admin',
          '方案变更，不再需要',
        ],
      ]),
    },
    {
      task_id: 't9',
      title: '回归测试',
      status: 'failed',
      assigned_to: QA,
      depends_on: ['t1'],
      summary: '回归用例 3/20 失败',
      deliverables: [],
      history: history(shift, [
        CREATED,
        ASSIGNED,
        ['2026-11-27T03:00:00Z', 'assigned', 'in_progress', 'start', QA],
        [
          '2026-11-27T09:00:00Z',
          'in_progress',
          'failed',
          'fail',
          QA,
          '回归用例 3/20 失败',
        ],
      ]),
    },
    {
      task_id: 't-shared',
      title: '更新术语表',
      status: 'planned',
      depends_on: [],
      deliverables: [],
      history: history(shift, [
        ['2026-11-28T09:30:00Z', '', 'planned', 'create', 'manager'],
      ]),
    },
  ];
}

function seedProjectRecords(shift: Shift): ProjectRecord[] {
  return [
    {
      project_id: PROJECT_A,
      title: PROJECT_A_TITLE,
      status: 'active',
      plan_type: 'dag',
      team_id: WORKFLOW_REF?.team_id ?? TEAM_ALPHA,
      mode: 'project',
      created_at: shift('2026-08-20T12:16:57Z'),
      updated_at: shift('2026-11-28T09:40:00Z'),
      updated_by: 'manager',
      requester: 'admin',
      source_room_id: PROJECT_A_ROOM,
      tasks: tasksOfA(shift),
    },
    {
      project_id: PROJECT_B,
      title: '科幻短剧剧情创作',
      status: 'paused',
      pause_reason: '等待制片人确认第 3 集大纲',
      plan_type: 'loop',
      team_id: TEAM_BETA,
      mode: 'project',
      created_at: shift('2026-08-25T03:00:00Z'),
      updated_at: shift('2026-11-27T02:00:00Z'),
      updated_by: 'admin',
      requester: 'admin',
      loop: {
        goal: '每轮产出一集 3 分钟短剧剧本，直到 12 集完成',
        stop_condition: '12 集全部通过制片人审核',
        iteration_template: '写大纲 → 写分镜 → 审核',
        current_iteration: 3,
        max_iterations: 12,
        status: 'paused',
        pause_sources: ['user'],
        history: [],
      },
      tasks: [
        {
          task_id: 's1',
          title: '第 3 集大纲',
          status: 'completed',
          assigned_to: WRITER,
          depends_on: [],
          summary: '大纲已提交',
          result_status: 'SUCCESS',
          result_path: 'result.md',
          deliverables: ['scripts/ep03-outline.md'],
          history: history(shift, [
            ['2026-11-26T01:00:00Z', '', 'planned', 'create', 'manager'],
            ['2026-11-26T01:05:00Z', 'planned', 'in_progress', 'start', WRITER],
            [
              '2026-11-26T09:00:00Z',
              'in_progress',
              'completed',
              'complete',
              'manager',
            ],
          ]),
        },
        {
          task_id: 's2',
          title: '第 3 集分镜',
          status: 'in_progress',
          assigned_to: WRITER,
          depends_on: ['s1'],
          deliverables: [],
          history: history(shift, [
            ['2026-11-26T01:00:00Z', '', 'planned', 'create', 'manager'],
            ['2026-11-26T09:10:00Z', 'planned', 'in_progress', 'start', WRITER],
          ]),
        },
        {
          task_id: 't-shared',
          title: '更新术语表',
          status: 'planned',
          depends_on: ['s2'],
          deliverables: [],
          history: history(shift, [
            ['2026-11-26T01:00:00Z', '', 'planned', 'create', 'manager'],
          ]),
        },
      ],
    },
    {
      project_id: PROJECT_C,
      title: '本周周报摘要',
      status: 'completed',
      plan_type: 'dag',
      team_id: TEAM_ALPHA,
      mode: 'quick',
      created_at: shift('2026-11-15T08:00:00Z'),
      updated_at: shift('2026-11-15T08:20:00Z'),
      updated_by: 'manager',
      requester: 'operator',
      tasks: [
        {
          task_id: 'q1',
          title: '汇总周报',
          status: 'completed',
          assigned_to: LEAD,
          depends_on: [],
          summary: '周报已生成，2 条数据缺失已标注',
          result_status: 'SUCCESS_WITH_NOTES',
          result_path: 'result.md',
          deliverables: ['out/archive.bin', 'summary.csv'],
          history: history(shift, [
            ['2026-11-15T08:00:00Z', '', 'assigned', 'create', 'manager'],
            ['2026-11-15T08:01:00Z', 'assigned', 'in_progress', 'start', LEAD],
            [
              '2026-11-15T08:20:00Z',
              'in_progress',
              'completed',
              'complete',
              'manager',
            ],
          ]),
        },
      ],
    },
    {
      project_id: PROJECT_D,
      title: '新官网改版',
      status: 'planning',
      plan_type: 'dag',
      team_id: TEAM_ALPHA,
      mode: 'project',
      created_at: shift('2026-11-29T09:00:00Z'),
      updated_at: shift('2026-11-29T09:00:00Z'),
      updated_by: 'manager',
      requester: 'admin',
      tasks: [],
    },
  ];
}

const MARKDOWN = 'text/markdown; charset=utf-8';

function seedArtifacts(): ArtifactRecord[] {
  const a = (
    task: string,
    path: string,
    contentType: string,
    text: string,
  ): ArtifactRecord => ({
    project_id: PROJECT_A,
    task_id: task,
    path,
    contentType,
    text,
  });
  return [
    a(
      't1',
      'result.md',
      MARKDOWN,
      '# 需求梳理结果\n\n- 登录方式：账号密码 + 短信验证码\n- 交付物见 docs/report.md\n',
    ),
    a(
      't1',
      'spec.md',
      MARKDOWN,
      '# 任务说明\n\n梳理登录链路改造的需求边界。\n',
    ),
    a(
      't1',
      'docs/report.md',
      MARKDOWN,
      '# 调用报告\n\n| 接口 | 日调用量 |\n|---|---|\n| /login | 12000 |\n',
    ),
    {
      project_id: PROJECT_A,
      task_id: 't1',
      path: 'img/pic.png',
      contentType: 'image/png',
      base64:
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    },
    a(
      't1',
      'data.json',
      'application/json',
      '{"login":{"daily":12000,"p99_ms":180}}\n',
    ),
    a(
      't2',
      'spec.md',
      MARKDOWN,
      '# 任务说明\n\n实现 /login 接口并补单测；失败 5 次后限流。\n',
    ),
    a(
      't3',
      'docs/api.md',
      MARKDOWN,
      '# 接口文档\n\n## POST /login\n\n请求体：`{ username, password }`\n',
    ),
    a(
      't3',
      'scripts/gen_openapi.py',
      'text/x-python; charset=utf-8',
      'import json\n\nprint(json.dumps({"openapi": "3.0.0"}))\n',
    ),
    a(
      't4',
      'review.md',
      MARKDOWN,
      '# 安全审查结论\n\nREVISION_NEEDED：缺少越权访问用例。\n',
    ),
    {
      project_id: PROJECT_A,
      task_id: 't4',
      path: 'security/方案.pdf',
      contentType: 'application/pdf',
      base64: 'JVBERi0xLjQKAAECAw==',
    },
    {
      project_id: PROJECT_B,
      task_id: 's1',
      path: 'result.md',
      contentType: MARKDOWN,
      text: '# 第 3 集大纲\n\n飞船在柯伊伯带失联。\n',
    },
    {
      project_id: PROJECT_B,
      task_id: 's1',
      path: 'scripts/ep03-outline.md',
      contentType: MARKDOWN,
      text: '## 第一幕\n\n舰桥，警报响起。\n',
    },
    {
      project_id: PROJECT_C,
      task_id: 'q1',
      path: 'result.md',
      contentType: MARKDOWN,
      text: '# 周报摘要\n\n本周完成 7 项，延期 1 项。\n',
    },
    {
      project_id: PROJECT_C,
      task_id: 'q1',
      path: 'out/archive.bin',
      contentType: 'application/octet-stream',
      base64: 'AAECA/8AEAA=',
    },
    {
      project_id: PROJECT_C,
      task_id: 'q1',
      path: 'summary.csv',
      contentType: 'text/csv; charset=utf-8',
      text: '项目,完成,延期\n登录改造,7,1\n',
    },
  ];
}

/** 种子快照的时间戳：平移后的毫秒 + 6 个 0（19 位纳秒串）。 */
function snapshotTs(shift: Shift, inventoryIso: string): string {
  return `${Date.parse(shift(inventoryIso))}000000`;
}

function seedSnapshots(shift: Shift): Record<string, SnapshotRecord[]> {
  return {
    [PROJECT_A]: [
      {
        timestamp: snapshotTs(shift, '2026-11-28T09:30:00Z'),
        detail: {
          title: PROJECT_A_TITLE,
          status: 'active',
          updated_by: 'manager',
          updated_at: shift('2026-11-28T09:30:00Z'),
          tasks: [
            { task_id: 't1', title: '需求梳理', status: 'completed' },
            { task_id: 't2', title: '实现登录', status: 'assigned' },
          ],
        },
      },
      {
        timestamp: snapshotTs(shift, '2026-11-20T02:00:00Z'),
        detail: {
          title: PROJECT_A_TITLE,
          status: 'active',
          updated_by: 'manager',
          updated_at: shift('2026-11-20T02:00:00Z'),
          tasks: [{ task_id: 't1', title: '需求梳理', status: 'planned' }],
        },
      },
    ],
    [PROJECT_B]: [
      {
        timestamp: snapshotTs(shift, '2026-11-26T09:10:00Z'),
        detail: {
          title: '科幻短剧剧情创作',
          status: 'active',
          updated_by: 'manager',
          updated_at: shift('2026-11-26T09:10:00Z'),
          tasks: [],
        },
      },
    ],
  };
}

function seedSignals(shift: Shift): Record<string, SignalEvent[]> {
  return {
    [PROJECT_A]: [
      {
        event_id: 'sig-a-0003',
        task_id: 't5',
        event_type: 'SIG_ESCALATE',
        is_signal: true,
        source_event: { origin: 'teamharness', request_id: 'req-7f3a' },
        occurred_at: shift('2026-11-25T03:10:05Z'),
        payload: { reason: '压测环境配额不足' },
      },
      {
        event_id: 'sig-a-0002',
        task_id: '',
        event_type: 'SIG_RESUME',
        is_signal: false,
        source_event: { origin: 'controller' },
        occurred_at: shift('2026-11-22T08:00:00Z'),
        payload: { source: 'user' },
      },
      {
        event_id: 'sig-a-0001',
        task_id: '',
        event_type: 'SIG_PAUSE',
        is_signal: true,
        source_event: { origin: 'controller' },
        occurred_at: shift('2026-11-22T07:30:00Z'),
        payload: { source: 'user' },
      },
    ],
    [PROJECT_B]: [
      {
        event_id: 'sig-b-0001',
        task_id: '',
        loop_id: PROJECT_B,
        event_type: 'SIG_PAUSE',
        is_signal: true,
        source_event: { origin: 'controller' },
        iteration_index: 3,
        occurred_at: shift('2026-11-27T02:00:00Z'),
        payload: { source: 'user' },
      },
    ],
  };
}

function seedAttention(
  env: SeedEnv,
  shift: Shift,
): Record<string, AttentionItem[]> {
  return {
    [PROJECT_A]: [
      {
        task_id: 't2',
        task_title: '实现登录',
        task_status: 'in_progress',
        room_id: PROJECT_A_ROOM,
        kind: 'approval',
        question: '是否允许把登录服务部署到预发环境？',
        attempt: 2,
        requested_at: shift('2026-11-30T01:30:00Z'),
        resolved: false,
        event_id: '$att-evt-0001',
        options: [
          { id: 'approve', label: '允许' },
          { id: 'reject', label: '拒绝' },
        ],
        suggested: 'approve',
        // 固定在启动前 10 分钟：界面显示「超时」。
        expires_at: shift('2026-11-30T01:50:00Z'),
      },
      {
        task_id: 't4',
        task_title: '安全审查',
        task_status: 'revision',
        room_id: PROJECT_A_ROOM,
        kind: 'approval',
        question: '是否接受带 1 项已知风险上线？',
        attempt: 1,
        requested_at: shift('2026-11-30T01:55:00Z'),
        resolved: false,
        event_id: '$att-evt-0002',
        // 启动后 1440 分钟：保证始终有一条「未超时」。
        expires_at: isoSeconds(env.bootMs + 1440 * 60_000),
      },
      {
        task_id: 't5',
        task_title: '压测',
        task_status: 'blocked',
        kind: 'decision',
        question: '压测环境配额不足：等待扩容还是降低并发目标？',
        attempt: 0,
        requested_at: shift('2026-11-25T03:10:00Z'),
        resolved: false,
      },
      {
        task_id: 't1',
        task_title: '需求梳理',
        task_status: 'completed',
        kind: 'approval',
        question: '需求文档是否可以定稿？',
        attempt: 1,
        requested_at: shift('2026-11-20T05:50:00Z'),
        resolved: true,
      },
    ],
  };
}

function seedSpawns(shift: Shift): Record<string, WorkerSpawns[]> {
  return {
    [PROJECT_A]: [
      {
        worker: CODER,
        spawns: [
          {
            session_id: 'sub-root',
            name: '实现登录',
            status: 'running',
            updated_at: shift('2026-11-30T01:20:00Z'),
            created_at: shift('2026-11-28T09:40:00Z'),
            root_session_id: null,
            subagent_allowed_tools: ['read_file', 'write_file', 'run_tests'],
            subagent_skills: ['deploy-checklist'],
          },
          {
            session_id: 'sub-child',
            name: '补测试',
            status: 'done',
            updated_at: shift('2026-11-29T08:00:00Z'),
            created_at: shift('2026-11-29T07:30:00Z'),
            root_session_id: 'sub-root',
          },
        ],
      },
      {
        worker: QA,
        spawns: [
          {
            session_id: 'sub-qa',
            name: '巡检日志',
            status: 'idle',
            created_at: shift('2026-11-27T03:00:00Z'),
            root_session_id: null,
          },
        ],
      },
    ],
  };
}

function seedSpawnMessages(shift: Shift): Record<string, SpawnMessages> {
  return {
    'sub-root': {
      session_id: 'sub-root',
      task: '实现登录',
      has_more: false,
      messages: [
        {
          seq: 1,
          kind: 'message',
          role: 'user',
          content: '实现 /login 接口并补单测；失败 5 次后限流。',
          created_at: shift('2026-11-28T09:40:05Z'),
        },
        {
          seq: 2,
          kind: 'tool',
          role: 'assistant',
          name: 'read_file',
          tool_state: 'completed',
          headline: 'read_file src/auth/login.ts',
          created_at: shift('2026-11-28T09:40:20Z'),
        },
        {
          seq: 3,
          kind: 'message',
          role: 'assistant',
          content:
            '计划：\n1. 读取现有鉴权代码\n2. 新增限流中间件\n3. 接入 /login\n4. 补 6 条单测\n5. 跑全量测试\n6. 更新接口文档\n7. 提交结果',
          created_at: shift('2026-11-28T09:41:00Z'),
        },
      ],
    },
    'sub-child': {
      session_id: 'sub-child',
      task: '补测试',
      has_more: true,
      messages: [
        {
          seq: 51,
          kind: 'tool',
          role: 'assistant',
          name: 'run_tests',
          tool_state: 'completed',
          headline: 'run_tests auth/',
          created_at: shift('2026-11-29T07:58:00Z'),
        },
        {
          seq: 52,
          kind: 'message',
          role: 'assistant',
          content: '6 条单测全部通过。',
          created_at: shift('2026-11-29T08:00:00Z'),
        },
      ],
    },
    'sub-qa': {
      session_id: 'sub-qa',
      task: '巡检日志',
      has_more: false,
      messages: [],
    },
  };
}

function seedProjectMeta(): Record<string, MetaRecord> {
  return {
    [PROJECT_A]: {
      etag: `"m-${PROJECT_A}-3"`,
      raw: JSON.stringify({
        title: PROJECT_A_TITLE,
        status: 'active',
        plan_type: 'dag',
        owner: 'manager',
        labels: ['report'],
      }),
    },
    // 原文带缩进与结尾换行：验证「不重排」。
    [PROJECT_B]: {
      etag: `"m-${PROJECT_B}-1"`,
      raw: '{\n  "title": "科幻短剧剧情创作",\n  "plan_type": "loop",\n  "labels": []\n}\n',
    },
    [PROJECT_C]: { etag: `"m-${PROJECT_C}-1"`, raw: '{}' },
    // 原文为空串：编辑器应显示 `{}`。
    [PROJECT_D]: { etag: `"m-${PROJECT_D}-1"`, raw: '' },
  };
}

function seedTaskMeta(): TaskMetaRecord[] {
  return [
    {
      team: TEAM_ALPHA,
      task_id: 't2',
      etag: '"m-task-t2-1"',
      raw: '{"task_id":"t2","title":"实现登录","priority":"high","labels":["auth"]}',
    },
    {
      team: TEAM_ALPHA,
      task_id: 't-shared',
      etag: `"m-task-${TEAM_ALPHA}-t-shared-1"`,
      raw: `{"task_id":"t-shared","title":"更新术语表","scope":"${TEAM_ALPHA}"}`,
    },
    {
      team: TEAM_BETA,
      task_id: 't-shared',
      etag: `"m-task-${TEAM_BETA}-t-shared-1"`,
      raw: `{"task_id":"t-shared","title":"更新术语表","scope":"${TEAM_BETA}"}`,
    },
  ];
}

function seedCodingRuns(shift: Shift): CodingRunRecord[] {
  const base = {
    team: TEAM_ALPHA,
    cli: 'qwen',
    runner: 'coding-cli',
    timeoutSecs: 1800,
  };
  return [
    {
      ...base,
      task_id: 't2',
      run: 'run-20261128-094000.log',
      worker: CODER,
      status: 'ok',
      exit_code: 0,
      started_at: shift('2026-11-28T09:40:00Z'),
      ended_at: shift('2026-11-28T09:46:30Z'),
      promptFile: 'prompt.md',
      promptSummary: '实现 /login 限流并补单测',
      prompt: '请在 src/auth 下为 /login 增加失败 5 次后的限流，并补齐单测。\n',
      transcript:
        '$ qwen --task t2\n[plan] 读取 src/auth/login.ts\n[edit] src/auth/rate-limit.ts (+48)\n[test] 6 passed\n[done] exit 0\n',
    },
    {
      ...base,
      task_id: 't2',
      run: 'run-20261127-031500.log',
      worker: CODER,
      status: 'failed',
      exit_code: 1,
      started_at: shift('2026-11-27T03:15:00Z'),
      ended_at: shift('2026-11-27T03:17:12Z'),
      promptFile: 'prompt.md',
      promptSummary: '修复登录失败未限流的问题',
      prompt: '验收意见：登录失败未做限流。请修复。\n',
      transcript:
        '$ qwen --task t2\n[edit] src/auth/login.ts (+12 -3)\n[test] 5 passed, 1 failed\nFAIL auth/login.test.ts > locks after 5 failures\n[done] exit 1\n',
    },
    {
      ...base,
      task_id: 't4',
      run: 'run-20261126-060000.log',
      worker: QA,
      status: 'timeout',
      started_at: shift('2026-11-26T06:00:00Z'),
      ended_at: shift('2026-11-26T06:30:00Z'),
      reason: 'timeout after 1800s',
      promptAvailable: false,
      transcript:
        '$ qwen --task t4\n[scan] 正在扫描依赖漏洞…\n[scan] 412/1800 packages\n',
    },
    {
      ...base,
      task_id: 't5',
      run: 'run-20261125-030000.log',
      worker: QA,
      status: 'blocked',
      started_at: shift('2026-11-25T03:00:00Z'),
      ended_at: shift('2026-11-25T03:00:04Z'),
      reason: 'workspace not ready: git clone failed',
      promptFile: 'prompt.md',
      promptSummary: '对 /login 做 500 并发压测',
      prompt: '对预发环境 /login 做 500 并发压测，输出 p99。\n',
      transcript: '',
    },
    {
      task_id: 't2',
      run: 'run-20261120-070000.log',
      team: TEAM_ALPHA,
      legacy: true,
      transcript: 'legacy runner output\nstep 1 ok\nstep 2 ok\n',
    },
  ];
}

export function defaultProjectsConfig(): ProjectsConfig {
  return {
    api: 'ok',
    extraListRows: [],
    metaUnsupported: false,
    metaWriteMinLevel: 2,
    signalPageCap: 0,
  };
}

export function seedProjectsSlice(env: SeedEnv): ProjectsSlice {
  const config = defaultProjectsConfig();
  const counters = { signal: 0, snapshot: 0 };
  if (env.options.seed === 'empty') {
    return {
      artifacts: [],
      attention: {},
      codingRuns: [],
      config,
      counters,
      projectMeta: {},
      projects: [],
      signalEvents: {},
      snapshots: {},
      spawnMessages: {},
      spawns: {},
      taskMeta: [],
    };
  }
  const shift = shiftOf(env);
  return {
    artifacts: seedArtifacts(),
    attention: seedAttention(env, shift),
    codingRuns: seedCodingRuns(shift),
    config,
    counters,
    projectMeta: seedProjectMeta(),
    projects: seedProjectRecords(shift),
    signalEvents: seedSignals(shift),
    snapshots: seedSnapshots(shift),
    spawnMessages: seedSpawnMessages(shift),
    spawns: seedSpawns(shift),
    taskMeta: seedTaskMeta(),
  };
}
