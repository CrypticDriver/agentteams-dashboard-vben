import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { Buffer } from 'node:buffer';

import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createTestApp, loginAs } from './helpers';

/**
 * 接缝 5：代理审计的口径——「请求到了上游（Controller）才记，BFF 本地结束的不记」。
 *
 * 源的规则（`app/api/agentteams/proxy-helper.ts`）：`proxyToAgentTeams` 拿到上游响应后记一条
 * （任何状态码）；Controller 连不上时没有上游响应，不记；路由在调代理之前就 return 的
 * （名字 / 路径校验 400、外部 Higress 守卫 409 / 503、env 门 403）不记。
 * 例外是 approval 的 PUT：它自己 fetch 再无条件 `auditProxiedMutation`，连不上也记一条 502。
 */
const API = '/api/agentteams';
const worker = (name: string, rest = ''): string =>
  `${API}/workers/${name}/${rest}`;

let mock: MockAppInstance;
let admin: Client;
let seen = 0;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
  seen = mock.ctx.state.governance.audit.events.length;
});

afterEach(() => {
  mock.ctx.reset();
});

/** 上次调用以来新增的审计（`details` 一列）。 */
function newAudits(): string[] {
  const { events } = mock.ctx.state.governance.audit;
  const fresh = events.slice(seen).map((event) => event.details ?? '');
  seen = events.length;
  return fresh;
}

async function controller(healthy: boolean): Promise<void> {
  const reply = await admin.post('/__mock/deployment', {
    body: { controllerHealthy: healthy },
  });
  expect(reply.status).toBe(200);
}

async function patch(slice: string, body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', `/__mock/state/${slice}`, { body });
  expect(reply.status).toBe(200);
}

function skillForm(): FormData {
  const form = new FormData();
  const bytes = zipSync({
    'pdf-export/SKILL.md': strToU8(
      '---\nname: pdf-export\ndescription: 导出 PDF\n---\n\n# pdf-export\n',
    ),
  });
  form.append(
    'file',
    new File([Buffer.from(bytes)], 'pdf-export.zip', {
      type: 'application/zip',
    }),
  );
  return form;
}

describe('approval 的 PUT（源自己 fetch + 无条件记审计）', () => {
  it('本地校验 400 不记；到了 Controller 记一条；Controller 连不上也记一条 502', async () => {
    const invalid = await admin.put(worker('alpha-lead', 'approval/'), {
      body: { approval_level: 'whatever' },
    });
    expect(invalid.status).toBe(400);
    const badName = await admin.put(worker('bad%20name', 'approval/'), {
      body: { approval_level: 'OFF' },
    });
    expect(badName.status).toBe(400);
    expect(newAudits()).toEqual([]);

    const ok = await admin.put(worker('alpha-lead', 'approval/'), {
      body: { approval_level: 'OFF' },
    });
    expect(ok.status).toBe(200);
    expect(newAudits()).toEqual([
      'PUT /api/v1/workers/alpha-lead/approval → upstream 200',
    ]);

    await controller(false);
    const down = await admin.put(worker('alpha-lead', 'approval/'), {
      body: { approval_level: 'AUTO' },
    });
    expect([down.status, down.body]).toEqual([
      502,
      { error: '设置失败（Controller 502）' },
    ]);
    expect(newAudits()).toEqual([
      'PUT /api/v1/workers/alpha-lead/approval → upstream 502',
    ]);
    // 审计条目的状态是 warning（上游非 2xx）。
    expect(mock.ctx.state.governance.audit.events.at(-1)).toMatchObject({
      entity_type: 'worker',
      entity_name: 'alpha-lead',
      action: 'approval',
    });

    // 对照：普通的代理写在 Controller 连不上时没有上游响应，不记。
    const sleep = await admin.post(worker('alpha-lead', 'sleep/'));
    expect(sleep.status).toBe(502);
    expect(newAudits()).toEqual([]);
  });
});

