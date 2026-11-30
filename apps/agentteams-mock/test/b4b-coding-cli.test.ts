import type { MockAppInstance } from '../src/app';
import type { Client, Reply } from './helpers';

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
const cli = (worker: string, rest = ''): string =>
  `${WORKERS}/${worker}/coding-cli/${rest}`;
const PROBE = cli('alpha-lead');
const settings = (id: string, worker = 'alpha-lead'): string =>
  cli(worker, `${id}/settings/`);
const install = (id: string, worker = 'alpha-lead'): string =>
  cli(worker, `${id}/install/`);
const task = (id: string, taskId: string, worker = 'alpha-lead'): string =>
  cli(worker, `${id}/install/${taskId}/`);

const REDACTED = { redacted: true, has_value: true };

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

async function setSwitches(switches: Record<string, unknown>): Promise<void> {
  const reply = await admin.call('PATCH', '/__mock/state/workerConfig', {
    body: { switches },
  });
  expect(reply.status).toBe(200);
}

/** 落盘的 settings 原文（不脱敏），从控制面读。 */
async function stored(worker: string, id: string): Promise<unknown> {
  const slice = await admin.get('/__mock/state/workerConfig');
  return at(slice.body, 'state', 'codingCli', worker, 'settings', id);
}

/** 探测结果里某个 CLI 的条目（`{clis:[…]}` 形状）。 */
async function probed(id: string): Promise<unknown> {
  const body = await bodyOf(admin.get(PROBE));
  return list(body, 'clis').find((item) => at(item, 'id') === id);
}

/** 发起安装 / 卸载，返回 task_id。 */
async function start(id: string, body: unknown): Promise<string> {
  const reply = await admin.post(install(id), { body });
  expect(reply.status).toBe(202);
  expect(at(reply.body, 'state')).toBe('running');
  return text(reply.body, 'task_id');
}

function poll(id: string, taskId: string): Promise<Reply> {
  return admin.get(task(id, taskId));
}

describe('coding-cli 探测', () => {
  it('`{clis:[…]}` 形状：安装状态、版本与 auth_configured', async () => {
    const reply = await admin.get(PROBE);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).toContain('no-store');
    expect(reply.body).toEqual({
      clis: [
        {
          id: 'qwen-code',
          installed: true,
          version: '0.25.0',
          auth_configured: true,
        },
        { id: 'opencode', installed: false, auth_configured: false },
        {
          id: 'qoder',
          installed: true,
          version: '1.2.3',
          auth_configured: true,
        },
      ],
    });
  });

  it('以 CLI id 为键的形状（真实 Controller），鉴权来自环境变量', async () => {
    const reply = await admin.get(cli('coder'));
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      'qwen-code': { cli: 'qwen-code', installed: false },
      opencode: { cli: 'opencode', installed: false },
      qoder: {
        cli: 'qoder',
        installed: true,
        version: '1.1.71',
        auth: { configured: true, method: 'env' },
      },
    });
  });

  it('不支持的 Worker 回 404（面板据此显示「暂不可用」）；开关可以放开', async () => {
    const reply = await admin.get(cli('reviewer'));
    expect(reply.status).toBe(404);
    expect(reply.body).toEqual({ detail: 'not found' });
    expect(await statusOf(admin.get(settings('qoder', 'reviewer')))).toBe(404);
    expect(await statusOf(admin.get(cli('ghost')))).toBe(404);

    await setSwitches({ codingCliUnavailable: [] });
    const opened = await admin.get(cli('reviewer'));
    expect(opened.status).toBe(200);
    expect(at(opened.body, 'qoder')).toEqual({
      cli: 'qoder',
      installed: false,
    });
  });

  it('名字非法是 BFF 的 400', async () => {
    const bad = await admin.get(cli('-bad'));
    expect(bad.status).toBe(400);
    expect(bad.body).toEqual({ error: '非法 Worker 名' });
  });
});

