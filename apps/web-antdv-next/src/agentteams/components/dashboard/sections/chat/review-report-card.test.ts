/**
 * 审查报告卡（F3.1/F3.2/F3.4）单测：折叠摘要、问题勾选、派单文本生成、
 * 放行动作与权限、自动放行开关门控。
 */

import type { RuntimeReviewReportBlock } from '@/lib/a2ui/protocol';

import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  must,
  queryAll,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ReviewReportCard from './review-report-card.vue';

vi.mock('@/lib/agentteams-store', async () => {
  const { computed } = await import('vue');
  return {
    useAgentTeamsStore: (selector: (_s: { userLevel: number }) => unknown) =>
      computed(() => selector({ userLevel: 3 })),
  };
});

vi.mock('@/lib/matrix-store', async () => {
  const { computed } = await import('vue');
  return {
    useMatrixStore: (selector: (_s: { userId: null | string }) => unknown) =>
      computed(() => selector({ userId: '@me:example.org' })),
  };
});

vi.mock('@/hooks/use-matrix', async () => {
  const { computed } = await import('vue');
  return {
    useRoomMetaStore: (
      selector: (_s: { activeRoomId: null | string }) => unknown,
    ) => computed(() => selector({ activeRoomId: '!room:example.org' })),
  };
});

const mockFetchRoomState = vi.fn();
const mockSendReleaseRecord = vi.fn();
const mockSendSpaceConfig = vi.fn();

vi.mock('@/lib/release-record', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/release-record')>()),
  fetchRoomState: (...args: unknown[]) => mockFetchRoomState(...args),
  sendReleaseRecord: (...args: unknown[]) => mockSendReleaseRecord(...args),
  sendSpaceConfig: (...args: unknown[]) => mockSendSpaceConfig(...args),
}));

const reportPayload: RuntimeReviewReportBlock['payload'] = {
  round: 2,
  verdict: 'revision_needed',
  title: '产品介绍页审查',
  summary: '首轮验收未过',
  project_id: 'proj-1',
  issues: [
    {
      id: 'i1',
      severity: 'blocker',
      anchor: 'index.html:12',
      repro: '打开页面即白屏',
      owner_node: 't3',
    },
    {
      id: 'i2',
      severity: 'suggestion',
      anchor: 'styles.css',
      repro: '对比度不足',
    },
  ],
};

const wrappers: VueWrapper[] = [];

