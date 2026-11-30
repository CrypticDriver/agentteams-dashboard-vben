import type { FilesColumns, FileSort, TreeRow } from '@/lib/files-model';
import type { HumanFileEntry } from '@/lib/human-files-api';

import type { EntryActions } from './file-views';

import {
  cleanup,
  mountBody,
  must,
  queryAll,
  settle,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { columnsFor, treeGrid } from '@/lib/files-model';
import { afterEach, describe, expect, it, vi } from 'vitest';

import ListView from './file-views-list-view.vue';
import TreeView from './file-views-tree-view.vue';

// 回归：treeGrid 曾多生成一条 24px 轨道，而树行把展开箭头放在名称单元格内部，
// 于是名称被压到 24px、大小/类型叠到图标上（罗总截图）。
// 口径：表头 / 树行 / 列表行的单元格数必须等于轨道数，名称落在弹性轨道上。

/** 轨道切分：`minmax(0, 1fr)` 自带空格，不能直接按空格 split。 */
function tracks(grid: string): string[] {
  return grid.match(/minmax\([^)]*\)|\S+/g) ?? [];
}

const SORT: FileSort = { key: 'name', dir: 'asc' };

const dirEntry: HumanFileEntry = { name: 'docs', type: 'directory', size: 0 };
const fileEntry: HumanFileEntry = {
  name: 'readme.md',
  type: 'file',
  size: 2048,
  updatedAt: '2026-11-02T10:00:00Z',
};

const TREE_ROWS: TreeRow[] = [
  {
    path: 'docs',
    name: 'docs',
    depth: 0,
    isDir: true,
    expanded: true,
    entry: dirEntry,
  },
  {
    path: 'docs/readme.md',
    name: 'readme.md',
    depth: 1,
    isDir: false,
    expanded: false,
    entry: fileEntry,
  },
];

function makeActions(): EntryActions {
  return {
    onDetails: vi.fn(),
    onDownload: vi.fn(),
    onRename: vi.fn(),
    onMove: vi.fn(),
    onEdit: vi.fn(),
    onDelete: vi.fn(),
    editable: () => true,
  };
}

function renderTree(columns: FilesColumns): HTMLElement {
  const wrapper = mountBody(TreeView, {
    rows: TREE_ROWS,
    columns,
    selected: new Set<string>(),
    focusedPath: null,
    actions: makeActions(),
  });
  return wrapper.element as HTMLElement;
}

function cellsOf(el: Element): HTMLElement[] {
  return [...el.children] as HTMLElement[];
}

/** 行内 grid-template-columns 的轨道（读渲染结果，不看模型）。 */
function inlineTracks(el: Element): string[] {
  const style = el.getAttribute('style') ?? '';
  const matched = style.match(/grid-template-columns:\s*([^;]+)/);
  return matched?.[1] ? tracks(matched[1].trim()) : [];
}

function cellAt(row: Element | undefined, index: number): HTMLElement {
  const cell = row ? cellsOf(row)[index] : undefined;
  if (!cell) throw new Error(`找不到第 ${index} 个单元格`);
  return cell;
}

afterEach(cleanup);

