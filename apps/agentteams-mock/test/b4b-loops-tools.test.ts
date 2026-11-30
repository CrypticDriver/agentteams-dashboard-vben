import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  bodyOf,
  createTestApp,
  list,
  loginAs,
  statusOf,
  text,
} from './helpers';

const WORKERS = '/api/agentteams/workers';
const LOOPS = `${WORKERS}/alpha-lead/loops/`;
const STATUS = `${WORKERS}/alpha-lead/loops/status/`;
const CUSTOM = `${WORKERS}/alpha-lead/loops/custom/`;
const TOOLS = `${WORKERS}/alpha-lead/tools/`;
const customMode = (id: string): string =>
  `${WORKERS}/alpha-lead/loops/custom/${id}/`;
const tool = (name: string): string => `${WORKERS}/alpha-lead/tools/${name}/`;

const REVIEW_MODE = {
  id: 'review',
  name: '评审循环',
  slash_command: 'review',
  description: '写完自查一遍',
  enabled: true,
  gates: [
    {
      id: 'budget',
      type: 'token_budget',
      enabled: true,
      params: { max: 5000 },
    },
  ],
};

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

function denied(level: number, action: string, name: string) {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "${action}" 操作`,
    action,
    resourceType: 'worker',
    resourceName: name,
  };
}

async function ids(path: string): Promise<string[]> {
  const body = await bodyOf(admin.get(path));
  return list(body).map((item) => text(item, 'id'));
}

async function toolNamed(name: string): Promise<unknown> {
  const body = await bodyOf(admin.get(TOOLS));
  return list(body, 'tools').find((item) => at(item, 'name') === name);
}

describe('loop 模式目录与状态', () => {
  it('可用模式 = 内置 + 已启用的自定义模式', async () => {
    const reply = await admin.get(LOOPS);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toContain('no-store');
    expect(reply.body).toEqual([
      {
        id: 'goal',
        name: 'Goal',
        slash_command: 'goal',
        description: '目标驱动循环',
        source: 'builtin',
      },
      {
        id: 'mission',
        name: 'Mission',
        slash_command: 'mission',
        description: '多故事任务循环',
        source: 'builtin',
      },
      {
        id: 'mode-a',
        name: '模式 A',
        slash_command: 'mode-a',
        source: 'custom',
      },
    ]);
  });

  it('status 必须带 session_id；qwenpaw 返回当前状态，其它 runtime 与不存在都是 404', async () => {
    const missing = await admin.get(STATUS);
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ error: 'session_id 必填' });

    const reply = await admin.get(`${STATUS}?session_id=s1`);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ state: 'idle', mode: { name: 'goal' } });

    const other = await admin.get(
      `${WORKERS}/coder/loops/status/?session_id=s1`,
    );
    expect(other.status).toBe(404);
    expect(other.body).toEqual({ error: 'not found' });
    expect(
      await statusOf(admin.get(`${WORKERS}/ghost/loops/status/?session_id=s1`)),
    ).toBe(404);
  });

  it('loopStatus 可由控制面改写（模拟正在跑的循环）', async () => {
    await admin.call('PATCH', '/__mock/state/workerConfig', {
      body: {
        loopStatus: {
          'alpha-lead': { state: 'running', mode: { name: 'mission' } },
        },
      },
    });
    expect(await bodyOf(admin.get(`${STATUS}?session_id=s1`))).toEqual({
      state: 'running',
      mode: { name: 'mission' },
    });
  });

  it('不是 qwenpaw 的 Worker：loops 与 loops/custom 回 400，不存在回 404', async () => {
    const loops = await admin.get(`${WORKERS}/coder/loops/`);
    expect(loops.status).toBe(400);
    expect(loops.body).toEqual({ error: 'unsupported runtime' });
    expect(await statusOf(admin.get(`${WORKERS}/coder/loops/custom/`))).toBe(
      400,
    );
    expect(
      await statusOf(
        admin.post(`${WORKERS}/coder/loops/custom/`, { body: REVIEW_MODE }),
      ),
    ).toBe(400);

    const missing = await admin.get(`${WORKERS}/ghost/loops/`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: 'not found' });

    const bad = await admin.get(`${WORKERS}/-bad/loops/`);
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: '非法 Worker 名' });
  });
});

describe('自定义 loop 模式 CRUD', () => {
  it('列表返回完整的模式定义（含 gates）', async () => {
    const reply = await admin.get(CUSTOM);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual([
      {
        id: 'mode-a',
        name: '模式 A',
        slash_command: 'mode-a',
        enabled: true,
        gates: [
          {
            id: 'g1',
            type: 'iteration',
            enabled: true,
            params: { max_iterations: 40 },
          },
        ],
      },
    ]);
  });

  it('新建 → 201，出现在列表与可用模式里', async () => {
    const created = await admin.post(CUSTOM, { body: REVIEW_MODE });
    expect(created.status).toBe(201);
    expect(created.body).toEqual(REVIEW_MODE);

    expect(await ids(CUSTOM)).toEqual(['mode-a', 'review']);
    expect(await ids(LOOPS)).toEqual(['goal', 'mission', 'mode-a', 'review']);
    const listed = await bodyOf(admin.get(LOOPS));
    expect(at(listed, 3)).toEqual({
      id: 'review',
      name: '评审循环',
      slash_command: 'review',
      description: '写完自查一遍',
      source: 'custom',
    });
  });

  it('id 或 slash 命令撞车回 409（含与内置模式相撞）', async () => {
    const sameId = await admin.post(CUSTOM, {
      body: { ...REVIEW_MODE, id: 'mode-a' },
    });
    expect(sameId.status).toBe(409);
    expect(sameId.body).toEqual({ error: 'loop mode "mode-a" already exists' });

    const builtinSlash = await admin.post(CUSTOM, {
      body: { ...REVIEW_MODE, slash_command: 'goal' },
    });
    expect(builtinSlash.status).toBe(409);
    expect(builtinSlash.body).toEqual({
      error: 'slash command "/goal" is already in use',
    });

    expect(
      await statusOf(
        admin.post(CUSTOM, { body: { ...REVIEW_MODE, id: 'mission' } }),
      ),
    ).toBe(409);
    expect(await ids(CUSTOM)).toEqual(['mode-a']);
  });

  it('模式定义不合法回 422', async () => {
    const badId = await admin.post(CUSTOM, {
      body: { ...REVIEW_MODE, id: 'Bad ID' },
    });
    expect(badId.status).toBe(422);
    expect(badId.body).toEqual({
      error: 'invalid loop mode',
      detail: 'id must match ^[a-z0-9_-]+$',
    });

    const noName = await admin.post(CUSTOM, {
      body: { ...REVIEW_MODE, name: ' ' },
    });
    expect(noName.status).toBe(422);
    expect(at(noName.body, 'detail')).toBe('name is required');

    const badGate = await admin.post(CUSTOM, {
      body: { ...REVIEW_MODE, gates: [{ id: 'g', type: 'magic' }] },
    });
    expect(badGate.status).toBe(422);
    expect(at(badGate.body, 'detail')).toBe('unknown gate type: magic');

    expect(await statusOf(admin.post(CUSTOM, { body: 'nope' }))).toBe(422);
    expect(await ids(CUSTOM)).toEqual(['mode-a']);
  });

  it('更新：整体替换；停用后从可用模式里消失；改名读回', async () => {
    const updated = await admin.put(customMode('mode-a'), {
      body: {
        id: 'mode-a',
        name: '模式 A2',
        slash_command: 'mode-a2',
        enabled: false,
      },
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toEqual({
      id: 'mode-a',
      name: '模式 A2',
      slash_command: 'mode-a2',
      enabled: false,
    });
    // 没带 gates → 没有 gates（整体替换，不是合并）。
    expect(await bodyOf(admin.get(CUSTOM))).toEqual([updated.body]);
    expect(await ids(LOOPS)).toEqual(['goal', 'mission']);

    // 自己原来的 slash 命令不算撞车。
    const again = await admin.put(customMode('mode-a'), {
      body: { id: 'mode-a', name: '模式 A3', slash_command: 'mode-a2' },
    });
    expect(again.status).toBe(200);
    expect(await ids(LOOPS)).toEqual(['goal', 'mission', 'mode-a']);
  });

  it('更新的错误：不存在 404、id 与路径不一致 422、撞车 409、路径段非法 400', async () => {
    const missing = await admin.put(customMode('nope'), {
      body: { ...REVIEW_MODE, id: 'nope' },
    });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: 'not found' });

    const mismatch = await admin.put(customMode('mode-a'), {
      body: REVIEW_MODE,
    });
    expect(mismatch.status).toBe(422);
    expect(at(mismatch.body, 'detail')).toBe('body.id must equal the path');

    await admin.post(CUSTOM, { body: REVIEW_MODE });
    const clash = await admin.put(customMode('mode-a'), {
      body: { id: 'mode-a', name: 'x', slash_command: 'review' },
    });
    expect(clash.status).toBe(409);

    const bad = await admin.put(customMode('-bad'), { body: REVIEW_MODE });
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: '非法 loop 模式 ID' });
  });

  it('删除 → 204 空体，列表里没有了；再删 404', async () => {
    const removed = await admin.delete(customMode('mode-a'));
    expect(removed.status).toBe(204);
    expect(removed.text).toBe('');
    expect(await bodyOf(admin.get(CUSTOM))).toEqual([]);
    expect(await ids(LOOPS)).toEqual(['goal', 'mission']);

    const again = await admin.delete(customMode('mode-a'));
    expect(again.status).toBe(404);
    expect(again.body).toEqual({ error: 'not found' });

    // 删掉后同一个 id 可以重新建。
    expect(
      await statusOf(
        admin.post(CUSTOM, {
          body: { id: 'mode-a', name: 'again', slash_command: 'mode-a' },
        }),
      ),
    ).toBe(201);
  });

  it('写操作都按 update 判权（删除也是）：1、2 级 403，读不受限', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const operator = await loginAs(mock.app, 'operator');
    expect(await statusOf(viewer.get(LOOPS))).toBe(200);
    expect(await statusOf(viewer.get(CUSTOM))).toBe(200);
    expect(await statusOf(viewer.get(`${STATUS}?session_id=s`))).toBe(200);

    const create = await operator.post(CUSTOM, { body: REVIEW_MODE });
    expect(create.status).toBe(403);
    expect(create.body).toEqual(denied(2, 'update', 'alpha-lead'));

    const update = await viewer.put(customMode('mode-a'), {
      body: REVIEW_MODE,
    });
    expect(update.status).toBe(403);
    expect(update.body).toEqual(denied(1, 'update', 'alpha-lead'));

    const remove = await operator.delete(customMode('mode-a'));
    expect(remove.status).toBe(403);
    expect(remove.body).toEqual(denied(2, 'update', 'alpha-lead'));

    expect(await ids(CUSTOM)).toEqual(['mode-a']);
  });

  it('controller 不可达：读写都是 502', async () => {
    await admin.call('PATCH', '/__mock/state/system', {
      body: { controller: { healthy: false } },
    });
    expect(await statusOf(admin.get(LOOPS))).toBe(502);
    expect(await statusOf(admin.get(`${STATUS}?session_id=s`))).toBe(502);
    expect(await statusOf(admin.get(CUSTOM))).toBe(502);
    expect(await statusOf(admin.post(CUSTOM, { body: REVIEW_MODE }))).toBe(502);
    expect(
      await statusOf(admin.put(customMode('mode-a'), { body: REVIEW_MODE })),
    ).toBe(502);
    expect(await statusOf(admin.delete(customMode('mode-a')))).toBe(502);
  });
});

describe('内置工具开关', () => {
  it('列表返回 tools 与 total', async () => {
    const reply = await admin.get(TOOLS);
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'total')).toBe(6);
    expect(list(reply.body, 'tools').map((item) => at(item, 'name'))).toEqual([
      'execute_shell_command',
      'read_file',
      'write_file',
      'web_search',
      'spawn_subagent',
      'browser',
    ]);
    expect(at(reply.body, 'tools', 3)).toEqual({
      name: 'web_search',
      enabled: false,
      description: 'Search the web',
      asyncExecution: false,
      requiresConfig: true,
    });
  });

  it('切换 enabled / asyncExecution：返回更新后的条目，再读列表就是新值', async () => {
    const off = await admin.call('PATCH', tool('read_file'), {
      body: { enabled: false },
    });
    expect(off.status).toBe(200);
    expect(off.body).toEqual({
      name: 'read_file',
      enabled: false,
      description: 'Read a file from the workspace',
      asyncExecution: false,
      requiresConfig: false,
    });
    expect(at(await toolNamed('read_file'), 'enabled')).toBe(false);

    const both = await admin.call('PATCH', tool('browser'), {
      body: { enabled: true, asyncExecution: true },
    });
    expect(both.status).toBe(200);
    expect(at(await toolNamed('browser'), 'enabled')).toBe(true);
    expect(at(await toolNamed('browser'), 'asyncExecution')).toBe(true);
    // 别的工具不受影响。
    expect(at(await toolNamed('write_file'), 'enabled')).toBe(true);

    const on = await admin.call('PATCH', tool('read_file'), {
      body: { enabled: true },
    });
    expect(at(on.body, 'enabled')).toBe(true);
    expect(at(await toolNamed('read_file'), 'enabled')).toBe(true);
  });

  it('请求体校验与未知工具', async () => {
    const patch = (name: string, body: unknown) =>
      admin.call('PATCH', tool(name), { body });

    const notObject = await patch('read_file', [true]);
    expect(notObject.status).toBe(400);
    expect(notObject.body).toEqual({ error: 'invalid request body' });

    const unknownField = await patch('read_file', { description: 'x' });
    expect(unknownField.status).toBe(400);
    expect(unknownField.body).toEqual({ error: 'unknown field' });

    const empty = await patch('read_file', {});
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ error: 'no fields to update' });

    const notBoolean = await patch('read_file', { enabled: 'yes' });
    expect(notBoolean.status).toBe(400);
    expect(notBoolean.body).toEqual({ error: 'field must be a boolean' });

    const missing = await patch('teleport', { enabled: true });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: 'tool not found' });

    const badName = await patch('bad-name', { enabled: true });
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法工具名' });

    expect(at(await toolNamed('read_file'), 'enabled')).toBe(true);
  });

  it('不是 qwenpaw 回 400，不存在回 404', async () => {
    const other = await admin.get(`${WORKERS}/tester/tools/`);
    expect(other.status).toBe(400);
    expect(other.body).toEqual({ error: 'unsupported runtime' });
    expect(
      await statusOf(
        admin.call('PATCH', `${WORKERS}/tester/tools/read_file/`, {
          body: { enabled: false },
        }),
      ),
    ).toBe(400);

    const missing = await admin.get(`${WORKERS}/ghost/tools/`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({ error: 'worker not found' });
  });

  it('切换按 update 判权：1、2 级 403 且状态不变', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const operator = await loginAs(mock.app, 'operator');
    expect(await statusOf(viewer.get(TOOLS))).toBe(200);

    const level1 = await viewer.call('PATCH', tool('read_file'), {
      body: { enabled: false },
    });
    expect(level1.status).toBe(403);
    expect(level1.body).toEqual(denied(1, 'update', 'alpha-lead'));
    const level2 = await operator.call('PATCH', tool('read_file'), {
      body: { enabled: false },
    });
    expect(level2.status).toBe(403);
    expect(level2.body).toEqual(denied(2, 'update', 'alpha-lead'));

    expect(at(await toolNamed('read_file'), 'enabled')).toBe(true);
  });

  it('controller 不可达：502', async () => {
    await admin.call('PATCH', '/__mock/state/system', {
      body: { controller: { healthy: false } },
    });
    expect(await statusOf(admin.get(TOOLS))).toBe(502);
    expect(
      await statusOf(
        admin.call('PATCH', tool('read_file'), { body: { enabled: false } }),
      ),
    ).toBe(502);
  });
});
