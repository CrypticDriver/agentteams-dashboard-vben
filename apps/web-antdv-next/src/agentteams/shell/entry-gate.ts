/**
 * 入口鉴权门：原版 `app/page.tsx` 的状态机（盘点 02 §1.2），做成应用级单例。
 *
 * 原版整个应用只有一个页面，挂载时探测一次；转写后每个路由页面各有一份外壳，
 * 所以状态放在模块里，全应用只探测一次（`ensureEntryGate()`），各页面共用结果。
 * 登录成功 / 配置完成后与原版一样整页刷新，状态随之重来。
 *
 * 宿主自己建立会话时用 `installAgentTeams(app, { entryGate: false })` 关掉：
 * 门恒为就绪、不发探测请求，等级与用户名由宿主的会话适配器负责写入。
 */
import type { ComputedRef, DeepReadonly } from 'vue';

import { computed, reactive, readonly, ref } from 'vue';

import { atFetch } from '@/core/request';
import { readAuthBounceParams } from '@/core/session';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { apiUrl } from '@/lib/api-base';
import { useHitlInboxStore } from '@/lib/hitl-inbox';

export type EntryAuthState =
  | { status: 'authenticated'; username?: string }
  | { status: 'loading' }
  | { status: 'unauthenticated' }
  // F7 stateless: the stored credential may still be valid, but the
  // backend is unreachable — do NOT show the login page (re-login would
  // fail against the same dead backend); show a retryable error card.
  | { status: 'unreachable' };

export type EntrySetupState =
  | { status: 'complete' }
  | { status: 'loading' }
  | { status: 'required' };

// F1 pre-login backend setup gate: independent of the (post-login)
// controller-side setup wizard above.
export type EntryPreSetupState =
  | { status: 'complete' }
  | { status: 'loading' }
  | { status: 'required' };

export interface EntryGateState {
  auth: EntryAuthState;
  // F7: which auth flow this deployment runs (from the public /mode probe).
  authMode: 'stateful' | 'stateless' | null;
  // Data-plane 401 bounce (client-auth-fetch): the login succeeded but the
  // Controller/gateway rejected the credential — the login page must show an
  // actionable error instead of letting the page retry the data plane.
  dataPlaneRejected: boolean;
  // F7: server-side Matrix homeserver candidates (stateless deployments
  // only, from /mode) — prefill for the first-time login address.
  defaultHomeservers: null | string[];
  // F1e: the login screen can deep-link here (?setup=1) to re-configure
  // backends when an existing deployment is broken or moved.
  forceSetup: boolean;
  preSetup: EntryPreSetupState;
  setup: EntrySetupState;
  staticDetail: string | undefined;
  // F7: why the stateless login page should warn (expired vs invalid).
  staticReason: 'invalid' | 'unauthorized' | null;
}

/** 门当前该显示什么；`loading` 时什么都不渲染（原版 `return null`）。 */
export type EntryGateView =
  | 'backend-setup'
  | 'loading'
  | 'login'
  | 'ready'
  | 'setup-wizard'
  | 'stateless-login'
  | 'unreachable';

function initialState(): EntryGateState {
  return {
    auth: { status: 'loading' },
    authMode: null,
    dataPlaneRejected: false,
    defaultHomeservers: null,
    forceSetup: false,
    preSetup: { status: 'loading' },
    setup: { status: 'loading' },
    staticDetail: undefined,
    staticReason: null,
  };
}

const state = reactive<EntryGateState>(initialState());
const enabled = ref(true);
let probe: null | Promise<void> = null;

