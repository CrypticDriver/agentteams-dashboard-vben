import { ref } from 'vue';

import { afterEach, describe, expect, it } from 'vitest';

import {
  cleanup,
  keydown,
  mountHost,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '../_shared/test-helpers';
import { Combobox } from './index';

// 移植自原版 combobox.test.tsx（11 条用例一一对应）。

const OPTIONS = ['higress', 'openai-ark', 'deepseek'];

interface HarnessOptions {
  allowCustom?: boolean;
  disabled?: boolean;
  initial?: string;
  options?: string[];
}

function mountHarness(config: HarnessOptions = {}) {
  const value = ref(config.initial ?? '');
  mountHost({
    components: { Combobox },
    setup: () => ({
      allowCustom: config.allowCustom ?? true,
      disabled: config.disabled ?? false,
      options: config.options ?? OPTIONS,
      value,
    }),
    template: `
        <div>
          <Combobox
            v-model:value="value"
            :options="options"
            aria-label="候选字段"
            placeholder="选择或输入"
            :allow-custom="allowCustom"
            :disabled="disabled"
          />
          <output data-testid="value">{{ value }}</output>
        </div>`,
  });
  return value;
}

function field(label = '候选字段'): HTMLInputElement {
  return must<HTMLInputElement>(`[aria-label="${label}"]`);
}

async function focus(el: HTMLElement = field()): Promise<void> {
  el.dispatchEvent(new FocusEvent('focus'));
  await settle(0);
}

function optionTexts(): string[] {
  return queryAll('[role="option"]').map((option) =>
    (option.textContent ?? '').trim(),
  );
}

function option(name: string): HTMLElement {
  const found = queryAll('[role="option"]').find(
    (item) => (item.textContent ?? '').trim() === name,
  );
  if (!found) throw new Error(`找不到候选项：${name}`);
  return found;
}

function output(): string {
  return must('[data-testid="value"]').textContent ?? '';
}

afterEach(cleanup);

describe('Combobox（可搜索 + 可自由输入）', () => {
  it('聚焦后展示全部候选', async () => {
    mountHarness();
    await focus();

    expect(optionTexts()).toEqual(OPTIONS);
    expect(field().getAttribute('aria-expanded')).toBe('true');
  });

  it('键入即过滤候选，并保留自由输入值', async () => {
    mountHarness();
    await focus();
    typeInto(field(), 'dee');
    await settle(0);

    expect(optionTexts()).toEqual(['deepseek']);
    // 候选不收敛也必须保留手填值（无候选时列表收起，不是清空）。
    typeInto(field(), 'my-custom-model');
    await settle(0);
    expect(output()).toBe('my-custom-model');
    expect(query('[role="listbox"]')).toBeNull();
  });

  it('点击候选 → 写回 value 并收起列表', async () => {
    mountHarness();
    await focus();
    userClick(option('openai-ark'));
    await settle(0);

    expect(output()).toBe('openai-ark');
    expect(field().value).toBe('openai-ark');
    expect(query('[role="listbox"]')).toBeNull();
  });

  it('清空输入 → value 变为空串', async () => {
    const value = mountHarness({ initial: 'higress' });
    await focus();
    typeInto(field(), '');
    await settle(0);

    expect(output()).toBe('');
    expect(value.value).toBe('');
  });

  it('当前值在候选中高亮（aria-selected）', async () => {
    mountHarness({ initial: 'deepseek' });
    await focus();

    expect(option('deepseek').getAttribute('aria-selected')).toBe('true');
    expect(option('higress').getAttribute('aria-selected')).toBe('false');
  });

  it('键盘 ↑↓ + Enter 选中候选', async () => {
    mountHarness();
    await focus();

    keydown(field(), 'ArrowDown');
    await settle(0);
    expect(field().getAttribute('aria-activedescendant')).toBe(
      option('higress').id,
    );
    keydown(field(), 'Enter');
    await settle(0);

    expect(output()).toBe('higress');
  });

  it('未用方向键时 Enter 提交自由输入（不劫持手填值）', async () => {
    mountHarness();
    await focus();
    typeInto(field(), 'hig');
    await settle(0);
    keydown(field(), 'Enter');
    await settle(0);

    expect(output()).toBe('hig');
    expect(query('[role="listbox"]')).toBeNull();
  });

  it('Esc 收起列表但保留已提交的值', async () => {
    mountHarness({ initial: 'higress' });
    await focus();
    const event = keydown(field(), 'Escape');
    await settle(0);

    expect(query('[role="listbox"]')).toBeNull();
    expect(output()).toBe('higress');
    expect(event.defaultPrevented).toBe(true);
  });

  it('allowCustom=false：键入只过滤，不失焦提交', async () => {
    mountHarness({ allowCustom: false });
    await focus();
    typeInto(field(), 'dee');
    await settle(0);

    expect(output()).toBe('');
    expect(field().value).toBe('dee');
    field().dispatchEvent(new FocusEvent('blur'));
    await settle(0);
    expect(field().value).toBe('');
  });

  it('disabled 时不弹候选', async () => {
    mountHarness({ disabled: true });
    await focus();

    expect(query('[role="listbox"]')).toBeNull();
    expect(field().disabled).toBe(true);
  });

  it('options 去重并忽略空串', async () => {
    mountHost({
      components: { Combobox },
      template: `<Combobox value="" :options="['a', 'a', '', 'b']" aria-label="去重字段" />`,
    });
    await focus(field('去重字段'));

    expect(queryAll('[role="option"]')).toHaveLength(2);
  });
});

describe('Combobox 补充', () => {
  it('allowCustom=false 无匹配时展示 emptyText；点列表外收起', async () => {
    mountHost({
      components: { Combobox },
      template: `
          <div>
            <Combobox value="" :options="['a', 'b']" :allow-custom="false"
              aria-label="严格字段" empty-text="没有匹配项" />
            <button data-testid="outside">外面</button>
          </div>`,
    });
    await focus(field('严格字段'));
    typeInto(field('严格字段'), 'zzz');
    await settle(0);
    expect(must('[role="listbox"]').textContent).toContain('没有匹配项');
    expect(queryAll('[role="option"]')).toHaveLength(0);

    userClick(must('[data-testid="outside"]'));
    await settle(0);
    expect(query('[role="listbox"]')).toBeNull();
  });

  it('class 落在根节点、inputClass 落在输入框、id 透传', async () => {
    mountHost({
      components: { Combobox },
      template: `<Combobox id="model" value="x" :options="[]" class="max-w-xs" input-class="font-mono" aria-label="类名字段" />`,
    });
    await settle(0);
    const input = field('类名字段');
    expect(input.id).toBe('model');
    expect(input.value).toBe('x');
    expect(input.className).toContain('font-mono');
    expect(input.className).toContain('pr-8');
    expect(input.getAttribute('role')).toBe('combobox');
    const root = must('[data-slot="combobox"]');
    expect(root.className).toContain('max-w-xs');
    expect(root.className).toContain('relative');
  });
});
