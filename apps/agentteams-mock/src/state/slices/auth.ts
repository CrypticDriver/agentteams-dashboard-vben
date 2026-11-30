import type { SeedEnv } from '../seed-env';
import type { SeedAccount } from '../seed/directory';

import { CONTROLLER_TOKEN, SEED_ACCOUNTS } from '../seed/directory';

export interface DashSession {
  id: string;
  username: string;
  level: number | undefined;
  /** 会话建立方式；`/api/auth/session` 的 `mode` 由它推出。 */
  mode: 'controller-token' | 'higress' | 'matrix';
  matrixUserId?: string;
  /** 是否同时持有 Higress Console 会话（`_hi_sess`）。 */
  higressSession: boolean;
  createdAt: number;
}

/** 登录接口的整体故障开关（盘点 01 §7 的 502 / 503 分支）。 */
export type LoginFault =
  | 'console-unavailable'
  | 'controller-unreachable'
  | 'controller-unverified'
  | 'internal'
  | 'matrix-unavailable'
  | 'session-store'
  | null;

export interface AuthSlice {
  accounts: SeedAccount[];
  controllerToken: string;
  sessions: Record<string, DashSession>;
  sessionCounter: number;
  loginFault: LoginFault;
  /** true 时 Matrix 轨会话的 `/api/auth/session` 返回 503（Controller /me 查询失败）。 */
  identityLookupDown: boolean;
}

export function seedAuth(env: SeedEnv): AuthSlice {
  const previous = env.previous?.auth as AuthSlice | undefined;
  const keep = previous !== undefined && !env.options.dropSessions;
  return {
    accounts: SEED_ACCOUNTS.map((account) => ({
      ...account,
      teams: [...account.teams],
      extraRooms: [...account.extraRooms],
    })),
    controllerToken: CONTROLLER_TOKEN,
    sessions: keep ? { ...previous.sessions } : {},
    sessionCounter: keep ? previous.sessionCounter : 0,
    loginFault: null,
    identityLookupDown: false,
  };
}