function renderWithQuery(props: {
  onSend?: (_text: string) => void;
  payload: RuntimeReviewReportBlock['payload'];
}): VueWrapper {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const wrapper = mount(ReviewReportCard, {
    attachTo: document.body,
    props,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  return wrapper;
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

function buttonsNamed(name: RegExp | string): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('button').filter((el) => {
    const text = (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
    return typeof name === 'string' ? text === name : name.test(text);
  });
}

function summaryParagraphs(): HTMLElement[] {
  return queryAll('p').filter((el) =>
    (el.textContent ?? '').includes('1 阻断 · 1 建议'),
  );
}

describe('ReviewReportCard（F3 渲染契约）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchRoomState.mockResolvedValue([]);
    useHitlInboxStore.setState({ confirmations: {} });
  });

  it('① 报告渲染：verdict + 轮次 + 分级问题列表（位置/复现/责任节点）', async () => {
    renderWithQuery({ payload: reportPayload, onSend: vi.fn() });
    expect(byText('产品介绍页审查')).toHaveLength(1);
    expect(byText('第 2 轮')).toHaveLength(1);
    expect(byText('需修订')).toHaveLength(1);
    await settle();
    expect(byText('index.html:12')).toHaveLength(1);
    expect(byText(/复现：打开页面即白屏/)).toHaveLength(1);
    expect(byText('t3')).toHaveLength(1);
    expect(summaryParagraphs()).toHaveLength(1);
  });

  it('② 一键折叠为摘要（问题列表隐藏）', async () => {
    renderWithQuery({ payload: reportPayload, onSend: vi.fn() });
    await settle();
    expect(byText('index.html:12')).toHaveLength(1);
    must<HTMLButtonElement>('button[title="折叠为摘要"]').click();
    await settle();
    expect(byText('index.html:12')).toHaveLength(0);
    expect(summaryParagraphs()).toHaveLength(1); // 摘要保留
  });

  it('③ 勾选问题项 → 派发修复生成带轮次的结构化指令消息', async () => {
    const onSend = vi.fn();
    renderWithQuery({ payload: reportPayload, onSend });
    const dispatch = buttonsNamed(/派发修复/);
    expect(dispatch).toHaveLength(1);
    expect(dispatch[0]?.disabled).toBe(true);
    must<HTMLInputElement>(
      'input[aria-label="勾选问题 index.html:12"]',
    ).click();
    await settle();
    dispatch[0]?.click();
    expect(onSend).toHaveBeenCalledTimes(1);
    const text = onSend.mock.calls[0]?.[0] as string;
    expect(text).toContain('【修复派单 · 第 2 轮】');
    expect(text).toContain('[阻断] index.html:12');
    expect(text).toContain('复现：打开页面即白屏');
    expect(text).toContain('责任节点：t3');
  });

  it('④ 阻塞报告不渲染放行按钮；pass 报告（协作者/管理员）渲染', async () => {
    const onSend = vi.fn();
    const wrapper = renderWithQuery({ payload: reportPayload, onSend });
    await vi.waitFor(() => expect(mockFetchRoomState).toHaveBeenCalled());
    expect(buttonsNamed('放行')).toHaveLength(0);

    await wrapper.setProps({
      payload: { ...reportPayload, verdict: 'pass' },
      onSend,
    });
    await settle();
    expect(buttonsNamed('放行')).toHaveLength(1);
  });

  it('⑤ 放行动作写入房间状态事件（round/project/actor 齐全）并刷新', async () => {
    mockSendReleaseRecord.mockResolvedValue(undefined);
    renderWithQuery({
      payload: { ...reportPayload, verdict: 'pass' },
      onSend: vi.fn(),
    });
    await settle();
    const release = buttonsNamed('放行');
    expect(release).toHaveLength(1);
    const fetchesBefore = mockFetchRoomState.mock.calls.length;
    release[0]?.click();
    await vi.waitFor(() =>
      expect(mockSendReleaseRecord).toHaveBeenCalledTimes(1),
    );
    const [roomId, record] = mockSendReleaseRecord.mock.calls[0] ?? [];
    expect(roomId).toBe('!room:example.org');
    expect(record).toMatchObject({
      action: 'release',
      project_id: 'proj-1',
      round: 2,
      actor: '@me:example.org',
    });
    await vi.waitFor(() =>
      expect(mockFetchRoomState.mock.calls.length).toBeGreaterThan(
        fetchesBefore,
      ),
    );
  });

  it('⑥ 本轮已放行 → 幂等徽标（放行按钮消失）', async () => {
    mockFetchRoomState.mockResolvedValue([
      {
        type: 'com.agentteams.release',
        state_key: 'release-1',
        content: {
          action: 'release',
          actor: '@me:example.org',
          ts: 1,
          round: 2,
          project_id: 'proj-1',
        },
      },
    ]);
    renderWithQuery({
      payload: { ...reportPayload, verdict: 'pass' },
      onSend: vi.fn(),
    });
    await vi.waitFor(() => expect(byText('本轮已放行')).toHaveLength(1));
    expect(buttonsNamed('放行')).toHaveLength(0);
  });

  it('⑦ 自动放行开关（管理员）读写空间配置', async () => {
    mockSendSpaceConfig.mockResolvedValue(undefined);
    renderWithQuery({ payload: reportPayload, onSend: vi.fn() });
    await settle();
    const toggle = must<HTMLButtonElement>(
      '[role="switch"][aria-label="自动放行（按空间，管理员）"]',
    );
    expect(toggle.getAttribute('aria-checked')).toBe('false'); // 默认关
    toggle.click();
    await vi.waitFor(() =>
      expect(mockSendSpaceConfig).toHaveBeenCalledTimes(1),
    );
    const [roomId, config] = mockSendSpaceConfig.mock.calls[0] ?? [];
    expect(roomId).toBe('!room:example.org');
    expect(config.auto_release).toBe(true);
  });

  it('⑧ pass + 自动放行开启 → 提示放行入口（半自动确认）', async () => {
    mockFetchRoomState.mockResolvedValue([
      {
        type: 'com.agentteams.space',
        state_key: 'auto_release',
        content: { auto_release: true, updated_by: '@me:example.org', ts: 1 },
      },
    ]);
    renderWithQuery({
      payload: { ...reportPayload, verdict: 'pass' },
      onSend: vi.fn(),
    });
    await vi.waitFor(() =>
      expect(byText(/自动放行已开启且本轮审查通过/)).toHaveLength(1),
    );
  });
});
