import type { MockContext } from '../context';
import type { SeedAccount } from '../state/seed/directory';
import type { DashSession } from '../state/slices/auth';
import type { Ctx, JsonObject } from '../types';

import {
  hasHigressCookie,
  HIGRESS_COOKIE,
  SESSION_COOKIE,
} from '../http/identity';
import { json } from '../http/respond';
import { mxid } from '../state/seed/directory';
import { loginTokenFor } from '../state/slices/matrix';
import { isRecord } from '../types';

const NO_STORE = 'no-store, no-cache, must-revalidate, proxy-revalidate';
const SESSION_MAX_AGE_S = 7 * 24 * 60 * 60;

const INVALID_CREDENTIALS = 'Invalid username or password';
const MATRIX_UNAVAILABLE =
  '认证服务暂时不可用（Matrix 登录超时/不可达），请稍后重试';
const CONSOLE_UNAVAILABLE =
  '认证服务暂时不可用（Console 登录超时/不可达），请稍后重试';
const ADMIN_VERIFY_FAILED = '管理员账号验证失败（账号或密码不正确）';
const LEGACY_NEEDS_ADMIN =
  '旧版 Controller 无法验证该 Matrix 账号的权限：请在「L1 账号管理员验证」中填写管理员账号与密码，或改用 Controller 管理员 token 登录，或升级 Controller 后重试';
const CONTROLLER_UNREACHABLE =
  'Controller 不可达，无法验证用户身份：请检查 Controller 地址配置，或升级 Controller 后重试';
const CONTROLLER_UNVERIFIED =
  'Controller 无法验证用户身份，请确认已升级 Controller 并配置对应 Human';

function fail(
  c: Ctx,
  status: number,
  error: string,
  extra: JsonObject = {},
): Response {
  return json(c, { success: false, error, ...extra }, status);
}

/**
 * `/api/auth/{login,logout,session}`（盘点 05 §2，契约以源 route.ts 为准）。
 *
 * 登录分三条轨：
 * - Controller 管理员 token（只带 `controllerToken`）；
 * - Console 管理员账号（账号表里 `track: 'console'`，即 `admin`）；
 * - Matrix Human 账号（其余账号；`scenario` 触发盘点 01 §7 的错误场景）。
 */
