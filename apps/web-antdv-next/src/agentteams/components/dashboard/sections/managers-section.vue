<script setup lang="ts">
import type {
  CreateManagerRequest,
  ManagerResponse,
  UpdateManagerRequest,
} from '@/lib/agentteams-api';

import type { ManagerEditForm } from './managers/manager-edit-dialog';
import type { SortKey } from './managers/manager-types';

import { computed, ref } from 'vue';

import ApiErrorState from '@/components/dashboard/api-error-state.vue';
import ConfirmDeleteDialog from '@/components/dashboard/confirm-delete-dialog.vue';
import SectionHeader from '@/components/dashboard/section-header.vue';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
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
import { useManagers } from '@/hooks/use-agentteams-managers';
import {
  useCreateManager,
  useDeleteManager,
  useUpdateManager,
} from '@/hooks/use-agentteams-mutations';
import { useRoomMetaStore } from '@/hooks/use-matrix';
import { useModelSelection } from '@/hooks/use-model-selection';
import { useAgentTeamsStore } from '@/lib/agentteams-store';
import {
  buildModelBindings,
  hasUnavailableModelAliases,
} from '@/lib/model-bindings';
import { isLegacyCopaw, rejectCopawCreate } from '@/lib/runtime-options';
import { useSearch } from '@/lib/search-context';
import { useViewMode } from '@/lib/use-view-mode';
import { ArrowUpDown, Download, LayoutGrid, List } from '@lucide/vue';

import EmptyState from './managers-section-empty-state.vue';
import ManagersSkeleton from './managers-section-skeleton.vue';
import ManagerCard from './managers/manager-card.vue';
import ManagerCreateDialog from './managers/manager-create-dialog.vue';
import ManagerDrawer from './managers/manager-drawer.vue';
import ManagerEditDialog from './managers/manager-edit-dialog.vue';
import { filterManagers, sortManagers } from './managers/manager-selectors';
import ManagerTable from './managers/manager-table.vue';
import { SORT_OPTIONS } from './managers/manager-types';

const {
  data: managers,
  isLoading,
  isError,
  refetch,
  isRefetching,
} = useManagers();
const { searchQuery } = useSearch();
const isConnected = useAgentTeamsStore((state) => state.isConnected);
const userLevel = useAgentTeamsStore((state) => state.userLevel);
const createManager = useCreateManager();
const deleteManager = useDeleteManager();
const updateManager = useUpdateManager();
const { isPending: createPending } = createManager;
const { isPending: deletePending } = deleteManager;
const { isPending: updatePending } = updateManager;
const {
  options: modelOptions,
  providers,
  aiRoutes,
  sessionIssue,
} = useModelSelection();

const createOpen = ref(false);
const deleteTarget = ref<null | string>(null);
const detailManager = ref<ManagerResponse | null>(null);
const editManager = ref<ManagerResponse | null>(null);

const newManager = ref<CreateManagerRequest>({ name: '' });
const editForm = ref<ManagerEditForm>({});
const upgradeTarget = ref<ManagerResponse | null>(null);

const sortKey = ref<SortKey>('name');
const { viewMode, handleViewModeChange } = useViewMode('card');
const filteredManagers = computed(() =>
  filterManagers(managers.value, searchQuery.value),
);
const sortedManagers = computed(() =>
  sortManagers(filteredManagers.value, sortKey.value),
);

