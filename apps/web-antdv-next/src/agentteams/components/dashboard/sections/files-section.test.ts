import type {
  HumanFileEntry,
  HumanFileListResponse,
} from '@/lib/human-files-api';

import type { VNode } from 'vue';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  must,
  query,
  settle,
  typeInto,
} from '@/components/ui/_shared/test-helpers';
import { toast } from '@/core/toast';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { ApiError } from '@/lib/api-error';
import { humanFileDownloadUrl, humanFilesApi } from '@/lib/human-files-api';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { notification } from 'antdv-next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import FilesSection from './files-section.vue';

vi.mock('@/hooks/use-agentteams-humans', async () => {
  const { ref } = await import('vue');
  return {
    useHumans: () => ({
      data: ref([]),
      isLoading: ref(false),
      isError: ref(false),
    }),
  };
});

class ResizeObserverStub {
  disconnect() {}
  observe() {}
  unobserve() {}
}

const ENTRIES: HumanFileListResponse = {
  path: '',
  entries: [
    { name: 'docs', type: 'directory', size: 0 },
    {
      name: 'readme.md',
      type: 'file',
      size: 2048,
      updatedAt: '2026-11-02T10:00:00Z',
    },
  ],
};

const wrappers: Array<{ unmount: () => void }> = [];

function renderSection(props?: { initialHuman?: string }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = mount(FilesSection, {
    attachTo: document.body,
    props: props ?? { initialHuman: 'alice' },
    global: { plugins: [[VueQueryPlugin, { queryClient }]] },
  });
  wrappers.push(wrapper);
  return wrapper;
}

// —— testing-library 等价查询（按可访问名找按钮 / 按 label 找输入框 / 轮询等待） ——

function accName(el: Element): string {
  return (el.getAttribute('aria-label') ?? el.textContent ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function allButtons(
  name: RegExp | string,
  root: ParentNode = document,
): HTMLElement[] {
  return [
    ...root.querySelectorAll<HTMLElement>('button, [role="button"]'),
  ].filter((el) => {
    const label = accName(el);
    return typeof name === 'string' ? label === name : name.test(label);
  });
}

function queryButton(
  name: RegExp | string,
  root: ParentNode = document,
): HTMLElement | null {
  return allButtons(name, root)[0] ?? null;
}

function getButton(
  name: RegExp | string,
  root: ParentNode = document,
): HTMLElement {
  const el = queryButton(name, root);
  if (!el) throw new Error(`找不到按钮：${String(name)}`);
  return el;
}

async function waitFor<T>(fn: () => T, timeout = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      return fn();
    } catch (error) {
      if (Date.now() - start > timeout) throw error;
    }
    await settle(10);
  }
}

function findButton(
  name: RegExp | string,
  root: ParentNode = document,
  timeout = 2000,
): Promise<HTMLElement> {
  return waitFor(() => getButton(name, root), timeout);
}

function find<T extends HTMLElement = HTMLElement>(
  selector: string,
  timeout = 2000,
): Promise<T> {
  return waitFor(() => must<T>(selector), timeout);
}

function byText(text: RegExp | string): HTMLElement | null {
  const all = [...document.body.querySelectorAll<HTMLElement>('*')];
  return (
    all.find((el) => {
      const own = [...el.childNodes]
        .filter((n) => n.nodeType === Node.TEXT_NODE)
        .map((n) => n.textContent ?? '')
        .join('')
        .replaceAll(/\s+/g, ' ')
        .trim();
      if (own === '') return false;
      return typeof text === 'string' ? own === text : text.test(own);
    }) ?? null
  );
}

function findText(text: RegExp | string, timeout = 2000): Promise<HTMLElement> {
  return waitFor(() => {
    const el = byText(text);
    if (!el) throw new Error(`找不到文本：${String(text)}`);
    return el;
  }, timeout);
}

function byLabel(text: RegExp | string): HTMLInputElement | null {
  const aria = [...document.querySelectorAll<HTMLInputElement>('[aria-label]')];
  const direct = aria.find((el) => {
    const label = el.getAttribute('aria-label') ?? '';
    return typeof text === 'string' ? label === text : text.test(label);
  });
  if (direct) return direct;
  for (const label of document.querySelectorAll('label')) {
    const content = (label.textContent ?? '').trim();
    const hit =
      typeof text === 'string' ? content === text : text.test(content);
    const id = label.getAttribute('for');
    if (hit && id) return document.querySelector<HTMLInputElement>(`#${id}`);
  }
  return null;
}

