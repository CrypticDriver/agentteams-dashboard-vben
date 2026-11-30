import { mount } from '@vue/test-utils';

import { afterEach, describe, expect, it, vi } from 'vitest';

import ChatRoomSidebar from './sections/chat/chat-room-sidebar.vue';

describe('ChatRoomSidebar resize listener cleanup', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('removes window listeners when the sidebar unmounts mid-drag', () => {
    const added: Array<{ listener: EventListener; type: string }> = [];
    const removed: Array<{ listener: EventListener; type: string }> = [];
    vi.spyOn(window, 'addEventListener').mockImplementation(
      (type: string, listener: EventListenerOrEventListenerObject) => {
        added.push({ type, listener: listener as EventListener });
      },
    );
    vi.spyOn(window, 'removeEventListener').mockImplementation(
      (type: string, listener: EventListenerOrEventListenerObject) => {
        removed.push({ type, listener: listener as EventListener });
      },
    );

    const wrapper = mount(ChatRoomSidebar, {
      attachTo: document.body,
      props: {
        rooms: [],
        selectedRoomId: null,
        onSelectRoom: vi.fn(),
        isLoggedIn: false,
        userId: null,
        isLoading: false,
        onCollapse: vi.fn(),
      },
    });

    const separator = document.querySelector('[role="separator"]');
    expect(separator).not.toBeNull();
    separator?.dispatchEvent(
      new MouseEvent('pointerdown', {
        bubbles: true,
        cancelable: true,
        clientX: 240,
        button: 0,
      }),
    );
    const move = added.find((e) => e.type === 'pointermove');
    const up = added.find((e) => e.type === 'pointerup');
    expect(move).toBeTruthy();
    expect(up).toBeTruthy();

    wrapper.unmount();

    expect(
      removed.some(
        (e) => e.type === 'pointermove' && e.listener === move?.listener,
      ),
    ).toBe(true);
    expect(
      removed.some(
        (e) => e.type === 'pointerup' && e.listener === up?.listener,
      ),
    ).toBe(true);
  });
});
