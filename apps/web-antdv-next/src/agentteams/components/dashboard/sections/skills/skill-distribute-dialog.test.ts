import {
  cleanup,
  mountBody,
  must,
  queryAll,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import SkillDistributeDialog from './skill-distribute-dialog.vue';

// 原版 `skill-distribute-dialog.test.tsx` 的 7 个用例，断言意图不变（hooks 换成替身）。
// 真实 hooks + 假服务端的用例在 `skill-distribute-dialog.effects.test.ts`。

vi.mock('@/hooks/use-agentteams-workers', async () => {
  const { ref } = await import('vue');
  return {
    useWorkers: () => ({
      data: ref([
        { name: 'worker-alpha', status: 'running' },
        { name: 'worker-beta', status: 'stopped' },
      ]),
    }),
  };
});

vi.mock('@/hooks/use-agentteams-worker-skills', async () => {
  const { ref } = await import('vue');
  return {
    useWorkerSkills: () => ({ data: ref([]) }),
    useUploadWorkerSkill: () => ({
      mutateAsync: vi.fn().mockResolvedValue({
        success: true,
        skillName: 'test-skill',
        description: 'A test skill.',
        filesCount: 1,
        note: 'Worker 最长约 60 秒内自动加载',
        specUpdated: true,
      }),
      isPending: ref(false),
      isError: ref(false),
      isSuccess: ref(false),
      error: ref(null),
      data: ref(undefined),
      reset: vi.fn(),
    }),
  };
});

function clean(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => clean(el) === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

describe('SkillDistributeDialog', () => {
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('renders title when open', async () => {
    mountBody(SkillDistributeDialog, { dialogOpen: true });
    await settle();
    expect(clean(must('[data-slot="dialog-title"]'))).toBe(
      '向 Worker 分发技能包',
    );
  });

  it('does not render when closed', async () => {
    mountBody(SkillDistributeDialog, { dialogOpen: false });
    await settle();
    expect(document.body.textContent?.trim()).toBe('');
  });

  it('shows worker select dropdown with options', async () => {
    mountBody(SkillDistributeDialog, { dialogOpen: true });
    await settle();
    const select = must<HTMLSelectElement>('[role="dialog"] select');
    expect(select).not.toBeNull();
    const options = [...select.options].map((el) => clean(el));
    expect(options).toContain('worker-alpha');
    expect(options).toContain('worker-beta');
  });

  it('shows upload area placeholder when no file selected', async () => {
    mountBody(SkillDistributeDialog, { dialogOpen: true });
    await settle();
    const text = clean(must('[role="dialog"]'));
    expect(text).toMatch(/拖拽 ZIP 文件到此处/);
    expect(text).toMatch(/须包含 SKILL.md/);
  });

  it('disables submit when no worker selected', async () => {
    mountBody(SkillDistributeDialog, { dialogOpen: true });
    await settle();
    expect(button('分发技能').disabled).toBe(true);
  });

  it('disables submit when no file selected', async () => {
    mountBody(SkillDistributeDialog, { dialogOpen: true });
    await settle();
    const select = must<HTMLSelectElement>('[role="dialog"] select');
    select.value = 'worker-alpha';
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(0);
    expect(select.value).toBe('worker-alpha');
    expect(button('分发技能').disabled).toBe(true);
  });

  it('shows cancel button', async () => {
    mountBody(SkillDistributeDialog, { dialogOpen: true });
    await settle();
    expect(button('取消')).not.toBeNull();
  });
});
