import { ref } from 'vue';

import {
  cleanup,
  mountHost,
  must,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  keepModelForProvider,
  LOCAL_PROVIDER,
  modelOptionsForProvider,
} from './model-picker';
import ModelPicker from './model-picker.vue';

// 移植自原版 model-picker.test.tsx（7 条用例一一对应），另补纯函数与可改文案的用例。

const providers = ['provider-a', 'provider-b'];
const modelsByProvider = {
  'provider-a': ['a-model-1', 'a-model-2'],
  'provider-b': ['b-model-1'],
};
const allModels = ['a-model-1', 'a-model-2', 'b-model-1', 'builtin-model'];

function mountHarness(
  config: {
    extra?: Record<string, unknown>;
    initialModel?: string;
    initialProvider?: string;
    onChange?: (provider: string, model: string) => void;
  } = {},
) {
  const provider = ref(config.initialProvider ?? '');
  const model = ref(config.initialModel ?? '');
  mountHost({
    components: { ModelPicker },
    setup: () => ({
      allModels,
      extra: config.extra ?? {},
      handleChange(nextProvider: string, nextModel: string) {
        provider.value = nextProvider;
        model.value = nextModel;
        config.onChange?.(nextProvider, nextModel);
      },
      model,
      modelsByProvider,
      provider,
      providers,
    }),
    template: `
      <ModelPicker
        :providers="providers"
        :provider="provider"
        :model="model"
        :models-by-provider="modelsByProvider"
        :all-models="allModels"
        v-bind="extra"
        @change="handleChange"
      />`,
  });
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

function optionTexts(list: HTMLElement): string[] {
  return [...list.querySelectorAll('[role="option"]')].map(
    (option) => option.textContent ?? '',
  );
}

function option(list: HTMLElement, name: string): Element {
  const found = [...list.querySelectorAll('[role="option"]')].find(
    (item) => item.textContent === name,
  );
  if (!found) throw new Error(`找不到候选项：${name}`);
  return found;
}

afterEach(cleanup);

describe('ModelPicker', () => {
  it('先 Provider 后 Model 渲染两个可搜索控件', () => {
    mountHarness();
    const provider = field('Provider');
    const model = field('请求模型别名');
    expect(
      provider.compareDocumentPosition(model) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const labels = [...document.querySelectorAll('label')];
    expect(labels.map((label) => label.textContent)).toEqual([
      'Provider',
      '请求模型别名',
    ]);
    // 标签通过 for → id 指到各自的输入框。
    expect(labels[0]?.getAttribute('for')).toBe(provider.id);
    expect(labels[1]?.getAttribute('for')).toBe(model.id);
    expect(provider.id).not.toBe('');
    expect(provider.id).not.toBe(model.id);
  });

  it('空 provider 显示哨兵，模型候选为全量', async () => {
    mountHarness();
    expect(field('Provider').value).toBe(LOCAL_PROVIDER);

    const list = await openList(field('请求模型别名'));
    expect(optionTexts(list)).toEqual(allModels);
  });

  it('选择 Provider 后模型候选只剩该 Provider 的模型', async () => {
    const onChange = vi.fn();
    mountHarness({ onChange });
    userClick(option(await openList(field('Provider')), 'provider-a'));
    await settle(0);
    expect(onChange).toHaveBeenLastCalledWith('provider-a', '');

    const list = await openList(field('请求模型别名'));
    expect(optionTexts(list)).toEqual(modelsByProvider['provider-a']);
  });

  it('换 Provider 时清空不属于新 Provider 的旧模型', async () => {
    const onChange = vi.fn();
    mountHarness({
      initialModel: 'a-model-1',
      initialProvider: 'provider-a',
      onChange,
    });
    userClick(option(await openList(field('Provider')), 'provider-b'));
    await settle(0);
    expect(onChange).toHaveBeenLastCalledWith('provider-b', '');
  });

  it('切回哨兵 = 无 provider，模型候选恢复全量且保留兼容模型', async () => {
    const onChange = vi.fn();
    mountHarness({
      initialModel: 'b-model-1',
      initialProvider: 'provider-b',
      onChange,
    });
    userClick(option(await openList(field('Provider')), LOCAL_PROVIDER));
    await settle(0);
    expect(onChange).toHaveBeenLastCalledWith('', 'b-model-1');

    const list = await openList(field('请求模型别名'));
    expect(list.querySelectorAll('[role="option"]')).toHaveLength(
      allModels.length,
    );
  });

  it('未知的当前模型仍显示在输入框并保留在候选中', async () => {
    mountHarness({
      initialModel: 'legacy-model',
      initialProvider: 'provider-a',
    });
    const model = field('请求模型别名');
    expect(model.value).toBe('legacy-model');
    expect(optionTexts(await openList(model))).toContain('legacy-model');
  });

  it('允许自由输入 provider/model', async () => {
    const onChange = vi.fn();
    mountHarness({ onChange });
    typeInto(field('Provider'), 'custom-provider');
    await settle(0);
    expect(onChange).toHaveBeenLastCalledWith('custom-provider', '');

    typeInto(field('请求模型别名'), 'custom-model');
    await settle(0);
    expect(onChange).toHaveBeenLastCalledWith(
      'custom-provider',
      'custom-model',
    );
  });

  it('未知的当前 provider 追加在候选末尾；哨兵文案、标签、占位符、禁用可改', async () => {
    mountHarness({
      extra: {
        disabled: true,
        localProviderLabel: '跟随默认',
        modelAriaLabel: '模型',
        modelLabel: '模型别名',
        modelPlaceholder: '挑一个模型',
        providerAriaLabel: '提供商',
        providerLabel: '提供商名',
        providerPlaceholder: '挑一个提供商',
      },
      initialProvider: ' legacy-provider ',
    });
    const provider = field('提供商');
    const model = field('模型');
    expect(provider.value).toBe('legacy-provider');
    expect(provider.disabled).toBe(true);
    expect(model.disabled).toBe(true);
    expect(provider.placeholder).toBe('挑一个提供商');
    expect(model.placeholder).toBe('挑一个模型');
    expect(
      [...document.querySelectorAll('label')].map((label) => label.textContent),
    ).toEqual(['提供商名', '模型别名']);
    cleanup();

    mountHarness({
      extra: { localProviderLabel: '跟随默认' },
      initialProvider: 'legacy-provider',
    });
    expect(optionTexts(await openList(field('Provider')))).toEqual([
      '跟随默认',
      'provider-a',
      'provider-b',
      'legacy-provider',
    ]);
  });
});

describe('modelOptionsForProvider / keepModelForProvider', () => {
  it('空 provider、未声明或空的模型表 → 全量；否则取该 provider 的模型', () => {
    expect(modelOptionsForProvider(modelsByProvider, allModels, '  ')).toBe(
      allModels,
    );
    expect(
      modelOptionsForProvider(modelsByProvider, allModels, 'unknown'),
    ).toBe(allModels);
    expect(modelOptionsForProvider({ empty: [] }, allModels, 'empty')).toBe(
      allModels,
    );
    expect(
      modelOptionsForProvider(modelsByProvider, allModels, ' provider-b '),
    ).toEqual(['b-model-1']);
  });

  it('model 属于新候选才保留；空 model 恒为空串', () => {
    expect(
      keepModelForProvider(modelsByProvider, allModels, 'provider-a', ''),
    ).toBe('');
    expect(
      keepModelForProvider(
        modelsByProvider,
        allModels,
        'provider-a',
        'a-model-2',
      ),
    ).toBe('a-model-2');
    expect(
      keepModelForProvider(
        modelsByProvider,
        allModels,
        'provider-b',
        'a-model-2',
      ),
    ).toBe('');
    expect(
      keepModelForProvider(modelsByProvider, allModels, '', 'builtin-model'),
    ).toBe('builtin-model');
  });
});