describe('配置面（B4b）：本地 400 不记，上游路径按源', () => {
  it('名字 / 路径段 / 端点校验失败的写请求：400，不留审计', async () => {
    const replies = await Promise.all([
      admin.put(worker('bad%20name', 'runtime-config/'), {
        body: { max_iters: 1 },
        headers: { 'if-match': '"rev-1"' },
      }),
      admin.post(worker('bad%20name', 'runtime-config/restart/')),
      admin.call('PATCH', worker('alpha-lead', 'tools/bad%20tool/'), {
        body: { enabled: false },
      }),
      admin.call('PATCH', worker('bad%20name', 'tools/read_file/'), {
        body: { enabled: false },
      }),
      admin.post(worker('bad%20name', 'loops/custom/'), {
        body: { id: 'x', name: 'X' },
      }),
      admin.put(worker('alpha-lead', 'loops/custom/bad%20mode/'), {
        body: { name: 'X' },
      }),
      admin.delete(worker('alpha-lead', 'loops/custom/bad%20mode/')),
      admin.put(worker('alpha-lead', 'coding-cli/opencode/nope/'), {
        body: {},
      }),
      admin.post(worker('alpha-lead', 'coding-cli/opencode/settings/'), {
        body: {},
      }),
      admin.put(worker('bad%20name', 'coding-cli/opencode/settings/'), {
        body: {},
      }),
      admin.put(`${API}/members/bad%20name/config/`, { body: { patch: {} } }),
      admin.post(`${API}/members/coder/config/rollback/`),
    ]);
    expect(replies.map((reply) => reply.status)).toEqual(
      replies.map(() => 400),
    );
    expect(newAudits()).toEqual([]);
  });

  it('到了上游的写：路径是源实际转发的那一条（member-config 不在 /api/v1 下且带查询串；runtime-config/restart 是 Worker 的 restart）', async () => {
    const saved = await admin.put(`${API}/members/coder/config/?if-rev=rev-1`, {
      body: { patch: { gateway: { port: 19_999 } } },
    });
    expect(saved.status).toBe(200);
    const stale = await admin.put(`${API}/members/coder/config/?if-rev=rev-1`, {
      body: { patch: { gateway: { port: 20_000 } } },
    });
    expect(stale.status).toBe(409);
    const rollback = await admin.post(
      `${API}/members/coder/config/rollback/?rev=rev-1`,
    );
    expect(rollback.status).toBe(200);
    const restart = await admin.post(
      worker('alpha-lead', 'runtime-config/restart/'),
    );
    expect(restart.status).toBe(200);
    const tool = await admin.call(
      'PATCH',
      worker('alpha-lead', 'tools/read_file/'),
      { body: { enabled: false } },
    );
    expect(tool.status).toBe(200);
    expect(newAudits()).toEqual([
      'PUT /api/members/coder/config?if-rev=rev-1 → upstream 200',
      'PUT /api/members/coder/config?if-rev=rev-1 → upstream 409',
      'POST /api/members/coder/config/rollback?rev=rev-1 → upstream 200',
      'POST /api/v1/workers/alpha-lead/restart → upstream 200',
      'PATCH /api/v1/workers/alpha-lead/tools/read_file → upstream 200',
    ]);
  });
});

