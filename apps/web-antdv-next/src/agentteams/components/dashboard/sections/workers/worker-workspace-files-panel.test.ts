import {
  cleanup,
  mountBody,
  must,
  query,
  queryAll,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkerWorkspaceFilesPanel from './worker-workspace-files-panel.vue';

// ── testing-library 查询的等价物（同样的归一化：trim + 折叠空白）──

function norm(text: null | string | undefined): string {
  return (text ?? '').replaceAll(/\s+/g, ' ').trim();
}

function ownText(el: Element): string {
  return norm(
    [...el.childNodes]
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent ?? '')
      .join(''),
  );
}

type Matcher = RegExp | string;

function allByText(matcher: Matcher): HTMLElement[] {
  return queryAll('body *').filter((el) => {
    const text = ownText(el);
    return typeof matcher === 'string' ? text === matcher : matcher.test(text);
  });
}

/** `screen.getByText`：恰好一个元素的自身文本匹配，否则抛错。 */
function getByText(matcher: Matcher): HTMLElement {
  const found = allByText(matcher);
  if (found.length !== 1) {
    throw new Error(
      `文本 ${String(matcher)} 期望命中 1 个，实际 ${found.length}`,
    );
  }
  return found[0] as HTMLElement;
}

/** `screen.findByText`。 */
function findByText(matcher: Matcher): Promise<HTMLElement> {
  return vi.waitFor(() => getByText(matcher));
}

