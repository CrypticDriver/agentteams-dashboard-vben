import type { ModelSelectionOption } from '@/lib/model-catalog';

import type { WorkerEditForm } from './worker-edit-dialog';

import { ref } from 'vue';

import {
  cleanup,
  mountHost,
  must,
  query,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { TooltipProvider } from '@/components/ui/tooltip';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkerEditDialog from './worker-edit-dialog.vue';

// 与原版一致：技能 / MCP 选择器与网关探测卡替换为空组件。
// Dialog / Select 用真实封装（原版把它们替换成了原生元素）：
// 运行时的「当前值」读触发器里显示的选中项文本。
vi.mock('@/components/dashboard/sections/skills/skill-selector.vue', () => ({
  default: { inheritAttrs: false, render: () => null },
}));

vi.mock('@/components/dashboard/sections/mcps/mcp-selector.vue', () => ({
  default: { inheritAttrs: false, render: () => null },
}));

vi.mock('./worker-gateway-probe.vue', () => ({
  default: { inheritAttrs: false, render: () => null },
}));

function boundOption(
  alias: string,
  providerName: string,
): ModelSelectionOption {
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

const MODEL_OPTIONS: ModelSelectionOption[] = [
  boundOption('team-chat', 'provider-a'),
  boundOption('alias-b', 'provider-b'),
  { alias: 'qwen3.6-plus', kind: 'builtin' },
];

async function renderHarness(options: {
  initial: WorkerEditForm;
  modelProvider?: string;
  onSubmit: (form: WorkerEditForm) => void;
}) {
  mountHost({
    components: { TooltipProvider, WorkerEditDialog },
    setup: () => {
      const value = ref<WorkerEditForm>(options.initial);
      return {
        value,
        workerName: options.initial.name ?? 'worker-1',
        modelOptions: MODEL_OPTIONS,
        modelProvider: options.modelProvider,
        setValue: (next: WorkerEditForm) => {
          value.value = next;
        },
        submit: () => options.onSubmit(value.value),
      };
    },
    template: `
      <TooltipProvider>
        <WorkerEditDialog
          open
          :worker-name="workerName"
          :value="value"
          :is-pending="false"
          :model-options="modelOptions"
          :model-provider="modelProvider"
          @update:value="setValue"
          @submit="submit"
        />
      </TooltipProvider>
    `,
  });
  await settle();
}

const providerInput = () =>
  must<HTMLInputElement>('input[aria-label="Provider"]');
const modelInput = () =>
  must<HTMLInputElement>('input[aria-label="请求模型别名"]');

/** 等价于原版 chooseOption：focus 输入框后在候选项上 mouseDown。 */
async function chooseOption(input: HTMLElement, name: string) {
  input.dispatchEvent(new FocusEvent('focus'));
  await settle(0);
  const option = [
    ...(input.parentElement?.querySelectorAll('[role="option"]') ?? []),
  ].find((item) => item.textContent?.trim() === name);
  if (!option) throw new Error(`找不到候选：${name}`);
  option.dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
  );
  await settle(0);
}

function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

/** 运行时下拉是编辑弹窗里唯一的 Select。 */
const runtimeTrigger = () =>
  must<HTMLButtonElement>(
    'button[role="combobox"][data-slot="select-trigger"]',
  );
const runtimeValue = () =>
  must('[data-slot="select-value"]').textContent?.trim();

const bodyText = () => document.body.textContent ?? '';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('WorkerEditDialog 运行时切换暂禁', () => {
  it('运行时下拉置灰且保留原值，保存仍提交原 runtime', async () => {
    const onSubmit = vi.fn((_form: WorkerEditForm) => {});
    await renderHarness({
      initial: { name: 'worker-1', runtime: 'qwenpaw' },
      onSubmit,
    });

    const trigger = runtimeTrigger();
    expect(trigger.disabled).toBe(true);
    expect(runtimeValue()).toBe('QwenPaw');

    // 禁用态下改值不生效（下拉打不开，表单 runtime 保持原值）
    userClick(trigger);
    await settle();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(query('[role="option"][data-value="hermes"]')).toBeNull();
    expect(runtimeValue()).toBe('QwenPaw');

    button('保存').click();
    await settle(0);
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0].runtime).toBe('qwenpaw');
  });

  it('展示「运行时切换暂不可用」说明', async () => {
    await renderHarness({
      initial: { name: 'worker-1', runtime: 'openclaw' },
      onSubmit: () => {},
    });
    expect(
      queryAll('p').some(
        (el) =>
          el.textContent?.trim() ===
          '运行时切换暂不可用（上游运行时适配尚未就绪）',
      ),
    ).toBe(true);
  });

  it('CoPaw 存量提示与升级说明保留', async () => {
    await renderHarness({
      initial: { name: 'worker-1', runtime: 'copaw' },
      onSubmit: () => {},
    });

    expect(runtimeTrigger().disabled).toBe(true);
    expect(runtimeValue()).toBe('CoPaw（存量，请升级到 QwenPaw）');
    expect(query('[aria-label="CoPaw 升级说明"]')).not.toBeNull();
    expect(bodyText()).toMatch(/CoPaw 已停止新建/);
  });

  it('非可建运行时（openhuman）也显示当前值', async () => {
    await renderHarness({
      initial: { name: 'worker-1', runtime: 'openhuman' },
      onSubmit: () => {},
    });

    expect(runtimeValue()).toBe('OpenHuman（存量）');
  });
});

describe('WorkerEditDialog Provider → Model（未改不写回）', () => {
  it('Provider 在 Model 之前，且显示控制器现值', async () => {
    await renderHarness({
      initial: { name: 'worker-1', runtime: 'qwenpaw', model: 'team-chat' },
      modelProvider: 'provider-a',
      onSubmit: () => {},
    });

    const provider = providerInput();
    const model = modelInput();
    expect(provider.value).toBe('provider-a');
    expect(
      provider.compareDocumentPosition(model) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('Provider 未改 → 表单不带 modelProvider', async () => {
    const onSubmit = vi.fn((_form: WorkerEditForm) => {});
    await renderHarness({
      initial: { name: 'worker-1', runtime: 'qwenpaw', model: 'team-chat' },
      modelProvider: 'provider-a',
      onSubmit,
    });

    await chooseOption(modelInput(), 'team-chat');
    button('保存').click();
    await settle(0);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0].modelProvider).toBeUndefined();
  });

  it('Provider 改后 → 表单一并带上 modelProvider', async () => {
    const onSubmit = vi.fn((_form: WorkerEditForm) => {});
    await renderHarness({
      initial: { name: 'worker-1', runtime: 'qwenpaw', model: 'team-chat' },
      modelProvider: 'provider-a',
      onSubmit,
    });

    await chooseOption(providerInput(), 'provider-b');
    await chooseOption(modelInput(), 'alias-b');
    button('保存').click();
    await settle(0);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      model: 'alias-b',
      modelProvider: 'provider-b',
    });
  });
});
