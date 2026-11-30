export type ManagerDocKind = 'agents' | 'soul';

export const MANAGER_DOC_META: Record<
  ManagerDocKind,
  { file: string; hint: string }
> = {
  soul: { file: 'SOUL.md', hint: '人格 / 身份定义（Manager 的自我描述）' },
  agents: { file: 'AGENTS.md', hint: '操作规则 / 纪律（Manager 的工作约束）' },
};
