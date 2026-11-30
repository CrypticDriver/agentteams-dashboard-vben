import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { createHash } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { at, bodyOf, createTestApp, list, loginAs, text } from './helpers';

const PROJECT_META = '/api/agentteams/projects/proj-login/meta/';
const NO_STORE = 'no-store, no-cache, must-revalidate, proxy-revalidate';
const SEED_RAW =
  '{"title":"登录页重构","status":"active","plan_type":"dag","owner":"manager","labels":["report"]}';

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => mock.ctx.reset());

const patchConfig = (config: Record<string, unknown>) =>
  admin.call('PATCH', '/__mock/state/projects/', { body: { config } });

const lastAudit = () => mock.ctx.state.governance.audit.events.at(-1);

const save = (
  client: Client,
  path: string,
  raw: string,
  etag?: string,
): ReturnType<Client['put']> =>
  client.put(path, {
    body: raw,
    headers: {
      'content-type': 'application/json',
      ...(etag === undefined ? {} : { 'if-match': etag }),
    },
  });

describe('#46 项目 meta 读取', () => {
  it('返回原文 + ETag + 代理头', async () => {
    const reply = await admin.get(PROJECT_META);
    expect(reply.status).toBe(200);
    expect(reply.text).toBe(SEED_RAW);
    expect(reply.headers.get('etag')).toBe('"m-proj-login-3"');
    expect(reply.headers.get('content-type')).toBe('application/json');
    expect(reply.headers.get('cache-control')).toBe(NO_STORE);
  });

  it('原文不重排（缩进、结尾换行、空串都逐字返回）', async () => {
    const indented = await admin.get(
      '/api/agentteams/projects/scifi-drama-20260825/meta/',
    );
    expect(indented.text).toBe(
      '{\n  "title": "科幻短剧剧情创作",\n  "plan_type": "loop",\n  "labels": []\n}\n',
    );
    const empty = await admin.get(
      '/api/agentteams/projects/proj-20261129-090000/meta/',
    );
    expect(empty.status).toBe(200);
    expect(empty.text).toBe('');
  });

  it('不存在 404；旧 Controller 405', async () => {
    const missing = await admin.get('/api/agentteams/projects/nope/meta/');
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'project not found' });
    await patchConfig({ metaUnsupported: true });
    const old = await admin.get(PROJECT_META);
    expect(old.status).toBe(405);
    expect(old.text).toBe('Method Not Allowed\n');
  });
});