describe('树视图轨道与单元格对齐', () => {
  it.each([
    [375, false],
    [375, true],
    [680, true],
    [900, false],
    [900, true],
    [1200, false],
    [1200, true],
  ])('%i 宽（多选=%s）：表头与树行单元格数 == 轨道数', (width, multiSelect) => {
    const columns = columnsFor(width, multiSelect);
    const container = renderTree(columns);
    const trackCount = tracks(treeGrid(columns.columns)).length;

    expect(trackCount).toBe(columns.columns.length);
    expect(cellsOf(must('[data-testid="files-tree-header"]'))).toHaveLength(
      trackCount,
    );

    const rows = [...container.querySelectorAll('[data-hf-row]')];
    expect(rows).toHaveLength(TREE_ROWS.length);
    for (const row of rows) {
      expect(cellsOf(row)).toHaveLength(trackCount);
      expect(inlineTracks(row)).toEqual(tracks(treeGrid(columns.columns)));
    }
  });

  it.each([
    [375, false],
    [1200, true],
  ])('%i 宽（多选=%s）：名称单元格不被 24px 轨道挤压', (width, multiSelect) => {
    const columns = columnsFor(width, multiSelect);
    const container = renderTree(columns);
    const nameIndex = columns.columns.indexOf('name');
    const rowTracks = tracks(treeGrid(columns.columns));

    expect(rowTracks[nameIndex]).toBe('minmax(0, 1fr)');
    expect(rowTracks).not.toContain('24px');

    for (const row of container.querySelectorAll('[data-hf-row]')) {
      const nameCell = cellAt(row, nameIndex);
      expect(nameCell.getAttribute('style') ?? '').not.toMatch(/width/);
    }
  });

  it('展开箭头留在名称单元格内部（不单独占轨道）', () => {
    const columns = columnsFor(1200, true);
    const container = renderTree(columns);
    const nameIndex = columns.columns.indexOf('name');
    const rows = [...container.querySelectorAll('[data-hf-row]')];

    const dirCell = cellAt(rows[0], nameIndex);
    expect(
      dirCell.querySelector('button[aria-label="收起 docs"]'),
    ).not.toBeNull();
    // 名称文本与箭头同格：名称单元格直接承载文件名。
    const fileCell = cellAt(rows[1], nameIndex);
    expect(
      [...fileCell.querySelectorAll('span')].some(
        (el) => el.textContent?.trim() === 'readme.md',
      ),
    ).toBe(true);
  });

  it('列表视图轨道与单元格同样一一对应（不受修复影响）', () => {
    const columns = columnsFor(900, true);
    const container = mountBody(ListView, {
      entries: [dirEntry, fileEntry],
      dirPath: '',
      columns,
      sort: SORT,
      focusedPath: null,
      selected: new Set<string>(),
      allState: 'none',
      actions: makeActions(),
    }).element;
    const trackCount = tracks(columns.grid).length;

    expect(cellsOf(must('[data-testid="files-list-header"]'))).toHaveLength(
      trackCount,
    );
    for (const row of container.querySelectorAll('[data-hf-row]')) {
      expect(cellsOf(row)).toHaveLength(trackCount);
    }
  });
});

// 原版用 Enter 键打开菜单（Radix）；这里的下拉封装不响应触发器上的 Enter keydown，
// 改用真实点击序列打开，断言不变。
it('does not offer unsupported directory deletion', async () => {
  renderTree(columnsFor(1200, false));
  userClick(must('button[aria-label="更多操作 docs"]'));
  await settle();
  const item = queryAll('[role="menuitem"]').find(
    (el) => el.textContent?.trim() === '暂不支持删除文件夹',
  );
  expect(item?.getAttribute('aria-disabled')).toBe('true');
});

// —— 以下为新增用例（原版没有） ——

describe('列表视图交互（新增）', () => {
  function mountList(columns: FilesColumns, actions = makeActions()) {
    const wrapper = mountBody(ListView, {
      entries: [dirEntry, fileEntry],
      dirPath: 'a b',
      columns,
      sort: SORT,
      focusedPath: 'a b/readme.md',
      selected: new Set<string>(['a b/readme.md']),
      allState: 'some',
      actions,
    });
    return { actions, wrapper };
  }

  it('行路径 = 目录 + 名称；聚焦行带 aria-current；全选框半选', () => {
    mountList(columnsFor(1200, true));
    const rows = queryAll('[data-hf-row]');
    expect(rows.map((el) => el.dataset.path)).toEqual([
      'a b/docs',
      'a b/readme.md',
    ]);
    expect(rows[0]?.getAttribute('aria-current')).toBeNull();
    expect(rows[1]?.getAttribute('aria-current')).toBe('true');
    const all = must<HTMLInputElement>('input[aria-label="全选"]');
    expect(all.checked).toBe(false);
    expect(all.indeterminate).toBe(true);
    expect(
      must<HTMLInputElement>('input[aria-label="选择 readme.md"]').checked,
    ).toBe(true);
    expect(
      must<HTMLInputElement>('input[aria-label="选择 docs"]').checked,
    ).toBe(false);
  });

  it('点行 / 双击目录 / Enter / 表头排序 / 全选各自抛出对应事件', () => {
    const { wrapper } = mountList(columnsFor(1200, true));
    const [dirRow, fileRow] = queryAll('[data-hf-row]');
    if (!dirRow || !fileRow) throw new Error('缺少行');

    fileRow.click();
    expect(wrapper.emitted('rowClick')?.[0]?.[0]).toEqual(fileEntry);

    fileRow.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(wrapper.emitted('enterDir')).toBeUndefined();
    dirRow.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(wrapper.emitted('enterDir')?.[0]?.[0]).toEqual(dirEntry);

    dirRow.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }),
    );
    expect(wrapper.emitted('enterDir')).toHaveLength(2);
    fileRow.dispatchEvent(
      new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }),
    );
    expect(wrapper.emitted('rowClick')).toHaveLength(2);

    must('button[aria-label="按大小排序"]').click();
    expect(wrapper.emitted('sort')?.[0]).toEqual(['size']);

    must('input[aria-label="全选"]').click();
    expect(wrapper.emitted('selectAll')).toHaveLength(1);
  });

  it('勾选框：抛 toggleSelect，不触发行点击', () => {
    const { wrapper } = mountList(columnsFor(1200, true));
    must('input[aria-label="选择 docs"]').click();
    expect(wrapper.emitted('toggleSelect')?.[0]?.[0]).toEqual(dirEntry);
    expect(wrapper.emitted('rowClick')).toBeUndefined();
  });

  it('宽屏：详情 / 下载是独立按钮，目录没有下载按钮，点击不冒泡到行', () => {
    const { actions, wrapper } = mountList(columnsFor(1200, false));
    expect(document.querySelector('button[aria-label="下载 docs"]')).toBeNull();
    must('button[aria-label="下载 readme.md"]').click();
    expect(actions.onDownload).toHaveBeenCalledWith(fileEntry);
    must('button[aria-label="详情 docs"]').click();
    expect(actions.onDetails).toHaveBeenCalledWith(dirEntry);
    expect(wrapper.emitted('rowClick')).toBeUndefined();
  });

  it('窄屏：只剩更多操作菜单，并出现大小 · 时间副行', () => {
    mountList(columnsFor(375, false));
    expect(document.querySelector('button[aria-label="详情 docs"]')).toBeNull();
    expect(
      document.querySelector('button[aria-label="更多操作 readme.md"]'),
    ).not.toBeNull();
    const fileRow = must('[data-path="a b/readme.md"]');
    const secondary = fileRow.querySelector('p.text-muted-foreground');
    expect(secondary?.textContent).toContain(' · ');
  });
});