function findLabel(text: RegExp | string): Promise<HTMLInputElement> {
  return waitFor(() => {
    const el = byLabel(text);
    if (!el) throw new Error(`找不到输入框：${String(text)}`);
    return el;
  });
}

function click(el: Element, init: MouseEventInit = {}): void {
  el.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, ...init }),
  );
}

function pickFiles(files: File[]): void {
  const input = must<HTMLInputElement>('[data-testid="files-upload-input"]');
  Object.defineProperty(input, 'files', { value: files, configurable: true });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function checkbox(label: string): HTMLInputElement | null {
  return query<HTMLInputElement>(
    `input[type="checkbox"][aria-label="${label}"]`,
  );
}

function lastOf<T>(list: T[]): T {
  const item = list[list.length - 1];
  if (item === undefined) throw new Error('列表为空');
  return item;
}

async function readBytes(blob: Blob): Promise<Uint8Array> {
  return new Uint8Array(await blob.arrayBuffer());
}

beforeEach(() => {
  Object.defineProperty(globalThis, 'ResizeObserver', {
    value: ResizeObserverStub,
    configurable: true,
  });
  useAgentTeamsStore.setState({
    userLevel: 2,
    sessionUser: 'alice@example.org',
  });
  vi.spyOn(humanFilesApi, 'listDirectory').mockImplementation(
    async (_name, dir = '') => (dir ? { path: dir, entries: [] } : ENTRIES),
  );
  vi.spyOn(humanFilesApi, 'listTrash').mockResolvedValue([]);
  vi.spyOn(humanFilesApi, 'getQuota').mockResolvedValue({
    usedBytes: 2048,
    quotaBytes: 1_000_000,
  });
  vi.spyOn(humanFilesApi, 'download').mockResolvedValue(new Blob(['x']));
  vi.spyOn(humanFilesApi, 'readText').mockResolvedValue({
    text: 'hello',
    etag: '"e1"',
  });
  vi.spyOn(humanFilesApi, 'writeFile').mockResolvedValue({
    path: 'x',
    size: 1,
    etag: '"e2"',
  });
  vi.spyOn(humanFilesApi, 'deleteFile').mockResolvedValue({ trashId: 't1' });
  vi.spyOn(humanFilesApi, 'purgeTrash').mockResolvedValue(undefined);
  vi.spyOn(humanFilesApi, 'restoreTrash').mockResolvedValue(undefined);
  vi.spyOn(humanFilesApi, 'setQuota').mockResolvedValue(undefined);
  vi.spyOn(humanFilesApi, 'makeDirectory').mockResolvedValue(undefined);
  vi.spyOn(humanFilesApi, 'uploadFile').mockResolvedValue({
    path: 'a.txt',
    size: 1,
    etag: 'e',
    via: 'direct',
  });
  Object.defineProperty(URL, 'createObjectURL', {
    value: vi.fn(() => 'blob:x'),
    configurable: true,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    value: vi.fn(),
    configurable: true,
  });
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.restoreAllMocks();
});

describe('filesSection 布局与焦点', () => {
  it('默认无复选框；无修饰点击只设焦点并显示圆角详情卡', async () => {
    renderSection();
    const row = await findButton('readme.md');
    expect(checkbox('选择 readme.md')).toBeNull();

    click(row);
    const card = await find('[data-testid="file-detail-card"]');
    expect(card.classList.contains('rounded-xl')).toBe(true);
    expect(card.textContent).toContain('readme.md');
    // 焦点 ≠ 批量选择：仍无复选框。
    expect(checkbox('选择 readme.md')).toBeNull();
  });

  it('「多选」进入批量选择；Ctrl 点击自动进入多选', async () => {
    renderSection();
    await findButton('readme.md');
    click(getButton(/多选/));
    await waitFor(() => expect(checkbox('选择 readme.md')).not.toBeNull());

    click(getButton(/多选/));
    await waitFor(() => expect(checkbox('选择 readme.md')).toBeNull());

    click(getButton('docs'), { ctrlKey: true });
    await waitFor(() => expect(checkbox('选择 docs')).not.toBeNull());
  });

  it('空白点击清除焦点 / 选择 / 详情', async () => {
    renderSection();
    click(await findButton('readme.md'));
    await find('[data-testid="file-detail-card"]');
    click(must('[data-testid="files-list-header"]'));
    await waitFor(() =>
      expect(query('[data-testid="file-detail-card"]')).toBeNull(),
    );
  });

  it('列表 / 树 / 网格三视图切换', async () => {
    renderSection();
    await findButton('readme.md');

    click(getButton('树'));
    await find('[role="tree"][aria-label="文件树"]');

    click(getButton('网格'));
    await waitFor(() =>
      expect(query('[role="tree"][aria-label="文件树"]')).toBeNull(),
    );
    expect(queryButton('readme.md')).not.toBeNull();

    click(getButton('列表'));
    await find('[data-testid="files-list-header"]');
  });

  it('页面不提供文件同步入口', async () => {
    renderSection();
    await findButton('readme.md');
    expect(document.body.textContent).not.toMatch(/同步/);
    expect(queryButton(/同步/)).toBeNull();
  });

  it('403/404 列表 → 无权限或不存在占位', async () => {
    vi.spyOn(humanFilesApi, 'listDirectory').mockRejectedValue(
      new ApiError('forbidden', 404, '/api/agentteams/humans/alice/files'),
    );
    renderSection();
    const alert = await find('[role="alert"]');
    expect(alert.textContent).toContain('无权限或不存在');
  });
});

describe('filesSection 全局搜索', () => {
  const RECURSIVE = [
    { path: 'docs/a/report.md', size: 100, updatedAt: '2026-11-02T10:00:00Z' },
  ];

  it('≥2 字符 → listRecursive(limit 1000) + 结果列表 + 隐藏面包屑', async () => {
    const spy = vi
      .spyOn(humanFilesApi, 'listRecursive')
      .mockResolvedValue({ entries: RECURSIVE, nextKey: null });
    renderSection();
    const input = await findLabel('搜索全部文件');
    expect(input.classList.contains('h-11')).toBe(true);
    expect(input.getAttribute('placeholder')).toBe(
      '搜索全部文件（名称或路径）',
    );

    typeInto(input, 'report');

    await findText(/搜索结果 · 1 项/, 3000);
    expect(spy).toHaveBeenCalledWith(
      'alice',
      expect.objectContaining({ limit: 1000 }),
    );
    await findButton('report.md');
    expect(byText('docs/a')).not.toBeNull();
    // 搜索态隐藏面包屑 + 目录内容。
    expect(queryButton('我的文件')).toBeNull();
    expect(queryButton('readme.md')).toBeNull();
  });

  it('<2 字符只提示，不发请求且目录内容不受影响', async () => {
    renderSection();
    await findButton('readme.md');
    const spy = vi.spyOn(humanFilesApi, 'listRecursive');
    typeInto(must<HTMLInputElement>('[aria-label="搜索全部文件"]'), 'r');

    await findText('输入至少 2 个字符');
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(spy).not.toHaveBeenCalled();
    expect(queryButton('readme.md')).not.toBeNull();
  });

  it('目录结果 → 进入目录并清空搜索', async () => {
    vi.spyOn(humanFilesApi, 'listRecursive').mockResolvedValue({
      entries: RECURSIVE,
      nextKey: null,
    });
    renderSection();
    const input = await findLabel('搜索全部文件');
    typeInto(input, 'docs');

    await findText(/搜索结果/, 3000);
    click(await findButton('docs', document, 3000));

    await waitFor(() => expect(input.value).toBe(''));
    await waitFor(() =>
      expect(humanFilesApi.listDirectory).toHaveBeenCalledWith(
        'alice',
        'docs',
        expect.anything(),
      ),
    );
    await findButton('我的文件');
  });

  it('文件结果 → 选中详情但保留搜索结果', async () => {
    vi.spyOn(humanFilesApi, 'listRecursive').mockResolvedValue({
      entries: RECURSIVE,
      nextKey: null,
    });
    renderSection();
    const input = await findLabel('搜索全部文件');
    typeInto(input, 'report');

    click(await findButton('report.md', document, 3000));

    await find('[data-testid="file-detail-card"]');
    expect(byText(/搜索结果 · 1 项/)).not.toBeNull();
    expect(input.value).toBe('report');
  });

  it('404/403/501 → 全局搜索不可用，目录内容照常', async () => {
    vi.spyOn(humanFilesApi, 'listRecursive').mockRejectedValue(
      new ApiError('forbidden', 404, '/api/agentteams/humans/alice/files'),
    );
    renderSection();
    typeInto(await findLabel('搜索全部文件'), 'rep');

    await findText(/全局搜索不可用/, 3000);
    expect(queryButton('readme.md')).not.toBeNull();
  });

  it('nextKey → 「结果基于前 N 项」+ 加载更多（显式 cursor）', async () => {
    const spy = vi
      .spyOn(humanFilesApi, 'listRecursive')
      .mockResolvedValueOnce({
        entries: [{ path: 'docs/a.txt', size: 1 }],
        nextKey: 'k1',
      })
      .mockResolvedValueOnce({
        entries: [{ path: 'docs/b.txt', size: 2 }],
        nextKey: null,
      });
    renderSection();
    typeInto(await findLabel('搜索全部文件'), 'docs');

    await findText(/结果基于前 2 项/, 3000);
    click(getButton('加载更多'));

    await waitFor(() =>
      expect(spy).toHaveBeenLastCalledWith(
        'alice',
        expect.objectContaining({ cursor: 'k1', limit: 1000 }),
      ),
    );
    await findButton('b.txt');
  });
});

describe('filesSection 操作', () => {
  it('上传队列：选择文件 → uploadFile 到当前目录', async () => {
    renderSection();
    await findButton('readme.md');
    const file = new File(['abc'], 'a.txt', { type: 'text/plain' });
    pickFiles([file]);

    await waitFor(() => expect(humanFilesApi.uploadFile).toHaveBeenCalled());
    const [name, path] =
      vi.mocked(humanFilesApi.uploadFile).mock.calls[0] ?? [];
    expect(name).toBe('alice');
    expect(path).toBe('a.txt');
    await find('[data-testid="upload-queue"]');
  });

  it('重命名：读 → 写新名 → 删旧名', async () => {
    renderSection();
    click(await findButton('readme.md'));
    click(await findButton(/重命名/));
    const input = await findLabel('新名称');
    typeInto(input, 'renamed.md');
    // 原版靠 Radix 给弹窗外内容加 aria-hidden 来消歧；这里显式限定在弹窗内找按钮。
    click(getButton('保存', await find('[role="dialog"]')));

    await waitFor(() =>
      expect(humanFilesApi.writeFile).toHaveBeenCalledWith(
        'alice',
        'renamed.md',
        expect.anything(),
      ),
    );
    await waitFor(() =>
      expect(humanFilesApi.deleteFile).toHaveBeenCalledWith(
        'alice',
        'readme.md',
      ),
    );
    await waitFor(() =>
      expect(humanFilesApi.purgeTrash).toHaveBeenCalledWith('alice', 't1'),
    );
  });

  it('移动：目标目录 + 文件名', async () => {
    renderSection();
    click(await findButton('readme.md'));
    click(await findButton(/移动/));
    const input = await findLabel(/目标目录/);
    typeInto(input, 'docs');
    click(getButton('移动', await find('[role="dialog"]')));

    await waitFor(() =>
      expect(humanFilesApi.writeFile).toHaveBeenCalledWith(
        'alice',
        'docs/readme.md',
        expect.anything(),
      ),
    );
  });

  it('删除：确认后 deleteFile（软删）', async () => {
    renderSection();
    click(await findButton('readme.md'));
    const card = await find('[data-testid="file-detail-card"]');
    click(getButton(/删除/, card));

    const dialog = await find('[role="dialog"]');
    click(lastOf(allButtons('删除', dialog)));

    await waitFor(() =>
      expect(humanFilesApi.deleteFile).toHaveBeenCalledWith(
        'alice',
        'readme.md',
      ),
    );
  });

  it('回收站：恢复调用 restoreTrash', async () => {
    vi.spyOn(humanFilesApi, 'listTrash').mockResolvedValue([
      {
        id: 't9',
        path: 'old.txt',
        size: 10,
        deletedAt: '2026-11-01T00:00:00Z',
      },
    ]);
    renderSection();
    await findButton('readme.md');
    click(getButton(/回收站/));
    const restore = await findButton('恢复 old.txt');
    click(restore);
    await waitFor(() =>
      expect(humanFilesApi.restoreTrash).toHaveBeenCalledWith(
        'alice',
        't9',
        false,
      ),
    );
  });

  it('配额：MB 输入 → setQuota 字节（十进制）', async () => {
    useAgentTeamsStore.setState({ userLevel: 3, sessionUser: 'admin' });
    renderSection();
    await findButton('readme.md');
    click(await findButton('编辑配额'));
    const input = await findLabel('容量');
    typeInto(input, '2');
    const dialog = await find('[role="dialog"]');
    click(getButton('保存', dialog));
    await waitFor(() =>
      expect(humanFilesApi.setQuota).toHaveBeenCalledWith('alice', 2_000_000),
    );
  });
});

describe('filesSection 刷新与远端变化', () => {
  it('手动刷新：按钮在飞时禁用，旧列表留在屏上（不换骨架）', async () => {
    const pending: { resolve?: (_value: HumanFileListResponse) => void } = {};
    vi.mocked(humanFilesApi.listDirectory)
      .mockResolvedValueOnce(ENTRIES)
      .mockImplementationOnce(
        () =>
          new Promise<HumanFileListResponse>((resolve) => {
            pending.resolve = resolve;
          }),
      );
    renderSection();
    await findButton('readme.md');

    const refresh = getButton('刷新') as HTMLButtonElement;
    click(refresh);
    await waitFor(() =>
      expect((getButton('刷新') as HTMLButtonElement).disabled).toBe(true),
    );
    // 旧数据原位保留：没有骨架，只有一条轻量「后台更新中」提示。
    expect(queryButton('readme.md')).not.toBeNull();
    expect(query('[data-testid="files-updating-bar"]')).not.toBeNull();
    expect(document.querySelector('.shimmer')).toBeNull();

    pending.resolve?.(ENTRIES);
    await waitFor(() =>
      expect((getButton('刷新') as HTMLButtonElement).disabled).toBe(false),
    );
  });

  it('刷新保留焦点与选中：条目仍在则原地不动', async () => {
    renderSection();
    await findButton('readme.md');
    click(getButton(/多选/));
    await settle();
    // 多选态下无修饰点击 = 聚焦 + 选中该项。
    click(getButton('readme.md'));
    await find('[data-testid="file-detail-card"]');
    expect(checkbox('选择 readme.md')?.checked).toBe(true);

    click(getButton('刷新'));
    await waitFor(() =>
      expect(humanFilesApi.listDirectory).toHaveBeenCalledTimes(2),
    );
    await waitFor(() =>
      expect((getButton('刷新') as HTMLButtonElement).disabled).toBe(false),
    );

    expect(query('[data-testid="file-detail-card"]')).not.toBeNull();
    expect(checkbox('选择 readme.md')?.checked).toBe(true);
  });

  it('刷新后条目消失：摘掉选中 / 关掉详情并提示', async () => {
    renderSection();
    await findButton('readme.md');
    click(getButton(/多选/));
    await settle();
    click(getButton('readme.md'));
    await find('[data-testid="file-detail-card"]');
    const info = vi.spyOn(toast, 'info');

    vi.mocked(humanFilesApi.listDirectory).mockResolvedValueOnce({
      path: '',
      entries: [{ name: 'docs', type: 'directory', size: 0 }],
    });
    click(getButton('刷新'));

    await waitFor(() =>
      expect(query('[data-testid="file-detail-card"]')).toBeNull(),
    );
    await waitFor(() => expect(info).toHaveBeenCalled());
    expect(String(info.mock.calls[0]?.[0])).toMatch(/已从选择中移除/);
    expect(queryButton('readme.md')).toBeNull();
  });

  it('搜索词变化：旧结果留屏到新结果到达（keepPreviousData）', async () => {
    const pending: {
      resolve?: (_value: {
        entries: { path: string; size: number }[];
        nextKey: null;
      }) => void;
    } = {};
    const spy = vi
      .spyOn(humanFilesApi, 'listRecursive')
      .mockResolvedValueOnce({
        entries: [{ path: 'docs/report.md', size: 10 }],
        nextKey: null,
      })
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            pending.resolve = resolve;
          }),
      );
    renderSection();
    const input = await findLabel('搜索全部文件');
    typeInto(input, 'repo');
    await findButton('report.md', document, 3000);

    typeInto(input, 'report');
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2), 3000);
    // 新结果未回：上一批结果不闪空，配「后台更新中」提示。
    expect(queryButton('report.md')).not.toBeNull();
    await waitFor(() =>
      expect(query('[data-testid="files-updating-bar"]')).not.toBeNull(),
    );

    pending.resolve?.({ entries: [], nextKey: null });
    await waitFor(() => expect(queryButton('report.md')).toBeNull());
  });

  it('递归翻页失败：已加载页保留，重试沿用原 cursor', async () => {
    const spy = vi
      .spyOn(humanFilesApi, 'listRecursive')
      .mockResolvedValueOnce({
        entries: [{ path: 'a.txt', size: 1 }],
        nextKey: 'k1',
      })
      .mockRejectedValueOnce(
        new ApiError('boom', 500, '/api/agentteams/humans/alice/files'),
      )
      .mockResolvedValueOnce({
        entries: [{ path: 'b.txt', size: 2 }],
        nextKey: null,
      });
    renderSection();
    await findButton('readme.md');
    click(getButton('全部文件'));
    await findButton('a.txt');

    click(getButton('加载更多'));
    await findText(/加载更多失败/);
    // 失败不清场：已加载的第一页仍在。
    expect(queryButton('a.txt')).not.toBeNull();

    click(getButton('重试加载更多'));
    await waitFor(() =>
      expect(spy).toHaveBeenLastCalledWith(
        'alice',
        expect.objectContaining({ cursor: 'k1' }),
      ),
    );
    await findButton('b.txt');
  });

  it('删除成功：当前目录原地摘掉，不整页刷新', async () => {
    const pending: { resolve?: (_value: HumanFileListResponse) => void } = {};
    renderSection();
    await findButton('readme.md');
    vi.mocked(humanFilesApi.listDirectory).mockImplementationOnce(
      () =>
        new Promise<HumanFileListResponse>((resolve) => {
          pending.resolve = resolve;
        }),
    );

    click(getButton('readme.md'));
    const card = await find('[data-testid="file-detail-card"]');
    click(getButton(/删除/, card));
    const dialog = await find('[role="dialog"]');
    click(lastOf(allButtons('删除', dialog)));

    // 后台重取还没回来，行已按乐观补丁消失。
    await waitFor(() => expect(queryButton('readme.md')).toBeNull());
    pending.resolve?.({
      path: '',
      entries: [{ name: 'docs', type: 'directory', size: 0 }],
    });
  });

  it('删除失败：回滚列表（行仍在）', async () => {
    vi.mocked(humanFilesApi.deleteFile).mockRejectedValueOnce(
      new ApiError('nope', 500, '/api/agentteams/humans/alice/files/readme.md'),
    );
    renderSection();
    click(await findButton('readme.md'));
    const card = await find('[data-testid="file-detail-card"]');
    click(getButton(/删除/, card));
    const dialog = await find('[role="dialog"]');
    click(lastOf(allButtons('删除', dialog)));

    expect(await find('[role="alert"]')).toBeTruthy();
    // 弹窗保持打开（错误就地提示）；关掉后列表已回滚。
    click(getButton('取消'));
    expect(await findButton('readme.md')).toBeTruthy();
  });
});

