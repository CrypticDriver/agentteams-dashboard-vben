import type { WorkerResponse } from '@/lib/agentteams-api';

import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkersSection from './workers-section.vue';

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  refetch: vi.fn(),
  workers: [] as WorkerResponse[],
}));

vi.mock('@/hooks/use-agentteams-workers', async () => {
  const { ref } = await import('vue');
  return {
    useWorkers: () => ({
      data: ref(mocks.workers),
      refetch: mocks.refetch,
      isLoading: ref(false),
      isError: ref(false),
      isRefetching: ref(false),
    }),
  };
});

vi.mock('@/lib/search-context', async () => {
  const { ref } = await import('vue');
  return { useSearch: () => ({ searchQuery: ref('') }) };
});

vi.mock('@/lib/use-view-mode', async () => {
  const { ref } = await import('vue');
  return {
    useViewMode: () => ({
      viewMode: ref('table'),
      handleViewModeChange: vi.fn(),
    }),
  };
});

vi.mock('@/hooks/use-model-selection', async () => {
  const { ref } = await import('vue');
  return {
    useModelSelection: () => ({
      options: ref([]),
      providers: ref([]),
      aiRoutes: ref([]),
      sessionIssue: ref(null),
    }),
  };
});

vi.mock('@/hooks/use-agentteams-mutations', async () => {
  const { ref } = await import('vue');
  const mutation = () => ({ mutate: vi.fn(), isPending: ref(false) });
  return {
    useCreateWorker: mutation,
    useDeleteWorker: mutation,
    useWakeWorker: mutation,
    useSleepWorker: mutation,
    useEnsureReadyWorker: mutation,
    useUpdateWorker: () => ({ mutate: mocks.update, isPending: ref(false) }),
  };
});

vi.mock('./workers/worker-card.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
    default: defineComponent({
      inheritAttrs: false,
      props: { worker: { type: Object, required: true } },
      emits: ['edit', 'view'],
      setup(props, { emit }) {
        const name = () => (props.worker as WorkerResponse).name;
        return () =>
          h('div', [
            h('button', { onClick: () => emit('edit') }, `edit-${name()}`),
            h('button', { onClick: () => emit('view') }, `view-${name()}`),
          ]);
      },
    }),
  };
});

// 卡片视图已移除行内编辑；本组用例验证「详情先读后写」，走表格视图的编辑/查看入口。
vi.mock('./workers/worker-table.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
    default: defineComponent({
      inheritAttrs: false,
      props: { workers: { type: Array, required: true } },
      emits: ['edit', 'view'],
      setup(props, { emit }) {
        return () =>
          h(
            'div',
            (props.workers as WorkerResponse[]).map((worker) =>
              h('div', { key: worker.name }, [
                h(
                  'button',
                  { onClick: () => emit('edit', worker) },
                  `edit-${worker.name}`,
                ),
                h(
                  'button',
                  { onClick: () => emit('view', worker) },
                  `view-${worker.name}`,
                ),
              ]),
            ),
          );
      },
    }),
  };
});

vi.mock('./workers/worker-detail-dialog.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
    default: defineComponent({
      inheritAttrs: false,
      props: { worker: { type: Object, default: null } },
      setup(props) {
        return () =>
          props.worker
            ? h(
                'output',
                { 'data-testid': 'detail' },
                JSON.stringify(props.worker),
              )
            : null;
      },
    }),
  };
});

vi.mock('./workers/worker-edit-dialog.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
    default: defineComponent({
      inheritAttrs: false,
      props: {
        open: { type: Boolean, required: true },
        value: { type: Object, required: true },
      },
      emits: ['update:value', 'submit'],
      setup(props, { emit }) {
        return () =>
          props.open
            ? h('div', [
                h(
                  'output',
                  { 'data-testid': 'edit' },
                  JSON.stringify(props.value),
                ),
                h(
                  'button',
                  {
                    onClick: () =>
                      emit('update:value', {
                        ...props.value,
                        model: 'changed',
                      }),
                  },
                  'change-model',
                ),
                h('button', { onClick: () => emit('submit') }, 'save-edit'),
              ])
            : null;
      },
    }),
  };
});

