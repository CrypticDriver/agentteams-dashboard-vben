import type { TraceScope } from '@/lib/tracing-types';

import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterAll, afterEach, beforeAll, expect, it, vi } from 'vitest';

import TracingSettingsDialog from './tracing-settings-dialog.vue';

// ── 查询辅助（对应 testing-library 的 screen.* / fireEvent.*）──────────────
const wrappers: VueWrapper[] = [];

function render(scope: TraceScope) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = mount(TracingSettingsDialog, {
    attachTo: document.body,
    props: { scope },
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
  button: 'button:not([role]), [role="button"]',
  checkbox: 'input[type="checkbox"]',
  combobox: '[role="combobox"]',
  option: '[role="option"]',
  switch: '[role="switch"]',
};

/** 可访问名：aria-label → 所在 label 的文本（表单控件）→ 自身文本。 */
function accessibleName(el: Element): string {
  const label = el.getAttribute('aria-label');
  if (label !== null) return label;
  if (el instanceof HTMLInputElement)
    return el.closest('label')?.textContent ?? '';
  return el.textContent ?? '';
}

function queryAllByRole(role: string, name: Matcher): HTMLElement[] {
  return [
    ...document.body.querySelectorAll<HTMLElement>(ROLE_SELECTORS[role] ?? ''),
  ].filter((el) => matches(accessibleName(el), name));
}

function getByRole(role: string, name: Matcher): HTMLElement {
  const found = queryAllByRole(role, name);
  if (found.length !== 1)
    throw new Error(
      `role=${role} name=${String(name)} 匹配到 ${found.length} 个`,
    );
  return found[0]!;
}

function findByRole(role: string, name: Matcher): Promise<HTMLElement> {
  return vi.waitFor(() => getByRole(role, name));
}

function queryByLabelText(label: string): HTMLInputElement | null {
  return document.body.querySelector<HTMLInputElement>(
    `[aria-label="${label}"]`,
  );
}

function getByLabelText(label: string): HTMLInputElement {
  const el = queryByLabelText(label);
  if (!el) throw new Error(`找不到：label ${label}`);
  return el;
}

function findByLabelText(label: string): Promise<HTMLInputElement> {
  return vi.waitFor(() => getByLabelText(label));
}

/** 元素自身文本节点的拼接（testing-library getNodeText 同口径）。 */
function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((n) => n.nodeType === Node.TEXT_NODE)
    .map((n) => n.textContent ?? '')
    .join('');
}

function findByText(matcher: Matcher): Promise<Element> {
  return vi.waitFor(() => {
    const found = [...document.body.querySelectorAll('*')].filter((el) =>
      matches(ownText(el), matcher),
    );
    if (found.length !== 1)
      throw new Error(`文本 ${String(matcher)} 匹配到 ${found.length} 个`);
    return found[0]!;
  });
}

/** 原版 fireEvent 自带同步刷新；这里派发后等一轮渲染。 */
async function click(el: Element) {
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  );
  await nextTick();
}

async function change(el: HTMLInputElement, value: string) {
  el.value = value;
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

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});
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
afterAll(() => {
  if (scrollDescriptor)
    Object.defineProperty(
      HTMLElement.prototype,
      'scrollIntoView',
      scrollDescriptor,
    );
  else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
});

