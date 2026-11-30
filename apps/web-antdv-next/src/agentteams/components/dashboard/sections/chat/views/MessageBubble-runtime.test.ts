import type { DisplayMessage } from '@/hooks/use-matrix';

import type { Component } from 'vue';

import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick } from 'vue';

import { cleanup } from '@/components/ui/_shared/test-helpers';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  clearToolCallLedger,
  countToolCalls24h,
} from '@/lib/tool-call-counter';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import MessageBubble from './MessageBubble.vue';

// 原版把 MarkdownMessage 换成「只渲染 content 的 div」。
const markdownMock = vi.hoisted(() =>
  vi.fn<(_props: Record<string, unknown>) => void>(),
);
vi.mock('../markdown-message.vue', async () => {
  const { defineComponent: define, h: create } = await import('vue');
  return {
    default: define({
      props: {
        content: { default: undefined, type: null },
        formattedContent: { default: undefined, type: null },
        homeserver: { default: undefined, type: null },
        isStreaming: { default: undefined, type: null },
        mediaInfo: { default: undefined, type: null },
        mediaUrl: { default: undefined, type: null },
        memberMap: { default: undefined, type: null },
        msgType: { default: undefined, type: null },
      },
      setup(props) {
        return () => {
          markdownMock({ ...props });
          return create('div', props.content as string);
        };
      },
    }),
  };
});

const wrappers: Array<{ unmount: () => void }> = [];

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  clearToolCallLedger();
});

function makeMessage(overrides: Partial<DisplayMessage>): DisplayMessage {
  return {
    id: '$m1',
    sender: '@w-qwenpaw:server',
    senderShort: 'w-qwenpaw',
    content: '',
    timestamp: 0,
    type: 'm.text',
    isMe: false,
    rawContent: { msgtype: 'm.text' },
    ...overrides,
  };
}

