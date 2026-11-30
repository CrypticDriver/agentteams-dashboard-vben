import type { SelectedMcpServer } from './mcp-selector';

import {
  cleanup,
  mountHost,
  must,
  queryAll,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, expect, it, vi } from 'vitest';

import McpSelector from './mcp-selector.vue';

vi.mock('@/hooks/use-agentteams-mcps', async () => {
  const { ref } = await import('vue');
  return {
    useMcpServers: () => ({
      data: ref([
        {
          name: 'github',
          url: 'https://gateway/mcp-servers/github/mcp',
          transport: 'streaminghttp',
          headers: { Authorization: 'upstream-secret' },
        },
      ]),
    }),
  };
});
// 与原版用例一致：把 Dialog 换成直通，弹层内容常驻（不经过 handleOpen）。
// 真实 Dialog 下的行为见 mcp-selector.dialog.test.ts。
vi.mock('@/components/ui/dialog', async () => {
  const { defineComponent, h } = await import('vue');
  // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
  const passthrough = defineComponent({
    inheritAttrs: false,
    setup:
      (_, { slots }) =>
      () =>
        slots.default?.(),
  });
  const block = (tag: string) =>
    // eslint-disable-next-line vue/one-component-per-file -- 测试里就地定义替身组件
    defineComponent({
      inheritAttrs: false,
      setup:
        (_, { slots }) =>
        () =>
          h(tag, slots.default?.()),
    });
  return {
    Dialog: passthrough,
    DialogContent: block('div'),
    DialogFooter: block('div'),
    DialogHeader: block('div'),
    DialogTitle: block('h2'),
    DialogTrigger: passthrough,
  };
});

afterEach(cleanup);

function render(
  value: SelectedMcpServer[],
  defaultSelectedNames?: string[],
): SelectedMcpServer[][] {
  const changes: SelectedMcpServer[][] = [];
  mountHost({
    components: { McpSelector },
    setup: () => ({
      defaultSelectedNames,
      onChange: (next: SelectedMcpServer[]) => changes.push(next),
      value,
    }),
    template: `<McpSelector :value="value" :default-selected-names="defaultSelectedNames" @update:value="onChange" />`,
  });
  return changes;
}

function button(name: RegExp | string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find((el) => {
    const text = (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
    return typeof name === 'string' ? text === name : name.test(text);
  });
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

/** testing-library `getAllByText(text)`：自身文本节点拼起来恰为 text 的元素。 */
function byText(text: string): Element[] {
  return queryAll('*').filter(
    (el) =>
      [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join('')
        .trim() === text,
  );
}

it('projects the Controller transport without copying upstream credentials', async () => {
  const changes = render([]);
  expect(must('[aria-label="MCP 分配与授权说明"]')).toBeTruthy();
  expect(document.body.textContent).not.toMatch(
    /授权与可用性需在 Worker 编辑页验证/,
  );
  button(/github.*streaminghttp/).click();
  await settle(0);
  button('确定 (1 个)').click();
  expect(changes).toEqual([
    [
      {
        name: 'github',
        url: 'https://gateway/mcp-servers/github/mcp',
        transport: 'http',
      },
    ],
  ]);
  expect(document.body.textContent).not.toMatch(/upstream-secret/);
});

it('B7 21.1: defaultSelectedNames pre-seed the draft on first open', async () => {
  const changes = render([], ['github']);
  button(/github.*streaminghttp/).click();
  await settle(0);
  button('确定 (1 个)').click();
  expect(changes).toEqual([
    [
      {
        name: 'github',
        url: 'https://gateway/mcp-servers/github/mcp',
        transport: 'http',
      },
    ],
  ]);
});

it('B7 21.1: unknown default names are ignored', async () => {
  const changes = render([], ['not-in-registry']);
  button(/选择 MCP 服务器/).click();
  await settle(0);
  button('确定 (0 个)').click();
  expect(changes).toEqual([[]]);
});

it('B7 21.1: an explicit selection is not duplicated by the defaults', () => {
  const changes = render(
    [
      {
        name: 'github',
        url: 'https://gateway/mcp-servers/github/mcp',
        transport: 'http',
      },
    ],
    ['github'],
  );
  // 已选 chips 只有一份 github，且它被排除出候选列表（filtered 按 value 排除），
  // 因此 defaultSelectedNames 的叠加路径无从触发重复。
  expect(byText('github').length).toBe(1);
  expect(
    byText('暂无已登记的 MCP 地址，请先到资产中心 → 工具登记').length,
  ).toBe(1);
  expect(changes).toEqual([]);
});