describe('coding-cli settings', () => {
  it('读取：密钥叶子脱敏成 `{redacted, has_value}`，其余原样', async () => {
    const reply = await admin.get(settings('qwen-code'));
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      cli: 'qwen-code',
      path: '/root/.qwen/settings.json',
      exists: true,
      settings: {
        model: { name: 'qwen3-coder-plus' },
        voiceModel: '',
        security: { auth: { apiKey: REDACTED } },
      },
    });
    expect(reply.text).not.toContain('sk-mock');
  });

  it('文件不存在：exists=false、settings 为空对象', async () => {
    expect(await bodyOf(admin.get(settings('opencode')))).toEqual({
      cli: 'opencode',
      path: '/root/.config/opencode/opencode.json',
      exists: false,
      settings: {},
    });
  });

  it('字符串形态的 model（另一份夹具）', async () => {
    expect(await bodyOf(admin.get(settings('qoder', 'coder')))).toEqual({
      cli: 'qoder',
      path: '/root/.qoder/settings.json',
      exists: true,
      settings: { model: 'qwen3-coder' },
    });
  });

  it('保存：深合并、不删键，`***` 保留原密钥，再读就是新值', async () => {
    const saved = await admin.put(settings('qwen-code'), {
      body: {
        model: { name: 'qwen3-max' },
        security: { auth: { apiKey: '***' } },
        ui: { theme: 'dark' },
      },
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toEqual({ ok: true });

    expect(await bodyOf(admin.get(settings('qwen-code')))).toEqual({
      cli: 'qwen-code',
      path: '/root/.qwen/settings.json',
      exists: true,
      settings: {
        model: { name: 'qwen3-max' },
        voiceModel: '',
        security: { auth: { apiKey: REDACTED } },
        ui: { theme: 'dark' },
      },
    });
    expect(
      at(await stored('alpha-lead', 'qwen-code'), 'settings', 'security'),
    ).toEqual({ auth: { apiKey: 'sk-mock-qwen-code' } });
  });

  it('换密钥：落盘是新值，读回仍脱敏；原样送回脱敏占位不覆盖', async () => {
    await admin.put(settings('qwen-code'), {
      body: { security: { auth: { apiKey: 'sk-new' } } },
    });
    expect(
      at(
        await stored('alpha-lead', 'qwen-code'),
        'settings',
        'security',
        'auth',
        'apiKey',
      ),
    ).toBe('sk-new');

    await admin.put(settings('qwen-code'), {
      body: { security: { auth: { apiKey: REDACTED } } },
    });
    expect(
      at(
        await stored('alpha-lead', 'qwen-code'),
        'settings',
        'security',
        'auth',
        'apiKey',
      ),
    ).toBe('sk-new');
    expect(
      at(
        await bodyOf(admin.get(settings('qwen-code'))),
        'settings',
        'security',
        'auth',
        'apiKey',
      ),
    ).toEqual(REDACTED);
  });

  it('清空密钥后 has_value=false，探测的 auth_configured 跟着变', async () => {
    await admin.put(settings('qwen-code'), {
      body: { security: { auth: { apiKey: '' } } },
    });
    expect(
      at(
        await bodyOf(admin.get(settings('qwen-code'))),
        'settings',
        'security',
        'auth',
        'apiKey',
      ),
    ).toEqual({ redacted: true, has_value: false });
    expect(at(await probed('qwen-code'), 'auth_configured')).toBe(false);
  });

  it('给没有 settings 文件的 CLI 存：文件出现，鉴权变成已配置', async () => {
    expect(at(await probed('opencode'), 'auth_configured')).toBe(false);
    const saved = await admin.put(settings('opencode'), {
      body: { provider: { api_key: 'sk-oc' }, model: 'qwen3-coder' },
    });
    expect(saved.status).toBe(200);
    expect(await bodyOf(admin.get(settings('opencode')))).toEqual({
      cli: 'opencode',
      path: '/root/.config/opencode/opencode.json',
      exists: true,
      settings: { provider: { api_key: REDACTED }, model: 'qwen3-coder' },
    });
    expect(at(await probed('opencode'), 'auth_configured')).toBe(true);

    // 另一种探测形状：method 是 settings。
    await admin.put(settings('opencode', 'coder'), {
      body: { provider: { api_key: 'sk-oc' } },
    });
    expect(at(await bodyOf(admin.get(cli('coder'))), 'opencode')).toEqual({
      cli: 'opencode',
      installed: false,
      auth: { configured: true, method: 'settings' },
    });
  });

  it('请求体不是对象回 400，不落盘', async () => {
    const reply = await admin.put(settings('opencode'), { body: ['x'] });
    expect(reply.status).toBe(400);
    expect(reply.body).toEqual({ error: 'settings patch must be an object' });
    expect(at(await stored('alpha-lead', 'opencode'), 'exists')).toBe(false);
  });
});

