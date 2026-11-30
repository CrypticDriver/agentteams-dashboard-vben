import type { McpServerConfig, WorkerResponse } from '@/lib/agentteams-api';
import type { NacosConfig, SkillEntry } from '@/lib/skill-center-types';

import type { Component } from 'vue';

import { mount } from '@vue/test-utils';

import { cleanup, settle } from '@/components/ui/_shared/test-helpers';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { parseSkillPackage } from '@/lib/skill-package';
import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { strToU8, zipSync } from 'fflate';
import { vi } from 'vitest';

/**
 * 单测辅助（只给本目录与技能页入口的 `*.test.ts` 用）：一个有状态的假服务端，
 * 用来替换 `fetch`，让真实 hooks + 真实接口层跑完整的「写 → 失效 → 重新读取」。
 *
 * 语义照模拟服务（apps/agentteams-mock）的实测结果：
 * - 技能 / Nacos 配置 / Worker spec / Worker 技能上传的写操作要求等级 3，否则 403；
 * - Worker 重启要求等级 ≥ 2；
 * - Nacos 来源的技能不可编辑 / 删除 / 覆盖（403），内置技能编辑 / 删除 / 下载是 404；
 * - Nacos 配置读取时密码打码为 `__nacos-saved__`，保存后清掉上次同步状态。
 */

export interface Sent {
  body?: unknown;
  form?: { file: File; overwrite: boolean; runtime: null | string };
  method: string;
  path: string;
  search: string;
}

export type FakeWorker = Pick<WorkerResponse, 'name' | 'runtime'> & {
  skills: string[];
};

export interface FakeOptions {
  level?: number;
  mcps?: McpServerConfig[];
  nacosConfig?: NacosConfig | null;
  /** 下一次「同步」会从注册中心拉到的技能。 */
  nacosRemote?: Array<{ description: string; name: string; version: string }>;
  skills?: SkillEntry[];
  /** Worker 名 → 该 Worker 磁盘上已有的技能目录。 */
  workerFiles?: Record<string, string[]>;
  workers?: FakeWorker[];
}

const NOW = '2026-11-30T08:00:00.000Z';
const LATER = '2026-11-30T09:00:00.000Z';
const MASK = '__nacos-saved__';

export const DEPLOY: SkillEntry = {
  name: 'deploy-checklist',
  description: '发布前检查清单',
  source: 'custom',
  version: '1.2.0',
  createdAt: NOW,
  updatedAt: NOW,
  fileCount: 3,
};
export const RELEASE: SkillEntry = {
  name: 'release-notes',
  description: '',
  source: 'custom',
  createdAt: NOW,
  updatedAt: NOW,
  fileCount: 1,
};
export const NACOS_REVIEW: SkillEntry = {
  name: 'nacos-code-review',
  description: '代码评审规范',
  source: 'nacos',
  sourceAlias: 'corp-nacos',
  nacosVersion: '0.4.1',
  createdAt: NOW,
  updatedAt: NOW,
  fileCount: 2,
};
export const BUILTIN: SkillEntry = {
  name: 'web-search',
  description: '联网搜索',
  source: 'builtin',
  createdAt: NOW,
  updatedAt: NOW,
  fileCount: 0,
};

export const NACOS_CONFIG: NacosConfig = {
  registryUrl: 'nacos://nacos.corp.example:8848/public',
  namespace: 'public',
  alias: 'corp-nacos',
  protocol: 'http',
  apiPrefix: '/nacos',
  mode: 'skills',
  username: 'reader',
  password: 'stored-secret',
  lastSyncAt: NOW,
  lastSyncStatus: 'success',
};

export const WORKERS: FakeWorker[] = [
  { name: 'alpha-lead', runtime: 'qwenpaw', skills: ['coding-cli'] },
  { name: 'coder', runtime: 'openclaw', skills: [] },
];

