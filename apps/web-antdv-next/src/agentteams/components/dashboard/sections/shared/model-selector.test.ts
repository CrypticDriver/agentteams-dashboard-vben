import type { ModelSelectionOption } from '@/lib/model-catalog';

import { ref } from 'vue';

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
import { afterEach, describe, expect, it, vi } from 'vitest';

import ModelSelector from './model-selector.vue';

// 移植自原版 model-selector.test.tsx（9 条用例一一对应），另补原版没覆盖到的分支。

const options: ModelSelectionOption[] = [
  {
    alias: 'team-chat',
    kind: 'configured',
    binding: {
      requestModelAlias: 'team-chat',
      routeName: 'chat',
      providerName: 'openai',
      targetModel: 'gpt-4.1',
      available: true,
    },
  },
  {
    alias: 'deep-chat',
    kind: 'configured',
    binding: {
      requestModelAlias: 'deep-chat',
      routeName: 'chat',
      providerName: 'deepseek',
      targetModel: 'deepseek-chat',
      available: true,
    },
  },
  { alias: 'deepseek-chat', kind: 'builtin' },
];

interface Config {
  disabled?: boolean;
  onChange?: (value: string) => void;
  options?: ModelSelectionOption[];
  sessionIssue?: null | string;
  /** true = 宿主把新值写回（受控）；false = 值固定不变，只记录回调。 */
  controlled?: boolean;
  value?: string;
}

function mountSelector(config: Config = {}) {
  const value = ref(config.value);
  mountHost({
    components: { ModelSelector },
    setup: () => ({
      disabled: config.disabled ?? false,
      handleChange(next: string) {
        if (config.controlled) value.value = next;
        config.onChange?.(next);
      },
      options: config.options ?? options,
      sessionIssue: config.sessionIssue,
      value,
    }),
    template: `
      <ModelSelector
        :value="value"
        :options="options"
        :disabled="disabled"
        :session-issue="sessionIssue"
        @update:value="handleChange"
      />`,
  });
  return value;
}

/** 等价于原版的 getByLabelText('请求模型别名')：Select 触发器或自定义输入框。 */
function labelled(): HTMLElement {
  return must('[aria-label="请求模型别名"]');
}

function textbox(): HTMLInputElement | null {
  return query<HTMLInputElement>('input[data-slot="input"]');
}

function findOption(pattern: RegExp): HTMLElement | undefined {
  return queryAll('[role="option"]').find((item) =>
    pattern.test((item.textContent ?? '').trim()),
  );
}

function option(pattern: RegExp): HTMLElement {
  const found = findOption(pattern);
  if (!found) throw new Error(`找不到候选项：${pattern}`);
  return found;
}

function hasText(pattern: RegExp): boolean {
  return queryAll('p').some((p) =>
    pattern.test((p.textContent ?? '').replaceAll(/\s+/g, ' ').trim()),
  );
}

async function open(): Promise<void> {
  userClick(labelled());
  await settle();
}

async function pick(pattern: RegExp): Promise<void> {
  userClick(option(pattern));
  await settle();
}

afterEach(cleanup);

