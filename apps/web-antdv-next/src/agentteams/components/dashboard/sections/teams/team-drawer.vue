<script setup lang="ts">
// 团队详情右侧抽屉（Sheet，560px / 窄屏全宽）——薄 chrome 包装：
// Sheet 头（名称 / 阶段 / 就绪概览）+ TeamSettingsPanel（唯一实现，
// 「团队与Agent」页内联详情复用同一面板，F7 单一数据源）。
// 入口：团队表格行点击、卡片「详情」或团队名。
import type { TeamDrawerProps } from './team-drawer';

import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Users } from '@lucide/vue';

import TeamSettingsPanel from './team-settings-panel.vue';

const props = defineProps<TeamDrawerProps>();

const emit = defineEmits<{
  changed: [];
  deleted: [];
  'update:open': [open: boolean];
}>();

function handleDeleted() {
  emit('update:open', false);
  emit('deleted');
}
</script>

<template>
  <!-- 关闭时整棵子树不挂载：面板内查询/弹窗不会在列表页空跑。 -->
  <Sheet
    v-if="props.team"
    open
    @update:open="(open: boolean) => emit('update:open', open)"
  >
    <SheetContent
      data-testid="team-drawer"
      class="w-full gap-0 overflow-x-hidden p-0 sm:w-[560px] sm:max-w-[560px]"
    >
      <SheetHeader>
        <SheetTitle class="flex min-w-0 items-center gap-2">
          <Users class="size-4 shrink-0 text-status-done" aria-hidden="true" />
          <span class="truncate">{{ props.team.name }}</span>
          <PhaseBadge kind="team" :phase="props.team.phase" class="shrink-0" />
        </SheetTitle>
        <SheetDescription
          class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
        >
          <StatusDot :phase="props.team.phase" />
          <span class="truncate">
            {{ props.team.teamName || '未设置显示名' }}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {{ props.team.readyWorkers }}/{{ props.team.totalWorkers }} Workers
            就绪
          </span>
          <template v-if="props.team.leaderName">
            <span aria-hidden="true">·</span>
            <span class="truncate">Leader {{ props.team.leaderName }}</span>
          </template>
        </SheetDescription>
      </SheetHeader>
      <TeamSettingsPanel
        :key="props.team.name"
        :team="props.team"
        :all-teams="props.allTeams"
        :workers="props.workers"
        :model-options="props.modelOptions"
        :session-issue="props.sessionIssue"
        :user-level="props.userLevel"
        @changed="emit('changed')"
        @deleted="handleDeleted"
      />
    </SheetContent>
  </Sheet>
</template>
