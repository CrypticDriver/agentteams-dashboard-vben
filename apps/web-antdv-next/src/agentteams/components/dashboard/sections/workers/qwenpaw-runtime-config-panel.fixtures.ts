import type {
  WorkerLoopCustomMode,
  WorkerLoopModeInfo,
} from '@/lib/qwenpaw-loops';
import type { Rc } from '@/lib/qwenpaw-runtime-config-model';

import type { VueWrapper } from '@vue/test-utils';

import { nextTick } from 'vue';

import {
  mountBody,
  must,
  query,
  queryAll,
  settle,
  typeInto,
  userClick,
} from '@/components/ui/_shared/test-helpers';
import { vi } from 'vitest';

import QwenpawRuntimeConfigPanel from './qwenpaw-runtime-config-panel.vue';

export function baseConfig(): Rc {
  return {
    max_iters: 40,
    max_input_length: 131_072,
    loop: {
      iteration: { enabled: true, max_iterations: 40 },
      doom_loop: {
        enabled: false,
        window_size: 3,
        similarity_threshold: 1,
        stages: [
          { after: 3, action: 'modify_prompt', prompt: 'change strategy' },
        ],
      },
      rubric: { enabled: false, prompt: '', max_interventions: 3 },
      goal: { max_iterations: 30, max_tokens: 100_000 },
      mission: { max_iterations: 20, max_retries_per_story: 2 },
    },
    llm_retry_enabled: true,
    llm_max_retries: 3,
    llm_backoff_base: 1,
    llm_backoff_cap: 10,
    llm_max_concurrent: 10,
    llm_max_qpm: 600,
    llm_rate_limit_pause: 5,
    llm_rate_limit_jitter: 1,
    llm_acquire_timeout: 300,
    shell_command_timeout: 60,
    shell_command_executable: '',
    auto_title_config: { enabled: true },
    memory_manager_backend: 'remelight',
    context_manager_backend: 'light',
    light_context_config: {
      token_count_estimate_divisor: 4,
      context_compact_config: {
        enabled: true,
        compact_threshold_ratio: 0.8,
        reserve_threshold_ratio: 0.3,
      },
      tool_result_pruning_config: {
        enabled: true,
        pruning_recent_n: 10,
        pruning_old_msg_max_bytes: 1000,
        pruning_recent_msg_max_bytes: 2000,
        offload_retention_days: 7,
        exempt_file_extensions: ['.md'],
        exempt_tool_names: ['chat_with_agent'],
      },
    },
    reme_light_memory_config: {
      summarize_when_compact: true,
      inbox_push_enabled: false,
      auto_memory_interval: 60,
      dream_cron_enabled: false,
      dream_cron: '0 23 * * *',
      embedding_model_config: { api_key: 'sk-secret' },
    },
    adbpg_memory_config: { password: 'pg-secret' },
  };
}

export function customMode(
  patch: Partial<WorkerLoopCustomMode> = {},
): WorkerLoopCustomMode {
  return {
    id: 'mode-a',
    name: '模式 A',
    slash_command: 'mode-a',
    enabled: true,
    gates: [
      { id: 'g1', type: 'iteration', enabled: true },
      { id: 'g2', type: 'timeout', enabled: false },
    ],
    ...patch,
  };
}

export interface Call {
  body: unknown;
  headers: Record<string, string>;
  method: string;
  url: string;
}

export interface Server {
  config: Rc;
  customs: WorkerLoopCustomMode[];
  modes: WorkerLoopModeInfo[];
  rev: number;
  withEtag: boolean;
}

type Responder = (_call: Call) => Promise<Response> | Response | undefined;

interface Intercept {
  method: string;
  pattern: RegExp;
  respond: Responder;
}

export const CONFIG = /\/workers\/[^/]+\/runtime-config\/?$/;
export const RESTART = /\/workers\/[^/]+\/runtime-config\/restart\/?$/;
export const LOOPS = /\/workers\/[^/]+\/loops\/?$/;
export const CUSTOMS = /\/workers\/[^/]+\/loops\/custom\/?$/;
export const CUSTOM_ONE = /\/workers\/[^/]+\/loops\/custom\/([^/]+)\/?$/;

