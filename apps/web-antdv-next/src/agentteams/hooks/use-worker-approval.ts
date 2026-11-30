import type { ApprovalLevel } from '@/lib/worker-approval-levels';

import type { MaybeRefOrGetter, Ref } from 'vue';

import { ref, toValue, watch } from 'vue';

import { atFetch } from '@/core/request';
import { APPROVAL_LEVELS } from '@/lib/worker-approval-levels';

export {
  APPROVAL_LEVEL_LABELS,
  APPROVAL_LEVELS,
} from '@/lib/worker-approval-levels';
export type { ApprovalLevel } from '@/lib/worker-approval-levels';

// Worker 工具执行安全（approval_level 四档）——双数据面 BFF 的前端状态。
//
// BFF（/api/agentteams/workers/{name}/approval）契约：
//   GET 200 {approval_level, source: 'controller' | 'docker-archive'}
//   GET 403 {error, l2_hint}      → L2 读不到（旧 Controller；升级 #1216 后自动开放）
//   GET 404 {error}               → 整节隐藏（Worker 不存在/两平面均不可用）
//   PUT 200 {ok, level, verified, source}（verified=null → 重读确认）
//   PUT 400/403/404/409           → error 文案透传
//
// 平面顺序（BFF 侧）：读写均 REST 优先 → 404 且 L1 + env flag
// （AGENTTEAMS_APPROVAL_DOCKER_PLANE=1）时 Docker 兜底（9/18 定案 + 评审修订：
// Docker 平面默认关，REST 优先，含 Controller 侧审计）。

interface ApprovalGetResp {
  approval_level?: string;
  source?: string;
  error?: string;
  l2_hint?: string;
}

interface ApprovalPutResp {
  ok?: boolean;
  level?: string;
  verified?: null | string;
  source?: string;
  error?: string;
}

export interface WorkerApprovalState {
  /** 404（Worker 不存在/两平面均不可用）→ 整节隐藏。 */
  off: Ref<boolean>;
  /** 读 403（端点未上线/账号无权限）→ 琥珀提示，不报错；文案随 reason。 */
  l2Hint: Ref<boolean>;
  /** 琥珀提示具体文案（l2_hint 透传）。 */
  l2HintText: Ref<null | string>;
  loading: Ref<boolean>;
  level: Ref<ApprovalLevel | null>;
  /** 数据面来源（controller / docker-archive / docker-exec）。 */
  source: Ref<null | string>;
  saving: Ref<boolean>;
  error: Ref<null | string>;
  setLevel: (_level: ApprovalLevel) => Promise<boolean>;
  reload: () => void;
}

function parseLevel(raw: unknown): ApprovalLevel {
  const v = String(raw || 'AUTO').toUpperCase();
  return (APPROVAL_LEVELS as readonly string[]).includes(v)
    ? (v as ApprovalLevel)
    : 'AUTO';
}

export function useWorkerApproval(
  workerName: MaybeRefOrGetter<null | string>,
): WorkerApprovalState {
  const off = ref(false);
  const l2Hint = ref(false);
  const l2HintText = ref<null | string>(null);
  const loading = ref(true); // 初始 true：创建即加载
  const level = ref<ApprovalLevel | null>(null);
  const source = ref<null | string>(null);
  const saving = ref(false);
  const error = ref<null | string>(null);

  const load = async () => {
    const name = toValue(workerName);
    if (!name) return;
    try {
      const res = await atFetch(
        `/api/agentteams/workers/${encodeURIComponent(name)}/approval`,
        { cache: 'no-store' },
      );
      if (res.status === 404) {
        off.value = true;
        l2Hint.value = false;
        l2HintText.value = null;
        level.value = null;
        source.value = null;
        return;
      }
      if (res.status === 403) {
        const data403 = (await res.json().catch(() => ({}))) as ApprovalGetResp;
        off.value = false;
        l2Hint.value = true;
        l2HintText.value = data403.l2_hint ?? data403.error ?? null;
        level.value = null;
        source.value = null;
        return;
      }
      if (!res.ok) {
        off.value = false;
        l2Hint.value = false;
        l2HintText.value = null;
        level.value = null;
        error.value = `加载失败（${res.status}）`;
        return;
      }
      const data = (await res.json()) as ApprovalGetResp;
      off.value = false;
      l2Hint.value = false;
      l2HintText.value = null;
      level.value = parseLevel(data.approval_level);
      source.value = data.source ?? null;
    } catch {
      off.value = false;
      l2Hint.value = false;
      l2HintText.value = null;
      level.value = null;
      error.value = '加载工具执行安全级别失败';
    } finally {
      loading.value = false;
    }
  };

  watch(
    () => toValue(workerName),
    (name) => {
      if (!name) return;
      off.value = false;
      l2Hint.value = false;
      l2HintText.value = null;
      level.value = null;
      source.value = null;
      error.value = null;
      loading.value = true;
      void load();
    },
    { immediate: true },
  );

  const setLevel = async (next: ApprovalLevel): Promise<boolean> => {
    const name = toValue(workerName);
    if (!name) return false;
    saving.value = true;
    error.value = null;
    try {
      const res = await atFetch(
        `/api/agentteams/workers/${encodeURIComponent(name)}/approval`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ approval_level: next }),
        },
      );
      if (!res.ok) {
        let detail = `设置失败（${res.status}）`;
        try {
          const d = (await res.clone().json()) as {
            detail?: string;
            error?: string;
          };
          if (d.error) detail = d.error;
          else if (d.detail) detail = d.detail;
        } catch {
          /* ignore */
        }
        error.value = detail;
        return false;
      }
      const data = (await res.json()) as ApprovalPutResp;
      const applied = parseLevel(data.level ?? next);
      const verified = data.verified ? parseLevel(data.verified) : null;
      level.value = verified ?? applied;
      source.value = data.source ?? null;
      off.value = false;
      // verified=null（写成功但回读未确认）→ 延迟重读一次（插件同语义）。
      if (verified === null) {
        setTimeout(() => void load(), 800);
      }
      return true;
    } catch {
      error.value = '设置工具执行安全级别失败';
      return false;
    } finally {
      saving.value = false;
    }
  };

  const reload = () => {
    loading.value = true;
    void load();
  };

  return {
    off,
    l2Hint,
    l2HintText,
    loading,
    level,
    source,
    saving,
    error,
    setLevel,
    reload,
  };
}