export const MCPS: McpServerConfig[] = [
  {
    name: 'github-mcp',
    url: 'https://gateway.example/mcp-servers/github/mcp',
    transport: 'streaminghttp',
    createdAt: NOW,
    updatedAt: NOW,
  },
  {
    name: 'filesystem-sse',
    url: 'https://gateway.example/mcp-servers/FileSystem/sse',
    transport: 'sse',
    createdAt: NOW,
    updatedAt: NOW,
  },
];

/** 一个能通过 `parseSkillPackage` 的真实技能包（SKILL.md + 一个脚本）。 */
export function skillZip(name: string, description: string): File {
  const bytes = zipSync({
    [`${name}/SKILL.md`]: strToU8(
      `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`,
    ),
    [`${name}/scripts/run.sh`]: strToU8('echo ok\n'),
  });
  return new File([bytes], `${name}.zip`, { type: 'application/zip' });
}

function json(body: unknown, status = 200): Response {
  return Response.json(body, { status });
}

export function createFakeServer(options: FakeOptions = {}) {
  const state = {
    level: options.level ?? 3,
    mcps: (options.mcps ?? MCPS).map((s) => ({ ...s })),
    nacosConfig:
      options.nacosConfig === undefined
        ? { ...NACOS_CONFIG }
        : options.nacosConfig && { ...options.nacosConfig },
    nacosRemote: options.nacosRemote ?? [],
    skills: new Map<string, SkillEntry>(
      (options.skills ?? [DEPLOY, NACOS_REVIEW, RELEASE, BUILTIN]).map((s) => [
        s.name,
        { ...s },
      ]),
    ),
    workerFiles: new Map<string, string[]>(
      Object.entries(options.workerFiles ?? {}),
    ),
    workers: new Map<string, FakeWorker>(
      (options.workers ?? WORKERS).map((w) => [
        w.name,
        { ...w, skills: [...w.skills] },
      ]),
    ),
  };
  const sent: Sent[] = [];
  const restarts: string[] = [];
  const gates: Array<{ match: (req: Sent) => boolean; wait: Promise<void> }> =
    [];
  const overrides: Array<{
    match: (req: Sent) => boolean;
    reply: () => Response;
  }> = [];

  function denied(action: string, resource = ''): Response {
    return json(
      {
        success: false,
        error: `权限等级 ${state.level} 不允许 "${action}" ${resource}操作`,
      },
      403,
    );
  }

  function maskedConfig(): NacosConfig | null {
    const config = state.nacosConfig;
    if (!config) return null;
    return { ...config, ...(config.password ? { password: MASK } : {}) };
  }

  function listSkills(search: URLSearchParams): Response {
    const q = (search.get('search') ?? '').toLowerCase();
    const source = search.get('source');
    const page = Number(search.get('page') ?? 1);
    const pageSize = Number(search.get('pageSize') ?? 200);
    const all = [...state.skills.values()]
      .filter((s) => !source || s.source === source)
      .filter(
        (s) =>
          !q ||
          s.name.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q),
      )
      .toSorted((a, b) => a.name.localeCompare(b.name));
    return json({
      skills: all.slice((page - 1) * pageSize, page * pageSize),
      total: all.length,
    });
  }

  async function createSkill(req: Sent): Promise<Response> {
    if (state.level < 3) return denied('create', 'skill ');
    const form = req.form;
    if (!form) return json({ error: '缺少 file 字段' }, 400);
    let parsed: { description: string; skillName: string };
    try {
      parsed = parseSkillPackage(new Uint8Array(await form.file.arrayBuffer()));
    } catch (error) {
      return json({ error: (error as Error).message }, 400);
    }
    const existing = state.skills.get(parsed.skillName);
    if (existing && !form.overwrite) {
      return json(
        { error: `技能 "${existing.name}" 已存在`, conflict: true, existing },
        409,
      );
    }
    if (existing?.source === 'nacos') {
      return json({ error: 'Nacos 来源的技能不可覆盖' }, 403);
    }
    const entry: SkillEntry = {
      name: parsed.skillName,
      description: parsed.description,
      source: 'custom',
      createdAt: existing?.createdAt ?? LATER,
      updatedAt: LATER,
      fileCount: 2,
    };
    state.skills.set(entry.name, entry);
    return json({ success: true, ...entry }, 201);
  }

  function writeSkill(req: Sent, name: string): Response {
    const action = req.method === 'PUT' ? 'update' : 'delete';
    if (state.level < 3) return denied(action, 'skill ');
    const existing = state.skills.get(name);
    if (existing?.source === 'nacos') {
      return json(
        {
          error: `Nacos 来源的技能不可${req.method === 'PUT' ? '编辑' : '删除'}`,
        },
        403,
      );
    }
    if (!existing || existing.source === 'builtin') {
      return json({ error: '技能不存在' }, 404);
    }
    if (req.method === 'DELETE') {
      state.skills.delete(name);
      return json({ success: true });
    }
    const body = (req.body ?? {}) as { description?: string; version?: string };
    const entry: SkillEntry = {
      ...existing,
      ...(body.description === undefined
        ? {}
        : { description: body.description }),
      ...(body.version === undefined ? {} : { version: body.version }),
      updatedAt: LATER,
    };
    state.skills.set(name, entry);
    return json({ success: true, ...entry });
  }

  function downloadSkill(name: string): Response {
    const existing = state.skills.get(name);
    if (!existing || existing.source === 'builtin') {
      return json({ error: '技能不存在' }, 404);
    }
    return new Response(new Uint8Array([80, 75, 3, 4]), {
      headers: { 'content-type': 'application/zip' },
      status: 200,
    });
  }

  function saveNacosConfig(req: Sent): Response {
    if (state.level < 3) return denied('update', 'skill.nacos.config ');
    const body = (req.body ?? {}) as NacosConfig;
    if (!/^nacos:\/\/[^/]+\/.+$/.test(body.registryUrl ?? '')) {
      return json(
        {
          error:
            'Nacos 注册中心 URL 格式无效（须为 nacos://host[:port]/namespace 格式）',
        },
        400,
      );
    }
    const password =
      body.password === MASK ? state.nacosConfig?.password : body.password;
    state.nacosConfig = {
      registryUrl: body.registryUrl,
      namespace: body.namespace,
      ...(body.alias ? { alias: body.alias } : {}),
      ...(body.protocol ? { protocol: body.protocol } : {}),
      ...(body.apiPrefix === undefined ? {} : { apiPrefix: body.apiPrefix }),
      ...(body.mode ? { mode: body.mode } : {}),
      ...(body.username ? { username: body.username } : {}),
      ...(password ? { password } : {}),
    };
    return json({ success: true, config: maskedConfig() });
  }

  function syncNacos(): Response {
    if (state.level < 3) return denied('update', 'skill.nacos ');
    const config = state.nacosConfig;
    if (!config) return json({ error: 'Nacos 未配置' }, 400);
    for (const remote of state.nacosRemote) {
      state.skills.set(remote.name, {
        name: remote.name,
        description: remote.description,
        source: 'nacos',
        sourceAlias: config.alias,
        nacosVersion: remote.version,
        createdAt: LATER,
        updatedAt: LATER,
        fileCount: 0,
      });
    }
    state.nacosConfig = {
      ...config,
      lastSyncAt: LATER,
      lastSyncStatus: 'success',
    };
    return json({ success: true, synced: state.nacosRemote.length });
  }

  function workerRoute(req: Sent, name: string, tail: string): Response {
    const worker = state.workers.get(name);
    if (tail === '/skills' && req.method === 'GET') {
      return json({ skills: state.workerFiles.get(name) ?? [] });
    }
    if (tail === '/skills' && req.method === 'POST') {
      if (state.level < 3) return denied('update');
      const skillName = (req.form?.file.name ?? 'skill.zip').replace(
        /\.zip$/,
        '',
      );
      const files = state.workerFiles.get(name) ?? [];
      if (!files.includes(skillName)) {
        state.workerFiles.set(name, [...files, skillName]);
      }
      return json({
        success: true,
        skillName,
        description: state.skills.get(skillName)?.description ?? '',
        filesCount: 2,
        prefix: `agents/${name}/skills/`,
        runtime: req.form?.runtime ?? worker?.runtime ?? null,
        note: '技能文件已写入，等待批量重启',
      });
    }
    if (tail === '/restart' && req.method === 'POST') {
      if (state.level < 2) return denied('wake');
      if (!worker) {
        return json({ error: '重启后未能唤醒 Worker', phase: null }, 502);
      }
      restarts.push(name);
      return json({
        success: true,
        note: 'Worker 已重启并确认就绪',
        phase: 'Running',
      });
    }
    if (tail === '') {
      if (!worker) return json({ message: 'worker not found' }, 404);
      if (req.method === 'GET') return json({ ...worker });
      if (req.method === 'PUT') {
        if (state.level < 3) return denied('update');
        const body = (req.body ?? {}) as { skills?: string[] };
        if (body.skills) worker.skills = [...body.skills];
        return json({ ...worker });
      }
    }
    return json({ error: `unexpected ${req.method} ${req.path}` }, 500);
  }

  function handle(req: Sent): Promise<Response> | Response {
    const { method, path } = req;
    const search = new URLSearchParams(req.search);
    if (path === '/api/agentteams/mcps' && method === 'GET') {
      return json({ servers: state.mcps });
    }
    if (path === '/api/agentteams/workers' && method === 'GET') {
      return json({ workers: [...state.workers.values()] });
    }
    if (path === '/api/agentteams/skills') {
      if (method === 'GET') return listSkills(search);
      if (method === 'POST') return createSkill(req);
    }
    if (path === '/api/agentteams/skills/nacos/config') {
      if (method === 'GET') return json({ config: maskedConfig() });
      if (method === 'PUT') return saveNacosConfig(req);
    }
    if (path === '/api/agentteams/skills/nacos/sync' && method === 'POST') {
      return syncNacos();
    }
    const nacosDownload =
      /^\/api\/agentteams\/skills\/nacos\/([^/]+)\/download$/.exec(path);
    if (nacosDownload?.[1] && method === 'GET') {
      const name = decodeURIComponent(nacosDownload[1]);
      return state.skills.get(name)?.source === 'nacos'
        ? downloadSkill(name)
        : json({ error: '技能不存在' }, 404);
    }
    const download = /^\/api\/agentteams\/skills\/([^/]+)\/download$/.exec(
      path,
    );
    if (download?.[1] && method === 'GET') {
      return downloadSkill(decodeURIComponent(download[1]));
    }
    const skill = /^\/api\/agentteams\/skills\/([^/]+)$/.exec(path);
    if (skill?.[1] && (method === 'PUT' || method === 'DELETE')) {
      return writeSkill(req, decodeURIComponent(skill[1]));
    }
    const worker =
      /^\/api\/agentteams\/workers\/([^/]+)(\/skills|\/restart)?$/.exec(path);
    if (worker?.[1]) {
      return workerRoute(req, decodeURIComponent(worker[1]), worker[2] ?? '');
    }
    return json({ error: `unexpected ${method} ${path}` }, 500);
  }

  async function fetch(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    const url = new URL(String(input), 'http://dashboard');
    const body = init?.body;
    const file = body instanceof FormData ? body.get('file') : null;
    const req: Sent = {
      body: typeof body === 'string' ? JSON.parse(body) : undefined,
      form:
        body instanceof FormData && file instanceof File
          ? {
              file,
              overwrite: body.get('overwrite') === 'true',
              runtime: body.get('runtime') as null | string,
            }
          : undefined,
      method: (init?.method ?? 'GET').toUpperCase(),
      path: url.pathname.replace(/\/$/, ''),
      search: url.searchParams.toString(),
    };
    sent.push(req);
    const gateIndex = gates.findIndex((gate) => gate.match(req));
    if (gateIndex !== -1) {
      const [gate] = gates.splice(gateIndex, 1);
      await gate?.wait;
    }
    const overrideIndex = overrides.findIndex((o) => o.match(req));
    if (overrideIndex !== -1) {
      const [override] = overrides.splice(overrideIndex, 1);
      if (override) return override.reply();
    }
    return handle(req);
  }

  return {
    /** 某个方法 + 路径一共被请求了几次。 */
    count: (method: string, path: string) =>
      sent.filter((r) => r.method === method && r.path === path).length,
    fetch,
    /** 挂起下一次匹配的请求，直到调用返回的 release。 */
    hold(match: (req: Sent) => boolean): () => void {
      let release = () => {};
      const wait = new Promise<void>((resolve) => {
        release = resolve;
      });
      gates.push({ match, wait });
      return release;
    },
    /** 下一次匹配的请求改用这个响应（只生效一次）。 */
    replyOnce(match: (req: Sent) => boolean, reply: () => Response): void {
      overrides.push({ match, reply });
    },
    restarts,
    sent,
    state,
    writes: () => sent.filter((r) => r.method !== 'GET'),
  };
}

