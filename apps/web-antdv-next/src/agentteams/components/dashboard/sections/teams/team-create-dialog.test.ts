import type { CreateTeamRequest, WorkerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import {
  cleanup,
  mountHost,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { agentteamsApi, buildWorkerMembers } from '@/lib/agentteams-api';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { parseWorkerNames } from './team-create-dialog';
import TeamCreateDialog from './team-create-dialog.vue';

vi.mock('@/lib/agentteams-api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/agentteams-api')>();
  return {
    ...actual,
    agentteamsApi: { createWorker: vi.fn() },
  };
});

// 原版把 Dialog / Select 换成原生元素来测；这里用真实的 ui 组件：
// Select 的候选 = 点开触发器后的 [role="option"]，选择 = 点候选项。

const MODEL_OPTIONS: ModelSelectionOption[] = [
  { alias: 'team-chat', kind: 'configured' },
  { alias: 'qwen3.6-plus', kind: 'builtin' },
];

const worker = (name: string, model?: string) =>
  ({ name, model }) as unknown as WorkerResponse;

async function renderDialog(
  value: CreateTeamRequest,
  workers: WorkerResponse[],
) {
  const onChange = vi.fn((_next: unknown) => {});
  const onWorkerCreated = vi.fn((_name: string) => {});
  mountHost({
    components: { TeamCreateDialog },
    setup: () => ({
      modelOptions: MODEL_OPTIONS,
      onChange,
      onWorkerCreated,
      value,
      workers,
    }),
    template: `
      <TeamCreateDialog
        open
        :value="value"
        :is-pending="false"
        :workers="workers"
        :model-options="modelOptions"
        @update:value="(next) => onChange(next)"
        @update:open="() => {}"
        @submit="() => {}"
        @worker-created="(name) => onWorkerCreated(name)"
      />
    `,
  });
  await settle();
  return { onChange, onWorkerCreated };
}

