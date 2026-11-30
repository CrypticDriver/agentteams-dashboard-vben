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
  userClick,
} from '../_shared/test-helpers';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from './index';

const components = {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
};

function mountSelect(initial = '', extra: Record<string, unknown> = {}) {
  const value = ref(initial);
  const changes: string[] = [];
  mountHost({
    components,
    setup: () => ({
      extra,
      onChange(next: string) {
        changes.push(next);
        value.value = next;
      },
      value,
    }),
    template: `
        <div>
          <Select :value="value" v-bind="extra" @update:value="onChange">
            <SelectTrigger data-testid="trigger" class="w-48" aria-label="运行时">
              <SelectValue placeholder="请选择" />
            </SelectTrigger>
            <SelectContent data-testid="content">
              <SelectGroup>
                <SelectLabel>分组</SelectLabel>
                <SelectItem value="a">Alpha</SelectItem>
                <SelectItem value="b" disabled>Beta</SelectItem>
                <SelectSeparator />
                <SelectItem value="c"><i data-testid="icon"></i>Gamma</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
          <button data-testid="outside">外面</button>
        </div>`,
  });
  return { changes, value };
}

function trigger(): HTMLElement {
  return must('[data-testid="trigger"]');
}

function option(value: string): HTMLElement {
  return must(`[role="option"][data-value="${value}"]`);
}

async function openSelect(): Promise<void> {
  userClick(trigger());
  await settle();
}

afterEach(cleanup);

