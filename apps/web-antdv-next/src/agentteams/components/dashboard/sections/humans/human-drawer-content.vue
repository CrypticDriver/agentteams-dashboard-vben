<script setup lang="ts">
import type { HumanConfigRecord, HumanResponse } from '@/lib/agentteams-api';

import { computed, ref } from 'vue';

import CopyButton from '@/components/dashboard/copy-button.vue';
import PhaseBadge from '@/components/dashboard/phase-badge.vue';
import StatusDot from '@/components/dashboard/status-dot.vue';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useDeleteHuman } from '@/hooks/use-agentteams-mutations';
import { agentteamsApi } from '@/lib/agentteams-api';
import { draftFromHumanRecord } from '@/lib/model-access';
import { formatQuotaValue } from '@/lib/quota-edit';
import { extractWorkspaceAccess } from '@/lib/workspace-access';
import { Brain, DoorOpen, HardDrive, Shield, Trash2 } from '@lucide/vue';
import { useQuery, useQueryClient } from '@tanstack/vue-query';

import HumanAccessDialog from './human-access-dialog.vue';
import HumanDeleteDialog from './human-delete-dialog.vue';
import CardButton from './human-drawer-card-button.vue';
import InfoRow from './human-drawer-info-row.vue';
import HumanModelAccessDialog from './human-model-access-dialog.vue';
import HumanQuotaDialog from './human-quota-dialog.vue';
import { PERMISSION_BADGE_CLASSES, PERMISSION_LABELS } from './human-types';
import HumanWorkspaceAccessDialog from './human-workspace-access-dialog.vue';

const props = defineProps<{
  human: HumanResponse;
  onRetryTeams?: () => void;
  teams: { humanMembers?: string[]; name: string }[];
  teamsError?: boolean;
  teamsErrorMessage?: string;
  teamsLoading?: boolean;
  userLevel: number;
  workers: { name: string }[];
}>();

const emit = defineEmits<{
  deleted: [];
  'update:open': [open: boolean];
}>();

const queryClient = useQueryClient();
const deleteHuman = useDeleteHuman();
const { isPending: deletePending } = deleteHuman;
const canManage = computed(() => props.userLevel >= 3);

const accessOpen = ref(false);
const quotaOpen = ref(false);
const modelOpen = ref(false);
const workspaceOpen = ref(false);
const deleteOpen = ref(false);

const configQuery = useQuery({
  queryKey: computed(() => ['agentteams-human-config', props.human.name]),
  queryFn: () => agentteamsApi.getHumanConfig(props.human.name),
  retry: false,
  gcTime: 0,
});
const quotaQuery = useQuery({
  queryKey: computed(() => ['agentteams-human-quota', props.human.name]),
  queryFn: () => agentteamsApi.getHumanQuota(props.human.name),
  retry: false,
  gcTime: 0,
});

const record = computed<HumanConfigRecord | null>(
  () => configQuery.data.value ?? props.human,
);
const teamNames = computed(() => props.teams.map((team) => team.name));
const workerNames = computed(() => props.workers.map((worker) => worker.name));
const defaultTeams = computed(() => {
  const membership = props.teams
    .filter((team) => (team.humanMembers ?? []).includes(props.human.name))
    .map((team) => team.name);
  return [
    ...new Set([...(record.value?.accessibleTeams ?? []), ...membership]),
  ];
});

const level = computed(() => record.value?.permissionLevel ?? 2);
const accessibleTeams = computed(() => record.value?.accessibleTeams ?? []);
const accessibleWorkers = computed(() => record.value?.accessibleWorkers ?? []);
const modelScopes = computed(() => draftFromHumanRecord(record.value).scopes);
const workspaceAccess = computed(() => extractWorkspaceAccess(record.value));
const grants = computed(() => workspaceAccess.value?.grants?.length ?? 0);
const restrictions = computed(
  () => workspaceAccess.value?.restrictions?.length ?? 0,
);

const configReady = computed(() => !!configQuery.data.value);
const configFailed = computed(() => configQuery.isError.value);
function openConfigDialog(open: () => void) {
  if (configFailed.value) {
    void configQuery.refetch();
    return;
  }
  if (!configReady.value) return;
  open();
}

