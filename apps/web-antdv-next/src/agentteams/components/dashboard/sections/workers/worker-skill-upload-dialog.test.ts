import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';

import {
  cleanup,
  must,
  query,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkerSkillUploadDialog from './worker-skill-upload-dialog.vue';

// 原版没有本组件的单测；以下全部为转写新增。真实 useUploadWorkerSkill +
// 真实 api 层，只替换 fetch（有状态假服务端）。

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

function matches(matcher: Matcher, text: string): boolean {
  return typeof matcher === 'string' ? text === matcher : matcher.test(text);
}

function allByText(matcher: Matcher): HTMLElement[] {
  return queryAll('body *').filter((el) => matches(matcher, ownText(el)));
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

/** `screen.getAllByRole('button', { name })`：aria-label 优先，否则取文本。 */
function allButtons(name: Matcher): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('button').filter((el) =>
    matches(name, norm(el.getAttribute('aria-label') ?? el.textContent)),
  );
}

/** `screen.getByRole('button', { name })`。 */
function getButton(name: Matcher): HTMLButtonElement {
  const found = allButtons(name);
  if (found.length !== 1) {
    throw new Error(`按钮 ${String(name)} 期望命中 1 个，实际 ${found.length}`);
  }
  return found[0] as HTMLButtonElement;
}

/** `screen.findByRole('button', { name })`。 */
function findButton(name: Matcher): Promise<HTMLButtonElement> {
  return vi.waitFor(() => getButton(name));
}

interface Call {
  body?: BodyInit | null;
  method: string;
  url: string;
}

const BASE = '/api/agentteams/workers/w%201';
const UPLOAD_URL = `${BASE}/skills/?restart=false`;
const WORKER_URL = `${BASE}/`;
const RESTART_URL = `${BASE}/restart/`;

const UPLOAD_REPLY = {
  success: true,
  skillName: 'pdf-tools',
  description: 'PDF 处理',
  filesCount: 3,
  prefix: 'agents/w 1/skills/pdf-tools/',
  note: '已写入 3 个文件',
};

interface ServerOptions {
  getWorker?: () => Response;
  put?: () => Response;
  restart?: () => Promise<Response> | Response;
  upload?: () => Promise<Response> | Response;
}

function createServer(options: ServerOptions = {}, skills = ['skill-a']) {
  const calls: Call[] = [];
  const state = { skills: [...skills] };
  const worker = () => ({
    name: 'w 1',
    state: 'Running',
    skills: [...state.skills],
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method, body: init?.body });
      if (url === UPLOAD_URL && method === 'POST') {
        const custom = await options.upload?.();
        return custom ?? Response.json(UPLOAD_REPLY);
      }
      if (url === RESTART_URL && method === 'POST') {
        const custom = await options.restart?.();
        return custom ?? Response.json({ success: true, note: '' });
      }
      if (url === WORKER_URL && method === 'PUT') {
        const custom = options.put?.();
        if (custom) return custom;
        const patch = JSON.parse(String(init?.body ?? '{}')) as {
          skills?: string[];
        };
        if (patch.skills) state.skills = patch.skills;
        return Response.json(worker());
      }
      if (url === WORKER_URL) {
        return options.getWorker?.() ?? Response.json(worker());
      }
      return Response.json({ error: 'not found' }, { status: 404 });
    }),
  );
  return { calls, state };
}

const summary = (calls: Call[]) =>
  calls.map((call) => `${call.method} ${call.url}`);

const wrappers: VueWrapper[] = [];

