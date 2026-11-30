import {
  cleanup,
  mountBody,
  queryAll,
} from '@/components/ui/_shared/test-helpers';
import { useHitlInboxStore } from '@/lib/hitl-inbox';
import { useTaskStore } from '@/lib/task-store';
import { afterEach, describe, expect, it } from 'vitest';

import AgentActivityTrack from './agent-activity-track.vue';

afterEach(() => {
  cleanup();
  useTaskStore.getState().clearTasks();
  useHitlInboxStore.getState().clearConfirmations();
});

function byText(match: RegExp | string): HTMLElement[] {
  return queryAll('*').filter((el) => {
    if (el.children.length > 0) return false;
    const text = el.textContent?.trim() ?? '';
    return typeof match === 'string' ? text === match : match.test(text);
  });
}

describe('AgentActivityTrack', () => {
  it('renders nothing when the room has no task or HITL item', () => {
    const wrapper = mountBody(AgentActivityTrack, { roomId: '!room:test' });
    const container = wrapper.element.parentElement;
    expect(container?.children).toHaveLength(0);
    expect(container?.textContent).toBe('');
  });

  it('shows the active task title and step progress', () => {
    useTaskStore.getState().upsertTask({
      runId: 'run-1',
      title: '巡检日志',
      status: 'running',
      roomId: '!room:test',
      senderMatrixUserId: '@mgr:test',
      subagents: [],
      steps: [
        { title: 'a', status: 'done' },
        { title: 'b', status: 'running' },
      ],
    });
    mountBody(AgentActivityTrack, { roomId: '!room:test' });
    expect(byText('巡检日志 · 1/2')).toHaveLength(1);
    expect(byText('running')).toHaveLength(1);
  });

  it('prefers a pending HITL confirmation over the task', () => {
    useTaskStore.getState().upsertTask({
      runId: 'run-1',
      title: '巡检日志',
      status: 'running',
      roomId: '!room:test',
      senderMatrixUserId: '@mgr:test',
      subagents: [],
      steps: [],
    });
    useHitlInboxStore.getState().upsertConfirmation({
      id: 'c1',
      roomId: '!room:test',
      eventId: '$e1',
      sender: '@agent:test',
      toolName: 'shell',
      triggeredBy: 'worker-a',
      approveReply: '/approve',
      rejectReply: '拒绝',
      timestamp: Date.now(),
    });
    mountBody(AgentActivityTrack, { roomId: '!room:test' });
    expect(byText(/待确认 shell/)).toHaveLength(1);
    expect(byText('HITL')).toHaveLength(1);
    expect(byText('巡检日志')).toHaveLength(0);
  });
});
