import type { WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import { ref } from 'vue';

import {
  cleanup,
  mountHost,
  must,
  query,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkerDrawer from './worker-drawer.vue';

// 抽屉只是 Dialog 壳；面板本体不在本批范围，这里换成一个把入参与事件
// 原样暴露出来的替身，只验证壳层的挂载条件、透传与事件转发。
vi.mock('./worker-detail-panel.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      name: 'WorkerDetailPanelStub',
      props: {
        modelOptions: { type: Array, required: true },
        sessionIssue: { type: String, default: undefined },
        userLevel: { type: Number, required: true },
        worker: { type: Object, required: true },
      },
      emits: ['close', 'changed', 'deleted'],
      setup(props, { emit }) {
        return () =>
          h('div', { 'data-testid': 'panel' }, [
            h(
              'output',
              { 'data-testid': 'panel-props' },
              JSON.stringify({
                worker: (props.worker as { name: string }).name,
                modelOptions: props.modelOptions,
                sessionIssue: props.sessionIssue ?? null,
                userLevel: props.userLevel,
              }),
            ),
            h(
              'button',
              { type: 'button', onClick: () => emit('close') },
              'close',
            ),
            h(
              'button',
              { type: 'button', onClick: () => emit('changed') },
              'changed',
            ),
            h(
              'button',
              { type: 'button', onClick: () => emit('deleted') },
              'deleted',
            ),
          ]);
      },
    }),
  };
});

const worker = {
  name: 'worker-a',
  phase: 'Running',
  state: 'Running',
  containerManaged: true,
  model: 'gpt-5',
  runtime: 'copaw',
  image: 'img:latest',
  containerState: 'running',
  matrixUserID: '@worker-a:server',
  roomID: '!room:server',
  message: '',
  team: 'team-alpha',
  role: 'worker',
} as unknown as WorkerResponse;

const MODEL_OPTIONS: ModelSelectionOption[] = [
  { alias: 'qwen3.6-plus', kind: 'builtin' },
];

async function renderDrawer(initial: null | WorkerResponse, userLevel = 3) {
  const target = ref<null | WorkerResponse>(initial);
  const handlers = {
    onOpenChange: vi.fn((_open: boolean) => {}),
    onChanged: vi.fn(),
    onDeleted: vi.fn(),
  };
  mountHost({
    components: { WorkerDrawer },
    setup: () => ({
      target,
      userLevel,
      modelOptions: MODEL_OPTIONS,
      ...handlers,
    }),
    template: `
      <WorkerDrawer
        :worker="target"
        :model-options="modelOptions"
        session-issue="会话已过期"
        :user-level="userLevel"
        @update:open="onOpenChange"
        @changed="onChanged"
        @deleted="onDeleted"
      />
    `,
  });
  await settle();
  return { target, ...handlers };
}

function panelButton(name: string): HTMLButtonElement {
  const found = [
    ...must('[data-testid="panel"]').querySelectorAll('button'),
  ].find((el) => el.textContent === name);
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

afterEach(() => {
  cleanup();
});

describe('WorkerDrawer（Dialog 壳）', () => {
  it('没有 worker 时整棵子树不挂载', async () => {
    await renderDrawer(null);
    expect(query('[role="dialog"]')).toBeNull();
    expect(query('[data-testid="panel"]')).toBeNull();
  });

  it('有 worker 时打开抽屉，并带屏幕阅读器标题与描述', async () => {
    await renderDrawer(worker);
    const dialog = must('[role="dialog"]');
    expect(dialog.textContent).toContain('Worker 详情');
    expect(dialog.textContent).toContain('Worker 详情面板');
    expect(must('[data-slot="dialog-header"]').className).toContain('sr-only');
    // 抽屉自己不画关闭按钮，关闭入口在面板头部
    expect(query('[data-slot="dialog-close"]')).toBeNull();
  });

  it('把 worker / 模型候选 / 会话问题 / 账号等级原样交给面板', async () => {
    await renderDrawer(worker, 2);
    expect(
      JSON.parse(must('[data-testid="panel-props"]').textContent ?? ''),
    ).toEqual({
      worker: 'worker-a',
      modelOptions: MODEL_OPTIONS,
      sessionIssue: '会话已过期',
      userLevel: 2,
    });
  });

  it('面板的 close / changed / deleted 转成抽屉自己的事件', async () => {
    const handlers = await renderDrawer(worker);
    panelButton('close').click();
    panelButton('changed').click();
    panelButton('deleted').click();
    expect(handlers.onOpenChange).toHaveBeenCalledTimes(1);
    expect(handlers.onOpenChange).toHaveBeenCalledWith(false);
    expect(handlers.onChanged).toHaveBeenCalledTimes(1);
    expect(handlers.onDeleted).toHaveBeenCalledTimes(1);
  });

  it('worker 置空后面板随之卸载', async () => {
    const { target } = await renderDrawer(worker);
    expect(query('[data-testid="panel"]')).not.toBeNull();
    target.value = null;
    await settle();
    expect(query('[data-testid="panel"]')).toBeNull();
  });
});
