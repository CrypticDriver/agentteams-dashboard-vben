/**
 * 选项式干预卡（F2.1/F2.2）单测：推荐置顶默认选中、自由输入互斥、
 * 序号快捷键、提交禁用规则、降级回写文本、提交后只读 + 收件箱互通、
 * 超时置灰 + 升级通知、requested_of 权限门；回写结果决定卡片状态（C-3）。
 */

import type { RuntimeConfirmationBlock } from '@/lib/a2ui/protocol';

import type { VueWrapper } from '@vue/test-utils';

import type { ConfirmationAnswerField } from './confirmation-reply';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  must,
  query,
  queryAll,
  settle,
  typeInto,
} from '@/components/ui/_shared/test-helpers';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { composeAnswerText } from './intervention-card';
import InterventionCard from './intervention-card.vue';

const { mockAddNotification } = vi.hoisted(() => ({
  mockAddNotification: vi.fn(),
}));
// 默认回报「已写入房间」：C-3 后卡片只在拿到 true 时才翻成已答复。
const mockOnAnswer = vi.fn<
  (_text: string, _answer?: ConfirmationAnswerField) => boolean
>(() => true);

vi.mock('@/lib/matrix-store', async () => {
  const { computed } = await import('vue');
  return {
    useMatrixStore: (selector: (_s: { userId: null | string }) => unknown) =>
      computed(() => selector({ userId: '@me:example.org' })),
  };
});

vi.mock('@/lib/agentteams-store', async () => {
  const { computed } = await import('vue');
  return {
    useAgentTeamsStore: (selector: (_s: { userLevel: number }) => unknown) =>
      computed(() => selector({ userLevel: 3 })),
  };
});

vi.mock('@/lib/notification-store', async () => {
  const { computed } = await import('vue');
  const state = { addNotification: mockAddNotification };
  return {
    useNotificationStore: Object.assign(
      (selector: (_s: typeof state) => unknown) =>
        computed(() => selector(state)),
      { getState: () => state },
    ),
  };
});

const basePayload: RuntimeConfirmationBlock['payload'] = {
  tool_name: 'ask_human',
  confirmation_id: 'iv-test-1',
  question: '你希望泳道按什么维度划分？',
  options: [
    { id: 'module', label: '按模块', description: '每个模块一条泳道' },
    { id: 'role', label: '按角色', recommended: true },
  ],
};

function seedInbox(timestamp = Date.now()) {
  useHitlInboxStore.getState().upsertConfirmation({
    id: 'iv-test-1',
    roomId: '!r:example.org',
    eventId: '$e1',
    sender: '@agent:example.org',
    toolName: 'ask_human',
    approveReply: '/approve',
    rejectReply: '拒绝',
    question: '你希望泳道按什么维度划分？',
    timestamp,
  });
}

const wrappers: VueWrapper[] = [];

function render(
  payload: RuntimeConfirmationBlock['payload'] = basePayload,
): VueWrapper {
  const wrapper = mount(InterventionCard, {
    attachTo: document.body,
    props: { payload, onAnswer: mockOnAnswer },
  });
  wrappers.push(wrapper);
  return wrapper;
}

function unmount(wrapper: VueWrapper): void {
  wrappers.splice(wrappers.indexOf(wrapper), 1);
  wrapper.unmount();
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

/** 等价于 testing-library 的 getAllByText：按元素自身的文字节点匹配。 */
function byText(match: RegExp | string): HTMLElement[] {
  return queryAll('*').filter((el) => {
    const own = [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .replaceAll(/\s+/g, ' ')
      .trim();
    if (!own) return false;
    return typeof match === 'string' ? own === match : match.test(own);
  });
}

function radios(name?: RegExp): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('[role="radio"]').filter(
    (el) => !name || name.test(el.textContent ?? ''),
  );
}

function radio(name: RegExp): HTMLButtonElement {
  const found = radios(name);
  expect(found).toHaveLength(1);
  return found[0]!;
}

function submitButtons(): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('button').filter((el) =>
    /提交选择/.test(el.textContent ?? ''),
  );
}

function submitButton(): HTMLButtonElement {
  const found = submitButtons();
  expect(found).toHaveLength(1);
  return found[0]!;
}

function freeInput(): HTMLTextAreaElement {
  return must<HTMLTextAreaElement>('textarea[aria-label="自由输入"]');
}