describe('ModelSelector', () => {
  it('keeps an unknown current value in the select trigger and still lists candidates', async () => {
    mountSelector({ value: 'legacy-provider' });
    await settle(0);

    // 未知当前值不再自动切成输入框；Select 仍在，trigger 显示当前值。
    const trigger = labelled();
    expect(textbox()).toBeNull();
    expect(trigger.textContent).toContain('legacy-provider');
    expect(hasText(/不在候选列表/)).toBe(true);

    await open();
    expect(findOption(/team-chat/)).toBeTruthy();
    expect(findOption(/^deepseek-chat/)).toBeTruthy();
  });

  it('forwards the entered custom request model alias unchanged', async () => {
    const onChange = vi.fn();
    mountSelector({ onChange, value: '' });

    await open();
    await pick(/自定义别名/);

    typeInto(labelled() as HTMLInputElement, 'team-chat');
    await settle(0);

    expect(onChange).toHaveBeenCalledWith('team-chat');
  });

  it('shows the configured target for a selectable alias', async () => {
    mountSelector({ value: 'team-chat' });
    await settle(0);

    expect(hasText(/^通过路由 chat 转发至 openai \/ gpt-4.1$/)).toBe(true);
  });

  it('selects an available alias from the dropdown', async () => {
    const onChange = vi.fn();
    mountSelector({ onChange, value: '' });

    await open();
    await pick(/deep-chat/);

    expect(onChange).toHaveBeenCalledWith('deep-chat');
  });

  it('switches to a custom alias input from the dropdown', async () => {
    const onChange = vi.fn();
    mountSelector({ onChange, value: '' });

    await open();
    await pick(/自定义别名/);

    const input = labelled() as HTMLInputElement;
    expect(input.tagName).toBe('INPUT');
    typeInto(input, 'my-custom-alias');
    await settle(0);

    expect(onChange).toHaveBeenCalledWith('my-custom-alias');
  });

  it('exits custom alias input back to the model list', async () => {
    mountSelector({ controlled: true, value: 'my-unknown-alias' });
    await settle(0);

    // Unknown value stays on the Select; custom input only after explicit choice.
    expect(labelled().textContent).toContain('my-unknown-alias');
    await open();
    await pick(/自定义别名/);

    const input = labelled() as HTMLInputElement;
    expect(input.value).toBe('');
    typeInto(input, 'my-unknown-alias');
    await settle(0);
    const back = queryAll('button').find(
      (button) => button.textContent?.trim() === '从列表选择',
    );
    if (!back) throw new Error('找不到「从列表选择」按钮');
    userClick(back);
    await settle();

    // Back to the dropdown: the text input is gone, the Select trigger is shown.
    expect(textbox()).toBeNull();
    userClick(must('[role="combobox"]'));
    await settle();
    expect(findOption(/team-chat/)).toBeTruthy();
  });

  it('renders the select with a no-candidate note when options are empty', async () => {
    mountSelector({ options: [], value: '' });
    await settle(0);

    expect(query('[role="combobox"]')).not.toBeNull();
    await open();
    expect(findOption(/自定义别名/)).toBeTruthy();
    expect(hasText(/暂无可选模型别名/)).toBe(true);
  });

  it('marks a SGLang serving model with its source badge and hint', async () => {
    const sglangOptions: ModelSelectionOption[] = [
      { alias: 'qwen3.6-27b-fp8', kind: 'sglang' },
      { alias: 'deepseek-chat', kind: 'builtin' },
    ];
    mountSelector({ options: sglangOptions, value: 'qwen3.6-27b-fp8' });
    await settle(0);

    expect(
      hasText(
        /SGLang 推理服务在线模型；请求按模型名经 AI 网关路由至本地推理服务/,
      ),
    ).toBe(true);

    await open();
    expect(
      findOption(/SGLang 推理服务在线模型，经 AI 网关路由转发/),
    ).toBeTruthy();
  });

  it('marks an unconfigured built-in model alias in the dropdown', async () => {
    mountSelector({ value: 'deepseek-chat' });

    await open();
    expect(findOption(/内置模型，需在「模型管理」配置路由映射/)).toBeTruthy();
    expect(hasText(/内置模型别名，请求经 AI 网关 Consumer 凭证转发/)).toBe(
      true,
    );
  });

  it('分组标题、分隔线、当前值分组与各条目的副行', async () => {
    mountSelector({
      options: [
        ...options,
        // 同名 alias 只保留后一条（按 alias 去重）。
        { alias: 'deepseek-chat', kind: 'builtin' },
        {
          alias: 'plain-route',
          kind: 'configured',
          routeAuth: { enabled: true, allowedConsumers: ['worker-a'] },
        },
        { alias: 'local-qwen', kind: 'sglang' },
      ],
      value: 'legacy',
    });
    await open();

    expect(
      queryAll('[data-slot="select-label"]').map((label) => label.textContent),
    ).toEqual([
      '当前值（不在候选列表）',
      'Higress alias（路由可解析）',
      'Higress 内置 alias（需配路由映射）',
      'SGLang 在线模型',
    ]);
    expect(
      queryAll('[role="option"]').map((item) => item.dataset.value),
    ).toEqual([
      'legacy',
      'team-chat',
      'deep-chat',
      'plain-route',
      'deepseek-chat',
      'local-qwen',
      '__custom_alias__',
    ]);
    expect(query('[data-slot="select-separator"]')).not.toBeNull();
    // 每个条目里各行（span.block / 首行里的别名）的文字。
    const lines = (pattern: RegExp) =>
      [...option(pattern).querySelectorAll('span.truncate')].map((span) =>
        (span.textContent ?? '').replaceAll(/\s+/g, ' ').trim(),
      );
    expect(lines(/^legacy/)).toEqual([
      'legacy',
      '仍会按该别名提交；可从下方改选已有模型',
    ]);
    expect(lines(/^team-chat/)).toEqual([
      'team-chat',
      'chat / openai / gpt-4.1',
    ]);
    expect(lines(/^plain-route/)).toEqual([
      'plain-route',
      '网关路由可解析',
      '授权 Consumer：worker-a',
    ]);
    expect(lines(/^deepseek-chat/)).toEqual([
      'deepseek-chat',
      '内置模型，需在「模型管理」配置路由映射',
    ]);
    expect(
      option(/^deepseek-chat/)
        .querySelector('[data-slot="badge"]')
        ?.textContent?.trim(),
    ).toBe('内置');
    expect(
      option(/^local-qwen/)
        .querySelector('[data-slot="badge"]')
        ?.textContent?.trim(),
    ).toBe('SGLang');
    const content = must('[data-slot="select-content"]');
    expect(content.className).toContain(
      'max-h-[min(60vh,320px,var(--radix-select-content-available-height))]',
    );
    expect(content.className).toContain('max-w-[min(100vw-2rem,28rem)]');
  });

  it('已选 configured 别名带路由授权时，说明里追加授权摘要', async () => {
    mountSelector({
      options: [
        {
          alias: 'team-chat',
          kind: 'configured',
          binding: {
            requestModelAlias: 'team-chat',
            routeName: 'chat',
            providerName: 'openai',
            targetModel: 'gpt-4.1',
            available: true,
          },
          routeAuth: { enabled: false, allowedConsumers: [] },
        },
      ],
      value: 'team-chat',
    });
    await settle(0);
    expect(
      hasText(
        /^通过路由 chat 转发至 openai \/ gpt-4.1；路由未启用认证（无 Consumer 限制）$/,
      ),
    ).toBe(true);
  });

  it('没选值时的两种引导文案；没有候选时没有分隔线', async () => {
    mountSelector({ value: '' });
    await settle(0);
    expect(hasText(/^在「模型管理」配置模型别名后，此处会提供可选项。$/)).toBe(
      true,
    );
    expect(must('[data-slot="select-value"]').textContent?.trim()).toBe(
      '选择模型',
    );
    cleanup();

    mountSelector({ options: [], value: '' });
    await open();
    expect(
      hasText(
        /^在「模型管理」创建提供商并配置模型映射，保存后此处即可选择。或手动输入模型别名。$/,
      ),
    ).toBe(true);
    expect(query('[data-slot="select-separator"]')).toBeNull();
  });

  it('sessionIssue：列表态与自定义态都显示原因与出路', async () => {
    mountSelector({ sessionIssue: 'Console 会话已失效', value: '' });
    await settle(0);
    const note =
      /^模型别名组暂不可用：Console 会话已失效。内置模型与自定义输入仍可使用；以管理员 凭据重新登录（Higress Console 轨）后重试即可恢复别名组。$/;
    expect(hasText(note)).toBe(true);

    await open();
    await pick(/自定义别名/);
    expect(textbox()).not.toBeNull();
    expect(hasText(note)).toBe(true);
  });

  it('自定义态：没有候选时不出「从列表选择」；有说明图标；disabled 透传', async () => {
    mountSelector({ disabled: false, options: [], value: '' });
    await open();
    await pick(/自定义别名/);
    expect(textbox()?.placeholder).toBe('选择模型');
    expect(
      queryAll('button').some(
        (button) => button.textContent?.trim() === '从列表选择',
      ),
    ).toBe(false);
    expect(query('[aria-label="自定义请求模型别名说明"]')).not.toBeNull();
    cleanup();

    mountSelector({ disabled: true, value: '' });
    await settle(0);
    expect((labelled() as HTMLButtonElement).disabled).toBe(true);
  });

  it('自定义态下外部值变成可选别名 → 自动回到列表', async () => {
    const value = mountSelector({ controlled: true, value: '' });
    await open();
    await pick(/自定义别名/);
    expect(textbox()).not.toBeNull();

    value.value = 'team-chat';
    await settle(0);
    expect(textbox()).toBeNull();
    expect(labelled().textContent).toContain('team-chat');
  });
});
