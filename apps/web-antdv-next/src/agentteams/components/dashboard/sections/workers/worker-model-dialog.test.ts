import type { ModelSelectionOption } from '@/lib/model-catalog';

import {
  cleanup,
  mountHost,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { ApiError } from '@/lib/api-error';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkerModelDialog from './worker-model-dialog.vue';

const mocks = vi.hoisted(() => ({ updateWorkerMutate: vi.fn() }));

vi.mock('@/hooks/use-agentteams-mutations', async () => {
  const { ref } = await import('vue');
  return {
    useUpdateWorker: () => ({
      mutate: mocks.updateWorkerMutate,
      isPending: ref(false),
    }),
  };
});

const LONG_ALIAS = `team-chat-${'very-long-alias-'.repeat(4)}alias`;

function option(alias: string, providerName: string): ModelSelectionOption {
  return {
    alias,
    kind: 'configured',
    binding: {
      requestModelAlias: alias,
      routeName: `route-${alias}`,
      providerName,
      targetModel: `target-${alias}`,
      available: true,
    },
  };
}

const options: ModelSelectionOption[] = [
  option(LONG_ALIAS, 'provider-a'),
  option('alias-b', 'provider-a'),
  option('alias-c', 'provider-b'),
];

interface DialogProps {
  model?: string;
  modelProvider?: string;
  onOpenChange?: (open: boolean) => void;
  onSave?: (selection: { model: string; provider: string }) => Promise<void>;
  onSaved?: (result: { model: string; provider: string }) => void;
  providerHint?: string;
  saveLabel?: string;
  title?: string;
}

async function renderDialog(props: DialogProps = {}) {
  const has = (key: keyof DialogProps) => Object.hasOwn(props, key);
  mountHost({
    components: { WorkerModelDialog },
    setup: () => ({
      model: has('model') ? props.model : LONG_ALIAS,
      modelOptions: options,
      modelProvider: has('modelProvider') ? props.modelProvider : 'provider-a',
      onOpenChange: props.onOpenChange ?? (() => {}),
      onSave: props.onSave,
      onSaved: props.onSaved ?? (() => {}),
      providerHint: has('providerHint') ? props.providerHint : 'provider-a',
      saveLabel: props.saveLabel,
      title: props.title,
    }),
    template: `
      <WorkerModelDialog
        open
        worker-name="worker-with-a-long-name"
        :model="model"
        :model-provider="modelProvider"
        :provider-hint="providerHint"
        :model-options="modelOptions"
        :title="title"
        :save-label="saveLabel"
        :on-save="onSave"
        @update:open="onOpenChange"
        @saved="onSaved"
      />
    `,
  });
  await settle();
}

const providerInput = () =>
  must<HTMLInputElement>('input[aria-label="Provider"]');
const modelInput = () =>
  must<HTMLInputElement>('input[aria-label="请求模型别名"]');

async function openList(input: HTMLElement): Promise<HTMLElement> {
  input.dispatchEvent(new FocusEvent('focus'));
  await settle(0);
  const list =
    input.parentElement?.querySelector<HTMLElement>('[role="listbox"]');
  if (!list) throw new Error('候选列表没有打开');
  return list;
}

function optionTexts(list: HTMLElement): (null | string)[] {
  return [...list.querySelectorAll('[role="option"]')].map(
    (item) => item.textContent,
  );
}

function optionNamed(list: HTMLElement, name: string): Element {
  const found = [...list.querySelectorAll('[role="option"]')].find(
    (item) => item.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到候选：${name}`);
  return found;
}

// 候选项同时监听 mousedown 与 click；真实浏览器里 mousedown 后列表已收起，
// click 落不到候选项上。这里与原版 fireEvent.click 一致，只发一次 click。
function pick(option: Element): void {
  option.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true }),
  );
}

function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (item) => item.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

const mutationCallbacks = expect.objectContaining({
  onSuccess: expect.any(Function),
  onError: expect.any(Function),
});

describe('WorkerModelDialog', () => {
  afterEach(() => {
    cleanup();
    mocks.updateWorkerMutate.mockReset();
  });

  it('Provider 在上、Model 在下，两个都有候选下拉', async () => {
    await renderDialog();
    const provider = providerInput();
    const model = modelInput();
    expect(
      provider.compareDocumentPosition(model) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    expect(optionTexts(await openList(provider))).toEqual([
      '无 Provider（在服 + 在用）',
      'provider-a',
      'provider-b',
    ]);

    expect(optionTexts(await openList(model))).toEqual(['alias-b', LONG_ALIAS]);
  });

  it('选择 Provider 后 Model 候选只剩该 Provider 的模型', async () => {
    await renderDialog();
    pick(optionNamed(await openList(providerInput()), 'provider-b'));
    await settle();

    expect(optionTexts(await openList(modelInput()))).toEqual(['alias-c']);
  });

  it('换 Provider 时清空不兼容的旧 Model', async () => {
    await renderDialog();
    pick(optionNamed(await openList(providerInput()), 'provider-b'));
    await settle();
    expect(modelInput().value).toBe('');
  });

  it('provider 未改（只改 model）→ PUT body 不含 modelProvider', async () => {
    await renderDialog();
    typeInto(modelInput(), 'alias-b');
    await settle();
    userClick(button('保存'));

    expect(mocks.updateWorkerMutate).toHaveBeenCalledWith(
      {
        name: 'worker-with-a-long-name',
        data: { model: 'alias-b' },
      },
      mutationCallbacks,
    );
  });

  it('provider 真变化 → PUT body 成对带 modelProvider', async () => {
    await renderDialog({ model: 'alias-c', modelProvider: 'provider-a' });
    typeInto(providerInput(), 'provider-b');
    await settle();
    typeInto(modelInput(), 'alias-c');
    await settle();
    userClick(button('保存'));

    expect(mocks.updateWorkerMutate).toHaveBeenCalledWith(
      {
        name: 'worker-with-a-long-name',
        data: { model: 'alias-c', modelProvider: 'provider-b' },
      },
      mutationCallbacks,
    );
  });

  it('无初始 provider 时选模型自动跟随绑定 provider 并成对下发', async () => {
    await renderDialog({
      model: '',
      modelProvider: undefined,
      providerHint: undefined,
    });
    pick(optionNamed(await openList(modelInput()), LONG_ALIAS));
    await settle();
    userClick(button('保存'));

    expect(mocks.updateWorkerMutate).toHaveBeenCalledWith(
      {
        name: 'worker-with-a-long-name',
        data: { model: LONG_ALIAS, modelProvider: 'provider-a' },
      },
      mutationCallbacks,
    );
  });

  it('502 时弹窗内显示服务端 message，而不是裸 API Error', async () => {
    const consoleError = vi
      .spyOn(console, 'error')
      .mockImplementation(() => {});
    mocks.updateWorkerMutate.mockImplementation((_variables, callbacks) => {
      callbacks?.onError?.(
        new ApiError(
          'API Error 502: {"message":"上游返回了 HTML 页面而非 API 数据","upstream_status":502}',
          502,
          '/workers/worker-with-a-long-name',
        ),
      );
    });
    await renderDialog();
    typeInto(modelInput(), 'alias-b');
    await settle();
    userClick(button('保存'));
    await settle();

    const alert = must('[role="alert"]');
    expect(alert.textContent).toContain(
      '服务器错误 (502): 上游返回了 HTML 页面而非 API 数据',
    );
    expect(alert.textContent).not.toContain('API Error 502: {"message"');
    // 诊断行只含 model/provider，不含 token。
    expect(alert.textContent).toContain('"model":"alias-b"');
    consoleError.mockRestore();
  });

  it('有 onSave 时进入批量模式：不发 PUT，保存回调并关闭', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onOpenChange = vi.fn();
    const onSaved = vi.fn();
    await renderDialog({
      title: '批量设置模型 - Leader 批',
      saveLabel: '应用',
      model: 'alias-c',
      modelProvider: 'provider-a',
      onSave,
      onOpenChange,
      onSaved,
    });

    expect(
      queryAll('h2').some(
        (item) => item.textContent?.trim() === '批量设置模型 - Leader 批',
      ),
    ).toBe(true);
    expect(button('应用')).toBeTruthy();

    typeInto(modelInput(), 'alias-b');
    await settle();
    userClick(button('应用'));

    await vi.waitFor(() =>
      expect(onSave).toHaveBeenCalledWith({
        provider: 'provider-a',
        model: 'alias-b',
      }),
    );
    expect(mocks.updateWorkerMutate).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(onSaved).toHaveBeenCalledWith({
      model: 'alias-b',
      provider: 'provider-a',
    });
  });

  it('批量模式保存失败：留在弹窗内显示错误，不关闭', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('批量刷写失败'));
    const onOpenChange = vi.fn();
    await renderDialog({ onSave, onOpenChange });

    typeInto(modelInput(), 'alias-b');
    await settle();
    userClick(button('保存'));

    await vi.waitFor(() =>
      expect(must('[role="alert"]').textContent).toContain('批量刷写失败'),
    );
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(mocks.updateWorkerMutate).not.toHaveBeenCalled();
  });

  it('DialogContent 无固定像素宽度且带横向防溢出兜底', async () => {
    await renderDialog();
    const content = query('[data-slot="dialog-content"]');
    expect(content).not.toBeNull();
    const className = content?.className ?? '';
    expect(className).toContain('overflow-x-hidden');
    expect(className).toContain('overflow-y-auto');
    expect(className).toContain('min-w-0');
    expect(className).toContain('sm:max-w-md');
  });
});
