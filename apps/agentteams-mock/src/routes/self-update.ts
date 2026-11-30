import type { MockContext } from '../context';

import { json } from '../http/respond';

function bumpPatch(version: string): string {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) return `${version}-hotfix`;
  return `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
}

/**
 * `POST /api/self-update`（盘点 05 §5）。
 *
 * 结果由 `state.dashboard.selfUpdate.mode` 决定（`POST /__mock/config { selfUpdate }` 或
 * `PATCH /__mock/state/dashboard` 切换）：
 * - `uptodate`（种子）→ 409 已是最新版本；
 * - `success` → 200，`apply_after_ms`（缺省 800）之后 `/api/dashboard-build` 变成新版本，
 *   期间再次触发 → 409 进行中；
 * - `stuck` → 200 但构建标识永远不变（前端「等待重启」超时分支）；
 * - `busy` / `github-down` / `no-asset` → 对应的 409 / 502 / 404。
 */
export function register(ctx: MockContext): void {
  const { api, state } = ctx;
  let inFlight = false;
  ctx.onReset(() => {
    inFlight = false;
  });

  api.post(
    '/api/self-update',
    (c) => {
      const identity = ctx.identity(c);
      if (!identity || (identity.level ?? 1) < 3) {
        return json(c, { error: '仅管理员（L1）可触发热更新' }, 403);
      }
      const script = state.dashboard.selfUpdate;
      const build = state.dashboard.build;
      const busy = () => json(c, { error: '热更新进行中，请勿重复触发' }, 409);

      switch (script.mode) {
        case 'busy': {
          return busy();
        }
        case 'github-down': {
          return json(c, { error: '无法连接 GitHub，请检查网络后重试' }, 502);
        }
        case 'no-asset': {
          return json(
            c,
            {
              error:
                '最新 Release 未附带热更新包（dashboard-hotfix-*.tar.gz），请走镜像部署',
            },
            404,
          );
        }
        case 'stuck':
        case 'success': {
          if (inFlight) return busy();
          const version = script.version ?? bumpPatch(build.version);
          const buildId = script.buildId ?? `mock-build-${version}`;
          if (script.mode === 'success') {
            inFlight = true;
            ctx.timers.set(() => {
              inFlight = false;
              const now = ctx.clock.now();
              const dashboard = state.dashboard;
              dashboard.build = {
                buildId,
                builtAt: new Date(now).toISOString(),
                version,
              };
              // 进程重启：运行时长从头计；下一次触发回到「已是最新版本」。
              dashboard.startedAtMs = now;
              dashboard.selfUpdate = { mode: 'uptodate' };
            }, script.apply_after_ms ?? 800);
          }
          return json(c, { ok: true, version, buildId });
        }
        case 'uptodate': {
          return json(
            c,
            { error: `已是最新版本（${build.version}），无需热更新` },
            409,
          );
        }
      }
    },
    { name: 'self-update' },
  );
}