describe('#47 项目 meta 保存', () => {
  const next = '{\n  "title": "登录页重构 v2",\n  "labels": ["a"]\n}';

  it('保存 → 新 ETag；再读一致；标题反映到列表与 workflow；旧 ETag 再存 409', async () => {
    const reply = await save(admin, PROJECT_META, next, '"m-proj-login-3"');
    expect(reply.status).toBe(200);
    expect(reply.text).toBe(next);
    expect(reply.headers.get('etag')).toBe('"m-proj-login-4"');

    const read = await admin.get(PROJECT_META);
    expect(read.text).toBe(next);
    expect(read.headers.get('etag')).toBe('"m-proj-login-4"');

    const listed = await bodyOf(admin.get('/api/agentteams/projects/'));
    expect(at(listed, 'projects', 0, 'title')).toBe('登录页重构 v2');
    const workflow = await bodyOf(
      admin.get('/api/agentteams/projects/proj-login/workflow/'),
    );
    expect(at(workflow, 'title')).toBe('登录页重构 v2');
    expect(at(workflow, 'updated_by')).toBe('admin');

    const history = await bodyOf(
      admin.get('/api/agentteams/projects/proj-login/history/'),
    );
    expect(list(history, 'snapshots')).toHaveLength(3);

    expect(lastAudit()).toMatchObject({
      actor: 'admin',
      entity_type: 'system',
      entity_name: '/api/v1/projects/proj-login/meta',
      action: 'update',
      details: 'PUT /api/v1/projects/proj-login/meta → upstream 200',
    });

    const stale = await save(admin, PROJECT_META, '{}', '"m-proj-login-3"');
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual({ code: 'conflict' });
    expect(lastAudit()?.severity).toBe('warning');
  });

  it('缺 If-Match → 428；体不是 JSON 对象 → 400；不存在 → 404', async () => {
    const missing = await save(admin, PROJECT_META, '{}');
    expect(missing.status).toBe(428);
    expect(missing.body).toEqual({
      code: 'precondition_required',
      message: 'If-Match header is required',
    });
    const array = await save(admin, PROJECT_META, '[1]', '"m-proj-login-3"');
    expect(array.status).toBe(400);
    expect(array.body).toEqual({ message: 'meta must be a JSON object' });
    const broken = await save(admin, PROJECT_META, '{oops', '"m-proj-login-3"');
    expect(broken.status).toBe(400);
    const none = await save(
      admin,
      '/api/agentteams/projects/nope/meta/',
      '{}',
      '"x"',
    );
    expect(none.status).toBe(404);
    const read = await admin.get(PROJECT_META);
    expect(read.headers.get('etag')).toBe('"m-proj-login-3"');
  });

  it('等级 2 可写；等级 1 缺省 403（mock 的保守建议），门槛设 0 后放行', async () => {
    const operator = await loginAs(mock.app, 'operator');
    const viewer = await loginAs(mock.app, 'viewer');
    const ok = await save(operator, PROJECT_META, '{}', '"m-proj-login-3"');
    expect(ok.status).toBe(200);
    const denied = await save(viewer, PROJECT_META, '{}', '"m-proj-login-4"');
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({ message: 'forbidden' });
    await patchConfig({ metaWriteMinLevel: 0 });
    const allowed = await save(viewer, PROJECT_META, '{}', '"m-proj-login-4"');
    expect(allowed.status).toBe(200);
    expect(allowed.headers.get('etag')).toBe('"m-proj-login-5"');
  });
});

