<script setup lang="ts">
// 「团队与Agent」合并页（1:1 移植插件管理页团队域，Dashboard UI 适配）。
//
// 列表（F1 无页签）：Manager 行（仅 L1 可见）+ 团队行（leader 名排序）+
// 底部「未归属团队的 Worker」折叠行；单一选择语义 —— 点谁详情区就内联
// 渲染谁的唯一面板（F7）：TeamSettingsPanel / WorkerDetailPanel /
// ManagerDetailPanel。
//
// 布局：xwide ≥1440 列表+拓扑+详情三栏；wide/medium 列表+（拓扑+内联详情）；
// narrow <1024 单栏，详情是独立整页（顶部「返回」，保持选中）。
import type {
  CreateTeamRequest,
  CreateWorkerRequest,
  ManagerResponse,
  TeamResponse,
  WorkerResponse,
} from '@/lib/agentteams-api';

import type { TeamAgentsSelection } from './team-agents-section';

import { computed, onMounted, ref, watch } from 'vue';

import ApiErrorState from '@/components/dashboard/api-error-state.vue';
import SectionHeader from '@/components/dashboard/section-header.vue';
import { Button } from '@/components/ui/button';
import { getHash, setHash } from '@/core/router-bridge';
import { useManagers } from '@/hooks/use-agentteams-managers';
import {
  useCreateTeam,
  useCreateWorker,
} from '@/hooks/use-agentteams-mutations';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useModelSelection } from '@/hooks/use-model-selection';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { useSearch } from '@/lib/search-context';
import { Bot, Plus } from '@lucide/vue';
import { useQueryClient } from '@tanstack/vue-query';

import MillforgeDialog from '../teams/millforge/millforge-dialog.vue';
import TeamCreateDialog from '../teams/team-create-dialog.vue';
import { standaloneWorkers as computeStandaloneWorkers } from '../teams/team-drawer-logic';
import WorkerCreateDialog from '../workers/worker-create-dialog.vue';
import InteractiveTeamTopology from './interactive-team-topology.vue';
import {
  compareTeamRows,
  filterTeamRows,
  shellGridClass,
} from './team-agents-logic';
import {
  EMPTY_TEAM,
  EMPTY_WORKER,
  handOverInitialIntent,
  takeInitialIntent,
  TEAM_AGENTS_HASH,
  useHeldWhileMutating,
  useTeamAgentsLayout,
} from './team-agents-section';
import TeamAgentsDetail from './team-agents-section-detail.vue';
import ManagerRow from './team-agents-section-manager-row.vue';
import PaneHeader from './team-agents-section-pane-header.vue';
import Pane from './team-agents-section-pane.vue';
import StaleSelectionState from './team-agents-section-stale-selection-state.vue';
import StandaloneWorkerContextCard from './team-agents-section-standalone-worker-context-card.vue';
import StandaloneWorkersRow from './team-agents-section-standalone-workers-row.vue';
import TeamListRow from './team-agents-section-team-list-row.vue';

type TopologyView =
  | { highlight: null | string; kind: 'team'; team: TeamResponse }
  | { kind: 'guide' }
  | { kind: 'standalone'; name: string }
  | { kind: 'team-stale' }
  | { kind: 'worker-stale' };

const { data: teams, isLoading, isError, refetch, isRefetching } = useTeams();
const { data: workers } = useWorkers();
const { data: managers } = useManagers();
const { searchQuery } = useSearch();
const isConnected = useAgentTeamsStore((state) => state.isConnected);
const userLevel = useAgentTeamsStore((state) => state.userLevel);
const { options: modelOptions, sessionIssue } = useModelSelection();
const queryClient = useQueryClient();
const layout = useTeamAgentsLayout();

const createTeam = useCreateTeam();
const createWorker = useCreateWorker();
const { isPending: createTeamPending } = createTeam;
const { isPending: createWorkerPending } = createWorker;

// A7：旧 ?tab= / workers / teams 深链 → 一次性初始选择意图（无页签 UI）。
// 上一个实例抹地址前交接过来的意图优先（见 handOverInitialIntent）。
const initialIntent = takeInitialIntent(getHash());
let initialApplied = false;

const selection = ref<null | TeamAgentsSelection>(null);
const narrowView = ref<'detail' | 'list'>('list');
const standaloneExpanded = ref(false);

