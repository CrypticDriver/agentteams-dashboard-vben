import type { Component } from 'vue';

import { mount } from '@vue/test-utils';

import { cleanup } from '@/components/ui/_shared/test-helpers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { humanFilesApi } from '@/lib/human-files-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import SaveToHumanFiles from './save-to-human-files.vue';

vi.mock('@/lib/agentteams-api', () => ({
  agentteamsApi: { getHuman: vi.fn(), listHumans: vi.fn() },
}));
vi.mock('@/lib/human-files-api', () => ({
  humanFilesApi: { uploadFile: vi.fn() },
}));

const wrappers: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.resetAllMocks();
  useAgentTeamsStore.setState({ sessionUser: 'alice', userLevel: 2 });
  useMatrixStore.setState({
    userId: '@alice:test',
    accessToken: 'matrix-token',
  });
  vi.mocked(agentteamsApi.getHuman).mockResolvedValue({
    name: 'alice',
    matrixUserID: '@alice:test',
  } as Awaited<ReturnType<typeof agentteamsApi.getHuman>>);
  vi.mocked(agentteamsApi.listHumans).mockResolvedValue([
    { name: 'owner', matrixUserID: '@alice:test' } as Awaited<
      ReturnType<typeof agentteamsApi.getHuman>
    >,
  ]);
  vi.mocked(humanFilesApi.uploadFile).mockResolvedValue({
    path: '',
    size: 3,
    etag: '',
    via: 'direct',
  });
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue({ ok: true, blob: async () => new Blob(['abc']) }),
  );
});
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
});

function renderWith(client: QueryClient, filename: string, mediaUrl: string) {
  wrappers.push(
    mount(SaveToHumanFiles as Component, {
      attachTo: document.body,
      global: { plugins: [[VueQueryPlugin, { queryClient: client }]] },
      props: { filename, mediaUrl, homeserver: 'http://test' },
    }),
  );
}

function show(filename = 'report.md') {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  renderWith(client, filename, 'mxc://test/media');
  return invalidate;
}

function textOf(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

function queryButton(name: string): HTMLButtonElement | null {
  const found = [
    ...document.body.querySelectorAll<HTMLButtonElement>('button'),
  ].filter((el) => textOf(el) === name);
  if (found.length > 1) throw new Error(`按钮 ${name} 匹配到多个`);
  return found[0] ?? null;
}

function getButton(name: string): HTMLButtonElement {
  const button = queryButton(name);
  if (!button) throw new Error(`找不到按钮：${name}`);
  return button;
}

async function waitFor<T>(get: () => null | T): Promise<T> {
  for (let i = 0; i < 100; i++) {
    const found = get();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('等待超时');
}

const findButton = (name: string) => waitFor(() => queryButton(name));
const findAlert = () =>
  waitFor(() => document.body.querySelector('[role="alert"]'));

describe('saveToHumanFiles', () => {
  it('copies authenticated media to the current Human and refreshes their file queries', async () => {
    const invalidate = show('../report.md');
    getButton('保存到我的文件').click();
    const saved = await findButton('已保存到我的文件');
    expect(saved.disabled).toBe(true);
    expect(agentteamsApi.getHuman).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining('/api/matrix/media/'),
      expect.objectContaining({
        headers: { Authorization: 'Bearer matrix-token' },
      }),
    );
    expect(humanFilesApi.uploadFile).toHaveBeenCalledWith(
      'alice',
      expect.stringMatching(/^聊天附件\/\d+-report\.md$/),
      expect.any(Blob),
      { fileName: 'report.md' },
    );
    expect(invalidate).toHaveBeenCalled();
  });

  it('does not write to a Human whose Matrix identity differs from the current account', async () => {
    useAgentTeamsStore.setState({ userLevel: 3 });
    vi.mocked(agentteamsApi.listHumans).mockResolvedValue([
      { name: 'alice', matrixUserID: '@someone-else:test' } as Awaited<
        ReturnType<typeof agentteamsApi.getHuman>
      >,
    ]);
    show();
    getButton('保存到我的文件').click();
    expect(textOf(await findAlert())).toContain('Human');
    expect(fetch).not.toHaveBeenCalled();
    expect(humanFilesApi.uploadFile).not.toHaveBeenCalled();
  });

  it('reports failed media downloads and permits retry without claiming success', async () => {
    vi.mocked(fetch).mockResolvedValue({ ok: false, status: 403 } as Response);
    show();
    getButton('保存到我的文件').click();
    expect(textOf(await findAlert())).toContain('403');
    expect(humanFilesApi.uploadFile).not.toHaveBeenCalled();
    expect(getButton('保存到我的文件').disabled).toBe(false);
  });

  it('does not expose the Matrix token to external attachment URLs', async () => {
    renderWith(new QueryClient(), 'report.md', 'https://example.org/report.md');
    getButton('保存到我的文件').click();
    await findButton('已保存到我的文件');
    expect(fetch).toHaveBeenCalledWith('https://example.org/report.md', {
      headers: {},
    });
  });

  it('reports upload failure without showing a saved result', async () => {
    vi.mocked(humanFilesApi.uploadFile).mockRejectedValue(
      new Error('配额不足'),
    );
    show();
    getButton('保存到我的文件').click();
    expect(textOf(await findAlert())).toContain('配额不足');
    expect(queryButton('已保存到我的文件')).toBeNull();
  });

  it('reports an admin personal area that is not ready without asking for manual binding', async () => {
    useAgentTeamsStore.setState({ userLevel: 3 });
    vi.mocked(agentteamsApi.listHumans).mockResolvedValue([]);
    show();
    getButton('保存到我的文件').click();
    expect(textOf(await findAlert())).toContain('尚未就绪');
    expect(fetch).not.toHaveBeenCalled();
    expect(humanFilesApi.uploadFile).not.toHaveBeenCalled();
  });

  it('resolves the admin personal area by Matrix identity even when its Human name differs', async () => {
    useAgentTeamsStore.setState({ userLevel: 3 });
    show();
    getButton('保存到我的文件').click();
    await findButton('已保存到我的文件');
    expect(humanFilesApi.uploadFile).toHaveBeenCalledWith(
      'owner',
      expect.any(String),
      expect.any(Blob),
      { fileName: 'report.md' },
    );
  });
});