describe('composeAnswerText（降级自然语言回写）', () => {
  it('requires an explicit dropdown choice and sends the selected Human', async () => {
    render({
      ...basePayload,
      tool_name: 'select_team_admin',
      options: [
        { id: 'alice', label: 'Alice（alice）' },
        { id: 'bob', label: 'Bob（bob）' },
      ],
    });
    const picker = must<HTMLSelectElement>('select[aria-label="Team Admin"]');
    expect(picker.value).toBe('');
    expect(submitButton().disabled).toBe(true);
    expect(query('[aria-label="自由输入"]')).toBeNull();
    picker.value = 'bob';
    picker.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    expect(picker.value).toBe('bob');
    mockOnAnswer.mockClear();
    submitButton().click();
    await vi.waitFor(() =>
      expect(mockOnAnswer).toHaveBeenCalledWith(
        expect.stringContaining('Bob（bob）'),
        expect.objectContaining({
          tool_name: 'select_team_admin',
          confirmation_id: 'iv-test-1',
        }),
      ),
    );
    expect(
      composeAnswerText(
        [{ question: 'Admin', options: [{ id: 'bob', label: 'Bob（bob）' }] }],
        { selections: { 0: ['bob'] }, freeText: {} },
      ),
    ).toContain('Bob（bob）');
  });

  it('选中项映射为 label，多问题 A1/A2 逐行', () => {
    const text = composeAnswerText(
      [
        { question: 'Q1', options: [{ id: 'role', label: '按角色' }] },
        {
          question: 'Q2',
          options: [
            { id: 'a', label: '甲' },
            { id: 'b', label: '乙' },
          ],
        },
      ],
      { selections: { 0: ['role'], 1: ['a', 'b'] }, freeText: {} },
    );
    expect(text).toBe('【干预答复】\nA1：按角色\nA2：甲、乙');
  });

  it('无选项时回退自由输入，两者皆空标注未作答', () => {
    const text = composeAnswerText(
      [{ question: 'Q', options: [{ id: 'x', label: 'X' }] }],
      { selections: {}, freeText: { 0: '自定义想法' } },
    );
    expect(text).toContain('A1：自定义想法');
    const empty = composeAnswerText([{ question: 'Q' }], {
      selections: {},
      freeText: {},
    });
    expect(empty).toContain('（未作答）');
  });
});

