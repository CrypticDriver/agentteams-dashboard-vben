import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref } from 'vue';

import { cleanup, typeInto } from '@/components/ui/_shared/test-helpers';
import { decodeSpeechRecording } from '@/lib/speech-audio';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ChatComposer from './chat-composer.vue';

vi.mock('@/lib/speech-audio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/speech-audio')>()),
  decodeSpeechRecording: vi
    .fn()
    .mockResolvedValue(new Float32Array([0.1, 0.2])),
}));

class FakeWorker {
  static instances: FakeWorker[] = [];
  onerror: (() => void) | null = null;
  onmessage: ((_event: { data: unknown }) => void) | null = null;
  postMessage = vi.fn();
  terminate = vi.fn();
  constructor() {
    FakeWorker.instances.push(this);
  }
}
class FakeRecorder {
  static instances: FakeRecorder[] = [];
  mimeType = 'audio/webm';
  ondataavailable: ((_event: { data: Blob }) => void) | null = null;
  onerror: (() => void) | null = null;
  onstop: (() => void) | null = null;
  state = 'inactive';
  constructor() {
    FakeRecorder.instances.push(this);
  }
  static isTypeSupported = () => true;
  start() {
    this.state = 'recording';
  }
  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({
      data: new Blob(['audio'], { type: this.mimeType }),
    });
    queueMicrotask(() => this.onstop?.());
  }
}

const stopTrack = vi.fn();
const getUserMedia = vi.fn();
const onSend = vi.fn();
const originalMedia = navigator.mediaDevices;

const Composer = defineComponent({
  props: { roomId: { type: String, default: 'room-a' } },
  setup(props) {
    const value = ref('@worker 原有草稿');
    return () =>
      h(ChatComposer, {
        roomId: props.roomId,
        value: value.value,
        'onUpdate:value': (next: string) => {
          value.value = next;
        },
        onSend,
        disabled: false,
        placeholder: '消息',
        isSending: false,
        sendError: null,
      });
  },
});

const wrappers: Array<{ unmount: () => void }> = [];

function render(props: { roomId?: string } = {}) {
  const wrapper = mount(Composer, { attachTo: document.body, props });
  wrappers.push(wrapper);
  return wrapper;
}

beforeEach(() => {
  FakeWorker.instances = [];
  FakeRecorder.instances = [];
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('MediaRecorder', FakeRecorder);
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ dashscopeAvailable: false })),
  );
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
  getUserMedia.mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] });
});
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: originalMedia,
  });
});

