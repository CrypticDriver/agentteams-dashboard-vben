<script setup lang="ts">
// 详情区（内联唯一面板，F7）：团队 → TeamSettingsPanel；Worker →
// WorkerDetailPanel；Manager → ManagerDetailPanel；选中项消失 → A6 空态。
import type {
  ManagerResponse,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';
import type { ModelSelectionOption } from '@/lib/model-catalog';

import type { TeamAgentsSelection } from './team-agents-section';

import ManagerDetailPanel from '../managers/manager-detail-panel.vue';
import TeamSettingsPanel from '../teams/team-settings-panel.vue';
import WorkerDetailPanel from '../workers/worker-detail-panel.vue';
import PaneHeader from './team-agents-section-pane-header.vue';
import Pane from './team-agents-section-pane.vue';
import StaleSelectionState from './team-agents-section-stale-selection-state.vue';

const props = withDefaults(
  defineProps<{
    class?: string;
    modelOptions: ModelSelectionOption[];
    /** 传了才渲染「返回」（narrow 详情整页）。 */
    onBack?: () => void;
    selectedManager: ManagerResponse | null;
    selectedTeam: null | TeamResponse;
    selectedWorker: null | WorkerResponse;
    selection: null | TeamAgentsSelection;
    sessionIssue?: null | string;
    teams: TeamResponse[] | undefined;
    userLevel: number;
    workers: undefined | WorkerResponse[];
  }>(),
  { class: '', onBack: undefined, sessionIssue: undefined },
);

const emit = defineEmits<{
  /** 面板内保存成功（原版 `refresh`）。 */
  changed: [];
  /** 删除成功 / 选中项已消失时的回落（原版 `clearSelection`）。 */
  cleared: [];
}>();
</script>

<template>
  <Pane label="详情" :class="props.class">
    <PaneHeader title="详情" :on-back="props.onBack" />
    <div class="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div
        v-if="!props.selection"
        class="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 p-4 text-center"
      >
        <p class="text-sm font-semibold">选择团队 / Manager / Worker</p>
        <p class="text-xs text-muted-foreground">
          点列表中的条目后这里显示详情
        </p>
      </div>
      <template v-else-if="props.selection.kind === 'team'">
        <TeamSettingsPanel
          v-if="props.selectedTeam"
          :key="props.selectedTeam.name"
          :team="props.selectedTeam"
          :all-teams="props.teams"
          :workers="props.workers ?? []"
          :model-options="props.modelOptions"
          :session-issue="props.sessionIssue"
          :user-level="props.userLevel"
          @changed="emit('changed')"
          @deleted="emit('cleared')"
        />
        <StaleSelectionState
          v-else
          text="所选团队已不在最新数据中"
          button-label="回列表"
          @back="emit('cleared')"
        />
      </template>
      <template v-else-if="props.selection.kind === 'worker'">
        <WorkerDetailPanel
          v-if="props.selectedWorker"
          :key="props.selectedWorker.name"
          :worker="props.selectedWorker"
          :model-options="props.modelOptions"
          :session-issue="props.sessionIssue"
          :user-level="props.userLevel"
          class="min-h-0 flex-1"
          @changed="emit('changed')"
          @deleted="emit('cleared')"
        />
        <StaleSelectionState
          v-else
          text="所选 Worker 已不在最新数据中"
          button-label="回拓扑"
          @back="emit('cleared')"
        />
      </template>
      <template v-else>
        <ManagerDetailPanel
          v-if="props.selectedManager"
          :key="props.selectedManager.name"
          :manager="props.selectedManager"
          :model-options="props.modelOptions"
          :session-issue="props.sessionIssue"
          :user-level="props.userLevel"
          class="min-h-0 flex-1"
          @changed="emit('changed')"
        />
        <StaleSelectionState
          v-else
          text="所选 Manager 已不在最新数据中"
          button-label="回列表"
          @back="emit('cleared')"
        />
      </template>
    </div>
  </Pane>
</template>