it('saves late configuration, clears the secret field and applies only the selected Worker revision', async () => {
  const initial = {
    backend: 'langfuse',
    agentloop: { region: '', workspace: '', project: '', logstore: '' },
    enabled: false,
    captureContent: true,
    mode: 'collector',
    langfuseUrl: '',
    publicUrl: '',
    projectId: '',
    publicKey: '',
    secretKeyConfigured: false,
    collectorHeadersConfigured: false,
    collectorEndpoint: '',
    revision: 'environment',
  };
  const fetcher = vi
    .fn()
    .mockImplementation((_url: string, options: RequestInit) => {
      const body = options.body ? JSON.parse(String(options.body)) : null;
      if (options.method === 'GET')
        return Promise.resolve(Response.json(initial));
      if (options.method === 'PUT')
        return Promise.resolve(
          Response.json({
            ...initial,
            ...body,
            secretKey: undefined,
            secretKeyConfigured: true,
            revision: 'saved-one',
          }),
        );
      return Promise.resolve(
        Response.json({
          results: [
            { name: 'qwen', success: true, message: '配置已下发，等待重建' },
          ],
        }),
      );
    });
  vi.stubGlobal('fetch', fetcher);
  const view = render({
    teams: [],
    workers: [
      { name: 'qwen', team: '', runtime: 'qwenpaw' },
      { name: 'hermes', team: '', runtime: 'hermes' },
    ],
  });
  await click(getByRole('button', '可观测配置'));
  await findByLabelText('Langfuse 服务端地址');
  await click(getByRole('switch', '启用 Worker Tracing'));
  await change(getByLabelText('Langfuse 服务端地址'), 'http://langfuse.local');
  await change(getByLabelText('Public Key'), 'pk-project');
  await change(getByLabelText('Secret Key'), 'private-project-secret');
  await change(
    getByLabelText('Collector OTLP/HTTP 地址'),
    'http://collector:4318',
  );
  await click(getByRole('button', '保存配置'));
  await findByText('配置已保存');
  expect(getByLabelText('Secret Key').value).toBe('');
  expect(getByLabelText('Secret Key').getAttribute('placeholder')).toBe(
    '已配置，留空保留',
  );
  await click(getByRole('checkbox', 'qwen'));
  await click(getByRole('button', '应用到所选 Worker（重建生效）'));
  await vi.waitFor(() =>
    expect(
      fetcher.mock.calls.some(
        ([, options]) =>
          options.method === 'POST' &&
          JSON.stringify(JSON.parse(String(options.body))) ===
            JSON.stringify({
              action: 'apply',
              workers: ['qwen'],
              revision: 'saved-one',
            }),
      ),
    ).toBe(true),
  );
  expect(await findByText('qwen：配置已下发，等待重建')).toBeTruthy();
  view.unmount();
  view.client.clear();
});

it('switches to AgentLoop resource configuration without asking for cloud keys in the browser', async () => {
  const initial = {
    backend: 'langfuse',
    agentloop: { region: '', workspace: '', project: '', logstore: '' },
    enabled: false,
    captureContent: true,
    mode: 'collector',
    langfuseUrl: '',
    publicUrl: '',
    projectId: '',
    publicKey: '',
    secretKeyConfigured: false,
    collectorHeadersConfigured: false,
    collectorEndpoint: '',
    revision: 'environment',
  };
  const fetcher = vi.fn().mockImplementation((_url, options) =>
    Promise.resolve(
      Response.json(
        options.method === 'GET'
          ? initial
          : {
              ...initial,
              ...JSON.parse(options.body),
              revision: 'agentloop-saved',
            },
      ),
    ),
  );
  vi.stubGlobal('fetch', fetcher);
  const view = render({ teams: [], workers: [] });
  await click(getByRole('button', '可观测配置'));
  await findByLabelText('查询后端');
  await pressEnter(getByRole('combobox', '查询后端'));
  await click(await findByRole('option', '阿里云 AgentLoop'));
  expect(queryByLabelText('Secret Key')).toBeNull();
  for (const [label, value] of [
    ['地域', 'cn-hangzhou'],
    ['CMS Workspace', 'workspace-a'],
    ['Trace SLS Project', 'trace-project'],
    ['Trace Logstore', 'trace-store'],
  ] as const) {
    await change(getByLabelText(label), value);
  }
  await click(getByRole('button', '保存配置'));
  await findByText('配置已保存');
  const body = JSON.parse(
    fetcher.mock.calls.find(([, options]) => options.method === 'PUT')![1].body,
  );
  expect(body).toMatchObject({
    backend: 'agentloop',
    agentloop: {
      region: 'cn-hangzhou',
      workspace: 'workspace-a',
      project: 'trace-project',
      logstore: 'trace-store',
    },
  });
  expect(JSON.stringify(body)).not.toContain('accessKey');
  view.unmount();
  view.client.clear();
});
