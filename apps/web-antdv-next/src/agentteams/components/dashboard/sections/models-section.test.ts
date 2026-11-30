import type { LlmProviderResponse } from '@/lib/higress-api';

import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ModelsSection from './models-section.vue';

// 原版 models-section.test.tsx 的 13 条用例。hooks 换成假实现（返回值按
// vue-query 的形状给 ref）；Dialog / AlertDialog 用真实封装（原版换成了直通）。

const mutations = {
  createProvider: vi.fn(),
  updateProvider: vi.fn(),
  deleteProvider: vi.fn(),
  createRoute: vi.fn(),
  updateRoute: vi.fn(),
  deleteRoute: vi.fn(),
  createConsumer: vi.fn(),
  bindConsumer: vi.fn(),
};

const providers: LlmProviderResponse[] = [
  { name: 'openai', type: 'openai', protocol: 'openai/v1', tokenCount: 1 },
  { name: 'deepseek', type: 'deepseek', protocol: 'openai/v1', tokenCount: 1 },
];
const routes = [
  {
    name: 'team-chat',
    pathPredicate: { matchType: 'PRE', matchValue: '/v1/chat/completions' },
    upstreams: [
      {
        provider: 'openai',
        weight: 100,
        modelMapping: { 'team-chat': 'gpt-4.1' },
      },
    ],
    modelPredicates: [{ matchType: 'EXACT', matchValue: 'team-chat' }],
    authConfig: { enabled: true, allowedCredentialTypes: ['key-auth'] },
    fallbackConfigWritable: true,
  },
];

const { mockRouteOverrides } = vi.hoisted(() => ({
  mockRouteOverrides: { value: undefined as unknown },
}));

vi.mock('@/hooks/use-agentteams-models', async () => {
  const { ref } = await import('vue');
  const idle = () => ({
    error: ref(null),
    isError: ref(false),
    isPending: ref(false),
  });
  return {
    useModels: () => ({
      data: ref(providers),
      isLoading: ref(false),
      error: ref(null),
    }),
    useAiRoutes: () => ({
      data: ref(mockRouteOverrides.value ?? routes),
      isLoading: ref(false),
      error: ref(null),
    }),
    useCreateModel: () => ({ mutate: mutations.createProvider, ...idle() }),
    useUpdateModel: () => ({ mutate: mutations.updateProvider, ...idle() }),
    useDeleteModel: () => ({ mutate: mutations.deleteProvider, ...idle() }),
    useCreateAiRoute: () => ({ mutate: mutations.createRoute, ...idle() }),
    useUpdateAiRoute: () => ({ mutate: mutations.updateRoute, ...idle() }),
    useDeleteAiRoute: () => ({ mutate: mutations.deleteRoute, ...idle() }),
  };
});

vi.mock('@/hooks/use-agentteams-managers', async () => {
  const { ref } = await import('vue');
  return { useManagers: () => ({ data: ref([{ model: 'team-chat' }]) }) };
});
vi.mock('@/hooks/use-agentteams-workers', async () => {
  const { ref } = await import('vue');
  return { useWorkers: () => ({ data: ref([]) }) };
});
vi.mock('@/hooks/use-higress-console-access', async () => {
  const { ref } = await import('vue');
  return {
    useHigressConsoleAccess: () => ({
      canManage: ref(true),
      isLoading: ref(false),
      reason: ref(undefined),
    }),
  };
});
vi.mock('@/hooks/use-agentteams-infrastructure', async () => {
  const { ref } = await import('vue');
  return {
    useInfrastructure: () => ({
      data: ref({
        higress: {
          mode: 'external',
          gateway: {
            state: 'reachable',
            endpoint: 'http://aigw-local.agentteams.io:8080',
          },
          console: { state: 'reachable', endpoint: 'http://console.local' },
          healthy: true,
        },
        services: [],
      }),
      isLoading: ref(false),
      error: ref(null),
    }),
  };
});
vi.mock('@/hooks/use-agentteams-consumers', async () => {
  const { ref } = await import('vue');
  return {
    useConsumers: () => ({
      data: ref([{ name: 'web-crawler', status: 'active' }]),
      isLoading: ref(false),
      error: ref(null),
      listUnsupported: ref(false),
    }),
  };
});
vi.mock('@/hooks/use-agentteams-mutations', async () => {
  const { ref } = await import('vue');
  return {
    useCreateConsumer: () => ({
      mutate: vi.fn(),
      mutateAsync: mutations.createConsumer,
      isPending: ref(false),
    }),
    useDeleteConsumer: () => ({
      mutate: vi.fn(),
      mutateAsync: vi.fn(),
      isPending: ref(false),
    }),
    useBindConsumer: () => ({
      mutate: vi.fn(),
      mutateAsync: mutations.bindConsumer,
      isPending: ref(false),
    }),
  };
});