describe('运行面（B4d）', () => {
  it('技能上传：带重启时编排的每一步各记一条；restart=false、校验失败、Controller 连不上都不记', async () => {
    await patch('resources', { timing: { restartMs: 5 } });
    const quiet = await admin.post(
      worker('alpha-lead', 'skills/?restart=false'),
      {
        body: skillForm(),
      },
    );
    expect(quiet.status).toBe(200);
    const broken = new FormData();
    broken.append('file', new File([Buffer.from('x')], 'a.zip'));
    const rejected = await admin.post(worker('alpha-lead', 'skills/'), {
      body: broken,
    });
    expect(rejected.status).toBe(400);
    expect(newAudits()).toEqual([]);

    const loud = await admin.post(worker('alpha-lead', 'skills/'), {
      body: skillForm(),
    });
    expect(loud.status).toBe(200);
    expect(newAudits()).toEqual([
      'POST /api/v1/workers/alpha-lead/sleep → upstream 200',
      'POST /api/v1/workers/alpha-lead/wake → upstream 200',
      'POST /api/v1/workers/alpha-lead/ensure-ready → upstream 200',
    ]);

    await controller(false);
    const down = await admin.post(worker('alpha-lead', 'skills/'), {
      body: skillForm(),
    });
    // 文件已经落盘（MinIO 是本地的），重启失败只体现在应答里。
    expect(down.status).toBe(200);
    expect(newAudits()).toEqual([]);
  });

  it('频道：白名单之外的写 400 不记；到了上游的写（含上游 4xx）记；网关探测也记', async () => {
    const refused = await admin.put(
      worker('alpha-lead', 'channels/qq/health/'),
      {
        body: {},
      },
    );
    expect(refused.status).toBe(400);
    expect(newAudits()).toEqual([]);

    await admin.put(worker('alpha-lead', 'channels/qq/'), {
      body: { enabled: true },
    });
    await admin.post(worker('alpha-lead', 'channels/qq/restart/'));
    await admin.post(worker('coder', 'channels/qq/restart/'));
    await admin.post(worker('alpha-lead', 'gateway-probe/'), {
      body: { kind: 'model' },
    });
    const audits = newAudits();
    expect(audits).toHaveLength(4);
    expect(audits[0]).toBe(
      'PUT /api/v1/workers/alpha-lead/channels/qq → upstream 200',
    );
    expect(audits[1]).toBe(
      'POST /api/v1/workers/alpha-lead/channels/qq/restart → upstream 200',
    );
    // coder 不是 qwenpaw：上游 404，照记。
    expect(audits[2]).toBe(
      'POST /api/v1/workers/coder/channels/qq/restart → upstream 404',
    );
    expect(audits[3]).toBe(
      'POST /api/v1/workers/alpha-lead/gateway-probe → upstream 200',
    );
  });

  it('本地实现的写（BFF 自己处理：Worker / Team 文件、工作区文件、技能包）不记代理审计', async () => {
    const form = new FormData();
    form.append('file', new File([Buffer.from('x')], 'memo.txt'));
    const replies = await Promise.all([
      admin.post(worker('alpha-lead', 'files/upload/'), { body: form }),
      admin.put(
        worker('alpha-lead', 'workspace-files/file-content/?path=memory/a.md'),
        { body: { content: 'x' } },
      ),
      admin.post(`${API}/packages/`, { body: skillForm() }),
    ]);
    expect(replies.map((reply) => reply.status)).toEqual([200, 200, 200]);
    expect(newAudits()).toEqual([]);
  });
});