const createTeamOpen = ref(false);
const newTeam = ref<CreateTeamRequest>(EMPTY_TEAM);
const createWorkerOpen = ref(false);
const newWorker = ref<CreateWorkerRequest>(EMPTY_WORKER);
const millforgeTeam = ref<null | TeamResponse>(null);

// 数据到位后应用一次初始选择（teams → 首个团队；agents → 展开独立行选首个独立 Worker）。
watch(
  [teams, workers],
  () => {
    if (initialApplied || !teams.value) return;
    if (initialIntent === 'agents') {
      if (!workers.value) return;
      const first =
        computeStandaloneWorkers(teams.value, workers.value)[0] ??
        workers.value[0];
      if (!first) {
        initialApplied = true;
        return;
      }
      standaloneExpanded.value = true;
      selection.value = { kind: 'worker', name: first.name };
      initialApplied = true;
      return;
    }
    const first = teams.value[0];
    if (!first) {
      initialApplied = true;
      return;
    }
    selection.value = { kind: 'team', name: first.name };
    initialApplied = true;
  },
  { immediate: true },
);

// 选择变化 → 同步 hash（只写合并页基址，不再带 ?tab=）。
function syncHash() {
  if (getHash() !== `#${TEAM_AGENTS_HASH}`) setHash(TEAM_AGENTS_HASH);
}
onMounted(() => {
  // 宿主内容区按完整地址（含查询串）给页面定 key：抹掉 ?tab= 会让本页被
  // 重新挂载一次，新实例读到的地址已经没有 ?tab=，所以先把意图交接过去。
  if (initialIntent === 'agents' && getHash() !== `#${TEAM_AGENTS_HASH}`) {
    handOverInitialIntent(initialIntent);
  }
  syncHash();
});
watch(selection, syncHash);

function refresh() {
  void refetch();
  void queryClient.invalidateQueries({ queryKey: ['agentteams-workers'] });
}

const teamRows = computed(() => {
  const rows = filterTeamRows(teams.value, workers.value, searchQuery.value);
  return [...rows].toSorted((a, b) => compareTeamRows(a, b, workers.value));
});

const standalone = computed(() =>
  computeStandaloneWorkers(teams.value, workers.value),
);

const selectedTeam = computed(() => {
  const current = selection.value;
  return current?.kind === 'team'
    ? ((teams.value ?? []).find((team) => team.name === current.name) ?? null)
    : null;
});
const selectedWorker = computed(() => {
  const current = selection.value;
  return current?.kind === 'worker'
    ? ((workers.value ?? []).find((item) => item.name === current.name) ?? null)
    : null;
});
const selectedManager = computed(() => {
  const current = selection.value;
  return current?.kind === 'manager'
    ? ((managers.value ?? []).find((item) => item.name === current.name) ??
        null)
    : null;
});

// 详情面板在自己的删除请求落定前不能被卸载（见 useHeldWhileMutating）。
const detailTeam = useHeldWhileMutating(
  () => selectedTeam.value,
  () => (selection.value?.kind === 'team' ? selection.value.name : null),
);
const detailWorker = useHeldWhileMutating(
  () => selectedWorker.value,
  () => (selection.value?.kind === 'worker' ? selection.value.name : null),
);

function select(next: TeamAgentsSelection) {
  selection.value = next;
  narrowView.value = 'detail';
}
function clearSelection() {
  selection.value = null;
  narrowView.value = 'list';
}

function handleSelectTeam(team: TeamResponse) {
  select({ kind: 'team', name: team.name });
}
function handleSelectWorker(worker: WorkerResponse) {
  select({ kind: 'worker', name: worker.name });
}
function handleSelectManager(manager: ManagerResponse) {
  select({ kind: 'manager', name: manager.name });
}

function handleCreateTeam() {
  createTeam.mutate(newTeam.value, {
    onSuccess: (created) => {
      createTeamOpen.value = false;
      newTeam.value = EMPTY_TEAM;
      if (created?.name) select({ kind: 'team', name: created.name });
    },
  });
}

function handleCreateWorker() {
  createWorker.mutate(newWorker.value, {
    onSuccess: (created) => {
      createWorkerOpen.value = false;
      newWorker.value = EMPTY_WORKER;
      if (created?.name) select({ kind: 'worker', name: created.name });
    },
  });
}

