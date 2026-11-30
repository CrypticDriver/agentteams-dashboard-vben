import type { Mock } from 'vitest';

import {
  cleanup,
  mountBody,
  query,
  queryAll,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerRuntimeConfigSurface from './worker-runtime-config-surface.vue';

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
      ],
    },
    {
      id: 'models',
      label: 'Models',
      fields: [
        {
          key: 'models.default',
          type: 'string',
          applies: 'hot',
          label: 'Default model',
        },
        {
          key: 'models.retry_max',
          type: 'number',
          applies: 'hot',
          label: 'Retry max',
        },
      ],
    },
    {
      id: 'mcp',
      label: 'MCP',
      fields: [
        {
          key: 'mcp.enabled',
          type: 'boolean',
          applies: 'hot',
          label: 'MCP enabled',
        },
      ],
    },
  ],
};

interface Config {
  applied: string;
  pendingRestart: string[];
  rev: string;
  runtime: string;
  values: Record<string, unknown>;
}

function makeConfig(): Config {
  return {
    runtime: 'openclaw',
    rev: 'rev-1',
    values: {
      gateway: { port: 8080, token: '***' },
      models: { default: 'gpt' },
      mcp: { enabled: false },
    },
    applied: 'applied',
    pendingRestart: [],
  };
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

type FetchArgs = [input: RequestInfo | URL, init?: RequestInit];
type FetchMock = Mock<(...args: FetchArgs) => Promise<Response>>;

function installFetch(options: {
  config?: () => Config;
  configStatus?: number;
  surfaceStatus?: number;
  writeResult?: (_patch: Record<string, unknown>) => {
    body: unknown;
    status?: number;
  };
}): FetchMock {
  const getConfig = options.config ?? makeConfig;
  const fetchMock: FetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/runtimes/openclaw/surface')) {
        return options.surfaceStatus && options.surfaceStatus !== 200
          ? json({ error: 'unknown runtime' }, options.surfaceStatus)
          : json(surface);
      }
      if (url.includes('/members/w1/config/rollback')) {
        return json({
          ...getConfig(),
          rev: 'rev-rollback',
          applied: 'applied',
          pendingRestart: [],
        });
      }
      if (url.includes('/members/w1/config')) {
        if (method === 'PUT') {
          const body = JSON.parse(String(init?.body ?? '{}')) as {
            patch: Record<string, unknown>;
          };
          const next = getConfig();
          if (options.writeResult) {
            const result = options.writeResult(body.patch);
            return json(result.body, result.status ?? 200);
          }
          next.rev = 'rev-2';
          next.values = {
            ...next.values,
            gateway: {
              ...(next.values.gateway as object),
              ...(body.patch.gateway as object | undefined),
            },
          };
          return json({ ...next, unsupported: [], snapshot: {} });
        }
        if (options.configStatus && options.configStatus !== 200) {
          return json({ error: 'blocked' }, options.configStatus);
        }
        return json(getConfig());
      }
      if (url.includes('/runtime-config/restart')) {
        return json({ name: 'w1', phase: 'Running' });
      }
      return json({ error: 'not found' }, 404);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderSurface(props: Record<string, unknown> = {}) {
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

function tab(name: string): HTMLElement | undefined {
  return queryAll('[role="tab"]').find(
    (item) => item.textContent?.trim() === name,
  );
}

function button(pattern: RegExp): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find((item) =>
    pattern.test(item.textContent ?? ''),
  );
  if (!found) throw new Error(`找不到按钮：${pattern}`);
  return found;
}

function methodOf(init: RequestInit | undefined): string {
  return String(init?.method).toUpperCase();
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WorkerRuntimeConfigSurface', () => {
  it('renders surface faces as tabs and supports search + advanced filtering', async () => {
    installFetch({});
    renderSurface();

    expect(await findByLabel('Gateway port')).toBeTruthy();
    expect(tab('网关')).toBeTruthy();

    typeInto(await findByLabel('搜索字段'), 'port');
    await vi.waitFor(() => expect(tab('模型')).toBeUndefined());
    expect(byLabel('Gateway port')).toBeTruthy();

    typeInto(await findByLabel('搜索字段'), '');
    const modelsTab = await vi.waitFor(() => {
      const found = tab('模型');
      if (!found) throw new Error('找不到 tab：模型');
      return found;
    });
    userClick(modelsTab);
    await vi.waitFor(() => expect(byLabel('Default model')).toBeTruthy());
    expect(byLabel('Retry max')).toBeNull();

    userClick(await findByLabel<HTMLButtonElement>('显示高级字段'));
    await vi.waitFor(() => expect(byLabel('Retry max')).toBeTruthy());
    expect(hasText('4 个命中')).toBe(true);
  });

  it('sends only changed leaves with if-rev, then refetches and clears the change count', async () => {
    const fetchMock = installFetch({});
    renderSurface();

    const port = await findByLabel('Gateway port');
    typeInto(port, '9090');
    await findText('已改 1 项');

    userClick(button(/保存改动/));

    await vi.waitFor(() => {
      const put = fetchMock.mock.calls.find(
        ([url, init]) =>
          String(url).includes('/members/w1/config') &&
          methodOf(init) === 'PUT',
      );
      expect(put).toBeTruthy();
      expect(String(put?.[0])).toContain('if-rev=rev-1');
      expect(JSON.parse(String(put?.[1]?.body))).toEqual({
        patch: { gateway: { port: 9090 } },
      });
    });

    await findText('已保存');
    await vi.waitFor(() => expect(hasText('已改 1 项')).toBe(false));
    // masked secret is never part of the write
    const body = fetchMock.mock.calls
      .filter(([, init]) => methodOf(init) === 'PUT')
      .map(([, init]) => String(init?.body))
      .join('');
    expect(body).not.toContain('token');
    // config was refetched after the write
    const configGets = fetchMock.mock.calls.filter(
      ([url, init]) =>
        String(url).includes('/members/w1/config') &&
        String(init?.method ?? 'GET').toUpperCase() === 'GET',
    );
    expect(configGets.length).toBeGreaterThanOrEqual(2);
  });

  it('rolls back to the previous rev after a write', async () => {
    const fetchMock = installFetch({});
    renderSurface();

    const port = await findByLabel('Gateway port');
    typeInto(port, '9091');
    await vi.waitFor(() => expect(button(/保存改动/).disabled).toBe(false));
    userClick(button(/保存改动/));
    await findText('已保存');

    await vi.waitFor(() =>
      expect(button(/回滚到上次写入/).disabled).toBe(false),
    );
    userClick(button(/回滚到上次写入/));

    await vi.waitFor(() => {
      const call = fetchMock.mock.calls.find(([url]) =>
        String(url).includes('/members/w1/config/rollback'),
      );
      expect(call).toBeTruthy();
      expect(String(call?.[0])).toContain('rev=rev-1');
    });
  });

  it('shows the restart entry for pending fields and restarts explicitly', async () => {
    const config = makeConfig();
    config.applied = 'pending';
    config.pendingRestart = ['gateway.port'];
    const fetchMock = installFetch({ config: () => config });
    renderSurface();

    await findText(/已写入，重启后生效/);
    userClick(button(/立即重启/));

    await vi.waitFor(() =>
      expect(
        fetchMock.mock.calls.some(([url]) =>
          String(url).includes('/runtime-config/restart'),
        ),
      ).toBe(true),
    );
    await findText('已发送重启，配置将重新加载');
  });

  it('degrades honestly when the surface endpoint is missing (404/501)', async () => {
    installFetch({ surfaceStatus: 404 });
    renderSurface();
    await findText(/endpoint unsupported/);
    expect(button(/重试/)).toBeTruthy();

    cleanup();
    installFetch({ configStatus: 501 });
    renderSurface();
    await findText(/endpoint unsupported/);
  });

  it('renders a read failure with retry on 403 instead of a fake form', async () => {
    installFetch({ configStatus: 403 });
    renderSurface();
    await findText(/读取配置失败/);
    expect(hasText(/无权限读取/)).toBe(true);
    expect(byLabel('Gateway port')).toBeNull();
  });

  it('renders a capability bucket with only its mapped fields', async () => {
    installFetch({});
    renderSurface({ bucket: 'mcp' });
    expect(await findByLabel('MCP enabled')).toBeTruthy();
    expect(byLabel('Gateway port')).toBeNull();
  });
});
