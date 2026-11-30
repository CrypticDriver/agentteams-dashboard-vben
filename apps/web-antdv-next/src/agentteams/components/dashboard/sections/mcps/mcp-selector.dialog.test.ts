import type { McpServerConfig } from '@/lib/agentteams-api';

import type { Component } from 'vue';

import type { SelectedMcpServer } from './mcp-selector';

import { mount } from '@vue/test-utils';
import { ref } from 'vue';

import {
  cleanup,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, expect, it, vi } from 'vitest';

import McpSelector from './mcp-selector.vue';

// 真实 Dialog + 真实 useMcpServers（只把 fetch 换成假服务端）。
// 原版用例把 Dialog 换成直通，handleOpen 的预选逻辑从未执行；这里补上。

const GITHUB: McpServerConfig = {
  name: 'github',
  url: 'https://gateway/mcp-servers/github/mcp',
  transport: 'streaminghttp',
  headers: { Authorization: 'upstream-secret' },
  description: 'GitHub',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-02T00:00:00Z',
};
const FILES: McpServerConfig = {
  name: 'files',
  url: 'https://gateway/mcp-servers/FileSystem/sse',
  transport: 'sse',
};

const wrappers: Array<{ unmount: () => void }> = [];

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
});

async function render(
  servers: McpServerConfig[],
  initial: SelectedMcpServer[] = [],
  defaultSelectedNames?: string[],
) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({ servers })),
  );
  const value = ref(initial);
  const changes: SelectedMcpServer[][] = [];
  const host: Component = {
    components: { McpSelector },
    setup: () => ({
      defaultSelectedNames,
      onChange(next: SelectedMcpServer[]) {
        changes.push(next);
        value.value = next;
      },
      value,
    }),
    template: `<McpSelector :value="value" :default-selected-names="defaultSelectedNames" @update:value="onChange" />`,
  };
  wrappers.push(
    mount(host, {
      attachTo: document.body,
      global: {
        plugins: [
          [
            VueQueryPlugin,
            {
              queryClient: new QueryClient({
                defaultOptions: { queries: { retry: false } },
              }),
            },
          ],
        ],
      },
    }),
  );
  await settle(30);
  return { changes, value };
}

