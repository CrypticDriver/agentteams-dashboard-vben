import type { MockAppInstance } from '../src/app';
import type { Client } from './helpers';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { at, bodyOf, createTestApp, loginAs, statusOf } from './helpers';

const SPEC_LIST = '/api/agentteams/agentspecs/nacos/list/';
const SPEC_DETAIL = '/api/agentteams/agentspecs/nacos/detail/';
const INFRA = '/api/agentteams/infrastructure/';

const PROXY_CACHE = 'no-store, no-cache, must-revalidate, proxy-revalidate';
const FROM = 'github.com/example/repo';
const DEFAULT_INFRA = {
  controller: { healthy: true, version: '1.4.1' },
  kubernetes: { healthy: false, version: 'unknown' },
  minio: {
    healthy: true,
    endpoint: 'http://agentteams-controller:9000',
    buckets: [],
  },
  matrix: { healthy: true, homeserver: 'http://agentteams-controller:6167' },
  higress: {
    mode: 'direct',
    gateway: {
      configured: true,
      endpoint: 'http://aigw-local.agentteams.io:8080',
      state: 'reachable',
      httpStatus: 401,
    },
    console: {
      configured: true,
      endpoint: 'http://agentteams-controller:8001',
      state: 'reachable',
      httpStatus: 200,
    },
    healthy: true,
  },
  sglang: { healthy: false, endpoint: '' },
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

async function control(path: string, body: unknown): Promise<void> {
  const reply = await admin.post(path, { body });
  expect(reply.status).toBe(200);
}

async function patch(slice: string, body: unknown): Promise<void> {
  const reply = await admin.call('PATCH', `/__mock/state/${slice}`, { body });
  expect(reply.status).toBe(200);
}

/** 给某个后端配一个内网地址（等价于在「后端地址」对话框里保存）。 */
const configure = (backends: Record<string, string>): Promise<void> =>
  patch('system', {
    backends: {
      config: {
        addressMode: 'auto',
        backends: Object.fromEntries(
          Object.entries(backends).map(([name, url]) => [
            name,
            { internal: url },
          ]),
        ),
      },
    },
  });

describe('agentspecs：Nacos Agent 模板目录（03 §9.2）', () => {
  it('list：种子两条（一条没有版本）；BFF 本地路由不带代理防缓存头', async () => {
    const reply = await admin.get(SPEC_LIST);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).not.toBe(PROXY_CACHE);
    expect(reply.body).toEqual({
      items: [
        {
          name: 'zk-steward',
          description: '知识库管家',
          version: '0.0.1',
          from: FROM,
          scope: 'PUBLIC',
        },
        {
          name: 'draft-agent',
          description: '尚未发布版本的模板',
          version: '',
          from: FROM,
          scope: 'PUBLIC',
        },
      ],
    });
  });

  it('list：未配置 400；上游失败是 200 + note；seed=empty → 空列表', async () => {
    await patch('catalog', { agentspecs: { note: 'Nacos 请求超时' } });
    const noted = await admin.get(SPEC_LIST);
    expect(noted.status).toBe(200);
    expect(at(noted.body, 'note')).toBe('Nacos 请求超时');
    expect(at(noted.body, 'items')).toHaveLength(2);

    await patch('catalog', { agentspecs: { nacosConfigured: false } });
    const unconfigured = await admin.get(SPEC_LIST);
    expect(unconfigured.status).toBe(400);
    expect(unconfigured.body).toEqual({ error: 'Nacos 未配置' });

    await control('/__mock/reset', { seed: 'empty' });
    expect(await bodyOf(admin.get(SPEC_LIST))).toEqual({ items: [] });
  });

  it('detail：命中返回预填映射', async () => {
    const reply = await admin.get(
      `${SPEC_DETAIL}?name=zk-steward&version=0.0.1`,
    );
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      name: 'zk-steward',
      image: 'hiclaw/worker-agent:latest',
      runtime: 'openclaw',
      soul: '## 你的身份\n结构优先',
      description: '知识库管家',
      version: '0.0.1',
      from: FROM,
    });
  });

  it('detail：参数 400 → 未配置 502 → 取不到内容 502', async () => {
    const cases: [string, number, string][] = [
      ['', 400, '缺少 name 或 version 参数'],
      ['?name=zk-steward', 400, '缺少 name 或 version 参数'],
      ['?name=&version=0.0.1', 400, '缺少 name 或 version 参数'],
      ['?name=bad%20name&version=0.0.1', 400, '非法 AgentSpec 名称'],
      ['?name=-x&version=0.0.1', 400, '非法 AgentSpec 名称'],
      ['?name=zk-steward&version=..%2F1', 400, '非法版本号'],
      ['?name=zk-steward&version=9.9.9', 502, 'AgentSpec 内容为空'],
      ['?name=ghost&version=0.0.1', 502, 'AgentSpec 内容为空'],
    ];
    for (const [search, status, error] of cases) {
      const reply = await admin.get(`${SPEC_DETAIL}${search}`);
      expect(reply.status).toBe(status);
      expect(reply.body).toEqual({ error });
    }

    // 参数校验先于配置检查；未配置在 detail 上是 502（list 上是 400）。
    await patch('catalog', { agentspecs: { nacosConfigured: false } });
    const invalid = await admin.get(`${SPEC_DETAIL}?name=zk-steward`);
    expect(invalid.status).toBe(400);
    const unconfigured = await admin.get(
      `${SPEC_DETAIL}?name=zk-steward&version=0.0.1`,
    );
    expect(unconfigured.status).toBe(502);
    expect(unconfigured.body).toEqual({ error: 'Nacos 未配置' });
  });

  it('不经 Controller、没有权限门；PATCH 进来的模板立即可读', async () => {
    await control('/__mock/deployment', { controllerHealthy: false });
    const observer = await loginAs(mock.app, 'observer');
    expect(await statusOf(observer.get(SPEC_LIST))).toBe(200);
    expect(
      await statusOf(
        observer.get(`${SPEC_DETAIL}?name=zk-steward&version=0.0.1`),
      ),
    ).toBe(200);

    await patch('catalog', {
      agentspecs: {
        detail: { 'new-spec@1.0.0': { name: 'new-spec', runtime: 'hermes' } },
      },
    });
    expect(
      await bodyOf(admin.get(`${SPEC_DETAIL}?name=new-spec&version=1.0.0`)),
    ).toEqual({ name: 'new-spec', runtime: 'hermes' });
    const anonymous = await mock.app.request(SPEC_LIST);
    expect(anonymous.status).toBe(401);
  });

  it('无状态部署：整组 501（capability=nacos）', async () => {
    await control('/__mock/deployment', { authMode: 'stateless' });
    for (const pending of [
      admin.get(SPEC_LIST),
      admin.get(`${SPEC_DETAIL}?name=zk-steward&version=0.0.1`),
    ]) {
      const reply = await pending;
      expect(reply.status).toBe(501);
      expect(reply.body).toMatchObject({
        success: false,
        code: 'STATIC_MODE_UNAVAILABLE',
        capability: 'nacos',
      });
    }
  });
});