const quota = computed(() => quotaQuery.data.value);
const quotaSubtitle = computed(() => {
  if (quotaQuery.isError.value) return '配额读取失败（点开重试）';
  if (quotaQuery.isLoading.value) return '读取中…';
  const current = quota.value;
  if (!current) return '未读取';
  return current.quotaBytes === null
    ? `无限制 · 已用 ${formatQuotaValue(current.usedBytes)}`
    : `已用 ${formatQuotaValue(current.usedBytes)} / 上限 ${formatQuotaValue(current.quotaBytes)}`;
});
const modelSubtitle = computed(() => {
  if (configFailed.value) return '读取失败（点开重试）';
  if (configQuery.isLoading.value) return '读取中…';
  return modelScopes.value.length > 0
    ? `${modelScopes.value.length} 个作用域`
    : '未配置（fail-closed）';
});
const workspaceSubtitle = computed(() => {
  if (configFailed.value) return '读取失败（点开重试）';
  if (configQuery.isLoading.value) return '读取中…';
  return grants.value || restrictions.value
    ? `授予 ${grants.value} 条 · 限制 ${restrictions.value} 条`
    : '未配置（继承默认）';
});

function refreshConfig() {
  void queryClient.invalidateQueries({
    queryKey: ['agentteams-human-config', props.human.name],
  });
}

function handleDelete() {
  deleteHuman.mutate(props.human.name, {
    onSuccess: () => {
      deleteOpen.value = false;
      emit('update:open', false);
      emit('deleted');
    },
  });
}

function openQuota() {
  if (quotaQuery.isError.value) void quotaQuery.refetch();
  quotaOpen.value = true;
}
</script>

