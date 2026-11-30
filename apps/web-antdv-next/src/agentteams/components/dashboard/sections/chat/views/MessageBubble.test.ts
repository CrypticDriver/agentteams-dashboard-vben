import type { Component } from 'vue';

import type { MessageBubbleProps } from './MessageBubble';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { cleanup } from '@/components/ui/_shared/test-helpers';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import MessageBubble from './MessageBubble.vue';

// 原版把 MarkdownMessage 换成「只渲染 content 的 div」并记下收到的 props。
// props 一律 `type: null`（任意类型、不做布尔强转），记下来的就是 MessageBubble 实际传的值。
const markdownMock = vi.hoisted(() =>
  vi.fn<(_props: Record<string, unknown>) => void>(),
);
vi.mock('../markdown-message.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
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
          return h('div', props.content as string);
        };
      },
    }),
  };
});

const wrappers: Array<{ unmount: () => void }> = [];

// WorkflowCard（v11 live overlay）内含 useQuery → 渲染需装 VueQueryPlugin。
function renderWithProvider(props: MessageBubbleProps) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const wrapper = mount(MessageBubble as Component, {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
    props: props as unknown as Record<string, unknown>,
  });
  wrappers.push(wrapper);
  const container = wrapper.element.parentElement as HTMLElement;
  return {
    container,
    unmount: () => {
      wrappers.splice(wrappers.indexOf(wrapper), 1);
      wrapper.unmount();
    },
  };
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

/** 等价于 queryAllByText：按元素自身的文字节点匹配（字符串＝全等，正则＝test）。 */
function queryAllByText(match: RegExp | string): HTMLElement[] {
  return [
    ...document.body.querySelectorAll<HTMLElement>('*:not(script):not(style)'),
  ].filter((el) => {
    const own = ownText(el);
    if (!own) return false;
    return typeof match === 'string' ? own === match : match.test(own);
  });
}

function getAllByText(match: RegExp | string): HTMLElement[] {
  const found = queryAllByText(match);
  if (found.length === 0) throw new Error(`找不到文本：${String(match)}`);
  return found;
}

function getByText(match: RegExp | string): HTMLElement {
  const found = getAllByText(match);
  if (found.length > 1) throw new Error(`文本匹配到多个：${String(match)}`);
  return found[0] as HTMLElement;
}

function queryByText(match: RegExp | string): HTMLElement | null {
  const found = queryAllByText(match);
  if (found.length > 1) throw new Error(`文本匹配到多个：${String(match)}`);
  return found[0] ?? null;
}

type Role = 'button' | 'link' | 'radio' | 'status';

const ROLE_SELECTOR: Record<Role, string> = {
  button: 'button, [role="button"]',
  link: 'a[href]',
  radio: '[role="radio"], input[type="radio"]',
  status: '[role="status"]',
};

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

function queryAllByRole(role: Role, name?: RegExp | string): HTMLElement[] {
  return [
    ...document.body.querySelectorAll<HTMLElement>(ROLE_SELECTOR[role]),
  ].filter((el) => {
    if (name === undefined) return true;
    const label = accessibleName(el);
    return typeof name === 'string' ? label === name : name.test(label);
  });
}

function getAllByRole(role: Role, name?: RegExp | string): HTMLElement[] {
  const found = queryAllByRole(role, name);
  if (found.length === 0) {
    throw new Error(`找不到 role=${role} name=${String(name)}`);
  }
  return found;
}

function getByRole(role: Role, name?: RegExp | string): HTMLElement {
  const found = getAllByRole(role, name);
  if (found.length > 1) {
    throw new Error(`role=${role} name=${String(name)} 匹配到多个`);
  }
  return found[0] as HTMLElement;
}

function queryByRole(role: Role, name?: RegExp | string): HTMLElement | null {
  const found = queryAllByRole(role, name);
  if (found.length > 1) {
    throw new Error(`role=${role} name=${String(name)} 匹配到多个`);
  }
  return found[0] ?? null;
}

function queryByLabelText(label: string): Element | null {
  return (
    [...document.body.querySelectorAll('[aria-label]')].find(
      (el) => el.getAttribute('aria-label') === label,
    ) ?? null
  );
}

function getByLabelText(label: string): Element {
  const el = queryByLabelText(label);
  if (!el) throw new Error(`找不到 aria-label=${label}`);
  return el;
}

function getByTitle(title: string): Element {
  const el = [...document.body.querySelectorAll('[title]')].find(
    (node) => node.getAttribute('title') === title,
  );
  if (!el) throw new Error(`找不到 title=${title}`);
  return el;
}

function getByTestId(id: string): HTMLElement {
  const el = document.body.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  if (!el) throw new Error(`找不到 data-testid=${id}`);
  return el;
}

function inDocument(el: Element | null | undefined): boolean {
  return !!el && document.body.contains(el);
}

function textOf(el: Element): string {
  return normalize(el.textContent ?? '');
}

/** 等价于 fireEvent.click：一次冒泡的 click，并等 Vue 刷新。 */
async function click(el: Element): Promise<void> {
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  );
  await nextTick();
}

