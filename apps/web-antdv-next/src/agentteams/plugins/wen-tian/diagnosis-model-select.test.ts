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
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import DiagnosisModelSelect from './diagnosis-model-select.vue';

// 原版没有这个组件的测试。这里补的是转写核对：下拉 / 自定义输入两种形态之间的
// 切换规则，以及各条提示文案的出现条件。

const selection = vi.hoisted(() => ({
  options: null as unknown,
  sessionIssue: null as unknown,
}));

vi.mock('@/hooks/use-model-selection', () => ({
  useModelSelection: () => selection,
}));

const options = ref<ModelSelectionOption[]>([]);
const sessionIssue = ref<null | string>(null);
selection.options = options;
selection.sessionIssue = sessionIssue;

const CONFIGURED: ModelSelectionOption = {
  alias: 'qwen-max',
  kind: 'configured',
  binding: {
    requestModelAlias: 'qwen-max',
    routeName: 'route-qwen',
    providerName: 'dashscope',
    targetModel: 'qwen-max-latest',
    available: true,
  } as ModelSelectionOption['binding'],
};
const BUILTIN: ModelSelectionOption = { alias: 'gpt-4o', kind: 'builtin' };

function mountSelect(initial = '', disabled = false) {
  const value = ref(initial);
  const changes: string[] = [];
  mountHost({
    components: { DiagnosisModelSelect },
    setup: () => ({
      value,
      disabled,
      onChange: (next: string) => {
        changes.push(next);
        value.value = next;
      },
    }),
    template: `<DiagnosisModelSelect :value="value" :disabled="disabled" @update:value="onChange" />`,
  });
  return { changes, value };
}

const trigger = () => must('button[aria-label="诊断模型"]');
const option = (value: string) =>
  must(`[role="option"][data-value="${value}"]`);

async function openSelect(): Promise<void> {
  userClick(trigger());
  await settle();
}

function bodyText(): string {
  return document.body.textContent ?? '';
}