function clean(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

function button(name: RegExp | string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find((el) =>
    typeof name === 'string' ? clean(el) === name : name.test(clean(el)),
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function dialog(): HTMLElement {
  return must('[role="dialog"]');
}

function candidates(): HTMLButtonElement[] {
  return [...dialog().querySelectorAll<HTMLButtonElement>('button.rounded-lg')];
}

function candidate(name: string): HTMLButtonElement {
  const found = candidates().find(
    (el) => el.querySelector('span.font-medium')?.textContent === name,
  );
  if (!found) throw new Error(`找不到候选：${name}`);
  return found;
}

async function openPicker(): Promise<void> {
  userClick(must('button[aria-haspopup="dialog"]'));
  await settle();
}

it('未选择时显示占位与触发按钮文案；点开后列出已登记地址', async () => {
  await render([GITHUB, FILES]);
  expect(clean(must('span.text-sm.text-muted-foreground'))).toBe(
    '暂未选择 MCP 服务器',
  );
  expect(clean(must('button[aria-haspopup="dialog"]'))).toBe(
    '选择 MCP 服务器...',
  );
  expect(query('[role="dialog"]')).toBeNull();

  await openPicker();
  expect(clean(must('[role="dialog"] h2'))).toBe('选择 MCP 服务器');
  expect(
    candidates().map((el) => [
      el.querySelector('span.font-medium')?.textContent,
      el.querySelector('[data-slot="badge"]')?.textContent,
      el.querySelector('p')?.textContent?.trim(),
      el.querySelector('p')?.getAttribute('title'),
    ]),
  ).toEqual([
    ['github', 'streaminghttp', GITHUB.url, GITHUB.url],
    ['files', 'sse', FILES.url, FILES.url],
  ]);
  expect(
    candidate('github').querySelector('div[title]')?.getAttribute('title'),
  ).toBe('仅表示已登记地址；可用性与授权需在 Worker 编辑页验证');
  expect(dialog().textContent).not.toMatch(/已选择 \(/);
  expect(button('确定 (0 个)')).toBeTruthy();
  expect(dialog().textContent).not.toMatch(/upstream-secret/);
});

it('勾选 → 确定：回传投影后的三字段（streaminghttp→http、sse 原样），弹窗关闭，已选项变成 chip 并移出候选', async () => {
  const { changes } = await render([GITHUB, FILES]);
  await openPicker();

  candidate('github').click();
  await settle(0);
  expect(candidate('github').className).toContain(
    'bg-primary/5 border border-primary/20',
  );
  expect(
    candidate('github').querySelector('svg path[d^="M2.5 6"]'),
  ).toBeTruthy();
  expect(candidate('files').className).toContain('hover:bg-accent');
  expect(clean(must('[role="dialog"] .border-t > span'))).toBe('已选择 (1):');

  candidate('files').click();
  await settle(0);
  expect(clean(must('[role="dialog"] .border-t > span'))).toBe('已选择 (2):');
  // 再点一次取消勾选
  candidate('files').click();
  await settle(0);
  candidate('files').click();
  await settle(0);

  button('确定 (2 个)').click();
  await settle();
  expect(changes).toEqual([
    [
      { name: 'github', url: GITHUB.url, transport: 'http' },
      { name: 'files', url: FILES.url, transport: 'sse' },
    ],
  ]);
  expect(query('[role="dialog"]')).toBeNull();
  expect(clean(must('button[aria-haspopup="dialog"]'))).toBe(
    '2 个 MCP 服务器已选择...',
  );
  expect(queryAll('[data-slot="badge"]').map((el) => clean(el))).toEqual([
    'github',
    'files',
  ]);
  expect(document.body.textContent).not.toMatch(/暂未选择 MCP 服务器/);

  // 已选项被排除出候选；草稿以当前 value 为起点
  await openPicker();
  expect(candidates()).toEqual([]);
  expect(clean(must('[role="dialog"] p.text-center'))).toBe(
    '暂无已登记的 MCP 地址，请先到资产中心 → 工具登记',
  );
  expect(button('确定 (2 个)')).toBeTruthy();
});

it('chip 上的移除按钮：回传去掉该项后的 value', async () => {
  const { changes } = await render(
    [GITHUB, FILES],
    [
      { name: 'github', url: GITHUB.url, transport: 'http' },
      { name: 'files', url: FILES.url, transport: 'sse' },
    ],
  );
  const remove = must<HTMLButtonElement>(
    '[data-slot="badge"] button.rounded-full',
  );
  expect(remove.type).toBe('button');
  remove.click();
  await settle(0);
  expect(changes).toEqual([
    [{ name: 'files', url: FILES.url, transport: 'sse' }],
  ]);
  expect(queryAll('[data-slot="badge"]').map((el) => clean(el))).toEqual([
    'files',
  ]);
});

it('取消 / 关闭不回传；再次打开时草稿与搜索词被重置', async () => {
  const { changes } = await render([GITHUB, FILES]);
  await openPicker();
  candidate('github').click();
  typeInto(
    must<HTMLInputElement>(
      '[role="dialog"] input[placeholder="搜索 MCP 服务器..."]',
    ),
    'git',
  );
  await settle(0);
  expect(button('确定 (1 个)')).toBeTruthy();

  button('取消').click();
  await settle();
  expect(query('[role="dialog"]')).toBeNull();
  expect(changes).toEqual([]);

  await openPicker();
  expect(button('确定 (0 个)')).toBeTruthy();
  expect(
    must<HTMLInputElement>(
      '[role="dialog"] input[placeholder="搜索 MCP 服务器..."]',
    ).value,
  ).toBe('');
  expect(candidates().length).toBe(2);
});

it('搜索：按名称或 URL 不区分大小写过滤；无匹配与空目录是两句不同的文案', async () => {
  await render([GITHUB, FILES]);
  await openPicker();
  const search = must<HTMLInputElement>(
    '[role="dialog"] input[placeholder="搜索 MCP 服务器..."]',
  );

  typeInto(search, 'GITH');
  await settle(0);
  expect(
    candidates().map((el) => el.querySelector('span.font-medium')?.textContent),
  ).toEqual(['github']);

  typeInto(search, 'filesystem');
  await settle(0);
  expect(
    candidates().map((el) => el.querySelector('span.font-medium')?.textContent),
  ).toEqual(['files']);

  typeInto(search, 'nope');
  await settle(0);
  expect(candidates()).toEqual([]);
  expect(clean(must('[role="dialog"] p.text-center'))).toBe(
    '没有匹配的 MCP 服务器',
  );
});

it('目录为空：提示先去登记', async () => {
  await render([]);
  await openPicker();
  expect(clean(must('[role="dialog"] p.text-center'))).toBe(
    '暂无已登记的 MCP 地址，请先到资产中心 → 工具登记',
  );
});

it('B7 21.1（真实 Dialog）：value 为空时打开即预选 defaultSelectedNames；未知名字忽略', async () => {
  const { changes } = await render([GITHUB, FILES], [], ['github', 'ghost']);
  await openPicker();
  expect(button('确定 (1 个)')).toBeTruthy();
  expect(candidate('github').className).toContain('bg-primary/5');
  expect(candidate('files').className).toContain('hover:bg-accent');
  expect(clean(must('[role="dialog"] .border-t > span'))).toBe('已选择 (1):');

  // 原版行为（保留，未修）：预选项是目录里的原始对象，未经 handleToggle 的三字段
  // 投影，直接确定时回传的是带 headers / 时间戳、transport 仍为 streaminghttp 的整条登记。
  button('确定 (1 个)').click();
  await settle();
  expect(changes).toEqual([[GITHUB]]);
});

it('B7 21.1（真实 Dialog）：预选项取消后重新勾选，回传的才是投影后的三字段', async () => {
  const { changes } = await render([GITHUB], [], ['github']);
  await openPicker();
  candidate('github').click();
  await settle(0);
  expect(button('确定 (0 个)')).toBeTruthy();
  candidate('github').click();
  await settle(0);
  button('确定 (1 个)').click();
  await settle();
  expect(changes).toEqual([
    [{ name: 'github', url: GITHUB.url, transport: 'http' }],
  ]);
});

it('B7 21.1（真实 Dialog）：value 非空时不叠加默认项', async () => {
  const selected = [{ name: 'files', url: FILES.url, transport: 'sse' }];
  const { changes } = await render([GITHUB, FILES], selected, ['github']);
  await openPicker();
  expect(button('确定 (1 个)')).toBeTruthy();
  expect(candidate('github').className).toContain('hover:bg-accent');
  button('确定 (1 个)').click();
  await settle();
  expect(changes).toEqual([selected]);
});
