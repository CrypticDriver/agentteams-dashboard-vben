import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  at,
  bodyOf,
  Client as Browser,
  createTestApp,
  list,
  loginAs,
  statusOf,
  textOf,
  waitFor,
} from './helpers';

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

async function control(path: string, body: unknown): Promise<void> {
  const reply = await admin.post(path, { body });
  expect(reply.status).toBe(200);
}

function pluginZip(
  manifest: Record<string, unknown>,
  files?: Record<string, string>,
): FormData {
  const contents = files ?? { 'dist/main.js': 'export default {};' };
  const entries: Record<string, Uint8Array> = {
    'plugin.json': strToU8(JSON.stringify(manifest)),
  };
  for (const [name, content] of Object.entries(contents)) {
    entries[name] = strToU8(content);
  }
  const form = new FormData();
  form.set(
    'file',
    new File([zipSync(entries)], 'plugin.zip', { type: 'application/zip' }),
  );
  return form;
}

describe('/api/agentteams 系统端点', () => {
  it('healthz 是 text/plain 的 ok（不需要登录、不缓存）；status 同样是文本', async () => {
    const anonymous = new Browser(mock.app);
    const healthz = await anonymous.get('/api/agentteams/healthz/');
    expect(healthz.status).toBe(200);
    expect(healthz.text).toBe('ok');
    expect(healthz.headers.get('content-type')).toContain('text/plain');
    expect(healthz.headers.get('cache-control')).toContain('no-store');

    const status = await admin.get('/api/agentteams/status/');
    expect(status.text).toBe('ok');
    expect(status.headers.get('content-type')).toContain('text/plain');
  });

  it('部署形态：embedded ↔ k8s 切换后 mode / version / cluster-status 一起变', async () => {
    expect(await bodyOf(admin.get('/api/agentteams/mode/'))).toEqual({
      mode: 'embedded',
      source: 'filesystem',
      authMode: 'stateful',
    });
    expect(await bodyOf(admin.get('/api/agentteams/version/'))).toEqual({
      controller: '1.4.1',
      kubeMode: 'embedded',
    });
    expect(await bodyOf(admin.get('/api/agentteams/cluster-status/'))).toEqual({
      kubeMode: 'embedded',
      totalWorkers: 12,
      totalTeams: 4,
      totalHumans: 13,
    });

    await control('/__mock/deployment', { mode: 'k8s', source: 'env' });
    expect(await bodyOf(admin.get('/api/agentteams/mode/'))).toEqual({
      mode: 'k8s',
      source: 'env',
      authMode: 'stateful',
    });
    expect(
      at(await bodyOf(admin.get('/api/agentteams/version/')), 'kubeMode'),
    ).toBe('incluster');
    expect(
      at(
        await bodyOf(admin.get('/api/agentteams/cluster-status/')),
        'kubeMode',
      ),
    ).toBe('incluster');
  });

  it('cluster-status 在资源 slice 就位后按实际集合计数（B4 的接入点）', async () => {
    const patched = await admin.call('PATCH', '/__mock/state/resources', {
      body: {
        workers: [{ name: 'a' }, { name: 'b' }],
        teams: { alpha: {} },
        humans: [],
      },
    });
    expect(patched.status).toBe(200);
    expect(await bodyOf(admin.get('/api/agentteams/cluster-status/'))).toEqual({
      kubeMode: 'embedded',
      totalWorkers: 2,
      totalTeams: 4,
      totalHumans: 13,
    });
  });

  it('controller 不可达：502 体与源一致，healthz / status / version 各自的形状', async () => {
    await control('/__mock/deployment', { controllerHealthy: false });
    const version = await admin.get('/api/agentteams/version/');
    expect(version.status).toBe(502);
    expect(version.body).toEqual({
      error: '后端地址全部不可达 (all 1 backend address(es) unreachable)',
      details: [
        { url: 'http://agentteams-controller:8090', error: 'fetch failed' },
      ],
    });
    expect(await statusOf(admin.get('/api/agentteams/healthz/'))).toBe(502);
    const status = await admin.get('/api/agentteams/status/');
    expect(status.status).toBe(502);
    expect(status.body).toEqual({
      status: 'unhealthy',
      controllerUrl: 'http://agentteams-controller:8090',
    });

    await control('/__mock/deployment', { controllerHealthy: true });
    expect(await statusOf(admin.get('/api/agentteams/version/'))).toBe(200);
  });
});

