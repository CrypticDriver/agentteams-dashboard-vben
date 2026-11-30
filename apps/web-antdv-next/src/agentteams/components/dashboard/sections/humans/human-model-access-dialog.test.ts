import type { HumanConfigRecord } from '@/lib/agentteams-api';

import {
  cleanup,
  mountHost,
  must,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import HumanModelAccessDialog from './human-model-access-dialog.vue';

// 模型候选目录（use-model-selection 单源）：两条带 binding 的 alias + 一条
// 无 binding 的内置 alias（用于验证「无映射 → 模型候选不按 provider 收窄」）。
vi.mock('@/hooks/use-model-selection', async () => {
  const { ref } = await import('vue');
  return {
    useModelSelection: () => ({
      options: ref([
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
        { alias: 'qwen3.5-plus', kind: 'builtin' },
      ]),
      providers: ref([]),
      aiRoutes: ref([]),
      isLoading: ref(false),
      sessionIssue: ref(null),
    }),
  };
});

const RECORD = {
  modelAccess: {
    scopes: [{ role: '', main: { entries: [{ provider: '', model: '' }] } }],
  },
} as unknown as HumanConfigRecord;

function renderDialog() {
  const onOpenChange = vi.fn();
  const onSaved = vi.fn();
  mountHost({
    components: { HumanModelAccessDialog },
    setup: () => ({ onOpenChange, onSaved, record: RECORD }),
    template: `
      <HumanModelAccessDialog
        open
        human-name="alice"
        :record="record"
        can-manage
        @update:open="onOpenChange"
        @saved="onSaved"
      />
    `,
  });
  return { onOpenChange, onSaved };
}

function input(label: string): HTMLInputElement {
  return must<HTMLInputElement>(`input[aria-label="${label}"]`);
}

async function focus(el: HTMLElement) {
  el.dispatchEvent(new FocusEvent('focus'));
  await settle(0);
}

async function blur(el: HTMLElement) {
  el.dispatchEvent(new FocusEvent('blur'));
  await settle(0);
}

async function type(label: string, value: string) {
  typeInto(input(label), value);
  await settle(0);
}

function optionNames(): string[] {
  return queryAll('[role="option"]').map(
    (option) => option.textContent?.trim() ?? '',
  );
}

async function pickOption(name: string) {
  const found = queryAll('[role="option"]').find(
    (option) => option.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到候选项：${name}`);
  userClick(found);
  await settle(0);
}

function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => el.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function hasText(text: string): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

function hasTextMatching(pattern: RegExp): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && pattern.test(el.textContent ?? ''),
  );
}

describe('HumanModelAccessDialog · (provider, model) 候选选择', () => {
  beforeEach(() => {
    vi.spyOn(agentteamsApi, 'listModelAccessTables').mockResolvedValue({
      supported: true,
      tables: ['shared-models'],
    });
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('provider 候选来自 binding.providerName（去重排序），仍是可输入框', async () => {
    renderDialog();
    await settle(0);
    const provider = input('provider 1');
    expect(provider.tagName).toBe('INPUT');
    expect(provider.getAttribute('aria-expanded')).toBe('false');

    await focus(provider);

    expect(optionNames()).toEqual(['deepseek', 'openai']);
    expect(provider.getAttribute('aria-expanded')).toBe('true');
  });

  it('已填 provider 时模型候选优先筛该 provider；无映射回退全部', async () => {
    renderDialog();
    await settle(0);
    await focus(input('provider 1'));
    await pickOption('openai');

    await focus(input('model 1'));
    expect(optionNames()).toEqual(['team-chat']);

    // 未配置映射的 provider → 全部 alias（不把用户锁死在空候选里）。
    await blur(input('model 1'));
    await type('provider 1', 'legacy-provider');
    await blur(input('provider 1'));
    await focus(input('model 1'));
    expect(optionNames()).toEqual(['deep-chat', 'qwen3.5-plus', 'team-chat']);
  });

  it('选择 model 时按 binding 反查自动补 provider', async () => {
    renderDialog();
    await settle(0);
    await focus(input('model 1'));
    await pickOption('deep-chat');

    expect(input('model 1').value).toBe('deep-chat');
    expect(input('provider 1').value).toBe('deepseek');
  });

  it('已填 provider 不被 model 反查覆盖', async () => {
    renderDialog();
    await settle(0);
    await type('provider 1', 'custom-provider');
    await blur(input('provider 1'));
    await focus(input('model 1'));
    await pickOption('team-chat');

    expect(input('provider 1').value).toBe('custom-provider');
    expect(input('model 1').value).toBe('team-chat');
  });

  it('保留自由输入：手填不在候选里的 (provider, model) 可保存', async () => {
    const save = vi
      .spyOn(agentteamsApi, 'saveHumanModelAccess')
      .mockResolvedValue({
        ok: true,
        method: 'PUT',
      } as Awaited<ReturnType<typeof agentteamsApi.saveHumanModelAccess>>);
    const { onSaved } = renderDialog();
    await settle(0);

    await type('provider 1', 'my-provider');
    await type('model 1', 'my-model');
    userClick(button('保存'));

    await vi.waitFor(() => expect(save).toHaveBeenCalled());
    expect(save).toHaveBeenCalledWith('alice', {
      scopes: [
        { main: { entries: [{ provider: 'my-provider', model: 'my-model' }] } },
      ],
    });
    await vi.waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it('空值清空：清掉 model 后不完整行红字提示复现', async () => {
    renderDialog();
    await settle(0);
    await type('model 1', 'team-chat');
    expect(hasText('provider 与 model 需成对填写')).toBe(false);

    await type('model 1', '');

    expect(input('model 1').value).toBe('');
    expect(hasText('provider 与 model 需成对填写')).toBe(true);
  });

  it('不完整行拦截保存，行内红字 + 汇总提示同时出现', async () => {
    renderDialog();
    await settle(0);
    await type('provider 1', 'openai');

    expect(hasText('provider 与 model 需成对填写')).toBe(true);
    expect(hasTextMatching(/1 行 \(provider, model\) 不完整/)).toBe(true);
    expect(button('保存').disabled).toBe(true);
  });

  it('作用域 role / 共享表仍是 Select（button + role=combobox），不是裸 Input', async () => {
    renderDialog();
    await settle(0);
    for (const label of ['作用域 1 角色', '作用域 1 共享表']) {
      const control = must(`[aria-label="${label}"]`);
      expect(control.tagName).toBe('BUTTON');
      expect(control.getAttribute('role')).toBe('combobox');
    }
  });
});
