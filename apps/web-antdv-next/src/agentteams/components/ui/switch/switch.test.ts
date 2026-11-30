import { ref } from 'vue';

import { afterEach, describe, expect, it } from 'vitest';

import {
  cleanup,
  mountHost,
  must,
  settle,
  userClick,
} from '../_shared/test-helpers';
import { Switch } from './index';

function el(): HTMLButtonElement {
  return must<HTMLButtonElement>('[role="switch"]');
}

afterEach(cleanup);

describe('Switch', () => {
  it('v-model:checked：点击切换，aria-checked / data-state 同步', async () => {
    const checked = ref(false);
    mountHost({
      components: { Switch },
      setup: () => ({ checked }),
      template: `<Switch id="s1" v-model:checked="checked" aria-label="启用" class="mt-1" />`,
    });
    await settle(0);

    const node = el();
    expect(node.tagName).toBe('BUTTON');
    expect(node.getAttribute('type')).toBe('button');
    expect(node.id).toBe('s1');
    expect(node.dataset.slot).toBe('switch');
    expect(node.getAttribute('aria-label')).toBe('启用');
    expect(node.className).toContain('mt-1');
    expect(node.getAttribute('aria-checked')).toBe('false');
    expect(node.dataset.state).toBe('unchecked');
    expect(must('[data-slot="switch-thumb"]').dataset.state).toBe('unchecked');

    userClick(node);
    await settle(0);
    expect(checked.value).toBe(true);
    expect(node.getAttribute('aria-checked')).toBe('true');
    expect(node.dataset.state).toBe('checked');
    expect(must('[data-slot="switch-thumb"]').dataset.state).toBe('checked');

    checked.value = false;
    await settle(0);
    expect(node.dataset.state).toBe('unchecked');
  });

  it('受控但父级不接受时停在 prop 值（与原版受控语义一致）', async () => {
    const calls: boolean[] = [];
    mountHost({
      components: { Switch },
      setup: () => ({ onChange: (next: boolean) => calls.push(next) }),
      template: `<Switch :checked="true" @update:checked="onChange" />`,
    });
    await settle(0);
    userClick(el());
    await settle(0);

    expect(calls).toEqual([false]);
    expect(el().dataset.state).toBe('checked');
  });

  it('非受控 defaultChecked', async () => {
    mountHost({
      components: { Switch },
      template: `<Switch default-checked />`,
    });
    await settle(0);
    expect(el().dataset.state).toBe('checked');
    userClick(el());
    await settle(0);
    expect(el().dataset.state).toBe('unchecked');
  });

  it('disabled 不切换', async () => {
    const checked = ref(false);
    mountHost({
      components: { Switch },
      setup: () => ({ checked }),
      template: `<Switch v-model:checked="checked" disabled />`,
    });
    await settle(0);
    expect(el().disabled).toBe(true);
    expect(Object.hasOwn(el().dataset, 'disabled')).toBe(true);
    el().click();
    await settle(0);
    expect(checked.value).toBe(false);
  });
});