describe('coding-cli 安装任务', () => {
  it('发起 → 202 + task_id；轮询 running → done；探测显示已安装', async () => {
    const reply = await admin.post(install('opencode'), {
      body: { action: 'install' },
    });
    expect(reply.status).toBe(202);
    expect(reply.body).toEqual({
      task_id: 'opencode-install-1',
      state: 'running',
    });
    expect(at(await probed('opencode'), 'installed')).toBe(false);

    const first = await poll('opencode', 'opencode-install-1');
    expect(first.status).toBe(200);
    expect(first.body).toEqual({
      task_id: 'opencode-install-1',
      state: 'running',
    });
    const second = await poll('opencode', 'opencode-install-1');
    expect(second.body).toEqual({
      task_id: 'opencode-install-1',
      state: 'done',
      exit_code: 0,
    });
    expect(await probed('opencode')).toEqual({
      id: 'opencode',
      installed: true,
      version: '0.9.0',
      auth_configured: false,
    });
    // 完成后继续轮询结果不变。
    expect(
      at(await bodyOf(poll('opencode', 'opencode-install-1')), 'state'),
    ).toBe('done');
  });

  it('指定版本：装上的就是那个版本（也用于升级）', async () => {
    const taskId = await start('qwen-code', {
      action: 'install',
      version: '0.26.1',
    });
    await poll('qwen-code', taskId);
    await poll('qwen-code', taskId);
    expect(at(await probed('qwen-code'), 'version')).toBe('0.26.1');
    expect(at(await probed('qwen-code'), 'auth_configured')).toBe(true);
  });

  it('同一个 CLI 有任务在跑时再发起回 409 busy；别的 CLI 不受影响；跑完可以再来', async () => {
    const taskId = await start('opencode', { action: 'install' });
    const busy = await admin.post(install('opencode'), {
      body: { action: 'uninstall' },
    });
    expect(busy.status).toBe(409);
    expect(busy.body).toEqual({ error: 'busy' });
    expect(await start('qoder', { action: 'install' })).toBe('qoder-install-2');

    await poll('opencode', taskId);
    await poll('opencode', taskId);
    expect(await start('opencode', { action: 'uninstall' })).toBe(
      'opencode-uninstall-3',
    );
  });

  it('失败版本：任务 failed，带 exit_code 与 stderr_tail，安装状态不变', async () => {
    const taskId = await start('opencode', {
      action: 'install',
      version: '0.0.0-fail',
    });
    await poll('opencode', taskId);
    const done = await poll('opencode', taskId);
    expect(done.body).toEqual({
      task_id: taskId,
      state: 'failed',
      exit_code: 1,
      stderr_tail: 'npm ETARGET',
    });
    expect(at(await probed('opencode'), 'installed')).toBe(false);
  });

  it('卸载：装的没了、版本没了，已保存的鉴权还在', async () => {
    const taskId = await start('qoder', { action: 'uninstall' });
    await poll('qoder', taskId);
    const done = await poll('qoder', taskId);
    expect(at(done.body, 'state')).toBe('done');
    expect(await probed('qoder')).toEqual({
      id: 'qoder',
      installed: false,
      auth_configured: true,
    });
    expect(at(await stored('alpha-lead', 'qoder'), 'exists')).toBe(true);
  });

  it('不轮询也会完成：模拟时钟过了 installDurationMs 就落地', async () => {
    const taskId = await start('opencode', { action: 'install' });
    await admin.post('/__mock/clock', { body: { advance_ms: 2999 } });
    expect(at(await probed('opencode'), 'installed')).toBe(false);
    await admin.post('/__mock/clock', { body: { advance_ms: 1 } });
    expect(at(await probed('opencode'), 'installed')).toBe(true);
    expect(await bodyOf(poll('opencode', taskId))).toEqual({
      task_id: taskId,
      state: 'done',
      exit_code: 0,
    });
  });

  it('installPollsToDone 开关控制要轮询几次', async () => {
    await setSwitches({ installPollsToDone: 4 });
    const taskId = await start('opencode', { action: 'install' });
    const states: string[] = [];
    for (let index = 0; index < 4; index += 1) {
      states.push(text(await bodyOf(poll('opencode', taskId)), 'state'));
    }
    expect(states).toEqual(['running', 'running', 'running', 'done']);
  });

  it('请求体校验；未知任务、别的 CLI / Worker 的任务都是 404', async () => {
    const noAction = await admin.post(install('opencode'), { body: {} });
    expect(noAction.status).toBe(400);
    expect(noAction.body).toEqual({
      error: 'action must be "install" or "uninstall"',
    });
    const badVersion = await admin.post(install('opencode'), {
      body: { action: 'install', version: 3 },
    });
    expect(badVersion.status).toBe(400);

    const taskId = await start('opencode', { action: 'install' });
    const unknown = await poll('opencode', 'opencode-install-99');
    expect(unknown.status).toBe(404);
    expect(unknown.body).toEqual({ error: 'task not found' });
    expect(await statusOf(poll('qoder', taskId))).toBe(404);
    expect(await statusOf(admin.get(task('opencode', taskId, 'coder')))).toBe(
      404,
    );
    // 上面几次 404 不算轮询。
    expect(at(await bodyOf(poll('opencode', taskId)), 'state')).toBe('running');
  });
});

