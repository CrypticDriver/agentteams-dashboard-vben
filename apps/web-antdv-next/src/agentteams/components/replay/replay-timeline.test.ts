import type { AuditEvent } from '@/hooks/use-audit-events';
import type { MatrixEvent } from '@/lib/matrix-api';
import type { DisplayMessage } from '@/lib/matrix-events';

import type { VueWrapper } from '@vue/test-utils';

import type { ReplayTimelineProps } from './replay-timeline';

import { mount } from '@vue/test-utils';

import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  auditTraceSuffix,
  buildAuditIndex,
  buildReplayRows,
} from './replay-timeline';
import ReplayTimeline from './replay-timeline.vue';

// 记下 MessageBubble 实际收到的 props / attrs（透传给真实组件渲染）。
const bubbleSpy = vi.hoisted(() =>
  vi.fn<(_received: Record<string, unknown>) => void>(),
);
vi.mock(
  '@/components/dashboard/sections/chat/views/MessageBubble.vue',
  async (importOriginal) => {
    const { defineComponent, h } = await import('vue');
    const actual = await importOriginal<{ default: object }>();
    return {
      // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
      default: defineComponent({
        inheritAttrs: false,
        setup(_props, { attrs }) {
          return () => {
            bubbleSpy({ ...attrs });
            return h(actual.default, attrs);
          };
        },
      }),
    };
  },
);

// 同 MessageBubble.test.ts：Markdown 渲染换成只输出 content 的 div。
vi.mock(
  '@/components/dashboard/sections/chat/markdown-message.vue',
  async () => {
    const { defineComponent, h } = await import('vue');
    return {
      // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
      default: defineComponent({
        props: { content: { default: undefined, type: null } },
        setup(props) {
          return () =>
            h('div', { 'data-testid': 'markdown' }, props.content as string);
        },
      }),
    };
  },
);

const HIGHLIGHT_CLASSES = [
  'bg-primary/5',
  'ring-1',
  'ring-primary/30',
  'p-1.5',
];
const T0 = 1_768_464_000_000;

function event(
  eventId: string,
  ts: number,
  body: string,
  sender = '@alice:agentteams.local',
): MatrixEvent {
  return {
    content: { body, msgtype: 'm.text' },
    event_id: eventId,
    origin_server_ts: ts,
    sender,
    type: 'm.room.message',
  } as MatrixEvent;
}

function message(overrides: Partial<DisplayMessage> = {}): DisplayMessage {
  return {
    content: 'hi',
    id: '$m',
    isMe: false,
    sender: '@alice:agentteams.local',
    senderShort: 'alice',
    timestamp: T0,
    type: 'm.text',
    ...overrides,
  };
}

function audit(overrides: Partial<AuditEvent> = {}): AuditEvent {
  return {
    action: 'worker.update',
    entity_name: 'coder',
    entity_type: 'worker',
    id: 'audit-1',
    severity: 'info',
    timestamp: T0 + 3_600_000,
    ...overrides,
  };
}

const wrappers: VueWrapper[] = [];

function mountTimeline(props: ReplayTimelineProps): VueWrapper {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: 0, retry: false } },
  });
  const wrapper = mount(ReplayTimeline, {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
    props,
  });
  wrappers.push(wrapper);
  return wrapper;
}