function accName(el: Element): string {
  return (el.getAttribute('aria-label') ?? el.textContent ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function getByRole<T extends HTMLElement = HTMLElement>(
  selector: string,
  name: string,
): T {
  const found = [...document.querySelectorAll<T>(selector)].filter(
    (el) => accName(el) === name,
  );
  if (found.length !== 1) {
    throw new Error(`「${name}」应恰好一个，实际 ${found.length}`);
  }
  return found[0] as T;
}

function button(name: string): HTMLButtonElement {
  return getByRole<HTMLButtonElement>('button', name);
}

function textbox(): HTMLTextAreaElement {
  const el = document.querySelector<HTMLTextAreaElement>('textarea');
  if (!el) throw new Error('找不到输入框');
  return el;
}

function alertText(): string {
  const el = document.querySelector('[role="alert"]');
  if (!el) throw new Error('没有 alert');
  return el.textContent ?? '';
}

function click(el: Element) {
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  );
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

/** 等价于 `await act(async () => fn())`：跑完回调后把微任务与渲染冲干净。 */
async function act(fn: () => unknown = () => {}) {
  await fn();
  for (let i = 0; i < 5; i++) await Promise.resolve();
  await nextTick();
}

function workerAt(index: number): FakeWorker {
  const worker = FakeWorker.instances[index];
  if (!worker) throw new Error(`没有第 ${index} 个 worker`);
  return worker;
}

function recorderAt(index: number): FakeRecorder {
  const recorder = FakeRecorder.instances[index];
  if (!recorder) throw new Error(`没有第 ${index} 个 recorder`);
  return recorder;
}

async function recordAndFinish() {
  click(button('开始语音输入'));
  await waitFor(() => button('完成录音'));
  click(button('完成录音'));
  await waitFor(() =>
    expect(FakeWorker.instances[0]?.postMessage).toHaveBeenCalled(),
  );
}

describe('voice input in the composer', () => {
  it('loads no model initially, appends editable text and sends only on user action', async () => {
    render();
    expect(FakeWorker.instances).toHaveLength(0);
    await recordAndFinish();
    expect(workerAt(0).postMessage.mock.calls[0]?.[0]).toMatchObject({
      language: 'zh',
    });
    expect(stopTrack).toHaveBeenCalled();
    expect(button('发送消息').disabled).toBe(true);
    await act(() =>
      workerAt(0).onmessage?.({
        data: { type: 'result', text: '檢查 Nacos 配置。' },
      }),
    );
    await waitFor(() =>
      expect(textbox().value).toBe('@worker 原有草稿 检查 Nacos 配置。'),
    );
    expect(onSend).not.toHaveBeenCalled();
    typeInto(textbox(), '修改后的文字');
    await nextTick();
    click(button('发送消息'));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('cancels recognition and ignores late results after switching rooms', async () => {
    const wrapper = render();
    await recordAndFinish();
    const worker = workerAt(0);
    await wrapper.setProps({ roomId: 'room-b' });
    expect(worker.terminate).toHaveBeenCalled();
    await act(() =>
      worker.onmessage?.({ data: { type: 'result', text: '旧房间结果' } }),
    );
    expect(textbox().value).toBe('@worker 原有草稿');
    expect(onSend).not.toHaveBeenCalled();
  });

  it('cancels a pending permission request and releases a late microphone stream', async () => {
    let resolve!: (_value: unknown) => void;
    getUserMedia.mockReturnValueOnce(
      new Promise((done) => {
        resolve = done;
      }),
    );
    render();
    click(button('开始语音输入'));
    click(await waitFor(() => button('取消语音输入')));
    await act(() => resolve({ getTracks: () => [{ stop: stopTrack }] }));
    expect(stopTrack).toHaveBeenCalled();
    expect(FakeRecorder.instances).toHaveLength(0);
    expect(textbox().value).toBe('@worker 原有草稿');
  });

  it('keeps the draft on permission and recognition failures', async () => {
    getUserMedia.mockRejectedValueOnce(
      new DOMException('denied', 'NotAllowedError'),
    );
    render();
    click(button('开始语音输入'));
    expect(await waitFor(() => alertText())).toContain('麦克风');
    await recordAndFinish();
    await act(() =>
      workerAt(0).onmessage?.({ data: { type: 'error', error: '识别失败' } }),
    );
    expect(alertText()).toContain('识别失败');
    expect(textbox().value).toBe('@worker 原有草稿');
  });

  it('stops an active microphone when cancelled without starting recognition', async () => {
    render();
    click(button('开始语音输入'));
    await waitFor(() => button('完成录音'));
    click(button('取消语音输入'));
    expect(stopTrack).toHaveBeenCalled();
    expect(recorderAt(0).state).toBe('inactive');
    expect(FakeWorker.instances).toHaveLength(0);
    expect(textbox().value).toBe('@worker 原有草稿');
  });

  it('finishes recording at 60 seconds', async () => {
    vi.useFakeTimers();
    render();
    click(button('开始语音输入'));
    await act();
    expect(recorderAt(0).state).toBe('recording');
    await act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(recorderAt(0).state).toBe('inactive');
    expect(stopTrack).toHaveBeenCalled();
    expect(workerAt(0).postMessage).toHaveBeenCalled();
    expect(onSend).not.toHaveBeenCalled();
  });

  it('explains HTTPS before asking for the microphone', async () => {
    vi.stubGlobal('isSecureContext', false);
    render();
    click(button('开始语音输入'));
    expect(await waitFor(() => alertText())).toContain('HTTPS');
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('uses the paid service only after explicit selection, without starting a local worker', async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json({ dashscopeAvailable: true }))
      .mockResolvedValueOnce(Response.json({ text: '百煉轉寫' }));
    render();
    click(button('语音设置'));
    await waitFor(() =>
      expect(
        getByRole<HTMLOptionElement>('option', '百炼（按量付费）').disabled,
      ).toBe(false),
    );
    const select = getByRole<HTMLSelectElement>('select', '语音识别方式');
    select.value = 'dashscope';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    select.dispatchEvent(
      new KeyboardEvent('keydown', {
        bubbles: true,
        cancelable: true,
        key: 'Escape',
      }),
    );
    await nextTick();
    click(button('开始语音输入'));
    click(await waitFor(() => button('完成录音')));
    await waitFor(() =>
      expect(textbox().value).toBe('@worker 原有草稿 百炼转写'),
    );
    expect(FakeWorker.instances).toHaveLength(0);
    expect(vi.mocked(fetch).mock.calls[1]?.[1]).toMatchObject({
      method: 'POST',
      headers: { 'Content-Type': 'audio/wav' },
    });
    expect(onSend).not.toHaveBeenCalled();
    expect(decodeSpeechRecording).toHaveBeenCalled();
  });
});
