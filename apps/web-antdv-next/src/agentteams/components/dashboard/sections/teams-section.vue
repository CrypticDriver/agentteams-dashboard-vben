<script setup lang="ts">
// 团队列表页（卡片 / 表格 + 创建 / 编辑 / 详情抽屉 / 拓扑 / 删除确认）。
// 不是路由入口：由容器页 team-agents/team-agents-section.vue 挂载。
//
// 权限（照原版，不加严不放宽）：本页的「创建团队」、卡片/表格上的编辑、
// 删除、添加 Worker 原版都没有按 userLevel 禁用或隐藏，只读账号点了由后端
// 拒绝；userLevel 只透传给抽屉，用于危险区的「删除团队」（>= 3 才显示）。
import type {
  CreateTeamRequest,
  TeamResponse,
  UpdateTeamRequest,
  WorkerResponse,
} from '@/lib/agentteams-api';

import type { TeamEditForm } from './teams/team-edit-dialog';
import type { SortKey } from './teams/team-types';

import { computed, ref } from 'vue';

import ApiErrorState from '@/components/dashboard/api-error-state.vue';
import ConfirmDeleteDialog from '@/components/dashboard/confirm-delete-dialog.vue';
import ResourceListMenu from '@/components/dashboard/resource-list-menu.vue';
import SectionHeader from '@/components/dashboard/section-header.vue';
import { Button } from '@/components/ui/button';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { toast } from '@/core/toast';
import {
  useCreateTeam,
  useDeleteTeam,
  useUpdateTeam,
} from '@/hooks/use-agentteams-mutations';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useModelSelection } from '@/hooks/use-model-selection';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { formatErrorMessage } from '@/lib/api-error';
import { pickLlmTuningSet } from '@/lib/llm-tuning';
import { useSearch } from '@/lib/search-context';
import { useViewMode } from '@/lib/use-view-mode';
import { ArrowUpDown, LayoutGrid, List, Plus, X } from '@lucide/vue';
import { useQueryClient } from '@tanstack/vue-query';

import EmptyState from './teams-section-empty-state.vue';
import TeamsSkeleton from './teams-section-skeleton.vue';
import TeamCard from './teams/team-card.vue';
import TeamCreateDialog from './teams/team-create-dialog.vue';
import TeamDrawer from './teams/team-drawer.vue';
import TeamEditDialog from './teams/team-edit-dialog.vue';
import PaginationFooter from './teams/team-pagination.vue';
import {
  filterTeams,
  getAvailableWorkers,
  paginateTeams,
  sortTeams,
} from './teams/team-selectors';
import TeamTable from './teams/team-table.vue';
import TeamTopologyDialog from './teams/team-topology-dialog.vue';
import { ITEMS_PER_PAGE, SORT_OPTIONS } from './teams/team-types';

const { data: teams, isLoading, isError, refetch, isRefetching } = useTeams();
const { data: workers } = useWorkers();
const queryClient = useQueryClient();
const { options: modelOptions, sessionIssue } = useModelSelection();
const { searchQuery } = useSearch();
const isConnected = useAgentTeamsStore((state) => state.isConnected);
const userLevel = useAgentTeamsStore((state) => state.userLevel);
const createTeam = useCreateTeam();
const deleteTeam = useDeleteTeam();
const updateTeam = useUpdateTeam();
const { isPending: createPending } = createTeam;
const { isPending: deletePending } = deleteTeam;
const { isPending: updatePending } = updateTeam;

const createOpen = ref(false);
const deleteTarget = ref<null | string>(null);
const detailTeam = ref<null | TeamResponse>(null);
const editTeam = ref<null | TeamResponse>(null);
const topologyTeam = ref<null | TeamResponse>(null);

const newTeam = ref<CreateTeamRequest>({
  name: '',
  leader: { name: '' },
  workerNames: [],
});
const editForm = ref<TeamEditForm>({});

const sortKey = ref<SortKey>('name');
const { viewMode, handleViewModeChange } = useViewMode('card');
const currentPage = ref(1);

const addWorkerPopoverOpen = ref<null | string>(null);
const deletingTeamNames = ref<Set<string>>(new Set());
const deleteError = ref<null | {
  kind: 'error' | 'warning';
  message: string;
  team: string;
}>(null);

const filteredTeams = computed(() =>
  filterTeams(teams.value, searchQuery.value),
);
const sortedTeams = computed(() =>
  sortTeams(filteredTeams.value, sortKey.value),
);
const page = computed(() =>
  paginateTeams(sortedTeams.value, currentPage.value, ITEMS_PER_PAGE),
);

function getAvailableFor(teamName: string, currentWorkerNames: string[]) {
  return getAvailableWorkers(workers.value, teamName, currentWorkerNames);
}

