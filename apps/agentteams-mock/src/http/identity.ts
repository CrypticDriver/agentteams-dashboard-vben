import type { MockState } from '../state/index';
import type { DashSession } from '../state/slices/auth';
import type { Ctx, Identity, IdentityResult } from '../types';

import { getCookie } from 'hono/cookie';

import {
  HOMESERVER_DOWN,
  localpartOf,
  STATELESS_TOKEN_EXPIRED,
  STATELESS_TOKEN_UNREACHABLE,
} from '../state/seed/directory';
import { bearerToken } from './respond';

export const SESSION_COOKIE = 'at_dash_sess';
export const HIGRESS_COOKIE = '_hi_sess';

/** 源工程 `resolveStaticIdentity` 在凭据无效时给出的 detail 原文。 */
export const INVALID_CREDENTIAL_DETAIL =
  '该凭据在当前 Controller 上无可用权限（token 可能已过期或账号未创建 Human CR）';

/** 有状态模式：`at_dash_sess` cookie → 会话。 */
export function sessionOf(state: MockState, c: Ctx): DashSession | undefined {
  const id = getCookie(c, SESSION_COOKIE);
  return id ? state.auth.sessions[id] : undefined;
}

export function hasHigressCookie(c: Ctx): boolean {
  const value = getCookie(c, HIGRESS_COOKIE);
  return value !== undefined && value !== '';
}

function teamsOf(state: MockState, username: string): string[] {
  const account = state.auth.accounts.find((a) => a.username === username);
  return account ? [...account.teams] : [];
}

function identityOfSession(state: MockState, session: DashSession): Identity {
  return {
    username: session.username,
    level: session.level,
    teams: teamsOf(state, session.username),
    mode: session.mode,
    ...(session.matrixUserId === undefined
      ? {}
      : { matrixUserId: session.matrixUserId }),
    sessionId: session.id,
    higressSession: session.higressSession,
  };
}

/**
 * 无状态模式（`DASHBOARD_STATELESS=1`）：浏览器自带 Bearer（Controller 管理员 token 或
 * Matrix access token）+ `x-agentteams-homeserver` 头，服务端不存会话。
 */
function resolveStateless(state: MockState, c: Ctx): IdentityResult {
  const token = bearerToken(c);
  if (token === undefined) return { kind: 'none' };
  const homeserver = c.req.header('x-agentteams-homeserver');
  if (
    token === STATELESS_TOKEN_UNREACHABLE ||
    homeserver?.replace(/\/+$/, '') === HOMESERVER_DOWN
  ) {
    return { kind: 'unreachable', detail: 'fetch failed' };
  }
  if (token === state.auth.controllerToken) {
    return {
      kind: 'ok',
      identity: {
        username: 'controller-admin',
        level: 3,
        teams: [],
        mode: 'stateless',
        higressSession: false,
      },
    };
  }
  const entry = state.matrix.tokens[token];
  if (token === STATELESS_TOKEN_EXPIRED || !entry || entry.revoked) {
    return { kind: 'invalid', detail: INVALID_CREDENTIAL_DETAIL };
  }
  const username = localpartOf(entry.user_id);
  const account = state.auth.accounts.find((a) => a.username === username);
  const level = account
    ? account.level
    : state.matrix.users[entry.user_id]?.dashboard_level;
  return {
    kind: 'ok',
    identity: {
      username,
      level,
      teams: account ? [...account.teams] : [],
      mode: 'stateless',
      matrixUserId: entry.user_id,
      higressSession: false,
    },
  };
}

/**
 * 身份解析，三种部署形态（盘点 01）：
 * - `authDisabled` → 恒为 local-admin（level 3）；
 * - 无状态 → Bearer + `x-agentteams-homeserver`；
 * - 有状态（缺省）→ 只认 `at_dash_sess` cookie。
 */
export function resolveIdentity(state: MockState, c: Ctx): IdentityResult {
  const deployment = state.system.deployment;
  if (deployment.authDisabled) {
    return {
      kind: 'ok',
      identity: {
        username: 'local-admin',
        level: 3,
        teams: [],
        mode: 'disabled',
        higressSession: false,
      },
    };
  }
  if (deployment.authMode === 'stateless') return resolveStateless(state, c);
  const session = sessionOf(state, c);
  if (!session) return { kind: 'none' };
  return { kind: 'ok', identity: identityOfSession(state, session) };
}

/** 请求日志 / 故障匹配用：这次请求是哪个 Matrix 用户发的（解析不出则 undefined）。 */
export function probeUserId(state: MockState, c: Ctx): string | undefined {
  const token = bearerToken(c);
  if (token !== undefined) {
    const entry = state.matrix.tokens[token];
    if (entry) return entry.user_id;
  }
  return sessionOf(state, c)?.matrixUserId;
}
