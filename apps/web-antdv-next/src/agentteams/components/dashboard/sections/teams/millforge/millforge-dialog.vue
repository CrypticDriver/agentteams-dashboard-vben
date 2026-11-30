<script setup lang="ts">
// 团队详情抽屉「千锻」对话框——顶层四 tab：注入（源/模板/编译预览/注入面板）/
// 自定义团队 / 模块更新（三平面，团队面默认当前团队）/ 注入历史。
// mapping 默认按该团队现有成员（leaderName + workerNames）预填；注入成功
// 静默刷新抽屉数据。无新页面/路由。
//
// 对外接口（已定，后续容器页批次直接引用，不再变）：
//   props  open / team / workers / canInstall / modelAliases?
//   emits  update:open（即 v-model:open，对应原版 onOpenChange）、injected（对应原版 onInjected）

import type { TeamResponse, WorkerResponse } from '@/lib/agentteams-api';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

import MillforgeDialogBody from './millforge-dialog-body.vue';

const props = defineProps<{
  canInstall: boolean;
  /** 新建 Worker 行的模型候选（父级模型目录；空 = 纯自由输入）。 */
  modelAliases?: readonly string[];
  open: boolean;
  team: TeamResponse;
  workers: WorkerResponse[];
}>();

const emit = defineEmits<{
  injected: [];
  'update:open': [open: boolean];
}>();

function onOpenChange(open: boolean) {
  emit('update:open', open);
}
</script>

<template>
  <Dialog :open="props.open" @update:open="onOpenChange">
    <DialogContent
      data-testid="millforge-dialog"
      :class="
        cn(
          'flex flex-col gap-0 overflow-hidden p-0',
          'max-h-[80vh] w-full sm:w-[min(900px,calc(100vw-2rem))] sm:max-w-[min(900px,calc(100vw-2rem))]',
          'max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-screen max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0',
        )
      "
    >
      <DialogHeader class="border-b px-4 py-3 text-left">
        <DialogTitle class="truncate text-base">
          千锻 — {{ props.team.name }}
        </DialogTitle>
        <DialogDescription class="text-xs">
          注入 / 自定义团队 / 模块更新 / 注入历史
        </DialogDescription>
      </DialogHeader>
      <MillforgeDialogBody
        v-if="props.open"
        :key="props.team.name"
        :team="props.team"
        :workers="props.workers"
        :can-install="props.canInstall"
        :model-aliases="props.modelAliases"
        @injected="emit('injected')"
      />
    </DialogContent>
  </Dialog>
</template>