function text(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

function rowsOf(wrapper: VueWrapper): HTMLElement[] {
  return [...wrapper.element.children] as HTMLElement[];
}

function auditMarkOf(row: HTMLElement): HTMLElement | null {
  return row.querySelector<HTMLElement>(':scope > div.w-fit');
}

beforeEach(() => {
  bubbleSpy.mockReset();
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  document.body.innerHTML = '';
});

describe('buildAuditIndex', () => {
  it('按 eventId / confirmationId / taskId 三个维度建索引', () => {
    const byEvent = audit({
      details: JSON.stringify({ event_id: '$ev' }),
      id: 'by-event',
    });
    const byConfirmation = audit({
      details: JSON.stringify({ confirmation_id: 'conf-9' }),
      id: 'by-confirmation',
    });
    const byEntityConfirmation = audit({
      entity_name: 'conf-entity',
      id: 'by-entity-confirmation',
    });
    const byTask = audit({
      details: JSON.stringify({ task_id: 'task-7' }),
      id: 'by-task',
    });
    const index = buildAuditIndex([
      byEvent,
      byConfirmation,
      byEntityConfirmation,
      byTask,
      audit({ id: 'no-ref' }),
    ]);
    expect([...index.keys()]).toEqual([
      '$ev',
      'conf-9',
      'conf-entity',
      'task-7',
    ]);
    expect(index.get('$ev')).toBe(byEvent);
    expect(index.get('conf-9')).toBe(byConfirmation);
    expect(index.get('conf-entity')).toBe(byEntityConfirmation);
    expect(index.get('task-7')).toBe(byTask);
  });

  it('同一个键出现多次时后面的覆盖前面的（同原版 Map.set）', () => {
    const first = audit({
      details: JSON.stringify({ event_id: '$ev' }),
      id: 'first',
    });
    const second = audit({
      details: JSON.stringify({ event_id: '$ev' }),
      id: 'second',
    });
    expect(buildAuditIndex([first, second]).get('$ev')).toBe(second);
  });
});

describe('buildReplayRows：审计命中', () => {
  it('消息的 id / eventId / canonicalEventId 依次去索引里找', () => {
    const byEvent = audit({
      details: JSON.stringify({ event_id: '$by-id' }),
      id: 'by-event',
    });
    const byConfirmation = audit({
      details: JSON.stringify({ confirmation_id: 'conf-1' }),
      id: 'by-confirmation',
    });
    const byTask = audit({
      details: JSON.stringify({ task_id: 'task-1' }),
      id: 'by-task',
    });
    const rows = buildReplayRows(
      [
        message({ id: '$by-id' }),
        message({ eventId: 'conf-1', id: '$local-1' }),
        message({ canonicalEventId: 'task-1', id: '$local-2' }),
        message({ id: '$none' }),
      ],
      [byEvent, byConfirmation, byTask],
      null,
    );
    expect(rows.map((row) => row.relatedAudit?.id)).toEqual([
      'by-event',
      'by-confirmation',
      'by-task',
      undefined,
    ]);
  });

  it('id 命中优先于 eventId，eventId 优先于 canonicalEventId', () => {
    const forId = audit({
      details: JSON.stringify({ event_id: '$id' }),
      id: 'for-id',
    });
    const forEventId = audit({
      details: JSON.stringify({ event_id: '$event' }),
      id: 'for-event-id',
    });
    const forCanonical = audit({
      details: JSON.stringify({ event_id: '$canonical' }),
      id: 'for-canonical',
    });
    const all = [forCanonical, forEventId, forId];
    const full = message({
      canonicalEventId: '$canonical',
      eventId: '$event',
      id: '$id',
    });
    expect(buildReplayRows([full], all, null)[0]?.relatedAudit).toBe(forId);
    expect(
      buildReplayRows([{ ...full, id: '$x' }], all, null)[0]?.relatedAudit,
    ).toBe(forEventId);
    expect(
      buildReplayRows([{ ...full, eventId: '$y', id: '$x' }], all, null)[0]
        ?.relatedAudit,
    ).toBe(forCanonical);
  });

  it('索引没命中时：5 秒内的 hitl.* / release.* 审计按时间就近归因', () => {
    const hitl = audit({
      action: 'hitl.answer',
      id: 'hitl',
      timestamp: T0 + 4999,
    });
    const release = audit({
      action: 'release.state',
      id: 'release',
      timestamp: T0 + 60_000 - 4999,
    });
    const tooFar = audit({
      action: 'hitl.request',
      id: 'too-far',
      timestamp: T0 + 120_000 + 5000,
    });
    const otherAction = audit({
      action: 'worker.update',
      id: 'other-action',
      timestamp: T0 + 180_000,
    });
    const rows = buildReplayRows(
      [
        message({ id: '$1', timestamp: T0 }),
        message({ id: '$2', timestamp: T0 + 60_000 }),
        message({ id: '$3', timestamp: T0 + 120_000 }),
        message({ id: '$4', timestamp: T0 + 180_000 }),
      ],
      [hitl, release, tooFar, otherAction],
      null,
    );
    expect(rows.map((row) => row.relatedAudit?.id)).toEqual([
      'hitl',
      'release',
      undefined,
      undefined,
    ]);
  });
});

describe('buildReplayRows：续接、高亮、锚点', () => {
  it('同一发送者 5 分钟内的下一条是续接', () => {
    const rows = buildReplayRows(
      [
        message({ id: '$1', timestamp: T0 }),
        message({ id: '$2', timestamp: T0 + 299_999 }),
        message({ id: '$3', timestamp: T0 + 299_999 + 300_000 }),
        message({
          id: '$4',
          sender: '@coder:agentteams.local',
          timestamp: T0 + 600_000,
        }),
      ],
      [],
      null,
    );
    expect(rows.map((row) => row.isContinuation)).toEqual([
      false,
      true,
      false,
      false,
    ]);
  });

  it('highlightEventId 匹配 id / eventId / canonicalEventId / sourceEventIds 任一即高亮', () => {
    const messages = [
      message({ id: '$target' }),
      message({ eventId: '$target', id: '$a' }),
      message({ canonicalEventId: '$target', id: '$b' }),
      message({ id: '$c', sourceEventIds: ['$x', '$target'] }),
      message({ id: '$d', sourceEventIds: ['$x'] }),
    ];
    expect(
      buildReplayRows(messages, [], '$target').map((row) => row.isHighlighted),
    ).toEqual([true, true, true, true, false]);
    for (const none of [null, undefined, '']) {
      expect(
        buildReplayRows(messages, [], none).some((row) => row.isHighlighted),
      ).toBe(false);
    }
  });

  it('行的 key 与锚点 id：message.id → eventId → 下标', () => {
    const rows = buildReplayRows(
      [
        message({ eventId: '$e1', id: '$1' }),
        message({ eventId: '$e2', id: '' }),
        message({ id: '' }),
      ],
      [],
      null,
    );
    expect(rows.map((row) => row.key)).toEqual(['$1', '$e2', 2]);
    expect(rows.map((row) => row.anchorId)).toEqual(['$1', '$e2', undefined]);
  });
});

describe('auditTraceSuffix', () => {
  it('（动作）· 时间（zh-CN）', () => {
    const item = audit({ action: 'hitl.answer', timestamp: T0 });
    expect(auditTraceSuffix(item)).toBe(
      `(hitl.answer) · ${new Date(T0).toLocaleTimeString('zh-CN')}`,
    );
  });
});

describe('ReplayTimeline', () => {
  it('没有可展示的消息 → 空态文案', () => {
    const wrapper = mountTimeline({ events: [] });
    expect(wrapper.element).toBeInstanceOf(HTMLElement);
    expect(text(wrapper.element)).toBe('该回放包中未包含可展示的时间线消息。');
    expect(wrapper.element.className).toBe(
      'rounded-lg border border-border/60 bg-card/40 p-8 text-center text-sm text-muted-foreground',
    );
    expect(bubbleSpy).not.toHaveBeenCalled();
  });

  it('只有非消息事件 → 同样是空态', () => {
    const wrapper = mountTimeline({
      events: [
        {
          content: { membership: 'join' },
          event_id: '$member',
          origin_server_ts: T0,
          sender: '@alice:agentteams.local',
          state_key: '@alice:agentteams.local',
          type: 'm.room.member',
        } as MatrixEvent,
      ],
    });
    expect(text(wrapper.element)).toBe('该回放包中未包含可展示的时间线消息。');
  });

  it('消息按时间升序渲染，每行带事件 id 作锚点', () => {
    const wrapper = mountTimeline({
      events: [
        event('$3', T0 + 900_000, '第三条', '@bob:agentteams.local'),
        event('$1', T0, '第一条'),
        event('$2', T0 + 60_000, '第二条'),
      ],
    });
    expect(wrapper.element.className).toBe('space-y-3');
    const rows = rowsOf(wrapper);
    expect(rows.map((row) => row.id)).toEqual(['$1', '$2', '$3']);
    expect(
      rows.map((row) => text(row.querySelector('[data-testid="markdown"]')!)),
    ).toEqual(['第一条', '第二条', '第三条']);
    for (const row of rows) {
      expect(row.className).toBe('transition-colors rounded-lg');
    }
  });

  it('传给 MessageBubble 的只有 message / showSender / isContinuation / currentUserId，没有任何回调', () => {
    mountTimeline({
      events: [
        event('$1', T0, '第一条'),
        event('$2', T0 + 60_000, '第二条'),
        event('$3', T0 + 120_000, '第三条', '@bob:agentteams.local'),
      ],
    });
    const received = bubbleSpy.mock.calls.map(([attrs]) => attrs);
    expect(received).toHaveLength(3);
    for (const attrs of received) {
      expect(Object.keys(attrs).toSorted()).toEqual([
        'current-user-id',
        'is-continuation',
        'message',
        'show-sender',
      ]);
      expect(attrs['current-user-id']).toBe('');
    }
    expect(
      received.map((attrs) => [
        (attrs.message as DisplayMessage).id,
        attrs['show-sender'],
        attrs['is-continuation'],
      ]),
    ).toEqual([
      ['$1', true, false],
      ['$2', false, true],
      ['$3', true, false],
    ]);
  });

  it('只读：没有回复 / 编辑 / 删除 / 复制等操作入口，也没有输入框', () => {
    const wrapper = mountTimeline({
      events: [
        event('$1', T0, '第一条'),
        event('$2', T0 + 900_000, '第二条', '@coder:agentteams.local'),
      ],
    });
    expect(wrapper.findAll('textarea, input, form, a[href]')).toHaveLength(0);
    expect(wrapper.findAll('button:not([disabled])')).toHaveLength(0);
    const titles = wrapper
      .findAll('[title]')
      .map((el) => el.attributes('title'));
    for (const action of [
      '回复',
      '在话题中回复',
      '编辑',
      '删除',
      '移除',
      '重新发送',
      '取消发送',
      '查看工作目录',
      '复制',
    ]) {
      expect(titles).not.toContain(action);
    }
    // 回放视角的 currentUserId 是空串：没有一条消息算「我发的」。
    expect(wrapper.findAll('[data-chat-message="user"]')).toHaveLength(0);
    expect(wrapper.findAll('[data-chat-message="agent"]')).toHaveLength(2);
  });

  it('highlightEventId 命中的那一行加高亮样式，其余不加', () => {
    const wrapper = mountTimeline({
      events: [
        event('$1', T0, '第一条'),
        event('$2', T0 + 900_000, '第二条'),
        event('$3', T0 + 1_800_000, '第三条'),
      ],
      highlightEventId: '$2',
    });
    const [first, second, third] = rowsOf(wrapper) as [
      HTMLElement,
      HTMLElement,
      HTMLElement,
    ];
    expect(second.id).toBe('$2');
    expect([...second.classList]).toEqual([
      'transition-colors',
      'rounded-lg',
      ...HIGHLIGHT_CLASSES,
    ]);
    for (const row of [first, third]) {
      for (const cls of HIGHLIGHT_CLASSES) {
        expect(row.classList.contains(cls)).toBe(false);
      }
    }
  });

  it('highlightEventId 变了 → 高亮跟着换行', async () => {
    const wrapper = mountTimeline({
      events: [event('$1', T0, '第一条'), event('$2', T0 + 900_000, '第二条')],
      highlightEventId: '$1',
    });
    await wrapper.setProps({ highlightEventId: '$2' });
    const [first, second] = rowsOf(wrapper) as [HTMLElement, HTMLElement];
    expect(first.classList.contains('ring-1')).toBe(false);
    expect(second.classList.contains('ring-1')).toBe(true);
  });

  it('定位：原版只给行容器 id 锚点，不调用 scrollIntoView（照搬）', () => {
    const scrollIntoView = vi.fn<() => void>();
    const original = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollIntoView;
    try {
      mountTimeline({
        events: [
          event('$1', T0, '第一条'),
          event('$2', T0 + 900_000, '第二条'),
        ],
        highlightEventId: '$2',
      });
      expect(document.querySelector('[id="$2"]')).not.toBeNull();
      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      Element.prototype.scrollIntoView = original;
    }
  });

  it('有审计命中的消息下方显示审计标记：操作人、动作、时间', () => {
    const hit = audit({
      action: 'hitl.answer',
      actor: 'admin',
      details: JSON.stringify({ event_id: '$2' }),
      timestamp: T0 + 3_600_000,
    });
    const wrapper = mountTimeline({
      auditEvents: [hit],
      events: [event('$1', T0, '第一条'), event('$2', T0 + 900_000, '第二条')],
    });
    const [first, second] = rowsOf(wrapper) as [HTMLElement, HTMLElement];
    expect(auditMarkOf(first)).toBeNull();
    const mark = auditMarkOf(second);
    expect(mark).not.toBeNull();
    expect(mark?.className).toBe(
      'mt-1 flex items-center gap-1.5 text-xs text-muted-foreground bg-muted/40 border border-border/50 rounded-md px-2 py-0.5 w-fit',
    );
    expect(text(mark!)).toBe(
      `审计追溯：admin (hitl.answer) · ${new Date(hit.timestamp).toLocaleTimeString('zh-CN')}`,
    );
    const strong = mark?.querySelector('strong');
    expect(strong?.textContent).toBe('admin');
    expect(strong?.className).toBe('font-medium text-foreground');
    const icon = mark?.querySelector('svg');
    expect(icon?.getAttribute('aria-hidden')).toBe('true');
    expect(icon?.classList.contains('text-status-done')).toBe(true);
  });

  it('审计记录没有 actor →「系统」', () => {
    const wrapper = mountTimeline({
      auditEvents: [
        audit({
          action: 'release.state',
          details: JSON.stringify({ event_id: '$1' }),
        }),
      ],
      events: [event('$1', T0, '第一条')],
    });
    const mark = auditMarkOf(rowsOf(wrapper)[0]!);
    expect(mark?.querySelector('strong')?.textContent).toBe('系统');
    expect(text(mark!)).toContain('审计追溯：系统 (release.state) · ');
  });

  it('时间相近的 hitl.* 审计也会标到消息上；无关审计不标', () => {
    const wrapper = mountTimeline({
      auditEvents: [
        audit({
          action: 'worker.update',
          id: 'unrelated',
          timestamp: T0 + 1000,
        }),
        audit({
          action: 'hitl.request',
          actor: 'coder',
          id: 'near',
          timestamp: T0 + 900_000 + 2000,
        }),
      ],
      events: [event('$1', T0, '第一条'), event('$2', T0 + 900_000, '第二条')],
    });
    const [first, second] = rowsOf(wrapper) as [HTMLElement, HTMLElement];
    expect(auditMarkOf(first)).toBeNull();
    expect(text(auditMarkOf(second)!)).toContain(
      '审计追溯：coder (hitl.request)',
    );
  });

  it('auditEvents 缺省为空：不出审计标记', () => {
    const wrapper = mountTimeline({ events: [event('$1', T0, '第一条')] });
    expect(auditMarkOf(rowsOf(wrapper)[0]!)).toBeNull();
    expect(wrapper.text()).not.toContain('审计追溯');
  });
});