/** 等价于 fireEvent.mouseEnter / mouseLeave（原生事件不冒泡）。 */
async function mouseEnter(el: Element): Promise<void> {
  el.dispatchEvent(new MouseEvent('mouseenter'));
  await nextTick();
}

async function mouseLeave(el: Element): Promise<void> {
  el.dispatchEvent(new MouseEvent('mouseleave'));
  await nextTick();
}

/** Finished runs start folded; open the process disclosure before inner assertions. */
async function expandProcess(): Promise<void> {
  await click(getByRole('button', /^过程/));
}

beforeEach(() => {
  useHitlInboxStore.setState({ confirmations: {}, resolutions: {} });
});
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

describe('消息复制反馈与已编辑徽标（方案 v3 B-4）', () => {
  const base = {
    sender: '@me:example.com',
    senderShort: 'me',
    timestamp: 0,
    type: 'm.text' as const,
    isMe: true,
  };

  it('复制成功后按钮改成「已复制到剪贴板」', async () => {
    const onCopy = vi.fn().mockResolvedValue(true);
    const { container } = renderWithProvider({
      message: { ...base, id: '$copy-ok', content: '要复制的文本' },
      showSender: true,
      isContinuation: false,
      onCopy,
    });
    await mouseEnter(container.querySelector('[data-chat-message-body]')!);
    const button = getByRole('button', '复制');
    await click(button);
    expect(onCopy).toHaveBeenCalledTimes(1);
    await vi.waitFor(() =>
      expect(accessibleName(button)).toBe('已复制到剪贴板'),
    );
  });

  it('写入没成功时明说失败，不假装已复制', async () => {
    const onCopy = vi.fn().mockResolvedValue(false);
    const { container } = renderWithProvider({
      message: { ...base, id: '$copy-fail', content: '要复制的文本' },
      showSender: true,
      isContinuation: false,
      onCopy,
    });
    await mouseEnter(container.querySelector('[data-chat-message-body]')!);
    const button = getByRole('button', '复制');
    await click(button);
    await vi.waitFor(() =>
      expect(accessibleName(button)).toBe('复制失败，请手动选中文字复制'),
    );
  });

  it('已编辑徽标用中文，并在 title 里给出编辑次数', () => {
    renderWithProvider({
      message: {
        ...base,
        id: '$edited',
        content: '改过的文本',
        isEdited: true,
        revisionCount: 3,
      },
      showSender: true,
      isContinuation: false,
    });
    expect(getByText('已编辑').getAttribute('title')).toBe('已编辑 3 次');
  });

  it('服务端没回报次数时不编数字，title 说明未回报', () => {
    renderWithProvider({
      message: {
        ...base,
        id: '$edited-unknown',
        content: '改过的文本',
        isEdited: true,
      },
      showSender: true,
      isContinuation: false,
    });
    expect(getByText('已编辑').getAttribute('title')).toBe(
      '已编辑（服务端未回报编辑次数）',
    );
  });
});