/** 等价于原版 `<TooltipProvider><MessageBubble …/></TooltipProvider>`。 */
function renderBubble(message: DisplayMessage, showSender = false) {
  const Host = defineComponent({
    setup() {
      return () =>
        h(TooltipProvider, null, {
          default: () =>
            h(MessageBubble as Component, {
              isContinuation: false,
              message,
              showSender,
            }),
        });
    },
  });
  // 原版没有包 QueryClientProvider（React 版这些用例走不到 useQuery）；
  // Vue 版子组件在 setup 里就取 QueryClient，这里补一个不联网的。
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const wrapper = mount(Host, {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  return wrapper;
}

// ── testing-library 查询的等价实现（本仓库不带 @testing-library/*） ──

function normalize(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}

function ownText(el: Element): string {
  return normalize(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

function queryAllByText(match: RegExp | string): HTMLElement[] {
  return [
    ...document.body.querySelectorAll<HTMLElement>('*:not(script):not(style)'),
  ].filter((el) => {
    const own = ownText(el);
    if (!own) return false;
    return typeof match === 'string' ? own === match : match.test(own);
  });
}

function queryByText(match: RegExp | string): HTMLElement | null {
  const found = queryAllByText(match);
  if (found.length > 1) throw new Error(`文本匹配到多个：${String(match)}`);
  return found[0] ?? null;
}

function getByText(match: RegExp | string): HTMLElement {
  const el = queryByText(match);
  if (!el) throw new Error(`找不到文本：${String(match)}`);
  return el;
}

/** 可访问名：aria-label 优先，否则取文字内容（去掉 aria-hidden 的部分）。 */
function accessibleName(el: Element): string {
  const label = el.getAttribute('aria-label');
  if (label !== null) return normalize(label);
  const clone = el.cloneNode(true) as Element;
  for (const hidden of clone.querySelectorAll('[aria-hidden="true"]')) {
    hidden.remove();
  }
  return normalize(clone.textContent ?? '');
}

function getByRole(
  role: 'button' | 'link',
  name: RegExp | string,
): HTMLElement {
  const selector = role === 'button' ? 'button, [role="button"]' : 'a[href]';
  const found = [
    ...document.body.querySelectorAll<HTMLElement>(selector),
  ].filter((el) => {
    const label = accessibleName(el);
    return typeof name === 'string' ? label === name : name.test(label);
  });
  if (found.length !== 1) {
    throw new Error(
      `role=${role} name=${String(name)} 匹配到 ${found.length} 个`,
    );
  }
  return found[0] as HTMLElement;
}

function queryByLabelText(label: string): Element | null {
  return (
    [...document.body.querySelectorAll('[aria-label]')].find(
      (el) => el.getAttribute('aria-label') === label,
    ) ?? null
  );
}

function queryByTestId(id: string): HTMLElement | null {
  return document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`);
}

function getByTestId(id: string): HTMLElement {
  const el = queryByTestId(id);
  if (!el) throw new Error(`找不到 data-testid=${id}`);
  return el;
}

function inDocument(el: Element | null | undefined): boolean {
  return !!el && document.body.contains(el);
}

function textOf(el: Element): string {
  return normalize(el.textContent ?? '');
}

async function click(el: Element): Promise<void> {
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  );
  await nextTick();
}

/** Finished runs start folded; open the process disclosure before inner assertions. */
async function expandProcess(): Promise<void> {
  await click(getByRole('button', /^过程/));
}

// oxlint-disable-next-line vitest/prefer-lowercase-title -- 标题以标识符/缩写开头，保持原样
describe('MessageBubble runtime chrome (AC-C7)', () => {
  it('titles a qwenpaw thinking step without a runtime badge', async () => {
    renderBubble(
      makeMessage({
        content: 'Thinking:\n\n先拆解需求',
        runtime: 'qwenpaw',
        rawContent: { msgtype: 'm.notice' },
      }),
    );
    expect(getByTestId('run-process').dataset.state).toBe('closed');
    await expandProcess();
    expect(inDocument(getByText('思考过程'))).toBe(true);
    // Runtime badges were removed from the chat timeline (visual noise).
    expect(queryByText('QwenPaw')).toBeNull();
  });

  it('keeps the plain title when runtime is unknown', async () => {
    renderBubble(
      makeMessage({
        content: 'Thinking:\n\n先拆解需求',
        rawContent: { msgtype: 'm.notice' },
      }),
    );
    await expandProcess();
    expect(inDocument(getByText('思考过程'))).toBe(true);
    expect(queryByText('QwenPaw')).toBeNull();
  });

  it('renders tool_call cards without a runtime badge', async () => {
    renderBubble(
      makeMessage({
        content: '🔧 **web_search**\n```json\n{"query":"状态"}\n```',
        runtime: 'hermes',
      }),
    );
    await expandProcess();
    const card = getByRole('button', /网页搜索/);
    expect(textOf(card)).toContain('等待中');
    expect(textOf(card)).not.toContain('Hermes');
  });

  it('marks keyword-heuristic tool calls as low confidence', async () => {
    renderBubble(
      makeMessage({
        content: 'tool: web_search',
        runtime: 'hermes',
        rawContent: { msgtype: 'm.notice' },
      }),
    );
    // A heuristic `running` guess must not force the finished fold open.
    expect(getByTestId('run-process').dataset.state).toBe('closed');
    await expandProcess();
    expect(inDocument(queryByLabelText('识别置信度低'))).toBe(true);
  });

  it('keeps the event id behind the debug affordance with the full id and revision count', async () => {
    renderBubble(
      makeMessage({
        content: 'Thinking:\n\n先拆解需求',
        runtime: 'qwenpaw',
        rawContent: { msgtype: 'm.notice' },
        eventId: '$root-event-id-1234567890',
        revisionCount: 2,
      }),
    );
    await expandProcess();
    expect(queryByTestId('event-chain-info')).toBeNull();
    await click(getByRole('button', '查看消息详情'));
    expect(textOf(getByTestId('event-chain-info'))).toContain(
      '$root-event-id-1234567890',
    );
    expect(inDocument(getByText('编辑 2 次'))).toBe(true);
  });
});

// oxlint-disable-next-line vitest/prefer-lowercase-title -- 标题以标识符/缩写开头，保持原样
describe('MessageBubble live run progress', () => {
  it('opens the process fold while the turn is still pending', () => {
    renderBubble(
      makeMessage({
        content: '',
        runtime: 'qwenpaw',
        turnState: 'pending',
        precomputedBlocks: [
          { type: 'thinking', content: '先拆解需求' },
          {
            type: 'tool_call',
            payload: { tool_name: 'execute_shell_command' },
          },
        ],
      }),
    );
    const fold = getByTestId('run-process');
    expect(fold.dataset.state).toBe('open');
    expect(inDocument(getByText('正在处理'))).toBe(true);
    expect(inDocument(getByText('先拆解需求'))).toBe(true);
  });

  it('folds a long-message attachment into the process panel', async () => {
    renderBubble(
      makeMessage({
        runtime: 'qwenpaw',
        turnState: 'finalized',
        precomputedBlocks: [
          { type: 'text', text: '长消息叙述', inProcess: true },
          {
            type: 'attachment',
            inProcess: true,
            payload: {
              url: 'mxc://server/log',
              filename: 'log.txt',
              mimetype: 'text/plain',
            },
          },
          { type: 'text', text: '已完成' },
        ],
      }),
    );
    expect(getByTestId('run-process').dataset.state).toBe('closed');
    await expandProcess();
    expect(inDocument(getByText('长消息叙述'))).toBe(true);
    // Compact full-text link: one line, filename + download.
    expect(inDocument(getByText(/全文附件 · log\.txt/))).toBe(true);
    expect(inDocument(getByRole('link', /下载/))).toBe(true);
  });

  it('scrolls an over-long narration inside a bounded process panel', async () => {
    renderBubble(
      makeMessage({
        runtime: 'qwenpaw',
        turnState: 'finalized',
        precomputedBlocks: [
          { type: 'text', text: '长'.repeat(2000), inProcess: true },
          { type: 'text', text: '已完成' },
        ],
      }),
    );
    await expandProcess();
    const preview = getByTestId('run-process-preview');
    expect(preview.classList.contains('max-h-60')).toBe(true);
    expect(preview.classList.contains('overflow-y-auto')).toBe(true);
  });

  it('keeps the sender row free of runtime and status chips', () => {
    renderBubble(
      makeMessage({
        senderShort: 'ceshi',
        runtime: 'qwenpaw',
        workerName: 'ceshi',
        agentStatus: 'success',
        isStreaming: true,
        content: '结果',
      }),
      true,
    );
    expect(inDocument(getByText('ceshi'))).toBe(true);
    expect(queryByText('QwenPaw')).toBeNull();
    expect(queryByText('streaming')).toBeNull();
    expect(queryByText('已完成')).toBeNull();
  });
});

// oxlint-disable-next-line vitest/prefer-lowercase-title -- 标题以标识符/缩写开头，保持原样
describe('MessageBubble run-ending states (AC-C6)', () => {
  it('renders 已取消 as a warning strip', () => {
    renderBubble(makeMessage({ content: '已取消' }));
    expect(textOf(getByTestId('run-ending-cancelled'))).toContain('任务已取消');
  });

  it('renders 处理异常 as a danger strip', () => {
    renderBubble(makeMessage({ content: '处理异常' }));
    expect(textOf(getByTestId('run-ending-failed'))).toContain('任务异常');
  });

  it('renders 已处理 as a quiet line', () => {
    renderBubble(makeMessage({ content: '已处理' }));
    expect(textOf(getByTestId('run-ending-quiet'))).toContain(
      '已处理（无回复）',
    );
  });

  it('keeps my own 已取消 as a normal text bubble', () => {
    renderBubble(
      makeMessage({ content: '已取消', isMe: true, sender: '@me:server' }),
    );
    expect(queryByTestId('run-ending-cancelled')).toBeNull();
    expect(inDocument(getByText('已取消'))).toBe(true);
  });
});

// oxlint-disable-next-line vitest/prefer-lowercase-title -- 标题以标识符/缩写开头，保持原样
describe('MessageBubble tool-call counting (§6.3)', () => {
  it('records tool_call blocks against the owning worker', () => {
    renderBubble(
      makeMessage({
        content: '🔧 **web_search**\n```json\n{"query":"状态"}\n```',
        eventId: '$evt-tools',
        workerName: 'worker-a',
      }),
    );
    expect(countToolCalls24h('worker-a')).toBe(1);
  });

  it('does not count while the message is still streaming', () => {
    renderBubble(
      makeMessage({
        content: '🔧 **web_search**\n```json\n{"query":"状态"}\n```',
        eventId: '$evt-streaming',
        workerName: 'worker-a',
        isStreaming: true,
      }),
    );
    expect(countToolCalls24h('worker-a')).toBe(0);
  });

  it('skips counting when the sender has no worker mapping', () => {
    renderBubble(
      makeMessage({
        content: '🔧 **web_search**\n```json\n{"query":"状态"}\n```',
        eventId: '$evt-unmapped',
      }),
    );
    expect(countToolCalls24h('worker-a')).toBe(0);
  });
});
