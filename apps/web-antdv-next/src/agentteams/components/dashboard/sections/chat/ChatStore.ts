import type { InjectionKey, Ref } from 'vue';

import { defineComponent, inject, provide, ref } from 'vue';

/**
 * 原版是 React context（`ChatProvider` + `useChatStore`）；这里用 provide/inject
 * 复现，导出名不变。三个状态字段是只读 ref（原版是每次渲染的快照值），setter 是
 * 稳定的普通函数。
 */
export interface ChatStore {
  currentRoomId: Readonly<Ref<string>>;
  setCurrentRoomId: (_roomId: string) => void;
  autoScroll: Readonly<Ref<boolean>>;
  setAutoScroll: (_auto: boolean) => void;
  newMessagesCount: Readonly<Ref<number>>;
  incrementNewMessages: () => void;
  clearNewMessages: () => void;
}

const CHAT_STORE_KEY: InjectionKey<ChatStore> = Symbol('chat-store');

/**
 * 在当前组件上直接 provide 一份聊天 store（等价于把子树包进 `ChatProvider`）。
 * ChatSection 的根必须是单个元素（宿主套了 `<Transition mode="out-in">`），
 * 不能再拿只渲染插槽的 provider 组件当根，所以走这个入口。
 */
export function provideChatStore(): ChatStore {
  const currentRoomId = ref('');
  const autoScroll = ref(true);
  const newMessagesCount = ref(0);

  const store: ChatStore = {
    currentRoomId,
    setCurrentRoomId: (roomId) => {
      currentRoomId.value = roomId;
    },
    autoScroll,
    setAutoScroll: (auto) => {
      autoScroll.value = auto;
    },
    newMessagesCount,
    incrementNewMessages: () => {
      newMessagesCount.value += 1;
    },
    clearNewMessages: () => {
      newMessagesCount.value = 0;
    },
  };
  provide(CHAT_STORE_KEY, store);
  return store;
}

export const ChatProvider = defineComponent({
  name: 'ChatProvider',
  setup(_props, { slots }) {
    provideChatStore();
    return () => slots.default?.();
  },
});

export function useChatStore(): ChatStore {
  const context = inject(CHAT_STORE_KEY, null);
  if (!context) {
    throw new Error('useChatStore must be used within ChatProvider');
  }
  return context;
}
