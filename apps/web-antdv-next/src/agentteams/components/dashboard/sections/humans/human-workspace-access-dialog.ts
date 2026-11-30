import type { AccessIssue, AccessMode } from '@/lib/workspace-access';

import { MAX_PATHS_PER_RULE, MAX_RULES_PER_LIST } from '@/lib/workspace-access';

export const GRANT_MODES: AccessMode[] = ['read', 'readwrite'];
export const RESTRICTION_MODES: AccessMode[] = ['none', 'read'];

export function modeLabel(mode: AccessMode): string {
  if (mode === 'read') return '只读';
  if (mode === 'readwrite') return '读写';
  return '无权限';
}

export function issueText(issue: AccessIssue): string {
  switch (issue.kind) {
    case 'bad_mode': {
      return `模式越界：${issue.detail ?? ''}（此列表允许 ${issue.list === 'grants' ? 'read / readwrite' : 'none / read'}）`;
    }
    case 'bad_path': {
      return `路径非法：${issue.detail ?? ''}`;
    }
    case 'dup_team': {
      return '同一团队在列表中重复';
    }
    case 'empty_team': {
      return '团队不可为空';
    }
    case 'no_paths': {
      return '至少需要一条路径';
    }
    case 'too_many_paths': {
      return `每规则至多 ${MAX_PATHS_PER_RULE} 条路径（当前 ${issue.detail ?? ''}）`;
    }
    case 'too_many_rules': {
      return `每列表至多 ${MAX_RULES_PER_LIST} 条规则（当前 ${issue.detail ?? ''}）`;
    }
    case 'unknown_team': {
      return `团队不存在：${issue.detail ?? ''}`;
    }
  }
}

/** validateAccessPath 的原因码 → 行内提示（与保存门的校验同一来源）。 */
export function pathProblemText(reason: string): string {
  switch (reason) {
    case 'absolute': {
      return '不能用绝对路径';
    }
    case 'backslash': {
      return '不能包含反斜杠';
    }
    case 'control': {
      return '不能包含控制字符';
    }
    case 'dot_segment': {
      return '路径中不能出现 . 或 ..';
    }
    case 'empty_segment': {
      return '路径中不能有空段';
    }
    case 'not_files': {
      return '路径必须在 files/ 下（例如 files/docs/**）';
    }
    case 'reserved': {
      return '顶层保留目录（.trash/.sync/.control）不可授权';
    }
    case 'trailing_slash': {
      return '结尾不能带 /';
    }
    default: {
      return '路径非法';
    }
  }
}
