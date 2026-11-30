import type { Component } from 'vue';

import { mount } from '@vue/test-utils';
import { defineComponent, h } from 'vue';

import {
  cleanup,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { __resetRequestForTests } from '@/core/request';
import { useInfrastructure } from '@/hooks/use-agentteams-infrastructure';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import BackendTab from './backend-tab.vue';

// 设置 → 后端 tab：逐槽位（内网/外网）地址 + 网关凭据（Basic/Bearer）。
// 关键契约：GET entries 回填认证方式/用户名（秘密只回 '***'）；保存时秘密
// 留空 → 发 '***' 保持旧值、绝不把 {url, auth} 降级成纯 URL；切回服务自身
// 认证 → 纯 URL（清除）；「测试」必须带表单里的草稿凭据。

const SAVE_URL = '/api/agentteams/setup/backends/';
const TEST_URL = '/api/agentteams/setup/backends/test/';
const INFRA_URL = '/api/agentteams/infrastructure';

interface RecordedCall {
  url: string;
  method: string;
  body?: unknown;
}

let calls: RecordedCall[] = [];
const wrappers: Array<{ unmount: () => void }> = [];

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

/** 已存凭据（秘密脱敏为 '***'）的后端配置。 */
function savedState() {
  return {
    configured: true,
    backends: {
      controller: {
        configured: true,
        candidates: ['http://int:8090', 'http://ext:8090'],
      },
    },
    entries: {
      controller: {
        internal: {
          url: 'http://int:8090',
          auth: { type: 'basic', username: 'gw', password: '***' },
        },
        external: {
          url: 'http://ext:8090',
          auth: { type: 'bearer', token: '***' },
        },
      },
    },
    effective: {},
    embedded: { defaults: {}, healthy: null },
  };
}

interface FetchOptions {
  /** POST 保存的响应（缺省 `{ ok: true, effective: {}, switched: {} }`）。 */
  save?: () => Response;
  /** POST 测试的响应（缺省 `{ ok: true, results: { controller: [] } }`）。 */
  test?: () => Response;
}

function installFetch(state: unknown, options: FetchOptions = {}) {
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({
        url,
        method,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      });
      if (url.includes(INFRA_URL)) return json({});
      if (url.includes(TEST_URL)) {
        return (
          options.test?.() ?? json({ ok: true, results: { controller: [] } })
        );
      }
      if (method === 'POST') {
        return (
          options.save?.() ?? json({ ok: true, effective: {}, switched: {} })
        );
      }
      return json(state);
    },
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function renderTab(extra?: Component) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const host = () => [h(BackendTab), extra ? h(extra) : null];
  wrappers.push(
    mount(host, {
      attachTo: document.body,
      global: { plugins: [[VueQueryPlugin, { queryClient }]] },
    }),
  );
  return { invalidate, queryClient };
}

function byLabel<T extends HTMLElement = HTMLInputElement>(label: string): T {
  return must<T>(`[aria-label="${label}"]`);
}

function queryByLabel(label: string): HTMLElement | null {
  return query(`[aria-label="${label}"]`);
}

function buttonNamed(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => el.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

/** 等到条件成立（等价于 testing-library 的 `waitFor`）。 */
async function waitFor(check: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await settle(10);
  }
  throw new Error(`等待超时：${label}`);
}

async function findByLabel<T extends HTMLElement = HTMLInputElement>(
  label: string,
): Promise<T> {
  await waitFor(() => queryByLabel(label) !== null, label);
  return byLabel<T>(label);
}

async function chooseAuth(label: string, value: string): Promise<void> {
  userClick(byLabel<HTMLButtonElement>(label));
  await settle();
  userClick(must(`[role="option"][data-value="${value}"]`));
  await settle();
}

function posted(urlPart: string): RecordedCall[] {
  return calls.filter(
    (c) =>
      c.method === 'POST' &&
      c.url.includes(urlPart) &&
      (urlPart === TEST_URL || !c.url.includes(TEST_URL)),
  );
}

function savedBody() {
  const call = posted(SAVE_URL)[0];
  expect(call).toBeTruthy();
  return call?.body as { backends: Record<string, Record<string, unknown>> };
}

function testedBody() {
  const call = posted(TEST_URL)[0];
  expect(call).toBeTruthy();
  return call?.body as { backends: Record<string, Record<string, unknown>> };
}

beforeEach(() => {
  calls = [];
  __resetRequestForTests();
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
});

