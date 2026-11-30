<script setup lang="ts">
import type { CreateHumanRequest, HumanResponse } from '@/lib/agentteams-api';

import type { SortKey } from './humans/human-types';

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
import { toast } from '@/core/toast';
import { useHumans } from '@/hooks/use-agentteams-humans';
import {
  useCreateHuman,
  useDeleteHuman,
} from '@/hooks/use-agentteams-mutations';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import { formatErrorMessage } from '@/lib/api-error';
import { useSearch } from '@/lib/search-context';
import { ArrowUpDown, Plus } from '@lucide/vue';

import EmptyState from './humans-section-empty-state.vue';
import HumansSkeleton from './humans-section-skeleton.vue';
import HumanCreateDialog from './humans/human-create-dialog.vue';
import HumanDetailDialog from './humans/human-detail-dialog.vue';
import HumanDrawer from './humans/human-drawer.vue';
import { filterHumans, sortHumans } from './humans/human-selectors';
import HumanTable from './humans/human-table.vue';
import { SORT_OPTIONS } from './humans/human-types';

const {
  data: allHumans,
  isLoading,
  isError,
  refetch,
  isRefetching,
} = useHumans();
const humans = computed(() =>
  allHumans.value?.filter((human) => !human.systemAdmin),
);
const {
  data: teams,
  isLoading: teamsLoading,
  isError: teamsError,
  error: teamsErrorObject,
  refetch: refetchTeams,
} = useTeams();
const teamsErrorMessage = computed(() =>
  teamsError.value
    ? formatErrorMessage(teamsErrorObject.value, '团队列表加载失败')
    : undefined,
);
const { data: workers } = useWorkers();
const { searchQuery } = useSearch();
const isConnected = useAgentTeamsStore((s) => s.isConnected);
const userLevel = useAgentTeamsStore((s) => s.userLevel);
const createHuman = useCreateHuman();
const deleteHuman = useDeleteHuman();
const { isPending: createPending } = createHuman;
const { isPending: deletePending } = deleteHuman;

const createOpen = ref(false);
const deleteTarget = ref<null | string>(null);
// 详情 = 只读弹窗；编辑 = 右侧抽屉（四卡）。
const detailHuman = ref<HumanResponse | null>(null);
const drawerHuman = ref<HumanResponse | null>(null);

const newHuman = ref<CreateHumanRequest>({
  name: '',
  displayName: '',
  permissionLevel: 2,
});

const sortKey = ref<SortKey>('name');

const filteredHumans = computed(() =>
  filterHumans(humans.value, searchQuery.value),
);
const sortedHumans = computed(() =>
  sortHumans(filteredHumans.value, sortKey.value),
);

function handleExport() {
  if (!humans.value) return;
  const data = JSON.stringify(humans.value, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `agentteams-humans-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast.success('Humans 数据已导出');
}

function handleCreate() {
  createHuman.mutate(newHuman.value, {
    onSuccess: () => {
      createOpen.value = false;
      newHuman.value = { name: '', displayName: '', permissionLevel: 2 };
    },
  });
}

function handleDelete() {
  if (deleteTarget.value) {
    deleteHuman.mutate(deleteTarget.value, {
      onSuccess: () => {
        deleteTarget.value = null;
      },
    });
  }
}

function retryTeams() {
  void refetchTeams();
}
</script>

<template>
  <ApiErrorState v-if="isError && !isConnected" />
  <div v-else class="space-y-3">
    <SectionHeader
      :title="`用户${humans ? ` · ${humans.length}` : ''}`"
      :is-live="isConnected"
      :on-refresh="() => refetch()"
      :is-refreshing="isRefetching"
    >
      <template #actions>
        <div class="flex items-center gap-2">
          <div v-if="sortedHumans.length > 0" class="flex items-center gap-2">
            <ArrowUpDown
              class="w-4 h-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Select
              :value="sortKey"
              @update:value="(v: string) => (sortKey = v as SortKey)"
            >
              <SelectTrigger
                aria-label="用户排序"
                class="w-[140px] h-8 text-xs"
              >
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
          <ResourceListMenu
            label="列表更多操作"
            :items="[
              {
                label: '导出 JSON',
                onSelect: handleExport,
                disabled: !humans || humans.length === 0,
              },
            ]"
          />
          <Button size="sm" @click="createOpen = true">
            <Plus class="w-4 h-4 mr-1" aria-hidden="true" />
            创建用户
          </Button>
        </div>
      </template>
    </SectionHeader>

    <HumansSkeleton v-if="isLoading" />
    <EmptyState
      v-else-if="sortedHumans.length === 0"
      :has-query="!!searchQuery"
      @create="createOpen = true"
    />
    <HumanTable
      v-else
      :humans="sortedHumans"
      @view="(human: HumanResponse) => (detailHuman = human)"
      @edit="(human: HumanResponse) => (drawerHuman = human)"
      @delete="(name: string) => (deleteTarget = name)"
    />

    <HumanCreateDialog
      v-model:open="createOpen"
      v-model:value="newHuman"
      :is-pending="createPending"
      :team-source="{
        names: (teams ?? []).map((team) => team.name),
        isLoading: teamsLoading,
        isError: teamsError,
        errorMessage: teamsErrorMessage,
        onRetry: retryTeams,
      }"
      @submit="handleCreate"
    />

    <HumanDetailDialog
      :human="detailHuman"
      @update:open="(open: boolean) => !open && (detailHuman = null)"
    />

    <HumanDrawer
      :human="drawerHuman"
      :teams="
        (teams ?? []).map((team) => ({
          name: team.name,
          humanMembers: team.humanMembers,
        }))
      "
      :workers="(workers ?? []).map((worker) => ({ name: worker.name }))"
      :teams-loading="teamsLoading"
      :teams-error="teamsError"
      :teams-error-message="teamsErrorMessage"
      :on-retry-teams="retryTeams"
      :user-level="userLevel"
      @update:open="(open: boolean) => !open && (drawerHuman = null)"
    />

    <ConfirmDeleteDialog
      :open="!!deleteTarget"
      resource-type="Human"
      :item-name="deleteTarget ?? ''"
      :is-loading="deletePending"
      @update:open="(open: boolean) => !open && (deleteTarget = null)"
      @confirm="handleDelete"
    />
  </div>
</template>