const hasSearch = computed(() => searchQuery.value.trim().length > 0);
const narrow = computed(() => layout.value === 'narrow');
const narrowDetail = computed(
  () => narrow.value && narrowView.value === 'detail',
);
const showList = computed(() => !narrowDetail.value);
const showMain = computed(() => !narrow.value || narrowDetail.value);

// 中栏拓扑：团队选中 → 该团队；成员 Worker → 所属团队（高亮行）；
// 独立 Worker → 上下文卡；Manager / 未选 → 引导。
const topology = computed<TopologyView>(() => {
  const current = selection.value;
  if (current?.kind === 'team') {
    return selectedTeam.value
      ? { kind: 'team', team: selectedTeam.value, highlight: null }
      : { kind: 'team-stale' };
  }
  if (current?.kind === 'worker') {
    const worker = selectedWorker.value;
    if (!worker) return { kind: 'worker-stale' };
    if (standalone.value.some((item) => item.name === worker.name)) {
      return { kind: 'standalone', name: worker.name };
    }
    const homeTeam =
      (teams.value ?? []).find(
        (team) => team.name === worker.team || team.teamName === worker.team,
      ) ?? null;
    return homeTeam
      ? { kind: 'team', team: homeTeam, highlight: worker.name }
      : { kind: 'worker-stale' };
  }
  return { kind: 'guide' };
});

const listMeta = computed(() =>
  hasSearch.value
    ? `${teamRows.value.length} / ${teams.value?.length ?? 0}`
    : `${teams.value?.length ?? 0}`,
);

const detailProps = computed(() => ({
  selection: selection.value,
  selectedTeam: detailTeam.value,
  selectedWorker: detailWorker.value,
  selectedManager: selectedManager.value,
  teams: teams.value,
  workers: workers.value,
  modelOptions: modelOptions.value,
  sessionIssue: sessionIssue.value,
  userLevel: userLevel.value,
}));

function openMillforge(team: TeamResponse) {
  millforgeTeam.value = team;
}
</script>