function accName(el: Element): string {
  return (
    el.getAttribute('aria-label') ??
    (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim()
  );
}

/** 等价于 `screen.getByRole('button', { name })`：必须恰好命中一个。 */
function getButton(name: RegExp | string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').filter((el) =>
    typeof name === 'string' ? accName(el) === name : name.test(accName(el)),
  );
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 期望 1 个，实际 ${found.length} 个`);
  }
  return found[0] as HTMLButtonElement;
}

/** 等价于 `screen.queryAllByText(matcher)`：按元素自身的文本节点匹配。 */
function byText(matcher: RegExp | string): HTMLElement[] {
  return queryAll('*').filter((el) => {
    const own = [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .replaceAll(/\s+/g, ' ')
      .trim();
    if (own === '') return false;
    return typeof matcher === 'string' ? own === matcher : matcher.test(own);
  });
}

/** 等价于 `screen.getByText(matcher)`：必须恰好命中一个。 */
function getByText(matcher: RegExp | string): HTMLElement {
  const found = byText(matcher);
  if (found.length !== 1) {
    throw new Error(
      `文本 ${String(matcher)} 期望 1 处，实际 ${found.length} 处`,
    );
  }
  return found[0] as HTMLElement;
}

function byPlaceholder(placeholder: string): HTMLInputElement[] {
  return queryAll<HTMLInputElement>(`[placeholder="${placeholder}"]`);
}

/** 等价于 `screen.getByLabelText(label)`（ModelPicker 的输入带 aria-label）。 */
function getByLabel(label: string): HTMLInputElement {
  const found = queryAll<HTMLInputElement>(`input[aria-label="${label}"]`);
  if (found.length !== 1) {
    throw new Error(`标签 ${label} 期望 1 个输入，实际 ${found.length} 个`);
  }
  return found[0] as HTMLInputElement;
}

function comboboxes(): HTMLElement[] {
  return queryAll('button[role="combobox"]');
}

/** 点开 Select 触发器，返回当前候选项。 */
async function openOptions(trigger: HTMLElement): Promise<HTMLElement[]> {
  userClick(trigger);
  await settle();
  return queryAll('[role="option"]');
}

describe('teamCreateDialog (plugin parity: members come from existing Workers only)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('no free-text inputs for leader/workers (悬空引用在输入层不可能)', async () => {
    await renderDialog({ name: 't', leader: { name: '' } }, [
      worker('lead-1'),
      worker('real-w'),
    ]);
    expect(byPlaceholder('leader-name')).toHaveLength(0);
    expect(byPlaceholder('worker1, worker2 或 worker1，worker2')).toHaveLength(
      0,
    );
    // 守卫本身要成立：弹窗确实渲染出来了。
    expect(getButton('创建')).toBeTruthy();
  });

  it('leader select offers only existing workers', async () => {
    await renderDialog({ name: 't', leader: { name: '' } }, [
      worker('lead-1'),
      worker('real-w', 'qwen'),
    ]);
    const leaderSelect = comboboxes()[0] as HTMLElement;
    const options = await openOptions(leaderSelect);
    expect(options.map((o) => o.dataset.value)).toEqual(['lead-1', 'real-w']);
    // 选项标签 = 名字 + 现用模型（插件 workerOptionLabel 同构）
    expect(options.map((o) => (o.textContent ?? '').trim())).toEqual([
      'lead-1',
      'real-w（qwen）',
    ]);
  });

  it('leader selection → onChange receives leader name', async () => {
    const { onChange } = await renderDialog(
      { name: 't', leader: { name: '' } },
      [worker('lead-1'), worker('real-w')],
    );
    const leaderSelect = comboboxes()[0] as HTMLElement;
    const options = await openOptions(leaderSelect);
    userClick(options.find((o) => o.dataset.value === 'lead-1') as HTMLElement);
    await settle();
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ leader: { name: 'lead-1' } }),
    );
  });

  it('worker picker excludes the leader; select → chip + payload', async () => {
    const { onChange } = await renderDialog(
      { name: 't', leader: { name: 'lead-1' }, workerNames: [] },
      [worker('lead-1'), worker('real-w'), worker('real-w2')],
    );
    // DOM 顺序：Leader / Worker 名单
    const workerPicker = comboboxes()[1] as HTMLElement;
    const options = await openOptions(workerPicker);
    expect(options.map((o) => o.dataset.value)).toEqual(['real-w', 'real-w2']);

    // 受控 value：选中只断言 onChange 载荷（chip 渲染依赖父组件回灌 value）
    userClick(options.find((o) => o.dataset.value === 'real-w') as HTMLElement);
    await settle();
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ workerNames: ['real-w'] }),
    );
  });

  it('no workers at all → hint instead of selects', async () => {
    await renderDialog({ name: 't', leader: { name: '' } }, []);
    expect(getByText(/暂无 Worker/)).toBeTruthy();
  });

  it('name or leader missing → create disabled', async () => {
    await renderDialog({ name: '', leader: { name: '' } }, [worker('lead-1')]);
    expect(getButton('创建').disabled).toBe(true);
  });

  it('name + leader set → create enabled', async () => {
    await renderDialog({ name: 't', leader: { name: 'lead-1' } }, [
      worker('lead-1'),
    ]);
    expect(getButton('创建').disabled).toBe(false);
  });
});

describe('teamCreateDialog 内联新建 Worker（9/13 装验反馈：参考插件）', () => {
  const expand = async () => {
    userClick(getButton(/新建 Worker/));
    await settle();
  };
  const nameInput = () => {
    const found = byPlaceholder('worker-name');
    if (found.length !== 1) {
      throw new Error(`worker-name 输入期望 1 个，实际 ${found.length} 个`);
    }
    return found[0] as HTMLInputElement;
  };
  const createButton = () => getButton('创建并加入团队');

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('默认收起：不渲染 Worker 名输入，主路径不受影响', async () => {
    await renderDialog({ name: 't', leader: { name: 'lead-1' } }, [
      worker('lead-1'),
    ]);
    expect(byPlaceholder('worker-name')).toHaveLength(0);
    expect(getButton(/新建 Worker/)).toBeTruthy();
    // 默认收起 → select 顺序不变（Leader / Worker 名单）
  });

  it('展开 → 填名 → 创建并加入团队：createWorker 载荷 + 入队 + 回调 + 收起', async () => {
    const createWorker = vi
      .mocked(agentteamsApi.createWorker)
      .mockResolvedValue({ name: 'new-w' } as WorkerResponse);
    const { onChange, onWorkerCreated } = await renderDialog(
      { name: 't', leader: { name: 'lead-1' } },
      [worker('lead-1')],
    );

    await expand();
    expect(createButton().disabled).toBe(true);
    typeInto(nameInput(), 'new-w');
    await settle();
    expect(createButton().disabled).toBe(false);
    userClick(createButton());

    await vi.waitFor(() =>
      expect(createWorker).toHaveBeenCalledWith({
        name: 'new-w',
        runtime: 'openclaw',
        model: undefined,
        modelProvider: undefined,
        soul: undefined,
      }),
    );
    // 空 provider 不携带实际值（跟随默认）。
    expect(
      vi.mocked(agentteamsApi.createWorker).mock.calls[0]?.[0].modelProvider,
    ).toBeUndefined();
    await settle();
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ workerNames: ['new-w'] }),
    );
    expect(onWorkerCreated).toHaveBeenCalledWith('new-w');
    // 成功后收起折叠区并重置表单
    expect(byPlaceholder('worker-name')).toHaveLength(0);
  });

  it('展开 → Provider 在 Model 之前（provider-first 内联新建）', async () => {
    await renderDialog({ name: 't', leader: { name: 'lead-1' } }, [
      worker('lead-1'),
    ]);
    await expand();
    const provider = getByLabel('Provider');
    const model = getByLabel('请求模型别名');
    expect(
      provider.compareDocumentPosition(model) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(getByText('Provider')).toBeTruthy();
    expect(getByText('请求模型别名')).toBeTruthy();
  });

  it('选 Provider/Model 后创建 Worker 的 payload 含 modelProvider', async () => {
    const createWorker = vi
      .mocked(agentteamsApi.createWorker)
      .mockResolvedValue({ name: 'new-w' } as WorkerResponse);
    await renderDialog({ name: 't', leader: { name: 'lead-1' } }, [
      worker('lead-1'),
    ]);

    await expand();
    typeInto(nameInput(), 'new-w');
    await settle();
    typeInto(getByLabel('Provider'), 'provider-a');
    await settle();
    typeInto(getByLabel('请求模型别名'), 'team-chat');
    await settle();
    userClick(createButton());

    await vi.waitFor(() =>
      expect(createWorker).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'new-w',
          model: 'team-chat',
          modelProvider: 'provider-a',
        }),
      ),
    );
  });

  it('名字已存在为 Worker → 按钮禁用（请从列表选择）', async () => {
    await renderDialog({ name: 't', leader: { name: 'lead-1' } }, [
      worker('lead-1'),
      worker('existing-w'),
    ]);
    await expand();
    typeInto(nameInput(), 'existing-w');
    await settle();
    expect(createButton().disabled).toBe(true);
  });

  it('名字已在团队 Workers 中 → 按钮禁用', async () => {
    await renderDialog(
      { name: 't', leader: { name: 'lead-1' }, workerNames: ['team-w'] },
      [worker('lead-1'), worker('team-w')],
    );
    await expand();
    typeInto(nameInput(), 'team-w');
    await settle();
    expect(createButton().disabled).toBe(true);
  });

  it('非法名（短于 3 字符，MinIO 访问密钥长度）→ 按钮禁用', async () => {
    await renderDialog({ name: 't', leader: { name: 'lead-1' } }, [
      worker('lead-1'),
    ]);
    await expand();
    typeInto(nameInput(), 'ab');
    await settle();
    expect(createButton().disabled).toBe(true);
  });

  it('创建失败 → 显示错误并留在展开态', async () => {
    vi.mocked(agentteamsApi.createWorker).mockRejectedValue(
      new Error('minio down'),
    );
    await renderDialog({ name: 't', leader: { name: 'lead-1' } }, [
      worker('lead-1'),
    ]);
    await expand();
    typeInto(nameInput(), 'new-w');
    await settle();
    userClick(createButton());
    await vi.waitFor(() => expect(getByText('minio down')).toBeTruthy());
    expect(byPlaceholder('worker-name')).toHaveLength(1);
  });
});

describe('parseWorkerNames', () => {
  it('splits on CN/EN commas and keeps a trailing-comma parse stable', () => {
    expect(parseWorkerNames('worker1,')).toEqual(['worker1']);
    expect(parseWorkerNames('worker1，worker2 , worker3')).toEqual([
      'worker1',
      'worker2',
      'worker3',
    ]);
    expect(parseWorkerNames('')).toEqual([]);
  });
});

describe('buildWorkerMembers', () => {
  it('places the leader first as team_leader and dedupes members', () => {
    expect(
      buildWorkerMembers({ name: 'lead-1' }, [
        'worker-a',
        'lead-1',
        'worker-b',
      ]),
    ).toEqual([
      { name: 'lead-1', role: 'team_leader' },
      { name: 'worker-a', role: 'worker' },
      { name: 'worker-b', role: 'worker' },
    ]);
  });

  it('returns an empty list when nothing is provided', () => {
    expect(buildWorkerMembers(undefined, undefined)).toEqual([]);
  });
});