describe('InterventionCard（F2.1 交互契约）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useHitlInboxStore.setState({ confirmations: {}, resolutions: {} });
  });

  it('① 推荐项置顶 + 默认选中；序号随展示序', () => {
    render();
    const buttons = radios();
    expect(buttons[0]?.getAttribute('aria-checked')).toBe('true'); // 推荐项默认选中
    expect(buttons[0]?.textContent).toContain('按角色');
    expect(buttons[1]?.textContent).toContain('按模块');
    expect(buttons[1]?.getAttribute('aria-checked')).toBe('false');
    // Codex 风格：序号快捷键提示为右侧方块（独立数字节点）
    expect(byText('1')).toHaveLength(1);
    expect(byText('2')).toHaveLength(1);
  });

  it('② 自由输入与选项互斥：输入后清空选项，再点选项清空输入', async () => {
    render();
    typeInto(freeInput(), '自定义');
    await settle();
    expect(radio(/按角色/).getAttribute('aria-checked')).toBe('false');
    radio(/按模块/).click();
    await settle();
    expect(freeInput().value).toBe('');
    expect(radio(/按模块/).getAttribute('aria-checked')).toBe('true');
  });

  it('③ 序号快捷键 1-9 选中展示序选项（卡片获焦时；输入框聚焦时让位）', async () => {
    render();
    const group = must('[role="radiogroup"]');
    expect(group.getAttribute('aria-label')).toMatch(/划分/);
    group.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: '2',
      }),
    );
    await settle();
    expect(radio(/按模块/).getAttribute('aria-checked')).toBe('true');
  });

  it('③b 未聚焦卡片时 window 按键不改动（多卡互不干扰）', async () => {
    render();
    render();
    window.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: '2',
      }),
    );
    await settle();
    expect(radios(/按角色/)).toHaveLength(2);
    for (const item of radios(/按角色/)) {
      expect(item.getAttribute('aria-checked')).toBe('true');
    }
    for (const item of radios(/按模块/)) {
      expect(item.getAttribute('aria-checked')).toBe('false');
    }
  });

  it('④ 提交按钮禁用规则：推荐默认选中即可提交；取消选中且无输入则禁用', async () => {
    render();
    expect(submitButton().disabled).toBe(false); // 推荐项默认选中
    radio(/按角色/).click(); // 取消选中
    await settle();
    expect(submitButton().disabled).toBe(true);
    typeInto(freeInput(), '就这样');
    await settle();
    expect(submitButton().disabled).toBe(false);
  });

  it('⑤ 提交后：只读态显示提交人与时间、答案转自然语言经 onAnswer 发出、收件箱互通消失', async () => {
    seedInbox();
    render();
    radio(/按模块/).click();
    await settle();
    submitButton().click();
    expect(mockOnAnswer).toHaveBeenCalledTimes(1);
    expect(mockOnAnswer.mock.calls[0]?.[0]).toContain('【干预答复】');
    expect(mockOnAnswer.mock.calls[0]?.[0]).toContain('A1：按模块');
    // C-3：除了自然语言正文，还要带得上确认 id / 答案 / 提交人，才能追踪到那张卡。
    expect(mockOnAnswer.mock.calls[0]?.[1]).toEqual({
      confirmation_id: 'iv-test-1',
      answer: expect.stringContaining('【干预答复】'),
      tool_name: 'ask_human',
      actor: '@me:example.org',
    });
    await settle();
    // 只读态 + 提交人
    expect(byText(/已答复/)).toHaveLength(1);
    expect(byText(/提交人 @me:example\.org/)).toHaveLength(1);
    // 降级可见：进了房间不等于回了运行时，卡上得标出来。
    expect(byText('本次选择未回写运行时')).toHaveLength(1);
    // F2.3 收件箱互通
    expect(
      useHitlInboxStore.getState().confirmations['iv-test-1'],
    ).toBeUndefined();
    expect(useHitlInboxStore.getState().resolutions['iv-test-1']).toEqual(
      expect.objectContaining({ status: 'answered', actor: '@me:example.org' }),
    );
  });

  it('⑤c 未写入房间（回写回报 false）：不翻成已答复、给出重试提示、收件箱仍留这条待办', async () => {
    seedInbox();
    mockOnAnswer.mockImplementationOnce(() => false);
    render();
    radio(/按模块/).click();
    await settle();
    submitButton().click();
    await settle();
    const alerts = queryAll('[role="alert"]');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]?.textContent).toContain('答复未写入房间');
    expect(byText(/已答复/)).toHaveLength(0);
    expect(
      useHitlInboxStore.getState().confirmations['iv-test-1'],
    ).toBeDefined();
    expect(
      useHitlInboxStore.getState().resolutions['iv-test-1'],
    ).toBeUndefined();
    // 卡片保持可再次提交
    expect(submitButton().disabled).toBe(false);
  });

  it('⑤d 启发式卡不附结构化字段：那个 id 是本机造的，写进房间只会对不上号', async () => {
    render({ ...basePayload, confirmation_id: 'heuristic:$e1:0' });
    radio(/按模块/).click();
    await settle();
    submitButton().click();
    await settle();
    expect(byText(/已答复/)).toHaveLength(1);
    expect(mockOnAnswer.mock.calls[0]?.[1]).toBeUndefined();
  });

  it('⑤b 重新挂载后从共享记录保留已答复状态', async () => {
    seedInbox();
    const first = render();
    submitButton().click();
    // 回写结果在下一个微任务里才回到卡片，等它落定再卸载。
    await settle();
    expect(byText(/提交人 @me:example\.org/)).toHaveLength(1);
    unmount(first);

    render();
    expect(byText(/已答复/)).toHaveLength(1);
    expect(byText(/提交人 @me:example\.org/)).toHaveLength(1);
    expect(submitButtons()).toHaveLength(0);
  });

  it('⑥ 超时（expires_at 已过）：置灰禁答 + 已超时徽标 + 升级通知一次', () => {
    render({ ...basePayload, expires_at: Date.now() - 1000 });
    expect(byText('已超时')).toHaveLength(1);
    expect(submitButton().disabled).toBe(true);
    expect(radio(/按角色/).disabled).toBe(true);
    expect(mockAddNotification).toHaveBeenCalledTimes(1);
    expect(mockAddNotification.mock.calls[0]?.[0].title).toContain('超时');
  });

  it('⑥b 超时移除共享待办，重新挂载仍超时且不重复通知', () => {
    seedInbox();
    const first = render({ ...basePayload, expires_at: Date.now() - 1000 });
    expect(
      useHitlInboxStore.getState().confirmations['iv-test-1'],
    ).toBeUndefined();
    expect(useHitlInboxStore.getState().resolutions['iv-test-1']?.status).toBe(
      'expired',
    );
    unmount(first);

    render();
    expect(byText('已超时')).toHaveLength(1);
    expect(submitButton().disabled).toBe(true);
    expect(mockAddNotification).toHaveBeenCalledTimes(1);
  });

  it('⑥c 缺省超时从共享请求时间起算，而不是卡片挂载时间', () => {
    seedInbox(Date.now() - 30 * 60 * 1000 - 1000);
    render();

    expect(byText('已超时')).toHaveLength(1);
    expect(useHitlInboxStore.getState().resolutions['iv-test-1']?.status).toBe(
      'expired',
    );
  });

  it('⑦ requested_of 非本人且非管理员 → 不可操作提示；管理员可代答', () => {
    // 本模块 mock 固定 userLevel=3（管理员）→ 可代答
    render({ ...basePayload, requested_of: '@alice:example.org' });
    expect(byText(/指定由/)).toHaveLength(0);
    expect(radio(/按角色/).disabled).toBe(false);
  });
});