function renderDialog(existingSkills: string[] = []) {
  const open = ref(true);
  const onOpenChange = vi.fn((next: boolean) => {
    open.value = next;
  });
  const onUploaded = vi.fn();
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { throwOnError: false, retry: false },
      mutations: { retry: false },
    },
  });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const Host = defineComponent({
    components: { WorkerSkillUploadDialog },
    setup: () => ({ existingSkills, onOpenChange, onUploaded, open }),
    template: `
      <WorkerSkillUploadDialog
        :open="open"
        worker-name="w 1"
        :existing-skills="existingSkills"
        @update:open="onOpenChange"
        @uploaded="onUploaded"
      />
    `,
  });
  wrappers.push(
    mount(Host, {
      attachTo: document.body,
      global: { plugins: [[VueQueryPlugin, { queryClient }]] },
    }),
  );
  return { invalidate, onOpenChange, onUploaded, open };
}

const fileInput = () => must<HTMLInputElement>('input[type="file"]');
const dropZone = () => fileInput().parentElement as HTMLElement;
const zip = (name = 'pdf-tools.zip', size = 2048) =>
  new File([new Uint8Array(size)], name, { type: 'application/zip' });

async function pickFile(file: File): Promise<void> {
  const input = fileInput();
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
  await nextTick();
}

async function click(el: Element): Promise<void> {
  userClick(el);
  await nextTick();
}

const HINT = '拖拽 ZIP 文件到此处，或点击选择';

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
});

describe('WorkerSkillUploadDialog：静态结构', () => {
  it('标题带 Worker 名；未选文件时显示拖拽提示、分发按钮禁用；不发请求', async () => {
    const server = createServer();
    renderDialog();
    await nextTick();
    const dialog = must('[role="dialog"]');
    expect(dialog.classList.contains('max-w-[95vw]')).toBe(true);
    expect(dialog.classList.contains('sm:max-w-md')).toBe(true);
    expect(getByText('向 w 1 分发技能包').isConnected).toBe(true);
    expect(getByText('技能包 (ZIP) *').tagName).toBe('LABEL');
    expect(getByText(HINT).isConnected).toBe(true);
    expect(
      getByText('须包含 SKILL.md（含 name / description 字段）').isConnected,
    ).toBe(true);
    expect(fileInput().getAttribute('accept')).toBe('.zip');
    expect(fileInput().getAttribute('aria-label')).toBe('技能包 ZIP');
    expect(getButton('分发技能').disabled).toBe(true);
    expect(getButton('取消').disabled).toBe(false);
    expect(allByText('该 Worker 已有技能')).toHaveLength(0);
    expect(server.calls).toHaveLength(0);
  });

  it('已有技能以徽章列出；为空时整段不渲染', async () => {
    createServer();
    renderDialog(['skill-a', 'skill-b']);
    await nextTick();
    const title = getByText('该 Worker 已有技能');
    const badges = [...(title.nextElementSibling?.children ?? [])].map((el) =>
      norm(el.textContent),
    );
    expect(badges).toEqual(['skill-a', 'skill-b']);
  });

  it('选中文件后显示文件名与 KB（一位小数），分发按钮可点', async () => {
    createServer();
    renderDialog();
    await nextTick();
    await pickFile(zip('pdf-tools.zip', 1536));
    expect(getByText('pdf-tools.zip').isConnected).toBe(true);
    expect(getByText('1.5 KB').isConnected).toBe(true);
    expect(allByText(HINT)).toHaveLength(0);
    expect(getButton('分发技能').disabled).toBe(false);
  });

  it('change 事件没带文件 → 保持原选择', async () => {
    createServer();
    renderDialog();
    await nextTick();
    await pickFile(zip());
    const input = fileInput();
    Object.defineProperty(input, 'files', { configurable: true, value: [] });
    input.dispatchEvent(new Event('change', { bubbles: true }));
    await nextTick();
    expect(getByText('pdf-tools.zip').isConnected).toBe(true);
  });

  it('拖拽：dragover 高亮并阻止默认，dragleave 复原，drop 取首个文件', async () => {
    createServer();
    renderDialog();
    await nextTick();
    const zone = dropZone();
    expect(zone.classList.contains('border-border')).toBe(true);
    expect(zone.classList.contains('bg-primary/5')).toBe(false);

    const over = new Event('dragover', { bubbles: true, cancelable: true });
    zone.dispatchEvent(over);
    await nextTick();
    expect(over.defaultPrevented).toBe(true);
    expect(zone.classList.contains('border-primary')).toBe(true);
    expect(zone.classList.contains('bg-primary/5')).toBe(true);
    expect(zone.classList.contains('border-border')).toBe(false);

    zone.dispatchEvent(new Event('dragleave', { bubbles: true }));
    await nextTick();
    expect(zone.classList.contains('bg-primary/5')).toBe(false);

    zone.dispatchEvent(new Event('dragover', { bubbles: true }));
    await nextTick();
    const drop = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(drop, 'dataTransfer', {
      value: { files: [zip('dropped.zip'), zip('second.zip')] },
    });
    zone.dispatchEvent(drop);
    await nextTick();
    expect(drop.defaultPrevented).toBe(true);
    expect(zone.classList.contains('bg-primary/5')).toBe(false);
    expect(getByText('dropped.zip').isConnected).toBe(true);
    expect(allByText('second.zip')).toHaveLength(0);
  });
});

