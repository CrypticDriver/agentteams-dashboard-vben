import type { WorkerResponse } from '@/lib/agentteams-api';

import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import {
  cleanup,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerSkillAssign from './worker-skill-assign.vue';

// vi.mock 工厂会被提升到 import 之前，闭包只能引用 vi.hoisted 作用域
const mocks = vi.hoisted(() => ({
  updateWorker: vi.fn(),
  restartWorker: vi.fn(),
  toast: { error: vi.fn(), success: vi.fn() },
  state: {
    catalog: null as null | { skills: unknown[]; total: number },
    useSkillsArgs: [] as unknown[],
  },
}));

const CATALOG = {
  skills: [
    {
      name: 'skill-a',
      description: '技能 A',
      source: 'custom',
      createdAt: '',
      updatedAt: '',
      fileCount: 1,
    },
    {
      name: 'skill-b',
      description: '技能 B',
      source: 'nacos',
      createdAt: '',
      updatedAt: '',
      fileCount: 1,
    },
    {
      name: 'skill-c',
      description: '',
      source: 'builtin',
      createdAt: '',
      updatedAt: '',
      fileCount: 1,
    },
  ],
  total: 3,
};

vi.mock('@/lib/agentteams-api', () => ({
  agentteamsApi: {
    updateWorker: (...args: unknown[]) => mocks.updateWorker(...args),
    restartWorker: (...args: unknown[]) => mocks.restartWorker(...args),
  },
}));

vi.mock('@/hooks/use-skill-center', async () => {
  const { ref } = await import('vue');
  return {
    useSkills: (...args: unknown[]) => {
      mocks.state.useSkillsArgs = args;
      return { data: ref(mocks.state.catalog ?? { skills: [], total: 0 }) };
    },
  };
});

// 原版的 sonner toast 在没有 <Toaster /> 时不进 DOM；这里换成记录调用的替身。
vi.mock('@/core/toast', () => ({ toast: mocks.toast }));

// ── testing-library 查询的等价物（同样的归一化：trim + 折叠空白）──

function norm(text: null | string | undefined): string {
  return (text ?? '').replaceAll(/\s+/g, ' ').trim();
}

function ownText(el: Element): string {
  return norm(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

type Matcher = RegExp | string;

function matches(matcher: Matcher, text: string): boolean {
  return typeof matcher === 'string' ? text === matcher : matcher.test(text);
}

function allByText(matcher: Matcher): HTMLElement[] {
  return queryAll('body *').filter((el) => matches(matcher, ownText(el)));
}

/** `screen.getByText`：恰好一个元素的自身文本匹配，否则抛错。 */
function getByText(matcher: Matcher): HTMLElement {
  const found = allByText(matcher);
  if (found.length !== 1) {
    throw new Error(
      `文本 ${String(matcher)} 期望命中 1 个，实际 ${found.length}`,
    );
  }
  return found[0] as HTMLElement;
}

/** `screen.findByText`。 */
function findByText(matcher: Matcher): Promise<HTMLElement> {
  return vi.waitFor(() => getByText(matcher));
}

/** `screen.getAllByRole('button', { name })`：aria-label 优先，否则取文本。 */
function allButtons(name: Matcher): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('button').filter((el) =>
    matches(name, norm(el.getAttribute('aria-label') ?? el.textContent)),
  );
}

/** `screen.getByRole('button', { name })`。 */
function getButton(name: Matcher): HTMLButtonElement {
  const found = allButtons(name);
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 期望命中 1 个，实际 ${found.length}`);
  }
  return found[0] as HTMLButtonElement;
}

/** `screen.getByLabelText`：这里的标注方式都是 <label> 包住 checkbox。 */
function getCheckbox(matcher: RegExp): HTMLInputElement {
  const found = queryAll<HTMLLabelElement>('label').filter((el) =>
    matcher.test(norm(el.textContent)),
  );
  if (found.length !== 1) {
    throw new Error(
      `标签 ${String(matcher)} 期望命中 1 个，实际 ${found.length}`,
    );
  }
  const input = (found[0] as HTMLLabelElement).querySelector('input');
  if (!input) throw new Error(`标签 ${String(matcher)} 里没有输入框`);
  return input;
}

const saveButton = () => getButton('保存分配');

function makeWorker(skills: string[], name = 'w1'): WorkerResponse {
  return {
    name,
    state: 'Running',
    runtime: 'qwenpaw',
    skills,
  } as unknown as WorkerResponse;
}

const wrappers: VueWrapper[] = [];

function renderAssign(skills: string[], onSaved?: () => void) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { throwOnError: false, retry: false },
      mutations: { retry: false },
    },
  });
  const wrapper = mount(WorkerSkillAssign, {
    attachTo: document.body,
    props: { worker: makeWorker(skills), onSaved },
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  return { queryClient, wrapper };
}

/** 原版 fireEvent 之后的同步断言 → 这里先等一拍渲染。 */
async function click(el: Element): Promise<void> {
  userClick(el);
  await nextTick();
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.state.catalog = CATALOG;
  mocks.updateWorker.mockResolvedValue({});
  mocks.restartWorker.mockResolvedValue({ success: true, note: '' });
});
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

describe('WorkerSkillAssign', () => {
  it('目录渲染 + 存量技能预勾选，未改动时保存禁用', () => {
    renderAssign(['skill-a']);
    expect(getCheckbox(/^skill-a/).checked).toBe(true);
    expect(getCheckbox(/^skill-b/).checked).toBe(false);
    expect(getCheckbox(/^skill-c/).checked).toBe(false);
    expect(saveButton().disabled).toBe(true);
  });

  it('矩阵旁注明双数据源（此处改动不影响上方磁盘文件列表）', () => {
    renderAssign(['skill-a']);
    expect(
      getByText(/此处改动不影响上方「已分发技能（磁盘文件）」列表/).isConnected,
    ).toBe(true);
  });

  it('勾选新技能保存 = 全量替换（提交勾选全集）+ onSaved 回调', async () => {
    const onSaved = vi.fn();
    renderAssign(['skill-a'], onSaved);
    await click(getCheckbox(/^skill-b/));
    await click(saveButton());
    await vi.waitFor(() => {
      expect(mocks.updateWorker).toHaveBeenCalledWith('w1', {
        skills: ['skill-a', 'skill-b'],
      });
    });
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it('不在目录的存量条目单列「不在目录」，取消勾选后从提交集中移除', async () => {
    renderAssign(['skill-a', 'nacos://ghost']);
    const stray = getCheckbox(/nacos:\/\/ghost/);
    expect(stray.checked).toBe(true);
    expect(getByText('不在目录').isConnected).toBe(true);
    await click(stray);
    await click(saveButton());
    await vi.waitFor(() => {
      expect(mocks.updateWorker).toHaveBeenCalledWith('w1', {
        skills: ['skill-a'],
      });
    });
  });

  it('全选 / 清空快捷操作，清空后与空基线一致则保存禁用', async () => {
    renderAssign([]);
    await click(getButton('全选'));
    expect(getCheckbox(/^skill-c/).checked).toBe(true);
    expect(saveButton().disabled).toBe(false);
    await click(getButton('清空'));
    expect(getCheckbox(/^skill-a/).checked).toBe(false);
    expect(saveButton().disabled).toBe(true);
  });

  it('目录为空且无存量技能 → 提示先上传 + 双源提示语（空态也可见）', () => {
    mocks.state.catalog = { skills: [], total: 0 };
    renderAssign([]);
    expect(getByText(/技能目录为空/).isConnected).toBe(true);
    expect(
      getByText(/此处改动不影响上方「已分发技能（磁盘文件）」列表/).isConnected,
    ).toBe(true);
  });

  it('保存成功后基线归零：保存禁用 + 已保存徽章 + restartWorker 被调用', async () => {
    renderAssign(['skill-a']);
    await click(getCheckbox(/^skill-b/));
    await click(saveButton());
    await vi.waitFor(() => {
      expect(mocks.updateWorker).toHaveBeenCalledWith('w1', {
        skills: ['skill-a', 'skill-b'],
      });
    });
    await vi.waitFor(() => {
      expect(getByText('已保存（2 个技能）').isConnected).toBe(true);
    });
    expect(mocks.restartWorker).toHaveBeenCalledWith('w1');
    // 基线已切到刚提交的集合 → dirty 归零
    expect(saveButton().disabled).toBe(true);
  });

  it('保存后继续改选：徽章消失、保存按钮恢复，再保存提交新全集', async () => {
    renderAssign(['skill-a']);
    await click(getCheckbox(/^skill-b/));
    await click(saveButton());
    await vi.waitFor(() => {
      expect(getByText('已保存（2 个技能）').isConnected).toBe(true);
    });
    await click(getCheckbox(/^skill-c/));
    expect(allByText(/已保存（/)).toHaveLength(0);
    expect(saveButton().disabled).toBe(false);
    await click(saveButton());
    await vi.waitFor(() => {
      expect(mocks.updateWorker).toHaveBeenCalledWith('w1', {
        skills: ['skill-a', 'skill-b', 'skill-c'],
      });
    });
  });

  it('基线非空清空后保存 → 提交 { skills: [] }（全量替换最危险路径）', async () => {
    renderAssign(['skill-a', 'skill-b']);
    expect(saveButton().disabled).toBe(true);
    await click(getButton('清空'));
    expect(getCheckbox(/^skill-a/).checked).toBe(false);
    expect(getCheckbox(/^skill-b/).checked).toBe(false);
    expect(saveButton().disabled).toBe(false);
    await click(saveButton());
    await vi.waitFor(() => {
      expect(mocks.updateWorker).toHaveBeenCalledWith('w1', { skills: [] });
    });
    await vi.waitFor(() => {
      expect(getByText('已保存（0 个技能）').isConnected).toBe(true);
    });
    // 基线切到空集 → dirty 归零
    expect(saveButton().disabled).toBe(true);
    expect(mocks.restartWorker).toHaveBeenCalledWith('w1');
  });

  it('保存成功后继续改选再保存：徽章计数锁定在各自保存瞬间', async () => {
    renderAssign(['skill-a']);
    await click(getButton('全选'));
    await click(saveButton());
    await vi.waitFor(() => {
      expect(getByText('已保存（3 个技能）').isConnected).toBe(true);
    });
    // 改选后徽章消失（不拿当前未保存勾选集冒充已保存数）
    await click(getCheckbox(/^skill-b/));
    expect(allByText(/已保存（/)).toHaveLength(0);
    await click(saveButton());
    await vi.waitFor(() => {
      expect(mocks.updateWorker).toHaveBeenCalledWith('w1', {
        skills: ['skill-a', 'skill-c'],
      });
    });
    await vi.waitFor(() => {
      expect(getByText('已保存（2 个技能）').isConnected).toBe(true);
    });
  });

  it('restart 失败 = 软失败：保存仍成功，琥珀提示重启未确认', async () => {
    mocks.restartWorker.mockRejectedValue(new Error('restart 500'));
    renderAssign(['skill-a']);
    await click(getCheckbox(/^skill-b/));
    await click(saveButton());
    await vi.waitFor(() => {
      expect(getByText('已保存（2 个技能）').isConnected).toBe(true);
    });
    expect(getByText(/restart 500/).isConnected).toBe(true);
    // 软失败不影响基线归零
    expect(saveButton().disabled).toBe(true);
  });
});

describe('WorkerSkillAssign：保存失败、软失败文案与基线', () => {
  it('目录一次取全：useSkills(undefined, undefined, 1, 10000)', () => {
    renderAssign(['skill-a']);
    expect(mocks.state.useSkillsArgs).toEqual([
      undefined,
      undefined,
      1,
      10_000,
    ]);
  });

  it('PUT 失败 → toast.error；不重启、不出徽章、不触发 saved；勾选保留、可重试', async () => {
    mocks.updateWorker.mockRejectedValue(new Error('boom'));
    const onSaved = vi.fn();
    renderAssign(['skill-a'], onSaved);
    await click(getCheckbox(/^skill-b/));
    await click(saveButton());
    await vi.waitFor(() =>
      expect(mocks.toast.error).toHaveBeenCalledExactlyOnceWith(
        'Worker "w1" 更新失败: boom',
      ),
    );
    await vi.waitFor(() => expect(saveButton().disabled).toBe(false));
    expect(mocks.restartWorker).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
    expect(allByText(/已保存（/)).toHaveLength(0);
    expect(getCheckbox(/^skill-b/).checked).toBe(true);
    expect(mocks.toast.success).not.toHaveBeenCalled();
  });

  it('保存成功 → toast.success「更新成功」；worker-skills 查询被失效', async () => {
    const { queryClient } = renderAssign(['skill-a']);
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    await click(getCheckbox(/^skill-b/));
    await click(saveButton());
    await vi.waitFor(() => {
      expect(getByText('已保存（2 个技能）').isConnected).toBe(true);
    });
    expect(mocks.toast.success).toHaveBeenCalledExactlyOnceWith(
      'Worker "w1" 更新成功',
    );
    expect(invalidate.mock.calls.map((call) => call[0]?.queryKey)).toEqual([
      ['agentteams-workers'],
      ['agentteams-worker-detail', 'w1'],
      ['agentteams-cluster-status'],
      ['agentteams-worker-skills', 'w1'],
    ]);
  });

  it.each([
    [
      { success: false, note: '容器未就绪' },
      '容器未就绪（技能分配已保存，重启后生效）',
    ],
    [
      { success: false, note: '' },
      'Worker 重启未确认（技能分配已保存，重启后生效）',
    ],
  ])('restart 返回 %o → 琥珀提示「%s」', async (reload, text) => {
    mocks.restartWorker.mockResolvedValue(reload);
    renderAssign(['skill-a']);
    await click(getCheckbox(/^skill-b/));
    await click(saveButton());
    const note = await findByText(text);
    expect(note.className).toBe('text-xs text-amber-600 dark:text-amber-400');
    expect(getByText('已保存（2 个技能）').isConnected).toBe(true);
  });

  it('保存进行中（PUT 与 restart 两段）：保存禁用 + 转圈；结束后恢复', async () => {
    let releasePut: (value: unknown) => void = () => {};
    let releaseRestart: (value: unknown) => void = () => {};
    mocks.updateWorker.mockReturnValue(
      new Promise((resolve) => {
        releasePut = resolve;
      }),
    );
    mocks.restartWorker.mockReturnValue(
      new Promise((resolve) => {
        releaseRestart = resolve;
      }),
    );
    renderAssign(['skill-a']);
    await click(getCheckbox(/^skill-b/));
    await click(saveButton());
    await vi.waitFor(() => expect(saveButton().disabled).toBe(true));
    expect(queryAll('.animate-spin')).toHaveLength(1);
    releasePut({});
    await vi.waitFor(() => expect(mocks.restartWorker).toHaveBeenCalled());
    expect(saveButton().disabled).toBe(true);
    expect(allByText(/已保存（/)).toHaveLength(0);
    releaseRestart({ success: true, note: '' });
    await findByText('已保存（2 个技能）');
    expect(queryAll('.animate-spin')).toHaveLength(0);
  });

  it('stray 计数提示；nacos 徽章只给 source=nacos；描述缺省不渲染', () => {
    renderAssign(['ghost-1', 'ghost-2']);
    expect(
      getByText('有 2 个已分配技能不在目录中，保存前请确认是否保留。')
        .isConnected,
    ).toBe(true);
    expect(allByText('不在目录')).toHaveLength(2);
    expect(allByText('nacos')).toHaveLength(1);
    expect(getByText('技能 A').isConnected).toBe(true);
    expect(getCheckbox(/^ghost-1/).className).toBe('accent-amber-500');
    expect(getCheckbox(/^skill-a/).className).toBe('accent-primary');
  });

  it('全选包含 stray；目录为空但有存量 → 仍渲染矩阵', async () => {
    mocks.state.catalog = { skills: [], total: 0 };
    renderAssign(['ghost-1']);
    expect(allByText(/技能目录为空/)).toHaveLength(0);
    await click(getButton('清空'));
    expect(getCheckbox(/^ghost-1/).checked).toBe(false);
    await click(getButton('全选'));
    expect(getCheckbox(/^ghost-1/).checked).toBe(true);
    expect(saveButton().disabled).toBe(true);
  });

  it('prop 换成同名 Worker（父级刷新）不重置勾选；换名才重置', async () => {
    const { wrapper } = renderAssign(['skill-a']);
    await click(getCheckbox(/^skill-b/));
    await wrapper.setProps({ worker: makeWorker(['skill-a', 'skill-c']) });
    expect(getCheckbox(/^skill-b/).checked).toBe(true);
    expect(getCheckbox(/^skill-c/).checked).toBe(false);
    await wrapper.setProps({ worker: makeWorker(['skill-c'], 'w2') });
    expect(getCheckbox(/^skill-a/).checked).toBe(false);
    expect(getCheckbox(/^skill-b/).checked).toBe(false);
    expect(getCheckbox(/^skill-c/).checked).toBe(true);
    expect(saveButton().disabled).toBe(true);
  });
});
