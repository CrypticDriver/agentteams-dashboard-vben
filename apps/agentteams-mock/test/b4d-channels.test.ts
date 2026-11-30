import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { Buffer } from 'node:buffer';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { at, bodyOf, createTestApp, loginAs, statusOf, text } from './helpers';

const PROXY_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';
const PNG_SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];

const channels = (worker: string, rest = ''): string =>
  `/api/agentteams/workers/${worker}/channels/${rest}`;

let mock: MockAppInstance;
let admin: Client;
let operator: Client;
let viewer: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
  operator = await loginAs(mock.app, 'operator');
  viewer = await loginAs(mock.app, 'viewer');
});

afterEach(() => {
  mock.ctx.reset();
});

function denied(level: number, worker: string): unknown {
  return {
    success: false,
    error: `权限等级 ${level} 不允许 "update" 操作`,
    action: 'update',
    resourceType: 'worker',
    resourceName: worker,
  };
}

async function patchRuntime(body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/workerRuntime', {
    body,
  });
  expect(reply.status).toBe(200);
}

function auditActions(): string[] {
  return mock.ctx.state.governance.audit.events
    .filter((event) => !event.id.startsWith('audit-seed-'))
    .map(
      (event) => `${event.entity_type}:${event.entity_name}:${event.action}`,
    );
}

describe('频道列表 / 类型 / schema', () => {
  it('列表带 isBuiltin 标记、密钥原文，并带代理固定头', async () => {
    const reply = await viewer.get(channels('alpha-lead'));
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toContain('application/json');
    expect(reply.headers.get('cache-control')).toBe(PROXY_CACHE);
    expect(reply.body).toEqual({
      console: { enabled: true, isBuiltin: true },
      matrix: { enabled: true, isBuiltin: true },
      qq: { enabled: true, app_id: '123', client_secret: 's3cret' },
      feishu: { enabled: false, app_id: '', app_secret: '', domain: 'feishu' },
      dingtalk: {
        enabled: false,
        client_id: 'cid1',
        client_secret: 'cs',
        isBuiltin: true,
      },
    });
  });

  it('types 是字符串数组，schemas 按频道 key 给出字段定义', async () => {
    expect(await bodyOf(admin.get(channels('alpha-lead', 'types/')))).toEqual([
      'console',
      'matrix',
      'qq',
      'feishu',
      'dingtalk',
    ]);
    const schemas = await admin.get(channels('alpha-lead', 'schemas/'));
    expect(schemas.status).toBe(200);
    expect(text(schemas.body, 'qq', 'label')).toBe('QQ');
    expect(at(schemas.body, 'qq', 'config_fields', 1)).toEqual({
      name: 'app_id',
      label: 'App ID',
      type: 'text',
      required: true,
    });
  });

  it('其它 qwenpaw Worker 首次访问时得到一份缺省频道面', async () => {
    const reply = await admin.get(channels('night-owl'));
    expect(reply.status).toBe(200);
    expect(at(reply.body, 'qq')).toEqual({
      enabled: false,
      app_id: '',
      client_secret: '',
    });
    expect(at(reply.body, 'console')).toEqual({
      enabled: true,
      isBuiltin: true,
    });
  });
});