export type FakeServer = ReturnType<typeof createFakeServer>;

const mounted: Array<{ unmount: () => void }> = [];

/**
 * 挂载组件并接上真实的 vue-query 与假服务端：`fetch` 换成 `server.fetch`，
 * 登录等级写进 store，未被组件接住的拒绝收集到 `errorHandler`。
 */
export async function mountWithServer(
  component: Component,
  props: Record<string, unknown> = {},
  options: FakeOptions = {},
) {
  const server = createFakeServer(options);
  vi.stubGlobal('fetch', vi.fn(server.fetch));
  useAgentTeamsStore.setState({ userLevel: options.level ?? 3 });
  const errorHandler = vi.fn();
  const wrapper = mount(component, {
    attachTo: document.body,
    global: {
      config: { errorHandler },
      plugins: [
        [
          VueQueryPlugin,
          {
            queryClient: new QueryClient({
              defaultOptions: { queries: { retry: false } },
            }),
          },
        ],
      ],
    },
    props,
  });
  mounted.push(wrapper);
  await settle(30);
  return { errorHandler, server, wrapper };
}

/** 每个用例结束时调用：卸载、清 body、还原 `fetch` 与登录等级。 */
export function unmountAll(): void {
  while (mounted.length > 0) mounted.pop()?.unmount();
  cleanup();
  vi.unstubAllGlobals();
  useAgentTeamsStore.setState({ userLevel: 3 });
}

export async function waitFor(
  check: () => boolean,
  label: string,
): Promise<void> {
  for (let i = 0; i < 100; i += 1) {
    if (check()) return;
    await settle(10);
  }
  throw new Error(`等待超时：${label}`);
}

/** 折叠空白后的文本（相邻兄弟元素之间没有空白）。 */
export function clean(el: Element): string {
  return (el.textContent ?? '').replaceAll(/\s+/g, ' ').trim();
}

export function buttons(
  name: string,
  root: ParentNode = document,
): HTMLButtonElement[] {
  return [...root.querySelectorAll<HTMLButtonElement>('button')].filter(
    (el) => clean(el) === name,
  );
}

export function button(
  name: string,
  root: ParentNode = document,
): HTMLButtonElement {
  const found = buttons(name, root)[0];
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

export function setFiles(input: HTMLInputElement, file: File): void {
  Object.defineProperty(input, 'files', { configurable: true, value: [file] });
  input.dispatchEvent(new Event('change', { bubbles: true }));
}
