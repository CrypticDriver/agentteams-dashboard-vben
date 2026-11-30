import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import {
  cleanup,
  mountHost,
  must,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import TeamMembersPanel from './team-members-panel.vue';

const mocks = vi.hoisted(() => ({
  updateWorkerMutate: vi.fn(),
  updateWorkerMutateAsync: vi.fn(),
  updateTeamMutateAsync: vi.fn(),
}));

vi.mock('@/hooks/use-agentteams-mutations', async () => {
  const { ref } = await import('vue');
  return {
    useUpdateTeam: () => ({
      mutateAsync: mocks.updateTeamMutateAsync,
      isPending: ref(false),
    }),
    useUpdateWorker: () => ({
      mutate: mocks.updateWorkerMutate,
      mutateAsync: mocks.updateWorkerMutateAsync,
      isPending: ref(false),
    }),
  };
});

class ResizeObserverStub {
  disconnect() {}
  observe() {}
  unobserve() {}
}

if (!('ResizeObserver' in window)) {
  Object.defineProperty(window, 'ResizeObserver', {
    value: ResizeObserverStub,
    configurable: true,
  });
}

const LONG_NAME = 'worker-with-a-very-long-name-that-must-not-squeeze-actions';

function worker(name: string, modelProvider?: string): WorkerResponse {
  return {
    name,
    phase: 'Running',
    state: 'Running',
    containerManaged: true,
    model: `${name}-model`,
    modelProvider,
    runtime: 'qwenpaw',
    image: 'img:latest',
    containerState: 'running',
    matrixUserID: `@${name}:server`,
    roomID: `!${name}:server`,
    message: '',
    team: 'alpha',
    role: 'worker',
    skills: [],
    mcpServers: [],
  } as unknown as WorkerResponse;
}

const team = {
  name: 'alpha',
  teamName: 'Alpha',
  leaderName: LONG_NAME,
  workerNames: ['w1'],
} as unknown as TeamResponse;

async function renderWith(
  workers: WorkerResponse[],
  modelOptions: ModelSelectionOption[] = [],
) {
  mountHost({
    components: { TeamMembersPanel },
    setup: () => ({ modelOptions, team, workers }),
    template: `
      <TeamMembersPanel
        :team="team"
        :workers="workers"
        :model-options="modelOptions"
      />
    `,
  });
  await settle();
}

function accName(el: Element): string {
  return (
    el.getAttribute('aria-label') ??
    (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim()
  );
}

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

/** testing-library `within(root)` 的最小等价物（按元素自身文本 / 可访问名匹配）。 */
function within(root: ParentNode) {
  const all = <T extends HTMLElement = HTMLElement>(selector: string) => [
    ...root.querySelectorAll<T>(selector),
  ];
  const one = <T>(found: T[], what: string): T => {
    if (found.length !== 1) {
      throw new Error(`${what} 期望 1 个，实际 ${found.length} 个`);
    }
    return found[0] as T;
  };
  return {
    byLabel: (label: string) =>
      all<HTMLInputElement>(`input[aria-label="${label}"]`),
    buttons: (name: string) =>
      all<HTMLButtonElement>('button').filter((el) => accName(el) === name),
    getButton(name: string) {
      return one(this.buttons(name), `按钮 ${name}`);
    },
    getByLabel(label: string) {
      return one(this.byLabel(label), `标签 ${label}`);
    },
    getByText(text: string) {
      return one(
        all('*').filter((el) => ownText(el) === text),
        `文本 ${text}`,
      );
    },
  };
}

const page = () => within(document.body);
const byTestId = (id: string) => must(`[data-testid="${id}"]`);
const dialogs = () => queryAll('[role="dialog"]');

function getDialog(): HTMLElement {
  const found = dialogs();
  if (found.length !== 1) {
    throw new Error(`弹窗期望 1 个，实际 ${found.length} 个`);
  }
  return found[0] as HTMLElement;
}

function resetMocks() {
  cleanup();
  mocks.updateWorkerMutate.mockReset();
  mocks.updateWorkerMutateAsync.mockReset();
  mocks.updateTeamMutateAsync.mockReset();
}

describe('teamMembersPanel · 成员行布局', () => {
  afterEach(resetMocks);

  it('姓名占满第一行剩余空间，角色/改模型/移除按钮不被挤压', async () => {
    await renderWith([worker(LONG_NAME), worker('w1')]);

    const leaderRow = byTestId(`member-${LONG_NAME}`);
    const name = within(leaderRow).getByText(LONG_NAME);
    expect(name.getAttribute('title')).toBe(LONG_NAME);
    expect(name.className).toContain('flex-1');
    expect(name.className).toContain('truncate');

    expect(within(leaderRow).getByText('Leader')).toBeTruthy();
    const change = within(leaderRow).getButton('改模型');
    expect(change.className).toContain('shrink-0');

    // 两行固定结构：外层不再 flex-wrap，模型与移除在第二行。
    expect(leaderRow.className).not.toContain('flex-wrap');
    expect(within(leaderRow).getByText(`${LONG_NAME}-model`)).toBeTruthy();

    const workerRow = byTestId('member-w1');
    const remove = within(workerRow).getButton('移除 w1');
    expect(remove.className).toContain('shrink-0');
    expect(within(workerRow).getButton('改模型')).toBeTruthy();
  });

  it('行内改模型把当前 provider 传入弹窗；provider 未改时只下发 model', async () => {
    await renderWith([worker(LONG_NAME), worker('w1', 'provider-a')]);

    userClick(within(byTestId('member-w1')).getButton('改模型'));
    await settle();

    const dialog = getDialog();
    // 行内与批量共用同一个模型弹窗（标题区分场景）。
    expect(within(dialog).getByText('编辑模型 - w1')).toBeTruthy();
    expect(within(dialog).getByLabel('Provider').value).toBe('provider-a');

    typeInto(within(dialog).getByLabel('请求模型别名'), 'w1-model-v2');
    await settle();
    userClick(within(dialog).getButton('保存'));

    expect(mocks.updateWorkerMutate).toHaveBeenCalledWith(
      { name: 'w1', data: { model: 'w1-model-v2' } },
      expect.objectContaining({
        onSuccess: expect.any(Function),
        onError: expect.any(Function),
      }),
    );
  });
});

function option(alias: string, providerName: string): ModelSelectionOption {
  return {
    alias,
    kind: 'configured',
    binding: {
      requestModelAlias: alias,
      routeName: `route-${alias}`,
      providerName,
      targetModel: `target-${alias}`,
      available: true,
    },
  };
}

function renderPanel(modelOptions: ModelSelectionOption[] = []) {
  return renderWith([worker(LONG_NAME), worker('w1')], modelOptions);
}

describe('teamMembersPanel · 批量模型画笔', () => {
  afterEach(resetMocks);

  it('批量区不再渲染内联下拉，只有两段摘要和两个「设置模型」按钮', async () => {
    await renderPanel();

    const leader = byTestId('batch-leader');
    const workers = byTestId('batch-workers');
    for (const column of [leader, workers]) {
      expect(within(column).byLabel('Provider')).toHaveLength(0);
      expect(within(column).byLabel('请求模型别名')).toHaveLength(0);
      expect(within(column).getByText('未设置（留空 = 不刷）')).toBeTruthy();
      expect(within(column).getButton('设置模型')).toBeTruthy();
    }
    expect(page().buttons('设置模型')).toHaveLength(2);
  });

  it('点击 Leader「设置模型」打开统一模型弹窗（不是另一套选择器）', async () => {
    await renderPanel();

    userClick(within(byTestId('batch-leader')).getButton('设置模型'));
    await settle();

    expect(dialogs()).toHaveLength(1);
    const dialog = getDialog();
    expect(within(dialog).getByText('批量设置模型 - Leader 批')).toBeTruthy();
    expect(within(dialog).getByText('模型访问与验证说明')).toBeTruthy();
    const provider = within(dialog).getByLabel('Provider');
    const model = within(dialog).getByLabel('请求模型别名');
    expect(
      provider.compareDocumentPosition(model) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('选 Provider→Model 保存只刷本地 Leader 行，不调用 updateWorker', async () => {
    await renderPanel([option('leader-model-v2', 'provider-a')]);

    userClick(within(byTestId('batch-leader')).getButton('设置模型'));
    await settle();
    const dialog = getDialog();
    // 选中模型时自动跟随网关绑定的 provider。
    typeInto(within(dialog).getByLabel('请求模型别名'), 'leader-model-v2');
    await settle();
    userClick(within(dialog).getButton('保存'));

    await vi.waitFor(() => expect(dialogs()).toHaveLength(0));
    expect(
      within(byTestId('batch-leader')).getByText(
        'provider-a · leader-model-v2',
      ),
    ).toBeTruthy();
    expect(byTestId(`member-${LONG_NAME}`).textContent).toContain(
      'leader-model-v2',
    );
    expect(byTestId('member-w1').textContent).toContain('w1-model');
    expect(mocks.updateWorkerMutate).not.toHaveBeenCalled();
    expect(mocks.updateWorkerMutateAsync).not.toHaveBeenCalled();

    // 保存成员时才把 model/provider 成对写回该行。
    userClick(byTestId('members-save'));
    await vi.waitFor(() =>
      expect(mocks.updateWorkerMutateAsync).toHaveBeenCalledWith({
        name: LONG_NAME,
        data: { model: 'leader-model-v2', modelProvider: 'provider-a' },
      }),
    );
  });

  it('清空选择保存 → 不刷行，摘要回到未设置', async () => {
    await renderPanel([option('leader-model-v2', 'provider-a')]);

    userClick(within(byTestId('batch-leader')).getButton('设置模型'));
    await settle();
    typeInto(page().getByLabel('请求模型别名'), 'leader-model-v2');
    await settle();
    userClick(page().getButton('保存'));
    await vi.waitFor(() => expect(dialogs()).toHaveLength(0));

    userClick(within(byTestId('batch-leader')).getButton('设置模型'));
    await settle();
    typeInto(page().getByLabel('请求模型别名'), '');
    await settle();
    userClick(page().getButton('保存'));
    await vi.waitFor(() => expect(dialogs()).toHaveLength(0));

    expect(
      within(byTestId('batch-leader')).getByText('未设置（留空 = 不刷）'),
    ).toBeTruthy();
    // 之前刷过的行保持原值（清空选择 ≠ 把空值刷给所有行）。
    expect(byTestId(`member-${LONG_NAME}`).textContent).toContain(
      'leader-model-v2',
    );
    expect(mocks.updateWorkerMutate).not.toHaveBeenCalled();
  });
});