describe('DiagnosisModelSelect', () => {
  beforeEach(() => {
    options.value = [CONFIGURED, BUILTIN];
    sessionIssue.value = null;
  });
  afterEach(() => {
    cleanup();
  });

  it('shows the server-default option and its hint when the value is empty', async () => {
    mountSelect('');
    expect(bodyText()).toContain(
      '使用服务器端默认模型执行诊断；可在「模型管理」添加服务商模型后在此选择。',
    );
    expect(query('input[aria-label="诊断模型别名"]')).toBeNull();

    await openSelect();
    expect(option('__server_default__').getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(option('__server_default__').textContent).toContain('默认模型');
    expect(option('__server_default__').textContent).toContain(
      '服务器配置（AGENTTEAMS_DEFAULT_MODEL），经 AI 网关调用',
    );
  });

  it('groups configured and builtin aliases and ends with the custom entry', async () => {
    mountSelect('');
    await openSelect();

    expect(
      queryAll('[data-slot="select-label"]').map((el) => el.textContent),
    ).toEqual(['已配置的服务商模型', '内置别名（需配置路由）']);
    expect(queryAll('[role="option"]').map((el) => el.dataset.value)).toEqual([
      '__server_default__',
      'qwen-max',
      'gpt-4o',
      '__custom__',
    ]);
    expect(option('qwen-max').textContent).toContain(
      'route-qwen → dashscope / qwen-max-latest',
    );
    expect(option('gpt-4o').textContent).toContain('内置');
    expect(option('__custom__').textContent?.trim()).toBe('自定义别名…');
    expect(query('[data-slot="select-separator"]')).not.toBeNull();
  });

  it('hides empty groups', async () => {
    options.value = [];
    mountSelect('');
    await openSelect();
    expect(queryAll('[data-slot="select-label"]')).toHaveLength(0);
    expect(queryAll('[role="option"]').map((el) => el.dataset.value)).toEqual([
      '__server_default__',
      '__custom__',
    ]);
  });

  it('emits the alias when a model is picked and shows the route hint', async () => {
    const { changes } = mountSelect('');
    await openSelect();
    userClick(option('qwen-max'));
    await settle();

    expect(changes).toEqual(['qwen-max']);
    expect(bodyText()).toContain(
      '经路由 route-qwen 转发至 dashscope / qwen-max-latest',
    );
    expect(bodyText()).not.toContain('使用服务器端默认模型执行诊断');
  });

  it('warns that a builtin alias still needs a route', async () => {
    const { changes } = mountSelect('');
    await openSelect();
    userClick(option('gpt-4o'));
    await settle();

    expect(changes).toEqual(['gpt-4o']);
    expect(bodyText()).toContain(
      '内置模型别名，需先在「模型管理」为其配置路由映射，否则调用可能失败。',
    );
  });

  it('maps the server-default entry back to an empty value', async () => {
    const { changes } = mountSelect('qwen-max');
    await openSelect();
    userClick(option('__server_default__'));
    await settle();
    expect(changes).toEqual(['']);
  });

  it('switches to the custom input, forwards typing, and returns to the list', async () => {
    const { changes, value } = mountSelect('qwen-max');
    await openSelect();
    userClick(option('__custom__'));
    await settle();

    // 进入自定义模式时先把值清空。
    expect(changes).toEqual(['']);
    const input = must<HTMLInputElement>('input[aria-label="诊断模型别名"]');
    expect(input.getAttribute('placeholder')).toBe(
      '自定义模型别名，经 AI 网关路由',
    );
    expect(query('button[aria-label="诊断模型"]')).toBeNull();

    typeInto(input, 'my-alias');
    await settle(0);
    expect(value.value).toBe('my-alias');
    expect(
      must<HTMLInputElement>('input[aria-label="诊断模型别名"]').value,
    ).toBe('my-alias');

    const back = queryAll('button').find(
      (el) => el.textContent?.trim() === '从列表选择',
    );
    if (!back) throw new Error('找不到「从列表选择」按钮');
    userClick(back);
    await settle(0);
    expect(changes.at(-1)).toBe('');
    expect(query('input[aria-label="诊断模型别名"]')).toBeNull();
    expect(query('button[aria-label="诊断模型"]')).not.toBeNull();
  });

  it('opens in custom mode for a value that is not a known alias', () => {
    mountSelect('some-private-model');
    expect(
      must<HTMLInputElement>('input[aria-label="诊断模型别名"]').value,
    ).toBe('some-private-model');
    expect(query('button[aria-label="诊断模型"]')).toBeNull();
  });

  it('leaves custom mode once the typed value resolves to a selectable alias', async () => {
    mountSelect('qwen-max');
    await openSelect();
    userClick(option('__custom__'));
    await settle();

    typeInto(
      must<HTMLInputElement>('input[aria-label="诊断模型别名"]'),
      'gpt-4o',
    );
    await settle(0);
    expect(query('input[aria-label="诊断模型别名"]')).toBeNull();
    expect(query('button[aria-label="诊断模型"]')).not.toBeNull();
    expect(bodyText()).toContain('内置模型别名，需先在「模型管理」');
  });

  it('surfaces the session issue in both modes', async () => {
    sessionIssue.value =
      '需要管理员 Console 登录（Higress Console 会话缺失或已失效）';
    mountSelect('');
    const notice = (): string =>
      must('p.text-amber-600').textContent?.replaceAll(/\s+/g, ' ').trim() ??
      '';
    expect(notice()).toContain(
      '模型别名组暂不可用：需要管理员 Console 登录（Higress Console 会话缺失或已失效）。默认模型与自定义输入仍可使用；',
    );
    expect(notice()).toContain('后重试即可恢复。');
    cleanup();

    mountSelect('some-private-model');
    expect(query('input[aria-label="诊断模型别名"]')).not.toBeNull();
    expect(notice()).toContain('模型别名组暂不可用：');
  });

  it('disables the trigger, the input and the back button', () => {
    mountSelect('', true);
    expect(trigger().hasAttribute('disabled')).toBe(true);
    cleanup();

    mountSelect('some-private-model', true);
    expect(
      must<HTMLInputElement>('input[aria-label="诊断模型别名"]').disabled,
    ).toBe(true);
    const back = queryAll<HTMLButtonElement>('button').find(
      (el) => el.textContent?.trim() === '从列表选择',
    );
    expect(back?.disabled).toBe(true);
  });
});
