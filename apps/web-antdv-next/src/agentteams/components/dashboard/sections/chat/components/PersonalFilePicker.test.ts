import { mount } from '@vue/test-utils';

import { cleanup } from '@/components/ui/_shared/test-helpers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { humanFilesApi } from '@/lib/human-files-api';
import { useMatrixStore } from '@/lib/matrix-store';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import PersonalFilePicker from './PersonalFilePicker.vue';

vi.mock('@/lib/agentteams-api', () => ({
  agentteamsApi: { listHumans: vi.fn() },
}));
vi.mock('@/lib/human-files-api', async (original) => ({
  ...(await original<typeof import('@/lib/human-files-api')>()),
  humanFilesApi: { listDirectory: vi.fn(), download: vi.fn() },
}));

const wrappers: Array<{ unmount: () => void }> = [];

beforeEach(() => {
  vi.resetAllMocks();
  useAgentTeamsStore.setState({ sessionUser: 'alice-resource', userLevel: 2 });
  useMatrixStore.setState({ userId: '@alice:test' });
  vi.mocked(humanFilesApi.listDirectory).mockResolvedValue({
    path: '',
    entries: [{ name: 'docs', type: 'directory', size: 0 }],
  });
  vi.mocked(humanFilesApi.download).mockResolvedValue(
    new Blob(['report'], { type: 'text/markdown' }),
  );
});
afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
});

function show() {
  const send = vi.fn().mockResolvedValue(undefined);
  const done = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  wrappers.push(
    mount(PersonalFilePicker, {
      attachTo: document.body,
      props: { onSend: send, onDone: done },
      global: { plugins: [[VueQueryPlugin, { queryClient }]] },
    }),
  );
  return { send, done };
}

function accName(el: Element): string {
  return (el.getAttribute('aria-label') ?? el.textContent ?? '')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

function queryNamed<T extends HTMLElement>(
  selector: string,
  name: string,
): null | T {
  return (
    [...document.querySelectorAll<T>(selector)].find(
      (el) => accName(el) === name,
    ) ?? null
  );
}

async function waitFor<T>(read: () => T, timeout = 2000): Promise<T> {
  const start = Date.now();
  for (;;) {
    try {
      return read();
    } catch (error) {
      if (Date.now() - start > timeout) throw error;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
  }
}

function findNamed<T extends HTMLElement>(
  selector: string,
  name: string,
): Promise<T> {
  return waitFor(() => {
    const el = queryNamed<T>(selector, name);
    if (!el) throw new Error(`找不到 ${selector}：${name}`);
    return el;
  });
}

function findAlert(): Promise<HTMLElement> {
  return waitFor(() => {
    const el = document.querySelector<HTMLElement>('[role="alert"]');
    if (!el) throw new Error('找不到 role=alert');
    return el;
  });
}

function getButton(name: string): HTMLButtonElement {
  const el = queryNamed<HTMLButtonElement>('button', name);
  if (!el) throw new Error(`找不到按钮：${name}`);
  return el;
}

it('browses nested files and sends actual bytes using the verified ordinary Human resource', async () => {
  const { send, done } = show();
  const docs = await findNamed<HTMLButtonElement>('button', 'docs');
  vi.mocked(humanFilesApi.listDirectory).mockResolvedValue({
    path: 'docs',
    entries: [{ name: '报告.md', path: 'docs/报告.md', type: 'file', size: 6 }],
  });
  docs.click();
  await waitFor(() =>
    expect(humanFilesApi.listDirectory).toHaveBeenCalledWith(
      'alice-resource',
      'docs',
    ),
  );
  const report = await findNamed<HTMLInputElement>(
    'input[type="radio"]',
    '报告.md',
  );
  report.click();
  await waitFor(() => expect(getButton('发送到当前会话').disabled).toBe(false));
  getButton('发送到当前会话').click();
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(agentteamsApi.listHumans).not.toHaveBeenCalled();
  expect(humanFilesApi.download).toHaveBeenCalledWith(
    'alice-resource',
    'docs/报告.md',
    { size: 6 },
  );
  const file = send.mock.calls[0]?.[0] as File;
  expect(file.name).toBe('报告.md');
  expect(file.size).toBe(6);
  expect(file.type).toBe('text/markdown');
});

it('resolves admin by Matrix identity rather than selecting another user', async () => {
  useAgentTeamsStore.setState({ sessionUser: 'admin', userLevel: 3 });
  vi.mocked(agentteamsApi.listHumans).mockResolvedValue([
    { name: 'wrong', matrixUserID: '@other:test' },
    { name: 'admin-human', matrixUserID: '@alice:test' },
  ] as Awaited<ReturnType<typeof agentteamsApi.listHumans>>);
  show();
  await findNamed('button', 'docs');
  expect(humanFilesApi.listDirectory).toHaveBeenCalledWith('admin-human', '');
});

it('does not browse other Humans when the admin identity is missing', async () => {
  useAgentTeamsStore.setState({ userLevel: 3 });
  vi.mocked(agentteamsApi.listHumans).mockResolvedValue([
    { name: 'other', matrixUserID: '@other:test' },
  ] as Awaited<ReturnType<typeof agentteamsApi.listHumans>>);
  show();
  const alert = await findAlert();
  expect(alert.textContent).toContain('尚未就绪');
  expect(humanFilesApi.listDirectory).not.toHaveBeenCalled();
});

it('keeps the dialog open and permits retry after a file download failure', async () => {
  vi.mocked(humanFilesApi.listDirectory).mockResolvedValue({
    path: '',
    entries: [{ name: 'file.txt', type: 'file', size: 6 }],
  });
  vi.mocked(humanFilesApi.download).mockRejectedValueOnce(
    new Error('读取失败'),
  );
  const { send, done } = show();
  const radio = await findNamed<HTMLInputElement>(
    'input[type="radio"]',
    'file.txt',
  );
  radio.click();
  await waitFor(() => expect(getButton('发送到当前会话').disabled).toBe(false));
  getButton('发送到当前会话').click();
  const alert = await findAlert();
  expect(alert.textContent).toContain('读取失败');
  expect(send).not.toHaveBeenCalled();
  expect(done).not.toHaveBeenCalled();
  getButton('发送到当前会话').click();
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
});
