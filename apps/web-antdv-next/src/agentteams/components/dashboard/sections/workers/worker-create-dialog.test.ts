import type { CreateWorkerRequest } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerCreateDialog from './worker-create-dialog.vue';

// 与原版一致：技能 / MCP 选择器与本组用例无关，替换为空组件。
// Dialog / Select 用真实封装（原版把它们替换成了原生元素）。
vi.mock('@/components/dashboard/sections/skills/skill-selector.vue', () => ({
  default: { inheritAttrs: false, render: () => null },
}));

vi.mock('@/components/dashboard/sections/mcps/mcp-selector.vue', () => ({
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

const components = { TooltipProvider, WorkerCreateDialog };

const DEFAULT_VALUE: CreateWorkerRequest = {
  name: 'worker-1',
  runtime: 'openclaw',
};

/** 受控值不回写（等价于原版 renderDialog：onChange 只记录）。 */
async function renderDialog(value: CreateWorkerRequest = DEFAULT_VALUE) {
  const onChange = vi.fn((_next: unknown) => {});
  const onSubmit = vi.fn(() => {});
  mountHost({
    components,
    setup: () => ({ value, onChange, onSubmit, modelOptions: MODEL_OPTIONS }),
    template: `
      <TooltipProvider>
        <WorkerCreateDialog
          open
          :value="value"
          :is-pending="false"
          :model-options="modelOptions"
          @update:value="onChange"
          @submit="onSubmit()"
        />
      </TooltipProvider>
    `,
  });
  await settle();
  return { onChange, onSubmit };
}

/** 受控值回写（等价于原版 Harness）。 */
async function renderHarness(
  initial: CreateWorkerRequest,
  onSubmit: (form: CreateWorkerRequest) => void,
) {
  mountHost({
    components,
    setup: () => {
      const value = ref<CreateWorkerRequest>(initial);
      return {
        value,
        modelOptions: MODEL_OPTIONS,
        setValue: (next: CreateWorkerRequest) => {
          value.value = next;
        },
        submit: () => onSubmit(value.value),
      };
    },
    template: `
      <TooltipProvider>
        <WorkerCreateDialog
          open
          :value="value"
          :is-pending="false"
          :model-options="modelOptions"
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

async function openList(input: HTMLElement): Promise<HTMLElement> {
  input.dispatchEvent(new FocusEvent('focus'));
  await settle(0);
  const list =
    input.parentElement?.querySelector<HTMLElement>('[role="listbox"]');
  if (!list) throw new Error('候选列表没有打开');
  return list;
}

function optionNamed(list: HTMLElement, name: string): Element | undefined {
  return [...list.querySelectorAll('[role="option"]')].find(
    (item) => item.textContent?.trim() === name,
  );
}

/** 等价于原版 chooseOption：focus 输入框后在候选项上 mouseDown。 */
async function chooseOption(input: HTMLElement, name: string) {
  const option = optionNamed(await openList(input), name);
  if (!option) throw new Error(`找不到候选：${name}`);
  option.dispatchEvent(
    new MouseEvent('mousedown', { bubbles: true, cancelable: true }),
  );
  await settle(0);
}

function findButton(name: string): HTMLButtonElement | undefined {
  return queryAll<HTMLButtonElement>('button').find(
    (el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name,
  );
}

function button(name: string): HTMLButtonElement {
  const found = findButton(name);
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

async function click(name: string) {
  button(name).click();
  await settle(0);
}

const bodyText = () => document.body.textContent ?? '';

/** 运行时下拉：没有模板块时它是弹窗里唯一的 Select 触发器。 */
const runtimeTrigger = () =>
  must<HTMLButtonElement>(
    'button[role="combobox"][data-slot="select-trigger"]',
  );

async function runtimeOptions(): Promise<string[]> {
  userClick(runtimeTrigger());
  await settle();
  return queryAll('[role="option"][data-value]').map(
    (el) => el.textContent?.trim() ?? '',
  );
}

beforeEach(() => {
  // 弹窗会读 MCP catalog（默认勾选）；测试里一律 404 = 无默认。
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => Response.json({}, { status: 404 })),
  );
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('WorkerCreateDialog Provider → Model（provider-first picker）', () => {
  it('渲染 Provider 与 Model 两个控件，Provider 在上', async () => {
    await renderDialog();
    const provider = providerInput();
    const model = modelInput();
    expect(
      provider.compareDocumentPosition(model) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('选 Provider 后 Model 候选按 provider 过滤', async () => {
    await renderHarness({ name: 'worker-1', runtime: 'openclaw' }, () => {});
    await chooseOption(providerInput(), 'provider-a');

    const listbox = await openList(modelInput());
    expect(optionNamed(listbox, 'team-chat')).toBeTruthy();
    expect(optionNamed(listbox, 'alias-b')).toBeUndefined();
  });

  it('创建 payload 带 modelProvider（非空）', async () => {
    const onSubmit = vi.fn((_form: CreateWorkerRequest) => {});
    await renderHarness({ name: 'worker-1', runtime: 'openclaw' }, onSubmit);

    await chooseOption(providerInput(), 'provider-a');
    await chooseOption(modelInput(), 'team-chat');
    await click('创建');

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
      model: 'team-chat',
      modelProvider: 'provider-a',
    });
  });

  it('空 Provider = 不带 modelProvider（跟随默认）', async () => {
    const onSubmit = vi.fn((_form: CreateWorkerRequest) => {});
    await renderHarness({ name: 'worker-1', runtime: 'openclaw' }, onSubmit);

    await chooseOption(modelInput(), 'team-chat');
    await click('创建');

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(onSubmit.mock.calls[0]?.[0].modelProvider).toBeUndefined();
  });

  it('provider/model 失配 → 黄字提示但不阻塞提交', async () => {
    const onSubmit = vi.fn((_form: CreateWorkerRequest) => {});
    await renderHarness(
      {
        name: 'worker-1',
        runtime: 'openclaw',
        model: 'alias-b',
        modelProvider: 'provider-a',
      },
      onSubmit,
    );

    expect(
      queryAll('p').some((el) =>
        /与当前\s*Provider「provider-a」不一致/.test(el.textContent ?? ''),
      ),
    ).toBe(true);
    await click('创建');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});

describe('WorkerCreateDialog 模型写前校验（9/13 装验反馈：参考插件 G2）', () => {
  it('does not offer CoPaw when creating a worker', async () => {
    await renderDialog();
    const options = await runtimeOptions();
    expect(options).not.toContain('CoPaw');
    expect(options).toContain('QwenPaw');
    // 运行时推荐与迁移说明都收进 ⓘ，默认视图不展示技术文案。
    expect(query('[aria-label="运行时选择说明"]')).not.toBeNull();
    expect(bodyText()).not.toMatch(/CoPaw 已停止新建/);
    expect(bodyText()).not.toContain('推荐 QwenPaw。');
  });

  it('新建 Worker 的运行时仍可选（暂禁只针对已有对象）', async () => {
    await renderDialog();
    expect(runtimeTrigger().disabled).toBe(false);
    expect(await runtimeOptions()).toContain('Hermes');
  });

  it('留空 = 跟随集群默认（✓，不拦提交）', async () => {
    await renderDialog({ name: 'worker-1', runtime: 'openclaw' });
    expect(bodyText()).toMatch(/跟随集群默认/);
    expect(button('创建').disabled).toBe(false);
  });

  it('命中 alias 组 = ✓', async () => {
    await renderDialog({
      name: 'worker-1',
      runtime: 'openclaw',
      model: 'team-chat',
    });
    expect(bodyText()).toMatch(/命中 alias 组/);
    await click('创建');
    // 命中 → 直接提交，不弹强写确认
    expect(findButton('确认强写')).toBeUndefined();
  });

  it('未命中 alias 组 = ⚠ 两步确认强写', async () => {
    const { onSubmit } = await renderDialog({
      name: 'worker-1',
      runtime: 'openclaw',
      model: 'custom-x',
    });
    expect(bodyText()).toMatch(/未命中 alias 组/);

    // 第一次点击 → 只弹确认条，不提交
    await click('创建');
    expect(onSubmit).not.toHaveBeenCalled();
    expect(findButton('确认强写')).toBeTruthy();

    // 确认强写 → 提交
    await click('确认强写');
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('返回修改 → 关闭确认条，不提交', async () => {
    const { onSubmit } = await renderDialog({
      name: 'worker-1',
      runtime: 'openclaw',
      model: 'custom-x',
    });
    await click('创建');
    await click('返回修改');
    expect(findButton('确认强写')).toBeUndefined();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('路径形态（/models，9/2 事故值）= ✗ 禁提交', async () => {
    await renderDialog({
      name: 'worker-1',
      runtime: 'openclaw',
      model: '/models',
    });
    expect(bodyText()).toMatch(/模型名不能是路径\/URL 或含空格/);
    expect(button('创建').disabled).toBe(true);
  });

  it('含空格模型名 = ✗ 禁提交', async () => {
    await renderDialog({ name: 'worker-1', runtime: 'openclaw', model: 'a b' });
    expect(button('创建').disabled).toBe(true);
  });
});

describe('WorkerCreateDialog SOUL 上传（参考插件 📎）', () => {
  const soulInput = () =>
    query<HTMLInputElement>('input[type="file"][accept=".md,.txt"]');

  function upload(file: File) {
    const input = soulInput();
    if (!input) throw new Error('找不到 SOUL 文件输入框');
    Object.defineProperty(input, 'files', {
      configurable: true,
      value: [file],
    });
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  it('.md 文件 → 内容进 soul 字段', async () => {
    const { onChange } = await renderDialog();
    expect(soulInput()).toBeTruthy();
    upload(new File(['# soul\n第二行'], 'soul.md', { type: 'text/markdown' }));
    await vi.waitFor(() =>
      expect(onChange).toHaveBeenCalledWith(
        expect.objectContaining({ soul: '# soul\n第二行' }),
      ),
    );
  });

  it('非 .md/.txt → 拒绝并提示', async () => {
    const { onChange } = await renderDialog();
    upload(new File(['x'], 'soul.bin', { type: 'application/octet-stream' }));
    await vi.waitFor(() => expect(bodyText()).toMatch(/仅支持 \.md \/ \.txt/));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('超过 150 行 → 行数预算提示（不阻断）', async () => {
    const bigSoul = Array.from({ length: 151 }, (_, i) => `line-${i}`).join(
      '\n',
    );
    await renderDialog({
      name: 'worker-1',
      runtime: 'openclaw',
      soul: bigSoul,
    });
    expect(bodyText()).toMatch(/SOUL 建议 ≤150 行（当前 151 行）/);
    expect(button('创建').disabled).toBe(false);
  });
});
