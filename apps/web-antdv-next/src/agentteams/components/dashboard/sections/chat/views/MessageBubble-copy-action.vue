<script setup lang="ts">
import type { DisplayMessage } from '@/hooks/use-matrix';

import type { MessageCopyHandler } from './MessageBubble';

import { computed, onBeforeUnmount, ref } from 'vue';

import { Check, Copy } from '@lucide/vue';

import ActionButton from './MessageBubble-action-button.vue';

/**
 * 消息操作行上的复制按钮（方案 v3 B-4）。
 *
 * 复制这种操作「点了就该有回执」：原来只调一次 onCopy，不告诉用户成没成，
 * 而内网 http 部署下 navigator.clipboard 直接不存在，点了其实是没复制上的。
 * 这里等调用结果：成功 1.6 秒内把图标换成对勾，失败就明说失败（写入已经过了
 * `@/lib/use-copy-to-clipboard` 的 execCommand 兜底，两条路都不通才报失败），
 * 让用户改用手动选中复制。
 *
 * 不叫 CopyButton 是因为 `@/components/dashboard/copy-button` 已有一个通用
 * 复制按钮：那个是 Button 壳、只负责写一段文本；消息操作行要贴齐同排的
 * ActionButton 小图标样式，还要能报失败，所以只共用它底下的写入路径。
 *
 * `onCopy` 要 await 并用返回值，所以保留为函数 prop。
 */
const props = defineProps<{
  message: DisplayMessage;
  onCopy: MessageCopyHandler;
}>();

const state = ref<'copied' | 'failed' | 'idle'>('idle');
let timer: null | ReturnType<typeof setTimeout> = null;

onBeforeUnmount(() => {
  if (timer) clearTimeout(timer);
});

const label = computed(() => {
  if (state.value === 'copied') return '已复制到剪贴板';
  if (state.value === 'failed') return '复制失败，请手动选中文字复制';
  return '复制';
});

async function handleClick() {
  const result = await props.onCopy(props.message);
  // 调用方没返回值（旧的 void 型调用点）时不猜失败，按已复制处理。
  state.value = result === false ? 'failed' : 'copied';
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    state.value = 'idle';
  }, 1600);
}
</script>

<template>
  <ActionButton
    :title="label"
    :tone="state === 'failed' ? 'text-status-failed' : undefined"
    @click="handleClick"
  >
    <Check
      v-if="state === 'copied'"
      class="w-3 h-3 text-status-done"
      aria-hidden="true"
    />
    <Copy v-else class="w-3 h-3" aria-hidden="true" />
  </ActionButton>
</template>
