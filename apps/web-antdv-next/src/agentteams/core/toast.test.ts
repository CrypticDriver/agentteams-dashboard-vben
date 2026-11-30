import type { VNode } from 'vue';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_TOAST_DURATION_MS, toast } from './toast';

interface MessageArgs {
  content: unknown;
  duration: number;
  key: number | string;
  onClose: () => void;
  type?: string;
}

interface NotificationArgs {
  actions?: VNode;
  description?: unknown;
  duration: false | number;
  key: number | string;
  onClose: () => void;
  placement: string;
  title: unknown;
}

const antd = vi.hoisted(() => ({
  Button: { name: 'MockButton' },
  message: {
    destroy: vi.fn<(key?: number | string) => void>(),
    open: vi.fn<(args: MessageArgs) => void>(),
  },
  notification: {
    destroy: vi.fn<(key?: number | string) => void>(),
    error: vi.fn<(args: NotificationArgs) => void>(),
    info: vi.fn<(args: NotificationArgs) => void>(),
    open: vi.fn<(args: NotificationArgs) => void>(),
    success: vi.fn<(args: NotificationArgs) => void>(),
    warning: vi.fn<(args: NotificationArgs) => void>(),
  },
}));

vi.mock('antdv-next', () => antd);

function lastMessage(): MessageArgs {
  const call = antd.message.open.mock.calls.at(-1);
  if (!call) throw new Error('message.open was not called');
  return call[0];
}

