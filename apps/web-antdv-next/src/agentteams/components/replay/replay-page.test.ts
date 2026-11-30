import type { AuditEvent } from '@/hooks/use-audit-events';
import type { MatrixEvent } from '@/lib/matrix-api';

import type { VueWrapper } from '@vue/test-utils';
import type { Router } from 'vue-router';

import type { ReplayBundle } from './replay-page';

import { flushPromises, mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';

import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  collectReplayEvents,
  filterRoomAuditEvents,
  isReplayId,
} from './replay-page';
import ReplayPage from './replay-page.vue';

const mocks = vi.hoisted(() => ({
  atFetch: vi.fn<(_input: string, _init?: RequestInit) => Promise<Response>>(),
  timeline: vi.fn<(_props: Record<string, unknown>) => void>(),
}));

vi.mock('@/core/request', () => ({ atFetch: mocks.atFetch }));

// 页面测试只看页面交给时间线的三个 prop；时间线本身在 replay-timeline.test.ts 里测。
vi.mock('./replay-timeline.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      props: {
        auditEvents: { default: undefined, type: null },
        events: { default: undefined, type: null },
        highlightEventId: { default: undefined, type: null },
      },
      setup(props) {
        return () => {
          mocks.timeline({ ...props });
          return h('div', { 'data-testid': 'timeline' });
        };
      },
    }),
  };
});

const ID = 'a'.repeat(32);
const OTHER_ID = 'b'.repeat(32);
const ROOM = '!proj-login:agentteams.local';
const REPLAY_URL = `/api/agentteams/replay/export?id=${ID}`;
const AUDIT_URL = '/api/agentteams/audit?limit=500';

function line(eventId: string, ts: number, body = eventId): string {
  return JSON.stringify({
    body,
    event_id: eventId,
    msgtype: 'm.text',
    sender: '@alice:agentteams.local',
    timestamp: ts,
    type: 'm.room.message',
  });
}

function audit(overrides: Partial<AuditEvent> = {}): AuditEvent {
  return {
    action: 'hitl.answer',
    entity_name: 'conf-1',
    entity_type: 'system',
    id: 'audit-1',
    severity: 'info',
    timestamp: 1000,
    ...overrides,
  };
}

