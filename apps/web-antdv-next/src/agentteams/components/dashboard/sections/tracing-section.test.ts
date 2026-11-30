import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import TracingSection from './tracing-section.vue';

// The first case drives two Radix comboboxes + a trace detail fetch; under
// full-suite parallel load it periodically exceeds the default 5s budget
// (passes in isolation). Widen only this file's budget — assertions and
// waitFor intervals are unchanged.
vi.setConfig({ testTimeout: 15_000 });

// ── 查询辅助（对应 testing-library 的 screen.* / fireEvent.*）──────────────
const wrappers: VueWrapper[] = [];

function render() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = mount(TracingSection, {
    attachTo: document.body,
    global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
  });
  wrappers.push(wrapper);
  return {
    client,
    unmount() {
      wrappers.splice(wrappers.indexOf(wrapper), 1);
      wrapper.unmount();
    },
  };
}

type Matcher = RegExp | string;

function normalize(text: string): string {
  return text.replaceAll(/\s+/g, ' ').trim();
}

function matches(text: string, matcher: Matcher): boolean {
  const normalized = normalize(text);
  return typeof matcher === 'string'
    ? normalized === matcher
    : matcher.test(normalized);
}

const ROLE_SELECTORS: Record<string, string> = {
  alert: '[role="alert"]',
  button: 'button:not([role]), [role="button"]',
  combobox: '[role="combobox"]',
  heading: 'h1, h2, h3, h4, h5, h6',
  link: 'a[href]',
  option: '[role="option"]',
  textbox: 'input:not([type]), input[type="text"]',
};

/** 可访问名：aria-label → 自身文本。 */
function accessibleName(el: Element): string {
  return el.getAttribute('aria-label') ?? el.textContent ?? '';
}

function queryAllByRole(role: string, name?: Matcher): HTMLElement[] {
  return [
    ...document.body.querySelectorAll<HTMLElement>(ROLE_SELECTORS[role] ?? ''),
  ].filter((el) => name === undefined || matches(accessibleName(el), name));
}

function getByRole(role: string, name?: Matcher): HTMLElement {
  const found = queryAllByRole(role, name);
  if (found.length !== 1)
    throw new Error(
      `role=${role} name=${String(name)} 匹配到 ${found.length} 个`,
    );
  return found[0]!;
}

function queryByRole(role: string, name?: Matcher): HTMLElement | null {
  const found = queryAllByRole(role, name);
  if (found.length > 1)
    throw new Error(
      `role=${role} name=${String(name)} 匹配到 ${found.length} 个`,
    );
  return found[0] ?? null;
}

function findByRole(role: string, name?: Matcher): Promise<HTMLElement> {
  return vi.waitFor(() => getByRole(role, name));
}

function getByLabelText(label: string): HTMLElement {
  const el = document.body.querySelector<HTMLElement>(
    `[aria-label="${label}"]`,
  );
  if (!el) throw new Error(`找不到：label ${label}`);
  return el;
}

/** 元素自身文本节点的拼接（testing-library getNodeText 同口径）。 */
function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent ?? '')
    .join('');
}

function queryAllByText(
  matcher: Matcher,
  root: Element = document.body,
): Element[] {
  return [...root.querySelectorAll('*')].filter((el) =>
    matches(ownText(el), matcher),
  );
}

function getByText(matcher: Matcher, root: Element = document.body): Element {
  const found = queryAllByText(matcher, root);
  if (found.length !== 1)
    throw new Error(`文本 ${String(matcher)} 匹配到 ${found.length} 个`);
  return found[0]!;
}

function queryByText(matcher: Matcher): Element | null {
  const found = queryAllByText(matcher);
  if (found.length > 1)
    throw new Error(`文本 ${String(matcher)} 匹配到 ${found.length} 个`);
  return found[0] ?? null;
}

function findByText(matcher: Matcher): Promise<Element> {
  return vi.waitFor(() => getByText(matcher));
}

/** 原版 fireEvent 自带同步刷新；这里派发后等一轮渲染。 */
async function click(el: Element) {
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  );
  await nextTick();
}

