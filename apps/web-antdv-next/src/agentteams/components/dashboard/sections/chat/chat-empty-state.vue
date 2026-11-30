<script setup lang="ts">
import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { useSectionStore } from '@/lib/section-store';
import { ArrowRight, Bot, LogIn, MessageSquare } from '@lucide/vue';

const props = withDefaults(
  defineProps<{
    isLoggedIn: boolean;
    view?: 'all' | 'assistants' | 'teams';
  }>(),
  { view: 'all' },
);

const emit = defineEmits<{ loginClick: [] }>();

const heading = computed(() => {
  if (props.view === 'teams') return '暂无已加入的团队';
  return props.view === 'assistants'
    ? '暂无可用的私聊助手'
    : '和你的 Agent，一起推进工作';
});

const description = computed(() => {
  if (props.view === 'assistants') {
    return '这里展示平台助手和你担任管理员的团队助手。普通成员可以到「我的团队」参与群聊。';
  }
  return props.view === 'teams'
    ? '加入团队后，可以在这里查看协作过程并与团队成员交流。'
    : '在左侧选择平台助手或团队助手，直接描述你的目标。也可以查看团队协作记录。';
});

function openMyTeams() {
  useSectionStore.getState().setActiveSection('my-teams');
}
</script>

<template>
  <div class="flex items-center justify-center h-full text-center p-8">
    <div class="max-w-md">
      <!-- Illustration -->
      <div class="relative w-24 h-24 mx-auto mb-6">
        <div
          class="absolute inset-0 bg-gradient-to-br from-emerald-500/20 to-primary/20 rounded-3xl rotate-6"
        ></div>
        <div
          class="absolute inset-0 bg-gradient-to-br from-primary/15 to-emerald-500/15 rounded-2xl flex items-center justify-center"
        >
          <Bot class="w-10 h-10 text-primary" aria-hidden="true" />
        </div>
        <div
          class="absolute -bottom-1 -right-1 w-8 h-8 bg-emerald-500 rounded-full flex items-center justify-center"
        >
          <MessageSquare class="w-4 h-4 text-emerald-50" aria-hidden="true" />
        </div>
      </div>

      <p class="text-xs uppercase tracking-[0.2em] text-primary/80 mb-2">
        Agent Workspace
      </p>
      <h3 class="font-semibold text-xl mb-2">{{ heading }}</h3>
      <p class="text-sm text-muted-foreground">
        {{ description
        }}{{ props.isLoggedIn ? '' : ' 连接账号后即可继续对话。' }}
      </p>
      <Button
        v-if="!props.isLoggedIn"
        variant="outline"
        class="mt-4"
        @click="emit('loginClick')"
      >
        <LogIn class="w-4 h-4 mr-2" aria-hidden="true" />
        连接对话
      </Button>
      <Button
        v-if="props.isLoggedIn && props.view === 'assistants'"
        variant="outline"
        class="mt-4"
        @click="openMyTeams"
      >
        查看我的团队
      </Button>
      <div
        v-if="props.isLoggedIn && props.view !== 'assistants'"
        class="mt-5 inline-flex items-center gap-1.5 text-xs text-muted-foreground"
      >
        选择左侧会话 <ArrowRight class="w-3.5 h-3.5" aria-hidden="true" />
      </div>
    </div>
  </div>
</template>
