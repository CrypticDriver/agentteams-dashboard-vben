import type { ModelSelectionOption } from '@/lib/model-catalog';

import type { ManagerEditForm } from './manager-edit-dialog';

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

import ManagerEditDialog from './manager-edit-dialog.vue';

// 移植自原版 manager-edit-dialog.test.tsx（5 条用例一一对应）。
// 原版把 Dialog / Select 换成原生元素；这里直接用真实封装：
// 「下拉置灰」= 触发按钮 disabled，「改不动」= 点了不展开候选、显示值不变。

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

async function mountHarness(config: {
  initial: ManagerEditForm;
  modelProvider?: string;
  onSubmit?: (value: ManagerEditForm) => void;
}) {
  const value = ref<ManagerEditForm>(config.initial);
  mountHost({
    components: { ManagerEditDialog },
    setup: () => ({
      managerName: config.initial.name ?? 'manager-1',
      modelOptions: MODEL_OPTIONS,
      modelProvider: config.modelProvider,
      submit: () => config.onSubmit?.(value.value),
      value,
    }),
    template: `
      <ManagerEditDialog
        open
        v-model:value="value"
        :manager-name="managerName"
        :is-pending="false"
        :model-options="modelOptions"
        :model-provider="modelProvider"
        @submit="submit"
      />`,
  });
  await settle();
}

function field(label: string): HTMLInputElement {
  return must<HTMLInputElement>(`input[aria-label="${label}"]`);
}

async function choose(label: string, name: string) {
  const input = field(label);
  input.dispatchEvent(new FocusEvent('focus'));
  await settle(0);
  const found = [
    ...(input.parentElement?.querySelectorAll('[role="option"]') ?? []),
  ].find((item) => item.textContent === name);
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

function runtimeTrigger(): HTMLButtonElement {
  return must<HTMLButtonElement>('button[role="combobox"]');
}

function runtimeValue(): string {
  return (
    runtimeTrigger()
      .querySelector('[data-slot="select-value"]')
      ?.textContent?.trim() ?? ''
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ManagerEditDialog 运行时切换暂禁', () => {
  it('运行时下拉置灰且保留原值，更新仍提交原 runtime', async () => {
    const onSubmit = vi.fn();
    await mountHarness({
      initial: { name: 'manager-1', runtime: 'qwenpaw' },
      onSubmit,
    });

    expect(runtimeTrigger().disabled).toBe(true);
    expect(runtimeValue()).toBe('QwenPaw');

    userClick(runtimeTrigger());
    await settle();
    expect(queryAll('[role="option"]')).toEqual([]);
    expect(runtimeValue()).toBe('QwenPaw');

    userClick(button('更新'));
    await settle(0);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0].runtime).toBe('qwenpaw');
  });

  it('展示「运行时切换暂不可用」说明', async () => {
    await mountHarness({ initial: { name: 'manager-1', runtime: 'openclaw' } });
    expect(
      queryAll('p').some(
        (el) =>
          el.textContent?.trim() ===
          '运行时切换暂不可用（上游运行时适配尚未就绪）',
      ),
    ).toBe(true);
  });
});

describe('ManagerEditDialog Provider → Model（未改不写回）', () => {
  it('Provider 在 Model 之前，且显示控制器现值', async () => {
    await mountHarness({
      initial: { name: 'manager-1', runtime: 'qwenpaw', model: 'team-chat' },
      modelProvider: 'provider-a',
    });

    const provider = field('Provider');
    const model = field('请求模型别名');
    expect(provider.value).toBe('provider-a');
    expect(
      provider.compareDocumentPosition(model) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('Provider 未改 → 表单不带 modelProvider', async () => {
    const onSubmit = vi.fn();
    await mountHarness({
      initial: { name: 'manager-1', runtime: 'qwenpaw', model: 'team-chat' },
      modelProvider: 'provider-a',
      onSubmit,
    });

    await choose('请求模型别名', 'team-chat');
    userClick(button('更新'));
    await settle(0);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0].modelProvider).toBeUndefined();
  });

  it('Provider 改后 → 表单一并带上 modelProvider', async () => {
    const onSubmit = vi.fn();
    await mountHarness({
      initial: { name: 'manager-1', runtime: 'qwenpaw', model: 'team-chat' },
      modelProvider: 'provider-a',
      onSubmit,
    });

    await choose('Provider', 'provider-b');
    await choose('请求模型别名', 'alias-b');
    userClick(button('更新'));
    await settle(0);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      model: 'alias-b',
      modelProvider: 'provider-b',
    });
  });
});
