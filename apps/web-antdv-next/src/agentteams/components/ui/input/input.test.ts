import { ref } from 'vue';

import { afterEach, describe, expect, it } from 'vitest';

import {
  cleanup,
  mountHost,
  must,
  settle,
  typeInto,
} from '../_shared/test-helpers';
import { Textarea } from '../textarea';
import { Input } from './index';

afterEach(cleanup);

describe('Input / Textarea', () => {
  it('Input：v-model:value 双向，原生属性透传，class 合并', async () => {
    const value = ref('abc');
    mountHost({
      components: { Input },
      setup: () => ({ value }),
      template: `<Input id="name" v-model:value="value" placeholder="名称" type="text" class="h-8 font-mono" aria-invalid="true" />`,
    });
    const el = must<HTMLInputElement>('#name');
    expect(el.tagName).toBe('INPUT');
    expect(el.dataset.slot).toBe('input');
    expect(el.value).toBe('abc');
    expect(el.placeholder).toBe('名称');
    expect(el.getAttribute('aria-invalid')).toBe('true');
    expect(el.className.split(' ')).toContain('h-8');
    expect(el.className.split(' ')).not.toContain('h-9');
    expect(el.className.split(' ')).toContain('font-mono');

    typeInto(el, 'abcd');
    await settle(0);
    expect(value.value).toBe('abcd');

    value.value = 'x';
    await settle(0);
    expect(el.value).toBe('x');
  });

  it('Input：受控回写——父级没接受这次输入时，输入框回到 prop 值', async () => {
    const value = ref('12');
    mountHost({
      components: { Input },
      setup: () => ({
        onInput(next: string) {
          if (/^\d*$/.test(next)) value.value = next;
        },
        value,
      }),
      template: `<Input id="num" :value="value" @update:value="onInput" />`,
    });
    const el = must<HTMLInputElement>('#num');
    typeInto(el, '12a');
    await settle(0);
    expect(value.value).toBe('12');
    expect(el.value).toBe('12');

    typeInto(el, '123');
    await settle(0);
    expect(value.value).toBe('123');
    expect(el.value).toBe('123');
  });

  it('Input：不传 value 时保持原生非受控；checkbox 用 v-model:checked', async () => {
    const checked = ref(false);
    mountHost({
      components: { Input },
      setup: () => ({ checked }),
      template: `
          <div>
            <Input id="free" default-value="init" />
            <Input id="box" type="checkbox" v-model:checked="checked" />
          </div>`,
    });
    const free = must<HTMLInputElement>('#free');
    typeInto(free, 'typed');
    await settle(0);
    expect(free.value).toBe('typed');

    const box = must<HTMLInputElement>('#box');
    box.click();
    await settle(0);
    expect(checked.value).toBe(true);
  });

  it('Textarea：v-model:value 双向 + class 合并', async () => {
    const value = ref('line');
    mountHost({
      components: { Textarea },
      setup: () => ({ value }),
      template: `<Textarea id="desc" v-model:value="value" rows="3" class="min-h-24" />`,
    });
    const el = must<HTMLTextAreaElement>('#desc');
    expect(el.tagName).toBe('TEXTAREA');
    expect(el.dataset.slot).toBe('textarea');
    expect(el.value).toBe('line');
    expect(el.getAttribute('rows')).toBe('3');
    expect(el.className.split(' ')).toContain('min-h-24');

    typeInto(el, 'line\n2');
    await settle(0);
    expect(value.value).toBe('line\n2');
  });
});