describe('WorkerSkillUploadDialog：分发后实际生效', () => {
  it('POST skills?restart=false（FormData 仅 file）→ GET worker → PUT {skills:[…现有,新]} → POST restart → 绿色结果 + uploaded', async () => {
    const server = createServer();
    const { invalidate, onUploaded } = renderDialog();
    await nextTick();
    const file = zip();
    await pickFile(file);
    await click(getButton('分发技能'));

    await findByText('pdf-tools');
    expect(summary(server.calls)).toEqual([
      `POST ${UPLOAD_URL}`,
      `GET ${WORKER_URL}`,
      `PUT ${WORKER_URL}`,
      `POST ${RESTART_URL}`,
    ]);
    const form = server.calls[0]?.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect([...form.keys()]).toEqual(['file']);
    expect((form.get('file') as File).name).toBe('pdf-tools.zip');
    expect(server.calls[2]?.body).toBe('{"skills":["skill-a","pdf-tools"]}');
    expect(server.state.skills).toEqual(['skill-a', 'pdf-tools']);

    const banner = getByText('pdf-tools').closest('.border-green-200');
    expect(banner).not.toBeNull();
    expect(getByText('PDF 处理').isConnected).toBe(true);
    expect(getByText('已写入 3 个文件').isConnected).toBe(true);
    expect(allByText(/Worker 重启未确认|声明式分配更新失败/)).toHaveLength(0);

    await vi.waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    // 成功后清掉已选文件，按钮回到禁用
    expect(getByText(HINT).isConnected).toBe(true);
    expect(getButton('分发技能').disabled).toBe(true);
    expect(invalidate.mock.calls.map((call) => call[0]?.queryKey)).toEqual([
      ['agentteams-worker-skills', 'w 1'],
      ['agentteams-workers'],
    ]);
  });

  it('spec.skills 已含该技能 → 不发 PUT，仍重启', async () => {
    const server = createServer({}, ['pdf-tools']);
    const { onUploaded } = renderDialog();
    await nextTick();
    await pickFile(zip());
    await click(getButton('分发技能'));
    await vi.waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    expect(summary(server.calls)).toEqual([
      `POST ${UPLOAD_URL}`,
      `GET ${WORKER_URL}`,
      `POST ${RESTART_URL}`,
    ]);
    expect(getByText('pdf-tools').closest('.border-green-200')).not.toBeNull();
  });

  it('上传进行中：按钮「上传中...」禁用 + 转圈；不会重复提交', async () => {
    let release: (value: Response) => void = () => {};
    const server = createServer({
      upload: () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    });
    renderDialog();
    await nextTick();
    await pickFile(zip());
    await click(getButton('分发技能'));
    const pending = await findButton('上传中...');
    expect(pending.disabled).toBe(true);
    expect(pending.querySelectorAll('.animate-spin')).toHaveLength(1);
    expect(allButtons('分发技能')).toHaveLength(0);
    // 原生 click()：禁用按钮不派发点击（合成 dispatchEvent 会绕过 disabled）
    pending.click();
    await nextTick();
    expect(server.calls.filter((call) => call.url === UPLOAD_URL)).toHaveLength(
      1,
    );

    release(Response.json(UPLOAD_REPLY));
    await findByText('PDF 处理');
    expect(getButton('分发技能').disabled).toBe(true);
  });
});