<template>
  <Sheet open @update:open="(next: boolean) => emit('update:open', next)">
    <SheetContent
      side="right"
      class="w-full gap-0 overflow-x-hidden p-0 sm:max-w-[480px]"
    >
      <SheetHeader class="border-b pr-12">
        <div class="flex items-start gap-2.5">
          <Avatar class="size-9 shrink-0">
            <AvatarFallback class="text-sm">
              {{ props.human.name.slice(0, 1).toUpperCase() }}
            </AvatarFallback>
          </Avatar>
          <div class="min-w-0 flex-1">
            <SheetTitle class="flex flex-wrap items-center gap-1.5 text-base">
              <span>编辑人员</span>
              <Badge
                variant="outline"
                :class="`text-xs ${PERMISSION_BADGE_CLASSES[level] || ''}`"
              >
                {{ PERMISSION_LABELS[level] || `L${level}` }}
              </Badge>
            </SheetTitle>
            <SheetDescription class="mt-1 flex flex-wrap items-center gap-2">
              <span class="min-w-0 truncate font-medium text-foreground">
                {{ props.human.name }}
              </span>
              <StatusDot :phase="props.human.phase" />
              <PhaseBadge kind="human" :phase="props.human.phase" />
              <span class="min-w-0 break-all font-mono">
                {{ props.human.matrixUserID || '无 Matrix 用户' }}
              </span>
            </SheetDescription>
          </div>
        </div>
      </SheetHeader>

      <div
        class="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden px-4 py-4"
      >
        <section
          class="space-y-1.5 rounded-lg border p-3"
          aria-label="基本信息"
        >
          <InfoRow label="显示名称">
            {{ props.human.displayName || '-' }}
          </InfoRow>
          <InfoRow label="邮箱">{{ props.human.email || '-' }}</InfoRow>
          <InfoRow label="备注">{{ props.human.note || '-' }}</InfoRow>
          <InfoRow label="房间">
            {{ props.human.rooms?.length ?? 0 }} 个
          </InfoRow>
          <InfoRow v-if="props.human.initialPassword" label="初始密码">
            <span class="inline-flex min-w-0 items-center gap-1">
              <span class="truncate font-mono">
                {{ props.human.initialPassword }}
              </span>
              <CopyButton :text="props.human.initialPassword" />
            </span>
          </InfoRow>
        </section>

        <p
          v-if="!canManage"
          role="status"
          class="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting"
        >
          只读（403）：配置人员需要 L1 管理员（Controller 管理员 token）。
        </p>

        <div class="space-y-2">
          <CardButton
            title="访问与权限"
            :subtitle="`L${level} · 团队 ${accessibleTeams.length} · Worker ${accessibleWorkers.length}`"
            :disabled="!canManage"
            @click="accessOpen = true"
          >
            <template #icon>
              <Shield class="h-4 w-4" aria-hidden="true" />
            </template>
          </CardButton>
          <CardButton
            title="工作区容量配额"
            :subtitle="quotaSubtitle"
            @click="openQuota"
          >
            <template #icon>
              <HardDrive class="h-4 w-4" aria-hidden="true" />
            </template>
          </CardButton>
          <CardButton
            title="模型授权"
            :subtitle="modelSubtitle"
            :disabled="!canManage"
            @click="openConfigDialog(() => (modelOpen = true))"
          >
            <template #icon>
              <Brain class="h-4 w-4" aria-hidden="true" />
            </template>
          </CardButton>
          <CardButton
            title="工作区访问"
            :subtitle="workspaceSubtitle"
            :disabled="!canManage"
            @click="openConfigDialog(() => (workspaceOpen = true))"
          >
            <template #icon>
              <DoorOpen class="h-4 w-4" aria-hidden="true" />
            </template>
          </CardButton>
        </div>

        <section
          class="space-y-2 rounded-lg border border-destructive/30 p-3"
          aria-label="危险区"
        >
          <p class="text-xs font-semibold text-destructive">危险区</p>
          <Button
            variant="outline"
            class="min-h-11 w-full justify-start text-destructive hover:text-destructive"
            :disabled="!canManage"
            @click="deleteOpen = true"
          >
            <Trash2 class="mr-1.5 h-4 w-4" aria-hidden="true" />
            删除人员
          </Button>
          <p class="text-xs text-muted-foreground">
            删除 Human CR：Matrix 账号停用并离开全部房间；文件区保留。不可撤销。
          </p>
        </section>
      </div>
    </SheetContent>
  </Sheet>

  <HumanAccessDialog
    v-if="accessOpen"
    open
    :human="props.human"
    :record="record"
    :team-names="teamNames"
    :worker-names="workerNames"
    :teams-loading="props.teamsLoading"
    :teams-error="props.teamsError"
    :teams-error-message="props.teamsErrorMessage"
    :on-retry-teams="props.onRetryTeams"
    :can-manage="canManage"
    @update:open="(next: boolean) => !next && (accessOpen = false)"
    @saved="refreshConfig"
  />
  <HumanQuotaDialog
    v-if="quotaOpen"
    open
    :human-name="props.human.name"
    :quota="quota ?? null"
    :can-manage="canManage"
    @update:open="(next: boolean) => !next && (quotaOpen = false)"
    @saved="void quotaQuery.refetch()"
  />
  <HumanModelAccessDialog
    v-if="modelOpen"
    open
    :human-name="props.human.name"
    :record="record"
    :can-manage="canManage"
    @update:open="(next: boolean) => !next && (modelOpen = false)"
    @saved="refreshConfig"
  />
  <HumanWorkspaceAccessDialog
    v-if="workspaceOpen"
    open
    :human-name="props.human.name"
    :record="record"
    :team-names="teamNames"
    :default-teams="defaultTeams"
    :teams-loading="props.teamsLoading"
    :teams-error="props.teamsError"
    :teams-error-message="props.teamsErrorMessage"
    :on-retry-teams="props.onRetryTeams"
    :can-manage="canManage"
    @update:open="(next: boolean) => !next && (workspaceOpen = false)"
    @saved="refreshConfig"
  />
  <HumanDeleteDialog
    v-if="deleteOpen"
    open
    :human-name="props.human.name"
    :is-pending="deletePending"
    @update:open="(next: boolean) => !next && (deleteOpen = false)"
    @confirm="handleDelete"
  />
</template>
