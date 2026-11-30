import type { ManagerLogErrorKind } from '@/lib/manager-logs';

import { agentteamsApi } from '@/lib/agentteams-api';
import { shortErrorMessage } from '@/lib/api-error';
import {
  classifyManagerLogError,
  formatManagerLogLines,
} from '@/lib/manager-logs';

export type ManagerLogState =
  | { kind: 'error'; message: string }
  | { kind: 'forbidden' }
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'missing' }
  | { kind: 'ok'; lines: string[] };

/** 拉容器日志（永不 reject；失败即状态）。 */
export async function loadManagerLogs(
  managerName: string,
): Promise<ManagerLogState> {
  try {
    const lines = formatManagerLogLines(
      await agentteamsApi.getManagerLogs(managerName),
    );
    return { kind: 'ok', lines };
  } catch (error) {
    const kind: ManagerLogErrorKind = classifyManagerLogError(error);
    if (kind === 'missing') return { kind: 'missing' };
    if (kind === 'forbidden') return { kind: 'forbidden' };
    return { kind: 'error', message: shortErrorMessage(error) };
  }
}