export function register(ctx: MockContext): void {
  const { api, matrix, state } = ctx;

  const accountOf = (username: string): SeedAccount | undefined =>
    state.auth.accounts.find((account) => account.username === username);

  const createSession = (
    fields: Omit<DashSession, 'createdAt' | 'id'>,
  ): DashSession => {
    const auth = state.auth;
    const id = `mock-sess-${String(++auth.sessionCounter).padStart(4, '0')}`;
    const session: DashSession = { id, ...fields, createdAt: ctx.clock.now() };
    auth.sessions[id] = session;
    return session;
  };

  const success = (
    c: Ctx,
    session: DashSession,
    body: JsonObject,
    withHigressCookie: boolean,
  ): Response => {
    const response = json(c, body, 200, { 'cache-control': NO_STORE });
    response.headers.append(
      'set-cookie',
      `${SESSION_COOKIE}=${session.id}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_MAX_AGE_S}`,
    );
    if (withHigressCookie) {
      // 源工程原样转发 Console 的 Set-Cookie。
      response.headers.append(
        'set-cookie',
        `${HIGRESS_COOKIE}=mock-hi-${session.id}; Path=/; HttpOnly`,
      );
    }
    return response;
  };

  const sessionStoreDown = (c: Ctx): null | Response =>
    state.auth.loginFault === 'session-store'
      ? fail(
          c,
          503,
          'Session store unavailable: DASHBOARD_SESSION_SECRET is not configured',
        )
      : null;

  /** Console 管理员账号校验（`verifyAdminConsoleCredentials`）。 */
  const consoleAccount = (
    username: string,
    password: string,
  ): SeedAccount | undefined => {
    const account = accountOf(username);
    return account?.track === 'console' && account.password === password
      ? account
      : undefined;
  };

  const matrixData = (username: string): JsonObject => {
    const userId = mxid(username);
    const issued = matrix.issueToken(userId);
    return {
      accessToken: issued.access_token,
      userId,
      deviceId: issued.device_id,
      homeserver: state.matrix.homeserver,
    };
  };

  const matrixUsable = (account: SeedAccount): boolean =>
    state.auth.loginFault !== 'matrix-unavailable' &&
    account.scenario !== 'timeout';

  const tokenLogin = (c: Ctx, token: string): Response => {
    if (token !== state.auth.controllerToken) {
      return fail(c, 401, 'Controller 管理员 token 无效');
    }
    const down = sessionStoreDown(c);
    if (down) return down;
    const session = createSession({
      username: 'controller-admin',
      level: 3,
      mode: 'controller-token',
      higressSession: false,
    });
    return success(
      c,
      session,
      {
        success: true,
        user: { username: 'controller-admin', level: 3 },
        mode: 'controller-token',
      },
      false,
    );
  };

  const consoleLogin = (
    c: Ctx,
    account: SeedAccount,
    allowMatrix: boolean,
  ): Response => {
    const down = sessionStoreDown(c);
    if (down) return down;
    const session = createSession({
      username: account.username,
      level: 3,
      mode: 'higress',
      matrixUserId: mxid(account.username),
      higressSession: true,
    });
    return success(
      c,
      session,
      {
        success: true,
        user: { username: account.username, level: 3 },
        mode: 'higress',
        // 聊天用的 Matrix token；Matrix 暂时不可用不影响 Console 会话。
        matrix:
          allowMatrix && matrixUsable(account)
            ? matrixData(account.username)
            : null,
      },
      true,
    );
  };

  type MatrixAttempt =
    | { kind: 'invalid'; response: Response }
    | { kind: 'ok'; response: Response }
    | { kind: 'rejected'; response: Response }
    | { kind: 'unavailable'; response: Response };

  const matrixLogin = (
    c: Ctx,
    username: string,
    password: string,
    admin: { password: string; username: string },
  ): MatrixAttempt => {
    const account = accountOf(username);
    const fault = state.auth.loginFault;
    if (fault === 'matrix-unavailable' || account?.scenario === 'timeout') {
      return {
        kind: 'unavailable',
        response: fail(c, 503, MATRIX_UNAVAILABLE, { retryable: true }),
      };
    }
    if (!account || account.password !== password) {
      return { kind: 'invalid', response: fail(c, 401, INVALID_CREDENTIALS) };
    }
    if (fault === 'controller-unverified') {
      return {
        kind: 'rejected',
        response: fail(c, 502, CONTROLLER_UNVERIFIED),
      };
    }
    if (fault === 'controller-unreachable') {
      return {
        kind: 'rejected',
        response: fail(c, 502, CONTROLLER_UNREACHABLE),
      };
    }

    const hasAdmin = Boolean(admin.username && admin.password);
    const adminOk = () =>
      consoleAccount(admin.username, admin.password) !== undefined;
    const legacy = account.scenario === 'legacy';
    let higressSession = false;

    if (legacy) {
      // 旧版 Controller 没有 /me：必须由部署管理员为这个账号背书（合成 L1 = 级别 3）。
      if (!hasAdmin) {
        return { kind: 'invalid', response: fail(c, 401, LEGACY_NEEDS_ADMIN) };
      }
      if (!adminOk()) {
        return { kind: 'invalid', response: fail(c, 401, ADMIN_VERIFY_FAILED) };
      }
      higressSession = true;
    } else if (account.level === 3 && hasAdmin) {
      // 级别 3 且带了管理员凭据：必须验证通过（fail closed），通过后服务端绑定 Console 会话。
      if (!adminOk()) {
        return { kind: 'invalid', response: fail(c, 401, ADMIN_VERIFY_FAILED) };
      }
      higressSession = true;
    }

    const down = sessionStoreDown(c);
    if (down) return { kind: 'rejected', response: down };
    const session = createSession({
      username: account.username,
      level: account.level,
      // 旧版 L1 的数据面凭据是服务端 SA（会话接口据此报 mode 'higress'）。
      mode: legacy ? 'higress' : 'matrix',
      matrixUserId: mxid(account.username),
      higressSession,
    });
    return {
      kind: 'ok',
      response: success(
        c,
        session,
        {
          success: true,
          user:
            account.level === undefined
              ? { username: account.username }
              : { username: account.username, level: account.level },
          mode: 'matrix',
          matrix: matrixData(account.username),
        },
        false,
      ),
    };
  };

  api.post(
    '/api/auth/login',
    async (c) => {
      const internal = () =>
        fail(c, 502, 'Login failed due to an internal server error');
      let body: unknown;
      try {
        body = JSON.parse(await c.req.text()) as unknown;
      } catch {
        return internal();
      }
      // 源：`const { username, password } = body`，body 为 null 时抛错 → 502。
      if (body === null || body === undefined) return internal();
      if (state.auth.loginFault === 'internal') return internal();
      const fields: JsonObject = isRecord(body) ? body : {};

      const username =
        typeof fields.username === 'string' ? fields.username : '';
      const password =
        typeof fields.password === 'string' ? fields.password : '';
      const adminUsername =
        typeof fields.adminUsername === 'string'
          ? fields.adminUsername.trim()
          : '';
      const adminPassword =
        typeof fields.adminPassword === 'string' ? fields.adminPassword : '';
      const controllerToken =
        typeof fields.controllerToken === 'string'
          ? fields.controllerToken.trim()
          : '';
      const isExternal =
        state.system.deployment.higressAdapterMode === 'external';

      if (!username && !password && controllerToken && !isExternal) {
        return tokenLogin(c, controllerToken);
      }
      if (!username || !password) {
        return fail(c, 400, 'Username and password are required');
      }

      const consoleDown = state.auth.loginFault === 'console-unavailable';
      const consoleHit = consoleDown
        ? undefined
        : consoleAccount(username, password);

      if (isExternal) {
        if (consoleDown) {
          return fail(c, 503, CONSOLE_UNAVAILABLE, { retryable: true });
        }
        return consoleHit
          ? consoleLogin(c, consoleHit, false)
          : fail(c, 401, INVALID_CREDENTIALS);
      }

      // 缺省双轨：先 Console 管理员账号，再 Matrix Human 账号。
      if (consoleHit) return consoleLogin(c, consoleHit, true);
      const attempt = matrixLogin(c, username, password, {
        username: adminUsername,
        password: adminPassword,
      });
      if (attempt.kind === 'ok' || attempt.kind === 'unavailable') {
        return attempt.response;
      }
      // Console 暂时不可用 + Matrix 拒绝凭据：不能断定密码错误。
      if (consoleDown && attempt.kind === 'invalid') {
        return fail(c, 503, CONSOLE_UNAVAILABLE, { retryable: true });
      }
      return attempt.response;
    },
    { name: 'auth.login' },
  );

  api.post(
    '/api/auth/logout',
    (c) => {
      const session = ctx.session(c);
      if (session) Reflect.deleteProperty(state.auth.sessions, session.id);
      const response = json(c, { success: true }, 200, {
        'cache-control': NO_STORE,
      });
      response.headers.append(
        'set-cookie',
        `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`,
      );
      if (hasHigressCookie(c)) {
        response.headers.append(
          'set-cookie',
          `${HIGRESS_COOKIE}=; Path=/; HttpOnly; Max-Age=0`,
        );
      }
      return response;
    },
    { name: 'auth.logout' },
  );

  api.get(
    '/api/auth/session',
    (c) => {
      if (state.system.deployment.authMode === 'stateless') {
        const result = ctx.resolveIdentity(c);
        switch (result.kind) {
          case 'invalid': {
            return json(c, {
              authenticated: false,
              reason: 'invalid',
              detail: result.detail,
            });
          }
          case 'none': {
            return json(c, { authenticated: false, reason: 'no-credential' });
          }
          case 'ok': {
            return json(c, {
              authenticated: true,
              username: result.identity.username,
              level: result.identity.level,
              teams: result.identity.teams,
              mode: 'stateless',
            });
          }
          case 'unreachable': {
            return json(c, {
              authenticated: false,
              reason: 'unreachable',
              detail: result.detail,
            });
          }
        }
      }

      const session = ctx.session(c);
      if (!session) return json(c, { authenticated: false });

      if (session.mode === 'matrix') {
        // 源：每次都拿会话里的 Matrix token 去 Controller /me 重新取身份。
        if (state.auth.identityLookupDown) {
          return json(c, { error: 'Controller identity lookup failed' }, 503);
        }
        const account = accountOf(session.username);
        const token = matrix.token(loginTokenFor(session.username).token);
        if (!account || !token) return json(c, { authenticated: false });
        if (account.scenario !== 'nolevel') {
          if (
            account.level === undefined ||
            ![1, 2, 3].includes(account.level)
          ) {
            return json(c, { authenticated: false });
          }
          session.level = account.level;
        }
        return json(c, {
          authenticated: true,
          username: session.username,
          // E8（盘点 01 §7）：`nolevel` 账号不返回 level（JSON 序列化会丢掉 undefined）。
          level: account.scenario === 'nolevel' ? undefined : session.level,
          mode: 'matrix',
          higressSession: false,
        });
      }

      return json(c, {
        authenticated: true,
        username: session.username,
        level: session.level,
        mode: session.mode === 'higress' ? 'higress' : 'matrix',
        higressSession: hasHigressCookie(c) || session.higressSession,
      });
    },
    { name: 'auth.session' },
  );
}