function makeBundle(overrides: Partial<ReplayBundle> = {}): ReplayBundle {
  return {
    createdAt: '2026-01-15T08:00:00.000Z',
    files: {
      'matrix/room.jsonl': [line('$1', 100), line('$2', 200)].join('\n'),
    },
    replayId: ID,
    room: ROOM,
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

/** 按路径应答：回放包接口与审计接口各给一个响应（或抛错）。 */
function respond(routes: {
  audit?: (() => Promise<Response> | Response) | Response;
  replay?: (() => Promise<Response> | Response) | Response;
}): void {
  mocks.atFetch.mockImplementation(async (input) => {
    const entry = input.startsWith('/api/agentteams/audit')
      ? routes.audit
      : routes.replay;
    if (!entry) return jsonResponse({ error: 'not mocked' }, 500);
    return typeof entry === 'function' ? entry() : entry.clone();
  });
}

function requested(prefix: string): string[] {
  return mocks.atFetch.mock.calls
    .map(([input]) => input)
    .filter((input) => input.startsWith(prefix));
}

const wrappers: VueWrapper[] = [];

async function mountPage(
  path: string,
): Promise<{ router: Router; wrapper: VueWrapper }> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      {
        component: ReplayPage,
        name: 'AgentTeamsReplay',
        path: '/agentteams/replay/:id',
      },
    ],
  });
  await router.push(path);
  await router.isReady();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { gcTime: 0, retry: false } },
  });
  const wrapper = mount(ReplayPage, {
    attachTo: document.body,
    global: { plugins: [router, [VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  return { router, wrapper };
}

async function settled(): Promise<void> {
  await flushPromises();
  await vi.waitFor(() => {
    expect(document.querySelector('[data-replay-loading]')).toBeNull();
  });
  await flushPromises();
}

function text(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

function lastTimelineProps(): {
  auditEvents: AuditEvent[];
  events: MatrixEvent[];
  highlightEventId: null | string;
} {
  const props = mocks.timeline.mock.lastCall?.[0];
  if (!props) throw new Error('时间线没有渲染');
  return props as ReturnType<typeof lastTimelineProps>;
}

beforeEach(() => {
  mocks.atFetch.mockReset();
  mocks.timeline.mockReset();
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  document.body.innerHTML = '';
});

describe('isReplayId', () => {
  it('只认 32 位小写十六进制', () => {
    expect(isReplayId('0123456789abcdef0123456789abcdef')).toBe(true);
    expect(isReplayId('0123456789ABCDEF0123456789ABCDEF')).toBe(false);
    expect(isReplayId('a'.repeat(31))).toBe(false);
    expect(isReplayId('a'.repeat(33))).toBe(false);
    expect(isReplayId(`${'a'.repeat(31)}g`)).toBe(false);
    expect(isReplayId(`../${'a'.repeat(29)}`)).toBe(false);
    expect(isReplayId('')).toBe(false);
  });
});

describe('collectReplayEvents', () => {
  it('多个 jsonl 按文件名排序后合并，再按 origin_server_ts 升序', () => {
    const events = collectReplayEvents(
      makeBundle({
        files: {
          'b.jsonl': [line('$b-late', 400), line('$b-tie', 200)].join('\n'),

          'a.jsonl': {
            content: [line('$a-tie', 200), line('$a-early', 100)].join('\n'),
            path: 'a.jsonl',
          },
        },
      }),
    );
    // 时间戳相同的两条：文件名靠前的在前（稳定排序）。
    expect(events.map((ev) => ev.event_id)).toEqual([
      '$a-early',
      '$a-tie',
      '$b-tie',
      '$b-late',
    ]);
    expect(events.map((ev) => ev.origin_server_ts)).toEqual([
      100, 200, 200, 400,
    ]);
  });

  it('没有内容的文件、损坏的行、缺 files 都不报错', () => {
    expect(
      collectReplayEvents(
        makeBundle({
          files: {
            'a.jsonl': '',
            'b.jsonl': { path: 'b.jsonl' },
            'c.jsonl': ['{ broken', line('$ok', 5)].join('\n'),
          },
        }),
      ).map((ev) => ev.event_id),
    ).toEqual(['$ok']);
    expect(
      collectReplayEvents({
        createdAt: '',
        replayId: ID,
        room: ROOM,
      } as unknown as ReplayBundle),
    ).toEqual([]);
  });
});

describe('filterRoomAuditEvents', () => {
  it('details 里的房间或 entity_name 等于该房间才留下', () => {
    const byDetails = audit({
      details: JSON.stringify({ room_id: ROOM }),
      id: 'by-details',
    });
    const byCamel = audit({
      details: JSON.stringify({ roomId: ROOM }),
      id: 'by-camel',
    });
    const byEntity = audit({
      action: 'release.state',
      entity_name: ROOM,
      id: 'by-entity',
    });
    const otherRoom = audit({
      details: JSON.stringify({ room_id: '!other:agentteams.local' }),
      id: 'other-room',
    });
    const unrelated = audit({ entity_name: 'coder', id: 'unrelated' });
    expect(
      filterRoomAuditEvents(
        [byDetails, otherRoom, byCamel, unrelated, byEntity],
        ROOM,
      ).map((ev) => ev.id),
    ).toEqual(['by-details', 'by-camel', 'by-entity']);
  });
});

describe('ReplayPage：三种状态文案', () => {
  it('id 不合法 →「无效的回放链接。」，不发请求', async () => {
    const { wrapper } = await mountPage('/agentteams/replay/not-a-replay-id');
    await flushPromises();
    expect(wrapper.element).toBeInstanceOf(HTMLElement);
    expect(text(wrapper.element)).toBe('无效的回放链接。');
    expect(wrapper.element.className).toBe(
      'mx-auto max-w-3xl p-8 text-sm text-muted-foreground',
    );
    expect(mocks.atFetch).not.toHaveBeenCalled();
    expect(mocks.timeline).not.toHaveBeenCalled();
  });

  it('接口 404 →「回放不存在或已被清理。」', async () => {
    respond({ replay: jsonResponse({ error: 'replay not found' }, 404) });
    const { wrapper } = await mountPage(`/agentteams/replay/${ID}`);
    await settled();
    expect(wrapper.element).toBeInstanceOf(HTMLElement);
    expect(text(wrapper.element)).toBe('回放不存在或已被清理。');
    expect(requested('/api/agentteams/replay')).toEqual([REPLAY_URL]);
    expect(requested('/api/agentteams/audit')).toEqual([]);
    expect(mocks.timeline).not.toHaveBeenCalled();
  });

  it('接口 401（没登录且 BFF 没放开按 id 读）→ 提示登录并通知外壳，不读审计', async () => {
    respond({ replay: jsonResponse({ error: 'unauthorized' }, 401) });
    const { wrapper } = await mountPage(`/agentteams/replay/${ID}`);
    await settled();
    expect(wrapper.element).toBeInstanceOf(HTMLElement);
    expect(text(wrapper.element)).toBe('登录后才能查看该回放。');
    expect(wrapper.emitted('unauthorized')).toHaveLength(1);
    expect(requested('/api/agentteams/audit')).toEqual([]);
    expect(mocks.timeline).not.toHaveBeenCalled();
  });

  it('取到回放包时不发 unauthorized', async () => {
    respond({ replay: jsonResponse(makeBundle({ auditEvents: [audit()] })) });
    const { wrapper } = await mountPage(`/agentteams/replay/${ID}`);
    await settled();
    expect(wrapper.emitted('unauthorized')).toBeUndefined();
  });

  it.each([
    ['请求抛错', () => Promise.reject(new TypeError('fetch failed'))],
    ['响应不是 JSON', () => new Response('<html>', { status: 200 })],
    ['HTTP 500', () => jsonResponse({ error: 'boom' }, 500)],
  ])('%s → 同样按不存在处理', async (_name, replay) => {
    respond({ replay });
    const { wrapper } = await mountPage(`/agentteams/replay/${ID}`);
    await settled();
    expect(text(wrapper.element)).toBe('回放不存在或已被清理。');
  });

  it('取包期间显示加载中（原版没有的客户端状态），取到后换成页面', async () => {
    let release: (_response: Response) => void = () => {};
    respond({
      audit: jsonResponse({ events: [], success: true }),
      replay: () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    });
    const { wrapper } = await mountPage(`/agentteams/replay/${ID}`);
    await flushPromises();
    expect(wrapper.element).toBeInstanceOf(HTMLElement);
    expect(text(wrapper.element)).toBe('正在加载回放…');

    release(jsonResponse(makeBundle()));
    await settled();
    expect(wrapper.find('h1').text()).toBe('会话回放（只读）');
  });
});

describe('ReplayPage：回放包渲染', () => {
  it('头部：标题、房间、导出时间、事件数、两枚徽标', async () => {
    const bundle = makeBundle({ auditEvents: [audit()] });
    respond({ replay: jsonResponse(bundle) });
    const { wrapper } = await mountPage(`/agentteams/replay/${ID}`);
    await settled();

    expect(wrapper.element).toBeInstanceOf(HTMLElement);
    expect(wrapper.element.className).toBe('mx-auto max-w-4xl space-y-6 p-6');
    expect(wrapper.find('header h1').text()).toBe('会话回放（只读）');
    expect(text(wrapper.find('header p').element)).toBe(
      `房间 ${ROOM} · 导出时间 ${new Date(bundle.createdAt).toLocaleString()} · 共 2 个原始事件`,
    );
    expect(wrapper.find('header p span').text()).toBe(ROOM);
    expect(wrapper.find('header p span').classes()).toEqual([
      'font-mono',
      'font-medium',
      'text-foreground',
    ]);
    const badges = wrapper
      .findAll('header span.rounded-full')
      .map((badge) => badge.text());
    expect(badges).toEqual(['已默认 PII 脱敏', '链接即凭据，请勿外传']);
    expect(wrapper.find('main [data-testid="timeline"]').exists()).toBe(true);
  });

  it('多文件事件合并排序后交给时间线；事件数是原始事件数', async () => {
    respond({
      audit: jsonResponse({ events: [], success: true }),
      replay: jsonResponse(
        makeBundle({
          files: {
            'matrix/b.jsonl': [line('$4', 400), line('$2', 200)].join('\n'),

            'matrix/a.jsonl': {
              content: [line('$3', 300), line('$1', 100)].join('\n'),
              path: 'matrix/a.jsonl',
            },
          },
        }),
      ),
    });
    const { wrapper } = await mountPage(`/agentteams/replay/${ID}`);
    await settled();
    expect(lastTimelineProps().events.map((ev) => ev.event_id)).toEqual([
      '$1',
      '$2',
      '$3',
      '$4',
    ]);
    expect(text(wrapper.find('header p').element)).toContain('共 4 个原始事件');
  });

  it('只读：页面本身没有任何输入框、按钮、链接', async () => {
    respond({ replay: jsonResponse(makeBundle({ auditEvents: [audit()] })) });
    const { wrapper } = await mountPage(`/agentteams/replay/${ID}`);
    await settled();
    expect(
      wrapper.findAll('button, a, input, textarea, select, form'),
    ).toHaveLength(0);
  });

  it('?eventId= 作为 highlightEventId 传给时间线；没有时是 null', async () => {
    respond({ replay: jsonResponse(makeBundle({ auditEvents: [audit()] })) });
    const { router } = await mountPage(
      `/agentteams/replay/${ID}?eventId=${encodeURIComponent('$2')}`,
    );
    await settled();
    expect(lastTimelineProps().highlightEventId).toBe('$2');

    await router.push(`/agentteams/replay/${ID}`);
    await flushPromises();
    expect(lastTimelineProps().highlightEventId).toBeNull();
    // 只是查询参数变了，不重新取包。
    expect(requested('/api/agentteams/replay')).toEqual([REPLAY_URL]);
  });

  it('路由换了回放 id → 重新取包', async () => {
    mocks.atFetch.mockImplementation(async (input) =>
      input.includes(OTHER_ID)
        ? jsonResponse(
            makeBundle({
              auditEvents: [audit()],
              replayId: OTHER_ID,
              room: '!ops:agentteams.local',
            }),
          )
        : jsonResponse(makeBundle({ auditEvents: [audit()] })),
    );
    const { router, wrapper } = await mountPage(`/agentteams/replay/${ID}`);
    await settled();
    expect(wrapper.find('header p span').text()).toBe(ROOM);

    await router.push(`/agentteams/replay/${OTHER_ID}`);
    await settled();
    expect(wrapper.find('header p span').text()).toBe('!ops:agentteams.local');
    expect(requested('/api/agentteams/replay')).toEqual([
      REPLAY_URL,
      `/api/agentteams/replay/export?id=${OTHER_ID}`,
    ]);
  });
});

describe('ReplayPage：审计记录', () => {
  it('回放包自带 auditEvents → 原样使用，不请求审计接口', async () => {
    const bundled = [audit({ id: 'bundled-1' }), audit({ id: 'bundled-2' })];
    respond({ replay: jsonResponse(makeBundle({ auditEvents: bundled })) });
    await mountPage(`/agentteams/replay/${ID}`);
    await settled();
    expect(lastTimelineProps().auditEvents).toEqual(bundled);
    expect(requested('/api/agentteams/audit')).toEqual([]);
  });

  it.each([
    ['auditEvents 为空数组', { auditEvents: [] }],
    ['没有 auditEvents 字段', {}],
  ])('%s → 回退读审计接口（limit 500），只留该房间的', async (_name, part) => {
    const events = [
      audit({ details: JSON.stringify({ room_id: ROOM }), id: 'hit-details' }),
      audit({
        details: JSON.stringify({ room_id: '!other:agentteams.local' }),
        id: 'miss-room',
      }),
      audit({ action: 'release.state', entity_name: ROOM, id: 'hit-entity' }),
      audit({ entity_name: 'coder', id: 'miss-entity' }),
    ];
    respond({
      audit: jsonResponse({ events, success: true }),
      replay: jsonResponse(makeBundle(part)),
    });
    await mountPage(`/agentteams/replay/${ID}`);
    await settled();
    await vi.waitFor(() => {
      expect(lastTimelineProps().auditEvents.map((ev) => ev.id)).toEqual([
        'hit-details',
        'hit-entity',
      ]);
    });
    expect(requested('/api/agentteams/audit')).toEqual([AUDIT_URL]);
  });

  it.each([
    ['403', () => jsonResponse({ error: '需要审计权限', success: false }, 403)],
    ['500', () => new Response('boom', { status: 500 })],
    ['请求抛错', () => Promise.reject(new TypeError('fetch failed'))],
  ])('审计接口 %s → 静默，页面照常渲染', async (_name, auditResponse) => {
    respond({ audit: auditResponse, replay: jsonResponse(makeBundle()) });
    const { wrapper } = await mountPage(`/agentteams/replay/${ID}`);
    await settled();
    await vi.waitFor(() => {
      expect(requested('/api/agentteams/audit')).toEqual([AUDIT_URL]);
    });
    await flushPromises();
    expect(wrapper.find('h1').text()).toBe('会话回放（只读）');
    expect(lastTimelineProps().auditEvents).toEqual([]);
    expect(lastTimelineProps().events).toHaveLength(2);
  });

  it('读不到回放包时不去读审计接口', async () => {
    respond({
      audit: jsonResponse({ events: [audit()], success: true }),
      replay: jsonResponse({ error: 'replay not found' }, 404),
    });
    await mountPage(`/agentteams/replay/${ID}`);
    await settled();
    expect(requested('/api/agentteams/audit')).toEqual([]);
  });
});