describe('#56 / #57 任务 meta', () => {
  const T2 = '/api/agentteams/tasks/t2/meta/';
  const SHARED = '/api/agentteams/tasks/t-shared/meta/';

  it('读取种子 meta 与 ETag', async () => {
    const reply = await admin.get(T2);
    expect(reply.status).toBe(200);
    expect(reply.text).toBe(
      '{"task_id":"t2","title":"实现登录","priority":"high","labels":["auth"]}',
    );
    expect(reply.headers.get('etag')).toBe('"m-task-t2-1"');
  });

  it('没有存过 meta 的任务按任务表现造一份', async () => {
    const reply = await admin.get('/api/agentteams/tasks/t6/meta/');
    expect(reply.status).toBe(200);
    expect(reply.text).toBe('{"task_id":"t6","title":"部署预发环境"}');
    expect(reply.headers.get('etag')).toBe('"m-task-alpha-t6-1"');
  });

  it('两个团队都有的任务：不带 team 409 ambiguous_task，带 team 消歧', async () => {
    const ambiguous = await admin.get(SHARED);
    expect(ambiguous.status).toBe(409);
    expect(ambiguous.body).toEqual({ code: 'ambiguous_task' });
    const alpha = await admin.get(`${SHARED}?team=alpha`);
    expect(alpha.status).toBe(200);
    expect(at(alpha.body, 'scope')).toBe('alpha');
    const beta = await admin.get(`${SHARED}?team=beta`);
    expect(at(beta.body, 'scope')).toBe('beta');
    expect(beta.headers.get('etag')).toBe('"m-task-beta-t-shared-1"');
  });

  it('任务不存在 / 团队对不上 → 404', async () => {
    const missing = await admin.get('/api/agentteams/tasks/ghost/meta/');
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'task not found' });
    const wrongTeam = await admin.get(`${T2}?team=beta`);
    expect(wrongTeam.status).toBe(404);
  });

  it('保存 → 新 ETag、再读一致、任务标题反映到 workflow；旧 ETag 409', async () => {
    const raw = '{"task_id":"t2","title":"实现登录 v2"}';
    const reply = await save(admin, T2, raw, '"m-task-t2-1"');
    expect(reply.status).toBe(200);
    expect(reply.headers.get('etag')).toBe('"m-task-t2-2"');
    const read = await admin.get(T2);
    expect(read.text).toBe(raw);
    const workflow = await bodyOf(
      admin.get('/api/agentteams/projects/proj-login/workflow/'),
    );
    expect(at(workflow, 'nodes', 1, 'name')).toBe('实现登录 v2');
    expect(lastAudit()).toMatchObject({
      entity_type: 'system',
      entity_name: '/api/v1/tasks/t2/meta',
      action: 'update',
      details: 'PUT /api/v1/tasks/t2/meta → upstream 200',
    });
    const stale = await save(admin, T2, '{}', '"m-task-t2-1"');
    expect(stale.status).toBe(409);
    expect(stale.body).toEqual({ code: 'conflict' });
  });

  it('带 team 保存只动那个团队；歧义与 428 分支', async () => {
    const ambiguous = await save(admin, SHARED, '{}', '"x"');
    expect(ambiguous.status).toBe(409);
    expect(ambiguous.body).toEqual({ code: 'ambiguous_task' });
    const noMatch = await save(admin, `${SHARED}?team=beta`, '{}');
    expect(noMatch.status).toBe(428);
    const saved = await save(
      admin,
      `${SHARED}?team=beta`,
      '{"title":"术语表（剧组）"}',
      '"m-task-beta-t-shared-1"',
    );
    expect(saved.status).toBe(200);
    expect(lastAudit()?.details).toBe(
      'PUT /api/v1/tasks/t-shared/meta?team=beta → upstream 200',
    );
    const alpha = await admin.get(`${SHARED}?team=alpha`);
    expect(alpha.headers.get('etag')).toBe('"m-task-alpha-t-shared-1"');
    const beta = await bodyOf(
      admin.get('/api/agentteams/projects/scifi-drama-20260825/workflow/'),
    );
    expect(at(beta, 'nodes', 2, 'name')).toBe('术语表（剧组）');
    const other = await bodyOf(
      admin.get('/api/agentteams/projects/proj-login/workflow/'),
    );
    expect(at(other, 'nodes', 9, 'name')).toBe('更新术语表');
  });

  it('现造的 meta 首次保存后落库', async () => {
    const path = '/api/agentteams/tasks/t6/meta/';
    const saved = await save(admin, path, '{"k":1}', '"m-task-alpha-t6-1"');
    expect(saved.status).toBe(200);
    expect(saved.headers.get('etag')).toBe('"m-task-alpha-t6-2"');
    const read = await admin.get(path);
    expect(read.text).toBe('{"k":1}');
  });

  it('等级 1 可读、写入缺省 403', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const read = await viewer.get(T2);
    expect(read.status).toBe(200);
    const denied = await save(viewer, T2, '{}', '"m-task-t2-1"');
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({ message: 'forbidden' });
  });
});

describe('#58 编码执行记录列表', () => {
  it('新旧两种形状，新 → 旧', async () => {
    const reply = await admin.get('/api/agentteams/coding-runs/');
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toBe(NO_STORE);
    const rows = list(reply.body);
    expect(rows).toHaveLength(5);
    const transcript =
      '$ qwen --task t2\n[plan] 读取 src/auth/login.ts\n[edit] src/auth/rate-limit.ts (+48)\n[test] 6 passed\n[done] exit 0\n';
    expect(rows[0]).toEqual({
      task_id: 't2',
      run: 'run-20261128-094000.log',
      team: 'alpha',
      cli: 'qwen',
      worker: 'coder',
      status: 'ok',
      exit_code: 0,
      started_at: at(rows[0], 'started_at'),
      ended_at: at(rows[0], 'ended_at'),
      log_bytes: new TextEncoder().encode(transcript).length,
    });
    expect(rows.map((row) => at(row, 'status'))).toEqual([
      'ok',
      'failed',
      'timeout',
      'blocked',
      undefined,
    ]);
    expect(at(rows[2], 'exit_code')).toBeUndefined();
    expect(rows[4]).toEqual({
      task_id: 't2',
      run: 'run-20261120-070000.log',
      team: 'alpha',
    });
  });

  it('等级 1 可读；Controller 不可达 502', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const ok = await viewer.get('/api/agentteams/coding-runs/');
    expect(ok.status).toBe(200);
    await admin.call('PATCH', '/__mock/state/system/', {
      body: { controller: { healthy: false } },
    });
    const down = await admin.get('/api/agentteams/coding-runs/');
    expect(down.status).toBe(502);
  });
});