// —— 以下为新增用例（原版没有） ——

describe('filesSection 传输闭环（新增）', () => {
  /** 内存文件区：uploadFile 落盘 → listDirectory 可见 → download 取回同一份字节。 */
  function memoryStore() {
    const blobs = new Map<string, Blob>();
    vi.mocked(humanFilesApi.uploadFile).mockImplementation(
      async (_name, path, file) => {
        blobs.set(path, file);
        return { path, size: file.size, etag: 'e', via: 'direct' };
      },
    );
    vi.mocked(humanFilesApi.listDirectory).mockImplementation(
      async (_name, dir = '') => {
        const prefix = dir ? `${dir}/` : '';
        const entries: HumanFileEntry[] = dir ? [] : [...ENTRIES.entries];
        const seenDirs = new Set(
          entries.filter((e) => e.type === 'directory').map((e) => e.name),
        );
        for (const [path, blob] of blobs) {
          if (!path.startsWith(prefix)) continue;
          const rest = path.slice(prefix.length);
          const head = rest.split('/')[0] ?? rest;
          if (rest.includes('/')) {
            if (!seenDirs.has(head)) {
              seenDirs.add(head);
              entries.push({ name: head, type: 'directory', size: 0 });
            }
          } else {
            entries.push({ name: rest, type: 'file', size: blob.size });
          }
        }
        return { path: dir, entries };
      },
    );
    vi.mocked(humanFilesApi.download).mockImplementation(
      async (_name, path) => {
        const blob = blobs.get(path);
        if (!blob) throw new ApiError('not found', 404, path);
        return blob;
      },
    );
    return blobs;
  }

  async function downloadedBytes(): Promise<Uint8Array> {
    const create = vi.mocked(URL.createObjectURL);
    await waitFor(() => expect(create).toHaveBeenCalled());
    return readBytes(lastOf(create.mock.calls)[0] as Blob);
  }

  it('上传 → 列表出现该文件 → 下载到的字节与上传一致', async () => {
    memoryStore();
    renderSection();
    await findButton('readme.md');

    const bytes = new Uint8Array(4096);
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = (i * 31 + 7) % 256;
    pickFiles([new File([bytes], 'data.bin')]);

    const row = await findButton('data.bin');
    await waitFor(() =>
      expect(humanFilesApi.uploadFile).toHaveBeenCalledWith(
        'alice',
        'data.bin',
        expect.any(File),
        expect.objectContaining({ signal: expect.anything() }),
      ),
    );

    click(row);
    const card = await find('[data-testid="file-detail-card"]');
    click(getButton(/下载/, card));

    expect([...(await downloadedBytes())]).toEqual([...bytes]);
    expect(humanFilesApi.download).toHaveBeenLastCalledWith(
      'alice',
      'data.bin',
      { size: 4096 },
    );
  });

  it('特殊文件名（中文 / 空格 / # % + &）+ 多级目录：路径原样交给 API，URL 逐段编码', async () => {
    memoryStore();
    renderSection();
    await findButton('readme.md');

    // 先放一个带特殊字符的多级目录，再双击逐级进入。
    const deepDir = '多 级#1/子 目录 50%+a&b';
    const name = '中文 报告#2 100%+x&y=z.txt';
    const seed = new File(['seed'], 'seed.txt');
    await humanFilesApi.uploadFile('alice', `${deepDir}/seed.txt`, seed);
    click(getButton('刷新'));

    const top = await findButton('多 级#1');
    top.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    const sub = await findButton('子 目录 50%+a&b');
    sub.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    await findButton('seed.txt');
    expect(humanFilesApi.listDirectory).toHaveBeenCalledWith(
      'alice',
      deepDir,
      expect.anything(),
    );
    // 面包屑按段显示原始目录名。
    expect(queryButton('多 级#1')).not.toBeNull();
    expect(queryButton('子 目录 50%+a&b')).not.toBeNull();

    const payload = new TextEncoder().encode('特殊文件名内容 #%+&');
    pickFiles([new File([payload], name)]);
    const row = await findButton(name);

    const fullPath = `${deepDir}/${name}`;
    expect(humanFilesApi.makeDirectory).toHaveBeenCalledWith('alice', deepDir);
    expect(humanFilesApi.uploadFile).toHaveBeenLastCalledWith(
      'alice',
      fullPath,
      expect.any(File),
      expect.anything(),
    );

    click(row);
    const card = await find('[data-testid="file-detail-card"]');
    click(getButton(/下载/, card));
    expect([...(await downloadedBytes())]).toEqual([...payload]);
    expect(humanFilesApi.download).toHaveBeenLastCalledWith('alice', fullPath, {
      size: payload.length,
    });

    // 请求层：每一段单独 percent-encode，'/' 保留为分隔符。
    const url = humanFileDownloadUrl('alice', fullPath);
    const tail = url.slice(url.indexOf('/files/') + '/files/'.length);
    expect(tail.split('/')).toEqual(
      fullPath.split('/').map((segment) => encodeURIComponent(segment)),
    );
    expect(tail).not.toMatch(/[\s#&+]/);
    expect(tail).not.toMatch(/%(?![0-9A-F]{2})/i);
    expect(
      tail
        .split('/')
        .map((s) => decodeURIComponent(s))
        .join('/'),
    ).toBe(fullPath);
  });

  it('上传失败：队列标失败、列表不出现该文件；重试成功后出现', async () => {
    const blobs = memoryStore();
    const real = vi.mocked(humanFilesApi.uploadFile).getMockImplementation();
    vi.mocked(humanFilesApi.uploadFile).mockRejectedValueOnce(
      new ApiError('quota exceeded', 507, '/x'),
    );
    renderSection();
    await findButton('readme.md');
    pickFiles([new File(['abc'], 'fail.txt')]);

    const queue = await find('[data-testid="upload-queue"]');
    const retry = await findButton(/重试/, queue);
    expect(queryButton('fail.txt')).toBeNull();
    expect(blobs.has('fail.txt')).toBe(false);

    if (real) vi.mocked(humanFilesApi.uploadFile).mockImplementation(real);
    click(retry);
    await findButton('fail.txt');
    expect(blobs.has('fail.txt')).toBe(true);
  });
});

describe('filesSection 账号与权限（新增）', () => {
  it('只读账号（level 1）：无人员选择器，按会话用户定位文件区，带只读提示', async () => {
    useAgentTeamsStore.setState({
      userLevel: 1,
      sessionUser: '@bob:example.org',
    });
    renderSection({});
    await findButton('readme.md');

    expect(query('[aria-label="选择人员"]')).toBeNull();
    expect(byText(/当前用户：bob/)).not.toBeNull();
    expect(byText('只读提示')).not.toBeNull();
    expect(humanFilesApi.listDirectory).toHaveBeenCalledWith(
      'bob',
      '',
      expect.anything(),
    );
    expect(humanFilesApi.getQuota).toHaveBeenCalledWith(
      'bob',
      expect.anything(),
    );
  });

  it('非管理员：配额弹窗只读（输入与保存禁用，不调 setQuota）', async () => {
    renderSection();
    await findButton('readme.md');
    click(await findButton('编辑配额'));
    const input = await findLabel('容量');
    expect(input.disabled).toBe(true);
    const dialog = await find('[role="dialog"]');
    const save = getButton('保存', dialog) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    save.click();
    await settle();
    expect(humanFilesApi.setQuota).not.toHaveBeenCalled();
  });

  it('非管理员：回收站可恢复，彻底删除禁用', async () => {
    vi.spyOn(humanFilesApi, 'listTrash').mockResolvedValue([
      {
        id: 't9',
        path: 'old.txt',
        size: 10,
        deletedAt: '2026-11-01T00:00:00Z',
      },
    ]);
    renderSection();
    await findButton('readme.md');
    click(getButton(/回收站/));
    await findButton('恢复 old.txt');
    const purge = getButton('彻底删除 old.txt') as HTMLButtonElement;
    expect(purge.disabled).toBe(true);
    purge.click();
    await settle();
    expect(humanFilesApi.purgeTrash).not.toHaveBeenCalled();
  });

  it('服务端拒绝写入（403）：上传项标失败并显示原因，列表不变', async () => {
    vi.mocked(humanFilesApi.uploadFile).mockRejectedValueOnce(
      new ApiError('read-only account', 403, '/x'),
    );
    renderSection();
    await findButton('readme.md');
    pickFiles([new File(['abc'], 'denied.txt')]);

    const queue = await find('[data-testid="upload-queue"]');
    await findButton(/重试/, queue);
    expect(queryButton('denied.txt')).toBeNull();
    expect(queryButton('readme.md')).not.toBeNull();
  });

  it('管理员（level 3）：出现人员选择器，默认取会话用户对应的人员', async () => {
    useAgentTeamsStore.setState({ userLevel: 3, sessionUser: 'admin' });
    renderSection();
    await findButton('readme.md');
    expect(query('[aria-label="选择人员"]')).not.toBeNull();
    expect(byText('只读提示')).toBeNull();
  });
});

describe('filesSection 删除语义（新增，记录原版行为）', () => {
  it('默认勾选「移入回收站」→ 删除后立即 purgeTrash（原版即如此）', async () => {
    renderSection();
    click(await findButton('readme.md'));
    const card = await find('[data-testid="file-detail-card"]');
    click(getButton(/删除/, card));
    const dialog = await find('[role="dialog"]');
    click(lastOf(allButtons('删除', dialog)));

    await waitFor(() =>
      expect(humanFilesApi.purgeTrash).toHaveBeenCalledWith('alice', 't1'),
    );
  });

  it('取消勾选 → 只 deleteFile，不 purge，弹出带「撤销」的提示；撤销调 restoreTrash', async () => {
    const open = vi.spyOn(notification, 'open').mockImplementation(() => {});
    renderSection();
    click(await findButton('readme.md'));
    const card = await find('[data-testid="file-detail-card"]');
    click(getButton(/删除/, card));
    const dialog = await find('[role="dialog"]');
    const box = must<HTMLInputElement>(
      '[role="dialog"] input[type="checkbox"]',
    );
    box.checked = false;
    box.dispatchEvent(new Event('change', { bubbles: true }));
    await settle();
    click(lastOf(allButtons('删除', dialog)));

    await waitFor(() =>
      expect(humanFilesApi.deleteFile).toHaveBeenCalledWith(
        'alice',
        'readme.md',
      ),
    );
    await waitFor(() => expect(queryButton('readme.md')).toBeNull());
    expect(humanFilesApi.purgeTrash).not.toHaveBeenCalled();

    // antd 按钮会在两个汉字之间自动插空格。
    // 提示走 antd notification（jsdom 里不落 DOM），直接取它收到的配置来点「撤销」。
    await waitFor(() => expect(open).toHaveBeenCalled());
    const config = lastOf(open.mock.calls)[0] as {
      actions?: VNode;
      description?: unknown;
      duration?: unknown;
      title?: unknown;
    };
    expect(config.title).toBe('已移入回收站');
    expect(config.description).toBe('readme.md');
    expect(config.duration).toBe(8);
    const onClick = config.actions?.props?.onClick as
      | ((_event: MouseEvent) => void)
      | undefined;
    onClick?.(new MouseEvent('click'));
    await waitFor(() =>
      expect(humanFilesApi.restoreTrash).toHaveBeenCalledWith(
        'alice',
        't1',
        false,
      ),
    );
  });
});
