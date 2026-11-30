import {
  cleanup,
  mountHost,
  must,
  queryAll,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, expect, it, vi } from 'vitest';

import { validateEnvRows } from './worker-env-editor';
import WorkerEnvEditor from './worker-env-editor.vue';

afterEach(cleanup);

function renderEditor(
  value: Record<string, string>,
  change: (next: Record<string, string>) => void,
  valid: (next: boolean) => void,
) {
  mountHost({
    components: { WorkerEnvEditor },
    setup: () => ({ change, valid, value }),
    template: `
      <WorkerEnvEditor
        :value="value"
        @update:value="change"
        @validity-change="valid"
      />
    `,
  });
}

function byText(text: string): HTMLElement {
  const found = queryAll('button').find(
    (item) => item.textContent?.trim() === text,
  );
  if (!found) throw new Error(`找不到按钮：${text}`);
  return found;
}

it('preserves literal values and sends an empty object when removing the final variable', async () => {
  const change = vi.fn();
  renderEditor({ TOKEN: ' space\n$literal ' }, change, vi.fn());
  expect(must('[aria-label="环境变量说明"]')).toBeTruthy();
  expect(must<HTMLTextAreaElement>('[aria-label="变量值 1"]').value).toBe(
    ' space\n$literal ',
  );
  typeInto(must<HTMLTextAreaElement>('[aria-label="变量值 1"]'), '');
  expect(change).toHaveBeenLastCalledWith({ TOKEN: '' });
  userClick(byText('删除'));
  expect(change).toHaveBeenLastCalledWith({});
});

it('rejects duplicate and invalid names without emitting a lossy map', () => {
  expect(
    validateEnvRows([
      ['A', '1'],
      ['A', '2'],
    ]),
  ).toBeTruthy();
  expect(validateEnvRows([['A=B', '1']])).toBeTruthy();
  const change = vi.fn();
  const valid = vi.fn();
  renderEditor({ A: 'one', B: 'two' }, change, valid);
  typeInto(must<HTMLInputElement>('[aria-label="变量名 2"]'), 'A');
  expect(valid).toHaveBeenLastCalledWith(false);
  expect(change).not.toHaveBeenCalled();
});
