import type { CreateMockAppOptions, MockAppInstance } from '../src/app';
import type { MockApp } from '../src/types';

import { createMockApp } from '../src/app';

export const HOMESERVER = 'http://agentteams-controller:6167';
export const SERVER_NAME = 'agentteams.local';

export const mxid = (name: string): string => `@${name}:${SERVER_NAME}`;
export const roomId = (name: string): string => `!${name}:${SERVER_NAME}`;

/** 单测用实例：固定时钟（响应可复现）+ 很短的机器人延迟。 */
export function createTestApp(
  options: CreateMockAppOptions = {},
): MockAppInstance {
  return createMockApp({
    clock: 'fixed',
    ...options,
    autoReply: { delay_ms: 15, interval_ms: 10, ...options.autoReply },
  });
}

export const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** 轮询直到条件成立（机器人回复、挂起的 sync 进入等待 …）。 */
export async function waitFor(
  condition: () => boolean,
  timeoutMs = 3000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error('waitFor: condition not met');
    await sleep(5);
  }
}

/** 按路径取值；中途取不到返回 undefined。 */
export function at(value: unknown, ...path: (number | string)[]): unknown {
  let current: unknown = value;
  for (const key of path) {
    if (current === null || typeof current !== 'object') return undefined;
    current = (current as Record<number | string, unknown>)[key];
  }
  return current;
}

export function list(value: unknown, ...path: (number | string)[]): unknown[] {
  const found = at(value, ...path);
  return Array.isArray(found) ? (found as unknown[]) : [];
}

export function text(value: unknown, ...path: (number | string)[]): string {
  const found = at(value, ...path);
  return typeof found === 'string' ? found : '';
}

export interface Reply {
  /** JSON 解析后的响应体；不是 JSON 时为 undefined。 */
  body: unknown;
  headers: Headers;
  status: number;
  /** 响应体原文（逐字节比较用）。 */
  text: string;
}

export interface CallOptions {
  /** 对象按 JSON 发送；FormData / 字符串原样发送。 */
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

/** 一个「浏览器」：记住 cookie 与 Matrix token。 */
export class Client {
  matrixToken = '';
  private readonly app: MockApp;
  private readonly cookies = new Map<string, string>();

  constructor(app: MockApp) {
    this.app = app;
  }

  async call(
    method: string,
    path: string,
    options: CallOptions = {},
  ): Promise<Reply> {
    const headers = new Headers(options.headers);
    if (this.cookies.size > 0 && !headers.has('cookie')) {
      headers.set(
        'cookie',
        [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '),
      );
    }
    let body: FormData | string | undefined;
    if (options.body instanceof FormData || typeof options.body === 'string') {
      body = options.body;
    } else if (options.body !== undefined) {
      body = JSON.stringify(options.body);
      if (!headers.has('content-type')) {
        headers.set('content-type', 'application/json');
      }
    }
    const response = await this.app.request(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body }),
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair = ''] = cookie.split(';');
      const index = pair.indexOf('=');
      const name = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      if (value === '' || /max-age=0/i.test(cookie)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const raw = await response.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      parsed = undefined;
    }
    return {
      status: response.status,
      headers: response.headers,
      text: raw,
      body: parsed,
    };
  }

  cookie(name: string): string | undefined {
    return this.cookies.get(name);
  }

  delete(path: string, options?: CallOptions): Promise<Reply> {
    return this.call('DELETE', path, options);
  }

  get(path: string, options?: CallOptions): Promise<Reply> {
    return this.call('GET', path, options);
  }

  /** Dashboard 登录；成功后记下响应里的 Matrix token。 */
  async login(username: string, password: string): Promise<Reply> {
    const reply = await this.post('/api/auth/login/', {
      body: { username, password },
    });
    const token = text(reply.body, 'matrix', 'accessToken');
    if (token) this.matrixToken = token;
    return reply;
  }

  /** Matrix 代理调用：自动补 `?homeserver=` 与 Bearer。 */
  matrix(
    method: string,
    path: string,
    options: CallOptions & { query?: Record<string, number | string> } = {},
  ): Promise<Reply> {
    const params = new URLSearchParams({ homeserver: HOMESERVER });
    for (const [key, value] of Object.entries(options.query ?? {})) {
      params.set(key, String(value));
    }
    return this.call(method, `${path}?${params.toString()}`, {
      ...options,
      headers: {
        authorization: `Bearer ${this.matrixToken}`,
        ...options.headers,
      },
    });
  }

  post(path: string, options?: CallOptions): Promise<Reply> {
    return this.call('POST', path, options);
  }

  put(path: string, options?: CallOptions): Promise<Reply> {
    return this.call('PUT', path, options);
  }

  /** `/sync`；`timeout` 缺省 0（立即返回）。 */
  sync(since?: string, timeout = 0): Promise<Reply> {
    return this.matrix('GET', '/api/matrix/sync/', {
      query: { timeout, ...(since === undefined ? {} : { since }) },
    });
  }
}

/** 已登录的客户端。 */
export async function loginAs(
  app: MockApp,
  username: string,
  password = `${username}123`,
): Promise<Client> {
  const client = new Client(app);
  const reply = await client.login(username, password);
  if (reply.status !== 200) {
    throw new Error(
      `login failed for ${username}: ${reply.status} ${reply.text}`,
    );
  }
  return client;
}

/** `expect(await statusOf(client.get(...)))`：只关心状态码时省一个中间变量。 */
export async function statusOf(pending: Promise<Reply>): Promise<number> {
  const reply = await pending;
  return reply.status;
}

/** 只关心解析后的响应体。 */
export async function bodyOf(pending: Promise<Reply>): Promise<unknown> {
  const reply = await pending;
  return reply.body;
}

/** 只关心响应体原文。 */
export async function textOf(pending: Promise<Reply>): Promise<string> {
  const reply = await pending;
  return reply.text;
}

const encode = (id: string): string => encodeURIComponent(id);

/** `/api/matrix/rooms/<编码后的房间 id>/<后缀>/`。 */
export function roomPath(room: string, suffix: string): string {
  return `/api/matrix/rooms/${encode(room)}/${suffix}/`;
}

/** sync 响应里某个已加入房间的 timeline 事件。 */
export function timeline(body: unknown, room: string): unknown[] {
  return list(body, 'rooms', 'join', room, 'timeline', 'events');
}

export function eventIds(events: unknown[]): string[] {
  return events.map((event) => text(event, 'event_id'));
}

/** 发一条文本消息，返回 event_id。 */
export async function send(
  client: Client,
  room: string,
  body: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const reply = await client.matrix('PUT', roomPath(room, 'send'), {
    body: { msgtype: 'm.text', body, ...extra },
  });
  if (reply.status !== 200) {
    throw new Error(`send failed: ${reply.status} ${reply.text}`);
  }
  return text(reply.body, 'event_id');
}
