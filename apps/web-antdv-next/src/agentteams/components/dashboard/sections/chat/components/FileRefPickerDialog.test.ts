import { mount } from '@vue/test-utils';

import {
  cleanup,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { computeRefPrefix, parentRefPrefix } from './FileRefPickerDialog';
import FileRefPickerDialog from './FileRefPickerDialog.vue';

vi.mock('./PersonalFilePicker.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      props: { onSend: { type: Function, required: true } },
      emits: ['done'],
      setup(props, { emit }) {
        return () =>
          h(
            'button',
            {
              onClick: () => {
                props.onSend(new File(['hello'], 'personal.txt'));
                emit('done');
              },
            },
            '发送个人附件',
          );
      },
    }),
  };
});
vi.mock('@/hooks/use-agentteams-storage', async () => {
  const { ref } = await import('vue');
  return {
    useWorkerFiles: () => ({
      data: ref([{ key: 'work.txt', size: 5, isPrefix: false }]),
      isLoading: ref(false),
    }),
    useTeamFiles: () => ({ data: ref([]), isLoading: ref(false) }),
  };
});

const wrappers: Array<{ unmount: () => void }> = [];

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

function accName(el: Element): string {
  return (el.getAttribute('aria-label') ?? el.textContent ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function queryButton(name: string): HTMLElement | null {
  return (
    [...document.querySelectorAll<HTMLElement>('button')].find(
      (el) => accName(el) === name,
    ) ?? null
  );
}

function getButton(name: string): HTMLElement {
  const el = queryButton(name);
  if (!el) throw new Error(`找不到按钮：${name}`);
  return el;
}

function getCheckbox(name: string): HTMLInputElement {
  const el = [
    ...document.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
  ].find((item) => accName(item) === name);
  if (!el) throw new Error(`找不到复选框：${name}`);
  return el;
}

function renderDialog(props: Record<string, unknown>) {
  wrappers.push(mount(FileRefPickerDialog, { attachTo: document.body, props }));
}

describe('computeRefPrefix', () => {
  it('enters a directory from the root', () => {
    expect(computeRefPrefix('', 'docs/')).toBe('docs/');
  });

  it('appends to the current prefix when entering a nested directory', () => {
    expect(computeRefPrefix('docs/', 'api/')).toBe('docs/api/');
  });

  it('keeps the prefix unchanged for malformed keys', () => {
    expect(computeRefPrefix('docs/', '')).toBe('docs/');
    expect(computeRefPrefix('docs/', 'a//b/')).toBe('docs/');
  });

  it('does not duplicate root-qualified directory keys when browsing deeper', () => {
    expect(computeRefPrefix('default/docs/', 'default/docs/reports/')).toBe(
      'default/docs/reports/',
    );
    expect(computeRefPrefix('default/docs/', 'reports/')).toBe(
      'default/docs/reports/',
    );
  });
});

describe('parentRefPrefix', () => {
  it('walks up to the root', () => {
    expect(parentRefPrefix('docs/')).toBe('');
    expect(parentRefPrefix('docs/api/')).toBe('docs/');
    expect(parentRefPrefix('')).toBe('');
  });
});

describe('FileRefPickerDialog', () => {
  it('keeps personal attachments separate from workspace references', async () => {
    const send = vi.fn();
    const refs = vi.fn();
    const close = vi.fn();
    renderDialog({
      open: true,
      'onUpdate:open': close,
      kind: 'worker',
      ownerName: 'worker',
      onConfirm: refs,
      onSendPersonalFile: send,
    });
    await settle();
    expect(getButton('我的文件').getAttribute('aria-pressed')).toBe('true');
    userClick(getButton('工作空间'));
    await settle();
    getCheckbox('work.txt').click();
    await settle();
    userClick(getButton('插入引用'));
    await settle();
    expect(refs).toHaveBeenCalledWith([
      {
        name: 'work.txt',
        key: 'work.txt',
        size: 5,
        workspace: { kind: 'worker', ownerName: 'worker' },
      },
    ]);
    expect(send).not.toHaveBeenCalled();
    userClick(getButton('我的文件'));
    await settle();
    userClick(getButton('发送个人附件'));
    await settle();
    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'personal.txt' }),
    );
    expect(close).toHaveBeenCalledWith(false);
  });

  it('offers personal files even when no worker or team space is available', async () => {
    renderDialog({
      open: true,
      'onUpdate:open': vi.fn(),
      kind: 'worker',
      ownerName: '',
      onConfirm: vi.fn(),
      onSendPersonalFile: vi.fn(),
    });
    await settle();
    expect(queryButton('我的文件')).not.toBeNull();
    expect(queryButton('工作空间')).toBeNull();
  });
});