describe('单频道读写', () => {
  it('单频道读回不带 isBuiltin、不打码', async () => {
    expect(await bodyOf(admin.get(channels('alpha-lead', 'qq/')))).toEqual({
      enabled: true,
      app_id: '123',
      client_secret: 's3cret',
    });
    expect(
      await bodyOf(admin.get(channels('alpha-lead', 'dingtalk/'))),
    ).toEqual({ enabled: false, client_id: 'cid1', client_secret: 'cs' });
  });

  it('pUT 整对象替换：剥掉 isBuiltin，之后的单读与列表都读到新值', async () => {
    const saved = await admin.put(channels('alpha-lead', 'qq/'), {
      body: {
        enabled: true,
        app_id: '999',
        client_secret: 'n3w-secret',
        bot_prefix: '/',
        isBuiltin: true,
      },
    });
    expect(saved.status).toBe(200);
    expect(saved.headers.get('x-agentteams-minio-persisted')).toBe('true');
    const expected = {
      enabled: true,
      app_id: '999',
      client_secret: 'n3w-secret',
      bot_prefix: '/',
    };
    expect(saved.body).toEqual(expected);
    expect(await bodyOf(admin.get(channels('alpha-lead', 'qq/')))).toEqual(
      expected,
    );
    const listed = await admin.get(channels('alpha-lead'));
    expect(at(listed.body, 'qq')).toEqual(expected);

    // 再存一次只带一个字段：其余字段不保留。
    await admin.put(channels('alpha-lead', 'qq/'), {
      body: { enabled: false },
    });
    expect(await bodyOf(admin.get(channels('alpha-lead', 'qq/')))).toEqual({
      enabled: false,
    });
  });

  it('内置频道保存后列表里仍带 isBuiltin', async () => {
    await admin.put(channels('alpha-lead', 'dingtalk/'), {
      body: { enabled: true, client_id: 'cid2', client_secret: 'x' },
    });
    const listed = await admin.get(channels('alpha-lead'));
    expect(at(listed.body, 'dingtalk')).toEqual({
      enabled: true,
      client_id: 'cid2',
      client_secret: 'x',
      isBuiltin: true,
    });
  });

  it('pUT 的 body 校验与未知频道', async () => {
    const empty = await admin.put(channels('alpha-lead', 'qq/'));
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ message: 'request body is required' });

    const array = await admin.put(channels('alpha-lead', 'qq/'), {
      body: [1],
    });
    expect(array.status).toBe(400);
    expect(array.body).toEqual({
      message: 'channel config must be a JSON object',
    });

    const unknown = await admin.put(channels('alpha-lead', 'telegram/'), {
      body: { enabled: true },
    });
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({ detail: 'Channel not found: telegram' });
    expect(
      await bodyOf(admin.get(channels('alpha-lead', 'telegram/'))),
    ).toEqual({ detail: 'Channel not found: telegram' });
  });

  it('只读 / L2 账号保存被等级门拒绝，body 逐字一致，数据不变', async () => {
    const byViewer = await viewer.put(channels('alpha-lead', 'qq/'), {
      body: { enabled: false },
    });
    expect(byViewer.status).toBe(403);
    expect(byViewer.body).toEqual(denied(1, 'alpha-lead'));

    const byOperator = await operator.put(channels('alpha-lead', 'qq/'), {
      body: { enabled: false },
    });
    expect(byOperator.status).toBe(403);
    expect(byOperator.body).toEqual(denied(2, 'alpha-lead'));

    expect(await bodyOf(viewer.get(channels('alpha-lead', 'qq/')))).toEqual({
      enabled: true,
      app_id: '123',
      client_secret: 's3cret',
    });
  });
});

describe('校验顺序与不支持的端点', () => {
  it('名称 → 路径段 → 端点白名单，都先于等级门', async () => {
    const badName = await viewer.put(
      '/api/agentteams/workers/bad%20name/channels/qq/',
      { body: {} },
    );
    expect(badName.status).toBe(400);
    expect(badName.body).toEqual({ error: '非法 Worker 名' });

    const badSegment = await viewer.get(channels('alpha-lead', 'a%20b/'));
    expect(badSegment.status).toBe(400);
    expect(badSegment.body).toEqual({ error: '非法路径段' });

    const badPost = await viewer.post(channels('alpha-lead', 'qq/a%20b/'));
    expect(badPost.status).toBe(400);
    expect(badPost.body).toEqual({ error: '非法路径段' });

    const unsupported = { error: '不支持的端点' };
    expect(
      await bodyOf(viewer.get(channels('alpha-lead', 'qq/restart/'))),
    ).toEqual(unsupported);
    expect(
      await bodyOf(viewer.get(channels('alpha-lead', 'qq/qrcode/extra/'))),
    ).toEqual(unsupported);
    expect(
      await bodyOf(viewer.get(channels('alpha-lead', 'types/extra/'))),
    ).toEqual(unsupported);
    expect(
      await bodyOf(viewer.post(channels('alpha-lead', 'qq/health/'))),
    ).toEqual(unsupported);
    expect(
      await bodyOf(viewer.put(channels('alpha-lead', 'qq/health/'))),
    ).toEqual(unsupported);
    expect(await bodyOf(viewer.put(channels('alpha-lead')))).toEqual(
      unsupported,
    );
    // 源：POST 的段数不是 2 一律「非法路径段」。
    expect(await bodyOf(viewer.post(channels('alpha-lead', 'qq/')))).toEqual({
      error: '非法路径段',
    });
    expect(await bodyOf(viewer.post(channels('alpha-lead')))).toEqual({
      error: '非法路径段',
    });
    // 本地校验结束的写请求不记审计。
    expect(auditActions()).toEqual([]);
  });

  it('非 qwenpaw、未知 Worker、Controller 不可达', async () => {
    const coder = await admin.get(channels('coder'));
    expect(coder.status).toBe(404);
    expect(coder.body).toEqual({ detail: 'not found' });
    expect(await statusOf(admin.get(channels('coder', 'types/')))).toBe(404);
    expect(
      await statusOf(admin.put(channels('coder', 'qq/'), { body: {} })),
    ).toBe(404);

    const ghost = await admin.get(channels('ghost'));
    expect(ghost.status).toBe(404);
    expect(ghost.body).toEqual({ message: 'worker not found' });

    await admin.post('/__mock/deployment', {
      body: { controllerHealthy: false },
    });
    const down = await admin.get(channels('alpha-lead'));
    expect(down.status).toBe(502);
    expect(text(down.body, 'error')).toContain('后端地址全部不可达');
  });
});

