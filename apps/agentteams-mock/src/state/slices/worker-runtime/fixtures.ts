import type {
  ChannelsRecord,
  PluginEntry,
  StoredObject,
  WorkerRuntimeRecord,
  WorkerRuntimeToggles,
  WorkspaceFile,
} from './types';

import { Buffer } from 'node:buffer';

import { roomId, SEED_DIRECTORY } from '../../seed/directory';
import { fakeQrPng } from './png';

/**
 * 运行面种子（盘点 03 §11.8 / §11.9）。盘点里的示例名换成本 mock 的种子目录：
 * `alice-dev` → `alpha-lead`（qwenpaw，团队 alpha 的 leader）、`bob-qa` → `coder`（openclaw）、
 * `carol-ops` 的插件清单给了 `reviewer`（copaw），`alpha-team` → `alpha`。
 */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const QWENPAW = 'qwenpaw';

export const DEFAULT_TOGGLES: WorkerRuntimeToggles = {
  minioConfigured: true,
  qrCredentials: { app_id: 'newid' },
  qrOutcome: 'success',
  qrWaitingPolls: 2,
  skillRestartOk: true,
};

const iso = (ms: number): string => new Date(ms).toISOString();

const CHANNEL_TYPES = ['console', 'matrix', 'qq', 'feishu', 'dingtalk'];

function channelSchemas(): ChannelsRecord['schemas'] {
  return {
    qq: {
      label: 'QQ',
      description: '',
      plugin_id: 'qq',
      config_fields: [
        { name: 'enabled', label: '启用', type: 'switch' },
        { name: 'app_id', label: 'App ID', type: 'text', required: true },
        { name: 'client_secret', label: 'Client Secret', type: 'password' },
      ],
    },
    matrix: {
      label: 'Matrix',
      description: '',
      plugin_id: 'matrix',
      config_fields: [{ name: 'enabled', label: '启用', type: 'switch' }],
    },
  };
}

/** `alpha-lead` 的频道面：盘点 §11.8 的那份副本（qq 已启用且预置一条不健康）。 */
function richChannels(): ChannelsRecord {
  return {
    types: [...CHANNEL_TYPES],
    schemas: channelSchemas(),
    builtin: ['console', 'matrix', 'dingtalk'],
    configs: {
      console: { enabled: true },
      matrix: { enabled: true },
      qq: { enabled: true, app_id: '123', client_secret: 's3cret' },
      feishu: { enabled: false, app_id: '', app_secret: '', domain: 'feishu' },
      dingtalk: { enabled: false, client_id: 'cid1', client_secret: 'cs' },
    },
    healthOverride: {
      qq: {
        channel: 'qq',
        status: 'unhealthy',
        detail: 'websocket closed: 4004 invalid token',
      },
    },
  };
}

/** 其它 qwenpaw Worker 首次访问时的缺省频道面：同一套类型，外部频道都没配。 */
function plainChannels(): ChannelsRecord {
  return {
    types: [...CHANNEL_TYPES],
    schemas: channelSchemas(),
    builtin: ['console', 'matrix', 'dingtalk'],
    configs: {
      console: { enabled: true },
      matrix: { enabled: true },
      qq: { enabled: false, app_id: '', client_secret: '' },
      feishu: { enabled: false, app_id: '', app_secret: '', domain: 'feishu' },
      dingtalk: { enabled: false, client_id: '', client_secret: '' },
    },
    healthOverride: {},
  };
}

function file(content: string, modifiedMs: number): WorkspaceFile {
  return { content, etag: '', modifiedMs };
}

/** 任意 Worker 首次被访问时的缺省记录（按 runtime）。 */
export function defaultWorkerRecord(
  runtime: string,
  bootMs: number,
): WorkerRuntimeRecord {
  const qwenpaw = runtime === QWENPAW;
  return {
    runtime,
    approval: { level: 'AUTO', mode: 'ok', verifiedNull: false },
    channels: qwenpaw ? plainChannels() : null,
    chats: { list: [], detail: {} },
    checkpoints: {
      status: {
        auto_enabled: true,
        has_checkpoints: false,
        workspace_dir: '/root/.qwenpaw/workspace',
      },
      graph: {
        nodes: [],
        summary: { total: 0, auto: 0, snapshots: 0, safety: 0, heads: 0 },
      },
    },
    mcp: [],
    plugins: qwenpaw ? [] : null,
    workspace: {
      state: 'ready',
      writeMode: 'ok',
      etagSeq: 0,
      files: { 'MEMORY.md': file('# MEMORY\n', bootMs - DAY) },
    },
  };
}

function plugin(id: string, version: string, loaded = true): PluginEntry {
  return { id, version, enabled: true, loaded };
}