describe('Select', () => {
  it('没有选中值时显示 placeholder，触发器是 button[role=combobox]', async () => {
    mountSelect();
    await settle(0);

    const el = trigger();
    expect(el.tagName).toBe('BUTTON');
    expect(el.getAttribute('type')).toBe('button');
    expect(el.getAttribute('role')).toBe('combobox');
    expect(el.dataset.slot).toBe('select-trigger');
    expect(el.dataset.state).toBe('closed');
    expect(el.dataset.size).toBe('default');
    expect(el.getAttribute('aria-expanded')).toBe('false');
    expect(el.getAttribute('aria-label')).toBe('运行时');
    expect(Object.hasOwn(el.dataset, 'placeholder')).toBe(true);
    expect(el.className).toContain('w-48');
    expect(el.className).not.toContain('w-fit');
    expect(must('[data-slot="select-value"]').textContent?.trim()).toBe(
      '请选择',
    );
    expect(query('[role="listbox"]')).toBeNull();
  });

  it('选项登记：没展开时也能显示选中项的完整内容（含图标）', async () => {
    const { value } = mountSelect('c');
    await settle(0);

    const shown = must('[data-slot="select-value"]');
    expect(shown.textContent?.trim()).toBe('Gamma');
    expect(shown.querySelector('[data-testid="icon"]')).not.toBeNull();
    expect(Object.hasOwn(trigger().dataset, 'placeholder')).toBe(false);
    expect(query('[role="option"]')).toBeNull();

    value.value = 'a';
    await settle(0);
    expect(shown.textContent?.trim()).toBe('Alpha');
  });

  it('点击触发器展开：listbox 带 at-root，选中项 aria-selected + 获得焦点', async () => {
    mountSelect('c');
    await openSelect();

    const listbox = must('[role="listbox"]');
    expect(listbox.dataset.slot).toBe('select-content');
    expect(listbox.dataset.testid).toBe('content');
    expect(listbox.dataset.state).toBe('open');
    expect(listbox.closest('.at-root')).not.toBeNull();
    expect(trigger().getAttribute('aria-expanded')).toBe('true');
    expect(trigger().dataset.state).toBe('open');
    expect(trigger().getAttribute('aria-controls')).toBe(listbox.id);
    expect(
      queryAll('[role="option"]').map((item) => item.textContent?.trim()),
    ).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(option('c').getAttribute('aria-selected')).toBe('true');
    expect(option('c').dataset.state).toBe('checked');
    expect(option('a').getAttribute('aria-selected')).toBe('false');
    expect(option('a').dataset.state).toBe('unchecked');
    expect(must('[data-slot="select-label"]').textContent).toBe('分组');
    expect(query('[data-slot="select-separator"]')).not.toBeNull();
    expect(document.activeElement).toBe(option('c'));
  });

  it('选中 → update:value、收起、显示选中项、焦点回到触发器', async () => {
    const { changes, value } = mountSelect();
    await openSelect();
    userClick(option('a'));
    await settle();

    expect(changes).toEqual(['a']);
    expect(value.value).toBe('a');
    expect(query('[role="listbox"]')).toBeNull();
    expect(trigger().dataset.state).toBe('closed');
    expect(must('[data-slot="select-value"]').textContent?.trim()).toBe(
      'Alpha',
    );
    expect(document.activeElement).toBe(trigger());
  });

  it('再选同一项不触发 update:value（与 onValueChange 一致），但会收起', async () => {
    const { changes } = mountSelect('a');
    await openSelect();
    userClick(option('a'));
    await settle();

    expect(changes).toEqual([]);
    expect(query('[role="listbox"]')).toBeNull();
  });

  it('disabled 的条目点了没反应', async () => {
    const { changes } = mountSelect();
    await openSelect();
    const disabled = option('b');
    expect(disabled.getAttribute('aria-disabled')).toBe('true');
    expect(Object.hasOwn(disabled.dataset, 'disabled')).toBe(true);
    userClick(disabled);
    await settle();

    expect(changes).toEqual([]);
    expect(query('[role="listbox"]')).not.toBeNull();
  });

  it('键盘：ArrowDown 展开，方向键跳过 disabled，Enter 选中，Esc 收起', async () => {
    const { changes } = mountSelect();
    await settle(0);
    keydown(trigger(), 'ArrowDown');
    await settle();
    expect(query('[role="listbox"]')).not.toBeNull();
    expect(document.activeElement).toBe(option('a'));

    keydown(option('a'), 'ArrowDown');
    await settle(0);
    expect(document.activeElement).toBe(option('c'));
    keydown(option('c'), 'Enter');
    await settle();
    expect(changes).toEqual(['c']);
    expect(query('[role="listbox"]')).toBeNull();

    await openSelect();
    expect(query('[role="listbox"]')).not.toBeNull();
    keydown(option('c'), 'Escape');
    await settle();
    expect(query('[role="listbox"]')).toBeNull();
    expect(changes).toEqual(['c']);
  });

  it('点外面收起，不改值', async () => {
    const { changes } = mountSelect('a');
    await openSelect();
    userClick(must('[data-testid="outside"]'));
    await settle();

    expect(query('[role="listbox"]')).toBeNull();
    expect(changes).toEqual([]);
  });

  it('Select disabled：触发器禁用且不展开', async () => {
    mountSelect('', { disabled: true });
    await settle(0);
    expect((trigger() as HTMLButtonElement).disabled).toBe(true);
    userClick(trigger());
    await settle();
    expect(query('[role="listbox"]')).toBeNull();
  });

  it('非受控 defaultValue + name：内部记住选中值并同步隐藏 input', async () => {
    mountHost({
      components,
      template: `
          <Select default-value="x" name="runtime">
            <SelectTrigger data-testid="trigger" size="sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="x">X</SelectItem>
              <SelectItem value="y">Y</SelectItem>
            </SelectContent>
          </Select>`,
    });
    await settle(0);
    const hidden = must<HTMLInputElement>('input[name="runtime"]');
    expect(hidden.type).toBe('hidden');
    expect(hidden.value).toBe('x');
    expect(trigger().dataset.size).toBe('sm');
    expect(trigger().textContent?.trim()).toBe('X');

    await openSelect();
    userClick(option('y'));
    await settle();
    expect(hidden.value).toBe('y');
    expect(trigger().textContent?.trim()).toBe('Y');
  });

  it('v-model:open 受控展开', async () => {
    const open = ref(false);
    mountHost({
      components,
      setup: () => ({ open }),
      template: `
          <Select v-model:open="open" value="x">
            <SelectTrigger data-testid="trigger"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value="x">X</SelectItem></SelectContent>
          </Select>`,
    });
    open.value = true;
    await settle();
    expect(query('[role="listbox"]')).not.toBeNull();
    keydown(option('x'), 'Escape');
    await settle();
    expect(open.value).toBe(false);
  });
});
