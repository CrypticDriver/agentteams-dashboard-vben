import type { MatrixEvent } from '@/lib/matrix-api';
import type { RoomSearchResult } from '@/lib/matrix-search';

import { nextTick, toValue } from 'vue';

import {
  cleanup,
  mountBody,
  typeInto,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import RoomSearchBar from './room-search-bar.vue';

// 搜索条只负责「hook 给什么结果就渲染什么」；上游请求由代理路由与 matrix-search 各自的测试覆盖。
// Vue 版 hook 只在 setup 调一次，收的是 getter / ref；返回值是 vue-query 那样的一组 ref。
const mock = vi.hoisted(() => ({ search: vi.fn() }));
vi.mock('@/hooks/use-matrix', () => ({
  useMatrixRoomSearch: (roomId: unknown, term: unknown, options?: unknown) =>
    mock.search(roomId, term, options),
}));

function messageEvent(
  id: string,
  body: string,
  sender = '@worker:hs.example',
): MatrixEvent {
  return {
    event_id: id,
    sender,
    type: 'm.room.message',
    origin_server_ts: 1_730_000_000_000,
    content: { msgtype: 'm.text', body },
  };
}

function result(over: Partial<RoomSearchResult> = {}): RoomSearchResult {
  return { hits: [], unsupported: false, ...over };
}

async function hookReturn(data: RoomSearchResult | undefined) {
  const { ref } = await import('vue');
  return { data: ref(data), isError: ref(false), isFetching: ref(false) };
}

async function ok(data: RoomSearchResult) {
  mock.search.mockReturnValue(await hookReturn(data));
}

function renderBar(
  props: {
    loadedEvents?: MatrixEvent[];
    onLoadEarlier?: () => Promise<unknown>;
    onReveal?: (_eventId: string) => boolean;
  } = {},
) {
  const onReveal = props.onReveal ?? vi.fn(() => true);
  const onLoadEarlier = props.onLoadEarlier ?? vi.fn(async () => undefined);
  mountBody(RoomSearchBar, {
    roomId: '!room:hs.example',
    loadedEvents: props.loadedEvents ?? [],
    memberMap: { '@worker:hs.example': '小工' },
    onReveal,
    onLoadEarlier,
    onClose: vi.fn(),
  });
  return { onReveal, onLoadEarlier };
}

function searchInput(): HTMLInputElement {
  const matched = document.querySelectorAll<HTMLInputElement>(
    '[aria-label="搜索房间消息内容"]',
  );
  if (matched.length !== 1) {
    throw new Error(`搜索输入框应恰有 1 个，实际 ${matched.length}`);
  }
  return matched[0] as HTMLInputElement;
}

function typeTerm(term: string) {
  typeInto(searchInput(), term);
}

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function allByText(text: RegExp | string): HTMLElement[] {
  return [...document.body.querySelectorAll<HTMLElement>('*')].filter((el) => {
    const own = ownText(el);
    return typeof text === 'string' ? own === text : text.test(own);
  });
}

function getByText(text: RegExp | string): HTMLElement {
  const matched = allByText(text);
  if (matched.length !== 1) {
    throw new Error(`文本 ${String(text)} 应恰有 1 处，实际 ${matched.length}`);
  }
  return matched[0] as HTMLElement;
}

function getMark(): HTMLElement {
  const matched = document.querySelectorAll<HTMLElement>('mark');
  if (matched.length !== 1) {
    throw new Error(`<mark> 应恰有 1 个，实际 ${matched.length}`);
  }
  return matched[0] as HTMLElement;
}

/** testing-library `waitFor` / `findBy*` 的等价物：轮询到不抛为止。 */
async function waitFor<T>(read: () => T, timeout = 1000): Promise<T> {
  const deadline = Date.now() + timeout;
  for (;;) {
    try {
      return read();
    } catch (error_) {
      if (Date.now() > deadline) throw error_;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

function pressKey(el: Element, init: KeyboardEventInit) {
  el.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
  );
}

beforeEach(async () => {
  mock.search.mockReset();
  // 未被打字前没有任何结果，别用到别的用例留下的返回值。
  mock.search.mockReturnValue(await hookReturn(undefined));
});

afterEach(cleanup);

describe('RoomSearchBar（方案 v3 B-1）', () => {
  it('服务端命中：渲染发送者与 <mark> 片段，并给出「第几条/共几条·约总数」', async () => {
    await ok(
      result({
        hits: [{ event: messageEvent('$1', '要先清缓存再发布') }],
        totalHits: 3,
      }),
    );
    renderBar();
    typeTerm('缓存');

    expect(await waitFor(() => getByText('小工'))).toBeTruthy();
    expect(getMark().textContent).toBe('缓存');
    expect(await waitFor(() => getByText('1/1·约3'))).toBeTruthy();
  });

  it('不足两个字符不发起检索，也不说「无命中」', async () => {
    renderBar();
    typeTerm('缓');

    // 原版每次渲染都调 hook，断言的是去抖后那一次的实参；Vue 版只调一次、
    // 传的是 getter，所以改成等去抖到期后把这三个实参求值出来比对。
    expect(mock.search).toHaveBeenCalledTimes(1);
    const [roomId, term, options] = mock.search.mock.calls[0] as [
      () => string,
      { value: string },
      { enabled: () => boolean },
    ];
    await waitFor(() => expect(toValue(term)).toBe('缓'));
    expect(toValue(roomId)).toBe('!room:hs.example');
    expect(Object.keys(options)).toEqual(['enabled']);
    expect(toValue(options.enabled)).toBe(false);
    await nextTick();
    expect(allByText('无命中')).toHaveLength(0);
  });

  it('服务端不支持检索：明写降级原因，并退回已加载消息的本地匹配', async () => {
    await ok(result({ unsupported: true, reason: 'Searching is not enabled' }));
    const { onReveal } = renderBar({
      loadedEvents: [messageEvent('$9', '上周那条讲 cache 的记录')],
    });
    typeTerm('cache');

    const notice = await waitFor(() => getByText(/该服务端不支持内容检索/));
    expect(notice.textContent).toContain('Searching is not enabled');
    expect(notice.textContent).toContain('已退回只搜索已加载的消息');
    const mark = await waitFor(() => getMark());
    expect(mark.textContent).toBe('cache');
    await waitFor(() => expect(onReveal).toHaveBeenCalledWith('$9'));
  });

  it('命中不在已加载窗口时往前翻页去找，翻到上限就停（不打穿上游）', async () => {
    await ok(
      result({ hits: [{ event: messageEvent('$far', '很久以前的缓存讨论') }] }),
    );
    const { onReveal, onLoadEarlier } = renderBar({
      onReveal: vi.fn(() => false),
    });
    typeTerm('缓存');

    await waitFor(() => expect(onLoadEarlier).toHaveBeenCalledTimes(8), 3000);
    // 翻页上限就是这里：先试定位 1 次 + 每页加载后再试 1 次，共 9 次；第 9 页不会去打上游。
    expect(onReveal).toHaveBeenCalledTimes(9);
  });

  it('Enter 跳下一条、Shift+Enter 跳上一条，计数跟着走', async () => {
    await ok(
      result({
        hits: [
          { event: messageEvent('$a', '缓存一') },
          { event: messageEvent('$b', '缓存二') },
        ],
      }),
    );
    const { onReveal } = renderBar();
    typeTerm('缓存');
    await waitFor(() => expect(onReveal).toHaveBeenCalledWith('$a'));

    const input = searchInput();
    pressKey(input, { key: 'Enter' });
    expect(await waitFor(() => getByText('2/2'))).toBeTruthy();
    pressKey(input, { key: 'Enter', shiftKey: true });
    await nextTick();
    expect(getByText('1/2')).toBeTruthy();
    expect(onReveal).toHaveBeenLastCalledWith('$a');
  });

  it('Esc 关掉搜索条', () => {
    const onClose = vi.fn();
    mountBody(RoomSearchBar, {
      roomId: '!room:hs.example',
      loadedEvents: [],
      onReveal: () => true,
      onLoadEarlier: async () => undefined,
      onClose,
    });
    pressKey(searchInput(), { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });
});
