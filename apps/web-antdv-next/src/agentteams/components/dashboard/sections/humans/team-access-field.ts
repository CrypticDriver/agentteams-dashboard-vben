/**
 * Human「可访问团队」的候选来源（对齐工作台插件 ChipPicker：候选来自
 * Team CRD 列表，chips 呈现已选，只能从候选里添加）。
 *
 * isError / isLoading 必须传进来：团队列表读不到时不能假装"没有团队"
 * （那会把已有值当悬空引用、或让用户以为团队被删了）。
 */
export interface TeamCandidateSource {
  /** useTeams() 的团队名；加载失败时可能是上一次成功的数据（保留不动）。 */
  names: string[];
  isLoading?: boolean;
  isError?: boolean;
  /** 失败原因（403/404/网络，可选，仅用于可见说明）。 */
  errorMessage?: string;
  onRetry?: () => void;
}

export function uniqueTeamNames(values: readonly string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}