/** 原版 `Home` 组件 render 里的分支，原样搬成纯函数。 */
export function entryGateView(
  gate: DeepReadonly<EntryGateState> | EntryGateState,
): EntryGateView {
  const { auth, authMode, preSetup, setup } = gate;
  if (auth.status === 'unreachable') return 'unreachable';
  if (
    auth.status === 'loading' ||
    (auth.status === 'authenticated' && setup.status === 'loading')
  ) {
    return 'loading';
  }
  if (auth.status === 'unauthenticated') {
    // F7 stateless: the session probe already told us (reason set) — the
    // addresses are browser-side, so the server preSetup gate is skipped
    // and the stateless login form renders directly.
    if (authMode === 'stateless') return 'stateless-login';
    if (preSetup.status === 'loading') return 'loading';
    return preSetup.status === 'required' ? 'backend-setup' : 'login';
  }
  if (setup.status === 'required') return 'setup-wizard';
  return 'ready';
}

interface ModeProbe {
  authMode?: unknown;
  defaultHomeservers?: unknown;
}

interface SessionProbe {
  authenticated?: boolean;
  detail?: string;
  level?: number;
  reason?: string;
  username?: string;
}

const SAME_ORIGIN: RequestInit = { credentials: 'same-origin' };

/** 登录后的 Controller 初始化检查（两种模式共用的尾巴）。 */
async function probeSetupStatus(): Promise<void> {
  try {
    const res = await atFetch(
      apiUrl('/api/agentteams/setup/status/'),
      SAME_ORIGIN,
    );
    const data = (await res.json().catch(() => ({}))) as {
      setupRequired?: boolean;
    };
    state.setup = { status: data.setupRequired ? 'required' : 'complete' };
  } catch {
    state.setup = { status: 'complete' };
  }
}

async function probeStateless(): Promise<void> {
  try {
    const res = await atFetch(apiUrl('/api/auth/session'), SAME_ORIGIN);
    const data = (await res.json()) as SessionProbe;
    if (data.authenticated) {
      useAgentTeamsStore.getState().setUserLevel(data.level ?? 1);
      if (data.username) {
        useAgentTeamsStore.getState().setSessionUser(data.username);
      }
      state.auth = { status: 'authenticated', username: data.username };
      void probeSetupStatus();
      return;
    }
    if (data.reason === 'unreachable') {
      state.auth = { status: 'unreachable' };
      return;
    }
    state.auth = { status: 'unauthenticated' };
    const params = readAuthBounceParams();
    const bounced = params.reason === 'unauthorized';
    if (data.reason === 'invalid') state.staticReason = 'invalid';
    else state.staticReason = bounced ? 'unauthorized' : null;
    state.staticDetail = data.detail;
    state.dataPlaneRejected = params.fromData401;
  } catch {
    state.auth = { status: 'unreachable' };
  }
}

// F1: before offering the login form, check whether the dashboard has any
// usable backend addresses. Standalone installs without env config must
// configure backends FIRST (token-gated), so unconfigured -> setup page
// instead of login.
async function probeBackends(forceSetup: boolean): Promise<void> {
  try {
    const res = await atFetch(
      apiUrl('/api/agentteams/setup/backends'),
      SAME_ORIGIN,
    );
    const data = (await res.json().catch(() => null)) as null | {
      configured?: boolean;
    };
    const required = forceSetup || (data && data.configured === false);
    state.preSetup = { status: required ? 'required' : 'complete' };
  } catch {
    state.preSetup = { status: forceSetup ? 'required' : 'complete' };
  }
}

async function probeStateful(): Promise<void> {
  try {
    const res = await atFetch(apiUrl('/api/auth/session'), SAME_ORIGIN);
    const data = (await res.json()) as SessionProbe;
    if (!data.authenticated) {
      state.auth = { status: 'unauthenticated' };
      const params = readAuthBounceParams();
      // F1e: ?setup=1 forces the pre-login backend setup page from the
      // login screen (escape hatch — broken/changed environments).
      state.forceSetup = params.setup;
      // A data-plane bounce means the login was fine but the
      // Controller credential was rejected — surface it, never retry.
      state.dataPlaneRejected = params.fromData401;
      void probeBackends(params.setup);
      return;
    }
    state.auth = { status: 'authenticated', username: data.username };
    // M19: publish the dashboard level for the UI level gate (nav items).
    // Falls back to 3 (full nav) when the session endpoint predates the
    // level field or in AUTH_DISABLED dev setups.
    useAgentTeamsStore.getState().setUserLevel(data.level ?? 3);
    // Account chip in the header (identity = the session's own username).
    if (data.username) {
      useAgentTeamsStore.getState().setSessionUser(data.username);
    }
    void probeSetupStatus();
  } catch {
    state.auth = { status: 'unauthenticated' };
  }
}