function onlyCall(mock: typeof antd.notification.open): NotificationArgs {
  expect(mock).toHaveBeenCalledTimes(1);
  return (mock.mock.calls[0] as [NotificationArgs])[0];
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('单行文案 → message', () => {
  it.each([
    ['toast()', (text: string) => toast(text), undefined],
    ['toast.message', (text: string) => toast.message(text), undefined],
    ['toast.success', (text: string) => toast.success(text), 'success'],
    ['toast.error', (text: string) => toast.error(text), 'error'],
    ['toast.info', (text: string) => toast.info(text), 'info'],
    ['toast.warning', (text: string) => toast.warning(text), 'warning'],
  ])('%s', (_name, call, type) => {
    const id = call('已保存');
    const args = lastMessage();
    expect(args.content).toBe('已保存');
    expect(args.type).toBe(type);
    expect(args.duration).toBe(DEFAULT_TOAST_DURATION_MS / 1000);
    expect(args.key).toBe(id);
    expect(antd.notification.open).not.toHaveBeenCalled();
  });

  it('duration 毫秒 → 秒；Infinity → 0（不自动关闭）', () => {
    toast.info('a', { duration: 1500 });
    expect(lastMessage().duration).toBe(1.5);
    toast.info('b', { duration: Infinity });
    expect(lastMessage().duration).toBe(0);
  });

  it('loading 缺省不自动关闭，可显式给时长', () => {
    toast.loading('处理中');
    expect(lastMessage()).toMatchObject({ duration: 0, type: 'loading' });
    toast.loading('处理中', { duration: 2000 });
    expect(lastMessage().duration).toBe(2);
  });

  it('每次生成不同的 id；给了 id 就用它（同 id 原位更新）', () => {
    const first = toast('a');
    const second = toast('b');
    expect(first).not.toBe(second);

    expect(toast.loading('上传中', { id: 'upload' })).toBe('upload');
    expect(lastMessage().key).toBe('upload');
    expect(toast.success('上传完成', { id: 'upload' })).toBe('upload');
    expect(lastMessage()).toMatchObject({ key: 'upload', type: 'success' });
  });

  it('关闭时依次调 onAutoClose 与 onDismiss', () => {
    const onAutoClose = vi.fn<() => void>();
    const onDismiss = vi.fn<() => void>();
    toast('x', { onAutoClose, onDismiss });
    lastMessage().onClose();
    expect(onAutoClose).toHaveBeenCalledTimes(1);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('带 description / action → notification', () => {
  it.each([
    ['success', antd.notification.success],
    ['error', antd.notification.error],
    ['info', antd.notification.info],
    ['warning', antd.notification.warning],
  ] as const)('toast.%s 走同名的 notification 方法', (type, mock) => {
    const id = toast[type]('标题', { description: '详情' });
    const args = onlyCall(mock);
    expect(args).toMatchObject({
      description: '详情',
      duration: DEFAULT_TOAST_DURATION_MS / 1000,
      key: id,
      placement: 'topRight',
      title: '标题',
    });
    expect(args.actions).toBeUndefined();
    expect(antd.message.open).not.toHaveBeenCalled();
  });

  it('无类型与 loading 走 notification.open', () => {
    toast('标题', { description: '详情' });
    expect(onlyCall(antd.notification.open).title).toBe('标题');
    antd.notification.open.mockClear();
    toast.loading('标题', { description: '详情' });
    // loading 缺省不自动关闭 → duration false。
    expect(onlyCall(antd.notification.open).duration).toBe(false);
  });

  it('Infinity → duration false', () => {
    toast.error('标题', { description: '详情', duration: Infinity });
    expect(onlyCall(antd.notification.error).duration).toBe(false);
  });

  it('只有 action 没有 description 也走 notification，action 渲染成按钮', () => {
    const onClick = vi.fn<(event: MouseEvent) => void>();
    const id = toast.success('已删除', { action: { label: '撤销', onClick } });
    const args = onlyCall(antd.notification.success);
    const button = args.actions;
    expect(button?.type).toBe(antd.Button);

    const props = button?.props as { onClick: (event: MouseEvent) => void };
    props.onClick(new MouseEvent('click'));
    expect(onClick).toHaveBeenCalledTimes(1);
    // 点击后关闭该通知。
    expect(antd.notification.destroy).toHaveBeenCalledWith(id);
  });

  it('action 回调里 preventDefault 则不关闭', () => {
    toast('标题', {
      action: {
        label: '重试',
        onClick: (event) => event.preventDefault(),
      },
    });
    const props = onlyCall(antd.notification.open).actions?.props as {
      onClick: (event: MouseEvent) => void;
    };
    props.onClick(new MouseEvent('click', { cancelable: true }));
    expect(antd.notification.destroy).not.toHaveBeenCalled();
  });
});

describe('toast.dismiss', () => {
  it('同时关 message 与 notification', () => {
    expect(toast.dismiss('abc')).toBe('abc');
    expect(antd.message.destroy).toHaveBeenCalledWith('abc');
    expect(antd.notification.destroy).toHaveBeenCalledWith('abc');
  });

  it('不给 id 关全部', () => {
    expect(toast.dismiss()).toBeUndefined();
    expect(antd.message.destroy).toHaveBeenCalledWith(undefined);
    expect(antd.notification.destroy).toHaveBeenCalledWith(undefined);
  });
});

describe('toast.promise', () => {
  it('loading → success 原位更新，success 可为函数', async () => {
    const onFinally = vi.fn<() => void>();
    const id = toast.promise(Promise.resolve(3), {
      finally: onFinally,
      loading: '保存中',
      success: (count) => `已保存 ${count} 项`,
    });
    expect(lastMessage()).toMatchObject({
      content: '保存中',
      duration: 0,
      key: id,
      type: 'loading',
    });

    await flush();
    expect(lastMessage()).toMatchObject({
      content: '已保存 3 项',
      key: id,
      type: 'success',
    });
    expect(onFinally).toHaveBeenCalledTimes(1);
  });

  it('失败时显示 error，error 可为函数；不产生未处理的拒绝', async () => {
    const id = toast.promise(() => Promise.reject(new Error('boom')), {
      error: (error) => `失败：${(error as Error).message}`,
      loading: '保存中',
    });
    await flush();
    expect(lastMessage()).toMatchObject({
      content: '失败：boom',
      key: id,
      type: 'error',
    });
  });

  it('没有对应文案时只把 loading 关掉', async () => {
    const id = toast.promise(Promise.resolve(1), { loading: '保存中' });
    await flush();
    expect(antd.message.open).toHaveBeenCalledTimes(1);
    expect(antd.message.destroy).toHaveBeenCalledWith(id);
  });

  it('不给 loading 时不返回 id，结果照常提示', async () => {
    const id = toast.promise(Promise.resolve('x'), { success: '完成' });
    expect(id).toBeUndefined();
    expect(antd.message.open).not.toHaveBeenCalled();
    await flush();
    expect(lastMessage()).toMatchObject({ content: '完成', type: 'success' });
  });
});
