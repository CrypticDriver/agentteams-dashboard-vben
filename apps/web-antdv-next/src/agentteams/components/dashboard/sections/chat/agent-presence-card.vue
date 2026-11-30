<script setup lang="ts">
import type { AgentPresenceCardProps } from './agent-presence-card';

import { onBeforeUnmount, ref } from 'vue';

import { Popover, PopoverAnchor } from '@/components/ui/popover';

import { HOVER_CLOSE_GRACE_MS } from './agent-presence-card';
import AgentPresenceCardContent from './agent-presence-card-content.vue';

/**
 * 外层只决定「挂不挂」，不碰任何订阅：人类发送者直接原样输出默认插槽，
 * 于是 MessageBubble 挂载这张卡不带 vue-query 依赖（没装 VueQueryPlugin
 * 的旧测试页不会被拖下水）。
 *
 * 交互外壳：只管开合，不订阅任何数据。
 *
 * 卡片内容（`agent-presence-card-content.vue`）只在打开时才挂载，所以心跳查询、
 * 任务表和项目 overlay 这些订阅都发生在用户真的看了这一眼之后——常驻在每条
 * 消息的头像上不现实（一个房间几十条消息就是几十份订阅）。
 */
defineProps<AgentPresenceCardProps>();

const open = ref(false);
// 打开来源：键盘打开才把焦点送进卡片，hover 打开时抢焦点会很吵。
const openedBy = ref<'keyboard' | 'pointer'>('pointer');
let closeTimer: null | ReturnType<typeof setTimeout> = null;
const contentRef = ref<InstanceType<typeof AgentPresenceCardContent> | null>(
  null,
);

function cancelClose() {
  if (closeTimer !== null) {
    clearTimeout(closeTimer);
    closeTimer = null;
  }
}

function scheduleClose() {
  cancelClose();
  closeTimer = setTimeout(() => {
    open.value = false;
  }, HOVER_CLOSE_GRACE_MS);
}

function closeNow() {
  cancelClose();
  open.value = false;
}

function openBy(source: 'keyboard' | 'pointer') {
  cancelClose();
  openedBy.value = source;
  open.value = true;
}

// 外壳可能在计时器还挂着时被卸载（切房间、消息被 m.replace 重排）。
onBeforeUnmount(cancelClose);

function onOpenChange(next: boolean) {
  if (next) {
    cancelClose();
    open.value = true;
    return;
  }
  closeNow();
}

function onAnchorBlur(event: FocusEvent) {
  // 键盘打开后焦点交给卡片里的链接，头像的 blur 不算「离开」。
  const next = event.relatedTarget as Node | null;
  if (next && contentRef.value?.el?.contains(next)) return;
  scheduleClose();
}
</script>

<template>
  <slot v-if="!workerName"></slot>
  <Popover v-else :open="open" @update:open="onOpenChange">
    <PopoverAnchor>
      <!-- 触屏/鼠标点头像仍是原来那一下（打开该 Worker 的只读会话）：
           卡片跟着叠在上面只会挡住面板，所以点下去就把卡关掉。 -->
      <div
        @mouseenter="openBy('pointer')"
        @mouseleave="scheduleClose"
        @focusin="openBy('keyboard')"
        @focusout="onAnchorBlur"
        @click="closeNow"
      >
        <slot></slot>
      </div>
    </PopoverAnchor>
    <AgentPresenceCardContent
      v-if="open"
      ref="contentRef"
      :sender="sender"
      :worker-name="workerName"
      :sender-label="senderLabel"
      :sender-status="senderStatus"
      :auto-focus-link="openedBy === 'keyboard'"
      @arrive="cancelClose"
      @depart="scheduleClose"
      @close="closeNow"
    />
  </Popover>
</template>