function handleExport() {
  if (!teams.value) return;
  const data = JSON.stringify(teams.value, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `agentteams-teams-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast.success('团队数据已导出');
}

function handleCreate() {
  createTeam.mutate(newTeam.value, {
    onSuccess: () => {
      createOpen.value = false;
      newTeam.value = { name: '', leader: { name: '' }, workerNames: [] };
    },
  });
}

function clearDeleting(teamName: string) {
  const next = new Set(deletingTeamNames.value);
  next.delete(teamName);
  deletingTeamNames.value = next;
}

function handleDelete() {
  if (!deleteTarget.value) return;
  const teamName = deleteTarget.value;
  deletingTeamNames.value = new Set([...deletingTeamNames.value, teamName]);
  addWorkerPopoverOpen.value = null;
  deleteTarget.value = null;
  deleteTeam.mutate(teamName, {
    onSuccess: () => {
      deleteError.value = null;
      clearDeleting(teamName);
      // 核实删除是否真的落到 controller：等一个短暂的沉降窗口后重拉列表。
      // 团队还在 = controller 异步拒绝了删除，或房间 / Worker 仍在收敛，
      // 这时要明示，而不是悄悄展示乐观移除后的列表。
      window.setTimeout(() => {
        void refetch().then((result) => {
          const stillExists = result.data?.some(
            (team) => team.name === teamName,
          );
          if (stillExists) {
            deleteError.value = {
              team: teamName,
              message: '接口返回成功但团队仍存在，可能未完全删除',
              kind: 'warning',
            };
            toast.warning(`团队 "${teamName}" 可能未完全删除，请检查后端状态`);
          }
        });
      }, 2000);
    },
    onError: (error) => {
      deleteError.value = {
        team: teamName,
        message: formatErrorMessage(error),
        kind: 'error',
      };
      clearDeleting(teamName);
    },
  });
}

function openEdit(team: TeamResponse) {
  editTeam.value = team;
  editForm.value = {
    name: team.name,
    teamName: team.teamName || '',
    description: team.description || '',
    leader: team.leaderName ? { name: team.leaderName } : null,
    workerNames: team.workerNames || [],
    // 回读团队级 LLM 默认；空串不入表单（避免整对象覆盖时把未设置项写成“清除”）。
    ...pickLlmTuningSet(team),
  };
}

function closeEdit() {
  editTeam.value = null;
  editForm.value = {};
}

function handleUpdate() {
  const target = editTeam.value;
  if (!target) return;
  const { name: _ignored, ...data } = editForm.value;
  void _ignored;
  updateTeam.mutate(
    { name: target.name, data: data as UpdateTeamRequest },
    { onSuccess: closeEdit },
  );
}

function handleAddWorker(teamName: string, workerName: string) {
  const team = teams.value?.find((t) => t.name === teamName);
  if (!team) return;
  const next = [...(team.workerNames || []), workerName];
  updateTeam.mutate(
    {
      name: teamName,
      data: {
        workerNames: next,
        leader: team.leaderName ? { name: team.leaderName } : null,
      },
    },
    {
      onSuccess: () => {
        toast.success(`已将 Worker "${workerName}" 添加到团队 "${teamName}"`);
        addWorkerPopoverOpen.value = null;
      },
    },
  );
}

const workersList = computed<WorkerResponse[]>(() => workers.value || []);
// 抽屉打开期间跟随列表刷新（成员/阶段/模型保存后立即反映，不必关了重开）。
const liveDetailTeam = computed(() => {
  const detail = detailTeam.value;
  if (!detail) return null;
  return teams.value?.find((team) => team.name === detail.name) ?? detail;
});

function handleDrawerChanged() {
  void refetch();
  void queryClient.invalidateQueries({ queryKey: ['agentteams-workers'] });
}

function handleDrawerDeleted() {
  detailTeam.value = null;
  void refetch();
}
</script>

<template>
  <ApiErrorState v-if="isError && !isConnected" />
  <div v-else class="space-y-6">
    <SectionHeader
      :title="`团队${teams ? ` · ${teams.length}` : ''}`"
      description="管理团队和协作配置"
      :is-live="isConnected"
      :on-refresh="() => refetch()"
      :is-refreshing="isRefetching"
    >
      <template #actions>
        <div class="flex gap-2">
          <ResourceListMenu
            label="列表更多操作"
            :items="[
              {
                label: '导出 JSON',
                onSelect: handleExport,
                disabled: !teams || teams.length === 0,
              },
            ]"
          />
          <Button size="sm" @click="createOpen = true">
            <Plus class="w-4 h-4 mr-1" aria-hidden="true" />
            创建团队
          </Button>
        </div>
      </template>
    </SectionHeader>

    <div
      v-if="deleteError"
      role="alert"
      :class="`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
        deleteError.kind === 'error'
          ? 'border-destructive/30 bg-destructive/10 text-destructive'
          : 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
      }`"
    >
      <p class="leading-relaxed break-all">
        <span class="font-medium">
          团队 "{{ deleteError.team }}" 删除{{
            deleteError.kind === 'error' ? '失败' : '可能未完成'
          }}：
        </span>
        {{ deleteError.message }}
      </p>
      <Button
        variant="ghost"
        size="sm"
        class="h-6 w-6 shrink-0 p-0"
        aria-label="关闭错误提示"
        @click="deleteError = null"
      >
        <X class="h-4 w-4" aria-hidden="true" />
      </Button>
    </div>

    <div
      v-if="sortedTeams.length > 0"
      class="flex items-center justify-between gap-3 flex-wrap"
    >
      <div class="flex items-center gap-2">
        <ArrowUpDown class="w-4 h-4 text-muted-foreground" aria-hidden="true" />
        <Select
          :value="sortKey"
          @update:value="(v: string) => (sortKey = v as SortKey)"
        >
          <SelectTrigger class="w-[140px] h-8 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="opt in SORT_OPTIONS"
              :key="opt.value"
              :value="opt.value"
            >
              {{ opt.label }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div class="flex items-center gap-3">
        <Tabs :value="viewMode" @update:value="handleViewModeChange">
          <TabsList class="h-8">
            <TabsTrigger value="card" class="px-2 py-1 text-xs gap-1">
              <LayoutGrid class="w-3.5 h-3.5" aria-hidden="true" />
              卡片
            </TabsTrigger>
            <TabsTrigger value="table" class="px-2 py-1 text-xs gap-1">
              <List class="w-3.5 h-3.5" aria-hidden="true" />
              表格
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
    </div>

    <TeamsSkeleton v-if="isLoading" :view-mode="viewMode" />
    <EmptyState
      v-else-if="sortedTeams.length === 0"
      :has-query="!!searchQuery"
      @create="createOpen = true"
    />
    <template v-else>
      <div
        v-if="viewMode === 'card'"
        class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
      >
        <TeamCard
          v-for="(team, i) in page.items"
          :key="team.name"
          :team="team"
          :index="i"
          :available-workers="
            getAvailableFor(team.name, team.workerNames || [])
          "
          :is-add-worker-open="addWorkerPopoverOpen === team.name"
          :is-deleting="deletingTeamNames.has(team.name)"
          @add-worker-popover-change="
            (open: boolean) => (addWorkerPopoverOpen = open ? team.name : null)
          "
          @view="(t: TeamResponse) => (detailTeam = t)"
          @edit="openEdit"
          @delete="(name: string) => (deleteTarget = name)"
          @add-worker="handleAddWorker"
          @show-topology="(t: TeamResponse) => (topologyTeam = t)"
        />
      </div>
      <TeamTable
        v-else
        :teams="page.items"
        :get-available-for="getAvailableFor"
        :is-add-worker-open="(name: string) => addWorkerPopoverOpen === name"
        :deleting-team-names="deletingTeamNames"
        @add-worker-popover-change="
          (name: string, open: boolean) =>
            (addWorkerPopoverOpen = open ? name : null)
        "
        @view="(t: TeamResponse) => (detailTeam = t)"
        @edit="openEdit"
        @delete="(name: string) => (deleteTarget = name)"
        @add-worker="handleAddWorker"
        @show-topology="(t: TeamResponse) => (topologyTeam = t)"
      />
      <PaginationFooter
        :page-key="`${searchQuery}|${sortKey}`"
        :current-page="page.safePage"
        :total-pages="page.totalPages"
        :total-items="sortedTeams.length"
        label="团队"
        @change="(next: number) => (currentPage = next)"
      />
    </template>

    <TeamCreateDialog
      v-model:open="createOpen"
      v-model:value="newTeam"
      :is-pending="createPending"
      :workers="workersList"
      :model-options="modelOptions"
      :session-issue="sessionIssue"
      @submit="handleCreate"
      @worker-created="
        () =>
          void queryClient.invalidateQueries({
            queryKey: ['agentteams-workers'],
          })
      "
    />

    <TeamEditDialog
      v-model:value="editForm"
      :open="!!editTeam"
      :team-name="editTeam?.name ?? null"
      :is-pending="updatePending"
      :workers="workersList"
      @update:open="(open: boolean) => !open && closeEdit()"
      @submit="handleUpdate"
    />

    <TeamDrawer
      :team="liveDetailTeam"
      :all-teams="teams || []"
      :workers="workersList"
      :model-options="modelOptions"
      :session-issue="sessionIssue"
      :user-level="userLevel"
      @update:open="(open: boolean) => !open && (detailTeam = null)"
      @changed="handleDrawerChanged"
      @deleted="handleDrawerDeleted"
    />

    <TeamTopologyDialog
      :team="topologyTeam"
      :workers="workersList"
      @update:open="(open: boolean) => !open && (topologyTeam = null)"
    />

    <ConfirmDeleteDialog
      :open="!!deleteTarget"
      resource-type="团队"
      :item-name="deleteTarget ?? ''"
      :is-loading="deletePending"
      @update:open="(open: boolean) => !open && (deleteTarget = null)"
      @confirm="handleDelete"
    />
  </div>
</template>