// oxlint-disable-next-line vitest/prefer-lowercase-title -- 标题以标识符/缩写开头，保持原样
describe('MessageBubble', () => {
  it.each([false, true])(
    'shows actions below the body without an overlay (isMe=%s)',
    async (isMe) => {
      const { container } = renderWithProvider({
        message: {
          id: '$actions',
          sender: '@user:test',
          senderShort: 'user',
          content: 'hello',
          timestamp: 0,
          type: 'm.text',
          isMe,
        },
        showSender: true,
        isContinuation: false,
        onCopy: vi.fn(),
        onReply: vi.fn(),
      });
      const body = container.querySelector('[data-chat-message-body]')!;
      const actions = container.querySelector('[aria-label="消息操作"]')!;
      expect(actions.classList.contains('invisible')).toBe(true);
      await mouseEnter(container.firstElementChild!);
      expect(actions.classList.contains('invisible')).toBe(true);
      await mouseEnter(body);
      expect(actions.classList.contains('visible')).toBe(true);
      expect(
        body.compareDocumentPosition(actions) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(actions.classList.contains('md:absolute')).toBe(false);
      expect(actions.classList.contains(isMe ? 'self-end' : 'self-start')).toBe(
        true,
      );
      await mouseLeave(actions.parentElement!);
      expect(actions.classList.contains('invisible')).toBe(true);
      expect(inDocument(actions)).toBe(true);
    },
  );

  it.each([false, true])(
    'keeps sender and time in reading order (isMe=%s)',
    (isMe) => {
      const timestamp = new Date(2026, 10, 7, 9, 30).getTime();
      const { container } = renderWithProvider({
        message: {
          id: '$time-header',
          sender: '@reviewer:test',
          senderShort: 'reviewer',
          content: 'hello',
          timestamp,
          type: 'm.text',
          isMe,
        },
        showSender: true,
        isContinuation: false,
      });
      const meta = container.querySelector('[data-chat-message-meta]')!;
      const sender = getByText('reviewer');
      const time = getByText('09:30');
      expect(meta.contains(sender)).toBe(true);
      expect(meta.contains(time)).toBe(true);
      expect(
        sender.compareDocumentPosition(time) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(getAllByText('09:30')).toHaveLength(1);
    },
  );

  it.each([
    { status: 'sending' as const, receipt: '发送中', title: false },
    { status: 'error' as const, receipt: '发送失败', title: true },
    { status: undefined, receipt: '已读', title: false },
  ])(
    'keeps continuation time and $receipt below the content',
    ({ status, receipt, title }) => {
      const timestamp = new Date(2026, 10, 7, 9, 31).getTime();
      const { container } = renderWithProvider({
        message: {
          id: '$time-continuation',
          sender: '@me:test',
          senderShort: 'me',
          content: 'continued message',
          timestamp,
          type: 'm.text',
          isMe: true,
          status,
        },
        showSender: true,
        isContinuation: true,
        currentUserId: '@me:test',
        readReceipts: {
          '@peer:test': { ts: timestamp + 1000, eventId: '$time-continuation' },
        },
      });
      const footer = container.querySelector('[data-chat-message-footer]')!;
      expect(footer.contains(getByText('09:31'))).toBe(true);
      expect(
        footer.contains(title ? getByTitle(receipt) : getByLabelText(receipt)),
      ).toBe(true);
      expect(
        footer.previousElementSibling?.contains(getByText('continued message')),
      ).toBe(true);
      expect(container.querySelector('[data-chat-message-meta]')).toBeNull();
    },
  );

  it('passes isStreaming to the text block renderer while streaming', () => {
    markdownMock.mockClear();
    renderWithProvider({
      message: {
        id: '$streaming',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: '正在生成答案',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
        isStreaming: true,
      },
      showSender: false,
      isContinuation: false,
    });

    const props = markdownMock.mock.calls[0]?.[0] as { isStreaming?: boolean };
    expect(props.isStreaming).toBe(true);
  });

  it('leaves isStreaming off the text block renderer for finished messages', () => {
    markdownMock.mockClear();
    renderWithProvider({
      message: {
        id: '$done',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: '最终答案',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
      },
      showSender: false,
      isContinuation: false,
    });

    const props = markdownMock.mock.calls[0]?.[0] as { isStreaming?: boolean };
    expect(props.isStreaming).toBeFalsy();
  });

  it('renders precomputed turn blocks as one folded run plus the text output', () => {
    renderWithProvider({
      message: {
        id: '$turn',
        sender: '@ceshi:example.com',
        senderShort: 'ceshi',
        content: '全部对上了。',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
        precomputedBlocks: [
          { type: 'thinking', content: '第一步：检查渲染' },
          {
            type: 'tool_call',
            payload: { tool_name: 'read_file', status: 'succeeded' },
          },
          { type: 'text', text: '全部对上了。' },
        ],
      },
      showSender: false,
      isContinuation: false,
    });

    expect(getAllByRole('button', /^过程/)).toHaveLength(1);
    expect(inDocument(getByText('全部对上了。'))).toBe(true);
  });

  it('renders mixed text and tool blocks without repeating the raw card payload', async () => {
    renderWithProvider({
      message: {
        id: '$message',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content:
          '准备执行\n```card\n{"type":"tool_call","tool_name":"read_file","status":"success"}\n```\n执行完成',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
      },
      showSender: false,
      isContinuation: false,
    });

    expect(inDocument(getByText('准备执行'))).toBe(true);
    expect(inDocument(getByText('执行完成'))).toBe(true);
    await expandProcess();
    expect(inDocument(getByRole('button', /读取文件/))).toBe(true);
    expect(queryByText(/"tool_name"/)).toBeNull();
  });

  it('renders the intervention card once when the message has multiple text blocks', () => {
    renderWithProvider({
      message: {
        id: '$multi-block-choice',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content:
          '请选择一种方案？\n1. 方案甲\n2. 方案乙\n```card\n{"type":"tool_call","tool_name":"read_file","status":"success"}\n```\n补充说明',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
      },
      showSender: false,
      isContinuation: false,
      onSendConfirmation: vi.fn(),
    });

    expect(getAllByText('请选择一种方案？')).toHaveLength(1);
    expect(getAllByRole('radio')).toHaveLength(2);
    expect(getAllByText('补充说明')).toHaveLength(1);
  });

  it('uses the command renderer and safely displays invalid JSON arguments', async () => {
    renderWithProvider({
      message: {
        id: '$command',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content:
          '```card\n{"type":"tool_call","tool_name":"execute_command","arguments":"not json","status":"success"}\n```',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
      },
      showSender: false,
      isContinuation: false,
    });

    await expandProcess();
    expect(inDocument(getByRole('button', /执行命令/))).toBe(true);
  });

  it('renders A2UI protocol messages through the chat catalog', () => {
    const messages = [
      {
        version: 'v0.9',
        createSurface: {
          surfaceId: 'chat-message',
          catalogId: 'agentteams-chat',
        },
      },
      {
        version: 'v0.9',
        updateComponents: {
          surfaceId: 'chat-message',
          components: [
            { id: 'root', component: 'MarkdownBlock', content: 'A2UI 已渲染' },
          ],
        },
      },
    ];

    renderWithProvider({
      message: {
        id: '$a2ui',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: `\`\`\`a2ui\n${JSON.stringify(messages)}\n\`\`\``,
        timestamp: 0,
        type: 'm.text',
        isMe: false,
      },
      showSender: false,
      isContinuation: false,
    });

    expect(inDocument(getByText('A2UI 已渲染'))).toBe(true);
    expect(inDocument(document.querySelector('.a2ui-message'))).toBe(true);
  });

  it('renders Tool Guard approval prompts when confirmation replies are available', () => {
    renderWithProvider({
      message: {
        id: '$confirmation',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: `⏳ Waiting for approval / 等待审批

Tool / 工具: execute_shell_command
Triggered by / 触发来源: Tool Guard / 工具护栏
Parameters / 参数:
{
  "command": "rm 123",
  "timeout": 10
}
💡 Triggered by tool guardrails
Type /approve to approve, or send any message to deny.`,
        timestamp: 0,
        type: 'm.text',
        isMe: false,
      },
      showSender: false,
      isContinuation: false,
      onSendConfirmation: () => {},
    });

    expect(
      inDocument(getByRole('button', /工具审批 - execute_shell_command/)),
    ).toBe(true);
    expect(inDocument(getByRole('button', '批准'))).toBe(true);
    expect(inDocument(getByRole('button', '拒绝'))).toBe(true);
  });

  it('renders AgentTeams workflow details from a structured message payload', () => {
    renderWithProvider({
      message: {
        id: '$workflow',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: '正在执行',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
        rawContent: {
          'agentteams.workflow': {
            title: '发布流程',
            status: 'in_progress',
            runId: 'run-1',
            subagents: [{ name: '部署智能体', status: 'running' }],
            steps: [
              { title: '规划', status: 'completed' },
              { title: '发布', status: 'running' },
            ],
          },
        },
      },
      showSender: false,
      isContinuation: false,
    });

    expect(inDocument(getByText('发布流程'))).toBe(true);
    expect(inDocument(getByText('runId: run-1'))).toBe(true);
    expect(inDocument(getByText('部署智能体'))).toBe(true);
    expect(inDocument(getByLabelText('执行进度 1/2'))).toBe(true);
  });

  it('uses expanded widths for text bubbles and workflow cards', () => {
    const textMessage = renderWithProvider({
      message: {
        id: '$wide-content',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: '宽内容',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
      },
      showSender: false,
      isContinuation: false,
    });

    // Text messages render as content-hugging bubbles that never exceed the
    // shared reading column; file/media tiles keep the full column width.
    const textBubble = getByText('宽内容').parentElement;
    expect(textBubble?.classList.contains('w-fit')).toBe(true);
    expect(textBubble?.classList.contains('max-w-full')).toBe(true);
    expect(textBubble?.classList.contains('rounded-2xl')).toBe(true);
    expect(textBubble?.classList.contains('bg-muted/60')).toBe(true);
    expect(textBubble?.classList.contains('border-border/40')).toBe(true);
    expect(textBubble?.classList.contains('shadow-sm')).toBe(false);
    textMessage.unmount();

    renderWithProvider({
      message: {
        id: '$wide-workflow',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: '工作流内容',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
        rawContent: {
          'agentteams.workflow': {
            title: '宽工作流',
            status: 'running',
          },
        },
      },
      showSender: false,
      isContinuation: false,
    });

    expect(
      inDocument(
        [...document.querySelectorAll('div')].find((element) =>
          element.classList.contains('w-[min(100%,56rem)]'),
        ),
      ),
    ).toBe(true);
  });

  it('tints own text bubbles emerald without a drop shadow', () => {
    renderWithProvider({
      message: {
        id: '$own-text',
        sender: '@me:example.com',
        senderShort: 'me',
        content: '我的消息',
        timestamp: 0,
        type: 'm.text',
        isMe: true,
      },
      showSender: false,
      isContinuation: false,
    });

    const ownBubble = getByText('我的消息').parentElement;
    expect(ownBubble?.classList.contains('bg-primary/5')).toBe(true);
    expect(ownBubble?.classList.contains('border-primary/10')).toBe(true);
    expect(ownBubble?.classList.contains('shadow-sm')).toBe(false);
  });

  it.each([
    {
      runtime: 'Hermes',
      content:
        '```card\n{"type":"tool_call","tool_name":"execute_command","status":"running","isStreaming":true}\n```',
      isStreaming: true,
      locate: async () => getByRole('button', /执行命令/),
    },
    {
      runtime: 'OpenClaw',
      content: '<details class="thinking">正在分析请求</details>',
      isStreaming: true,
      locate: async () => getByText('正在分析请求'),
    },
    {
      runtime: 'Human',
      content: '普通文本消息',
      isStreaming: undefined,
      locate: async () => getByText('普通文本消息'),
    },
    {
      runtime: 'Copaw',
      content: `⏳ Waiting for approval / 等待审批

Tool / 工具: execute_shell_command
Triggered by / 触发来源: Tool Guard / 工具护栏
Parameters / 参数:
{ "command": "pwd" }

Type /approve to approve, or send any message to deny.`,
      isStreaming: undefined,
      locate: async () => getByRole('button', '批准'),
    },
    {
      runtime: 'QwenPaw',
      content:
        "object='message' status='completed' error=None id='msg_qwen' type='reasoning' role='assistant' content=[TextContent(sequence_number=None, object='content', status=None, error=None, type='text', index=0, delta=None, msg_id='msg_qwen', text='正在推理')] code=None message=None usage=None metadata={}",
      isStreaming: undefined,
      locate: async () => {
        await expandProcess();
        return getByText('正在推理');
      },
    },
  ])(
    '$runtime runtime message renders its supported content',
    async ({ runtime, content, isStreaming, locate }) => {
      renderWithProvider({
        message: {
          id: `$${runtime.toLowerCase()}`,
          sender: `@${runtime.toLowerCase()}:example.com`,
          senderShort: runtime,
          content,
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          isStreaming,
        },
        showSender: false,
        isContinuation: false,
        onSendConfirmation: () => {},
      });

      expect(inDocument(await locate())).toBe(true);
    },
  );

  it('renders manager container lifecycle lines as a compact notice', () => {
    renderWithProvider({
      message: {
        id: '$paused',
        sender: '@manager:matrix-local.agentteams.io:18080',
        senderShort: 'manager',
        content:
          'Worker ceshi container has been automatically paused due to idle timeout. It will be automatically resumed when a task is assigned.',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
      },
      showSender: true,
      isContinuation: false,
    });

    const notice = getByRole('status');
    expect(notice.getAttribute('title')).toEqual(
      expect.stringContaining('automatically paused'),
    );
    expect(textOf(notice)).toContain('Worker ceshi');
    expect(textOf(notice)).toContain('已自动暂停');
    expect(notice.className).toContain('text-xs');
    // The sender avatar/name is replaced by the notice layout.
    expect(queryByText('manager')).toBeNull();
    expect(queryByText('MA')).toBeNull();
  });

  it('keeps lifecycle text as a normal message when a worker sends it', () => {
    renderWithProvider({
      message: {
        id: '$worker-paused-quote',
        sender: '@ceshi:matrix-local.agentteams.io:18080',
        senderShort: 'ceshi',
        content:
          'Worker ceshi container has been automatically paused due to idle timeout. It will be automatically resumed when a task is assigned.',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
      },
      showSender: true,
      isContinuation: false,
    });

    expect(queryByRole('status')).toBeNull();
    expect(inDocument(getByText(/automatically paused/))).toBe(true);
  });

  it('renders an attachment block for long-message metadata', () => {
    const { container } = renderWithProvider({
      message: {
        id: '$attachment',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: '正文被截断…',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
        rawContent: {
          'com.agentteams.long_message': {
            version: 1,
            url: 'mxc://example.com/abc123',
            filename: 'full-reply.txt',
            mimetype: 'text/plain',
          },
        },
      },
      showSender: false,
      isContinuation: false,
    });

    expect(inDocument(getByText('full-reply.txt'))).toBe(true);
    expect(inDocument(getByRole('link', /下载/))).toBe(true);
    // The row must stretch so the attachment wrapper can resolve against the
    // whole column instead of the card header width.
    const row = container.querySelector('.flex.items-start.gap-2');
    expect(row?.className).toContain('w-full');
  });

  it('uses the full message column for inline HTML file attachments', () => {
    renderWithProvider({
      message: {
        id: '$html-file',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: 'index.html',
        timestamp: 0,
        type: 'm.file',
        isMe: false,
        mediaUrl: 'mxc://example.com/page1',
        mediaInfo: { mimetype: 'text/html' },
      },
      showSender: false,
      isContinuation: false,
    });

    // w-fit collapsed the bubble to the card width and gave the sandboxed
    // document a narrow viewport; the file message owns the full column.
    const bubble = getByText('index.html').closest('.break-words');
    expect(bubble?.className).toContain('w-full');
  });

  it('renders a loading placeholder for an in-progress a2ui marker while streaming', () => {
    renderWithProvider({
      message: {
        id: '$a2ui-streaming',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content:
          '```a2ui\n{"version":"v0.9","createSurface":{"surfaceId":"s"}}',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
        isStreaming: true,
      },
      showSender: false,
      isContinuation: false,
    });

    expect(inDocument(getByText('正在生成交互内容...'))).toBe(true);
  });

  it('renders structured Agent run blocks as collapsible cards', () => {
    renderWithProvider({
      message: {
        id: '$agent-run',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: '最终答案',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
        rawContent: {
          'org.agentteams.run': {
            blocks: [
              { type: 'thinking', content: '正在分析请求' },
              {
                type: 'tool_call',
                payload: { tool_name: 'read_file', status: 'running' },
              },
              { type: 'text', text: '最终答案' },
            ],
          },
        },
      },
      showSender: false,
      isContinuation: false,
    });

    // Tool step is running → the fold auto-opens so progress stays visible.
    expect(getByTestId('run-process').dataset.state).toBe('open');
    expect(inDocument(getByText(/思考过程/))).toBe(true);
    expect(inDocument(getByRole('button', /读取文件/))).toBe(true);
    expect(inDocument(getByText('最终答案'))).toBe(true);
  });

  it('folds a finished run into one collapsed disclosure with a step summary', async () => {
    renderWithProvider({
      message: {
        id: '$agent-run-done',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: '',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
        rawContent: {
          'org.agentteams.run': {
            blocks: [
              { type: 'thinking', content: '正在分析请求', isStreaming: false },
              {
                type: 'tool_call',
                payload: { tool_name: 'read_file', status: 'success' },
              },
              { type: 'text', text: '最终答案' },
            ],
          },
        },
      },
      showSender: false,
      isContinuation: false,
    });

    const process = getByTestId('run-process');
    expect(process.dataset.state).toBe('closed');
    expect(textOf(process)).toContain('思考 1 · 工具 1');
    // Nothing inside the fold leaks out; the result text stays visible.
    expect(queryByText('正在分析请求')).toBeNull();
    expect(queryByRole('button', /读取文件/)).toBeNull();
    expect(inDocument(getByText('最终答案'))).toBe(true);

    await expandProcess();
    expect(process.dataset.state).toBe('open');
    expect(inDocument(getByText('正在分析请求'))).toBe(true);
    expect(inDocument(getByRole('button', /读取文件/))).toBe(true);
  });

  it('surfaces failed steps in the collapsed process summary', () => {
    renderWithProvider({
      message: {
        id: '$agent-run-failed',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: '',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
        rawContent: {
          'org.agentteams.run': {
            blocks: [
              {
                type: 'tool_call',
                payload: {
                  tool_name: 'execute_command',
                  status: 'failed',
                  result: 'exit code 1',
                },
              },
              { type: 'text', text: '执行失败，换个方式' },
            ],
          },
        },
      },
      showSender: false,
      isContinuation: false,
    });

    const process = getByTestId('run-process');
    expect(process.dataset.state).toBe('closed');
    expect(textOf(process)).toContain('工具 1');
    expect(textOf(process)).toContain('失败 1');
    expect(inDocument(getByText('执行失败，换个方式'))).toBe(true);
  });

  it('shows a single check for my message with no read receipts', () => {
    renderWithProvider({
      message: {
        id: '$mine',
        sender: '@me:example.com',
        senderShort: 'me',
        content: 'hello',
        timestamp: 1000,
        type: 'm.text',
        isMe: true,
      },
      showSender: false,
      isContinuation: false,
      readReceipts: {},
      currentUserId: '@me:example.com',
    });

    expect(inDocument(getByLabelText('已发送'))).toBe(true);
    expect(queryByLabelText('已读')).toBeNull();
  });

  it('shows a double check when another user has read my message', () => {
    renderWithProvider({
      message: {
        id: '$mine-read',
        sender: '@me:example.com',
        senderShort: 'me',
        content: 'hello',
        timestamp: 1000,
        type: 'm.text',
        isMe: true,
      },
      showSender: false,
      isContinuation: false,
      readReceipts: {
        '@peer:example.com': { ts: 1500, eventId: '$mine-read' },
      },
      currentUserId: '@me:example.com',
    });

    expect(inDocument(getByLabelText('已读'))).toBe(true);
    expect(queryByLabelText('已发送')).toBeNull();
  });

  it('does not count my own receipt as read by another user', () => {
    renderWithProvider({
      message: {
        id: '$mine-self',
        sender: '@me:example.com',
        senderShort: 'me',
        content: 'hello',
        timestamp: 1000,
        type: 'm.text',
        isMe: true,
      },
      showSender: false,
      isContinuation: false,
      readReceipts: {
        '@me:example.com': { ts: 1500, eventId: '$mine-self' },
      },
      currentUserId: '@me:example.com',
    });

    expect(inDocument(getByLabelText('已发送'))).toBe(true);
    expect(queryByLabelText('已读')).toBeNull();
  });
});

// oxlint-disable-next-line vitest/prefer-lowercase-title -- 标题以标识符/缩写开头，保持原样
describe('MessageBubble — worker avatar → sessions (C / #1295)', () => {
  const base = {
    id: '$worker-msg',
    sender: '@worker1:example.com',
    senderShort: 'worker1',
    content: 'hi',
    timestamp: 0,
    type: 'm.text' as const,
    isMe: false,
  };

  it('worker 发送者头像可点 → onOpenWorkerChats(workerName)', async () => {
    const onOpenWorkerChats = vi.fn();
    renderWithProvider({
      message: { ...base, workerName: 'worker-1' },
      showSender: true,
      isContinuation: false,
      onOpenWorkerChats,
    });
    const btn = getByLabelText('查看 worker-1 的会话');
    expect(btn.hasAttribute('disabled')).toBe(false);
    await click(btn);
    expect(onOpenWorkerChats).toHaveBeenCalledTimes(1);
    expect(onOpenWorkerChats).toHaveBeenCalledWith('worker-1');
  });

  it('人类发送者（无 workerName）头像不可点、不回调', () => {
    const onOpenWorkerChats = vi.fn();
    renderWithProvider({
      message: base,
      showSender: true,
      isContinuation: false,
      onOpenWorkerChats,
    });
    const anyBtn = queryByRole('button', /的会话/) as HTMLButtonElement | null;
    // 原版：`if (anyBtn) expect(anyBtn).toBeDisabled()` —— 有就必须是禁用的。
    expect(anyBtn === null || anyBtn.disabled).toBe(true);
    expect(onOpenWorkerChats).not.toHaveBeenCalled();
  });

  it('未接 onOpenWorkerChats（无回调方）时头像也不可点', () => {
    renderWithProvider({
      message: { ...base, workerName: 'worker-1' },
      showSender: true,
      isContinuation: false,
    });
    const btn = queryByLabelText('查看 worker-1 的会话');
    expect(btn).toBeNull();
  });
});

// oxlint-disable-next-line vitest/prefer-lowercase-title -- 标题以标识符/缩写开头，保持原样
describe('MessageBubble — 干预启发式升格（F2.1 降级完整形态）', () => {
  const baseMessage = {
    id: '$heuristic',
    sender: '@manager:example.com',
    senderShort: 'manager',
    content: '',
    timestamp: 0,
    type: 'm.text',
    isMe: false,
  };

  // oxlint-disable-next-line vitest/prefer-lowercase-title -- 标题以标识符/缩写开头，保持原样
  it('Agent 回复「问句 + 编号选项」→ 渲染干预卡（不再渲染原文本）', () => {
    renderWithProvider({
      message: {
        ...baseMessage,
        content:
          '你希望先实现哪一种交互？\n1）消息内嵌卡片\n2）底部快捷操作\n3）独立详情面板',
      },
      showSender: false,
      isContinuation: false,
      onSendConfirmation: vi.fn(),
    });
    // 卡片标题（问题原句）
    expect(inDocument(getByText('你希望先实现哪一种交互？'))).toBe(true);
    // 选项进入卡内（radio 形态）
    expect(inDocument(getByRole('radio', /消息内嵌卡片/))).toBe(true);
    expect(inDocument(getByRole('radio', /底部快捷操作/))).toBe(true);
    // 提交按钮（Codex 风格文案）
    expect(inDocument(getByRole('button', /提交选择/))).toBe(true);
    // 原始编号列表文本不再重复渲染
    expect(queryByText(/2）底部快捷操作/)).toBeNull();
  });

  it('提交干预卡时把消息发送者交给回写回调（Worker 房间用于 @）', async () => {
    const onSend = vi.fn();
    renderWithProvider({
      message: {
        ...baseMessage,
        eventId: '$card',
        sender: '@ceshi:matrix-local.agentteams.io:18080',
        content: '选哪个？\n1. 甲\n2. 乙',
      },
      showSender: false,
      isContinuation: false,
      onSendConfirmation: onSend,
    });
    await click(getByRole('radio', /甲/));
    await click(getByRole('button', /提交选择/));
    expect(onSend).toHaveBeenCalledWith(
      expect.stringContaining('甲'),
      '@ceshi:matrix-local.agentteams.io:18080',
      '$card',
      // 这张卡是从正文猜出来的（heuristic: 前缀），运行时没有对应 id，
      // 所以第四参是空的（方案 v3 C-3）；真卡会带上 com.agentteams.answer 字段。
      undefined,
    );
  });

  it('有 formatted_body HTML 时仍按纯文本 body 升格', () => {
    renderWithProvider({
      message: {
        ...baseMessage,
        content: '页面类型：想要哪种？\nA. 落地页\nB. 3D 演示页\nC. 信息展示页',
        formattedContent:
          '<p><strong>页面类型</strong>：想要哪种？</p><p>A. 落地页</p><p>B. 3D 演示页</p><p>C. 信息展示页</p>',
      },
      showSender: false,
      isContinuation: false,
      onSendConfirmation: vi.fn(),
    });
    expect(inDocument(getByText('页面类型：想要哪种？'))).toBe(true);
    expect(inDocument(getByRole('radio', /落地页/))).toBe(true);
    expect(inDocument(getByRole('button', /提交选择/))).toBe(true);
  });

  // oxlint-disable-next-line vitest/prefer-lowercase-title -- 标题以标识符/缩写开头，保持原样
  it('QwenPaw「1 = 选项」逐题追问也升格为干预卡', () => {
    renderWithProvider({
      message: {
        ...baseMessage,
        content: [
          '收到，我换个方式——一次只问一个问题，尽量短。我们先定第一个：',
          '**问题 1/6：你想要哪种页面？**',
          '1 = 宣传落地页（滚动浏览，像特斯拉官网那种）',
          '2 = 3D 互动页（中间一个飞行汽车模型，能拖动旋转）',
          '3 = 简单图文介绍页',
          '回一个数字（比如「1」）就行，我再问下一个。',
        ].join('\n'),
      },
      showSender: false,
      isContinuation: false,
      onSendConfirmation: vi.fn(),
    });
    expect(inDocument(getByText('问题 1/6：你想要哪种页面？'))).toBe(true);
    expect(inDocument(getByRole('radio', /宣传落地页/))).toBe(true);
    expect(inDocument(getByRole('button', /提交选择/))).toBe(true);
  });

  it('线上 `- **A**` 加粗字母选项也升格为卡片', () => {
    renderWithProvider({
      message: {
        ...baseMessage,
        content: [
          '**第 1 个问题：飞机页面还想加点什么？**',
          '',
          '- **A** 尾焰特效 + 更强加速感',
          '- **B** 夜间星空模式',
          '- **C** 背景音效',
          '',
          '也可以直接输入你的想法：',
        ].join('\n'),
      },
      showSender: false,
      isContinuation: false,
      onSendConfirmation: vi.fn(),
    });
    expect(inDocument(getByText('第 1 个问题：飞机页面还想加点什么？'))).toBe(
      true,
    );
    expect(inDocument(getByRole('radio', /尾焰特效/))).toBe(true);
    expect(inDocument(getByRole('radio', /夜间星空模式/))).toBe(true);
    expect(inDocument(getByText('也可以直接输入你的想法：'))).toBe(true);
    expect(inDocument(getByRole('button', /提交选择/))).toBe(true);
  });

  it('流式中的消息不升格（等定稿再渲染卡片）', () => {
    renderWithProvider({
      message: {
        ...baseMessage,
        content: '选哪个？\n1）甲\n2）乙',
        isStreaming: true,
      },
      showSender: false,
      isContinuation: false,
      onSendConfirmation: vi.fn(),
    });
    expect(queryByRole('radio', /甲/)).toBeNull();
    expect(inDocument(getByText(/选哪个/))).toBe(true);
  });

  it('自己的消息与普通列表不升格', () => {
    renderWithProvider({
      message: {
        ...baseMessage,
        content: '步骤如下：\n1. 安装\n2. 启动',
        isMe: true,
      },
      showSender: false,
      isContinuation: false,
      onSendConfirmation: vi.fn(),
    });
    expect(queryByRole('radio')).toBeNull();
  });
});

// oxlint-disable-next-line vitest/prefer-lowercase-title -- 标题以标识符/缩写开头，保持原样
describe('MessageBubble — 左右分布（自己消息靠右、他人靠左）', () => {
  it('自己的消息整行镜像：flex-row-reverse + items-end', () => {
    const { container } = renderWithProvider({
      message: {
        id: '$align-mine',
        sender: '@me:example.com',
        senderShort: 'me',
        content: '我发的',
        timestamp: 0,
        type: 'm.text',
        isMe: true,
      },
      showSender: true,
      isContinuation: false,
    });

    const row = container.firstElementChild;
    expect(row?.className).toContain('flex-row-reverse');
    const column = getByText('我发的').closest('.flex.flex-col');
    expect(column?.className).toContain('items-end');
    const bubble = getByText('我发的').parentElement;
    expect(bubble?.className).toContain('rounded-tr-md');
  });

  it('他人（Agent）的消息保持左侧：不镜像、items-start', () => {
    const { container } = renderWithProvider({
      message: {
        id: '$align-agent',
        sender: '@manager:example.com',
        senderShort: 'manager',
        content: 'Agent 回复',
        timestamp: 0,
        type: 'm.text',
        isMe: false,
      },
      showSender: true,
      isContinuation: false,
    });

    const row = container.firstElementChild;
    expect(row?.className).not.toContain('flex-row-reverse');
    const column = getByText('Agent 回复').closest('.flex.flex-col');
    expect(column?.className).toContain('items-start');
    const bubble = getByText('Agent 回复').parentElement;
    expect(bubble?.className).toContain('rounded-tl-md');
  });
});

// oxlint-disable-next-line vitest/prefer-lowercase-title -- 标题以标识符/缩写开头，保持原样
describe('MessageBubble missing body (#1436)', () => {
  it('does not crash when content is undefined', () => {
    expect(() => {
      renderWithProvider({
        message: {
          id: '$nobody',
          sender: '@agent:example.com',
          senderShort: 'agent',
          content: undefined as unknown as string,
          timestamp: 0,
          type: 'm.text',
          isMe: false,
          rawContent: {
            'm.relates_to': { 'm.in_reply_to': { event_id: '$card' } },
          },
        },
        showSender: false,
        isContinuation: false,
      });
    }).not.toThrow();
  });

  it('still renders a v1 confirmation card when body is missing', () => {
    renderWithProvider({
      message: {
        id: '$cfm',
        sender: '@agent:example.com',
        senderShort: 'agent',
        content: undefined as unknown as string,
        timestamp: 0,
        type: 'm.text',
        isMe: false,
        rawContent: {
          'org.agentteams.run': {
            version: '1',
            blocks: [
              {
                type: 'confirmation',
                tool_name: 'bash',
                confirmation_id: 'cfm-1',
              },
            ],
          },
        },
      },
      showSender: false,
      isContinuation: false,
      onSendConfirmation: vi.fn(),
    });
    expect(inDocument(getByRole('button', /批准/))).toBe(true);
  });
});

it('renders an optimistic reference once as a file card while keeping the user caption', async () => {
  const { withFileReferences } = await import('@/lib/file-refs');
  const refs = [
    {
      name: '演示.pptx',
      key: 'default/docs/演示.pptx',
      workspace: { kind: 'worker' as const, ownerName: 'default' },
    },
  ];
  renderWithProvider({
    message: {
      id: 'local-ref',
      sender: '@me:test',
      senderShort: 'me',
      timestamp: 0,
      type: 'm.text',
      isMe: true,
      content: withFileReferences('看下这个', refs),
      fileRefs: refs,
    },
    showSender: true,
    isContinuation: false,
  });
  expect(inDocument(getByText('看下这个'))).toBe(true);
  expect(getAllByText('演示.pptx')).toHaveLength(1);
  expect(queryByText(/不要重新选择文件/)).toBeNull();
  expect(getByText('查看路径').closest('details')?.hasAttribute('open')).toBe(
    false,
  );
});