describe('健康检查 / 重启 / 冲突检查', () => {
  it('health：预置的不健康、已启用 → healthy、未启用 → disabled', async () => {
    expect(
      await bodyOf(viewer.get(channels('alpha-lead', 'qq/health/'))),
    ).toEqual({
      channel: 'qq',
      status: 'unhealthy',
      detail: 'websocket closed: 4004 invalid token',
    });
    expect(
      await bodyOf(viewer.get(channels('alpha-lead', 'console/health/'))),
    ).toEqual({ channel: 'console', status: 'healthy', detail: '' });
    expect(
      await bodyOf(viewer.get(channels('alpha-lead', 'feishu/health/'))),
    ).toEqual({ channel: 'feishu', status: 'disabled', detail: '' });
    expect(
      await statusOf(viewer.get(channels('alpha-lead', 'telegram/health/'))),
    ).toBe(404);
  });

  it('restart 清掉不健康状态；保存配置同样清掉', async () => {
    const restarted = await admin.post(channels('alpha-lead', 'qq/restart/'));
    expect(restarted.status).toBe(200);
    expect(restarted.body).toEqual({
      channel: 'qq',
      status: 'restarted',
      detail: '',
    });
    expect(
      text(
        await bodyOf(admin.get(channels('alpha-lead', 'qq/health/'))),
        'status',
      ),
    ).toBe('healthy');

    await patchRuntime({
      workers: {
        'alpha-lead': {
          channels: {
            healthOverride: {
              qq: { channel: 'qq', status: 'unhealthy', detail: 'again' },
            },
          },
        },
      },
    });
    expect(
      text(
        await bodyOf(admin.get(channels('alpha-lead', 'qq/health/'))),
        'detail',
      ),
    ).toBe('again');
    await admin.put(channels('alpha-lead', 'qq/'), {
      body: { enabled: false },
    });
    expect(
      await bodyOf(admin.get(channels('alpha-lead', 'qq/health/'))),
    ).toEqual({ channel: 'qq', status: 'disabled', detail: '' });
  });

  it('restart / conflict-check 需要 update 权限', async () => {
    const restart = await operator.post(channels('alpha-lead', 'qq/restart/'));
    expect(restart.status).toBe(403);
    expect(restart.body).toEqual(denied(2, 'alpha-lead'));
    const conflict = await viewer.post(
      channels('alpha-lead', 'qq/conflict-check/'),
      { body: {} },
    );
    expect(conflict.status).toBe(403);
    expect(conflict.body).toEqual(denied(1, 'alpha-lead'));
  });

  it('conflict-check：另一个 qwenpaw Worker 已用同一 Bot 身份时报冲突', async () => {
    const clean = await admin.post(
      channels('alpha-lead', 'qq/conflict-check/'),
      { body: { enabled: true, app_id: '123' } },
    );
    expect(clean.status).toBe(200);
    expect(clean.body).toEqual({ conflict: false, agents: [] });

    await admin.put(channels('night-owl', 'qq/'), {
      body: { enabled: true, app_id: '123', client_secret: 'zzz' },
    });
    expect(
      await bodyOf(
        admin.post(channels('alpha-lead', 'qq/conflict-check/'), {
          body: { enabled: true, app_id: '123' },
        }),
      ),
    ).toEqual({
      conflict: true,
      agents: [{ agent_id: 'night-owl', agent_name: 'night-owl' }],
    });
    expect(
      await bodyOf(
        admin.post(channels('alpha-lead', 'qq/conflict-check/'), {
          body: { enabled: true, app_id: 'other' },
        }),
      ),
    ).toEqual({ conflict: false, agents: [] });
  });

  it('写操作经代理：保存 / 重启 / 冲突检查各记一条审计', async () => {
    await admin.put(channels('alpha-lead', 'qq/'), {
      body: { enabled: true },
    });
    await admin.post(channels('alpha-lead', 'qq/restart/'));
    await admin.post(channels('alpha-lead', 'qq/conflict-check/'), {
      body: {},
    });
    expect(auditActions()).toEqual([
      'worker:alpha-lead:qq',
      'worker:alpha-lead:restart',
      'worker:alpha-lead:conflict-check',
    ]);
  });
});