function alphaLeadRecord(bootMs: number): WorkerRuntimeRecord {
  const name = 'alpha-lead';
  const team = SEED_DIRECTORY.teams.find((item) => item.leaderName === name);
  const session = `matrix:${team?.leaderDMRoomID || roomId('alpha-lead-dm')}`;
  const record = defaultWorkerRecord(QWENPAW, bootMs);
  record.channels = richChannels();
  record.chats = {
    list: [
      {
        id: 'c1',
        name: session,
        session_id: session,
        channel: 'matrix',
        created_at: iso(bootMs - 2 * HOUR),
        updated_at: iso(bootMs - MINUTE),
        pinned: false,
        archived: false,
      },
      {
        id: 'sub-7f3a',
        name: '子任务：补充表单单测',
        session_id: 'sub-7f3a',
        channel: 'matrix',
        source: 'spawn',
        parent_session_id: session,
        created_at: iso(bootMs - 30 * MINUTE),
        updated_at: iso(bootMs - 5 * MINUTE),
        pinned: false,
        archived: false,
      },
    ],
    detail: {
      c1: {
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: [{ type: 'text', text: '把登录页的表单校验重构一下' }],
          },
          {
            id: 'm2',
            role: 'assistant',
            content: [
              { type: 'text', text: '正在重构，先跑一遍现有测试…' },
              { type: 'tool_call', name: 'execute_shell_command' },
            ],
          },
        ],
        status: 'running',
      },
      'sub-7f3a': {
        messages: [
          {
            id: 'm1',
            role: 'user',
            content: [{ type: 'text', text: '为 LoginForm 补充校验单测' }],
          },
          {
            id: 'm2',
            role: 'assistant',
            content: [{ type: 'text', text: '已新增 6 条用例，全部通过。' }],
          },
        ],
        status: 'idle',
      },
    },
  };
  record.checkpoints = {
    status: {
      auto_enabled: true,
      has_checkpoints: true,
      workspace_dir: '/root/.qwenpaw/workspace',
    },
    graph: {
      nodes: [
        {
          ref: 'r3',
          kind: 'auto',
          name: 'auto-3',
          subject: '重构登录页表单校验',
          timestamp_ms: bootMs - 4 * MINUTE,
          is_head: true,
        },
        {
          ref: 'r2',
          kind: 'snapshot',
          name: 'before-refactor',
          subject: '重构前手动快照',
          timestamp_ms: bootMs - HOUR,
          is_head: false,
        },
        {
          ref: 'r1',
          kind: 'safety',
          name: 'safety-1',
          subject: '危险命令前自动保护',
          timestamp_ms: bootMs - 2 * HOUR,
          is_head: false,
        },
      ],
      summary: { total: 3, auto: 1, snapshots: 1, safety: 1, heads: 1 },
    },
  };
  // 名字取自盘点 04 §4.3 的 MCP 登记表（`github-mcp`）+ 1 个仅自注册项。
  record.mcp = [
    {
      name: 'github-mcp',
      displayName: 'GitHub',
      enabled: true,
      transport: 'streaminghttp',
      url: 'https://mcp.example.com/github',
      headerKeys: ['Authorization'],
    },
    {
      name: 'teamharness',
      displayName: 'Team Harness',
      enabled: true,
      transport: 'stdio',
      command: '~/bin/mcp-server',
      args: ['~/data'],
      envKeys: ['AGENTTEAMS_WORKER_MATRIX_TOKEN'],
    },
  ];
  record.plugins = [
    {
      id: 'teamharness',
      name: 'Team Harness',
      version: '0.1.0',
      enabled: true,
      loaded: true,
      plugin_type: 'module',
    },
    plugin('up-to-date-mod', '1.0.0'),
    plugin('inconsistent-mod', '0.1.0'),
    plugin('qwen-code-bridge', '0.2.0'),
    plugin('legacy-local-mod', '0.0.9', false),
  ];
  record.workspace.files = {
    'MEMORY.md': file(
      '# 总索引\n- memory/a.md 登录页约定\n- memory/b.md 发布流程\n',
      bootMs - DAY,
    ),
    'agent.json': file(
      JSON.stringify({ name, runtime: QWENPAW }),
      bootMs - 7 * DAY,
    ),
    'memory/a.md': file(
      '# 登录页约定\n表单校验统一用 zod。\n',
      bootMs - 3 * DAY,
    ),
    'memory/b.md': file(
      '# 发布流程\n周四发版，先灰度 10%。\n',
      bootMs - 2 * DAY,
    ),
    'digest/2026-11-29.md': file(
      '# 2026-11-29 摘要\n完成表单拆分，遗留 2 个单测。\n',
      bootMs - DAY,
    ),
    'notes.txt': file('todo: 清理旧的校验工具函数\n', bootMs - 6 * HOUR),
    'credentials/minio.json': file(
      JSON.stringify({ accessKey: 'SHOULD-NEVER-BE-LISTED' }),
      bootMs - 7 * DAY,
    ),
  };
  return record;
}

