/**
 * 模块唯一的请求出口。取代原版 `lib/client-auth-fetch.ts` 对 `window.fetch`
 * 的全局补丁：凭据注入、401 探测与弹回、接口基址都收敛在 `atFetch` 里，
 * 不触碰宿主的 `window.fetch`。
 *
 * 401 处理（仅数据面 `/api/agentteams/*`）：401 不等于会话已死——Controller
 * 对权限拒绝、上游网关拒绝同样回 401。只有确认会话已死才清理：
 *   1. 带同样的凭据问 `/api/auth/session`：`authenticated:false` 为准；
 *      `authenticated:true` 一律保护会话；
 *   2. 会话端点答不上来时，退回看 401 响应体是否带会话失效语义。
 * 会话已死：先清服务端会话（`POST /api/auth/logout/`），再清浏览器凭据，
 * 最后交给适配器的未授权回调（独立模式回到入口登录，宿主模式交给宿主）。
 * `/api/auth/*` 的 401 永不触发（登录页"密码错误"要内联显示）。
 *
 * 防循环：弹回时间戳存 sessionStorage（跨刷新存活），10 秒内的第二个 401
 * 原样交还调用方，由页面显示可操作的错误。
 */

/** 请求层需要的会话能力；`@/core/session` 的 `SessionAdapter` 是它的超集。 */
export interface RequestSession {
  /**
   * 数据面请求要补的头（键名小写）。已存在的同名头不覆盖。
   * 原版：`authorization: Bearer <token>`、`x-agentteams-homeserver`。
   */
  getAuthHeaders(): Record<string, string>;
  /** 当前是否已有登录用户（原版 `Boolean(sessionUser)`）。 */
  hasSessionUser?(): boolean;
  /** 清浏览器侧凭据（原版 `useMatrixStore.getState().logout()`）。 */
  clearCredentials?(): void;
  /** 会话确认已死、清理完成后的动作。缺省：整页回到入口并带原因参数。 */
  onUnauthorized?(info: UnauthorizedInfo): Promise<void> | void;
}

export interface UnauthorizedInfo {
  from: 'data401';
  reason: 'unauthorized';
  /** 触发弹回的数据面请求路径（不含基址）。 */
  url: string;
}

export interface RequestOptions {
  /**
   * 接口基址，拼在以 `/api/` 开头的相对路径前；空串 = 同源。
   * 末尾的 `/` 会被去掉；路径本身的尾斜杠不改（`apiUrl()` 已按原版规则补齐，
   * 原版未经 `apiUrl` 的裸路径保持不带尾斜杠）。
   */
  baseUrl?: string;
  /** 基址跨源时，未显式指定或为 `same-origin` 的请求改用该 credentials。 */
  crossOriginCredentials?: RequestCredentials;
  /** 覆盖适配器的未授权回调。 */
  onUnauthorized?: ((info: UnauthorizedInfo) => Promise<void> | void) | null;
  /** 会话适配器；`null` = 不注入、不处理 401（与未安装补丁的原版一致）。 */
  session?: null | RequestSession;
}

export const AUTH_BOUNCE_KEY = 'at_auth_bounce_at';
export const AUTH_BOUNCE_WINDOW_MS = 10_000;

let baseUrl = '';
let crossOriginCredentials: RequestCredentials = 'include';
let session: null | RequestSession = null;
let unauthorizedOverride:
  | ((info: UnauthorizedInfo) => Promise<void> | void)
  | null = null;
let redirecting = false;

/** 配置请求层；只改传入的字段，可多次调用。 */
export function configureRequest(options: RequestOptions): void {
  if (options.baseUrl !== undefined) {
    baseUrl = options.baseUrl.replace(/\/+$/, '');
  }
  if (options.crossOriginCredentials !== undefined) {
    crossOriginCredentials = options.crossOriginCredentials;
  }
  if (options.session !== undefined) {
    session = options.session;
    redirecting = false;
  }
  if (options.onUnauthorized !== undefined) {
    unauthorizedOverride = options.onUnauthorized;
  }
}

export function getRequestBaseUrl(): string {
  return baseUrl;
}

/** 未授权回调没有整页刷新时（宿主内重新登录），登录成功后调用以恢复 401 处理。 */
export function resetUnauthorizedState(): void {
  redirecting = false;
  try {
    window.sessionStorage.removeItem(AUTH_BOUNCE_KEY);
  } catch {
    /* storage unavailable */
  }
}

/** 把模块内的接口路径解析成最终请求地址（下载链接、`<img src>` 等非 fetch 场景用）。 */
export function resolveApiUrl(path: string): string {
  return baseUrl && path.startsWith('/api/') ? `${baseUrl}${path}` : path;
}

