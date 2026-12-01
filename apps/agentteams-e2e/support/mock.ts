/**
 * 模拟后端控制面（`/__mock/*`）的薄封装。
 * 测试进程直连模拟后端端口，不经过前端开发服务的代理。
 */
import { Buffer } from 'node:buffer';

import { MOCK_ORIGIN } from './env';

export interface MockRequestEntry {
  body?: unknown;
  method: string;
  n: number;
  path: string;
  query: Record<string, unknown>;
  route: string;
  status: number;
  ts?: number;
  user_id?: string;
}

async function control<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(`${MOCK_ORIGIN}${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(
      `模拟后端控制面 ${method} ${path} 返回 ${response.status}：${text}`,
    );
  }
  return JSON.parse(text) as T;
}

/** 回到种子数据，并清空会话、故障注入与请求记录。 */
export async function resetMock(): Promise<void> {
  await control('POST', '/__mock/reset', { dropSessions: true });
}

/** 读一个状态切片（后端「实际存下来的东西」）。 */
export async function mockState<T = unknown>(slice: string): Promise<T> {
  const result = await control<{ state: T }>('GET', `/__mock/state/${slice}`);
  return result.state;
}

/** 深合并改一个状态切片（造前置数据用）。 */
export async function patchMockState(
  slice: string,
  patch: unknown,
): Promise<void> {
  await control('PATCH', `/__mock/state/${slice}`, patch);
}

/** 读请求记录；`route` 是模拟后端的路由名（如 `mcp.servers.create`）。 */
export async function mockRequests(
  filter: { route?: string; user?: string } = {},
): Promise<MockRequestEntry[]> {
  const query = new URLSearchParams();
  if (filter.route) query.set('route', filter.route);
  if (filter.user) query.set('user', filter.user);
  const suffix = query.size > 0 ? `?${query.toString()}` : '';
  const result = await control<{ requests: MockRequestEntry[] }>(
    'GET',
    `/__mock/requests${suffix}`,
  );
  return result.requests;
}

/** 清空请求记录（在「接下来不应有写请求」的断言之前调用）。 */
export async function clearMockRequests(): Promise<void> {
  await control('DELETE', '/__mock/requests');
}

/** 改部署开关，例如 `{ publicReplayRead: false }`。 */
export async function setMockDeployment(
  patch: Record<string, unknown>,
): Promise<void> {
  await control('POST', '/__mock/deployment', patch);
}

/** 让会话过期；不传用户名 = 全部会话。返回过期的会话数。 */
export async function expireMockSessions(username?: string): Promise<number> {
  const result = await control<{ expired: number }>(
    'POST',
    '/__mock/sessions/expire',
    username ? { username } : {},
  );
  return result.expired;
}

const WRITE_METHODS = new Set(['DELETE', 'PATCH', 'POST', 'PUT']);

/** 登录、登出、会话探测不算业务写请求。 */
function isBusinessWrite(entry: MockRequestEntry): boolean {
  return WRITE_METHODS.has(entry.method) && !entry.route.startsWith('auth.');
}

/** 请求记录里的业务写请求（POST / PUT / PATCH / DELETE，不含登录登出）。 */
export async function mockWriteRequests(
  pathPrefix = '',
): Promise<MockRequestEntry[]> {
  const all = await mockRequests();
  return all.filter(
    (entry) => isBusinessWrite(entry) && entry.path.startsWith(pathPrefix),
  );
}

interface AssetsState {
  storage: {
    buckets: Record<
      string,
      { objects: Record<string, { base64: string; contentType?: string }> }
    >;
    mainBucket: string;
  };
}

/** 对象存储的主桶名（MCP 登记、共享文件等都在这里）。 */
export const MAIN_BUCKET = 'agentteams-fs';
/** 技能包所在的桶。 */
export const SKILLS_BUCKET = 'skills';

/** 对象存储里某个桶的全部对象键。 */
export async function mockStoredKeys(bucket: string): Promise<string[]> {
  const assets = await mockState<AssetsState>('assets');
  return Object.keys(assets.storage.buckets[bucket]?.objects ?? {});
}

/** 读对象存储里的一个对象（后端真正落盘的内容）；不存在返回 undefined。 */
export async function mockStoredObject(
  bucket: string,
  key: string,
): Promise<Buffer | undefined> {
  const assets = await mockState<AssetsState>('assets');
  const stored = assets.storage.buckets[bucket]?.objects[key];
  return stored ? Buffer.from(stored.base64, 'base64') : undefined;
}

/** 读对象存储里的一个 JSON 对象；不存在返回 undefined。 */
export async function mockStoredJson<T = Record<string, unknown>>(
  bucket: string,
  key: string,
): Promise<T | undefined> {
  const content = await mockStoredObject(bucket, key);
  return content ? (JSON.parse(content.toString('utf8')) as T) : undefined;
}

/**
 * 某个桶的内容快照（键 → base64 内容）。操作前后各取一次再比较，
 * 用来证明「被拒绝的写操作没有改动后端」。
 */
export async function mockBucketSnapshot(
  bucket: string,
): Promise<Record<string, string>> {
  const assets = await mockState<AssetsState>('assets');
  const objects = assets.storage.buckets[bucket]?.objects ?? {};
  return Object.fromEntries(
    Object.entries(objects).map(([key, value]) => [key, value.base64]),
  );
}

export interface RoomEvent {
  content: Record<string, unknown>;
  event_id: string;
  sender: string;
  type: string;
}

/** 某个聊天房间在后端的全部事件（按时间先后）。 */
export async function mockRoomEvents(roomId: string): Promise<RoomEvent[]> {
  const result = await control<{ events: RoomEvent[] }>(
    'GET',
    `/__mock/rooms/${encodeURIComponent(roomId)}/events`,
  );
  return result.events;
}

/** 某人在某个房间里发过的消息正文（后端视角）。 */
export async function mockRoomBodies(
  roomId: string,
  sender: string,
): Promise<string[]> {
  const events = await mockRoomEvents(roomId);
  return events
    .filter(
      (event) => event.type === 'm.room.message' && event.sender === sender,
    )
    .map((event) => String(event.content.body ?? ''));
}

/** 以某个成员的身份往房间里放若干条文本消息（模拟对方发言）。 */
export async function injectRoomMessages(
  roomId: string,
  sender: string,
  bodies: string[],
): Promise<void> {
  await control('POST', '/__mock/matrix/inject', {
    room_id: roomId,
    events: bodies.map((body) => ({
      sender,
      content: { msgtype: 'm.text', body },
    })),
  });
}

/** 作废某个成员的对话凭据（挂起的拉取请求立即 401）。返回作废的凭据数。 */
export async function revokeMockTokens(userId: string): Promise<number> {
  const result = await control<{ revoked: number }>(
    'POST',
    '/__mock/tokens/revoke',
    { user_id: userId },
  );
  return result.revoked;
}

/** 新增一条故障注入规则（见模拟后端 README §5.1）。 */
export async function addMockFault(
  rule: Record<string, unknown>,
): Promise<void> {
  await control('POST', '/__mock/fault', rule);
}

/** 清空全部故障注入规则。 */
export async function clearMockFaults(): Promise<void> {
  await control('DELETE', '/__mock/faults');
}