describe('更多操作菜单（新增）', () => {
  async function openMenu(entry: HumanFileEntry, actions: EntryActions) {
    mountBody(ListView, {
      entries: [entry],
      dirPath: '',
      columns: columnsFor(375, false),
      sort: SORT,
      focusedPath: null,
      selected: new Set<string>(),
      allState: 'none',
      actions,
    });
    userClick(must(`button[aria-label="更多操作 ${entry.name}"]`));
    await settle();
    return queryAll('[role="menuitem"]');
  }

  it('文件：详情 / 下载 / 重命名 / 移动 / 编辑 / 删除，逐项调用对应回调', async () => {
    const actions = makeActions();
    const items = await openMenu(fileEntry, actions);
    expect(items.map((el) => el.textContent?.trim())).toEqual([
      '详情',
      '下载',
      '重命名',
      '移动',
      '编辑',
      '删除',
    ]);
    const del = items.find((el) => el.textContent?.trim() === '删除');
    if (!del) throw new Error('缺少删除项');
    userClick(del);
    await settle();
    expect(actions.onDelete).toHaveBeenCalledWith(fileEntry);
  });

  it('不可编辑的文件没有「编辑」；目录没有「下载」「编辑」', async () => {
    const actions = { ...makeActions(), editable: () => false };
    const items = await openMenu(fileEntry, actions);
    expect(items.map((el) => el.textContent?.trim())).not.toContain('编辑');
    cleanup();
    const dirItems = await openMenu(dirEntry, makeActions());
    expect(dirItems.map((el) => el.textContent?.trim())).toEqual([
      '详情',
      '重命名',
      '移动',
      '暂不支持删除文件夹',
    ]);
  });
});

describe('树视图交互（新增）', () => {
  it('点展开箭头只抛 toggleExpand；点行抛 rowClick；错误行可见', () => {
    const wrapper = mountBody(TreeView, {
      rows: TREE_ROWS,
      columns: columnsFor(1200, true),
      selected: new Set<string>(['docs']),
      focusedPath: null,
      actions: makeActions(),
      error: '加载失败',
    });
    expect(must('[role="alert"]').textContent?.trim()).toBe('加载失败');
    const items = queryAll('[role="treeitem"]');
    expect(items[0]?.getAttribute('aria-selected')).toBe('true');
    expect(items[0]?.getAttribute('aria-expanded')).toBe('true');
    expect(items[1]?.getAttribute('aria-selected')).toBe('false');
    expect(items[1]?.getAttribute('aria-expanded')).toBeNull();
    expect(must('[data-path="docs/readme.md"]').dataset.treeIndex).toBe('1');

    must('button[aria-label="收起 docs"]').click();
    expect(wrapper.emitted('toggleExpand')?.[0]).toEqual(['docs']);
    expect(wrapper.emitted('rowClick')).toBeUndefined();

    must('[data-path="docs/readme.md"]').click();
    expect(wrapper.emitted('rowClick')?.[0]?.[0]).toEqual(TREE_ROWS[1]);
  });
});
