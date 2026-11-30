import {
  cleanup,
  mountHost,
  query,
  settle,
} from '@/components/ui/_shared/test-helpers';
import { useRoomMetaStore, useTypingStore } from '@/hooks/use-matrix';
import { afterEach, describe, expect, it } from 'vitest';

import WorkerSessionName from './worker-session-name.vue';

const ROOM = '!room:hs';
const MXID = '@w1:hs';
const WORKER = { name: 'w1', matrixUserID: MXID, roomID: ROOM };

interface SessionWorker {
  matrixUserID?: string;
  name: string;
  phase?: string;
  roomID?: string;
}

async function render(worker: SessionWorker) {
  mountHost({
    components: { WorkerSessionName },
    setup: () => ({ worker }),
    template: `<WorkerSessionName :worker="worker" />`,
  });
  await settle();
}

const byLabel = (label: string) => query(`[aria-label="${label}"]`);

describe('WorkerSessionName (A17 store wiring)', () => {
  afterEach(() => {
    cleanup();
    useTypingStore.getState().setTypingUsers(ROOM, []);
    useRoomMetaStore.setState({ meta: {} });
  });

  it('no data → idle (无任务)', async () => {
    await render(WORKER);
    expect(byLabel('无任务')).toBeTruthy();
  });

  it('worker typing in its room → running (运行中)', async () => {
    useTypingStore
      .getState()
      .setTypingUsers(ROOM, [{ userId: MXID, displayName: 'w1' }]);
    await render(WORKER);
    expect(byLabel('运行中')).toBeTruthy();
  });

  it('fresh last message, nobody typing → done (运行完成)', async () => {
    useRoomMetaStore
      .getState()
      .setRoomMeta(ROOM, { lastMessageTs: Date.now() });
    await render(WORKER);
    expect(byLabel('运行完成')).toBeTruthy();
  });

  it('worker without a Matrix identity → name only, no dot', async () => {
    await render({ name: 'plain', roomID: ROOM });
    expect(byLabel('无任务')).toBeNull();
    expect(byLabel('运行中')).toBeNull();
    expect(document.body.textContent).toContain('plain');
    expect(
      [...document.querySelectorAll('span')].some(
        (el) => el.textContent?.trim() === 'plain',
      ),
    ).toBe(true);
  });

  it('Stopped phase forces idle even while typing', async () => {
    useTypingStore
      .getState()
      .setTypingUsers(ROOM, [{ userId: MXID, displayName: 'w1' }]);
    await render({ ...WORKER, phase: 'Stopped' });
    expect(byLabel('无任务')).toBeTruthy();
  });

  it('Running phase keeps typing → running', async () => {
    useTypingStore
      .getState()
      .setTypingUsers(ROOM, [{ userId: MXID, displayName: 'w1' }]);
    await render({ ...WORKER, phase: 'Running' });
    expect(byLabel('运行中')).toBeTruthy();
  });
});