async function change(el: HTMLElement, value: string) {
  (el as HTMLInputElement).value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  await nextTick();
}

/**
 * 原版 `fireEvent.keyDown(combobox, { key: 'Enter' })`。本项目的 Select 封装靠浏览器
 * 把 Enter 合成为 click 来展开，jsdom 不做这一步，所以补派发一次 click。
 */
async function pressEnter(el: Element) {
  el.dispatchEvent(
    new KeyboardEvent('keydown', {
      bubbles: true,
      cancelable: true,
      key: 'Enter',
    }),
  );
  await click(el);
}

// jsdom has no layout scrolling; Radix uses this when focusing menu options.
const scrollDescriptor = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'scrollIntoView',
);
beforeAll(() =>
  Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', {
    configurable: true,
    value: vi.fn(),
  }),
);
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});
afterAll(() => {
  if (scrollDescriptor)
    Object.defineProperty(
      HTMLElement.prototype,
      'scrollIntoView',
      scrollDescriptor,
    );
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});

it.each([
  { admin: true, configured: false },
  { admin: false, configured: false },
  { admin: true, configured: true },
])(
  'guides inactive tracing according to configuration and permissions ($configured, $admin)',
  async ({ admin, configured }) => {
    const fetcher = vi.fn().mockResolvedValue(
      Response.json({
        teams: [],
        workers: [],
        canConfigure: admin,
        tracingConfigured: configured,
        tracingEnabled: false,
      }),
    );
    vi.stubGlobal('fetch', fetcher);
    const view = render();
    await findByRole(
      'heading',
      configured ? 'Tracing 未启用' : 'Tracing 未配置',
    );
    expect(fetcher).toHaveBeenCalledOnce();
    expect(queryByText(/暂无 Trace/)).toBeNull();
    if (admin)
      // oxlint-disable-next-line vitest/no-conditional-expect -- 原版写法：it.each 按 admin 分支断言
      expect(
        getByRole('button', configured ? '启用 Tracing' : '配置 Tracing'),
      ).toBeTruthy();
    else {
      // oxlint-disable-next-line vitest/no-conditional-expect -- 原版写法：it.each 按 admin 分支断言
      expect(queryByRole('button', '配置 Tracing')).toBeNull();
      // oxlint-disable-next-line vitest/no-conditional-expect -- 原版写法：it.each 按 admin 分支断言
      expect(getByText('请联系管理员完成配置。')).toBeTruthy();
    }
    view.unmount();
    view.client.clear();
  },
);

function traceResponse(url: string, data: unknown) {
  return Response.json(
    url.includes('options=resources')
      ? {
          teams: [
            { name: 'a', label: 'Team A' },
            { name: 'b', label: 'Team B' },
          ],
          workers: [
            { name: 'hermes-demo', team: 'a', runtime: 'hermes' },
            { name: 'qwen-demo', team: 'b', runtime: 'qwenpaw' },
          ],
        }
      : data,
  );
}

it('keeps ID filters behind an accessible disclosure and still submits them', async () => {
  const fetcher = vi.fn().mockImplementation((url: string) =>
    Promise.resolve(
      traceResponse(url, {
        data: [],
        meta: { page: 1, totalPages: 1, totalItems: 0 },
      }),
    ),
  );
  vi.stubGlobal('fetch', fetcher);
  const view = render();
  const advanced = await findByRole('button', '高级筛选');
  expect(advanced.getAttribute('aria-expanded')).toBe('false');
  expect(queryByRole('textbox', 'Session ID')).toBeNull();
  await click(advanced);
  await change(getByRole('textbox', 'Session ID'), 'worker:session');
  await click(getByRole('button', '查询'));
  await vi.waitFor(() =>
    expect(
      fetcher.mock.calls.some(([url]) =>
        url.includes('session=worker%3Asession'),
      ),
    ).toBe(true),
  );
  view.unmount();
  view.client.clear();
});

