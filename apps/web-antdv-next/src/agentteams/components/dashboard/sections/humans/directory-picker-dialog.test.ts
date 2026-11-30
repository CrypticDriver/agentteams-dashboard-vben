import {
  cleanup,
  keydown,
  mountHost,
  must,
  query,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { humanFilesApi } from '@/lib/human-files-api';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dirRulePath, pickerRows } from './directory-picker-dialog';
import DirectoryPickerDialog from './directory-picker-dialog.vue';

function renderPicker() {
  const onPick = vi.fn();
  const onOpenChange = vi.fn();
  mountHost({
    components: { DirectoryPickerDialog },
    setup: () => ({ onOpenChange, onPick }),
    template: `<DirectoryPickerDialog open human-name="alice" @update:open="onOpenChange" @pick="onPick" />`,
  });
  return { onPick, onOpenChange };
}

function treeitem(name: string): HTMLElement | null {
  return query(`[role="treeitem"][aria-label="${name}"]`);
}

async function findTreeitem(name: string): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const found = treeitem(name);
    if (!found) throw new Error(`找不到目录行：${name}`);
    return found;
  });
}

function hasText(text: string): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

beforeEach(() => {
  vi.spyOn(humanFilesApi, 'listDirectory').mockImplementation(
    async (_name, dir = '') => {
      if (dir === '') {
        return {
          path: '',
          entries: [
            { name: 'images', type: 'directory', size: 0 },
            { name: 'docs', type: 'directory', size: 0 },
            { name: 'readme.md', type: 'file', size: 12 },
          ],
        };
      }
      if (dir === 'docs') {
        return {
          path: dir,
          entries: [{ name: 'specs', type: 'directory', size: 0 }],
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

describe('dirRulePath / pickerRows', () => {
  it('根目录生成 files/**，其余生成 files/<rel>', () => {
    expect(dirRulePath('')).toBe('files/**');
    expect(dirRulePath('docs')).toBe('files/docs');
    expect(dirRulePath('docs/specs')).toBe('files/docs/specs');
  });

  it('只展开已加载的目录，收起时不列子项', () => {
    const dirs = {
      '': { status: 'loaded' as const, dirs: ['docs', 'images'] },
      docs: { status: 'loaded' as const, dirs: ['docs/specs'] },
    };
    expect(pickerRows(dirs, ['']).map((row) => row.path)).toEqual([
      '',
      'docs',
      'images',
    ]);
    expect(pickerRows(dirs, ['', 'docs']).map((row) => row.path)).toEqual([
      '',
      'docs',
      'docs/specs',
      'images',
    ]);
  });
});

describe('DirectoryPickerDialog', () => {
  it('从 files/ 根懒加载，只列目录；展开才拉子目录', async () => {
    renderPicker();
    expect(await findTreeitem('docs')).toBeTruthy();
    expect(treeitem('images')).not.toBeNull();
    // 文件不展示；子目录未展开不请求。
    expect(hasText('readme.md')).toBe(false);
    expect(humanFilesApi.listDirectory).toHaveBeenCalledTimes(1);
    expect(humanFilesApi.listDirectory).toHaveBeenCalledWith('alice', '');

    userClick(must('button[aria-label="展开 docs"]'));
    expect(await findTreeitem('specs')).toBeTruthy();
    expect(humanFilesApi.listDirectory).toHaveBeenCalledWith('alice', 'docs');

    userClick(must('button[aria-label="收起 docs"]'));
    await vi.waitFor(() => expect(treeitem('specs')).toBeNull());
  });

  it('点目录 → 输出 files/<path> 并关闭', async () => {
    const { onPick, onOpenChange } = renderPicker();
    userClick(await findTreeitem('docs'));
    expect(onPick).toHaveBeenCalledWith('files/docs');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('点根目录 → 输出 files/**', async () => {
    const { onPick } = renderPicker();
    await findTreeitem('docs');
    userClick(await findTreeitem('根目录'));
    expect(onPick).toHaveBeenCalledWith('files/**');
  });

  it('键盘：↑/↓ 移行、→ 展开、Enter 选择', async () => {
    const { onPick } = renderPicker();
    await findTreeitem('docs');
    const root = await findTreeitem('根目录');
    root.focus();

    keydown(root, 'ArrowDown');
    const docs = must('[role="treeitem"][aria-label="docs"]');
    await vi.waitFor(() => expect(document.activeElement).toBe(docs));

    keydown(docs, 'ArrowRight');
    expect(await findTreeitem('specs')).toBeTruthy();

    keydown(must('[role="treeitem"][aria-label="docs"]'), 'Enter');
    expect(onPick).toHaveBeenCalledWith('files/docs');
  });

  it('403/404 → 目录列表不可用（不抛错）', async () => {
    vi.spyOn(humanFilesApi, 'listDirectory').mockRejectedValue(
      new Error('forbidden'),
    );
    renderPicker();
    await vi.waitFor(() => expect(hasText('目录列表不可用')).toBe(true));
    expect(query('[role="tree"]')).toBeNull();
    expect(
      queryAll('p').some((el) => el.textContent?.includes('请手动输入路径')),
    ).toBe(true);
  });
});
