import type { Component } from 'vue';

import { mount } from '@vue/test-utils';

import {
  cleanup,
  must,
  query,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { ApiError } from '@/lib/api-error';
import { humanFilesApi } from '@/lib/human-files-api';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import HumanFilesPanel from './human-files-panel.vue';

const wrappers: Array<{ unmount: () => void }> = [];

function renderPanel() {
  const client = new QueryClient();
  const host: Component = {
    components: { HumanFilesPanel },
    template: `<HumanFilesPanel human-name="alice" active />`,
  };
  wrappers.push(
    mount(host, {
      attachTo: document.body,
      global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
    }),
  );
}

function hasText(text: string): boolean {
  return queryAll('*').some(
    (el) => el.children.length === 0 && el.textContent?.trim() === text,
  );
}

function buttonsNamed(name: string): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('button').filter(
    (item) =>
      item.getAttribute('aria-label') === name ||
      item.textContent?.trim() === name,
  );
}

async function findButton(name: string): Promise<HTMLButtonElement> {
  return vi.waitFor(() => {
    const found = buttonsNamed(name)[0];
    if (!found) throw new Error(`找不到按钮：${name}`);
    return found;
  });
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.restoreAllMocks();
});

describe('HumanFilesPanel', () => {
  it('403 → 无权限（no retry button, the denial is not transient）', async () => {
    vi.spyOn(humanFilesApi, 'listDirectory').mockRejectedValue(
      new ApiError('forbidden', 403, '/api/agentteams/humans/alice/files'),
    );
    renderPanel();
    await vi.waitFor(() =>
      expect(must('[role="alert"]').textContent).toContain('无权限'),
    );
    expect(buttonsNamed('重试')).toHaveLength(0);
  });

  it('404 → 不存在或不可见（controller hides "missing" and "not visible" alike）', async () => {
    vi.spyOn(humanFilesApi, 'listDirectory').mockRejectedValue(
      new ApiError('not found', 404, '/api/agentteams/humans/alice/files'),
    );
    renderPanel();
    await vi.waitFor(() =>
      expect(must('[role="alert"]').textContent).toContain('不存在或不可见'),
    );
  });

  it('lists a directory, enters a subdirectory and offers a download per file', async () => {
    const listDirectory = vi
      .spyOn(humanFilesApi, 'listDirectory')
      .mockResolvedValueOnce({
        path: 'files/',
        entries: [
          { name: 'docs', type: 'directory', size: 0 },
          { name: 'readme.md', type: 'file', size: 2048 },
        ],
      })
      .mockResolvedValueOnce({
        path: 'files/docs/',
        entries: [{ name: 'a.md', type: 'file', size: 10 }],
      });
    renderPanel();

    await vi.waitFor(() => expect(hasText('readme.md')).toBe(true));
    expect(hasText('2.0 KB')).toBe(true);

    userClick(await findButton('docs'));

    await vi.waitFor(() => expect(hasText('a.md')).toBe(true));
    expect(listDirectory).toHaveBeenLastCalledWith('alice', 'docs');
    // Breadcrumb: the root crumb ("文件") plus the current directory segment,
    // alongside the view switch that also reads 文件.
    expect(buttonsNamed('文件')).toHaveLength(2);
    expect(buttonsNamed('docs')).toHaveLength(1);
  });

  it('downloads through the API with the files-relative path', async () => {
    vi.spyOn(humanFilesApi, 'listDirectory').mockResolvedValue({
      path: 'files/docs/',
      entries: [{ name: 'a.md', type: 'file', size: 10 }],
    });
    const download = vi
      .spyOn(humanFilesApi, 'download')
      .mockResolvedValue(new Blob(['x']));
    const createObjectURL = vi.fn(() => 'blob:x');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectURL,
      configurable: true,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectURL,
      configurable: true,
    });

    renderPanel();
    userClick(await findButton('下载 a.md'));

    await vi.waitFor(() =>
      expect(download).toHaveBeenCalledWith('alice', 'a.md'),
    );
    await vi.waitFor(() => expect(createObjectURL).toHaveBeenCalled());
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:x');
  });

  it('回收站 shows the original path, size and deleter (read-only)', async () => {
    vi.spyOn(humanFilesApi, 'listDirectory').mockResolvedValue({
      path: 'files/',
      entries: [],
    });
    vi.spyOn(humanFilesApi, 'listTrash').mockResolvedValue([
      {
        id: '20261101T090000Z-aaaa',
        path: 'docs/a.md',
        size: 2048,
        deletedAt: '2026-11-01T09:00:00Z',
        caller: 'alice',
        role: 'admin',
      },
    ]);
    renderPanel();

    userClick(await findButton('回收站'));

    await vi.waitFor(() => expect(hasText('docs/a.md')).toBe(true));
    expect(
      queryAll('span').some((el) => /删除者 alice/.test(el.textContent ?? '')),
    ).toBe(true);
    expect(hasText('只读')).toBe(true);
    expect(query('button[aria-label^="下载"]')).toBeNull();
  });
});
