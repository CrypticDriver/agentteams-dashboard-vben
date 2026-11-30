import { nextTick } from 'vue';

import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { beforeEach, describe, expect, it } from 'vitest';

import {
  canOperate,
  forbiddenText,
  isAdmin,
  isForbidden,
  readForbiddenText,
  useAccess,
  useReadOnlyOn403,
} from './access';
import { __resetSessionForTests } from './session';

beforeEach(() => {
  __resetSessionForTests();
  useAgentTeamsStore.setState({ userLevel: 3 });
});

describe('等级谓词', () => {
  it.each([
    [3, true, true],
    [2, false, true],
    [1, false, false],
    [0, false, false],
    [null, false, false],
    [undefined, false, false],
  ])('level=%s → isAdmin=%s canOperate=%s', (level, admin, operate) => {
    expect(isAdmin(level)).toBe(admin);
    expect(canOperate(level)).toBe(operate);
  });
});

describe('useAccess', () => {
  it('读会话适配器的等级并随 store 更新', async () => {
    const access = useAccess();
    expect(access.level.value).toBe(3);
    expect(access.isAdmin.value).toBe(true);
    expect(access.canOperate.value).toBe(true);

    useAgentTeamsStore.setState({ userLevel: 2 });
    await nextTick();
    expect(access.level.value).toBe(2);
    expect(access.isAdmin.value).toBe(false);
    expect(access.canOperate.value).toBe(true);

    useAgentTeamsStore.setState({ userLevel: 1 });
    await nextTick();
    expect(access.isAdmin.value).toBe(false);
    expect(access.canOperate.value).toBe(false);
  });
});

describe('isForbidden', () => {
  it('认状态码、Response 与带 status 的对象', () => {
    expect(isForbidden(403)).toBe(true);
    expect(isForbidden(new Response(null, { status: 403 }))).toBe(true);
    expect(isForbidden({ message: 'x', status: 403 })).toBe(true);
  });

  it('其它情况为 false', () => {
    expect(isForbidden(401)).toBe(false);
    expect(isForbidden(new Response(null, { status: 200 }))).toBe(false);
    expect(isForbidden({ status: '403' })).toBe(false);
    expect(isForbidden(null)).toBe(false);
    expect(isForbidden('403')).toBe(false);
    expect(isForbidden(new Error('403'))).toBe(false);
  });
});

describe('forbiddenText', () => {
  it('优先级 l2_hint > error > message > detail', () => {
    expect(
      forbiddenText({ detail: 'd', error: 'e', l2_hint: 'h', message: 'm' }),
    ).toBe('h');
    expect(forbiddenText({ detail: 'd', error: 'e', message: 'm' })).toBe('e');
    expect(forbiddenText({ detail: 'd', message: 'm' })).toBe('m');
    expect(forbiddenText({ detail: 'd' })).toBe('d');
  });

  it('跳过空串与非字符串字段', () => {
    expect(forbiddenText({ error: '', message: 'm' })).toBe('m');
    expect(forbiddenText({ error: 42, detail: 'd' })).toBe('d');
  });

  it('字符串体去空白，空的返回 null', () => {
    expect(forbiddenText('  denied  ')).toBe('denied');
    expect(forbiddenText('   ')).toBeNull();
  });

  it('没有可用文案返回 null', () => {
    expect(forbiddenText({})).toBeNull();
    expect(forbiddenText({ requiredLevel: 3 })).toBeNull();
    expect(forbiddenText(null)).toBeNull();
    expect(forbiddenText(403)).toBeNull();
  });
});

describe('readForbiddenText', () => {
  it('JSON 体取文案且不消耗原响应', async () => {
    const response = Response.json(
      { error: 'forbidden', l2_hint: '需要管理员权限' },
      { status: 403 },
    );
    await expect(readForbiddenText(response)).resolves.toBe('需要管理员权限');
    await expect(response.json()).resolves.toEqual({
      error: 'forbidden',
      l2_hint: '需要管理员权限',
    });
  });

  it('非 JSON 体返回原文', async () => {
    await expect(
      readForbiddenText(new Response('Forbidden', { status: 403 })),
    ).resolves.toBe('Forbidden');
  });

  it('空体与没有文案的 JSON 返回 null', async () => {
    await expect(
      readForbiddenText(new Response(null, { status: 403 })),
    ).resolves.toBeNull();
    await expect(
      readForbiddenText(Response.json({ success: false }, { status: 403 })),
    ).resolves.toBeNull();
  });

  it('响应体已被读走时返回 null', async () => {
    const response = new Response('x', { status: 403 });
    await response.text();
    await expect(readForbiddenText(response)).resolves.toBeNull();
  });
});

describe('useReadOnlyOn403', () => {
  it('403 翻成只读并记下文案', () => {
    const state = useReadOnlyOn403();
    expect(state.readOnly.value).toBe(false);
    expect(state.mark(403, '只读')).toBe(true);
    expect(state.readOnly.value).toBe(true);
    expect(state.reason.value).toBe('只读');
  });

  it('其它状态不动', () => {
    const state = useReadOnlyOn403();
    expect(state.mark(500, 'boom')).toBe(false);
    expect(state.mark(new Response(null, { status: 401 }))).toBe(false);
    expect(state.readOnly.value).toBe(false);
    expect(state.reason.value).toBeNull();
  });

  it('不给文案时保留上一次的；显式 null 清掉', () => {
    const state = useReadOnlyOn403();
    state.mark(403, '第一次');
    state.mark({ status: 403 });
    expect(state.reason.value).toBe('第一次');
    state.mark(403, null);
    expect(state.reason.value).toBeNull();
    expect(state.readOnly.value).toBe(true);
  });

  it('reset 恢复可写', () => {
    const state = useReadOnlyOn403();
    state.mark(403, 'x');
    state.reset();
    expect(state.readOnly.value).toBe(false);
    expect(state.reason.value).toBeNull();
  });
});