describe('setup 状态机', () => {
  it('setupRequired → 提交 → 不再需要；降级与出错分支', async () => {
    await control('/__mock/setup', { setupRequired: true });
    expect(await bodyOf(admin.get('/api/agentteams/setup/status/'))).toEqual({
      setupRequired: true,
    });

    const invalid = await admin.post('/api/agentteams/setup/', {
      body: { llmProvider: 'openai' },
    });
    expect(invalid.status).toBe(400);
    expect(await bodyOf(admin.get('/api/agentteams/setup/status/'))).toEqual({
      setupRequired: true,
    });

    const submitted = await admin.post('/api/agentteams/setup/', {
      body: {
        llmProvider: 'openai-compat',
        llmApiKey: 'sk-test',
        openaiBaseUrl: 'https://llm.example.com/v1',
      },
    });
    expect(submitted.status).toBe(200);
    expect(submitted.body).toEqual({ success: true });
    expect(await bodyOf(admin.get('/api/agentteams/setup/status/'))).toEqual({
      setupRequired: false,
    });
    // 明文密钥不落状态。
    const slice = await admin.get('/__mock/state/system');
    expect(at(slice.body, 'state', 'setup', 'submissions')).toEqual([
      {
        llmProvider: 'openai-compat',
        hasApiKey: true,
        openaiBaseUrl: 'https://llm.example.com/v1',
      },
    ]);

    await control('/__mock/setup', { statusMode: 'degraded' });
    expect(await bodyOf(admin.get('/api/agentteams/setup/status/'))).toEqual({
      setupRequired: false,
      degraded: true,
    });
    await control('/__mock/setup', {
      statusMode: 'error',
      submitMode: 'error',
    });
    expect(await statusOf(admin.get('/api/agentteams/setup/status/'))).toBe(
      500,
    );
    const failed = await admin.post('/api/agentteams/setup/', {
      body: { llmProvider: 'openai', llmApiKey: 'sk' },
    });
    expect(failed.status).toBe(500);
  });

  it('后端地址：首启未配置 → 带 setup token 保存 → 读回（秘密脱敏）→ 连通性测试', async () => {
    const anonymous = new Browser(mock.app);
    await control('/__mock/setup', { backendsConfigured: false });

    const first = await anonymous.get('/api/agentteams/setup/backends/');
    expect(first.status).toBe(200);
    expect(at(first.body, 'configured')).toBe(false);
    expect(at(first.body, 'setupTokenRequired')).toBe(true);
    // 没有 token：只给最小信息。
    expect(at(first.body, 'backends')).toBeUndefined();
    expect(at(first.body, 'embedded', 'defaults', 'controller')).toBe(
      'http://agentteams-controller:8090',
    );

    const payload = {
      backends: {
        controller: { internal: 'controller.internal:8090' },
        matrix: {
          internal: {
            url: 'http://matrix.internal:6167',
            auth: { type: 'bearer', token: 'secret-token' },
          },
        },
      },
    };
    const noToken = await anonymous.post('/api/agentteams/setup/backends/', {
      body: payload,
    });
    expect(noToken.status).toBe(403);
    expect(noToken.body).toEqual({ error: 'token-required' });
    const badToken = await anonymous.post('/api/agentteams/setup/backends/', {
      body: { ...payload, token: 'nope' },
    });
    expect(badToken.body).toEqual({ error: 'invalid-token' });
    const empty = await anonymous.post('/api/agentteams/setup/backends/', {
      body: { backends: {}, token: 'mock-setup-token' },
    });
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ error: 'at least one address is required' });

    const saved = await anonymous.post('/api/agentteams/setup/backends/', {
      body: { ...payload, token: 'mock-setup-token' },
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      ok: true,
      mode: 'first-launch',
      effective: {
        controller: 'http://controller.internal:8090',
        matrix: 'http://matrix.internal:6167',
      },
      resolved: {
        controller: { internal: 'http://controller.internal:8090' },
        matrix: { internal: 'http://matrix.internal:6167' },
      },
    });

    const readBack = await anonymous.get(
      '/api/agentteams/setup/backends/?token=mock-setup-token',
    );
    expect(at(readBack.body, 'configured')).toBe(true);
    expect(at(readBack.body, 'backends', 'controller')).toEqual({
      configured: true,
      candidates: ['http://controller.internal:8090'],
    });
    expect(at(readBack.body, 'entries', 'matrix', 'internal')).toEqual({
      url: 'http://matrix.internal:6167',
      auth: { type: 'bearer', token: '***' },
    });
    expect(readBack.text).not.toContain('secret-token');
    // 登录后的会话还能看到 legacy 形状的 config 与 addressMode。
    const asAdmin = await admin.get('/api/agentteams/setup/backends/');
    expect(at(asAdmin.body, 'addressMode')).toBe('auto');
    expect(at(asAdmin.body, 'config', 'controller')).toEqual({
      internal: 'http://controller.internal:8090',
    });

    const probe = await admin.post('/api/agentteams/setup/backends/test/', {
      body: {
        backends: {
          controller: { internal: 'http://controller-down:8090' },
          matrix: { internal: 'http://matrix-auth:6167' },
        },
      },
    });
    expect(probe.status).toBe(200);
    expect(at(probe.body, 'ok')).toBe(true);
    expect(at(probe.body, 'applied')).toBe(false);
    expect(at(probe.body, 'results', 'controller', 0)).toMatchObject({
      url: 'http://controller-down:8090',
      ok: false,
      httpOk: false,
      ms: null,
    });
    expect(at(probe.body, 'results', 'matrix', 0)).toMatchObject({
      ok: true,
      httpOk: false,
      detail: '已连通，HTTP 401（需鉴权）',
    });

    const metadata = await admin.post('/api/agentteams/setup/backends/test/', {
      body: {
        backends: { controller: { internal: 'http://169.254.169.254' } },
      },
    });
    expect(metadata.status).toBe(403);
    expect(at(metadata.body, 'error')).toBe('host-not-allowed');
  });

  it('共享模式下非管理员不能保存后端地址', async () => {
    await control('/__mock/deployment', { sharedMode: true });
    const viewer = await loginAs(mock.app, 'viewer');
    const denied = await viewer.post('/api/agentteams/setup/backends/', {
      body: { backends: { controller: { internal: 'http://c:8090' } } },
    });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({
      error: 'shared-mode: only admin (L1) may save backend config',
    });
  });
});

