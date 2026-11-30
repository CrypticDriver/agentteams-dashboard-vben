import type { WorkerResponse } from '@/lib/agentteams-api';

import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';

import {
  cleanup,
  queryAll,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import WorkerSkillAssign from './worker-skill-assign.vue';

// 转写新增（原版没有）：保存后实际生效。真实 api 层 + 真实 useUpdateWorker，
// 只替换 fetch（有状态假服务端）；宿主按详情面板的做法在 saved 后重读 Worker
// 详情并回灌 props，再模拟「关掉技能卡重新打开」重新挂载。

const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock('@/core/toast', () => ({ toast: toastMock }));

vi.mock('@/hooks/use-skill-center', async () => {
  const { ref: vueRef } = await import('vue');
  const skill = (name: string) => ({
    name,
    description: '',
    source: 'custom',
    createdAt: '',
    updatedAt: '',
    fileCount: 1,
  });
  return {
    useSkills: () => ({
      data: vueRef({
        skills: [skill('skill-a'), skill('skill-b'), skill('skill-c')],
        total: 3,
      }),
    }),
  };
});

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

/** `screen.getByLabelText`：这里的标注方式都是 <label> 包住 checkbox。 */
function getCheckbox(matcher: RegExp): HTMLInputElement {
  const found = queryAll<HTMLLabelElement>('label').filter((el) =>
    matcher.test(norm(el.textContent)),
  );
  if (found.length !== 1) {
    throw new Error(
      `标签 ${String(matcher)} 期望命中 1 个，实际 ${found.length}`,
    );
  }
  const input = (found[0] as HTMLLabelElement).querySelector('input');
  if (!input) throw new Error(`标签 ${String(matcher)} 里没有输入框`);
  return input;
}

const saveButton = () => getButton('保存分配');

interface Call {
  body?: string;
  headers?: HeadersInit;
  method: string;
  url: string;
}

const WORKER_URL = '/api/agentteams/workers/w%201/';
const RESTART_URL = '/api/agentteams/workers/w%201/restart/';

interface ServerOptions {
  put?: () => Response | undefined;
  restart?: () => Response;
}

function createServer(options: ServerOptions = {}) {
  const calls: Call[] = [];
  const state = { skills: ['skill-a'] };
  const worker = () => ({
    name: 'w 1',
    state: 'Running',
    runtime: 'qwenpaw',
    skills: [...state.skills],
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = typeof init?.body === 'string' ? init.body : undefined;
      calls.push({ url, method, body, headers: init?.headers });
      if (url === RESTART_URL && method === 'POST') {
        return (
          options.restart?.() ?? Response.json({ success: true, note: '' })
        );
      }
      if (url === WORKER_URL && method === 'PUT') {
        const custom = options.put?.();
        if (custom) return custom;
        const patch = JSON.parse(body ?? '{}') as { skills?: string[] };
        if (patch.skills) state.skills = patch.skills;
        return Response.json(worker());
      }
      if (url === WORKER_URL) return Response.json(worker());
      return Response.json({ error: 'not found' }, { status: 404 });
    }),
  );
  return { calls, state, worker };
}

const wrappers: VueWrapper[] = [];

function renderHost(initial: unknown) {
  const saved = vi.fn();
  const shown = ref(true);
  const rereads = ref(0);
  const Host = defineComponent({
    components: { WorkerSkillAssign },
    setup() {
      const worker = ref(initial as WorkerResponse);
      async function onSaved() {
        saved();
        worker.value = await agentteamsApi.getWorker('w 1');
        rereads.value += 1;
      }
      return { onSaved, shown, worker };
    },
    template: `<WorkerSkillAssign v-if="shown" :worker="worker" @saved="onSaved" />`,
  });
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { throwOnError: false, retry: false },
      mutations: { retry: false },
    },
  });
  wrappers.push(
    mount(Host, {
      attachTo: document.body,
      global: { plugins: [[VueQueryPlugin, { queryClient }]] },
    }),
  );
  return { rereads, saved, shown };
}

async function click(el: Element): Promise<void> {
  userClick(el);
  await nextTick();
}

const summary = (calls: Call[]) =>
  calls.map((call) => `${call.method} ${call.url}`);

beforeEach(() => {
  toastMock.error.mockReset();
  toastMock.success.mockReset();
});

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
});

