import { ApiError } from '@/lib/api-error';

/**
 * `ChatSection.vue` 的类型、常量与纯函数（原版都在 ChatSection.tsx 里；
 * SFC 不能具名导出，按转写约定放同名 `.ts`）。
 */
export type ChatSectionView = 'all' | 'assistants' | 'teams';

export const NARROW_MQ = '(max-width: 767px)';

export function projectionHint(label: string, err: unknown): string {
  const status = err instanceof ApiError ? err.status : undefined;
  if (status === 403 || status === 401) {
    return `${label} 投影失败（${status}）：当前账号无权查看，相关房间不会出现在侧栏。请用管理员身份重登。`;
  }
  if (status === 502) {
    return `${label} 投影失败（502）：Controller 不可达，相关房间暂未加载。`;
  }
  const detail = err instanceof Error ? err.message : '未知错误';
  return `${label} 投影失败：${detail}`;
}
