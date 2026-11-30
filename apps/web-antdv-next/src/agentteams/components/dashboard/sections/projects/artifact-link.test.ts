import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { cleanup, query, queryAll } from '@/components/ui/_shared/test-helpers';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ArtifactLink from './artifact-link.vue';

// 图片坐标锚点（E-1）的端到端接线：产物芯片 → 预览对话框 → 点击图片任意位置
// → 坐标锚点传给评论面板。jsdom 没有布局，getBoundingClientRect 必须自己桩，
// 否则宽高为 0 会被当成无效点击直接丢弃。

vi.mock('@/lib/matrix-store', async () => {
  const { computed } = await import('vue');
  return {
    useMatrixStore: (selector: (_s: { userId: string }) => unknown) =>
      computed(() => selector({ userId: '@me:server' })),
  };
});

vi.mock('@/lib/matrix-write', () => ({
  matrixProxyFetch: vi.fn(async () =>
    Response.json(
      { chunk: [] },
      { status: 200, headers: { 'content-type': 'application/json' } },
    ),
  ),
}));

vi.mock('@/core/toast', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}));

const wrappers: VueWrapper[] = [];

function renderWithClient(props: Record<string, unknown>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchInterval: false } },
  });
  const wrapper = mount(ArtifactLink, {
    attachTo: document.body,
    props,
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  return wrapper;
}

/** 等价于 `screen.queryAllByText`：按元素自身的文本节点匹配。 */
function byText(matcher: RegExp | string): HTMLElement[] {
  return queryAll('body *').filter((el) => {
    const own = [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join('')
      .replaceAll(/\s+/g, ' ')
      .trim();
    if (!own) return false;
    return typeof matcher === 'string' ? own === matcher : matcher.test(own);
  });
}

/** 等价于 `screen.getByText`：必须恰好命中一个。 */
function getByText(matcher: RegExp | string): HTMLElement {
  const found = byText(matcher);
  if (found.length !== 1) {
    throw new Error(
      `文本 ${String(matcher)} 期望 1 处，实际 ${found.length} 处`,
    );
  }
  return found[0] as HTMLElement;
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
});

describe('artifactLink 图片坐标锚点（E-1）', () => {
  it('点击图片后按相对坐标锚定，并把锚点传给评论面板', async () => {
    vi.stubGlobal(
      'fetch',
      // jsdom Blob 没有 stream()；Response(Blob) 会抛 object.stream is not a function。
      // 图片预览只读 content-type，字符串 body 即可。
      vi.fn(
        async () =>
          new Response('png-bytes', {
            status: 200,
            headers: { 'content-type': 'image/png' },
          }),
      ),
    );

    renderWithClient({
      href: '/artifacts/shot.png',
      label: 'shot.png',
      roomId: '!r:server',
    });

    getByText('shot.png').click();
    await nextTick();

    const img = await vi.waitFor(() => {
      const el = query<HTMLImageElement>('img[alt="shot.png"]');
      if (!el) throw new Error('图片还没渲染');
      return el;
    });
    img.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        width: 200,
        height: 100,
        right: 200,
        bottom: 100,
        x: 0,
        y: 0,
      }) as DOMRect;

    // 点击 (100, 50) → 相对坐标 (50%, 50%)
    img.dispatchEvent(
      new MouseEvent('click', {
        bubbles: true,
        cancelable: true,
        clientX: 100,
        clientY: 50,
      }),
    );

    await vi.waitFor(() => {
      expect(getByText(/已锚定 \(50%, 50%\)/)).toBeTruthy();
    });
    // 面板输入框的占位符跟随锚点，说明评论会挂到该坐标上
    expect(query('[placeholder="评论 (50%, 50%)…"]')).not.toBeNull();
  });
});
