import type { ModelSelectionOption } from '@/lib/model-catalog';

import {
  cleanup,
  mountHost,
  must,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ManagerModelDialog from './manager-model-dialog.vue';

// 移植自原版 manager-model-dialog.test.tsx（5 条用例一一对应）。
// 原版把 Dialog 换成原生元素；这里直接用真实封装。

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
  { alias: 'qwen3.6-plus', kind: 'builtin' },
];

async function mountDialog(
  config: { model?: string; modelProvider?: string } = {},
) {
  const onSubmit = vi.fn();
  mountHost({
    components: { ManagerModelDialog },
    setup: () => ({
      model: config.model ?? '',
      modelOptions: MODEL_OPTIONS,
      modelProvider: config.modelProvider,
      onSubmit,
    }),
    template: `
      <ManagerModelDialog
        open
        manager-name="manager-1"
        :model="model"
        :model-provider="modelProvider"
        :model-options="modelOptions"
        :saving="false"
        @cancel="() => {}"
        @submit="onSubmit"
      />`,
  });
  await settle();
  return { onSubmit };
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

async function save() {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => el.textContent?.trim() === '保存',
  );
  if (!found) throw new Error('找不到按钮：保存');
  userClick(found);
  await settle(0);
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ManagerModelDialog Provider → Model', () => {
  it('Provider 在 Model 之前', async () => {
    await mountDialog();

    const provider = field('Provider');
    const model = field('请求模型别名');
    expect(
      provider.compareDocumentPosition(model) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('保存调用 onSubmit(model, provider)', async () => {
    const { onSubmit } = await mountDialog();

    await choose('Provider', 'provider-a');
    await choose('请求模型别名', 'team-chat');
    await save();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('team-chat', 'provider-a');
  });

  it('空 Provider 不带（提交空串，沿用 Controller 现值）', async () => {
    const { onSubmit } = await mountDialog({ model: 'legacy-model' });

    typeInto(field('请求模型别名'), 'qwen3.6-plus');
    await settle(0);
    await save();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('qwen3.6-plus', '');
  });

  it('Provider 跟随 alias binding 自动填充并下发（未手选）', async () => {
    const { onSubmit } = await mountDialog({ model: 'legacy-model' });

    await choose('请求模型别名', 'alias-b');
    await save();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('alias-b', 'provider-b');
  });

  it('用户手选 Provider 优先于 binding 自动填充', async () => {
    const { onSubmit } = await mountDialog({ model: 'legacy-model' });

    // 先选 alias-b → provider 自动跟随 provider-b（未手选）；再手选 provider-a，
    // 模型被清空后按 provider-a 的候选重新选择。
    await choose('请求模型别名', 'alias-b');
    await choose('Provider', 'provider-a');
    await choose('请求模型别名', 'team-chat');
    await save();

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit).toHaveBeenCalledWith('team-chat', 'provider-a');
  });
});