it('queries server filters, opens a trace, and shows the selected span content', async () => {
  const id = 'a'.repeat(32);
  const trace = {
    id,
    name: 'hermes / worker.turn',
    timestamp: '2026-11-06T00:00:00Z',
    userId: 'hermes-demo',
    tags: ['agentteams', 'hermes', 'fixture'],
    metadata: {},
    totalCost: 0,
  };
  const fetcher = vi.fn().mockImplementation((url: string) =>
    Promise.resolve(
      traceResponse(
        url,
        url.includes(`/${id}`)
          ? {
              ...trace,
              langfuseUrl: `http://localhost:13100/project/at-workers/traces/${id}`,
              observations: [
                {
                  id: 'span',
                  parentObservationId: null,
                  name: 'openai.chat',
                  type: 'GENERATION',
                  level: 'DEFAULT',
                  startTime: trace.timestamp,
                  endTime: '2026-11-06T00:00:00.500Z',
                  input: { prompt: 'test prompt' },
                  output: { text: 'test response' },
                  usage: { total: 66 },
                  calculatedTotalCost: 0,
                  costDetails: {},
                },
              ],
            }
          : { data: [trace], meta: { page: 1, totalPages: 1, totalItems: 1 } },
      ),
    ),
  );
  vi.stubGlobal('fetch', fetcher);
  const view = render();
  await findByRole('button', /hermes \/ worker.turn/);
  await pressEnter(getByRole('combobox', '运行时'));
  await click(await findByRole('option', 'openclaw'));
  await pressEnter(getByRole('combobox', 'Agent'));
  await click(await findByRole('option', 'hermes-demo'));
  expect(getByRole('combobox', '运行时').textContent).toBe('hermes');
  expect((getByRole('combobox', '运行时') as HTMLButtonElement).disabled).toBe(
    true,
  );
  await click(getByRole('button', '查询'));
  await vi.waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([url]) =>
          url.includes('runtime=hermes') && url.includes('worker=hermes-demo'),
      ),
    ).toBe(true),
  );
  await click(await findByRole('button', /hermes \/ worker.turn/));
  await click(await findByRole('button', /openai.chat/));
  expect(getByText(/test prompt/)).toBeTruthy();
  expect(getByText(/test response/)).toBeTruthy();
  expect(getByText('66')).toBeTruthy();
  expect(getByText('500 ms', getByLabelText('Trace 概览'))).toBeTruthy();
  expect(getByText('未计价')).toBeTruthy();
  expect(getByRole('link', /Langfuse/).getAttribute('href')).toContain(id);
  await pressEnter(getByRole('combobox', '团队'));
  await click(await findByRole('option', 'Team B (b)'));
  expect(getByRole('combobox', 'Agent').textContent).toBe('全部 Agent');
  expect(getByRole('combobox', '运行时').textContent).toBe('全部运行时');
  expect((getByRole('combobox', '运行时') as HTMLButtonElement).disabled).toBe(
    false,
  );
  await pressEnter(getByRole('combobox', 'Agent'));
  // 弹层内容由 antd Dropdown 异步挂载，先等它出现再做"不存在"断言。
  await findByRole('option', 'qwen-demo');
  expect(queryByRole('option', 'hermes-demo')).toBeNull();
  expect(getByRole('option', 'qwen-demo')).toBeTruthy();
  await click(getByRole('option', 'qwen-demo'));
  expect(getByRole('combobox', '运行时').textContent).toBe('qwenpaw');
  await pressEnter(getByRole('combobox', 'Agent'));
  await click(await findByRole('option', '全部 Agent'));
  expect(getByRole('combobox', '运行时').textContent).toBe('全部运行时');
  expect((getByRole('combobox', '运行时') as HTMLButtonElement).disabled).toBe(
    false,
  );
  await click(getByRole('button', '查询'));
  await vi.waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([url]) => url.includes('team=b') && url.includes('worker=&'),
      ),
    ).toBe(true),
  );
  view.unmount();
  view.client.clear();
});