/** 默认种子里预先写好的 Worker 记录；其余 Worker 首次访问时按 runtime 懒创建。 */
export function seedWorkerRecords(
  bootMs: number,
): Record<string, WorkerRuntimeRecord> {
  const coder = defaultWorkerRecord('openclaw', bootMs);
  coder.workspace.files = { 'MEMORY.md': file('# QA 记忆\n', bootMs - DAY) };

  // copaw 没有频道 / 审批面，但带插件端点：让 `GET /teams/alpha/modules` 出现「版本不一致」。
  const reviewer = defaultWorkerRecord('copaw', bootMs);
  reviewer.plugins = [
    plugin('teamharness', '0.1.0'),
    plugin('up-to-date-mod', '1.0.0'),
    plugin('inconsistent-mod', '0.2.0'),
  ];

  return { 'alpha-lead': alphaLeadRecord(bootMs), coder, reviewer };
}

interface SeedObject {
  agoMs: number;
  bytes: Uint8Array;
  contentType: string;
  key: string;
}

function textObject(
  key: string,
  contentType: string,
  agoMs: number,
  content: string,
): SeedObject {
  return {
    key,
    contentType,
    agoMs,
    bytes: new Uint8Array(Buffer.from(content, 'utf8')),
  };
}

const MARKDOWN = 'text/markdown';

/**
 * 对象表种子。单独导出成列表：以后要并进 B5a 的主桶时可以直接按这张表灌进去。
 * 技能包对象的 Content-Type 与源写入时一致（`application/octet-stream`）。
 */
export function seedObjectList(): SeedObject[] {
  const logLines = Array.from(
    { length: 12 },
    (_, index) =>
      `2026-11-30T02:${String(index).padStart(2, '0')}:00Z INFO turn ${index + 1} finished`,
  );
  return [
    textObject(
      'alpha-lead/AGENTS.md',
      MARKDOWN,
      2 * DAY,
      '# AGENTS\n\n你是 alpha 团队的 Leader：拆解任务、分派给成员、汇总结果。\n\n- 先读 SOUL.md 与 MEMORY.md\n- 产物写到 output/\n',
    ),
    textObject(
      'alpha-lead/SOUL.md',
      MARKDOWN,
      DAY,
      '# SOUL\n\n稳健、简洁，先确认再动手；对不确定的结论明确标注。\n',
    ),
    textObject(
      'alpha-lead/logs/2026-11-30.log',
      'text/plain',
      10 * MINUTE,
      `${logLines.join('\n')}\n`,
    ),
    textObject(
      'alpha-lead/output/report.html',
      'text/html',
      40 * MINUTE,
      '<!doctype html>\n<html lang="zh-CN">\n<head><meta charset="utf-8"><title>登录页重构报告</title></head>\n<body>\n<h1>登录页重构报告</h1>\n<p>表单校验已统一迁移到 zod，新增 6 条单测。</p>\n</body>\n</html>\n',
    ),
    {
      key: 'alpha-lead/output/diagram.png',
      contentType: 'image/png',
      agoMs: 40 * MINUTE,
      bytes: fakeQrPng('alpha-lead/output/diagram.png'),
    },
    textObject(
      'coder/AGENTS.md',
      MARKDOWN,
      5 * HOUR,
      '# AGENTS\n\n你是 alpha 团队的开发成员，按 Leader 分派的任务交付代码。\n',
    ),
    // 磁盘技能：`agents/{worker}/skills/<技能>/…`（名字与内容取自盘点 04 §4.4 的内置技能）。
    textObject(
      'agents/alpha-lead/skills/web-search/SKILL.md',
      'application/octet-stream',
      3 * DAY,
      '---\nname: web-search\ndescription: 联网检索并给出引用\n---\n\n# Web Search\n',
    ),
    textObject(
      'agents/alpha-lead/skills/web-search/run.sh',
      'application/octet-stream',
      3 * DAY,
      '#!/bin/sh\n',
    ),
    textObject('teams/alpha/readme.md', MARKDOWN, 3 * DAY, '# Alpha Team'),
    textObject(
      'teams/alpha/shared/plan.md',
      MARKDOWN,
      HOUR,
      '# 本周计划\n\n1. 登录页表单校验重构（alpha-lead 拆解，coder 实现）\n2. 回归测试补齐（tester）\n3. 周四发版，先灰度 10%\n',
    ),
    textObject(
      'teams/alpha/shared/tasks/t-1001/spec.md',
      MARKDOWN,
      2 * HOUR,
      '# t-1001 登录页表单校验\n\n- 统一用 zod 描述规则\n- 错误文案走 i18n\n- 覆盖空值、超长、非法字符三类用例\n',
    ),
  ];
}

export function seedObjects(bootMs: number): Record<string, StoredObject> {
  const objects: Record<string, StoredObject> = {};
  for (const item of seedObjectList()) {
    objects[item.key] = {
      base64: Buffer.from(item.bytes).toString('base64'),
      contentType: item.contentType,
      lastModified: iso(bootMs - item.agoMs),
    };
  }
  return objects;
}