/** Did we already bounce the page within the last few seconds? */
function bouncedRecently(): boolean {
  try {
    const raw = window.sessionStorage.getItem(AUTH_BOUNCE_KEY);
    if (!raw) return false;
    const at = Number(raw);
    if (!Number.isFinite(at)) return false;
    return Date.now() - at < AUTH_BOUNCE_WINDOW_MS;
  } catch {
    return false; // storage unavailable — never block the bounce
  }
}

function markBounced(): void {
  try {
    window.sessionStorage.setItem(AUTH_BOUNCE_KEY, String(Date.now()));
  } catch {
    /* storage unavailable — the in-realm `redirecting` flag still guards */
  }
}

function isDataPlaneUrl(url: string): boolean {
  return url.startsWith('/api/agentteams/') || url.startsWith('/api/auth/');
}

/** 与 `lib/api-base.ts` 的 `apiUrl` 同规则（basePath + 尾斜杠），再拼接口基址。 */
function internalApiUrl(path: string): string {
  const base = process.env.NEXT_PUBLIC_BASE_PATH || '';
  const normalized = path.endsWith('/') ? path : `${path}/`;
  return resolveApiUrl(`${base}${normalized}`);
}

function isCrossOriginBase(): boolean {
  if (!/^https?:\/\//i.test(baseUrl)) return false;
  try {
    return new URL(baseUrl).origin !== window.location.origin;
  } catch {
    return true;
  }
}

function withCredentials(init: RequestInit | undefined): RequestInit {
  if (!isCrossOriginBase()) return init ?? {};
  if (init?.credentials && init.credentials !== 'same-origin') return init;
  return { ...init, credentials: crossOriginCredentials };
}

/**
 * Clear the SERVER-side session (HttpOnly at_dash_sess cookie + session
 * record). Best effort: a failed logout must not stop the bounce.
 */
async function clearServerSession(fetchImpl: typeof fetch): Promise<void> {
  try {
    await fetchImpl(
      internalApiUrl('/api/auth/logout/'),
      withCredentials({ credentials: 'same-origin', method: 'POST' }),
    );
  } catch {
    /* offline / route missing — the bounce still has to happen */
  }
}

/** Body markers that a *session* layer (not an upstream API) rejected us. */
const SESSION_INVALID_MARKERS = [
  'unauthorized',
  'session',
  'at_dash_sess',
  'not authenticated',
  'invalid session',
];

/** Does the 401 body carry session-invalid semantics? (read from a clone) */
async function bodyIndicatesInvalidSession(
  response: Response,
): Promise<boolean> {
  try {
    const body = await response.clone().text();
    const text = body.toLowerCase();
    return SESSION_INVALID_MARKERS.some((marker) => text.includes(marker));
  } catch {
    return false;
  }
}

type SessionProbe = 'invalid' | 'unknown' | 'valid';

/**
 * Ask the session endpoint whether the credential behind this browser is
 * still alive. Sent with the same headers as the failed data request so the
 * stateless (bearer-token) mode resolves the same identity. A transport
 * failure or 5xx is 'unknown' — never grounds for a logout.
 */
async function probeSessionState(
  fetchImpl: typeof fetch,
  headers: Headers,
): Promise<SessionProbe> {
  try {
    const res = await fetchImpl(
      internalApiUrl('/api/auth/session'),
      withCredentials({
        cache: 'no-store',
        credentials: 'same-origin',
        headers,
      }),
    );
    if (!res.ok) return 'unknown';
    const data = (await res.json()) as {
      authenticated?: boolean;
      reason?: string;
    };
    if (data.authenticated === true) return 'valid';
    if (data.authenticated === false) {
      // 'unreachable' means the backend could not be asked, and
      // 'no-credential' means the probe itself carried none — neither proves
      // the stored session is dead.
      if (data.reason === 'unreachable' || data.reason === 'no-credential') {
        return 'unknown';
      }
      return 'invalid';
    }
    return 'unknown';
  } catch {
    return 'unknown';
  }
}

/**
 * Only a confirmed-dead session may be cleared. An upstream/permission 401
 * while the session is valid is returned to the page untouched.
 */
async function shouldClearSession(
  fetchImpl: typeof fetch,
  response: Response,
  headers: Headers,
): Promise<boolean> {
  const bodyInvalid = await bodyIndicatesInvalidSession(response);
  const probe = await probeSessionState(fetchImpl, headers);
  if (probe === 'valid') return false;
  if (probe === 'invalid') return true;
  return bodyInvalid;
}

/** 缺省的未授权动作：整页回到当前地址并带上原因参数（入口鉴权门据此显示提示）。 */
function defaultUnauthorized(info: UnauthorizedInfo): void {
  const target = new URL(window.location.href);
  target.searchParams.set('reason', info.reason);
  target.searchParams.set('from', info.from);
  window.location.replace(target.toString());
}

/**
 * 与 `fetch` 同签名。未配置基址、且没有需要注入的头时，参数原样透传给
 * 调用时刻的 `globalThis.fetch`。
 */
export async function atFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const fetchImpl: typeof fetch = (i, o) => globalThis.fetch(i, o);
  const active = session;

  let url: string;
  try {
    if (typeof input === 'string') url = input;
    else if (input instanceof URL) url = input.toString();
    else url = input.url;
  } catch {
    return globalThis.fetch(input, init);
  }

  // 已带基址的绝对地址按去掉基址后的路径归类。
  let path = url;
  if (baseUrl && url.startsWith(`${baseUrl}/`)) {
    path = url.slice(baseUrl.length);
  }

  // Absolute URLs are compared against the origin; relative URLs are
  // already same-origin by construction.
  let sameOrigin = true;
  if (/^https?:\/\//i.test(path)) {
    try {
      sameOrigin = new URL(path).origin === window.location.origin;
    } catch {
      sameOrigin = false;
    }
  }
  const dataUrl = sameOrigin && isDataPlaneUrl(path);

  const rewritten =
    baseUrl && typeof input === 'string' && path === url
      ? resolveApiUrl(url)
      : null;

  if (!active) {
    if (rewritten === null) return globalThis.fetch(input, init);
    return globalThis.fetch(rewritten, withCredentials(init));
  }

  const headers = new Headers(init?.headers);
  if (
    typeof Request !== 'undefined' &&
    input instanceof Request &&
    !headers.get('authorization')
  ) {
    const fromRequest = input.headers.get('authorization');
    if (fromRequest) headers.set('authorization', fromRequest);
  }
  let injected = false;
  if (dataUrl) {
    let extra: Record<string, string> = {};
    try {
      extra = active.getAuthHeaders();
    } catch {
      /* store not ready */
    }
    for (const [name, value] of Object.entries(extra)) {
      if (value && !headers.get(name)) {
        headers.set(name, value);
        injected = true;
      }
    }
  }

  let hasSessionUser = false;
  try {
    hasSessionUser = Boolean(active.hasSessionUser?.());
  } catch {
    /* store not ready */
  }
  const authenticatedRequest = headers.has('authorization') || hasSessionUser;

  let response: Response;
  if (!injected && rewritten === null) {
    response = await globalThis.fetch(input, init);
  } else {
    const nextInit = injected ? { ...init, headers } : init;
    response = await globalThis.fetch(
      rewritten ?? input,
      rewritten === null ? nextInit : withCredentials(nextInit),
    );
  }

  if (
    dataUrl &&
    response.status === 401 &&
    path.startsWith('/api/agentteams/') &&
    authenticatedRequest &&
    !redirecting
  ) {
    // Already bounced moments ago and the data plane still rejects the
    // credential: reloading again would loop forever. Hand the 401 back to
    // the caller so the page renders an actionable error.
    if (bouncedRecently()) return response;
    // Permission/upstream 401s are not a dead session: keep the response
    // for the page and leave the credentials alone.
    if (!(await shouldClearSession(fetchImpl, response, headers))) {
      return response;
    }
    // 并发 401 在探测期间可能已触发弹回：只弹一次。
    if (redirecting) return response;
    redirecting = true;
    markBounced();
    await clearServerSession(fetchImpl);
    try {
      active.clearCredentials?.();
    } catch {
      /* store not ready */
    }
    const info: UnauthorizedInfo = {
      from: 'data401',
      reason: 'unauthorized',
      url: path,
    };
    const handler =
      unauthorizedOverride ??
      (active.onUnauthorized
        ? (i: UnauthorizedInfo) => active.onUnauthorized?.(i)
        : defaultUnauthorized);
    await handler(info);
  }
  return response;
}

/** Test hook: 恢复初始配置并清掉防抖标记。 */
export function __resetRequestForTests(): void {
  baseUrl = '';
  crossOriginCredentials = 'include';
  session = null;
  unauthorizedOverride = null;
  redirecting = false;
  try {
    window.sessionStorage.removeItem(AUTH_BOUNCE_KEY);
  } catch {
    /* storage unavailable */
  }
}