describe('/api/dashboard', () => {
  it('runtime / latest-versions / dashboard-build 的形状', async () => {
    const runtime = await admin.get('/api/dashboard/runtime/');
    expect(runtime.body).toEqual({
      repository: 'https://github.com/agentteams-group/agentteams-dashboard',
      version: '1.4.1',
      uptimeSeconds: 0,
      startedAt: '2026-01-15T08:00:00.000Z',
    });
    const latest = await admin.get('/api/dashboard/latest-versions/');
    expect(Object.keys(latest.body as object).toSorted()).toEqual([
      'agentteams',
      'dashboard',
      'repositories',
    ]);
    expect(at(latest.body, 'dashboard', 'version')).toBe('1.4.1');
    const build = await admin.get('/api/dashboard-build');
    expect(build.body).toEqual({
      buildId: 'mock-build-1.4.1',
      builtAt: '2026-01-15T08:00:00.000Z',
      version: '1.4.1',
    });
    expect(build.headers.get('cache-control')).toBe('no-store');
  });

  it('theme：无配置 404；写入配置后读回', async () => {
    const none = await admin.get('/api/dashboard/theme/');
    expect(none.status).toBe(404);

    const patched = await admin.call('PATCH', '/__mock/state/dashboard', {
      body: {
        theme: {
          mode: 'config',
          themes: [
            {
              id: 'brand-red',
              label: '品牌红',
              tokens: { primary: '#c0392b' },
            },
          ],
          defaultTheme: 'brand-red',
          locked: true,
        },
      },
    });
    expect(patched.status).toBe(200);
    expect(await bodyOf(admin.get('/api/dashboard/theme/'))).toEqual({
      themes: [
        { id: 'brand-red', label: '品牌红', tokens: { primary: '#c0392b' } },
      ],
      defaultTheme: 'brand-red',
      locked: true,
    });
  });

  it('插件：上传 → 列表 → 静态文件 → 删除；权限与校验', async () => {
    const anonymous = new Browser(mock.app);
    expect(await statusOf(anonymous.get('/api/dashboard/plugins/'))).toBe(401);
    // 缺省种子预装了一个示例插件（见 integration-plugin）。
    const SEEDED = {
      id: 'mock-sample',
      manifestUrl: '/plugins/mock-sample/plugin.json',
    };
    expect(await bodyOf(admin.get('/api/dashboard/plugins/'))).toEqual({
      plugins: [SEEDED],
    });

    const viewer = await loginAs(mock.app, 'viewer');
    const manifest = {
      id: 'hello-widget',
      name: 'Hello',
      version: '1.0.0',
      entry: { dashboard: 'dist/main.js' },
      extensionPoints: ['dashboard-widget'],
    };
    const denied = await viewer.post('/api/dashboard/plugins/', {
      body: pluginZip(manifest),
    });
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({ error: 'Forbidden: admin (L3) required' });

    const notMultipart = await admin.post('/api/dashboard/plugins/', {
      body: { nope: true },
    });
    expect(notMultipart.status).toBe(415);

    const badManifest = await admin.post('/api/dashboard/plugins/', {
      body: pluginZip({ ...manifest, id: 'Bad Id' }),
    });
    expect(badManifest.status).toBe(400);
    expect(badManifest.body).toEqual({
      error: 'manifest.id 只能包含小写字母、数字、"-" 和 "_"',
    });
    const noEntry = await admin.post('/api/dashboard/plugins/', {
      body: pluginZip(manifest, { 'README.md': 'x' }),
    });
    expect(noEntry.status).toBe(400);
    expect(String(at(noEntry.body, 'error'))).toContain('入口文件');

    const uploaded = await admin.post('/api/dashboard/plugins/', {
      body: pluginZip(manifest, { 'dist/main.js': 'export const hi = 1;' }),
    });
    expect(uploaded.status).toBe(200);
    expect(uploaded.body).toEqual({
      manifestUrl: '/plugins/hello-widget/plugin.json',
    });
    // 观察者也能看到列表（只要登录）。
    expect(await bodyOf(viewer.get('/api/dashboard/plugins/'))).toEqual({
      plugins: [
        {
          id: 'hello-widget',
          manifestUrl: '/plugins/hello-widget/plugin.json',
        },
        SEEDED,
      ],
    });

    const manifestFile = await anonymous.get(
      '/plugins/hello-widget/plugin.json',
    );
    expect(manifestFile.status).toBe(200);
    expect(at(manifestFile.body, 'id')).toBe('hello-widget');
    const entry = await anonymous.get('/plugins/hello-widget/dist/main.js');
    expect(entry.text).toBe('export const hi = 1;');
    expect(entry.headers.get('content-type')).toContain('text/javascript');

    const removed = await admin.delete('/api/dashboard/plugins/hello-widget/');
    expect(removed.body).toEqual({ ok: true });
    expect(await bodyOf(admin.get('/api/dashboard/plugins/'))).toEqual({
      plugins: [SEEDED],
    });
    expect(
      await statusOf(anonymous.get('/plugins/hello-widget/plugin.json')),
    ).toBe(404);
    // 幂等。
    expect(
      await statusOf(admin.delete('/api/dashboard/plugins/hello-widget/')),
    ).toBe(200);
  });
});