const detail: WorkerResponse = {
  name: 'a',
  runtime: 'qwenpaw',
  model: 'original',
  phase: 'Running',
  state: 'Running',
  containerManaged: true,
  image: 'fixture',
  containerState: 'running',
  matrixUserID: '@a:fixture',
  roomID: '!a:fixture',
  message: '',
  team: '',
  role: '',
  envEditable: true,
  env: { KEEP: 'fixture' },
  skills: ['existing'],
  agents: 'existing prompt',
  mcpServers: [{ name: 'm', url: 'http://fixture', transport: 'sse' }],
};

function byText(text: string): HTMLElement {
  const found = queryAll('button').find((el) => el.textContent === text);
  if (!found) throw new Error(`找不到按钮：${text}`);
  return found;
}

const testId = (id: string) => query(`[data-testid="${id}"]`);
const testIdText = (id: string) =>
  must(`[data-testid="${id}"]`).textContent ?? '';

describe('Worker list detail-before-write', () => {
  beforeEach(() => {
    mocks.update.mockReset();
    mocks.refetch.mockReset();
    localStorage.clear();
    mocks.workers = [
      { name: 'a', runtime: 'qwenpaw', model: 'original', phase: 'Running' },
      { name: 'b', runtime: 'qwenpaw', phase: 'Running' },
    ] as WorkerResponse[];
    useAgentTeamsStore.setState({ isConnected: true });
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('{}', {
            status: 404,
            headers: { 'Content-Type': 'application/json' },
          }),
      ),
    );
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('does not fetch per-row details while rendering the collection', async () => {
    const get = vi.spyOn(agentteamsApi, 'getWorker');
    mountBody(WorkersSection);
    await settle();
    expect(get).not.toHaveBeenCalled();
  });

  it('waits for full detail before editing and preserves existing env/skills/MCP when saving', async () => {
    let finish!: (_worker: WorkerResponse) => void;
    const get = vi.spyOn(agentteamsApi, 'getWorker').mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    mountBody(WorkersSection);
    await settle();
    byText('edit-a').click();
    await settle();
    expect(testId('edit')).toBeNull();
    expect(mocks.update).not.toHaveBeenCalled();

    finish(detail);
    await settle();
    expect(JSON.parse(testIdText('edit'))).toMatchObject({
      skills: ['existing'],
      env: { KEEP: 'fixture' },
      agents: 'existing prompt',
      mcpServers: detail.mcpServers,
    });

    byText('change-model').click();
    await settle();
    byText('save-edit').click();
    await settle();
    expect(mocks.update).toHaveBeenCalledWith(
      expect.objectContaining({
        name: 'a',
        data: expect.objectContaining({
          model: 'changed',
          skills: ['existing'],
          agents: 'existing prompt',
          mcpServers: detail.mcpServers,
        }),
      }),
      expect.anything(),
    );
    expect(mocks.update.mock.calls[0]?.[0].data).not.toHaveProperty('env');
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('keeps details and edit controls unavailable after a failed detail read', async () => {
    vi.spyOn(agentteamsApi, 'getWorker').mockRejectedValue(
      new Error('offline'),
    );
    mountBody(WorkersSection);
    await settle();
    byText('edit-a').click();
    await vi.waitFor(() => expect(query('[role="status"]')).toBeNull());
    expect(testId('edit')).toBeNull();
    expect(testId('detail')).toBeNull();
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it('opens a view with full detail rather than the list snapshot', async () => {
    const get = vi.spyOn(agentteamsApi, 'getWorker').mockResolvedValue(detail);
    mountBody(WorkersSection);
    await settle();
    byText('view-a').click();
    await vi.waitFor(() =>
      expect(testIdText('detail')).toContain('existing prompt'),
    );
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('ignores a late response from a previously selected Worker', async () => {
    const finish: Record<string, (_worker: WorkerResponse) => void> = {};
    vi.spyOn(agentteamsApi, 'getWorker').mockImplementation(
      (name) =>
        new Promise((resolve) => {
          finish[name] = resolve;
        }),
    );
    mountBody(WorkersSection);
    await settle();
    byText('edit-a').click();
    byText('view-b').click();
    await settle();
    finish.b?.({ ...detail, name: 'b' });
    await settle();
    finish.a?.(detail);
    await settle();
    expect(JSON.parse(testIdText('detail')).name).toBe('b');
    expect(testId('edit')).toBeNull();
  });
});
