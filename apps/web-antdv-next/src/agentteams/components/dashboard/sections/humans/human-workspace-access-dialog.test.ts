import type { HumanConfigRecord } from '@/lib/agentteams-api';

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
import { humanFilesApi } from '@/lib/human-files-api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import HumanWorkspaceAccessDialog from './human-workspace-access-dialog.vue';

const record: HumanConfigRecord = {
  name: 'alice',
  displayName: 'Alice',
  phase: 'Active',
  permissionLevel: 2,
  matrixUserID: '@alice:owned.test',
  initialPassword: '',
  rooms: [],
  message: '',
  workspaceAccess: {
    grants: [{ team: 'team-a', paths: ['files/shared/**'], mode: 'read' }],
  },
};

function renderDialog(canManage = true) {
  const onOpenChange = vi.fn();
  mountHost({
    components: { HumanWorkspaceAccessDialog },
    setup: () => ({ canManage, onOpenChange, record }),
    template: `
      <HumanWorkspaceAccessDialog
        open
        human-name="alice"
        :record="record"
        :team-names="['team-a', 'team-b']"
        :default-teams="['team-a']"
        :can-manage="canManage"
        @update:open="onOpenChange"
      />
    `,
  });
  return { onOpenChange };
}

function pathInput(): HTMLInputElement {
  return must<HTMLInputElement>('input[aria-label="添加路径"]');
}

/** 按可访问名找按钮：有 aria-label 用 aria-label，否则用文字。 */
function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (el) => (el.getAttribute('aria-label') ?? el.textContent?.trim()) === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

function countText(text: string): number {
  return queryAll('*').filter(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  ).length;
}

async function type(value: string) {
  typeInto(pathInput(), value);
  await settle(0);
}

async function findAlert(): Promise<HTMLElement> {
  return vi.waitFor(() => must('[role="alert"]'));
}

beforeEach(() => {
  vi.spyOn(humanFilesApi, 'listDirectory').mockImplementation(
    async (_name, dir = '') => {
      if (dir === '') {
        return {
          path: '',
          entries: [
            { name: 'docs', type: 'directory', size: 0 },
            { name: 'readme.md', type: 'file', size: 10 },
          ],
        };
      }
      return { path: dir, entries: [] };
    },
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('HumanWorkspaceAccessDialog 浏览目录', () => {
  it('浏览… → 目录树 → 选择填入当前输入行 → 添加成规则路径', async () => {
    renderDialog();
    await settle(0);
    expect(button('浏览目录').classList.contains('min-h-11')).toBe(true);

    userClick(button('浏览目录'));
    userClick(
      await vi.waitFor(() => must('[role="treeitem"][aria-label="docs"]')),
    );

    await vi.waitFor(() => expect(pathInput().value).toBe('files/docs'));

    userClick(button('添加'));
    await settle(0);
    expect(countText('files/docs')).toBe(1);
    expect(pathInput().value).toBe('');
  });

  it('重复路径 → 行内提示，不重复添加', async () => {
    renderDialog();
    await settle(0);
    await type('files/shared/**');
    userClick(button('添加'));

    const duplicate = await findAlert();
    expect(duplicate.textContent).toContain('该路径已在列表中');
    expect(countText('files/shared/**')).toBe(1);
  });

  it('非法路径 → 行内提示（files/ 前缀 / 绝对路径）', async () => {
    renderDialog();
    await settle(0);
    await type('/etc/passwd');
    userClick(button('添加'));
    const absolute = await findAlert();
    expect(absolute.textContent).toContain('不能用绝对路径');

    await type('docs/**');
    userClick(button('添加'));
    await vi.waitFor(() =>
      expect(must('[role="alert"]').textContent).toContain(
        '路径必须在 files/ 下',
      ),
    );
  });

  it('403 降级：提示目录列表不可用，手动输入仍可保存', async () => {
    vi.spyOn(humanFilesApi, 'listDirectory').mockRejectedValue(
      new ApiError('forbidden', 403, '/api/agentteams/humans/alice/files'),
    );
    renderDialog();
    await settle(0);

    userClick(button('浏览目录'));
    await vi.waitFor(() => expect(countText('目录列表不可用')).toBe(1));
    userClick(button('关闭'));
    await vi.waitFor(() => expect(countText('目录列表不可用')).toBe(0));
    expect(query('[role="tree"]')).toBeNull();

    await type('files/manual/**');
    expect(pathInput().value).toBe('files/manual/**');
    userClick(button('添加'));
    await settle(0);

    expect(countText('files/manual/**')).toBe(1);
    expect(button('保存').disabled).toBe(false);
  });
});
