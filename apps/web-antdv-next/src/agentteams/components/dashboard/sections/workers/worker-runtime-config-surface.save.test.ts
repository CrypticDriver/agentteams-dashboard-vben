import type { VueWrapper } from '@vue/test-utils';

import {
  cleanup,
  mountBody,
  query,
  queryAll,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkerRuntimeConfigSurface from './worker-runtime-config-surface.vue';

const MASK = '已设置，未修改时保持原值';

const surface = {
  runtime: 'openclaw',
  surfaceVersion: '1',
  faces: [
    {
      id: 'gateway',
      label: 'Gateway',
      fields: [
        {
          key: 'gateway.port',
          type: 'number',
          applies: 'restart',
          label: 'Gateway port',
        },
        {
          key: 'gateway.token',
          type: 'secret',
          applies: 'hot',
          sensitive: true,
          label: 'Gateway token',
        },
        {
          key: 'gateway.name',
          type: 'string',
          applies: 'hot',
          label: 'Gateway name',
        },
      ],
    },
  ],
};

const RESTART_KEYS = new Set(['gateway.port']);

interface Recorded {
  body: unknown;
  headers: Record<string, string>;
  method: string;
  url: string;
}

interface ServerState {
  applied: string;
  pendingRestart: string[];
  rev: number;
  snapshots: Record<string, Record<string, unknown>>;
  values: Record<string, Record<string, unknown>>;
}

interface ServerOptions {
  canonicalize?: (values: ServerState['values']) => void;
  configStatus?: () => number;
  put?: (patch: Record<string, unknown>) => null | Response;
  restart?: () => null | Response;
  surface?: () => null | Response;
  unsupported?: Array<{ key: string; reason: string }>;
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function installServer(options: ServerOptions = {}) {
  const state: ServerState = {
    applied: 'applied',
    pendingRestart: [],
    rev: 1,
    snapshots: {},
    values: { gateway: { port: 8080, token: 'real-secret', name: 'edge' } },
  };
  const calls: Recorded[] = [];

  function view() {
    const values = clone(state.values);
    if (values.gateway?.token !== undefined) values.gateway.token = '***';
    return {
      runtime: 'openclaw',
      rev: `rev-${state.rev}`,
      values,
      applied: state.applied,
      pendingRestart: [...state.pendingRestart],
    };
  }

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const headers: Record<string, string> = {};
      new Headers(init?.headers).forEach((value, key) => {
        headers[key] = value;
      });
      calls.push({
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : null,
        headers,
        method,
        url,
      });
      const parsed = new URL(url, 'http://dashboard.test');
      const pathname = parsed.pathname.replace(/\/$/, '');
      const { searchParams } = parsed;
      if (pathname === '/api/agentteams/runtimes/openclaw/surface') {
        return options.surface?.() ?? json(surface);
      }
      if (pathname === '/api/agentteams/members/w1/config/rollback') {
        const target = searchParams.get('rev') ?? '';
        const snapshot = state.snapshots[target];
        if (!snapshot) return json({ error: 'snapshot_not_found' }, 404);
        state.snapshots[`rev-${state.rev}`] = clone(state.values);
        state.values = clone(snapshot) as ServerState['values'];
        state.rev += 1;
        state.applied = 'applied';
        state.pendingRestart = [];
        return json({ ...view(), unsupported: [], snapshot: {} });
      }
      if (pathname === '/api/agentteams/members/w1/config') {
        if (method === 'PUT') {
          const { patch } = JSON.parse(String(init?.body)) as {
            patch: Record<string, Record<string, unknown>>;
          };
          const override = options.put?.(patch);
          if (override) return override;
          if (searchParams.get('if-rev') !== `rev-${state.rev}`) {
            return json(
              {
                error: 'stale_rev',
                current: `rev-${state.rev}`,
                expected: searchParams.get('if-rev'),
              },
              409,
            );
          }
          state.snapshots[`rev-${state.rev}`] = clone(state.values);
          for (const [group, leaves] of Object.entries(patch)) {
            state.values[group] = { ...state.values[group], ...leaves };
            for (const leaf of Object.keys(leaves)) {
              const key = `${group}.${leaf}`;
              if (
                RESTART_KEYS.has(key) &&
                !state.pendingRestart.includes(key)
              ) {
                state.pendingRestart.push(key);
              }
            }
          }
          options.canonicalize?.(state.values);
          state.rev += 1;
          state.applied =
            state.pendingRestart.length > 0 ? 'pending' : 'applied';
          return json({
            ...view(),
            unsupported: options.unsupported ?? [],
            snapshot: {},
          });
        }
        const status = options.configStatus?.() ?? 200;
        return status === 200
          ? json(view())
          : json({ error: 'blocked' }, status);
      }
      if (pathname === '/api/agentteams/workers/w1/runtime-config/restart') {
        const override = options.restart?.();
        if (override) return override;
        state.pendingRestart = [];
        state.applied = 'applied';
        return json({ name: 'w1', phase: 'Running' });
      }
      return json({ error: 'not found' }, 404);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return {
    calls,
    state,
    writes: () => calls.filter((call) => call.method !== 'GET'),
    configGets: () =>
      calls.filter(
        (call) =>
          call.method === 'GET' &&
          call.url.endsWith('/api/agentteams/members/w1/config/'),
      ),
    surfaceGets: () =>
      calls.filter((call) => call.url.endsWith('/runtimes/openclaw/surface/')),
  };
}

function renderSurface(props: Record<string, unknown> = {}): VueWrapper {
  return mountBody(WorkerRuntimeConfigSurface, {
    workerName: 'w1',
    runtime: 'openclaw',
    canWrite: true,
    ...props,
  });
}

function byLabel<T extends HTMLElement = HTMLInputElement>(
  name: string,
): null | T {
  return query<T>(`[aria-label="${name}"]`);
}

async function findByLabel<T extends HTMLElement = HTMLInputElement>(
  name: string,
): Promise<T> {
  return vi.waitFor(() => {
    const found = byLabel<T>(name);
    if (!found) throw new Error(`找不到 aria-label：${name}`);
    return found;
  });
}

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function hasText(matcher: RegExp | string): boolean {
  return queryAll('*').some((el) => {
    const text = ownText(el);
    if (text === '') return false;
    return typeof matcher === 'string' ? text === matcher : matcher.test(text);
  });
}

async function findText(matcher: RegExp | string): Promise<void> {
  await vi.waitFor(() => expect(hasText(matcher)).toBe(true));
}

function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (item) => item.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function footerText(): string {
  return (
    queryAll('span')
      .map((item) => item.textContent?.replaceAll(/\s+/g, ' ').trim() ?? '')
      .find((text) => text.startsWith('rev ')) ?? ''
  );
}

async function saveField(label: string, value: string): Promise<void> {
  typeInto(await findByLabel(label), value);
  await vi.waitFor(() => expect(button('保存改动').disabled).toBe(false));
  userClick(button('保存改动'));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe(
  'WorkerRuntimeConfigSurface 保存后实际生效',
  { timeout: 20_000 },
  () => {
    it('热生效字段：PUT 只带改动叶子与 if-rev，重读后界面与重新打开的表单都是新值', async () => {
      const server = installServer();
      const wrapper = renderSurface();

      await saveField('Gateway name', 'edge-2');
      await findText('已保存');

      expect(server.writes()).toEqual([
        {
          method: 'PUT',
          url: '/api/agentteams/members/w1/config/?if-rev=rev-1',
          headers: { 'content-type': 'application/json' },
          body: { patch: { gateway: { name: 'edge-2' } } },
        },
      ]);
      expect(server.configGets()).toHaveLength(2);
      expect(server.surfaceGets()).toHaveLength(1);
      expect(server.calls.at(-1)).toMatchObject({
        method: 'GET',
        url: '/api/agentteams/members/w1/config/',
      });
      expect(server.state.values.gateway).toEqual({
        port: 8080,
        token: 'real-secret',
        name: 'edge-2',
      });

      expect(byLabel('Gateway name')?.value).toBe('edge-2');
      expect(hasText(/^已改 \d+ 项$/)).toBe(false);
      expect(button('保存改动').disabled).toBe(true);
      expect(footerText()).toBe('rev rev-2 · 已生效');
      expect(wrapper.emitted('changed')).toHaveLength(1);

      cleanup();
      renderSurface();
      const reopenedName = await findByLabel('Gateway name');
      expect(reopenedName.value).toBe('edge-2');
      expect(byLabel('Gateway port')?.value).toBe('8080');
      expect(footerText()).toBe('rev rev-2 · 已生效');
    });

    it('界面以重读结果为准：服务端规整后的值覆盖输入值', async () => {
      installServer({
        canonicalize: (values) => {
          if (values.gateway) {
            values.gateway.name = String(values.gateway.name).toUpperCase();
          }
        },
      });
      renderSurface();

      await saveField('Gateway name', 'edge-2');
      await findText('已保存');
      expect(byLabel('Gateway name')?.value).toBe('EDGE-2');
      expect(hasText(/^已改 \d+ 项$/)).toBe(false);
    });

    it('需重启字段：保存后显示待生效与重启入口，立即重启后重新加载为已生效', async () => {
      const server = installServer();
      const wrapper = renderSurface();

      await saveField('Gateway port', '9090');
      await findText('已写入，重启后生效：gateway.port');

      expect(server.writes()).toEqual([
        {
          method: 'PUT',
          url: '/api/agentteams/members/w1/config/?if-rev=rev-1',
          headers: { 'content-type': 'application/json' },
          body: { patch: { gateway: { port: 9090 } } },
        },
      ]);
      expect(byLabel('Gateway port')?.value).toBe('9090');
      expect(footerText()).toBe('rev rev-2 · 待生效');
      expect(
        queryAll('span.font-mono').map((item) => item.textContent),
      ).toEqual(['gateway.port']);
      expect(wrapper.emitted('changed')).toHaveLength(1);

      userClick(button('立即重启'));
      await vi.waitFor(() => expect(footerText()).toBe('rev rev-2 · 已生效'));

      expect(server.writes().at(-1)).toEqual({
        method: 'POST',
        url: '/api/agentteams/workers/w1/runtime-config/restart/',
        headers: {},
        body: null,
      });
      expect(server.surfaceGets()).toHaveLength(2);
      expect(server.configGets()).toHaveLength(3);
      expect(hasText('已发送重启，配置将重新加载')).toBe(true);
      expect(queryAll('span.font-mono')).toHaveLength(0);
      expect(byLabel('Gateway port')?.value).toBe('9090');
      expect(wrapper.emitted('changed')).toHaveLength(1);
    });

    it('密钥字段：未重新输入不发送；重新输入只发该叶子，重读后回到掩码占位', async () => {
      const server = installServer();
      renderSurface();

      const token = await findByLabel('Gateway token');
      expect(token.type).toBe('password');
      expect(token.value).toBe('');
      expect(token.placeholder).toBe(MASK);

      await saveField('Gateway name', 'edge-3');
      await findText('已保存');
      expect(server.writes()[0]?.body).toEqual({
        patch: { gateway: { name: 'edge-3' } },
      });

      await saveField('Gateway token', 'new-secret');
      await vi.waitFor(() => expect(server.writes()).toHaveLength(2));
      expect(server.writes()[1]).toEqual({
        method: 'PUT',
        url: '/api/agentteams/members/w1/config/?if-rev=rev-2',
        headers: { 'content-type': 'application/json' },
        body: { patch: { gateway: { token: 'new-secret' } } },
      });
      await vi.waitFor(() => expect(footerText()).toBe('rev rev-3 · 已生效'));
      expect(server.state.values.gateway?.token).toBe('new-secret');
      expect(byLabel('Gateway token')?.value).toBe('');
      expect(byLabel('Gateway token')?.placeholder).toBe(MASK);
      expect(button('保存改动').disabled).toBe(true);
    });

    it('回滚：POST rollback?rev=上一版，重读后表单回到旧值，且可再次回滚', async () => {
      const server = installServer();
      const wrapper = renderSurface();

      await findByLabel('Gateway name');
      expect(button('回滚到上次写入').disabled).toBe(true);

      await saveField('Gateway name', 'edge-2');
      await findText('已保存');
      await vi.waitFor(() =>
        expect(button('回滚到上次写入').disabled).toBe(false),
      );

      userClick(button('回滚到上次写入'));
      await vi.waitFor(() => expect(footerText()).toBe('rev rev-3 · 已生效'));

      expect(server.writes().at(-1)).toEqual({
        method: 'POST',
        url: '/api/agentteams/members/w1/config/rollback/?rev=rev-1',
        headers: {},
        body: null,
      });
      expect(server.configGets()).toHaveLength(3);
      expect(byLabel('Gateway name')?.value).toBe('edge');
      expect(hasText('已保存')).toBe(true);
      expect(button('回滚到上次写入').disabled).toBe(false);
      expect(wrapper.emitted('changed')).toHaveLength(2);

      userClick(button('回滚到上次写入'));
      await vi.waitFor(() => expect(footerText()).toBe('rev rev-4 · 已生效'));
      expect(server.writes().at(-1)?.url).toBe(
        '/api/agentteams/members/w1/config/rollback/?rev=rev-2',
      );
      expect(byLabel('Gateway name')?.value).toBe('edge-2');
    });

    it('写入结果带 unsupported：横幅附带"运行时不接受"并仍通知 changed', async () => {
      installServer({
        unsupported: [{ key: 'gateway.name', reason: 'read-only' }],
      });
      const wrapper = renderSurface();

      await saveField('Gateway name', 'edge-2');
      await vi.waitFor(() =>
        expect(queryAll('span').map((item) => item.textContent)).toContain(
          '已保存　运行时不接受：gateway.name（read-only）',
        ),
      );
      expect(wrapper.emitted('changed')).toHaveLength(1);
    });

    it('还原与重置：改动回到基线后不再可保存，也不发请求', async () => {
      const server = installServer();
      renderSurface();

      typeInto(await findByLabel('Gateway name'), 'edge-2');
      typeInto(await findByLabel('Gateway port'), '9090');
      await findText('已改 2 项');

      userClick(await findByLabel<HTMLButtonElement>('还原 Gateway name'));
      await findText('已改 1 项');
      expect(byLabel('Gateway name')?.value).toBe('edge');

      userClick(button('重置'));
      await vi.waitFor(() => expect(hasText(/^已改 \d+ 项$/)).toBe(false));
      expect(byLabel('Gateway port')?.value).toBe('8080');
      expect(button('保存改动').disabled).toBe(true);
      expect(button('重置').disabled).toBe(true);
      expect(server.writes()).toHaveLength(0);
    });
  },
);

describe('WorkerRuntimeConfigSurface 保存失败', { timeout: 20_000 }, () => {
  it('409 stale_rev：提示并只重读配置，草稿保留；再次保存带新的 rev', async () => {
    const server = installServer();
    const wrapper = renderSurface();

    await findByLabel('Gateway name');
    server.state.rev = 5;
    server.state.values.gateway = {
      ...server.state.values.gateway,
      port: 7000,
    };

    await saveField('Gateway name', 'edge-2');
    await findText('配置已被他人修改，已重新读取');
    await vi.waitFor(() => expect(footerText()).toBe('rev rev-5 · 已生效'));

    expect(server.writes()).toHaveLength(1);
    expect(server.writes()[0]?.url).toBe(
      '/api/agentteams/members/w1/config/?if-rev=rev-1',
    );
    expect(server.configGets()).toHaveLength(2);
    expect(server.surfaceGets()).toHaveLength(1);
    expect(byLabel('Gateway name')?.value).toBe('edge-2');
    expect(byLabel('Gateway port')?.value).toBe('8080');
    expect(wrapper.emitted('changed')).toBeUndefined();
    expect(button('回滚到上次写入').disabled).toBe(true);

    userClick(button('保存改动'));
    await vi.waitFor(() => expect(server.writes()).toHaveLength(2));
    expect(server.writes()[1]).toMatchObject({
      method: 'PUT',
      url: '/api/agentteams/members/w1/config/?if-rev=rev-5',
      body: { patch: { gateway: { name: 'edge-2', port: 8080 } } },
    });
  });

  it('422 invalid_value：字段下方与横幅都显示原因，改动该字段后清除', async () => {
    const server = installServer({
      put: () =>
        json(
          {
            error: 'invalid_value',
            key: 'gateway.port',
            detail: 'port out of range',
          },
          422,
        ),
    });
    const wrapper = renderSurface();

    await saveField('Gateway port', '99999');
    await vi.waitFor(() =>
      expect(
        queryAll('*').filter((el) => ownText(el) === 'port out of range'),
      ).toHaveLength(2),
    );
    expect(byLabel('Gateway port')?.getAttribute('aria-invalid')).toBe('true');
    expect(byLabel('Gateway port')?.value).toBe('99999');
    expect(server.configGets()).toHaveLength(1);
    expect(server.state.values.gateway?.port).toBe(8080);
    expect(footerText()).toBe('rev rev-1 · 已生效');
    expect(wrapper.emitted('changed')).toBeUndefined();
    expect(button('保存改动').disabled).toBe(false);

    typeInto(await findByLabel('Gateway port'), '9000');
    await vi.waitFor(() => expect(hasText('port out of range')).toBe(false));
    expect(byLabel('Gateway port')?.getAttribute('aria-invalid')).not.toBe(
      'true',
    );
  });

  it('403：转为只读，控件与保存、回滚全部禁用', async () => {
    const server = installServer({
      put: () => json({ error: 'forbidden' }, 403),
    });
    const wrapper = renderSurface();

    await saveField('Gateway name', 'edge-2');
    await vi.waitFor(() =>
      expect(
        queryAll('*').filter(
          (el) => ownText(el) === '只读：团队 Leader 或策略限制',
        ),
      ).toHaveLength(2),
    );
    expect(byLabel('Gateway name')?.disabled).toBe(true);
    expect(byLabel('Gateway port')?.disabled).toBe(true);
    expect(byLabel('Gateway token')?.disabled).toBe(true);
    expect(button('保存改动').disabled).toBe(true);
    expect(button('回滚到上次写入').disabled).toBe(true);
    expect(button('重置').disabled).toBe(true);
    expect(button('刷新').disabled).toBe(false);
    expect(byLabel('Gateway name')?.value).toBe('edge-2');
    expect(server.state.values.gateway?.name).toBe('edge');
    expect(wrapper.emitted('changed')).toBeUndefined();

    userClick(button('保存改动'));
    await Promise.resolve();
    expect(server.writes()).toHaveLength(1);
  });

  it.each([
    [
      '502 可重试',
      () => json({ error: 'bad_gateway' }, 502),
      '保存失败（HTTP 502: bad_gateway）',
    ],
    [
      '422 unknown_field',
      () => json({ error: 'unknown_field', fields: ['a.b', 'c.d'] }, 422),
      '存在未知字段：a.b、c.d（请刷新后重试）',
    ],
    [
      '422 no_writable_keys',
      () =>
        json(
          {
            error: 'no_writable_keys',
            unsupported: [{ key: 'gateway.name', reason: 'read-only' }],
          },
          422,
        ),
      '运行时不接受：gateway.name（read-only）',
    ],
    ['500 纯文本', () => new Response('boom', { status: 500 }), 'boom'],
    ['500 空响应体', () => new Response('', { status: 500 }), 'HTTP 500'],
  ])('%s：横幅显示原因，草稿保留、不重读、不通知', async (_name, put, text) => {
    const server = installServer({ put });
    const wrapper = renderSurface();

    await saveField('Gateway name', 'edge-2');
    await findText(text);

    expect(byLabel('Gateway name')?.value).toBe('edge-2');
    expect(hasText('已改 1 项')).toBe(true);
    expect(button('保存改动').disabled).toBe(false);
    expect(server.configGets()).toHaveLength(1);
    expect(server.state.values.gateway?.name).toBe('edge');
    expect(footerText()).toBe('rev rev-1 · 已生效');
    expect(button('回滚到上次写入').disabled).toBe(true);
    expect(wrapper.emitted('changed')).toBeUndefined();
  });

  it('写入时 404：整块降级为 endpoint unsupported', async () => {
    installServer({ put: () => json({ error: 'not found' }, 404) });
    renderSurface();

    await saveField('Gateway name', 'edge-2');
    await findText(/endpoint unsupported/);
    expect(byLabel('Gateway name')).toBeNull();
    expect(button('重试')).toBeTruthy();
  });

  it('写入时 409 runtime_unknown：显示控制器支持的运行时列表', async () => {
    installServer({
      put: () =>
        json(
          { error: 'runtime_unknown', supported: ['hermes', 'qwenpaw'] },
          409,
        ),
    });
    renderSurface();

    await saveField('Gateway name', 'edge-2');
    await findText(
      '当前控制器版本不支持该运行时配置面（控制器支持：hermes、qwenpaw）',
    );
    expect(byLabel('Gateway name')).toBeNull();
  });

  it('写入成功但重读失败：以写入结果为准提示，草稿不重建', async () => {
    let reads = 0;
    const server = installServer({
      configStatus: () => {
        reads += 1;
        return reads === 1 ? 200 : 500;
      },
    });
    const wrapper = renderSurface();

    await saveField('Gateway port', '9090');
    await findText('已写入，重启后生效：gateway.port');

    expect(server.configGets()).toHaveLength(2);
    expect(footerText()).toBe('rev rev-1 · 已生效');
    expect(hasText('已改 1 项')).toBe(true);
    expect(button('回滚到上次写入').disabled).toBe(false);
    expect(wrapper.emitted('changed')).toHaveLength(1);
  });

  it.each([
    [404, 'Worker 不存在或已被删除，请刷新列表后重试'],
    [409, 'Worker 正在被其他操作更新，请稍后重试'],
    [503, '当前部署模式不支持重启 Worker（需嵌入式模式）'],
  ])('立即重启失败 %i：显示对应文案，重启入口保留', async (status, text) => {
    const server = installServer({
      restart: () => json({ error: 'x' }, status),
    });
    server.state.applied = 'pending';
    server.state.pendingRestart = ['gateway.port'];
    renderSurface();

    await findText('已写入，重启后生效：');
    userClick(button('立即重启'));
    await findText(text);

    expect(button('立即重启').disabled).toBe(false);
    expect(server.surfaceGets()).toHaveLength(1);
    expect(footerText()).toBe('rev rev-1 · 待生效');
  });
});

describe(
  'WorkerRuntimeConfigSurface 只读与禁用条件',
  { timeout: 20_000 },
  () => {
    it('canWrite=false：提示只读，字段、保存、回滚、重置、立即重启禁用，刷新可用', async () => {
      const server = installServer();
      server.state.applied = 'pending';
      server.state.pendingRestart = ['gateway.port'];
      renderSurface({ canWrite: false });

      await findText('只读：团队 Leader 或策略限制');
      const portInput = await findByLabel('Gateway port');
      expect(portInput.disabled).toBe(true);
      expect(byLabel('Gateway token')?.disabled).toBe(true);
      expect(byLabel('Gateway name')?.disabled).toBe(true);
      expect(button('保存改动').disabled).toBe(true);
      expect(button('回滚到上次写入').disabled).toBe(true);
      expect(button('重置').disabled).toBe(true);
      expect(button('立即重启').disabled).toBe(true);
      expect(button('刷新').disabled).toBe(false);

      userClick(button('保存改动'));
      userClick(button('回滚到上次写入'));
      await Promise.resolve();
      expect(server.writes()).toHaveLength(0);

      userClick(button('刷新'));
      await vi.waitFor(() => expect(server.surfaceGets()).toHaveLength(2));
      expect(server.configGets()).toHaveLength(2);
    });

    it('canWrite 默认 true：无只读提示；无改动时保存禁用、无历史时回滚禁用', async () => {
      installServer();
      mountBody(WorkerRuntimeConfigSurface, {
        workerName: 'w1',
        runtime: 'openclaw',
      });

      const nameInput = await findByLabel('Gateway name');
      expect(nameInput.disabled).toBe(false);
      expect(hasText('只读：团队 Leader 或策略限制')).toBe(false);
      expect(button('保存改动').disabled).toBe(true);
      expect(button('回滚到上次写入').disabled).toBe(true);
      expect(button('重置').disabled).toBe(true);
      expect(button('刷新').disabled).toBe(false);
      expect(
        queryAll('button').some((b) => b.textContent?.trim() === '立即重启'),
      ).toBe(false);
    });

    it('保存进行中：字段、保存、回滚、刷新禁用，请求返回后恢复', async () => {
      let release: (value: null) => void = () => {};
      const gate = new Promise<null>((resolve) => {
        release = resolve;
      });
      let hold = true;
      const server = installServer();
      const realFetch = globalThis.fetch;
      vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
          if (hold && init?.method === 'PUT') await gate;
          return realFetch(input, init);
        }),
      );
      renderSurface();

      await saveField('Gateway name', 'edge-2');
      await vi.waitFor(() =>
        expect(byLabel('Gateway name')?.disabled).toBe(true),
      );
      expect(button('保存改动').disabled).toBe(true);
      expect(button('回滚到上次写入').disabled).toBe(true);
      expect(button('刷新').disabled).toBe(true);
      expect(button('重置').disabled).toBe(true);
      expect(server.writes()).toHaveLength(0);

      hold = false;
      release(null);
      await findText('已保存');
      expect(byLabel('Gateway name')?.disabled).toBe(false);
      expect(button('刷新').disabled).toBe(false);
      expect(server.writes()).toHaveLength(1);
    });

    it('配置面 403：只显示读取失败与重试，不渲染表单', async () => {
      const server = installServer({
        surface: () => json({ error: 'forbidden' }, 403),
      });
      renderSurface();

      await findText('读取配置失败：当前账号无权限读取运行时配置面');
      expect(byLabel('Gateway name')).toBeNull();
      expect(queryAll('button').map((b) => b.textContent?.trim())).toEqual([
        '重试',
      ]);

      userClick(button('重试'));
      await vi.waitFor(() => expect(server.surfaceGets()).toHaveLength(2));
    });

    it('配置 403：显示无权限读取该 Worker 配置', async () => {
      installServer({ configStatus: () => 403 });
      renderSurface();

      await findText('读取配置失败：当前账号无权限读取该 Worker 配置');
      expect(byLabel('Gateway name')).toBeNull();
    });

    it('配置面 409 runtime_unknown：显示控制器支持列表与重试', async () => {
      installServer({
        surface: () =>
          json(
            { error: 'runtime_unknown', supported: ['openclaw', 'hermes'] },
            409,
          ),
      });
      renderSurface();

      await findText(
        '当前控制器版本不支持该运行时配置面（控制器支持：openclaw、hermes）',
      );
      expect(button('重试')).toBeTruthy();
    });

    it('配置面 500：显示读取失败原因，重试成功后进入表单', async () => {
      let failing = true;
      installServer({
        surface: () => (failing ? new Response('boom', { status: 500 }) : null),
      });
      renderSurface();

      await findText('读取配置失败：boom');
      failing = false;
      userClick(button('重试'));
      const recoveredName = await findByLabel('Gateway name');
      expect(recoveredName.value).toBe('edge');
    });

    it('workerName 变化：按新 Worker 重新加载', async () => {
      const server = installServer();
      const wrapper = renderSurface();
      await findByLabel('Gateway name');

      await wrapper.setProps({ workerName: 'w2' });
      await vi.waitFor(() =>
        expect(
          server.calls.some((call) =>
            call.url.endsWith('/api/agentteams/members/w2/config/'),
          ),
        ).toBe(true),
      );
      expect(server.surfaceGets()).toHaveLength(2);
    });
  },
);