describe('infrastructure：平台组件健康（03 §10）', () => {
  it('缺省（内置拓扑）：全绿，kubernetes 不可用，sglang 未配置', async () => {
    const reply = await admin.get(INFRA);
    expect(reply.status).toBe(200);
    expect(reply.headers.get('cache-control')).not.toBe(PROXY_CACHE);
    expect(reply.body).toEqual(DEFAULT_INFRA);
  });

  it('没有权限门；seed=empty 结果相同（不依赖业务数据）', async () => {
    const observer = await loginAs(mock.app, 'observer');
    expect(await bodyOf(observer.get(INFRA))).toEqual(DEFAULT_INFRA);
    await control('/__mock/reset', { seed: 'empty' });
    expect(await bodyOf(admin.get(INFRA))).toEqual(DEFAULT_INFRA);
    const anonymous = await mock.app.request(INFRA);
    expect(anonymous.status).toBe(401);
  });

  it('controller 不健康：仍 200，只有 controller 一格变红', async () => {
    await control('/__mock/deployment', { controllerHealthy: false });
    const reply = await admin.get(INFRA);
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({
      ...DEFAULT_INFRA,
      controller: { healthy: false, version: 'unknown' },
    });
  });

  it('k8s 部署：kubernetes 一格可用', async () => {
    await control('/__mock/deployment', { mode: 'k8s' });
    expect(at(await bodyOf(admin.get(INFRA)), 'kubernetes')).toEqual({
      healthy: true,
      version: 'v1.31.0',
    });
  });

  it('外部 Higress 模式：没有内置缺省 → 未配置；配了地址后按新地址探测', async () => {
    await control('/__mock/deployment', { higressAdapterMode: 'external' });
    expect(at(await bodyOf(admin.get(INFRA)), 'higress')).toEqual({
      mode: 'external',
      gateway: { configured: false, state: 'unconfigured' },
      console: { configured: false, state: 'unconfigured' },
      healthy: false,
    });

    await configure({
      'higress-gateway': 'http://gw.corp.example:8080',
      'higress-console': 'http://console-auth.corp.example:8001',
    });
    expect(at(await bodyOf(admin.get(INFRA)), 'higress')).toEqual({
      mode: 'external',
      gateway: {
        configured: true,
        endpoint: 'http://gw.corp.example:8080',
        state: 'reachable',
        httpStatus: 401,
      },
      // Console 要登录：任何 HTTP 应答都算可达。
      console: {
        configured: true,
        endpoint: 'http://console-auth.corp.example:8001',
        state: 'reachable',
        httpStatus: 401,
      },
      healthy: true,
    });
  });

  it('网关探测失败的两种形态：AI 路由 404 / 连不上；healthy 只看网关', async () => {
    await configure({
      'higress-gateway': 'http://gw-noroute.corp.example:8080',
    });
    expect(at(await bodyOf(admin.get(INFRA)), 'higress')).toMatchObject({
      mode: 'direct',
      gateway: {
        configured: true,
        endpoint: 'http://gw-noroute.corp.example:8080',
        state: 'unreachable',
        httpStatus: 404,
        error: 'AI route /v1/chat/completions not proxied (HTTP 404)',
      },
      console: { state: 'reachable', httpStatus: 200 },
      healthy: false,
    });

    await configure({
      'higress-gateway': 'http://gw.corp.example:8080',
      'higress-console': 'http://console-down.corp.example:8001',
    });
    expect(at(await bodyOf(admin.get(INFRA)), 'higress')).toEqual({
      mode: 'direct',
      gateway: {
        configured: true,
        endpoint: 'http://gw.corp.example:8080',
        state: 'reachable',
        httpStatus: 401,
      },
      console: {
        configured: true,
        endpoint: 'http://console-down.corp.example:8001',
        state: 'unreachable',
        error: 'fetch failed',
      },
      healthy: true,
    });

    await configure({ 'higress-gateway': 'http://gw-down.corp.example:8080' });
    expect(at(await bodyOf(admin.get(INFRA)), 'higress', 'gateway')).toEqual({
      configured: true,
      endpoint: 'http://gw-down.corp.example:8080',
      state: 'unreachable',
      error: 'fetch failed',
    });
  });

  it('minIO / Matrix / SGLang 跟着后端地址配置走', async () => {
    await configure({
      minio: 'http://minio-down.corp.example:9000',
      matrix: 'http://matrix.corp.example:6167',
      sglang: 'http://sglang.corp.example:30000',
    });
    const body = await bodyOf(admin.get(INFRA));
    expect(at(body, 'minio')).toEqual({
      healthy: false,
      endpoint: 'http://minio-down.corp.example:9000',
      buckets: [],
    });
    expect(at(body, 'matrix')).toEqual({
      healthy: true,
      homeserver: 'http://matrix.corp.example:6167',
    });
    expect(at(body, 'sglang')).toEqual({
      healthy: true,
      endpoint: 'http://sglang.corp.example:30000',
    });

    await configure({ sglang: 'http://sglang-down.corp.example:30000' });
    expect(at(await bodyOf(admin.get(INFRA)), 'sglang')).toEqual({
      healthy: false,
      endpoint: 'http://sglang-down.corp.example:30000',
    });
  });

  it('无状态部署：501（capability=infrastructure）', async () => {
    await control('/__mock/deployment', { authMode: 'stateless' });
    const reply = await admin.get(INFRA);
    expect(reply.status).toBe(501);
    expect(reply.body).toMatchObject({
      success: false,
      code: 'STATIC_MODE_UNAVAILABLE',
      capability: 'infrastructure',
    });
  });
});