function handleExport() {
  if (!managers.value) return;
  const data = JSON.stringify(managers.value, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `agentteams-managers-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast.success('Managers 数据已导出');
}

function warnUnresolvableModel(model: string | undefined) {
  if (
    model &&
    !sessionIssue.value &&
    aiRoutes.value &&
    providers.value &&
    hasUnavailableModelAliases(
      [model],
      buildModelBindings([model], aiRoutes.value, providers.value),
    )
  ) {
    toast.warning(`请求模型别名 "${model}" 在当前 AI 路由中无可解析绑定。`);
  }
}

function handleCreate() {
  const draft = newManager.value;
  const blocked = rejectCopawCreate(draft.runtime);
  if (blocked) {
    toast.error(blocked);
    return;
  }
  warnUnresolvableModel(draft.model);
  createManager.mutate(draft, {
    onSuccess: () => {
      createOpen.value = false;
      newManager.value = { name: '' };
    },
  });
}

function handleDelete() {
  if (deleteTarget.value) {
    deleteManager.mutate(deleteTarget.value, {
      onSuccess: () => {
        deleteTarget.value = null;
      },
    });
  }
}

function openEdit(manager: ManagerResponse) {
  editManager.value = manager;
  editForm.value = {
    name: manager.name,
    model: manager.model || '',
    runtime: manager.runtime || '',
    image: manager.image || '',
  };
}

function closeEdit() {
  editManager.value = null;
  editForm.value = {};
}

function handleUpgradeToQwenPaw() {
  const target = upgradeTarget.value;
  if (!target) return;
  updateManager.mutate(
    { name: target.name, data: { runtime: 'qwenpaw' } },
    {
      onSuccess: () => {
        upgradeTarget.value = null;
        toast.success(
          `已将 Manager "${target.name}" 的运行时改为 QwenPaw，Controller 将协调升级。`,
        );
      },
    },
  );
}

function handleUpdate() {
  const target = editManager.value;
  if (!target) return;
  const form = editForm.value;
  const { name: _ignored, ...data } = form;
  void _ignored;
  if (isLegacyCopaw(data.runtime) && data.runtime !== target.runtime) {
    toast.error('CoPaw 已停止新建。请将运行时改为 QwenPaw 后再保存。');
    return;
  }
  warnUnresolvableModel(form.model);
  updateManager.mutate(
    { name: target.name, data: data as UpdateManagerRequest },
    {
      onSuccess: () => {
        // Clear local unread badge immediately so the next message
        // doesn't land on a stale notification count.
        useRoomMetaStore.getState().clearUnread(target.roomID ?? '');
        closeEdit();
        if (form.model?.trim() && form.model !== target.model) {
          toast.info(
            '模型配置已保存。Controller 将在下一次 Manager 运行时调谐时加载新模型。',
          );
        }
      },
    },
  );
}

function handleDrawerEdit(manager: ManagerResponse) {
  detailManager.value = null;
  openEdit(manager);
}
</script>

<template>
  <ApiErrorState v-if="isError && !isConnected" />
  <div v-else class="space-y-6">
    <SectionHeader
      title="Managers"
      description="管理团队领导和协调者"
      :is-live="isConnected"
      :on-refresh="() => refetch()"
      :is-refreshing="isRefetching"
    >
      <template #actions>
        <Button
          variant="outline"
          size="sm"
          :disabled="!managers || managers.length === 0"
          @click="handleExport"
        >
          <Download class="w-4 h-4 mr-1" aria-hidden="true" />
          导出 JSON
        </Button>
      </template>
    </SectionHeader>

    <div
      v-if="sortedManagers.length > 0"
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

    <ManagersSkeleton v-if="isLoading" :view-mode="viewMode" />
    <EmptyState
      v-else-if="sortedManagers.length === 0"
      :has-query="!!searchQuery"
      @create="createOpen = true"
    />
    <div
      v-else-if="viewMode === 'card'"
      class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
    >
      <ManagerCard
        v-for="(manager, i) in sortedManagers"
        :key="manager.name"
        :manager="manager"
        :index="i"
        @view="(m: ManagerResponse) => (detailManager = m)"
        @edit="openEdit"
        @upgrade-to-qwen-paw="(m: ManagerResponse) => (upgradeTarget = m)"
        @delete="(name: string) => (deleteTarget = name)"
      />
    </div>
    <ManagerTable
      v-else
      :managers="sortedManagers"
      @view="(m: ManagerResponse) => (detailManager = m)"
      @edit="openEdit"
      @upgrade-to-qwen-paw="(m: ManagerResponse) => (upgradeTarget = m)"
      @delete="(name: string) => (deleteTarget = name)"
    />

    <ManagerCreateDialog
      v-model:open="createOpen"
      v-model:value="newManager"
      :is-pending="createPending"
      :model-options="modelOptions"
      :session-issue="sessionIssue"
      @submit="handleCreate"
    />

    <ManagerEditDialog
      v-model:value="editForm"
      :open="!!editManager"
      :manager-name="editManager?.name ?? null"
      :is-pending="updatePending"
      :model-options="modelOptions"
      :model-provider="editManager?.modelProvider"
      :session-issue="sessionIssue"
      @update:open="(open: boolean) => !open && closeEdit()"
      @submit="handleUpdate"
    />

    <ManagerDrawer
      :manager="detailManager"
      :model-options="modelOptions"
      :session-issue="sessionIssue"
      :user-level="userLevel"
      @update:open="(open: boolean) => !open && (detailManager = null)"
      @edit="handleDrawerEdit"
      @changed="refetch()"
    />

    <ConfirmDeleteDialog
      :open="!!deleteTarget"
      resource-type="Manager"
      :item-name="deleteTarget ?? ''"
      :is-loading="deletePending"
      @update:open="(open: boolean) => !open && (deleteTarget = null)"
      @confirm="handleDelete"
    />

    <AlertDialog
      :open="!!upgradeTarget"
      @update:open="(open: boolean) => !open && (upgradeTarget = null)"
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>升级到 QwenPaw</AlertDialogTitle>
          <AlertDialogDescription>
            将 Manager "{{ upgradeTarget?.name }}" 的运行时从 CoPaw 改为
            QwenPaw。升级前请备份持久化数据，并避免在任务执行中切换。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="updatePending">取消</AlertDialogCancel>
          <AlertDialogAction
            :disabled="updatePending"
            @click="handleUpgradeToQwenPaw"
          >
            {{ updatePending ? '升级中...' : '确认升级' }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