describe('coding-cli 路径白名单与权限', () => {
  it('不在白名单的路径 / 方法回 400「不支持的端点」', async () => {
    const unsupported = { error: '不支持的端点' };
    const cases: Promise<Reply>[] = [
      admin.get(cli('alpha-lead', 'qoder/')),
      admin.get(cli('alpha-lead', 'cursor/settings/')),
      admin.get(cli('alpha-lead', 'qoder/logs/')),
      admin.get(cli('alpha-lead', 'qoder/install/')),
      admin.get(cli('alpha-lead', 'qoder/install/t1/extra/')),
      admin.put(install('qoder'), { body: {} }),
      admin.put(task('qoder', 't1'), { body: {} }),
      admin.post(settings('qoder'), { body: {} }),
      admin.post(task('qoder', 't1'), { body: {} }),
    ];
    const replies = await Promise.all(cases);
    expect(replies.map((reply) => reply.status)).toEqual(cases.map(() => 400));
    expect(replies.map((reply) => reply.body)).toEqual(
      cases.map(() => unsupported),
    );
  });

  it('路径段与任务 ID 的字符校验', async () => {
    const segment = await admin.get(cli('alpha-lead', '-x/settings/'));
    expect(segment.status).toBe(400);
    expect(segment.body).toEqual({ error: '非法路径段' });

    const taskId = await admin.get(task('qoder', 'bad~id'));
    expect(taskId.status).toBe(400);
    expect(taskId.body).toEqual({ error: '非法任务 ID' });

    // 任务 ID 允许 `+`、`=`、`:`（URL 编码后传）：过了校验才到「任务不存在」。
    const encoded = await admin.get(task('qoder', 'abc%2Bdef%3D'));
    expect(encoded.status).toBe(404);
    expect(encoded.body).toEqual({ error: 'task not found' });
    expect(await statusOf(admin.get(task('qoder', 'a:b.c')))).toBe(404);

    const worker = await admin.get(cli('-bad', 'qoder/settings/'));
    expect(worker.status).toBe(400);
    expect(worker.body).toEqual({ error: '非法 Worker 名' });
  });

  it('写入按 update 判权：1、2 级 403，读不受限；端点校验先于等级门', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const operator = await loginAs(mock.app, 'operator');
    expect(await statusOf(viewer.get(PROBE))).toBe(200);
    expect(await statusOf(viewer.get(settings('qoder')))).toBe(200);

    const save = await operator.put(settings('qoder'), {
      body: { model: { name: 'x' } },
    });
    expect(save.status).toBe(403);
    expect(save.body).toEqual(denied(2, 'update', 'alpha-lead'));

    const run = await viewer.post(install('opencode'), {
      body: { action: 'install' },
    });
    expect(run.status).toBe(403);
    expect(run.body).toEqual(denied(1, 'update', 'alpha-lead'));

    expect(await statusOf(viewer.put(install('qoder'), { body: {} }))).toBe(
      400,
    );
    expect(
      at(await stored('alpha-lead', 'qoder'), 'settings', 'model'),
    ).toEqual({ name: 'qwen3-coder' });
    expect(at(await probed('opencode'), 'installed')).toBe(false);
  });

  it('controller 不可达：502', async () => {
    const taskId = await start('opencode', { action: 'install' });
    await admin.call('PATCH', '/__mock/state/system', {
      body: { controller: { healthy: false } },
    });
    expect(await statusOf(admin.get(PROBE))).toBe(502);
    expect(await statusOf(admin.get(settings('qoder')))).toBe(502);
    expect(await statusOf(admin.put(settings('qoder'), { body: {} }))).toBe(
      502,
    );
    expect(
      await statusOf(
        admin.post(install('qoder'), { body: { action: 'install' } }),
      ),
    ).toBe(502);
    expect(await statusOf(poll('opencode', taskId))).toBe(502);
  });
});