describe('BackendTab（设置 → 后端）', () => {
  it('回填已存的 Basic / Bearer 凭据：认证方式 + 用户名，秘密只显示占位', async () => {
    installFetch(savedState());
    renderTab();

    const internalUrl = await findByLabel('AgentTeams Controller 内网 地址');
    expect(internalUrl.value).toBe('http://int:8090');
    expect(byLabel('AgentTeams Controller 内网 用户名').value).toBe('gw');

    const password = byLabel('AgentTeams Controller 内网 密码');
    expect(password.value).toBe('');
    expect(password.placeholder).toBe('已保存 · 留空保持');
    expect(password.type).toBe('password');

    expect(byLabel('AgentTeams Controller 外网 地址').value).toBe(
      'http://ext:8090',
    );
    const token = byLabel('AgentTeams Controller 外网 Token');
    expect(token.value).toBe('');
    expect(token.placeholder).toBe('已保存 · 留空保持');

    const internalAuth = byLabel<HTMLButtonElement>(
      'AgentTeams Controller 内网 认证方式',
    );
    expect(internalAuth.getAttribute('role')).toBe('combobox');
    expect(internalAuth.textContent).toContain('Basic');
    expect(
      byLabel('AgentTeams Controller 外网 认证方式').textContent,
    ).toContain('Bearer');
  });

  it('保存时秘密留空 → 发 *** 保持旧值，对象形态不降级为字符串；保存后回填仍为已存', async () => {
    installFetch(savedState());
    renderTab();
    await findByLabel('AgentTeams Controller 内网 地址');

    buttonNamed('保存配置').click();
    await waitFor(() => posted(SAVE_URL).length > 0, '保存请求');

    const backends = savedBody().backends;
    expect(backends.controller?.internal).toEqual({
      url: 'http://int:8090',
      auth: { type: 'basic', username: 'gw', password: '***' },
    });
    expect(backends.controller?.external).toEqual({
      url: 'http://ext:8090',
      auth: { type: 'bearer', token: '***' },
    });
    expect(backends.controller).not.toEqual({
      internal: 'http://int:8090',
      external: 'http://ext:8090',
    });

    // 保存后重新 GET entries 回填：凭据仍以 stored 形态存在。
    await waitFor(
      () => calls.filter((c) => c.method === 'GET').length >= 2,
      '保存后重新读取',
    );
    expect(byLabel('AgentTeams Controller 内网 密码').placeholder).toBe(
      '已保存 · 留空保持',
    );
  });

  it('切回「服务自身认证」→ 该槽位保存为纯 URL（清除凭据），另一槽位凭据不受影响', async () => {
    installFetch(savedState());
    renderTab();
    await findByLabel('AgentTeams Controller 内网 地址');

    await chooseAuth('AgentTeams Controller 内网 认证方式', 'none');

    expect(queryByLabel('AgentTeams Controller 内网 用户名')).toBeNull();
    expect(queryByLabel('AgentTeams Controller 内网 密码')).toBeNull();

    buttonNamed('保存配置').click();
    await waitFor(() => posted(SAVE_URL).length > 0, '保存请求');

    const backends = savedBody().backends;
    expect(backends.controller?.internal).toBe('http://int:8090');
    expect(backends.controller?.external).toEqual({
      url: 'http://ext:8090',
      auth: { type: 'bearer', token: '***' },
    });
  });

  it('「测试」带草稿凭据：新填密码随请求发送，未改的槽位发 *** 保持', async () => {
    installFetch(savedState());
    renderTab();
    const password = await findByLabel('AgentTeams Controller 内网 密码');

    typeInto(password, 'draft-pass');
    await settle();
    byLabel<HTMLButtonElement>('测试 AgentTeams Controller').click();

    await waitFor(() => posted(TEST_URL).length > 0, '测试请求');

    const backends = testedBody().backends;
    expect(backends.controller?.internal).toEqual({
      url: 'http://int:8090',
      auth: { type: 'basic', username: 'gw', password: 'draft-pass' },
    });
    expect(backends.controller?.external).toEqual({
      url: 'http://ext:8090',
      auth: { type: 'bearer', token: '***' },
    });
    // 测试草稿不保存。
    expect(posted(SAVE_URL)).toHaveLength(0);
  });

  it('选了 Basic 但既没填密码也没已存凭据 → 拦住保存并给可读提示（不静默降级成纯 URL）', async () => {
    installFetch({
      configured: true,
      backends: { controller: { configured: true, candidates: [] } },
      entries: {},
      effective: {},
      embedded: { defaults: {}, healthy: null },
    });
    renderTab();

    typeInto(
      await findByLabel('AgentTeams Controller 内网 地址'),
      'http://int:8090',
    );
    await settle();
    await chooseAuth('AgentTeams Controller 内网 认证方式', 'basic');
    typeInto(byLabel('AgentTeams Controller 内网 用户名'), 'gw');
    await settle();
    buttonNamed('保存配置').click();
    await settle();

    expect(must('span.text-destructive').textContent).toMatch(/请填写网关密码/);
    expect(posted(SAVE_URL)).toHaveLength(0);
  });

  // ── 以下为转写时补充的用例（原版没有） ─────────────────────────────

  it('保存生效：基础设施查询被失效并重新请求；按返回的 switched / effective 出切换提示', async () => {
    installFetch(savedState(), {
      save: () =>
        json({
          ok: true,
          effective: { controller: 'http://ext:8090' },
          switched: { controller: true },
        }),
      test: () =>
        json({
          ok: true,
          results: {
            controller: [
              {
                url: 'http://int:8090',
                ok: false,
                httpOk: false,
                ms: null,
                detail: '连接失败',
              },
              {
                url: 'http://ext:8090',
                ok: true,
                httpOk: true,
                ms: 12,
                detail: '可用',
              },
            ],
          },
        }),
    });
    // 概览页基础设施面板的替身：用真实的 hook 订阅同一个查询。
    const Panel = defineComponent({
      setup() {
        const infra = useInfrastructure();
        return () => h('i', { 'data-testid': 'infra' }, infra.status.value);
      },
    });
    const { invalidate } = renderTab(Panel);
    await findByLabel('AgentTeams Controller 内网 地址');
    await waitFor(
      () => calls.some((c) => c.url.includes(INFRA_URL)),
      '基础设施首次请求',
    );
    const before = calls.filter((c) => c.url.includes(INFRA_URL)).length;

    buttonNamed('保存配置').click();
    await waitFor(
      () => calls.filter((c) => c.url.includes(INFRA_URL)).length > before,
      '基础设施重新请求',
    );
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: ['agentteams-infrastructure'],
    });

    // 保存后自动测一次已保存的列表。
    await waitFor(() => posted(TEST_URL).length > 0, '保存后自动测试');
    expect(testedBody().backends).toEqual(savedBody().backends);
    await waitFor(
      () => document.body.textContent?.includes('12ms · 可用') ?? false,
      '测试结果行',
    );
    const text = document.body.textContent ?? '';
    expect(text).toContain('AgentTeams Controller：已切换到最快可达地址');
    expect(text).toContain('已保存，立即生效');
    expect(text).toContain('连接失败');
    expect(text).toContain('当前候选顺序：http://int:8090 → http://ext:8090');
  });

  it('保存失败：显示服务端 error，不重新读取、不失效查询、不自动测试', async () => {
    installFetch(savedState(), {
      save: () => json({ ok: false, error: '地址不在白名单' }, 400),
    });
    const { invalidate } = renderTab();
    await findByLabel('AgentTeams Controller 内网 地址');

    buttonNamed('保存配置').click();
    await waitFor(() => query('span.text-destructive') !== null, '错误提示');

    expect(must('span.text-destructive').textContent).toBe('地址不在白名单');
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(1);
    expect(invalidate).not.toHaveBeenCalled();
    expect(posted(TEST_URL)).toHaveLength(0);
    expect(document.body.textContent).not.toContain('已保存，立即生效');
  });

  it('嵌入式探测健康且未配置内网地址 → 预填内置默认并标「嵌入式探测」；必需后端无候选时告警；空地址不能测试', async () => {
    installFetch({
      configured: false,
      backends: {},
      entries: {},
      effective: {},
      embedded: { defaults: {}, healthy: { controller: true } },
    });
    renderTab();
    const internal = await findByLabel('AgentTeams Controller 内网 地址');

    expect(internal.value).toBe('http://agentteams-controller:8090');
    const text = document.body.textContent ?? '';
    expect(text).toContain('嵌入式探测');
    expect(text).toContain('无可用地址（影响登录/数据面）');
    expect(
      byLabel<HTMLButtonElement>('测试 AgentTeams Controller').disabled,
    ).toBe(false);
    // matrix 没有健康探测结果：不预填，「测试」不可点。
    expect(byLabel('Matrix 服务器 内网 地址').value).toBe('');
    expect(byLabel<HTMLButtonElement>('测试 Matrix 服务器').disabled).toBe(
      true,
    );

    // 改掉预填值后徽标消失。
    typeInto(internal, 'http://other:1');
    await settle();
    expect(document.body.textContent).not.toContain('嵌入式探测');
  });

  it('切换凭据类型：只有同类型的已存秘密才允许留空保持', async () => {
    installFetch(savedState());
    renderTab();
    await findByLabel('AgentTeams Controller 内网 地址');

    // 内网原为 Basic（已存）；改成 Bearer 后没有可沿用的秘密。
    await chooseAuth('AgentTeams Controller 内网 认证方式', 'bearer');
    const token = byLabel('AgentTeams Controller 内网 Token');
    expect(token.placeholder).toBe('网关 Bearer token');

    buttonNamed('保存配置').click();
    await settle();
    expect(must('span.text-destructive').textContent).toBe(
      'AgentTeams Controller 内网：请填写网关 Bearer token（或切回「服务自身认证」）。',
    );
    expect(posted(SAVE_URL)).toHaveLength(0);
  });
});
