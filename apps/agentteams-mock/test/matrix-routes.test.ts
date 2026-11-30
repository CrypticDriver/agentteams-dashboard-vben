import type { MockAppInstance } from '../src/app';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { SEED_DIRECTORY } from '../src/state/seed/directory';
import {
  at,
  bodyOf,
  Client,
  createTestApp,
  eventIds,
  HOMESERVER,
  list,
  loginAs,
  mxid,
  roomId,
  roomPath,
  send,
  statusOf,
  text,
} from './helpers';

const LOBBY = roomId('lobby');
const ALPHA = roomId('alpha-team');
const HS = `homeserver=${encodeURIComponent(HOMESERVER)}`;

let mock: MockAppInstance;
let admin: Client;

beforeEach(async () => {
  mock = createTestApp();
  admin = await loginAs(mock.app, 'admin');
});

afterEach(() => {
  mock.ctx.reset();
});

describe('matrix 登录与公共前置', () => {
  it('/api/matrix/login：成功返回 token；密码错 403 M_FORBIDDEN；homeserver 不可达 502', async () => {
    const client = new Client(mock.app);
    const ok = await client.post('/api/matrix/login/', {
      body: { homeserver: HOMESERVER, username: 'alice', password: 'alice123' },
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({
      access_token: 'mx-alice',
      user_id: mxid('alice'),
      home_server: 'agentteams.local',
      device_id: 'D-alice',
    });

    const wrong = await client.post('/api/matrix/login/', {
      body: { homeserver: HOMESERVER, username: 'alice', password: 'nope' },
    });
    expect(wrong.status).toBe(403);
    expect(wrong.body).toEqual({
      error: 'Invalid username or password',
      code: 'M_FORBIDDEN',
    });

    const missing = await client.post('/api/matrix/login/', {
      body: { homeserver: HOMESERVER },
    });
    expect(missing.status).toBe(400);

    const down = await client.post('/api/matrix/static-login/', {
      body: { homeserver: 'http://down', username: 'alice', password: 'x' },
    });
    expect(down.status).toBe(502);
    expect(down.body).toEqual({ error: 'fetch failed', reason: 'unreachable' });
  });

  it('盘点 05 §8.5 的种子 token 始终可用', async () => {
    const client = new Client(mock.app);
    client.matrixToken = 'mock_tok_admin_0001';
    const reply = await client.matrix('GET', '/api/matrix/joined-rooms/');
    expect(reply.status).toBe(200);
    expect(list(reply.body, 'joined_rooms')).toContain(LOBBY);
  });

  it('前置条件的状态码与文案：读路由 400，写路由 502；无效 token 401 M_UNKNOWN_TOKEN', async () => {
    const anonymous = new Client(mock.app);
    const noHomeserver = await anonymous.get('/api/matrix/sync/');
    expect(noHomeserver.status).toBe(400);
    expect(noHomeserver.body).toEqual({
      error: 'Missing homeserver URL. Provide via ?homeserver= parameter.',
    });

    const noToken = await anonymous.get(`/api/matrix/sync/?${HS}`);
    expect(noToken.status).toBe(400);
    expect(noToken.body).toEqual({
      error: 'Missing access token. Provide via Authorization header.',
    });

    const sendNoToken = await anonymous.put(
      `${roomPath(LOBBY, 'send')}?${HS}`,
      { body: { body: 'x' } },
    );
    expect(sendNoToken.status).toBe(502);

    anonymous.matrixToken = 'not-a-token';
    const badToken = await anonymous.sync();
    expect(badToken.status).toBe(401);
    expect(badToken.body).toEqual({
      errcode: 'M_UNKNOWN_TOKEN',
      error: 'Invalid access token',
      soft_logout: false,
    });

    const down = await admin.call(
      'GET',
      '/api/matrix/sync/?homeserver=http%3A%2F%2Fdown&timeout=0',
      { headers: { authorization: `Bearer ${admin.matrixToken}` } },
    );
    expect(down.status).toBe(502);
    expect(down.body).toEqual({ error: 'fetch failed' });
  });

  it('delete-devices 吊销 token：之后的请求 401，挂起的 sync 被踢出', async () => {
    const alice = await loginAs(mock.app, 'alice');
    const since = text(await bodyOf(alice.sync()), 'next_batch');
    const pending = alice.sync(since, 5000);

    const reply = await alice.post('/api/matrix/delete-devices/', {
      body: { homeserver: HOMESERVER, deviceId: 'D-alice' },
      headers: { authorization: `Bearer ${alice.matrixToken}` },
    });
    expect(reply.status).toBe(200);
    expect(reply.body).toEqual({ success: true });

    expect(await statusOf(pending)).toBe(401);
    expect(await statusOf(alice.sync())).toBe(401);
    // 重新登录后同一个 token 恢复可用。
    await alice.login('alice', 'alice123');
    expect(await statusOf(alice.sync())).toBe(200);
  });
});

describe('[协议 7] 搜索', () => {
  it('响应形状以源路由为准（顶层 results.room_events），按时间倒序、可分页', async () => {
    // 固定时钟下各房间的时间戳各自递增，这里手动拨表让三条消息有明确的先后。
    const tick = () =>
      admin.post('/__mock/clock', { body: { advance_ms: 1000 } });
    await send(admin, LOBBY, '搜索关键字 quokka 一');
    await tick();
    await send(admin, LOBBY, '搜索关键字 quokka 二');
    await tick();
    await send(admin, ALPHA, 'quokka 在别的房间');

    const reply = await admin.matrix('GET', '/api/matrix/search/', {
      query: { search_term: 'QUOKKA', limit: 2 },
    });
    expect(reply.status).toBe(200);
    // 不是 Matrix 规范的 search_categories。
    expect(at(reply.body, 'search_categories')).toBeUndefined();
    const group = at(reply.body, 'results', 'room_events');
    expect(at(group, 'hits')).toBe(3);
    expect(at(group, 'next_batch')).toBe('p2');
    const results = list(group, 'results');
    expect(results).toHaveLength(2);
    expect(Object.keys(results[0] as object).toSorted()).toEqual([
      'event',
      'rank',
    ]);
    expect(at(results[0], 'rank')).toBe(1);
    expect(at(results[0], 'event', 'room_id')).toBe(ALPHA);
    expect(at(results[0], 'event', 'content', 'body')).toBe(
      'quokka 在别的房间',
    );
    expect(text(results[0], 'event', 'event_id')).toMatch(/^\$/);

    const page2 = await admin.matrix('GET', '/api/matrix/search/', {
      query: { search_term: 'quokka', limit: 2, next_batch: 'p2' },
    });
    const rest = list(page2.body, 'results', 'room_events', 'results');
    expect(rest).toHaveLength(1);
    expect(
      at(page2.body, 'results', 'room_events', 'next_batch'),
    ).toBeUndefined();

    const scoped = await admin.matrix('GET', '/api/matrix/search/', {
      query: { search_term: 'quokka', room_id: LOBBY },
    });
    expect(at(scoped.body, 'results', 'room_events', 'hits')).toBe(2);
  });

  it('缺关键字 400；服务端不支持搜索时 404（前端据此隐藏入口）', async () => {
    const missing = await admin.matrix('GET', '/api/matrix/search/');
    expect(missing.status).toBe(400);
    expect(at(missing.body, 'errcode')).toBe('M_MISSING_PARAM');

    await admin.post('/__mock/config', { body: { searchMode: 'not-found' } });
    const unsupported = await admin.matrix('GET', '/api/matrix/search/', {
      query: { search_term: 'x' },
    });
    expect(unsupported.status).toBe(404);
    expect(at(unsupported.body, 'errcode')).toBe('M_UNRECOGNIZED');
  });
});

describe('[协议 8] URL 形式、媒体、过滤器回退、种子 id', () => {
  it('带不带尾斜杠都直接应答（不 308）', async () => {
    const withSlash = await admin.matrix('GET', '/api/matrix/joined-rooms/');
    const without = await admin.matrix('GET', '/api/matrix/joined-rooms');
    expect(withSlash.status).toBe(200);
    expect(without.status).toBe(200);
    expect(without.text).toBe(withSlash.text);

    // 路径参数是 encodeURIComponent 过的。
    const members = await admin.matrix(
      'GET',
      `/api/matrix/rooms/${encodeURIComponent(ALPHA)}/members/`,
    );
    expect(members.status).toBe(200);
    expect(
      list(members.body, 'chunk').map((event) => at(event, 'state_key')),
    ).toContain(mxid('coder'));
  });

  it('媒体下载不带 token 也能取（<img> 发不了 Authorization 头）', async () => {
    const anonymous = new Client(mock.app);
    const reply = await mock.app.request(
      `/api/matrix/media/v3/download/agentteams.local/seedImgLogin01/?${HS}`,
    );
    expect(reply.status).toBe(200);
    expect(reply.headers.get('content-type')).toBe('image/png');
    const bytes = new Uint8Array(await reply.arrayBuffer());
    expect(bytes.byteLength).toBeGreaterThan(0);
    // PNG 文件头：0x89 'P' 'N' 'G'。
    expect([...bytes.slice(0, 4)]).toEqual([137, 80, 78, 71]);

    const missing = await anonymous.get(
      `/api/matrix/media/v3/download/agentteams.local/nope?${HS}`,
    );
    expect(missing.status).toBe(404);
    const noHomeserver = await anonymous.get(
      '/api/matrix/media/v3/download/agentteams.local/seedImgLogin01',
    );
    expect(noHomeserver.status).toBe(400);
  });

  it('上传后按返回的 mxc 可下载到同样的字节', async () => {
    const form = new FormData();
    form.set(
      'file',
      new File([new Uint8Array([1, 2, 3, 4, 5])], '日志.bin', {
        type: 'application/x-test',
      }),
    );
    const upload = await admin.matrix('POST', roomPath(LOBBY, 'upload'), {
      body: form,
    });
    expect(upload.status).toBe(200);
    const mxc = text(upload.body, 'content_uri');
    expect(mxc).toMatch(/^mxc:\/\/agentteams\.local\/up_\d+$/);

    const mediaId = mxc.split('/').at(-1) ?? '';
    const download = await mock.app.request(
      `/api/matrix/media/v3/download/agentteams.local/${mediaId}?${HS}&download=true`,
    );
    expect(download.status).toBe(200);
    expect(download.headers.get('content-type')).toBe('application/x-test');
    expect(download.headers.get('content-disposition')).toContain('attachment');
    expect([...new Uint8Array(await download.arrayBuffer())]).toEqual([
      1, 2, 3, 4, 5,
    ]);

    // 请求日志里记的是文件摘要而不是内容。
    const log = await admin.get('/__mock/requests?route=matrix.upload');
    expect(at(log.body, 'requests', 0, 'body')).toEqual({
      filename: '日志.bin',
      content_type: 'application/x-test',
      size: 5,
    });
  });

  it('homeserver 拒绝 filter 时回 400 M_UNKNOWN，去掉 filter 重试即成功', async () => {
    await admin.post('/__mock/config', { body: { rejectSyncFilter: true } });
    const withFilter = await admin.matrix('GET', '/api/matrix/sync/', {
      query: { timeout: 0, filter: '{"room":{"timeline":{"limit":20}}}' },
    });
    expect(withFilter.status).toBe(400);
    expect(withFilter.body).toEqual({
      errcode: 'M_UNKNOWN',
      error: 'Invalid filter',
    });
    const withoutFilter = await admin.sync();
    expect(withoutFilter.status).toBe(200);
    expect(text(withoutFilter.body, 'next_batch')).toMatch(/^s\d+$/);
  });

  it('种子 MXID / 房间 ID 与 Controller 侧目录一致', () => {
    const users = Object.keys(mock.ctx.state.matrix.users);
    const rooms = mock.ctx.state.matrix.roomOrder;
    const referencedUsers = [
      ...SEED_DIRECTORY.managers,
      ...SEED_DIRECTORY.workers,
      ...SEED_DIRECTORY.humans,
    ].map((entry) => entry.matrixUserID);
    expect(referencedUsers).toEqual([
      mxid('manager'),
      mxid('alpha-lead'),
      mxid('coder'),
      mxid('reviewer'),
      mxid('tester'),
      mxid('beta-lead'),
      mxid('admin'),
      mxid('alice'),
      mxid('observer'),
    ]);
    for (const id of referencedUsers) expect(users).toContain(id);
    expect(rooms).toEqual([
      roomId('ops'),
      roomId('alpha-lead-dm'),
      roomId('alpha-team'),
      roomId('proj-login'),
      roomId('coder'),
      roomId('alice-notes'),
      roomId('lobby'),
      roomId('beta-team'),
    ]);
    // 目录里引用的房间都真实存在。
    const referenced = JSON.stringify(SEED_DIRECTORY).match(
      /![\w-]+:agentteams\.local/g,
    );
    expect(referenced?.length).toBeGreaterThan(0);
    for (const id of referenced ?? []) expect(rooms).toContain(id);
  });
});

describe('房间状态', () => {
  it('state-event 只接受 com.agentteams.* 命名空间，写入后可从 /state 读回', async () => {
    const rejected = await admin.matrix(
      'POST',
      roomPath(ALPHA, 'state-event'),
      {
        body: {
          eventType: 'm.room.topic',
          stateKey: '',
          content: { topic: 'x' },
        },
      },
    );
    expect(rejected.status).toBe(400);

    const written = await admin.matrix('POST', roomPath(ALPHA, 'state-event'), {
      body: {
        eventType: 'com.agentteams.pinned',
        stateKey: '',
        content: { event_ids: ['$alpha_0001'] },
      },
    });
    expect(written.status).toBe(200);
    const eventId = text(written.body, 'event_id');

    const state = await admin.matrix('GET', roomPath(ALPHA, 'state'));
    const found = list(state.body).find(
      (event) => at(event, 'type') === 'com.agentteams.pinned',
    );
    expect(at(found, 'event_id')).toBe(eventId);
    expect(at(found, 'content')).toEqual({ event_ids: ['$alpha_0001'] });

    const invalid = await admin.matrix(
      'POST',
      '/api/matrix/rooms/not-a-room/state-event/',
      { body: { eventType: 'com.agentteams.x', content: {} } },
    );
    expect(invalid.status).toBe(400);
    expect(at(invalid.body, 'errcode')).toBe('M_INVALID_ROOM_ID');
  });

  it('/send 只保留白名单字段', async () => {
    const eventId = await send(admin, LOBBY, 'hello', {
      'com.agentteams.answer': { secret: true },
      'm.mentions': { user_ids: [mxid('alice')] },
    });
    const messages = await admin.matrix('GET', roomPath(LOBBY, 'messages'), {
      query: { limit: 1 },
    });
    expect(eventIds(list(messages.body, 'chunk'))).toEqual([eventId]);
    expect(at(messages.body, 'chunk', 0, 'content')).toEqual({
      msgtype: 'm.text',
      body: 'hello',
      'm.mentions': { user_ids: [mxid('alice')] },
    });
    const empty = await admin.matrix('PUT', roomPath(LOBBY, 'send'), {
      body: { msgtype: 'm.text' },
    });
    expect(empty.status).toBe(400);
    expect(empty.body).toEqual({ error: 'Missing message body' });
  });
});