async function runProbe(): Promise<void> {
  let modeData: ModeProbe | null;
  try {
    const res = await atFetch(apiUrl('/api/agentteams/mode'), SAME_ORIGIN);
    modeData = (await res.json().catch(() => null)) as ModeProbe | null;
  } catch {
    // The mode probe itself failed (a dashboard-server hiccup — the
    // session fetch would fail too): assume stateful and degrade exactly
    // like the pre-F7 behavior (login page), never the stateless-only
    // unreachable card.
    state.authMode = 'stateful';
    state.preSetup = { status: 'complete' };
    state.auth = { status: 'unauthenticated' };
    return;
  }

  // ── F7 stateless mode: the browser bearer token IS the credential ──
  // The request layer injects the stored token into the session probe
  // below. The pre-login backend-setup gate is skipped: in the stateless
  // shape the addresses live in the browser (at_cfg), not in the server
  // config file.
  if (modeData?.authMode === 'stateless') {
    state.authMode = 'stateless';
    if (Array.isArray(modeData.defaultHomeservers)) {
      state.defaultHomeservers = modeData.defaultHomeservers as string[];
    }
    await probeStateless();
    return;
  }

  // ── Stateful mode: unchanged M19 session flow ──
  state.authMode = 'stateful';
  await probeStateful();
}

/** 开关内置鉴权门（`installAgentTeams` 的 `entryGate` 选项）。 */
export function setEntryGateEnabled(value: boolean): void {
  enabled.value = value;
}

export function isEntryGateEnabled(): boolean {
  return enabled.value;
}

/** 启动探测（全应用只跑一次）；门被关掉时不发请求。 */
export function ensureEntryGate(): Promise<void> {
  if (!enabled.value) return Promise.resolve();
  probe ??= runProbe().then(() => {
    if (state.auth.status !== 'authenticated') keepRoomDeepLink();
  });
  return probe;
}

/**
 * 原版登录前不挂外壳，地址里的房间深链原样留到登录后的整页刷新。转写后路由桥
 * 是应用级的，登录前就把 `?room=` 收进 store 并从地址里去掉；门没放行时把它
 * 写回地址，刷新后才还在。
 */
function keepRoomDeepLink(): void {
  const room = useHitlInboxStore.getState().pendingChatRoomId;
  if (!room) return;
  const url = new URL(window.location.href);
  if (url.searchParams.has('room')) return;
  url.searchParams.set('room', room);
  window.history.replaceState(window.history.state, '', url);
}

export interface UseEntryGateResult {
  /** 门是否已放行（可以渲染页面、启动运行时）。 */
  ready: ComputedRef<boolean>;
  state: DeepReadonly<EntryGateState>;
  view: ComputedRef<EntryGateView>;
}

const view = computed<EntryGateView>(() =>
  enabled.value ? entryGateView(state) : 'ready',
);
const ready = computed(() => view.value === 'ready');

/** 读取门的状态并确保探测已启动。 */
export function useEntryGate(): UseEntryGateResult {
  void ensureEntryGate();
  return { ready, state: readonly(state), view };
}

/** 登录成功 / 配置完成 / 重试：整页刷新（原版 `window.location.reload()`）。 */
export function reloadEntry(): void {
  keepRoomDeepLink();
  window.location.reload();
}

/** Test hook: 回到初始状态并允许重新探测。 */
export function __resetEntryGateForTests(): void {
  Object.assign(state, initialState());
  enabled.value = true;
  probe = null;
}
