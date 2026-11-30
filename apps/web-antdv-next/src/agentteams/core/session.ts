import type { RequestSession, UnauthorizedInfo } from '@/core/request';

/**
 * 会话适配器：模块与"谁在登录、凭什么请求、会话失效后去哪"之间的唯一接缝。
 *
 * 缺省实现照原版（`lib/client-auth-fetch.ts` + `header.tsx` 的退出登录）：凭据来自
 * `at_cfg.controller_token` / `matrix-store`，等级与用户名来自 `agentteams-store`
 * （由入口鉴权门用 `/api/auth/session` 的结果写入）。宿主要接管时调用
 * `setSessionAdapter(createDefaultSessionAdapter({ ...覆盖项 }))`。
 *
 * 转写后的组件按原版直接读 `useAgentTeamsStore` 的 `userLevel` / `sessionUser`，
 * 所以自带等级来源的宿主适配器还需把值同步进该 store（`setUserLevel` /
 * `setSessionUser`），否则只有经 `@/core/access` 的判断会跟随适配器。
 */
import type { Ref } from 'vue';

import { atFetch, configureRequest } from '@/core/request';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { apiUrl } from '@/lib/api-base';
import { loadClientConfig } from '@/lib/client-config-store';
import { useMatrixStore } from '@/lib/matrix-store';

export interface SessionAdapter extends RequestSession {
  /** 清浏览器侧凭据（原版 `useMatrixStore.getState().logout()`）。 */
  clearCredentials(): void;
  /**
   * 数据面请求（`/api/agentteams/*`、`/api/auth/*`）要补的头，键名小写；
   * 请求上已有的同名头不覆盖。
   */
  getAuthHeaders(): Record<string, string>;
  /** 当前会话等级快照（会话标尺：3 管理员 / 2 团队成员 / 1 观察者）。 */
  getLevel(): number;
  /** 当前登录用户名；未登录为 null。 */
  getUser(): null | string;
  hasSessionUser(): boolean;
  /** 用户主动退出：清服务端会话后回到入口（入口鉴权门显示登录）。 */
  logout(): Promise<void>;
  /** 数据面 401 且确认会话已死、凭据清理完成后的动作。 */
  onUnauthorized(info: UnauthorizedInfo): Promise<void> | void;
  /** 响应式的当前等级。 */
  useLevel(): Readonly<Ref<number>>;
}

/** The credential the browser presents on the data plane (F7 priority). */
export function activeClientBearerToken(): null | string {
  if (typeof window === 'undefined') return null;
  const cfg = loadClientConfig();
  if (cfg?.controller_token) return cfg.controller_token;
  const matrix = useMatrixStore.getState();
  if (matrix.isLoggedIn && matrix.accessToken) return matrix.accessToken;
  return null;
}

/** 入口鉴权门读取的弹回参数（原版 `page.tsx` 读 `window.location.search`）。 */
export interface AuthBounceParams {
  /** `?reason=unauthorized&from=data401`：数据面 401 弹回。 */
  fromData401: boolean;
  /** `?reason=`。 */
  reason: null | string;
  /** `?setup=1`：强制进入登录前的后端配置页。 */
  setup: boolean;
}

export function readAuthBounceParams(): AuthBounceParams {
  const params = new URLSearchParams(
    typeof window === 'undefined' ? '' : window.location.search,
  );
  const reason = params.get('reason');
  return {
    fromData401: reason === 'unauthorized' && params.get('from') === 'data401',
    reason,
    setup: params.get('setup') === '1',
  };
}

/** 当前地址去掉弹回参数后的形态（退出登录、登录成功后清理地址栏用）。 */
export function entryUrl(): string {
  const target = new URL(window.location.href);
  target.searchParams.delete('reason');
  target.searchParams.delete('from');
  return target.toString();
}

/**
 * 缺省的未授权动作：整页回到当前地址并带上 `reason=unauthorized&from=data401`
 * （原版回到 `/`；转写后登录界面由每个页面里的鉴权门渲染，所以留在当前页）。
 */
function bounceToEntry(info: UnauthorizedInfo): void {
  const target = new URL(window.location.href);
  target.searchParams.set('reason', info.reason);
  target.searchParams.set('from', info.from);
  window.location.replace(target.toString());
}

export function createDefaultSessionAdapter(
  overrides: Partial<SessionAdapter> = {},
): SessionAdapter {
  const adapter: SessionAdapter = {
    clearCredentials() {
      // Canonical clear: also invalidates in-flight /sync loops (syncGeneration),
      // so a long-poll response arriving after the bounce cannot restart the
      // loop with the dead token.
      useMatrixStore.getState().logout();
    },
    getAuthHeaders() {
      const headers: Record<string, string> = {};
      const token = activeClientBearerToken();
      if (token) headers.authorization = `Bearer ${token}`;
      // The homeserver the credential was issued by (server-validated at
      // login) — the server's identity probe prefers it over its own env
      // candidates, so a multi-homeserver deployment probes the right one.
      const matrix = useMatrixStore.getState();
      if (matrix.isLoggedIn && matrix.homeserver) {
        headers['x-agentteams-homeserver'] = matrix.homeserver;
      }
      return headers;
    },
    getLevel() {
      return useAgentTeamsStore.getState().userLevel;
    },
    getUser() {
      return useAgentTeamsStore.getState().sessionUser;
    },
    hasSessionUser() {
      return Boolean(useAgentTeamsStore.getState().sessionUser);
    },
    async logout() {
      // 退出登录：清服务端 session（at_dash_sess + 残留 _hi_sess）→ 回登录页。
      try {
        await atFetch(apiUrl('/api/auth/logout'), {
          credentials: 'same-origin',
          method: 'POST',
        });
      } catch {
        /* offline / route missing — still leave the page */
      }
      window.location.replace(entryUrl());
    },
    onUnauthorized: bounceToEntry,
    useLevel() {
      return useAgentTeamsStore((s) => s.userLevel);
    },
    ...overrides,
  };
  return adapter;
}

let current: null | SessionAdapter = null;

/** 当前适配器；未安装过时惰性安装缺省实现。 */
export function getSessionAdapter(): SessionAdapter {
  if (!current) setSessionAdapter(createDefaultSessionAdapter());
  return current as SessionAdapter;
}

/** 替换适配器，并让请求层改用它注入凭据、处理 401。 */
export function setSessionAdapter(adapter: SessionAdapter): void {
  current = adapter;
  configureRequest({ session: adapter });
}

/** Test hook: 卸载适配器（请求层回到不注入、不处理 401）。 */
export function __resetSessionForTests(): void {
  current = null;
  configureRequest({ session: null });
}