/** `screen.getByRole('button', { name })`：aria-label 优先，否则取文本。 */
function getButton(name: RegExp): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').filter((el) =>
    name.test(norm(el.getAttribute('aria-label') ?? el.textContent)),
  );
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 期望命中 1 个，实际 ${found.length}`);
  }
  return found[0] as HTMLButtonElement;
}

/** `screen.findByRole('button', { name })`。 */
function findButton(name: RegExp): Promise<HTMLButtonElement> {
  return vi.waitFor(() => getButton(name));
}

/** `screen.findByLabelText`（这里只有 aria-label 一种标注方式）。 */
function findByLabel(label: string): Promise<HTMLTextAreaElement> {
  return vi.waitFor(() => must<HTMLTextAreaElement>(`[aria-label="${label}"]`));
}

function json(status: number, body: unknown): Response {
  return Response.json(body, { status });
}

interface Call {
  body?: string;
  init?: RequestInit;
  method: string;
  url: string;
}

const BASE = '/api/agentteams/workers/w1/workspace-files';

interface BackendOptions {
  put?: (call: Call) => Response | undefined;
  tree?: (path: string) => Response | undefined;
}

/** 有状态的假后端：PUT 真的改文件内容，下一次 GET file-content 读到新值。 */
function mockBackend(options: BackendOptions = {}) {
  const calls: Call[] = [];
  const files: Record<string, { content: string; etag: number }> = {
    'MEMORY.md': { content: 'hello', etag: 1 },
    'memory/note.md': { content: 'note', etag: 1 },
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = typeof init?.body === 'string' ? init.body : undefined;
      const call = { url, method, body, init };
      calls.push(call);
      const parsed = new URL(url, 'http://local');
      const path = parsed.searchParams.get('path') ?? '';
      if (parsed.pathname.endsWith('/tree')) {
        const custom = options.tree?.(path);
        if (custom) return custom;
        if (path === 'memory') {
          return json(200, {
            entries: [
              {
                kind: 'file',
                name: 'note.md',
                path: 'memory/note.md',
                size: 2048,
              },
            ],
          });
        }
        return json(200, {
          entries: [
            { kind: 'directory', name: 'memory', path: 'memory' },
            { kind: 'directory', name: 'skills', path: 'skills' },
            {
              kind: 'file',
              name: 'MEMORY.md',
              path: 'MEMORY.md',
              size: 5,
              preview_kind: 'markdown',
            },
            {
              kind: 'file',
              name: 'logo.png',
              path: 'logo.png',
              size: 3 * 1024 * 1024,
              preview_kind: 'image',
            },
          ],
        });
      }
      const file = files[path];
      if (method === 'PUT') {
        const custom = options.put?.(call);
        if (custom) return custom;
        if (!file) return json(404, {});
        file.content = (
          JSON.parse(body ?? '{}') as { content: string }
        ).content;
        file.etag += 1;
        return json(200, {
          etag: `e${file.etag}`,
          path,
          size: file.content.length,
        });
      }
      if (path === 'logo.png')
        return json(200, { content: '', preview_kind: 'image' });
      if (!file) return json(404, { error: 'no such file' });
      return json(200, {
        content: file.content,
        etag: `e${file.etag}`,
        preview_kind: 'markdown',
      });
    }),
  );
  return { calls, files };
}

async function openMemory(): Promise<HTMLTextAreaElement> {
  userClick(await findButton(/MEMORY\.md/));
  return findByLabel('编辑 MEMORY.md');
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('WorkerWorkspaceFilesPanel', () => {
  it('degrades to 不支持 on 404 / 403', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(403, { error: 'forbidden' })),
    );
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    const el = await findByText(/暂不支持工作区文件/);
    expect(el.isConnected).toBe(true);
  });

  it('lists files and saves text edits', async () => {
    const calls: Array<{ method: string; url: string }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        calls.push({ url, method });
        if (url.includes('/tree')) {
          return json(200, {
            entries: [
              {
                kind: 'file',
                name: 'MEMORY.md',
                path: 'MEMORY.md',
                size: 5,
                preview_kind: 'markdown',
              },
            ],
          });
        }
        if (method === 'GET' && url.includes('/file-content')) {
          return json(200, {
            content: 'hello',
            etag: 'e1',
            preview_kind: 'markdown',
          });
        }
        if (method === 'PUT') {
          return json(200, { etag: 'e2', path: 'MEMORY.md', size: 5 });
        }
        return json(404, {});
      }),
    );

    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    userClick(await findButton(/MEMORY\.md/));
    const editor = await findByLabel('编辑 MEMORY.md');
    typeInto(editor, 'hello world');
    await vi.waitFor(() => expect(getButton(/保存/).disabled).toBe(false));
    userClick(getButton(/保存/));

    const saved = await findByText('已保存');
    expect(saved.isConnected).toBe(true);
    const put = calls.find((call) => call.method === 'PUT');
    expect(put?.url).toContain('/file-content?path=MEMORY.md');
  });

  it('degrades to read-only when PUT returns 404', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.includes('/tree')) {
          return json(200, {
            entries: [
              {
                kind: 'file',
                name: 'MEMORY.md',
                path: 'MEMORY.md',
                preview_kind: 'markdown',
              },
            ],
          });
        }
        if (method === 'GET')
          return json(200, { content: 'hello', etag: 'e1' });
        return json(404, { error: 'not found' });
      }),
    );

    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    userClick(await findButton(/MEMORY\.md/));
    const editor = await findByLabel('编辑 MEMORY.md');
    typeInto(editor, 'changed');
    await vi.waitFor(() => expect(getButton(/保存/).disabled).toBe(false));
    userClick(getButton(/保存/));
    const warn = await findByText(/暂不支持在线编辑/);
    expect(warn.isConnected).toBe(true);
  });
});

describe('WorkerWorkspaceFilesPanel：保存后实际生效', () => {
  it('PUT file-content（路径 / 头 / body 同原版）→ 重新打开文件读到新值', async () => {
    const { calls, files } = mockBackend();
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    const editor = await openMemory();
    expect(editor.value).toBe('hello');
    expect(getButton(/保存/).disabled).toBe(true);
    expect(getButton(/还原/).disabled).toBe(true);

    typeInto(editor, 'hello world');
    await vi.waitFor(() => expect(getButton(/保存/).disabled).toBe(false));
    userClick(getButton(/保存/));
    const saved = await findByText('已保存');
    expect(saved.className).toBe('text-emerald-600');
    expect(saved.getAttribute('role')).toBeNull();

    const put = calls.find((call) => call.method === 'PUT');
    expect(put?.url).toBe(`${BASE}/file-content?path=MEMORY.md`);
    expect(put?.init?.headers).toEqual({ 'content-type': 'application/json' });
    expect(put?.body).toBe('{"content":"hello world"}');
    expect(files['MEMORY.md']?.content).toBe('hello world');
    // 保存成功后基线 = 刚提交的内容 → 保存/还原回到禁用
    expect(getButton(/保存/).disabled).toBe(true);
    expect(getButton(/还原/).disabled).toBe(true);

    // 重新读取：再点一次文件 → GET file-content（no-store）→ 编辑框是新值
    const before = calls.length;
    userClick(getButton(/MEMORY\.md/));
    await vi.waitFor(() => expect(calls).toHaveLength(before + 1));
    expect(calls[before]).toMatchObject({
      url: `${BASE}/file-content?path=MEMORY.md`,
      method: 'GET',
    });
    expect(calls[before]?.init).toEqual({ cache: 'no-store' });
    const reopened = await findByLabel('编辑 MEMORY.md');
    await vi.waitFor(() => expect(reopened.value).toBe('hello world'));
    expect(allByText('已保存')).toHaveLength(0);
  });

  it('继续输入 → 「已保存」消失；还原 → 回到最近一次保存的内容', async () => {
    mockBackend();
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    const editor = await openMemory();
    typeInto(editor, 'v2');
    await vi.waitFor(() => expect(getButton(/保存/).disabled).toBe(false));
    userClick(getButton(/保存/));
    await findByText('已保存');

    typeInto(editor, 'v3');
    await vi.waitFor(() => expect(allByText('已保存')).toHaveLength(0));
    expect(getButton(/还原/).disabled).toBe(false);
    userClick(getButton(/还原/));
    await vi.waitFor(() => expect(editor.value).toBe('v2'));
    expect(getButton(/保存/).disabled).toBe(true);
  });

  it('PUT 200 但响应不是 JSON → 仍视为成功', async () => {
    mockBackend({ put: () => new Response('ok', { status: 200 }) });
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    const editor = await openMemory();
    typeInto(editor, 'x');
    await vi.waitFor(() => expect(getButton(/保存/).disabled).toBe(false));
    userClick(getButton(/保存/));
    const saved = await findByText('已保存');
    expect(saved.isConnected).toBe(true);
    expect(getButton(/保存/).disabled).toBe(true);
  });

  it('409 → ETag 冲突文案（role=alert），草稿保留、仍可再存', async () => {
    mockBackend({ put: () => json(409, { error: 'etag mismatch' }) });
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    const editor = await openMemory();
    typeInto(editor, 'mine');
    await vi.waitFor(() => expect(getButton(/保存/).disabled).toBe(false));
    userClick(getButton(/保存/));
    const alert = await findByText(
      '文件在编辑期间被修改（ETag 冲突），请重新载入后再保存。',
    );
    expect(alert.getAttribute('role')).toBe('alert');
    expect(alert.className).toBe('text-destructive');
    expect(editor.value).toBe('mine');
    expect(editor.readOnly).toBe(false);
    expect(getButton(/保存/).disabled).toBe(false);
  });

  it('其他失败：error > message > 保存失败（HTTP n）；网络错误显示 message', async () => {
    const replies: Array<() => Response> = [
      () => json(500, { error: 'disk full', message: 'ignored' }),
      () => json(500, { message: 'quota' }),
      () => json(502, {}),
      () => {
        throw new Error('socket hang up');
      },
    ];
    mockBackend({ put: () => (replies.shift() as () => Response)() });
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    const editor = await openMemory();
    typeInto(editor, 'x');
    await vi.waitFor(() => expect(getButton(/保存/).disabled).toBe(false));
    for (const text of [
      'disk full',
      'quota',
      '保存失败（HTTP 502）',
      'socket hang up',
    ]) {
      userClick(getButton(/保存/));
      const alert = await findByText(text);
      expect(alert.getAttribute('role')).toBe('alert');
      await vi.waitFor(() => expect(getButton(/保存/).disabled).toBe(false));
    }
    expect(editor.value).toBe('x');
  });

  it('保存进行中：保存 / 还原禁用，出现转圈；完成后恢复', async () => {
    let release: (value: Response) => void = () => {};
    const pending = new Promise<Response>((resolve) => {
      release = resolve;
    });
    const { calls } = mockBackend({
      put: () => pending as unknown as Response,
    });
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    const editor = await openMemory();
    typeInto(editor, 'x');
    await vi.waitFor(() => expect(getButton(/保存/).disabled).toBe(false));
    userClick(getButton(/保存/));
    await vi.waitFor(() => expect(queryAll('.animate-spin')).toHaveLength(1));
    expect(getButton(/保存/).disabled).toBe(true);
    expect(getButton(/还原/).disabled).toBe(true);
    userClick(getButton(/保存/));
    release(json(200, { etag: 'e9' }));
    await findByText('已保存');
    expect(queryAll('.animate-spin')).toHaveLength(0);
    expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1);
  });
});

describe('WorkerWorkspaceFilesPanel：只读降级与浏览', () => {
  it.each([403, 404])(
    'PUT %i → 编辑框只读 + 保存禁用 + 降级文案（非 alert）；不再发写请求',
    async (status) => {
      const { calls } = mockBackend({ put: () => json(status, {}) });
      mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
      const editor = await openMemory();
      expect(editor.readOnly).toBe(false);
      typeInto(editor, 'changed');
      await vi.waitFor(() => expect(getButton(/保存/).disabled).toBe(false));
      userClick(getButton(/保存/));
      const warn = await findByText(
        '该 Controller 暂不支持在线编辑工作区文件，可下载后离线修改。',
      );
      expect(warn.className).toBe('text-amber-600');
      expect(warn.getAttribute('role')).toBeNull();
      expect(editor.readOnly).toBe(true);
      expect(getButton(/保存/).disabled).toBe(true);
      // 原生 click()：禁用按钮不派发点击（合成 dispatchEvent 会绕过 disabled）
      getButton(/保存/).click();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(calls.filter((call) => call.method === 'PUT')).toHaveLength(1);
      // 还原仍可用（同原版：只读降级不锁还原）
      expect(getButton(/还原/).disabled).toBe(false);
    },
  );

  it('只读降级只对当前文件：重新打开文件后恢复可编辑（同原版）', async () => {
    mockBackend({ put: () => json(403, {}) });
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    const editor = await openMemory();
    typeInto(editor, 'changed');
    await vi.waitFor(() => expect(getButton(/保存/).disabled).toBe(false));
    userClick(getButton(/保存/));
    await findByText(/暂不支持在线编辑/);
    userClick(getButton(/MEMORY\.md/));
    await vi.waitFor(() =>
      expect(allByText(/暂不支持在线编辑/)).toHaveLength(0),
    );
    const reopened = await findByLabel('编辑 MEMORY.md');
    expect(reopened.readOnly).toBe(false);
  });

  it('根目录：tree?path= 带 no-store；目录仅 memory / digest 可展开，其余禁用带 title；大小格式化', async () => {
    const { calls } = mockBackend();
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w 1/x' });
    expect(getByText('工作区文件加载中…').isConnected).toBe(true);
    await findButton(/MEMORY\.md/);
    expect(calls[0]?.url).toBe(
      '/api/agentteams/workers/w%201%2Fx/workspace-files/tree?path=',
    );
    expect(calls[0]?.init).toEqual({ cache: 'no-store' });
    const skills = getButton(/^skills$/);
    expect(skills.disabled).toBe(true);
    expect(skills.getAttribute('title')).toBe('仅 memory/ 与 digest/ 支持展开');
    expect(skills.className).toContain('text-muted-foreground');
    const memory = getButton(/^memory$/);
    expect(memory.disabled).toBe(false);
    expect(memory.getAttribute('title')).toBeNull();
    expect(getByText('5 B').isConnected).toBe(true);
    expect(getByText('3.0 MB').isConnected).toBe(true);
  });

  it('进入 memory/ → tree?path=memory + 面包屑；点「工作区」回根并清选中', async () => {
    const { calls } = mockBackend();
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    userClick(await findButton(/^memory$/));
    userClick(await findButton(/note\.md/));
    expect(calls[1]?.url).toBe(`${BASE}/tree?path=memory`);
    expect(getByText('/ memory').isConnected).toBe(true);
    expect(getByText('2.0 KB').isConnected).toBe(true);
    const editor = await findByLabel('编辑 memory/note.md');
    expect(editor.value).toBe('note');
    expect(
      calls.some(
        (call) => call.url === `${BASE}/file-content?path=memory%2Fnote.md`,
      ),
    ).toBe(true);

    userClick(getButton(/^工作区$/));
    await findButton(/MEMORY\.md/);
    expect(allByText('/ memory')).toHaveLength(0);
    expect(query('[aria-label="编辑 memory/note.md"]')).toBeNull();
    expect(calls.at(-1)?.url).toBe(`${BASE}/tree?path=`);
  });

  it('二进制文件：只给下载，不出编辑框；下载链接带 raw=1', async () => {
    mockBackend();
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    userClick(await findButton(/logo\.png/));
    const tip = await findByText('二进制/不可预览文件仅支持下载。');
    expect(tip.isConnected).toBe(true);
    expect(query('textarea')).toBeNull();
    expect(allByText('保存')).toHaveLength(0);
    expect(must('a').getAttribute('href')).toBe(
      `${BASE}/file-content?path=logo.png&raw=1`,
    );
    expect(must('a').textContent).toContain('下载');
    expect(must('.bg-muted').textContent).toContain('logo.png');
  });

  it('读取文件失败 → 「读取失败：<error | HTTP n>」，不出编辑框', async () => {
    mockBackend({
      tree: () =>
        json(200, {
          entries: [{ kind: 'file', name: 'gone.md', path: 'gone.md' }],
        }),
    });
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    userClick(await findButton(/gone\.md/));
    const error = await findByText('读取失败：no such file');
    expect(error.className).toBe('text-destructive');
    expect(query('textarea')).toBeNull();
  });

  it('tree 500 → 错误横幅（error 优先，否则 HTTP n）+ 重试按当前目录重读；空目录文案', async () => {
    let attempt = 0;
    const { calls } = mockBackend({
      tree: () => {
        attempt += 1;
        if (attempt === 1) return json(500, { error: 'docker down' });
        if (attempt === 2) return json(500, {});
        return json(200, { entries: [] });
      },
    });
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    await findByText('工作区文件加载失败：docker down');
    userClick(getButton(/重试/));
    await findByText('工作区文件加载失败：HTTP 500');
    userClick(getButton(/重试/));
    const empty = await findByText('工作区为空。');
    expect(empty.isConnected).toBe(true);
    expect(calls.map((call) => call.url)).toEqual([
      `${BASE}/tree?path=`,
      `${BASE}/tree?path=`,
      `${BASE}/tree?path=`,
    ]);
  });

  it('tree 网络错误 → 横幅显示 message；404 → 不支持', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('fetch failed');
      }),
    );
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    await findByText('工作区文件加载失败：fetch failed');
    cleanup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => json(404, {})),
    );
    mountBody(WorkerWorkspaceFilesPanel, { workerName: 'w1' });
    const el = await findByText(
      '该 Worker 暂不支持工作区文件（Controller 未开放端点或无权限）。',
    );
    expect(el.isConnected).toBe(true);
  });
});
