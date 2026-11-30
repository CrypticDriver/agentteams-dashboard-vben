<script setup lang="ts">
import { computed } from 'vue';

import { CHAT_COLUMN_CLASS } from './layout';

interface TypingUser {
  userId: string;
  displayName: string;
}

const props = defineProps<{ users: TypingUser[] }>();

const parts = computed(() => {
  const names = props.users.map((u) => u.displayName);
  let nameText = '';
  let statusText = '正在输入';
  if (names.length === 1) {
    nameText = names[0] ?? '';
  } else if (names.length === 2) {
    nameText = `${names[0]} 和 ${names[1]}`;
  } else if (names.length > 2) {
    nameText = names[0] ?? '';
    statusText = `等 ${names.length} 人正在输入`;
  }
  return { nameText, statusText, text: `${nameText} ${statusText}` };
});
</script>

<template>
  <div
    data-chat-typing
    role="status"
    aria-live="polite"
    aria-atomic="true"
    class="h-6 shrink-0 px-3 sm:px-6"
  >
    <div
      :class="`mx-auto flex h-full w-full min-w-0 items-center px-4 ${CHAT_COLUMN_CLASS}`"
    >
      <Transition name="chat-typing-fade">
        <div
          v-if="props.users.length > 0"
          class="flex min-w-0 items-center gap-2 text-sm text-muted-foreground"
        >
          <span class="flex shrink-0 gap-0.5" aria-hidden="true">
            <span
              class="chat-typing-dot w-1.5 h-1.5 rounded-full bg-muted-foreground/50"
              style="animation-delay: 0s"
            ></span>
            <span
              class="chat-typing-dot w-1.5 h-1.5 rounded-full bg-muted-foreground/50"
              style="animation-delay: 0.2s"
            ></span>
            <span
              class="chat-typing-dot w-1.5 h-1.5 rounded-full bg-muted-foreground/50"
              style="animation-delay: 0.4s"
            ></span>
          </span>
          <!-- 这一段不交给格式化：自动折行会把紧贴的标签拆开，与 vue/html-closing-bracket-newline 互相改写。 -->
          <!-- prettier-ignore -->
          <span class="flex min-w-0 items-center gap-1" :title="parts.text">
            <span data-chat-typing-name class="truncate">{{ parts.nameText }}</span>{{ ' ' }}<span class="shrink-0 whitespace-nowrap">{{ parts.statusText }}</span>
          </span>
        </div>
      </Transition>
    </div>
  </div>
</template>

<style scoped>
.chat-typing-fade-enter-active,
.chat-typing-fade-leave-active {
  transition: opacity 0.3s ease;
}

.chat-typing-fade-enter-from,
.chat-typing-fade-leave-to {
  opacity: 0;
}

.chat-typing-dot {
  opacity: 0.3;
  animation: chat-typing-dot-pulse 1.2s ease-in-out infinite;
}

@keyframes chat-typing-dot-pulse {
  0%,
  100% {
    opacity: 0.3;
  }

  50% {
    opacity: 1;
  }
}
</style>