describe('/api/higress', () => {
  it('门槛：未登录 401，非管理员 403', async () => {
    const anonymous = new Browser(mock.app);
    const none = await anonymous.get('/api/higress/ai-providers/');
    expect(none.status).toBe(401);
    expect(none.body).toEqual({ error: 'Login required' });
    const operator = await loginAs(mock.app, 'operator');
    const denied = await operator.get('/api/higress/ai-routes/');
    expect(denied.status).toBe(403);
    expect(denied.body).toEqual({
      error: 'Controller administrator access is required',
    });
  });

  it('provider 增改删都真实改状态，凭据永不回传', async () => {
    const seeded = await admin.get('/api/higress/ai-providers/');
    expect(list(seeded.body, 'providers')).toHaveLength(1);
    expect(at(seeded.body, 'providers', 0, 'tokenCount')).toBe(1);
    expect(seeded.text).not.toContain('sk-mock');

    const invalid = await admin.post('/api/higress/ai-providers/', {
      body: { name: 'qwen', type: 'qwen' },
    });
    expect(invalid.status).toBe(400);
    expect(invalid.body).toEqual({ success: false, error: '至少需要一个凭据' });

    const created = await admin.post('/api/higress/ai-providers/', {
      body: {
        name: 'qwen',
        type: 'qwen',
        protocol: 'openai/v1',
        tokens: ['sk-a', 'sk-b'],
      },
    });
    expect(created.status).toBe(201);
    expect(created.body).toEqual({
      name: 'qwen',
      type: 'qwen',
      protocol: 'openai/v1',
      tokenCount: 2,
    });
    const duplicate = await admin.post('/api/higress/ai-providers/', {
      body: { name: 'qwen', type: 'qwen', tokens: ['x'] },
    });
    expect(duplicate.status).toBe(409);

    // 不带 tokens 的更新沿用已保存的凭据。
    const updated = await admin.put('/api/higress/ai-providers/qwen/', {
      body: { protocol: 'original' },
    });
    expect(updated.status).toBe(200);
    expect(updated.body).toMatchObject({ protocol: 'original', tokenCount: 2 });
    const listed = await admin.get('/api/higress/ai-providers/');
    expect(list(listed.body, 'providers').map((p) => at(p, 'name'))).toEqual([
      'onboarding-manager',
      'qwen',
    ]);
    expect(at(listed.body, 'providers', 1, 'protocol')).toBe('original');

    const missing = await admin.put('/api/higress/ai-providers/nope/', {
      body: { protocol: 'original' },
    });
    expect(missing.status).toBe(404);

    expect(
      await bodyOf(admin.delete('/api/higress/ai-providers/qwen/')),
    ).toEqual({
      success: true,
    });
    expect(
      list(await bodyOf(admin.get('/api/higress/ai-providers/')), 'providers'),
    ).toHaveLength(1);
    expect(
      await statusOf(admin.delete('/api/higress/ai-providers/qwen/')),
    ).toBe(404);
  });

  it('路由（ai-routes）增改删与校验', async () => {
    const seeded = await admin.get('/api/higress/ai-routes/');
    expect(at(seeded.body, 'fallbackConfigWritable')).toBe(true);
    expect(list(seeded.body, 'routes')).toHaveLength(1);

    const route = {
      name: 'team-alpha',
      pathPredicate: { matchType: 'PRE', matchValue: '/v1' },
      upstreams: [
        { provider: 'onboarding-manager', weight: 60 },
        { provider: 'qwen', weight: 30 },
      ],
    };
    const badWeights = await admin.post('/api/higress/ai-routes/', {
      body: route,
    });
    expect(badWeights.status).toBe(400);
    expect(badWeights.body).toEqual({
      success: false,
      error: '多个上游的权重总和必须为 100',
    });

    const fixed = {
      ...route,
      upstreams: [
        { provider: 'onboarding-manager', weight: 60 },
        { provider: 'qwen', weight: 40 },
      ],
    };
    const created = await admin.post('/api/higress/ai-routes/', {
      body: fixed,
    });
    expect(created.status).toBe(201);
    expect(created.body).toEqual(fixed);

    const updated = await admin.put('/api/higress/ai-routes/team-alpha/', {
      body: { fallbackConfig: { enabled: true, maxRetries: 2 } },
    });
    expect(updated.status).toBe(200);
    const readBack = await admin.get('/api/higress/ai-routes/');
    expect(at(readBack.body, 'routes', 1)).toEqual({
      ...fixed,
      fallbackConfig: { enabled: true, maxRetries: 2 },
    });

    expect(
      await bodyOf(admin.delete('/api/higress/ai-routes/team-alpha/')),
    ).toEqual({ success: true });
    expect(
      list(await bodyOf(admin.get('/api/higress/ai-routes/')), 'routes'),
    ).toHaveLength(1);
  });
});

