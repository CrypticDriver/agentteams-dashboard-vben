import type { FileRef } from '@/lib/file-refs';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { cleanup, typeInto } from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ChatComposer from './chat-composer.vue';

vi.mock('./components/FileRefPickerDialog.vue', async () => {
  const { defineComponent, h } = await import('vue');
  return {
    default: defineComponent({
      props: {
        kind: { type: String, default: '' },
        onSendPersonalFile: { type: Function, default: undefined },
        open: { type: Boolean, default: false },
        ownerName: { type: String, default: '' },
      },
      emits: ['confirm', 'update:open'],
      setup(props, { emit }) {
        return () =>
          h(
            'div',
            {
              'data-testid': 'picker-mock',
              'data-kind': props.kind,
              'data-owner': props.ownerName,
            },
            [
              h(
                'button',
                {
                  onClick: () =>
                    props.onSendPersonalFile?.(new File(['hello'], 'mine.txt')),
                },
                '发送我的文件',
              ),
              h(
                'button',
                {
                  onClick: () =>
                    emit('confirm', [
                      { name: 'a.md', key: 'shared/a.md' },
                      { name: 'b.md', key: 'shared/b.md' },
                    ]),
                },
                '选引用',
              ),
            ],
          );
      },
    }),
  };
});

vi.mock('./voice-input.vue', async () => {
  const { h } = await import('vue');
  const VoiceMock = (
    props: { disabled?: boolean },
    { emit }: { emit: (_event: string, ..._args: unknown[]) => void },
  ) =>
    h(
      'span',
      { 'data-testid': 'voice-mock', 'data-disabled': props.disabled },
      [
        h('button', { onClick: () => emit('busyChange', true) }, '语音忙'),
        h(
          'button',
          { onClick: () => emit('transcript', '转写文本') },
          '语音出字',
        ),
      ],
    );
  VoiceMock.props = { disabled: { type: Boolean, default: false } };
  VoiceMock.emits = ['busyChange', 'transcript'];
  return { default: VoiceMock };
});

const wrappers: Array<{ unmount: () => void }> = [];

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

const MEMBERS = [
  { userId: '@worker:hs.example', displayName: 'worker' },
  { userId: '@wolf:hs.example', displayName: 'wolf' },
  { userId: '@manager:hs.example', displayName: 'manager' },
];

/** `controlled` 时父级照单全收 update:value（等价于原版测试里的 useState 宿主）。 */
function show(props: Record<string, unknown> = {}, controlled = false) {
  const handlers = {
    onSend: vi.fn(),
    onSlashCommand: vi.fn(),
    onMentionsChange: vi.fn(),
    onSubmitEdit: vi.fn(),
    onCancelEdit: vi.fn(),
    onRequestEditLast: vi.fn(),
    'onUpdate:value': vi.fn(),
  };
  const wrapper = mount(ChatComposer, {
    attachTo: document.body,
    props: {
      value: '',
      isSending: false,
      sendError: null,
      placeholder: '消息',
      disabled: false,
      ...handlers,
      ...props,
    },
  });
  wrappers.push(wrapper);
  if (controlled) {
    handlers['onUpdate:value'].mockImplementation((value: string) => {
      void wrapper.setProps({ value });
    });
  }
  return { wrapper, ...handlers, change: handlers['onUpdate:value'] };
}

function textbox(): HTMLTextAreaElement {
  const el = document.querySelector<HTMLTextAreaElement>('textarea');
  if (!el) throw new Error('找不到输入框');
  return el;
}

function accName(el: Element): string {
  return (el.getAttribute('aria-label') ?? el.textContent ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll('button')].filter(
    (el) => accName(el) === name,
  );
  if (found.length !== 1) {
    throw new Error(`按钮「${name}」应恰好一个，实际 ${found.length}`);
  }
  return found[0] as HTMLButtonElement;
}

function byTitle<T extends HTMLElement = HTMLElement>(title: string): T {
  const found = [...document.querySelectorAll<T>(`[title="${title}"]`)];
  if (found.length !== 1) {
    throw new Error(`title「${title}」应恰好一个，实际 ${found.length}`);
  }
  return found[0] as T;
}