<template>
  <ApiErrorState v-if="isError && !isConnected" />
  <div
    v-else
    class="space-y-3"
    data-testid="team-agents-section"
    :data-layout="layout"
  >
    <SectionHeader
      title="团队与Agent"
      description="团队 / Manager / Worker 统一管理：拓扑、详情与团队设置"
      :is-live="isConnected"
      :on-refresh="refresh"
      :is-refreshing="isRefetching"
    >
      <template #actions>
        <div class="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            class="min-h-11 text-xs sm:min-h-9"
            @click="createWorkerOpen = true"
          >
            <Bot class="size-3.5" aria-hidden="true" />
            创建 Agent
          </Button>
          <Button
            size="sm"
            class="min-h-11 text-xs sm:min-h-9"
            @click="createTeamOpen = true"
          >
            <Plus class="size-3.5" aria-hidden="true" />
            创建团队
          </Button>
        </div>
      </template>
    </SectionHeader>

    <div
      data-testid="team-agents-shell"
      :class="`grid h-[calc(100dvh-14rem)] max-h-[1200px] min-h-[420px] w-full min-w-0 gap-3 overflow-x-hidden overflow-y-hidden ${shellGridClass(layout)}`"
    >
      <Pane v-if="showList" label="团队列表">
        <PaneHeader title="团队与Agent" :meta="listMeta" />
        <div
          class="min-h-0 flex-1 space-y-2 overflow-y-auto overflow-x-hidden p-1.5 custom-scrollbar"
        >
          <p
            v-if="isLoading"
            class="px-2 py-8 text-center text-xs text-muted-foreground"
          >
            加载中…
          </p>
          <template v-else>
            <div v-if="managers && managers.length > 0" class="space-y-1 p-1">
              <p class="px-1 text-xs font-semibold text-muted-foreground">
                Managers
              </p>
              <ManagerRow
                v-for="manager in managers"
                :key="manager.name"
                :manager="manager"
                :selected="
                  selection?.kind === 'manager' &&
                  selection.name === manager.name
                "
                @select="handleSelectManager"
              />
            </div>
            <div
              v-if="teamRows.length === 0"
              class="flex flex-col items-center gap-2 px-2 py-8 text-center"
            >
              <p class="text-xs text-muted-foreground">
                {{ hasSearch ? '没有匹配的团队 / 成员' : '暂无团队' }}
              </p>
              <Button
                v-if="!hasSearch"
                size="sm"
                variant="outline"
                class="min-h-11 text-xs sm:min-h-9"
                @click="createTeamOpen = true"
              >
                创建团队
              </Button>
            </div>
            <ul v-else class="space-y-0.5">
              <TeamListRow
                v-for="row in teamRows"
                :key="row.team.name"
                :row="row"
                :workers="workers"
                :selected="
                  !narrowDetail &&
                  selection?.kind === 'team' &&
                  selection.name === row.team.name
                "
                @select="handleSelectTeam"
              />
            </ul>
            <StandaloneWorkersRow
              v-if="standalone.length > 0"
              :workers="standalone"
              :selected-name="
                selection?.kind === 'worker' ? selection.name : null
              "
              :expanded="standaloneExpanded"
              @toggle="standaloneExpanded = !standaloneExpanded"
              @select="handleSelectWorker"
            />
          </template>
        </div>
      </Pane>

      <template v-if="showMain">
        <!-- narrow 详情是独立整页：只有详情面板，铺满可用高度，返回保持选中。 -->
        <TeamAgentsDetail
          v-if="narrowDetail"
          v-bind="detailProps"
          :on-back="() => (narrowView = 'list')"
          class="h-full min-h-0"
          @changed="refresh"
          @cleared="clearSelection"
        />
        <div v-else class="flex min-h-0 min-w-0 flex-col gap-2">
          <div class="min-h-0 flex-1">
            <InteractiveTeamTopology
              v-if="topology.kind === 'team'"
              :team="topology.team"
              :workers="workers"
              :search-query="searchQuery"
              :highlight-worker-name="topology.highlight"
              :on-open-millforge="openMillforge"
              :user-level="userLevel"
              @open-worker="handleSelectWorker"
              @open-team-settings="handleSelectTeam"
            />
            <Pane v-else label="团队拓扑">
              <StaleSelectionState
                v-if="topology.kind === 'team-stale'"
                text="所选团队已不在最新数据中"
                button-label="回列表"
                @back="clearSelection"
              />
              <StandaloneWorkerContextCard
                v-else-if="topology.kind === 'standalone'"
                :name="topology.name"
                @back="clearSelection"
              />
              <StaleSelectionState
                v-else-if="topology.kind === 'worker-stale'"
                text="所选 Worker 已不在最新数据中"
                button-label="回拓扑"
                @back="clearSelection"
              />
              <div
                v-else
                class="flex min-h-0 flex-1 flex-col items-center justify-center gap-1 p-4 text-center"
              >
                <p class="text-sm font-semibold">选择团队</p>
                <p class="text-xs text-muted-foreground">
                  点列表中的团队查看其拓扑
                </p>
              </div>
            </Pane>
          </div>
          <TeamAgentsDetail
            v-if="layout === 'wide' || layout === 'medium'"
            v-bind="detailProps"
            class="max-h-[38%] shrink-0"
            @changed="refresh"
            @cleared="clearSelection"
          />
        </div>
      </template>

      <TeamAgentsDetail
        v-if="layout === 'xwide'"
        v-bind="detailProps"
        @changed="refresh"
        @cleared="clearSelection"
      />
    </div>

    <TeamCreateDialog
      v-model:open="createTeamOpen"
      v-model:value="newTeam"
      :is-pending="createTeamPending"
      :workers="workers ?? []"
      :model-options="modelOptions"
      :session-issue="sessionIssue"
      @submit="handleCreateTeam"
      @worker-created="refresh"
    />

    <WorkerCreateDialog
      v-model:open="createWorkerOpen"
      v-model:value="newWorker"
      :is-pending="createWorkerPending"
      :model-options="modelOptions"
      :session-issue="sessionIssue"
      @submit="handleCreateWorker"
    />

    <MillforgeDialog
      v-if="millforgeTeam"
      open
      :team="millforgeTeam"
      :workers="workers ?? []"
      :can-install="userLevel >= 3"
      :model-aliases="modelOptions.map((option) => option.alias)"
      @update:open="(open: boolean) => !open && (millforgeTeam = null)"
      @injected="refresh"
    />
  </div>
</template>
