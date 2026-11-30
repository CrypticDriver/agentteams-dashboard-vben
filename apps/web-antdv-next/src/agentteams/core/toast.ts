/**
 * `sonner` 的 `toast` 的同签名替身，底层是 antdv-next 的 `message` /
 * `notification`（原版 `<Toaster position="top-right" richColors />`）。
 *
 * - 只有一行文案 → `message`（带 `id` 时同 id 原位更新）。
 * - 带 `description` 或 `action` → 右上角 `notification`：标题 = 文案，
 *   `action` 渲染成按钮，点击后关闭（回调里 `event.preventDefault()` 可保留）。
 * - `duration` 单位与 sonner 一致为毫秒，缺省 4000；`Infinity` = 不自动关闭。
 */
import type { VNode } from 'vue';

import { h } from 'vue';

import { Button, message, notification } from 'antdv-next';

export type ToastId = number | string;
export type ToastMessage = string | VNode;

export interface ToastAction {
  label: ToastMessage;
  onClick: (event: MouseEvent) => void;
}

export interface ToastOptions {
  action?: ToastAction;
  description?: ToastMessage;
  /** 毫秒。 */
  duration?: number;
  id?: ToastId;
  onAutoClose?: () => void;
  onDismiss?: () => void;
}

export interface ToastPromiseOptions<T> {
  error?: ((error: unknown) => ToastMessage) | ToastMessage;
  finally?: () => void;
  loading?: ToastMessage;
  success?: ((data: T) => ToastMessage) | ToastMessage;
}

type ToastType =
  | 'default'
  | 'error'
  | 'info'
  | 'loading'
  | 'success'
  | 'warning';

type ToastFn = (message: ToastMessage, options?: ToastOptions) => ToastId;

export interface Toast extends ToastFn {
  dismiss: (id?: ToastId) => ToastId | undefined;
  error: ToastFn;
  info: ToastFn;
  loading: ToastFn;
  message: ToastFn;
  promise: <T>(
    promise: (() => Promise<T>) | Promise<T>,
    options?: ToastPromiseOptions<T>,
  ) => ToastId | undefined;
  success: ToastFn;
  warning: ToastFn;
}

/** sonner 的缺省停留时间。 */
export const DEFAULT_TOAST_DURATION_MS = 4000;

let counter = 0;

function show(
  type: ToastType,
  content: ToastMessage,
  options: ToastOptions = {},
): ToastId {
  const id = options.id ?? `at-toast-${++counter}`;
  const ms =
    options.duration ??
    (type === 'loading' ? Infinity : DEFAULT_TOAST_DURATION_MS);
  // antdv-next 以秒计；0 = 不自动关闭。
  const seconds = Number.isFinite(ms) ? ms / 1000 : 0;
  const onClose = () => {
    options.onAutoClose?.();
    options.onDismiss?.();
  };

  const { action, description } = options;
  if (description !== undefined || action) {
    const open =
      type === 'default' || type === 'loading'
        ? notification.open
        : notification[type];
    open({
      actions: action
        ? h(
            Button,
            {
              // 两个汉字的按钮文案（「撤销」）不要被自动插空格。
              autoInsertSpace: false,
              onClick: (event: MouseEvent) => {
                action.onClick(event);
                if (!event.defaultPrevented) notification.destroy(id);
              },
              size: 'small',
              type: 'primary',
            },
            () => action.label,
          )
        : undefined,
      description,
      duration: seconds === 0 ? false : seconds,
      key: id,
      onClose,
      placement: 'topRight',
      title: content,
    });
    return id;
  }

  message.open({
    content,
    duration: seconds,
    key: id,
    onClose,
    type: type === 'default' ? undefined : type,
  });
  return id;
}

function dismiss(id?: ToastId): ToastId | undefined {
  message.destroy(id);
  notification.destroy(id);
  return id;
}

function resolve<T>(
  value: ((arg: T) => ToastMessage) | ToastMessage | undefined,
  arg: T,
): ToastMessage | undefined {
  return typeof value === 'function' ? value(arg) : value;
}

function promise<T>(
  input: (() => Promise<T>) | Promise<T>,
  options: ToastPromiseOptions<T> = {},
): ToastId | undefined {
  const id =
    options.loading === undefined
      ? undefined
      : show('loading', options.loading);
  const pending = typeof input === 'function' ? input() : input;
  pending
    .then(
      (data) => {
        const text = resolve(options.success, data);
        if (text !== undefined) show('success', text, { id });
        else if (id !== undefined) dismiss(id);
      },
      (error: unknown) => {
        const text = resolve(options.error, error);
        if (text !== undefined) show('error', text, { id });
        else if (id !== undefined) dismiss(id);
      },
    )
    .finally(() => options.finally?.());
  return id;
}

export const toast: Toast = Object.assign(
  (content: ToastMessage, options?: ToastOptions) =>
    show('default', content, options),
  {
    dismiss,
    error: (content: ToastMessage, options?: ToastOptions) =>
      show('error', content, options),
    info: (content: ToastMessage, options?: ToastOptions) =>
      show('info', content, options),
    loading: (content: ToastMessage, options?: ToastOptions) =>
      show('loading', content, options),
    message: (content: ToastMessage, options?: ToastOptions) =>
      show('default', content, options),
    promise,
    success: (content: ToastMessage, options?: ToastOptions) =>
      show('success', content, options),
    warning: (content: ToastMessage, options?: ToastOptions) =>
      show('warning', content, options),
  },
);