let server: Server;
let calls: Call[] = [];
let intercepts: Intercept[] = [];

export function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return Response.json(body, { status, headers });
}

function etagHeaders(): Record<string, string> {
  return server.withEtag ? { ETag: `"rev-${server.rev}"` } : {};
}

function route(call: Call): Response {
  const { method, url } = call;
  if (RESTART.test(url) && method === 'POST') {
    return json({ name: 'w1', phase: 'Running' }, 201);
  }
  if (CONFIG.test(url)) {
    if (method === 'PUT') {
      server.config = { ...server.config, ...(call.body as Rc) };
      server.rev += 1;
      return json(server.config, 200, etagHeaders());
    }
    return json(server.config, 200, etagHeaders());
  }
  if (CUSTOMS.test(url)) {
    if (method === 'POST') {
      const mode = call.body as WorkerLoopCustomMode;
      server.customs = [...server.customs, mode];
      return json(mode, 201);
    }
    return json(server.customs);
  }
  const one = CUSTOM_ONE.exec(url);
  if (one) {
    const id = decodeURIComponent(one[1] ?? '');
    if (method === 'DELETE') {
      server.customs = server.customs.filter((mode) => mode.id !== id);
      return new Response(null, { status: 204 });
    }
    if (method === 'PUT') {
      const mode = call.body as WorkerLoopCustomMode;
      server.customs = server.customs.map((entry) =>
        entry.id === id ? mode : entry,
      );
      return json(mode);
    }
  }
  if (LOOPS.test(url)) return json(server.modes);
  return json({ error: 'not found' }, 404);
}

function parseBody(init: RequestInit | undefined): unknown {
  if (typeof init?.body !== 'string') return undefined;
  try {
    return JSON.parse(init.body) as unknown;
  } catch {
    return init.body;
  }
}

export function installServer(patch: Partial<Server> = {}): Server {
  server = {
    config: baseConfig(),
    customs: [],
    modes: [],
    rev: 1,
    withEtag: true,
    ...patch,
  };
  calls = [];
  intercepts = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const call: Call = {
        body: parseBody(init),
        headers: { ...(init?.headers as Record<string, string> | undefined) },
        method: (init?.method ?? 'GET').toUpperCase(),
        url: String(input).replace(/\?.*$/, ''),
      };
      calls.push(call);
      for (const entry of intercepts) {
        if (entry.method !== call.method || !entry.pattern.test(call.url)) {
          continue;
        }
        const answer = await entry.respond(call);
        if (answer) return answer;
      }
      return route(call);
    }),
  );
  return server;
}

export function intercept(
  method: string,
  pattern: RegExp,
  respond: Responder,
): void {
  intercepts.unshift({ method, pattern, respond });
}

export function clearIntercepts(): void {
  intercepts = [];
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, reject, resolve };
}

export function callsOf(method: string, pattern: RegExp): Call[] {
  return calls.filter(
    (call) => call.method === method && pattern.test(call.url),
  );
}

export function lastCall(method: string, pattern: RegExp): Call {
  const found = callsOf(method, pattern).at(-1);
  if (!found) throw new Error(`没有 ${method} ${pattern} 请求`);
  return found;
}

export function render(props: Record<string, unknown> = {}): VueWrapper {
  return mountBody(QwenpawRuntimeConfigPanel, { workerName: 'w1', ...props });
}

type Matcher = RegExp | string;

function ownText(el: Element): string {
  return [...el.childNodes]
    .filter((node) => node.nodeType === Node.TEXT_NODE)
    .map((node) => node.textContent ?? '')
    .join('')
    .replaceAll(/\s+/g, ' ')
    .trim();
}

export function allByText(matcher: Matcher): HTMLElement[] {
  return queryAll('*').filter((el) => {
    const text = ownText(el);
    if (text === '') return false;
    return typeof matcher === 'string' ? text === matcher : matcher.test(text);
  });
}

export function hasText(matcher: Matcher): boolean {
  return allByText(matcher).length > 0;
}

export async function findText(matcher: Matcher): Promise<HTMLElement> {
  return vi.waitFor(() => {
    const found = allByText(matcher)[0];
    if (!found) throw new Error(`找不到文本：${matcher}`);
    return found;
  });
}

