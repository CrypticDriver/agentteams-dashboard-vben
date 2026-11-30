import type { CreateManagerRequest } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import { ref } from 'vue';

import {
  cleanup,
  mountHost,
  must,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ManagerCreateDialog from './manager-create-dialog.vue';

// 移植自原版 manager-create-dialog.test.tsx（4 条用例一一对应）。
// 原版把 Dialog / Select 换成原生元素；这里直接用真实封装。

function boundOption(
  alias: string,
  providerName: string,
): ModelSelectionOption {
  return {
    alias,
    kind: 'configured',
    binding: {
      requestModelAlias: alias,
      routeName: `route-${alias}`,
      providerName,
      targetModel: `target-${alias}`,
      available: true,
    },
  };
}

const MODEL_OPTIONS: ModelSelectionOption[] = [
  boundOption('team-chat', 'provider-a'),
  boundOption('alias-b', 'provider-b'),
];

async function mountHarness(
  onSubmit: (value: CreateManagerRequest) => void = () => {},
) {
  const value = ref<CreateManagerRequest>({ name: 'manager-1' });
  mountHost({
    components: { ManagerCreateDialog },
    setup: () => ({
      modelOptions: MODEL_OPTIONS,
      submit: () => onSubmit(value.value),
      value,
    }),
    template: `
      <ManagerCreateDialog
        open
        v-model:value="value"
        :is-pending="false"
        :model-options="modelOptions"
        @submit="submit"
      />`,
  });
  await settle();
}

function field(label: string): HTMLInputElement {
  return must<HTMLInputElement>(`input[aria-label="${label}"]`);
}

async function openList(input: HTMLElement): Promise<HTMLElement> {
  input.dispatchEvent(new FocusEvent('focus'));
  await settle(0);
  const list =
    input.parentElement?.querySelector<HTMLElement>('[role="listbox"]');
  if (!list) throw new Error('候选列表没有展开');
  return list;
}

function findOption(list: HTMLElement, name: string): Element | undefined {
  return [...list.querySelectorAll('[role="option"]')].find(
    (item) => item.textContent === name,
  );
}

async function choose(label: string, name: string) {
  const list = await openList(field(label));
  const found = findOption(list, name);
  if (!found) throw new Error(`找不到候选项：${name}`);
  // 与原版一致只发 mousedown：真实浏览器里候选项在 mousedown 后即被移除，不会再收到 click。
  found.dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
  );
  await settle(0);
}

function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ManagerCreateDialog Provider → Model', () => {
  it('渲染 Provider 与 Model 两个控件，Provider 在上', async () => {
    await mountHarness();
    const provider = field('Provider');
    const model = field('请求模型别名');
    expect(
      provider.compareDocumentPosition(model) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('选 Provider 后 Model 候选按 provider 过滤', async () => {
    await mountHarness();
    await choose('Provider', 'provider-a');
    const list = await openList(field('请求模型别名'));
    expect(findOption(list, 'team-chat')).toBeTruthy();
    expect(findOption(list, 'alias-b')).toBeUndefined();
  });

  it('创建 payload 带 modelProvider（非空）', async () => {
    const onSubmit = vi.fn();
    await mountHarness(onSubmit);
    await choose('Provider', 'provider-a');
    await choose('请求模型别名', 'team-chat');
    userClick(button('创建'));
    await settle(0);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      model: 'team-chat',
      modelProvider: 'provider-a',
    });
  });

  it('空 Provider = 不带 modelProvider（跟随默认）', async () => {
    const onSubmit = vi.fn();
    await mountHarness(onSubmit);
    await choose('请求模型别名', 'team-chat');
    userClick(button('创建'));
    await settle(0);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0].modelProvider).toBeUndefined();
  });
});
