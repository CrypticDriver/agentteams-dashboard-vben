/**
 * Split out of `hooks/use-worker-approval.ts`: the approval level constants.
 * The hook re-exports them.
 */
export const APPROVAL_LEVELS = ['STRICT', 'SMART', 'AUTO', 'OFF'] as const;
export type ApprovalLevel = (typeof APPROVAL_LEVELS)[number];

export const APPROVAL_LEVEL_LABELS: Record<ApprovalLevel, string> = {
  STRICT: '严格',
  SMART: '智能',
  AUTO: '自动',
  OFF: '关闭',
};