describe('WorkerSkillUploadDialog：失败与软失败', () => {
  it('上传 400 → 红色横幅带状态码与后端原文；不读不写 spec、不重启、不触发 uploaded；文件保留可重试', async () => {
    const server = createServer({
      upload: () => new Response('SKILL.md missing', { status: 400 }),
    });
    const { invalidate, onUploaded } = renderDialog();
    await nextTick();
    await pickFile(zip());
    await click(getButton('分发技能'));

    const error = await findByText('上传技能包失败: 400 SKILL.md missing');
    expect(error.closest('.border-red-200')).not.toBeNull();
    expect(summary(server.calls)).toEqual([`POST ${UPLOAD_URL}`]);
    expect(onUploaded).not.toHaveBeenCalled();
    expect(invalidate).not.toHaveBeenCalled();
    expect(getByText('pdf-tools.zip').isConnected).toBe(true);
    expect(getButton('分发技能').disabled).toBe(false);
    expect(server.state.skills).toEqual(['skill-a']);
  });

  it('上传网络错误 → 横幅显示错误 message', async () => {
    createServer({
      upload: () => {
        throw new Error('socket hang up');
      },
    });
    const { onUploaded } = renderDialog();
    await nextTick();
    await pickFile(zip());
    await click(getButton('分发技能'));
    const error = await findByText('socket hang up');
    expect(error.closest('.border-red-200')).not.toBeNull();
    expect(onUploaded).not.toHaveBeenCalled();
  });

  it('失败后重试成功 → 红色横幅消失，出现结果', async () => {
    let attempt = 0;
    createServer({
      upload: () => {
        attempt += 1;
        return attempt === 1
          ? new Response('busy', { status: 503 })
          : Response.json(UPLOAD_REPLY);
      },
    });
    const { onUploaded } = renderDialog();
    await nextTick();
    await pickFile(zip());
    await click(getButton('分发技能'));
    await findByText('上传技能包失败: 503 busy');
    await click(getButton('分发技能'));
    await findByText('PDF 处理');
    expect(allByText(/上传技能包失败/)).toHaveLength(0);
    expect(onUploaded).toHaveBeenCalledTimes(1);
  });

  it('文件已上传但读 Worker 失败 → 琥珀「声明式分配更新失败」+ 文件数 + 原因；不重启；仍触发 uploaded', async () => {
    const server = createServer({
      getWorker: () => Response.json({ message: 'boom' }, { status: 500 }),
    });
    const { onUploaded } = renderDialog();
    await nextTick();
    await pickFile(zip());
    await click(getButton('分发技能'));

    const title = await findByText('技能文件已上传，但声明式分配更新失败');
    expect(title.closest('.border-amber-200')).not.toBeNull();
    expect(getByText('pdf-tools · 3 个文件').isConnected).toBe(true);
    expect(allByText(/^API Error 500: /)).toHaveLength(1);
    expect(summary(server.calls)).toEqual([
      `POST ${UPLOAD_URL}`,
      `GET ${WORKER_URL}`,
    ]);
    await vi.waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    expect(allByText('技能已就位，但 Worker 重启未确认')).toHaveLength(0);
    expect(query('.border-green-200')).toBeNull();
  });

  it('PUT spec.skills 403 → 同样走「声明式分配更新失败」，不重启', async () => {
    const server = createServer({
      put: () => Response.json({ message: 'forbidden' }, { status: 403 }),
    });
    renderDialog();
    await nextTick();
    await pickFile(zip());
    await click(getButton('分发技能'));
    await findByText('技能文件已上传，但声明式分配更新失败');
    expect(allByText(/^API Error 403: /)).toHaveLength(1);
    expect(summary(server.calls)).toEqual([
      `POST ${UPLOAD_URL}`,
      `GET ${WORKER_URL}`,
      `PUT ${WORKER_URL}`,
    ]);
    expect(server.state.skills).toEqual(['skill-a']);
  });

  it('restart 500 → 琥珀「技能已就位，但 Worker 重启未确认」+ 失败原文；spec 已写入', async () => {
    const server = createServer({
      restart: () => new Response('container gone', { status: 500 }),
    });
    const { onUploaded } = renderDialog();
    await nextTick();
    await pickFile(zip());
    await click(getButton('分发技能'));

    const title = await findByText('技能已就位，但 Worker 重启未确认');
    expect(title.closest('.border-amber-200')).not.toBeNull();
    expect(getByText('pdf-tools · 文件与 spec.skills 已写入').isConnected).toBe(
      true,
    );
    expect(getByText('Worker 重启失败: 500 container gone').isConnected).toBe(
      true,
    );
    expect(server.state.skills).toEqual(['skill-a', 'pdf-tools']);
    await vi.waitFor(() => expect(onUploaded).toHaveBeenCalledTimes(1));
    expect(query('.border-green-200')).toBeNull();
  });

  it('restart 返回 success:false → 原因取 note', async () => {
    createServer({
      restart: () => Response.json({ success: false, note: '容器未就绪' }),
    });
    renderDialog();
    await nextTick();
    await pickFile(zip());
    await click(getButton('分发技能'));
    await findByText('技能已就位，但 Worker 重启未确认');
    expect(getByText('容器未就绪').isConnected).toBe(true);
  });
});

