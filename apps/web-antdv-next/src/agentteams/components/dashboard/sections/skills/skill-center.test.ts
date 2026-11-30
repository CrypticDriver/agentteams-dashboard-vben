import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, expect, it, vi } from 'vitest';

import SkillCenter from './skill-center.vue';

// 原版 `skill-center.test.tsx` 的 1 个用例，断言意图不变：hooks 换成替身，
// 上传 / Nacos / 详情 / 分发四个弹窗换成空占位，编辑弹窗用真的。
// 真实 hooks + 假服务端的整页用例在 `../resource-center-section.test.ts`。

const update = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/use-skill-center', async () => {
  const { ref } = await import('vue');
  return {
    useSkills: () => ({
      data: ref({
        skills: [
          {
            name: 'test-skill',
            description: 'Existing description',
            version: '1.0.0',
            source: 'custom',
            fileCount: 1,
          },
        ],
        total: 1,
      }),
      refetch: vi.fn(),
    }),
    useDeleteSkill: () => ({ mutateAsync: vi.fn() }),
    useUpdateSkill: () => ({ mutateAsync: update, isPending: ref(false) }),
  };
});

const empty = vi.hoisted(() => ({
  inheritAttrs: false,
  render: () => null,
}));
vi.mock('./skill-upload-dialog.vue', () => ({ default: empty }));
vi.mock('./nacos-config-dialog.vue', () => ({ default: empty }));
vi.mock('./skill-detail-dialog.vue', () => ({ default: empty }));
vi.mock('./skill-distribute-to-worker-dialog.vue', () => ({ default: empty }));

afterEach(cleanup);

async function waitFor(check: () => boolean, label: string): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await settle(10);
  }
  throw new Error(`等待超时：${label}`);
}

function rowButtons(name: string): HTMLButtonElement[] {
  const row = queryAll('tr').find((el) => el.textContent?.includes(name));
  if (!row) throw new Error(`找不到技能行：${name}`);
  return [...row.querySelectorAll<HTMLButtonElement>('button')];
}

const descriptionInput = () =>
  must<HTMLInputElement>('input[placeholder="输入技能描述..."]');

it('loads existing fields when opening the editor and discards cancelled edits', async () => {
  mountBody(SkillCenter);
  await settle();
  const open = async () => {
    const pencil = rowButtons('test-skill')[2];
    if (!pencil) throw new Error('找不到编辑按钮');
    userClick(pencil);
    await waitFor(() => query('[role="dialog"]') !== null, '编辑弹窗打开');
  };

  await open();
  expect(descriptionInput().value).toBe('Existing description');
  expect(must<HTMLInputElement>('input[placeholder="例如: 1.0.0"]').value).toBe(
    '1.0.0',
  );

  typeInto(descriptionInput(), 'Unsaved draft');
  await settle(0);
  expect(descriptionInput().value).toBe('Unsaved draft');
  const cancel = queryAll<HTMLButtonElement>('[role="dialog"] button').find(
    (el) => el.textContent?.trim() === '取消',
  );
  if (!cancel) throw new Error('找不到取消按钮');
  userClick(cancel);
  await waitFor(() => query('[role="dialog"]') === null, '编辑弹窗关闭');

  await open();
  expect(descriptionInput().value).toBe('Existing description');
  expect(update).not.toHaveBeenCalled();
});