describe('人员域（B4c）', () => {
  it('managers：外部 Higress 守卫拦下的创建 / 更新、非法名字的 restart 不记；放行的记', async () => {
    const deployment = await admin.post('/__mock/deployment', {
      body: { higressAdapterMode: 'external' },
    });
    expect(deployment.status).toBe(200);
    const replies = await Promise.all([
      admin.post(`${API}/managers/`, {
        body: { name: 'm-guard', model: 'gpt-4o', modelProvider: 'qwen' },
      }),
      admin.put(`${API}/managers/default/`, {
        body: { model: 'gpt-4o', modelProvider: 'qwen' },
      }),
      admin.put(`${API}/managers/default/`, {
        body: { model: 'no-such-alias' },
      }),
      admin.post(`${API}/managers/bad%20name/restart/`),
    ]);
    expect(replies.map((reply) => reply.status)).toEqual([409, 409, 409, 400]);
    expect(newAudits()).toEqual([]);

    const allowed = await admin.put(`${API}/managers/default/`, {
      body: { description: 'x' },
    });
    expect(allowed.status).toBe(200);
    expect(newAudits()).toEqual([
      'PUT /api/v1/managers/default → upstream 200',
    ]);
  });

  it('humans 文件区：上游路径带转发的查询串（?presign=1、?overwrite=1）', async () => {
    const alice = await loginAs(mock.app, 'alice');
    seen = mock.ctx.state.governance.audit.events.length;
    const presign = await alice.post(
      `${API}/humans/alice/files/x.bin/?presign=1`,
    );
    expect(presign.status).toBe(404);
    const restore = await alice.post(
      `${API}/humans/alice/trash/20260108T080000Z-bbbb/restore/?overwrite=1`,
    );
    expect(restore.status).toBe(200);
    const put = await alice.put(`${API}/humans/alice/files/notes/a.txt`, {
      body: 'hello',
      headers: { 'content-type': 'text/plain' },
    });
    expect(put.status).toBe(200);
    const removed = await alice.delete(`${API}/humans/alice/files/notes/a.txt`);
    expect(removed.status).toBe(200);
    expect(newAudits()).toEqual([
      'POST /api/v1/humans/alice/files/x.bin?presign=1 → upstream 404',
      'POST /api/v1/humans/alice/trash/20260108T080000Z-bbbb/restore?overwrite=1 → upstream 200',
      'PUT /api/v1/humans/alice/files/notes/a.txt → upstream 200',
      'DELETE /api/v1/humans/alice/files/notes/a.txt → upstream 200',
    ]);
  });
});

describe('平台资产（B5a）：BFF 直连 MinIO / 目标端点的写不记，只有网关 consumer 的写经 Controller', () => {
  it('登记 MCP、连通性测试、技能中心、桶操作：不留代理审计', async () => {
    const replies = await Promise.all([
      admin.post(`${API}/mcps/`, {
        body: {
          name: 'jira',
          url: 'https://mcp.example.com/jira',
          transport: 'streaminghttp',
          timeout: 20,
          headers: { Authorization: 'Bearer j' },
          description: '工单',
        },
      }),
      admin.post(`${API}/mcps/test/`, {
        body: { url: 'https://mcp.example.com/jira' },
      }),
      admin.post(`${API}/storage/buckets/`, { body: { name: 'audit-tmp' } }),
      admin.post(`${API}/storage/buckets/agentteams-fs/bulk-delete/`, {
        body: { keys: ['coder/AGENTS.md'] },
      }),
      admin.post(`${API}/models/probe/`, {
        body: { token: 'sk-1', url: 'https://api.example.com/v1' },
      }),
    ]);
    expect(replies.map((reply) => reply.status)).toEqual([
      201, 200, 201, 200, 200,
    ]);
    const updated = await admin.put(`${API}/mcps/jira/`, {
      body: { url: 'https://mcp.example.com/jira2' },
    });
    expect(updated.status).toBe(200);
    const removed = await admin.delete(`${API}/mcps/jira/`);
    expect(removed.status).toBe(200);
    expect(newAudits()).toEqual([]);
  });

  it('网关 consumer 的创建 / 绑定 / 删除：各记一条', async () => {
    const created = await admin.post(`${API}/gateway/consumers/`, {
      body: { name: 'worker-tester' },
    });
    expect(created.status).toBe(201);
    await admin.post(`${API}/gateway/consumers/c-worker-tester/bind/`);
    await admin.delete(`${API}/gateway/consumers/c-worker-tester/`);
    expect(newAudits()).toEqual([
      'POST /api/v1/gateway/consumers → upstream 201',
      'POST /api/v1/gateway/consumers/c-worker-tester/bind → upstream 200',
      'DELETE /api/v1/gateway/consumers/c-worker-tester → upstream 204',
    ]);
  });
});