describe('WorkerSkillUploadDialog：关闭', () => {
  it('右上角关闭 → update:open(false)，并清空已选文件与上次结果', async () => {
    createServer({
      upload: () => new Response('bad', { status: 400 }),
    });
    const { onOpenChange, open } = renderDialog();
    await nextTick();
    await pickFile(zip());
    await click(getButton('分发技能'));
    await findByText('上传技能包失败: 400 bad');

    await click(getButton('Close'));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    await vi.waitFor(() => expect(query('[role="dialog"]')).toBeNull());

    open.value = true;
    await vi.waitFor(() => expect(getByText(HINT).isConnected).toBe(true));
    expect(allByText(/上传技能包失败/)).toHaveLength(0);
    expect(getButton('分发技能').disabled).toBe(true);
  });

  it('「取消」只发 update:open(false)，不清状态（同原版）：重开后文件与错误横幅仍在', async () => {
    createServer({
      upload: () => new Response('bad', { status: 400 }),
    });
    const { onOpenChange, open } = renderDialog();
    await nextTick();
    await pickFile(zip());
    await click(getButton('分发技能'));
    await findByText('上传技能包失败: 400 bad');

    await click(getButton('取消'));
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    await vi.waitFor(() => expect(query('[role="dialog"]')).toBeNull());

    open.value = true;
    await vi.waitFor(() =>
      expect(getByText('pdf-tools.zip').isConnected).toBe(true),
    );
    expect(getByText('上传技能包失败: 400 bad').isConnected).toBe(true);
    expect(getButton('分发技能').disabled).toBe(false);
  });

  it('open=false 时不渲染弹窗内容', async () => {
    createServer();
    const { open } = renderDialog();
    open.value = false;
    await vi.waitFor(() => expect(query('[role="dialog"]')).toBeNull());
    expect(queryAll('input[type="file"]')).toHaveLength(0);
  });
});
