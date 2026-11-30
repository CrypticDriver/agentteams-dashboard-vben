import type { WorkerResponse } from '@/lib/agentteams-api';

import type { TeamEditForm } from './team-edit-dialog';

import {
  cleanup,
  mountHost,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import TeamEditDialog from './team-edit-dialog.vue';

// 原版把 Dialog / Select 换成原生元素来测；这里用真实的 ui 组件：
// Select 的候选 = 点开触发器后的 [role="option"]，选择 = 点候选项。

const worker = (name: string) => ({ name }) as unknown as WorkerResponse;

async function renderDialog(props: {
  value: TeamEditForm;
  workers?: WorkerResponse[];
}) {
  const onSubmit = vi.fn(() => {});
  const onChange = vi.fn((_next: unknown) => {});
  mountHost({
    components: { TeamEditDialog },
    setup: () => ({
      onChange,
      onSubmit,
      value: props.value,
      workers: props.workers ?? [],
    }),
    template: `
      <TeamEditDialog
        open
        team-name="sysdev"
        :value="value"
        :is-pending="false"
        :workers="workers"
        @update:value="(next) => onChange(next)"
        @update:open="() => {}"
        @submit="() => onSubmit()"
      />
    `,
  });
  await settle();
  return { onSubmit, onChange };
}

function accName(el: Element): string {
  return (
    el.getAttribute('aria-label') ??
    (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim()
  );
}

/** 等价于 `screen.getByRole('button', { name })`：必须恰好命中一个。 */
function getButton(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').filter(
    (el) => accName(el) === name,
  );
  if (found.length !== 1) {
    throw new Error(`按钮 ${name} 期望 1 个，实际 ${found.length} 个`);
  }
  return found[0] as HTMLButtonElement;
}

/** 等价于 `screen.queryAllByText(regex)`：按元素自身的文本节点匹配。 */
function byText(matcher: RegExp): HTMLElement[] {
  return queryAll('*').filter((el) => {
    const own = [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .replaceAll(/\s+/g, ' ')
      .trim();
    return own !== '' && matcher.test(own);
  });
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

describe('teamEditDialog (plugin parity: members from existing Workers only)', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('missing worker (loaded from server) → red warning + save blocked', async () => {
    await renderDialog({
      value: { workerNames: ['ghost-w', 'real-w'] },
      workers: [worker('real-w')],
    });
    const warnings = byText(/以下 Worker 不存在/);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]?.textContent).toContain('ghost-w');
    expect(getButton('更新').disabled).toBe(true);
  });

  it('ghost chip removal → payload without it (fix-in-place for stale members)', async () => {
    const { onChange } = await renderDialog({
      value: { workerNames: ['ghost-w', 'real-w'] },
      workers: [worker('real-w')],
    });
    userClick(getButton('移除 ghost-w'));
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ workerNames: ['real-w'] }),
    );
  });

  it('add select offers only existing, unselected workers; select → payload with the added name', async () => {
    const { onChange } = await renderDialog({
      value: { workerNames: ['real-w'] },
      workers: [worker('real-w'), worker('real-w2')],
    });
    const addSelect = comboboxes()[0] as HTMLElement;
    const options = await openOptions(addSelect);
    expect(options.map((o) => o.dataset.value)).toEqual(['real-w2']);

    userClick(options[0] as HTMLElement);
    await settle();
    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ workerNames: ['real-w', 'real-w2'] }),
    );
  });

  it('all workers exist → save enabled and submits', async () => {
    const { onSubmit } = await renderDialog({
      value: { workerNames: ['real-w'] },
      workers: [worker('real-w')],
    });
    expect(byText(/以下 Worker 不存在/)).toHaveLength(0);
    const save = getButton('更新');
    expect(save.disabled).toBe(false);
    userClick(save);
    expect(onSubmit).toHaveBeenCalled();
  });

  it('empty member list → no warning, save enabled', async () => {
    await renderDialog({
      value: { workerNames: [] },
      workers: [worker('real-w')],
    });
    expect(byText(/以下 Worker 不存在/)).toHaveLength(0);
    expect(getButton('更新').disabled).toBe(false);
  });

  it('no free-text worker input remains', async () => {
    await renderDialog({
      value: { workerNames: [] },
      workers: [worker('real-w')],
    });
    expect(
      queryAll('[placeholder="worker1, worker2 或 worker1，worker2"]'),
    ).toHaveLength(0);
    // 守卫本身要成立：弹窗确实渲染出来了。
    expect(getButton('更新')).toBeTruthy();
  });
});
