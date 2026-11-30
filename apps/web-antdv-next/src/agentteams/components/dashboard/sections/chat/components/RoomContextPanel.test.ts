import type { DisplayMessage } from '@/hooks/use-matrix';

import type { VueWrapper } from '@vue/test-utils';

import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';

import { afterEach, describe, expect, it, vi } from 'vitest';

import RoomContextPanel from './RoomContextPanel.vue';

/**
 * 原版没有 RoomContextPanel / WorkersFilesSidebar 的测试文件；这些是转写时补的用例
 * （不计入"源测试迁移"条数）。话题面板、任务面板与 C4d-1 的文件浏览器都是替身。
 */
const mocks = vi.hoisted(() => ({
  browsers: [] as Record<string, unknown>[],
  threads: [] as Record<string, unknown>[],
}));

vi.mock('../structures/ThreadPanel.vue', async () => {
  const vue = await import('vue');
  return {
    default: vue.defineComponent({
      name: 'ThreadPanelStub',
      props: {
        roomId: { type: String, required: true },
        rootMessage: { type: Object, required: true },
        memberMap: { type: Object, default: undefined },
        workerMatrixUserIds: { type: Array, default: undefined },
      },
      setup(props) {
        return () => {
          mocks.threads.push({ ...props });
          return vue.h('div', { 'data-testid': 'thread-panel' });
        };
      },
    }),
  };
});

vi.mock('./RoomTasksPanel.vue', async () => {
  const vue = await import('vue');
  return {
    default: vue.defineComponent({
      name: 'RoomTasksPanelStub',
      props: { roomId: { type: String, required: true } },
      setup(props) {
        return () =>
          vue.h('div', { 'data-testid': 'tasks-panel' }, props.roomId);
      },
    }),
  };
});

vi.mock('../views/worker-files-panel.vue', async () => {
  const vue = await import('vue');
  return {
    default: vue.defineComponent({
      name: 'FilesBrowserPanelStub',
      props: {
        kind: { type: String, required: true },
        ownerName: { type: String, required: true },
      },
      setup(props) {
        return () => {
          mocks.browsers.push({ ...props });
          return vue.h('div', { 'data-testid': 'files-browser' });
        };
      },
    }),
  };
});

function message(
  id: string,
  extra: Partial<DisplayMessage> = {},
): DisplayMessage {
  return {
    id,
    sender: '@user:example.com',
    senderShort: 'user',
    content: id,
    timestamp: 0,
    type: 'm.text',
    isMe: false,
    ...extra,
  };
}

const wrappers: VueWrapper[] = [];

function renderPanel(props: Record<string, unknown> = {}): VueWrapper {
  const wrapper = mount(RoomContextPanel, {
    attachTo: document.body,
    props: {
      roomId: '!room:example.com',
      activeTab: 'tasks',
      roomMembers: [],
      senderStatusMap: {},
      workerOptions: [],
      effectiveSelectedWorker: null,
      selectedIsTeamShared: false,
      activeThread: null,
      threadRoots: [],
      ...props,
    },
  });
  wrappers.push(wrapper);
  return wrapper;
}

function button(label: string): HTMLElement {
  const el = document.querySelector<HTMLElement>(
    `button[aria-label="${label}"]`,
  );
  if (!el) throw new Error(`找不到按钮 ${label}`);
  return el;
}

function has(testId: string): boolean {
  return document.querySelector(`[data-testid="${testId}"]`) !== null;
}

afterEach(() => {
  while (wrappers.length > 0) wrappers.pop()?.unmount();
  document.body.innerHTML = '';
  mocks.browsers = [];
  mocks.threads = [];
});

describe('RoomContextPanel（转写补充用例）', () => {
  it('tab 条带成员 / 话题计数，切换与关闭各发事件；showMembers=false 时没有成员入口', async () => {
    const wrapper = renderPanel({
      roomMembers: [
        { userId: '@a:example.com', displayName: 'A' },
        { userId: '@b:example.com', displayName: 'B' },
      ],
      threadRoots: [message('$t1', { replyCount: 3 })],
    });
    expect(has('tasks-panel')).toBe(true);
    expect(button('任务').getAttribute('aria-pressed')).toBe('true');

    button('成员 2').click();
    button('话题 1').click();
    expect(wrapper.emitted('tabChange')).toEqual([['members'], ['thread']]);
    button('关闭上下文面板').click();
    expect(wrapper.emitted('close')).toHaveLength(1);

    await wrapper.setProps({ activeTab: 'members' });
    expect(has('tasks-panel')).toBe(false);
    expect(document.body.textContent).toContain('成员 (2)');

    await wrapper.setProps({ showMembers: false });
    expect(document.querySelector('button[aria-label^="成员"]')).toBeNull();
  });

  it('话题 tab：没有选中话题时列出根消息（点开发 openThread），选中后换成话题面板', async () => {
    const rootMessage = message('$t1', {
      sender: '@alice:example.com',
      senderShort: 'alice',
      content: '部署方案讨论',
      replyCount: 3,
    });
    const wrapper = renderPanel({ activeTab: 'thread' });
    expect(document.body.textContent).toContain('本空间暂无回复话题');

    await wrapper.setProps({
      threadRoots: [rootMessage],
      memberMap: { '@alice:example.com': 'Alice' },
    });
    expect(document.body.textContent).toContain('Alice');
    expect(document.body.textContent).toContain('3 条回复');
    [...document.querySelectorAll<HTMLElement>('button')]
      .find((el) => el.textContent?.includes('部署方案讨论'))
      ?.click();
    expect(wrapper.emitted('openThread')).toEqual([[rootMessage]]);

    await wrapper.setProps({
      activeThread: rootMessage,
      workerMatrixUserIds: ['@dev:agentteams.io'],
    });
    expect(has('thread-panel')).toBe(true);
    expect(mocks.threads.at(-1)).toMatchObject({
      roomId: '!room:example.com',
      rootMessage,
      memberMap: { '@alice:example.com': 'Alice' },
      workerMatrixUserIds: ['@dev:agentteams.io'],
    });
  });

  it('文件 tab：空态文案分三种；选中 Worker / 团队共享空间时给文件浏览器对应的 kind 与 ownerName', async () => {
    const team = { name: 'design', teamName: '设计团队' };
    const wrapper = renderPanel({ activeTab: 'files' });
    expect(document.body.textContent).toContain('工作目录');
    expect(document.body.textContent).toContain(
      '当前房间没有 AgentTeams Worker 成员',
    );
    expect(document.body.textContent).toContain('暂无可用的 Worker');

    await wrapper.setProps({ team });
    expect(document.body.textContent).toContain('团队暂无已注册的 Worker');
    expect(document.body.textContent).toContain(
      '当前任务文件存放在「设计团队 的团队共享空间」(teams/design/shared/)',
    );

    await wrapper.setProps({
      workerOptions: [
        { userId: '@dev:agentteams.io', workerName: 'dev', label: 'dev' },
      ],
    });
    expect(document.body.textContent).toContain('选择一个目标查看文件');
    expect(has('files-browser')).toBe(false);

    await wrapper.setProps({ effectiveSelectedWorker: 'dev' });
    expect(mocks.browsers.at(-1)).toEqual({ kind: 'worker', ownerName: 'dev' });

    await wrapper.setProps({
      effectiveSelectedWorker: '__team_shared__',
      selectedIsTeamShared: true,
    });
    await nextTick();
    expect(mocks.browsers.at(-1)).toEqual({
      kind: 'team',
      ownerName: 'design',
    });
  });
});