describe('WorkerSkillAssign：保存后实际生效（HTTP 层）', () => {
  it('PUT /workers/{name} {skills:全集} → POST restart → saved → 重读详情 → 重开后勾选即新值', async () => {
    const server = createServer();
    const { rereads, saved, shown } = renderHost(server.worker());

    expect(getCheckbox(/^skill-a/).checked).toBe(true);
    await click(getCheckbox(/^skill-a/));
    await click(getCheckbox(/^skill-b/));
    await click(getCheckbox(/^skill-c/));
    await click(saveButton());

    await findByText('已保存（2 个技能）');
    await vi.waitFor(() => expect(rereads.value).toBe(1));
    expect(saved).toHaveBeenCalledTimes(1);
    expect(summary(server.calls)).toEqual([
      `PUT ${WORKER_URL}`,
      `POST ${RESTART_URL}`,
      `GET ${WORKER_URL}`,
    ]);
    expect(server.calls[0]?.headers).toEqual({
      'Content-Type': 'application/json',
    });
    expect(server.calls[0]?.body).toBe('{"skills":["skill-b","skill-c"]}');
    expect(server.calls[1]?.body).toBeUndefined();
    expect(server.state.skills).toEqual(['skill-b', 'skill-c']);
    expect(toastMock.success).toHaveBeenCalledExactlyOnceWith(
      'Worker "w 1" 更新成功',
    );

    // 同名回灌不重置勾选，基线 = 刚提交的集合
    expect(getCheckbox(/^skill-b/).checked).toBe(true);
    expect(saveButton().disabled).toBe(true);

    // 关掉技能卡重新打开：以重读到的 spec.skills 为基线
    shown.value = false;
    await nextTick();
    expect(queryAll('label')).toHaveLength(0);
    shown.value = true;
    await nextTick();
    expect(getCheckbox(/^skill-a/).checked).toBe(false);
    expect(getCheckbox(/^skill-b/).checked).toBe(true);
    expect(getCheckbox(/^skill-c/).checked).toBe(true);
    expect(saveButton().disabled).toBe(true);
    expect(allByText(/已保存（/)).toHaveLength(0);
  });

  it('清空后保存 → PUT {"skills":[]} → 重读后全部未勾选', async () => {
    const server = createServer();
    const { rereads, shown } = renderHost(server.worker());

    await click(getButton('清空'));
    await click(saveButton());
    await findByText('已保存（0 个技能）');
    await vi.waitFor(() => expect(rereads.value).toBe(1));
    expect(server.calls[0]?.body).toBe('{"skills":[]}');
    expect(server.state.skills).toEqual([]);

    shown.value = false;
    await nextTick();
    shown.value = true;
    await nextTick();
    expect(queryAll<HTMLInputElement>('input').map((el) => el.checked)).toEqual(
      [false, false, false],
    );
  });

  it('PUT 403 → toast.error 带后端原文；不发 restart、不触发 saved、不重读；勾选保留、可再点', async () => {
    const server = createServer({
      put: () => Response.json({ message: 'forbidden' }, { status: 403 }),
    });
    const { saved } = renderHost(server.worker());

    await click(getCheckbox(/^skill-b/));
    await click(saveButton());
    await vi.waitFor(() => expect(toastMock.error).toHaveBeenCalledTimes(1));
    expect(String(toastMock.error.mock.calls[0]?.[0])).toMatch(
      /^Worker "w 1" 更新失败: .*forbidden/,
    );
    await vi.waitFor(() => expect(saveButton().disabled).toBe(false));
    expect(summary(server.calls)).toEqual([`PUT ${WORKER_URL}`]);
    expect(saved).not.toHaveBeenCalled();
    expect(allByText(/已保存（/)).toHaveLength(0);
    expect(getCheckbox(/^skill-b/).checked).toBe(true);
    expect(server.state.skills).toEqual(['skill-a']);
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it('PUT 成功但 restart 500 → 软失败：徽章 + 琥珀提示（Worker 重启失败: 500 …），仍触发 saved 与重读', async () => {
    const server = createServer({
      restart: () => new Response('container gone', { status: 500 }),
    });
    const { rereads, saved } = renderHost(server.worker());

    await click(getCheckbox(/^skill-b/));
    await click(saveButton());
    await findByText('已保存（2 个技能）');
    expect(
      getByText(
        'Worker 重启失败: 500 container gone（技能分配已保存，重启后生效）',
      ).isConnected,
    ).toBe(true);
    await vi.waitFor(() => expect(rereads.value).toBe(1));
    expect(saved).toHaveBeenCalledTimes(1);
    expect(server.state.skills).toEqual(['skill-a', 'skill-b']);
    expect(saveButton().disabled).toBe(true);
  });

  it('restart 返回 success:false → 提示取 note', async () => {
    const server = createServer({
      restart: () => Response.json({ success: false, note: '容器未就绪' }),
    });
    renderHost(server.worker());

    await click(getCheckbox(/^skill-b/));
    await click(saveButton());
    const note = await findByText('容器未就绪（技能分配已保存，重启后生效）');
    expect(note.isConnected).toBe(true);
  });
});