function button(name: string): HTMLButtonElement {
  const found =
    query<HTMLButtonElement>(`button[aria-label="${name}"]`) ??
    queryAll<HTMLButtonElement>('button').find(
      (item) => item.textContent?.trim() === name,
    );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

/** 等价于 `screen.getByLabelText`：先找 aria-label，再找 `<label for>`。 */
function labelled<T extends HTMLElement = HTMLInputElement>(name: string): T {
  const direct = query<T>(`[aria-label="${name}"]`);
  if (direct) return direct;
  const label = queryAll<HTMLLabelElement>('label').find(
    (item) => item.textContent?.trim() === name,
  );
  const target = label?.htmlFor
    ? (document.querySelector<T>(`#${label.htmlFor}`) ?? null)
    : null;
  if (!target) throw new Error(`找不到表单项：${name}`);
  return target;
}

function textboxes(): HTMLInputElement[] {
  return queryAll<HTMLInputElement>('input').filter(
    (item) => !item.type || item.type === 'text',
  );
}

function selectValue(el: HTMLSelectElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

function hasText(text: string): boolean {
  return queryAll('p, span, td, h2, h3, div').some(
    (item) => item.textContent?.trim() === text,
  );
}

async function click(name: string) {
  userClick(button(name));
  await settle();
}

async function render() {
  mountBody(ModelsSection);
  await settle();
}

describe('ModelsSection', { timeout: 20_000 }, () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    mockRouteOverrides.value = undefined;
  });

  it('preserves the custom service port when editing a normalized provider', async () => {
    const [openai] = providers;
    if (!openai) throw new Error('fixture');
    openai.rawConfigs = {
      openaiCustomUrl: 'http://host.docker.internal/v1',
      openaiCustomServicePort: 58_317,
    };
    try {
      await render();
      await click('编辑 openai');
      expect(
        must<HTMLInputElement>(
          'input[placeholder="https://api.example.com/v1"]',
        ).value,
      ).toBe('http://host.docker.internal:58317/v1');
      await click('保存修改');
      expect(mutations.updateProvider).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            rawConfigs: expect.objectContaining({
              openaiCustomUrl: 'http://host.docker.internal:58317/v1',
            }),
          }),
        }),
        expect.any(Object),
      );
    } finally {
      delete openai.rawConfigs;
    }
  });

  it('retains provider form input when immediate validation fails', async () => {
    await render();
    expect(query('[aria-label="AI 路由分发说明"]')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/AI 路由按/);
    await click('添加提供商');

    const name = textboxes()[0];
    if (!name) throw new Error('找不到名称输入框');
    typeInto(name, 'new-provider');
    await settle();
    await click('创建提供商');

    expect(hasText('至少需要一个凭据')).toBe(true);
    expect(name.value).toBe('new-provider');
    expect(mutations.createProvider).not.toHaveBeenCalled();
  });

  it('keeps invalid fallback JSON visible in the route form', async () => {
    await render();
    await click('添加路由');

    const fallback = must<HTMLTextAreaElement>('textarea');
    expect(fallback.placeholder).toMatch(/maxRetries/);
    typeInto(fallback, '{invalid');
    await settle();
    await click('创建路由');

    expect(hasText('回退配置必须是有效 JSON')).toBe(true);
    expect(fallback.value).toBe('{invalid');
    expect(mutations.createRoute).not.toHaveBeenCalled();
  });

  it('submits a valid route creation form', async () => {
    await render();
    await click('添加路由');

    const name = textboxes()[0];
    if (!name) throw new Error('找不到路由名称输入框');
    typeInto(name, 'new-route');
    selectValue(labelled<HTMLSelectElement>('上游提供商'), 'openai');
    await settle();
    await click('创建路由');

    expect(mutations.createRoute).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'new-route',
        upstreams: [
          expect.objectContaining({ provider: 'openai', weight: 100 }),
        ],
      }),
      expect.any(Object),
    );
  });

  it('shows referenced routes before deleting a provider', async () => {
    await render();
    await click('删除 openai');

    expect(
      hasText('以下路由仍引用该提供商：team-chat。删除后这些路由将失效。'),
    ).toBe(true);
    userClick(must('[data-slot="alert-dialog-action"]'));
    await settle();
    expect(mutations.deleteProvider).toHaveBeenCalledWith(
      'openai',
      expect.any(Object),
    );
  });

  it('updates only the selected route Consumer allowlist and supports clearing it', async () => {
    await render();
    await click('编辑 team-chat');
    const consumers = labelled('授权 Consumer（逗号分隔）');
    typeInto(consumers, 'worker-alice, worker-bob,worker-alice,');
    await settle();
    await click('保存修改');
    expect(mutations.updateRoute).toHaveBeenLastCalledWith(
      expect.objectContaining({
        name: 'team-chat',
        data: expect.objectContaining({
          authConfig: expect.objectContaining({
            enabled: true,
            allowedConsumers: ['worker-alice', 'worker-bob'],
          }),
        }),
      }),
      expect.any(Object),
    );
    typeInto(consumers, '');
    await settle();
    await click('保存修改');
    expect(mutations.updateRoute).toHaveBeenLastCalledWith(
      expect.objectContaining({
        name: 'team-chat',
        data: expect.objectContaining({
          authConfig: expect.objectContaining({
            enabled: true,
            allowedConsumers: [],
          }),
        }),
      }),
      expect.any(Object),
    );
  });

  it('submits route edits and confirms route deletion', async () => {
    await render();
    await click('编辑 team-chat');
    await click('保存修改');
    expect(mutations.updateRoute).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'team-chat' }),
      expect.any(Object),
    );

    await click('删除 team-chat');
    expect(hasText('将删除 team-chat，此操作无法撤销。')).toBe(true);
    userClick(must('[data-slot="alert-dialog-action"]'));
    await settle();
    expect(mutations.deleteRoute).toHaveBeenCalledWith(
      'team-chat',
      expect.any(Object),
    );
  });

  it('switches a route to a new provider while preserving route structure', async () => {
    await render();
    await click('切换 team-chat 提供商');

    selectValue(labelled<HTMLSelectElement>('目标提供商'), 'deepseek');
    await settle();
    await click('切换并保存');

    expect(mutations.updateRoute).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'team-chat',
        data: expect.objectContaining({
          upstreams: [
            expect.objectContaining({
              provider: 'openai',
              weight: 0,
              modelMapping: { 'team-chat': 'gpt-4.1' },
            }),
            expect.objectContaining({ provider: 'deepseek', weight: 100 }),
          ],
        }),
      }),
      expect.any(Object),
    );
  });

  it('binds an existing consumer to the AI route', async () => {
    await render();
    await click('绑定 web-crawler');
    expect(mutations.bindConsumer).toHaveBeenCalledWith('web-crawler');
  });

  it('auto-binds a newly created consumer', async () => {
    mutations.createConsumer.mockResolvedValue({ name: 'my-consumer' });
    await render();
    await click('添加 Consumer');

    const input = must<HTMLInputElement>('input[placeholder="consumer-name"]');
    expect(textboxes()[0]).toBe(input);
    typeInto(input, 'my-consumer');
    await settle();
    await click('创建');

    await vi.waitFor(() =>
      expect(mutations.createConsumer).toHaveBeenCalledWith({
        name: 'my-consumer',
        credential_key: undefined,
      }),
    );
    await vi.waitFor(() =>
      expect(mutations.bindConsumer).toHaveBeenCalledWith('my-consumer'),
    );
  });

  it('shows the created API key in memory and copies it on demand', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    mutations.createConsumer.mockResolvedValue({
      name: 'my-consumer',
      api_key: 'sk-live-abcdef123456',
    });
    await render();
    await click('添加 Consumer');

    typeInto(
      must<HTMLInputElement>('input[placeholder="consumer-name"]'),
      'my-consumer',
    );
    await settle();
    await click('创建');

    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('sk-live-abcdef123456'),
    );
    await click('复制 API Key');
    await vi.waitFor(() =>
      expect(writeText).toHaveBeenCalledWith('sk-live-abcdef123456'),
    );

    await click('关闭');
    await vi.waitFor(() =>
      expect(document.body.textContent).not.toContain('sk-live-abcdef123456'),
    );
  });

  it('renders the current request-model binding', async () => {
    await render();

    expect(document.body.textContent).toContain('请求模型别名绑定');
    expect(hasText('gpt-4.1')).toBe(true);
    expect(
      queryAll('[title]').filter((item) => item.textContent?.trim() === '可用')
        .length,
    ).toBeGreaterThan(0);
  });

  it('opens the edit form for a route whose authConfig omits allowedCredentialTypes', async () => {
    // Backend routes may carry an authConfig that only sets `enabled`; the edit
    // form must not crash iterating a missing credential type list.
    mockRouteOverrides.value = [
      {
        name: 'legacy-route',
        pathPredicate: { matchType: 'PRE', matchValue: '/v1' },
        upstreams: [{ provider: 'openai', weight: 100, modelMapping: {} }],
        authConfig: { enabled: true },
      },
    ];

    await render();
    await click('编辑 legacy-route');

    expect(labelled('启用认证').checked).toBe(true);
  });
});
