import type {
  RuntimeConfirmationBlock,
  RuntimeConfirmationOption,
  RuntimeConfirmationQuestion,
} from '@/lib/a2ui/protocol';

export interface AnswerState {
  /** 每个问题的选中选项 id（单选一值，多选数组）。 */
  selections: Record<number, string[]>;
  /** 自由输入（与选项互斥）。 */
  freeText: Record<number, string>;
}

/** 块 payload → 问题列表（单问题形态包装为单元素数组）。 */
export function questionsFromPayload(
  payload: RuntimeConfirmationBlock['payload'],
): RuntimeConfirmationQuestion[] {
  if (payload.questions && payload.questions.length > 0)
    return payload.questions;
  return [
    {
      question: payload.question ?? payload.tool_name,
      options: payload.options,
      multi_select: payload.multi_select,
    },
  ];
}

/** 初始答案：推荐项（每题至多一个）默认选中（PRD F2.1）。 */
export function initialAnswers(
  questions: RuntimeConfirmationQuestion[],
): AnswerState {
  const selections: Record<number, string[]> = {};
  questions.forEach((q, i) => {
    const recommended = q.options?.find((o) => o.recommended);
    if (recommended) selections[i] = [recommended.id];
  });
  return { selections, freeText: {} };
}

export function effectiveExpiry(
  expiresAt: number | undefined,
): number | undefined {
  if (typeof expiresAt === 'number' && expiresAt > 0) return expiresAt;
  return undefined;
}

/** 把答案集合压成一条自然语言消息（降级回写形态，PRD F2.1 降级路径）。 */
export function composeAnswerText(
  questions: RuntimeConfirmationQuestion[],
  answers: AnswerState,
): string {
  const lines = questions.map((q, i) => {
    const picked = (answers.selections[i] ?? [])
      .map((id) => q.options?.find((o) => o.id === id)?.label ?? id)
      .join('、');
    const free = (answers.freeText[i] ?? '').trim();
    const answer = picked || free || '（未作答）';
    return `A${i + 1}：${answer}`;
  });
  return `【干预答复】\n${lines.join('\n')}`;
}

/** 序号快捷键目标：推荐项置顶后的展示顺序（1-9 指向展示序）。 */
export function orderedOptions(
  question: RuntimeConfirmationQuestion,
): RuntimeConfirmationOption[] {
  const options = question.options ?? [];
  return [...options].toSorted(
    (a, b) => Number(b.recommended ?? false) - Number(a.recommended ?? false),
  );
}