export function field<T extends HTMLElement = HTMLInputElement>(
  label: string,
): T {
  return must<T>(`[aria-label="${label}"]`);
}

export function queryField<T extends HTMLElement = HTMLInputElement>(
  label: string,
): null | T {
  return query<T>(`[aria-label="${label}"]`);
}

export async function findField<T extends HTMLElement = HTMLInputElement>(
  label: string,
): Promise<T> {
  return vi.waitFor(() => field<T>(label));
}

export function button(name: string): HTMLButtonElement {
  const found = queryAll<HTMLButtonElement>('button').find(
    (item) => item.textContent?.replaceAll(/\s+/g, ' ').trim() === name,
  );
  if (!found) throw new Error(`找不到按钮：${name}`);
  return found;
}

export function buttons(name: string): HTMLButtonElement[] {
  return queryAll<HTMLButtonElement>('button').filter(
    (item) => item.textContent?.replaceAll(/\s+/g, ' ').trim() === name,
  );
}

export async function click(el: Element): Promise<void> {
  userClick(el);
  await nextTick();
}

export async function type(label: string, value: string): Promise<void> {
  typeInto(field<HTMLInputElement | HTMLTextAreaElement>(label), value);
  await nextTick();
}

export async function toggle(label: string): Promise<void> {
  await click(field<HTMLButtonElement>(label));
}

export function checked(label: string): boolean {
  return field(label).getAttribute('aria-checked') === 'true';
}

export async function pick(label: string, value: string): Promise<void> {
  userClick(field<HTMLButtonElement>(label));
  await settle();
  userClick(must(`[role="option"][data-value="${value}"]`));
  await settle();
}

export async function optionValues(label: string): Promise<string[]> {
  userClick(field<HTMLButtonElement>(label));
  await settle();
  const values = queryAll('[role="option"]').map(
    (item) => item.dataset.value ?? '',
  );
  userClick(field<HTMLButtonElement>(label));
  await settle();
  return values;
}

export function selected(label: string): string {
  return (
    field(label)
      .querySelector('[data-slot="select-value"]')
      ?.textContent?.trim() ?? ''
  );
}

export async function openTab(name: string): Promise<void> {
  const found = queryAll('[role="tab"]').find(
    (item) => item.textContent?.trim() === name,
  );
  if (!found) throw new Error(`找不到 tab：${name}`);
  userClick(found);
  await nextTick();
}

export async function ready(): Promise<void> {
  await findField('最大输入长度');
}

export async function save(): Promise<void> {
  await vi.waitFor(() => {
    if (button('保存改动').disabled) throw new Error('保存按钮仍禁用');
  });
  await click(button('保存改动'));
}

export function banners(): Array<{ kind: string; text: string }> {
  return queryAll('p.rounded-md.border.p-2.text-xs.items-start').map((el) => {
    const cls = el.className;
    let kind = 'err';
    if (cls.includes('emerald')) kind = 'ok';
    else if (cls.includes('amber')) kind = 'warn';
    else if (cls.includes('blue')) kind = 'info';
    return { kind, text: el.textContent?.replaceAll(/\s+/g, ' ').trim() ?? '' };
  });
}

export async function findBanner(
  text: string,
): Promise<{ kind: string; text: string }> {
  return vi.waitFor(() => {
    const found = banners().find((entry) => entry.text === text);
    if (!found) {
      throw new Error(
        `找不到横幅：${text}（现有：${JSON.stringify(banners())}）`,
      );
    }
    return found;
  });
}

export function footerNote(): string {
  return (
    query('span.ml-auto.text-xs.text-muted-foreground')?.textContent?.trim() ??
    ''
  );
}

export function changedBadge(): string {
  return (
    queryAll('[data-slot="badge"]')
      .map((item) => item.textContent?.replaceAll(/\s+/g, ' ').trim() ?? '')
      .find((text) => text.startsWith('已改')) ?? ''
  );
}

export function invalidLine(): string {
  return (
    query('p.text-red-600.items-center')
      ?.textContent?.replaceAll(/\s+/g, ' ')
      .trim() ?? ''
  );
}
