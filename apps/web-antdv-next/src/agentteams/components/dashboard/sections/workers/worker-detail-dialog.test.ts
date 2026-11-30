import type { WorkerResponse } from '@/lib/agentteams-api';

import {
  cleanup,
  mountHost,
  queryAll,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { afterEach, describe, expect, it, vi } from 'vitest';

import WorkerDetailDialog from './worker-detail-dialog.vue';

vi.mock('@/hooks/use-agent-health', async () => {
  const { shallowRef } = await import('vue');
  return { useAgentHealth: () => shallowRef(null) };
});

const worker = {
  name: 'w1',
  state: 'Running',
  phase: 'Running',
  runtime: 'qwenpaw',
  model: 'gpt-5',
  image: 'img:latest',
  team: 'team-alpha',
  role: 'worker',
  agents: '',
  matrixUserID: '@w1:server',
  roomID: '!room:server',
  containerManaged: true,
  containerState: 'running',
  message: '',
  skills: [],
} as unknown as WorkerResponse;

async function renderDialog(target: WorkerResponse) {
  mountHost({
    components: { WorkerDetailDialog },
    setup: () => ({ worker: target }),
    template: `<WorkerDetailDialog :worker="worker" />`,
  });
  await settle();
}

/** 等价于 testing-library 的 getAllByText：按元素自身的文本节点匹配。 */
function textElements(text: string): HTMLElement[] {
  return queryAll('*').filter(
    (el) =>
      [...el.childNodes]
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent)
        .join('')
        .trim() === text,
  );
}

describe('WorkerDetailDialog（只读详情）', () => {
  afterEach(cleanup);

  it('renders the read-only fields', async () => {
    await renderDialog(worker);
    expect(textElements('Worker 详情 - w1')).toHaveLength(1);
    expect(textElements('容器状态')).toHaveLength(1);
    expect(textElements('running')).toHaveLength(1);
    expect(textElements('team-alpha')).toHaveLength(1);
  });

  it('does not render any configuration panels', async () => {
    await renderDialog(worker);
    expect(textElements('上传技能包')).toHaveLength(0);
    expect(textElements('工具执行安全')).toHaveLength(0);
    expect(textElements('运行时配置生效状态')).toHaveLength(0);
    expect(textElements('已分发技能（磁盘文件）')).toHaveLength(0);
  });

  it('keeps activity and diagnostic information available in details', async () => {
    await renderDialog({
      ...worker,
      lastTaskSummary: '处理工单 #4821',
      message: 'Skill assignment warning: missing skill',
      stateStartedAt: new Date(Date.now() - 12 * 60_000).toISOString(),
      lastActivityAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    });
    expect(textElements('处理工单 #4821')).toHaveLength(1);
    expect(
      textElements('Skill assignment warning: missing skill'),
    ).toHaveLength(1);
    expect(textElements('12 分钟')).toHaveLength(1);
    expect(textElements('5 分钟前')).toHaveLength(1);
    expect(textElements('工具调用（24 小时）')).toHaveLength(1);
    expect(textElements('运行时说明')).toHaveLength(1);
  });
});
