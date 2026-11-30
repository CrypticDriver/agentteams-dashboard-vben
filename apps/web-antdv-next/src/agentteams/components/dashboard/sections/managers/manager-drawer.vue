<script setup lang="ts">
import type { ManagerResponse } from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';

import ManagerDetailPanel from './manager-detail-panel.vue';

const props = defineProps<{
  manager: ManagerResponse | null;
  modelOptions: ModelSelectionOption[];
  onDm?: (_mxid: string, _roomId?: string) => void;
  onEdit?: (_manager: ManagerResponse) => void;
  sessionIssue?: null | string;
  /** Dashboard 会话等级：3 = 管理员（插件侧 L1）才能编辑。 */
  userLevel: number;
}>();

const emit = defineEmits<{
  changed: [];
  'update:open': [open: boolean];
}>();
</script>

<template>
  <Sheet
    v-if="props.manager"
    open
    @update:open="(next: boolean) => emit('update:open', next)"
  >
    <SheetContent
      data-testid="manager-drawer"
      class="w-full gap-0 overflow-x-hidden p-0 sm:w-[560px] sm:max-w-[560px]"
    >
      <SheetHeader class="sr-only">
        <SheetTitle>Manager 详情</SheetTitle>
        <SheetDescription>Manager 详情面板</SheetDescription>
      </SheetHeader>
      <ManagerDetailPanel
        :key="props.manager.name"
        :manager="props.manager"
        :model-options="props.modelOptions"
        :session-issue="props.sessionIssue"
        :user-level="props.userLevel"
        :on-edit="props.onEdit"
        :on-dm="props.onDm"
        @changed="emit('changed')"
      />
    </SheetContent>
  </Sheet>
</template>