it('shows token totals, input share, model shares and opens the largest call', async () => {
  const id = 'c'.repeat(32);
  const trace = {
    id,
    name: 'token-breakdown',
    timestamp: '2026-11-06T00:00:00Z',
    tags: [],
    metadata: {},
  };
  const observation = (spanId: string, start: number, end: number) => ({
    id: spanId,
    parentObservationId: 'root',
    name: spanId,
    type: 'GENERATION',
    level: 'DEFAULT',
    startTime: new Date(start).toISOString(),
    endTime: new Date(end).toISOString(),
  });
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation((url: string) =>
      Promise.resolve(
        traceResponse(
          url,
          url.includes(`/${id}`)
            ? {
                ...trace,
                observations: [
                  {
                    ...observation('root', 0, 2000),
                    parentObservationId: null,
                    type: 'AGENT',
                  },
                  {
                    ...observation('first', 100, 1500),
                    model: 'model-a',
                    usage: { input: 70, output: 30 },
                  },
                  {
                    ...observation('second', 200, 1800),
                    model: 'model-b',
                    usageDetails: { input: 110, output: 40, total: 150 },
                    input: 'largest prompt',
                    output: 'largest result',
                  },
                  { ...observation('matrix.send', 2000, 2400), type: 'SPAN' },
                ],
              }
            : {
                data: [trace],
                meta: { page: 1, totalPages: 1, totalItems: 1 },
              },
        ),
      ),
    ),
  );
  const view = render();
  await click(await findByRole('button', /token-breakdown/));
  await click(await findByText('Token 消耗分布'));
  const overview = getByLabelText('Trace 概览');
  expect(getByText('250', overview)).toBeTruthy();
  expect(getByText('2.40 s', overview)).toBeTruthy();
  expect(getByText(/输入占 72.0%/)).toBeTruthy();
  const largest = getByRole('button', '定位第 2 次模型调用');
  expect(largest.textContent).toContain('150 Token · 60.0%');
  await click(largest);
  expect(getByText(/largest prompt/)).toBeTruthy();
  expect(getByText(/largest result/)).toBeTruthy();
  view.unmount();
  view.client.clear();
});

it('exports every page and trace in a session, independently of the visible page', async () => {
  const first = 'a'.repeat(32);
  const second = 'b'.repeat(32);
  const summary = (id: string) => ({
    id,
    name: id,
    sessionId: 'worker-session',
    timestamp: '2026-11-06T00:00:00Z',
    tags: [],
    metadata: {},
  });
  const fetcher = vi.fn().mockImplementation((url: string) => {
    if (url.includes('options=resources'))
      return Promise.resolve(traceResponse(url, null));
    if (url.includes(`/${first}`) || url.includes(`/${second}`)) {
      return Promise.resolve(
        Response.json({
          ...summary(url.includes(first) ? first : second),
          observations: [],
        }),
      );
    }
    return Promise.resolve(
      Response.json({
        data: [summary(url.includes('page=2') ? second : first)],
        meta: {
          page: url.includes('page=2') ? 2 : 1,
          totalPages: 2,
          totalItems: 2,
        },
      }),
    );
  });
  vi.stubGlobal('fetch', fetcher);
  const create = vi.fn().mockReturnValue('blob:session-export');
  vi.stubGlobal(
    'URL',
    class extends URL {
      static override createObjectURL = create;
      static override revokeObjectURL = vi.fn();
    },
  );
  const anchorClick = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {});
  const view = render();
  await click(await findByRole('button', new RegExp(first)));
  await click(await findByRole('button', '导出会话 JSON'));
  await vi.waitFor(() => expect(create).toHaveBeenCalledOnce());
  expect(
    fetcher.mock.calls.some(
      ([url]) =>
        url.includes('session=worker-session') && url.includes('page=2'),
    ),
  ).toBe(true);
  expect(fetcher.mock.calls.some(([url]) => url.includes(`/${second}`))).toBe(
    true,
  );
  expect(anchorClick).toHaveBeenCalledOnce();
  anchorClick.mockRestore();
  view.unmount();
  view.client.clear();
});

it('does not query traces when the account resource scope cannot be resolved', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValue(
      Response.json({ error: '无法确认资源范围' }, { status: 503 }),
    );
  vi.stubGlobal('fetch', fetcher);
  const view = render();
  expect(await findByRole('alert')).toHaveProperty(
    'textContent',
    '无法确认资源范围',
  );
  expect(fetcher).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[0]![0]).toContain('options=resources');
  view.unmount();
  view.client.clear();
});