describe('扫码登录', () => {
  it('取码 → 两次 waiting → success 带凭据；token 逐次递增', async () => {
    const started = await admin.get(channels('alpha-lead', 'dingtalk/qrcode/'));
    expect(started.status).toBe(200);
    expect(text(started.body, 'poll_token')).toBe('qr-1');
    const png = Buffer.from(text(started.body, 'qrcode_img'), 'base64');
    expect([...png.subarray(0, 8)]).toEqual(PNG_SIGNATURE);

    const poll = (token: string) =>
      bodyOf(
        admin.get(
          `${channels('alpha-lead', 'dingtalk/qrcode/status/')}?token=${token}`,
        ),
      );
    expect(await poll('qr-1')).toEqual({ status: 'waiting', credentials: {} });
    expect(await poll('qr-1')).toEqual({ status: 'waiting', credentials: {} });
    expect(await poll('qr-1')).toEqual({
      status: 'success',
      credentials: { app_id: 'newid' },
    });

    const again = await admin.get(channels('alpha-lead', 'dingtalk/qrcode/'));
    expect(text(again.body, 'poll_token')).toBe('qr-2');
    expect(text(again.body, 'qrcode_img')).not.toBe(
      text(started.body, 'qrcode_img'),
    );
  });

  it('缺 token、未知 token、别的频道的 token、不支持扫码的频道', async () => {
    const status = channels('alpha-lead', 'dingtalk/qrcode/status/');
    const missing = await admin.get(status);
    expect(missing.status).toBe(400);
    expect(missing.body).toEqual({ message: 'token is required' });
    expect(await bodyOf(admin.get(`${status}?token=nope`))).toEqual({
      status: 'expired',
      credentials: {},
    });

    await admin.get(channels('alpha-lead', 'qq/qrcode/'));
    expect(await bodyOf(admin.get(`${status}?token=qr-1`))).toEqual({
      status: 'expired',
      credentials: {},
    });

    const unsupported = await admin.get(
      channels('alpha-lead', 'matrix/qrcode/'),
    );
    expect(unsupported.status).toBe(404);
    expect(unsupported.body).toEqual({
      detail: 'QR code login is not supported for channel: matrix',
    });
  });

  it('开关：轮询次数与终态可经 /__mock/state/workerRuntime 调', async () => {
    await patchRuntime({ toggles: { qrOutcome: 'fail', qrWaitingPolls: 0 } });
    await admin.get(channels('alpha-lead', 'feishu/qrcode/'));
    expect(
      await bodyOf(
        admin.get(
          `${channels('alpha-lead', 'feishu/qrcode/status/')}?token=qr-1`,
        ),
      ),
    ).toEqual({ status: 'fail', credentials: {} });
  });
});