function press(
  el: Element,
  init: KeyboardEventInit & { keyCode?: number },
): KeyboardEvent {
  const event = new KeyboardEvent('keydown', {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  el.dispatchEvent(event);
  return event;
}

function click(el: Element) {
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  );
}

function menuButtons(): HTMLButtonElement[] {
  return [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[data-chat-composer] .custom-scrollbar > button',
    ),
  ];
}

function selectedIndex(): number {
  return menuButtons().findIndex((el) => el.classList.contains('bg-accent'));
}

async function waitFor<T>(read: () => T, timeout = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      return read();
    } catch (error) {
      if (Date.now() - start > timeout) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

describe('chatComposer keyboard submission', () => {
  it('does not send when composition ends before the confirming Enter', () => {
    const { onSend } = show({ value: '你好啊hhh' });
    const input = textbox();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
    try {
      input.dispatchEvent(
        new CompositionEvent('compositionstart', { bubbles: true }),
      );
      press(input, { key: 'Enter', isComposing: false, keyCode: 13 });
      expect(onSend).not.toHaveBeenCalled();
      input.dispatchEvent(
        new CompositionEvent('compositionend', {
          bubbles: true,
          data: '哈哈哈',
        }),
      );
      press(input, { key: 'Enter', isComposing: false, keyCode: 13 });
      expect(onSend).not.toHaveBeenCalled();
      now.mockReturnValue(1101);
      press(input, { key: 'Enter' });
      expect(onSend).toHaveBeenCalledTimes(1);
    } finally {
      now.mockRestore();
    }
  });

  it.each([{ isComposing: true }, { keyCode: 229 }])(
    'does not send while confirming IME input: %j',
    (imeEvent) => {
      const { onSend } = show({ value: '你好' });
      const input = textbox();

      press(input, { key: 'Enter', ...imeEvent });
      expect(onSend).not.toHaveBeenCalled();

      press(input, { key: 'Enter', shiftKey: true });
      expect(onSend).not.toHaveBeenCalled();

      press(input, { key: 'Enter' });
      expect(onSend).toHaveBeenCalledTimes(1);
    },
  );
});

it('opens personal files without a Worker workspace and forwards the attachment', async () => {
  const upload = vi.fn();
  show({ onFileUpload: upload });
  click(byTitle('选择文件（我的文件或工作空间）'));
  await nextTick();
  click(button('发送我的文件'));
  expect(upload).toHaveBeenCalledWith(
    expect.objectContaining({ name: 'mine.txt', size: 5 }),
  );
});

describe('chatComposer Enter / Shift+Enter', () => {
  it('sends on Enter with the (empty) ref list and prevents the newline', () => {
    const { onSend } = show({ value: '你好' });
    const event = press(textbox(), { key: 'Enter' });
    expect(event.defaultPrevented).toBe(true);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith([]);
  });

  it('leaves Shift+Enter to the browser (newline, no send)', () => {
    const { onSend } = show({ value: '你好' });
    const event = press(textbox(), { key: 'Enter', shiftKey: true });
    expect(event.defaultPrevented).toBe(false);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('does not send blank text, and not while a send is in flight', async () => {
    const { onSend, wrapper } = show({ value: '   ' });
    const blank = press(textbox(), { key: 'Enter' });
    expect(blank.defaultPrevented).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
    expect(button('发送消息').disabled).toBe(true);

    await wrapper.setProps({ value: '有内容', isSending: true });
    press(textbox(), { key: 'Enter' });
    expect(onSend).not.toHaveBeenCalled();
    expect(button('发送消息').disabled).toBe(true);

    await wrapper.setProps({ isSending: false });
    expect(button('发送消息').disabled).toBe(false);
    click(button('发送消息'));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('blocks Enter and disables the input while voice input is busy', async () => {
    const { onSend } = show({ value: '草稿' });
    click(button('语音忙'));
    await nextTick();
    expect(textbox().disabled).toBe(true);
    expect(button('发送消息').disabled).toBe(true);
    const event = press(textbox(), { key: 'Enter' });
    expect(event.defaultPrevented).toBe(true);
    expect(onSend).not.toHaveBeenCalled();
  });

  it('appends a transcript after a separating space', async () => {
    const { change, wrapper } = show({ value: '草稿' });
    click(button('语音出字'));
    expect(change).toHaveBeenLastCalledWith('草稿 转写文本');
    await wrapper.setProps({ value: '草稿 ' });
    click(button('语音出字'));
    expect(change).toHaveBeenLastCalledWith('草稿 转写文本');
    await wrapper.setProps({ value: '' });
    click(button('语音出字'));
    expect(change).toHaveBeenLastCalledWith('转写文本');
  });
});

describe('chatComposer @mention menu', () => {
  it('lists matching members and reports no mentions on mount', () => {
    const { onMentionsChange } = show({ value: '@wo', members: MEMBERS });
    expect(menuButtons().map((el) => accName(el))).toEqual([
      'WOworker@worker:hs.example',
      'WOwolf@wolf:hs.example',
    ]);
    expect(selectedIndex()).toBe(0);
    expect(onMentionsChange).toHaveBeenCalledTimes(1);
    expect(onMentionsChange).toHaveBeenCalledWith([]);
  });

  it('cycles with ArrowDown / ArrowUp and inserts the highlighted member on Enter', async () => {
    const { change, onMentionsChange, onSend, onRequestEditLast } = show(
      { value: '@wo', members: MEMBERS },
      true,
    );
    const input = textbox();

    expect(press(input, { key: 'ArrowDown' }).defaultPrevented).toBe(true);
    await nextTick();
    expect(selectedIndex()).toBe(1);
    press(input, { key: 'ArrowDown' });
    await nextTick();
    expect(selectedIndex()).toBe(0);
    expect(press(input, { key: 'ArrowUp' }).defaultPrevented).toBe(true);
    await nextTick();
    expect(selectedIndex()).toBe(1);
    expect(onRequestEditLast).not.toHaveBeenCalled();

    const enter = press(input, { key: 'Enter' });
    expect(enter.defaultPrevented).toBe(true);
    expect(change).toHaveBeenLastCalledWith('@wolf ');
    expect(onSend).not.toHaveBeenCalled();
    await nextTick();
    expect(onMentionsChange).toHaveBeenLastCalledWith([
      { userId: '@wolf:hs.example', displayName: 'wolf', placeholder: '@wolf' },
    ]);
    expect(menuButtons()).toHaveLength(0);
    expect(input.value).toBe('@wolf ');
    await waitFor(() => {
      expect(document.activeElement).toBe(input);
      expect(input.selectionStart).toBe(6);
    });
  });

  it('inserts with Tab at the caret, keeping the text after it', async () => {
    const { change, onMentionsChange } = show(
      { value: 'hi @wor there', members: MEMBERS },
      true,
    );
    const input = textbox();
    input.setSelectionRange(7, 7);
    input.dispatchEvent(new Event('select', { bubbles: true }));
    await nextTick();
    expect(menuButtons().map((el) => accName(el))).toEqual([
      'WOworker@worker:hs.example',
    ]);

    const tab = press(input, { key: 'Tab' });
    expect(tab.defaultPrevented).toBe(true);
    expect(change).toHaveBeenLastCalledWith('hi @worker  there');
    await nextTick();
    expect(onMentionsChange).toHaveBeenLastCalledWith([
      {
        userId: '@worker:hs.example',
        displayName: 'worker',
        placeholder: '@worker',
      },
    ]);
    await waitFor(() => expect(input.selectionStart).toBe(11));
  });

  it('accumulates mentions across insertions', async () => {
    const { onMentionsChange, wrapper } = show(
      { value: '@wor', members: MEMBERS },
      true,
    );
    press(textbox(), { key: 'Enter' });
    await nextTick();
    typeInto(textbox(), '@worker @man');
    await nextTick();
    expect(wrapper.props('value')).toBe('@worker @man');
    expect(menuButtons().map((el) => accName(el))).toEqual([
      'MAmanager@manager:hs.example',
    ]);
    press(textbox(), { key: 'Enter' });
    await nextTick();
    expect(onMentionsChange).toHaveBeenLastCalledWith([
      {
        userId: '@worker:hs.example',
        displayName: 'worker',
        placeholder: '@worker',
      },
      {
        userId: '@manager:hs.example',
        displayName: 'manager',
        placeholder: '@manager',
      },
    ]);
  });

  it('closes on Escape, then Enter sends; typing re-opens it', async () => {
    const { onSend, onCancelEdit } = show({ value: '@wo', members: MEMBERS });
    const input = textbox();
    const escape = press(input, { key: 'Escape' });
    expect(escape.defaultPrevented).toBe(true);
    await nextTick();
    expect(menuButtons()).toHaveLength(0);
    expect(onCancelEdit).not.toHaveBeenCalled();

    press(input, { key: 'Enter' });
    expect(onSend).toHaveBeenCalledTimes(1);

    typeInto(input, '@wo');
    await nextTick();
    expect(menuButtons()).toHaveLength(2);
  });

  it('does not trigger inside a word or without members', async () => {
    const { onSend, wrapper } = show({ value: 'mail@wo', members: MEMBERS });
    expect(menuButtons()).toHaveLength(0);
    press(textbox(), { key: 'Enter' });
    expect(onSend).toHaveBeenCalledTimes(1);

    await wrapper.setProps({ value: '@wo', members: [] });
    expect(menuButtons()).toHaveLength(0);
  });

  it('picks with the mouse and closes on an outside mousedown', async () => {
    const { change } = show({ value: '@wo', members: MEMBERS });
    const second = menuButtons()[1] as HTMLButtonElement;
    second.dispatchEvent(new MouseEvent('mouseenter'));
    await nextTick();
    expect(selectedIndex()).toBe(1);

    document.body.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
    );
    await nextTick();
    expect(menuButtons()).toHaveLength(0);

    typeInto(textbox(), '@wo');
    await nextTick();
    const down = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
    });
    (menuButtons()[1] as HTMLButtonElement).dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(change).toHaveBeenLastCalledWith('@wolf ');
  });
});

describe('chatComposer slash commands', () => {
  it('lists every command for a bare slash and filters as the user types', async () => {
    const { wrapper } = show({ value: '/' });
    expect(menuButtons().map((el) => accName(el))).toEqual([
      '/help显示帮助信息',
      '/clear清空当前输入',
      '/members切换成员列表',
      '/me以动作形式发送 (如 /me 正在重启)',
      String.raw`/shrug追加 ¯\_(ツ)_/¯ 发送`,
      '/topic设置房间主题 (需参数)',
    ]);
    await wrapper.setProps({ value: '/to' });
    expect(menuButtons().map((el) => accName(el))).toEqual([
      '/topic设置房间主题 (需参数)',
    ]);
  });

  it('runs /help and /members immediately and clears the input', () => {
    const help = show({ value: '/he' });
    press(textbox(), { key: 'Enter' });
    expect(help.onSlashCommand).toHaveBeenCalledWith('help', '');
    expect(help.change).toHaveBeenLastCalledWith('');
    expect(help.onSend).not.toHaveBeenCalled();
    help.wrapper.unmount();

    const members = show({ value: '/mem' });
    press(textbox(), { key: 'Tab' });
    expect(members.onSlashCommand).toHaveBeenCalledWith('members', '');
    expect(members.change).toHaveBeenLastCalledWith('');
  });

  it('clears on /clear without reporting a command', () => {
    const { change, onSlashCommand, onSend } = show({ value: '/cl' });
    press(textbox(), { key: 'Enter' });
    expect(change).toHaveBeenLastCalledWith('');
    expect(onSlashCommand).not.toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
  });

  it('fills the prefix for commands that take arguments', async () => {
    const { change, onSlashCommand } = show({ value: '/' }, true);
    const input = textbox();
    for (let i = 0; i < 5; i++) {
      press(input, { key: 'ArrowDown' });
      await nextTick();
    }
    expect(selectedIndex()).toBe(5);
    press(input, { key: 'Enter' });
    expect(change).toHaveBeenLastCalledWith('/topic ');
    expect(onSlashCommand).not.toHaveBeenCalled();
    await nextTick();
    expect(menuButtons()).toHaveLength(0);
    await waitFor(() => expect(input.selectionStart).toBe(7));
  });

  it('wraps ArrowUp from the first command to the last', async () => {
    show({ value: '/' });
    press(textbox(), { key: 'ArrowUp' });
    await nextTick();
    expect(selectedIndex()).toBe(5);
  });
});

describe('chatComposer emoji short codes', () => {
  it('inserts the highlighted emoji on Enter', async () => {
    const { change, onSend } = show({ value: 'ok :smi' }, true);
    expect(menuButtons().map((el) => accName(el))).toEqual([
      '😄:smile:笑 开心 微笑',
      '😅:sweat_smile:尴尬 汗',
    ]);
    press(textbox(), { key: 'ArrowDown' });
    await nextTick();
    press(textbox(), { key: 'Enter' });
    expect(change).toHaveBeenLastCalledWith('ok 😅 ');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('needs whitespace before the colon', () => {
    show({ value: 'ok:smi' });
    expect(menuButtons()).toHaveLength(0);
  });
});

describe('chatComposer edit flow', () => {
  it('asks to edit the last message on ArrowUp only when empty', async () => {
    const { onRequestEditLast, wrapper } = show({ value: '' });
    const up = press(textbox(), { key: 'ArrowUp' });
    expect(up.defaultPrevented).toBe(true);
    expect(onRequestEditLast).toHaveBeenCalledTimes(1);

    await wrapper.setProps({ value: '有字' });
    const again = press(textbox(), { key: 'ArrowUp' });
    expect(again.defaultPrevented).toBe(false);
    expect(onRequestEditLast).toHaveBeenCalledTimes(1);
  });

  it('saves on Enter and cancels on Escape during an edit session', async () => {
    const initialText = '原文'.repeat(40);
    const { onSend, onSubmitEdit, onCancelEdit, onRequestEditLast, wrapper } =
      show({ value: '改后', editSession: { eventId: '$e1', initialText } });
    const input = textbox();
    expect(input.placeholder).toBe('编辑消息... (Enter 保存, Esc 取消)');
    expect(
      [...document.querySelectorAll('span')].some(
        (el) => el.textContent === initialText.slice(0, 60),
      ),
    ).toBe(true);
    expect(document.querySelector('[data-chat-send]')).toBeNull();
    expect(
      document.querySelector('[data-testid="voice-mock"]')?.dataset.disabled,
    ).toBe('true');

    const enter = press(input, { key: 'Enter' });
    expect(enter.defaultPrevented).toBe(true);
    expect(onSubmitEdit).toHaveBeenCalledWith('改后');
    expect(onSend).not.toHaveBeenCalled();

    press(input, { key: 'Enter', shiftKey: true });
    expect(onSubmitEdit).toHaveBeenCalledTimes(1);

    click(byTitle('保存编辑 (Enter)'));
    expect(onSubmitEdit).toHaveBeenCalledTimes(2);

    const escape = press(input, { key: 'Escape' });
    expect(escape.defaultPrevented).toBe(true);
    expect(onCancelEdit).toHaveBeenCalledTimes(1);
    click(byTitle('取消编辑 (Esc)'));
    expect(onCancelEdit).toHaveBeenCalledTimes(2);

    await wrapper.setProps({ value: '  ' });
    press(input, { key: 'Enter' });
    expect(onSubmitEdit).toHaveBeenCalledTimes(2);
    expect(onSend).not.toHaveBeenCalled();
    expect(byTitle<HTMLButtonElement>('保存编辑 (Enter)').disabled).toBe(true);

    await wrapper.setProps({ value: '' });
    press(input, { key: 'ArrowUp' });
    expect(onRequestEditLast).not.toHaveBeenCalled();
  });

  it('lets an open menu take Escape before the edit session does', async () => {
    const { onCancelEdit } = show({
      value: '/he',
      editSession: { eventId: '$e1', initialText: '原文' },
    });
    press(textbox(), { key: 'Escape' });
    await nextTick();
    expect(menuButtons()).toHaveLength(0);
    expect(onCancelEdit).not.toHaveBeenCalled();
    press(textbox(), { key: 'Escape' });
    expect(onCancelEdit).toHaveBeenCalledTimes(1);
  });
});

describe('chatComposer files', () => {
  function paste(files: File[]): Event {
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { files } });
    textbox().dispatchEvent(event);
    return event;
  }

  it('uploads pasted files instead of pasting them as text', async () => {
    const upload = vi.fn();
    const { wrapper } = show({ onFileUpload: upload });
    const files = [new File(['a'], 'a.png'), new File(['b'], 'b.png')];
    expect(paste(files).defaultPrevented).toBe(true);
    expect(upload.mock.calls.map((call) => call[0])).toEqual(files);

    expect(paste([]).defaultPrevented).toBe(false);

    await wrapper.setProps({ disabled: true });
    expect(paste(files).defaultPrevented).toBe(false);
    expect(upload).toHaveBeenCalledTimes(2);
  });

  it('leaves the paste alone when uploads are not wired', () => {
    show();
    expect(paste([new File(['a'], 'a.png')]).defaultPrevented).toBe(false);
    expect(
      document.querySelector('[title="选择文件（我的文件或工作空间）"]'),
    ).toBeNull();
  });

  it('uploads files chosen through the file input and resets it', async () => {
    const upload = vi.fn();
    const { wrapper } = show({ onFileUpload: upload });
    const input = document.querySelector<HTMLInputElement>(
      'input[type="file"]',
    ) as HTMLInputElement;
    expect(input.multiple).toBe(true);
    expect(input.accept).toBe('image/*,.pdf,.doc,.docx,.txt,.zip,.json,.csv');
    const file = new File(['x'], 'x.txt');
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [file],
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    expect(upload).toHaveBeenCalledWith(file);
    expect(input.value).toBe('');

    const uploadButton = byTitle<HTMLButtonElement>(
      '上传文件（也可直接粘贴或拖拽）',
    );
    expect(uploadButton.disabled).toBe(false);
    await wrapper.setProps({ isUploading: true });
    expect(uploadButton.disabled).toBe(true);
    expect(
      byTitle<HTMLButtonElement>('选择文件（我的文件或工作空间）').disabled,
    ).toBe(true);
  });

  it('attaches picked workspace refs once, sends them and clears the chips', async () => {
    const { onSend } = show({
      fileRefTarget: { kind: 'team', ownerName: 'alpha' },
    });
    expect(button('发送消息').disabled).toBe(true);
    click(byTitle('选择文件（我的文件或工作空间）'));
    await nextTick();
    const picker = document.querySelector('[data-testid="picker-mock"]');
    expect(picker?.dataset.kind).toBe('team');
    expect(picker?.dataset.owner).toBe('alpha');

    click(button('选引用'));
    click(button('选引用'));
    await nextTick();
    const chips = () => [
      ...document.querySelectorAll('[data-testid="composer-file-refs"] > span'),
    ];
    expect(chips().map((el) => accName(el))).toEqual(['a.md', 'b.md']);
    expect(button('发送消息').disabled).toBe(false);

    click(button('移除 a.md'));
    await nextTick();
    expect(chips().map((el) => accName(el))).toEqual(['b.md']);

    press(textbox(), { key: 'Enter' });
    const expected: FileRef[] = [{ name: 'b.md', key: 'shared/b.md' }];
    expect(onSend).toHaveBeenCalledWith(expected);
    await nextTick();
    expect(
      document.querySelector('[data-testid="composer-file-refs"]'),
    ).toBeNull();
  });
});

describe('chatComposer status', () => {
  it('shows the send error and the caller placeholder', async () => {
    const { wrapper } = show({ placeholder: '发消息给 alpha' });
    expect(textbox().placeholder).toBe('发消息给 alpha');
    expect(document.body.textContent).not.toContain('发送失败');
    await wrapper.setProps({ sendError: 'boom' });
    expect(
      [...document.querySelectorAll('p')].some(
        (el) => accName(el) === '发送失败: boom',
      ),
    ).toBe(true);
  });

  it('disables the input and the upload buttons when disabled', () => {
    show({ disabled: true, value: '草稿', onFileUpload: vi.fn() });
    expect(textbox().disabled).toBe(true);
    expect(
      byTitle<HTMLButtonElement>('上传文件（也可直接粘贴或拖拽）').disabled,
    ).toBe(true);
    expect(
      byTitle<HTMLButtonElement>('选择文件（我的文件或工作空间）').disabled,
    ).toBe(true);
    expect(
      document.querySelector('[data-testid="voice-mock"]')?.dataset.disabled,
    ).toBe('true');
  });

  it('snaps the textarea back when the parent rejects the input', async () => {
    show({ value: '固定' });
    typeInto(textbox(), '固定被拒绝');
    await nextTick();
    await nextTick();
    expect(textbox().value).toBe('固定');
  });
});