describe('#59 编码执行记录详情', () => {
  const RUN = '/api/agentteams/coding-runs/t2/runs/run-20261128-094000.log/';

  it('format=json：结构化信封 meta / input / output', async () => {
    const reply = await admin.get(`${RUN}?team=alpha&format=json`);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toBe('application/json');
    const prompt =
      '请在 src/auth 下为 /login 增加失败 5 次后的限流，并补齐单测。\n';
    const sha = createHash('sha256').update(prompt, 'utf8').digest('hex');
    expect(at(reply.body, 'meta')).toMatchObject({
      cli: 'qwen',
      worker: 'coder',
      runner: 'coding-cli',
      status: 'ok',
      exit_code: 0,
      timeout_secs: 1800,
      prompt_file: 'prompt.md',
      prompt_sha256: sha,
    });
    expect(at(reply.body, 'input')).toEqual({
      prompt_summary: '实现 /login 限流并补单测',
      prompt_sha256: sha,
      prompt,
      prompt_available: true,
    });
    expect(at(reply.body, 'output', 'status')).toBe('ok');
    expect(at(reply.body, 'output', 'exit_code')).toBe(0);
    expect(text(reply.body, 'output', 'transcript')).toContain('[done] exit 0');
    expect(at(reply.body, 'meta', 'log_bytes')).toBe(
      new TextEncoder().encode(text(reply.body, 'output', 'transcript')).length,
    );
  });

  it('不带 format：text/plain 原始日志', async () => {
    const reply = await admin.get(RUN);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(reply.text.startsWith('$ qwen --task t2\n')).toBe(true);
  });

  it('超时记录：带 reason、提示词不可用、没有 exit_code', async () => {
    const body = await bodyOf(
      admin.get(
        '/api/agentteams/coding-runs/t4/runs/run-20261126-060000.log/?format=json',
      ),
    );
    expect(at(body, 'meta', 'reason')).toBe('timeout after 1800s');
    expect(at(body, 'meta', 'exit_code')).toBeUndefined();
    expect(at(body, 'input')).toEqual({ prompt_available: false });
    expect(at(body, 'output', 'status')).toBe('timeout');
  });

  it('受阻记录：transcript 为空串', async () => {
    const body = await bodyOf(
      admin.get(
        '/api/agentteams/coding-runs/t5/runs/run-20261125-030000.log/?format=json',
      ),
    );
    expect(at(body, 'output', 'transcript')).toBe('');
    expect(at(body, 'meta', 'log_bytes')).toBe(0);
    expect(at(body, 'meta', 'reason')).toBe(
      'workspace not ready: git clone failed',
    );
  });

  it('旧形状的记录忽略 format 恒回纯文本', async () => {
    const reply = await admin.get(
      '/api/agentteams/coding-runs/t2/runs/run-20261120-070000.log/?format=json',
    );
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(reply.text).toBe('legacy runner output\nstep 1 ok\nstep 2 ok\n');
  });

  it('本地校验：非法任务 ID / 执行记录 ID → 400（BFF 自己的体）', async () => {
    const task = await admin.get(
      '/api/agentteams/coding-runs/-bad/runs/run-20261128-094000.log/',
    );
    expect(task.status).toBe(400);
    expect(task.body).toEqual({ error: '非法任务 ID' });
    const long = await admin.get(
      `/api/agentteams/coding-runs/${'a'.repeat(129)}/runs/run-20261128-094000.log/`,
    );
    expect(long.body).toEqual({ error: '非法任务 ID' });
    const run = await admin.get('/api/agentteams/coding-runs/t2/runs/x.log/');
    expect(run.status).toBe(400);
    expect(run.body).toEqual({ error: '非法执行记录 ID' });
  });

  it('不存在或团队对不上 → 404', async () => {
    const missing = await admin.get(
      '/api/agentteams/coding-runs/t2/runs/run-20200101-000000.log/',
    );
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ message: 'coding run not found' });
    const wrongTeam = await admin.get(`${RUN}?team=beta`);
    expect(wrongTeam.status).toBe(404);
  });
});