describe('/api/self-update', () => {
  it('非管理员 403；已是最新版本 409；其它失败分支', async () => {
    const viewer = await loginAs(mock.app, 'viewer');
    const denied = await viewer.post('/api/self-update');
    expect(denied.status).toBe(403);

    const upToDate = await admin.post('/api/self-update');
    expect(upToDate.status).toBe(409);
    expect(upToDate.body).toEqual({
      error: '已是最新版本（1.4.1），无需热更新',
    });

    await control('/__mock/config', { selfUpdate: { mode: 'github-down' } });
    expect(await statusOf(admin.post('/api/self-update'))).toBe(502);
    await control('/__mock/config', { selfUpdate: { mode: 'no-asset' } });
    expect(await statusOf(admin.post('/api/self-update'))).toBe(404);
    await control('/__mock/config', { selfUpdate: { mode: 'busy' } });
    expect(await statusOf(admin.post('/api/self-update'))).toBe(409);
  });

  it('成功：稍后 /api/dashboard-build 变成新版本，期间重复触发 409', async () => {
    await control('/__mock/config', {
      selfUpdate: { mode: 'success', version: '1.4.2', apply_after_ms: 40 },
    });
    const before = await admin.get('/api/dashboard-build');
    const started = await admin.post('/api/self-update');
    expect(started.status).toBe(200);
    expect(started.body).toEqual({
      ok: true,
      version: '1.4.2',
      buildId: 'mock-build-1.4.2',
    });
    const again = await admin.post('/api/self-update');
    expect(again.status).toBe(409);
    expect(again.body).toEqual({ error: '热更新进行中，请勿重复触发' });
    // 还没应用。
    expect(await textOf(admin.get('/api/dashboard-build'))).toBe(before.text);

    await waitFor(() => mock.ctx.state.dashboard.build.version === '1.4.2');
    const after = await admin.get('/api/dashboard-build');
    expect(after.body).toMatchObject({
      buildId: 'mock-build-1.4.2',
      version: '1.4.2',
    });
    expect(
      at(await bodyOf(admin.get('/api/dashboard/runtime/')), 'version'),
    ).toBe('1.4.2');
    // 之后再触发 → 已是最新版本。
    expect(await statusOf(admin.post('/api/self-update'))).toBe(409);
  });
});
