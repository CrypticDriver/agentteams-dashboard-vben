<script setup lang="ts">
// 千锻弹窗「模块更新」tab——三平面（团队 / manager / worker，团队面默认
// 当前团队）：发布索引（GET /millforge/index）× 已装注册表（teams/{name}/
// modules、workers|managers/{name}/plugins）。每个模块一行：状态标签
// （可更新 / 已是最新 / 版本不一致）+ 单个版本下拉 + 单个安装/更新按钮
// （不逐版本堆按钮）。安装复用 Controller 现有 install 端点，执行前二次确认。
// 旧 Controller 无该读端点（404/405）→ 该平面显示「控制器不支持」，不影响其它 tab。
//
// CodingCLI 桥（qwenpaw-qwencode-bridge / pluginId qwen-code-bridge）不在此面：
// 它只服务 QwenPaw × QwenCode，安装/更新入口固定在 CodingCLI → QwenCode 卡，
// 索引里有也要过滤掉，避免同一模块两处入口版本打架。

import type { ModuleInstallRequest } from '@/lib/agentteams-api';

import type {
  PendingInstall,
  ReleaseChannel,
  TargetKind,
} from './millforge-modules-tab';

import { computed, ref, shallowRef } from 'vue';

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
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
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { toast } from '@/core/toast';
import { useManagers } from '@/hooks/use-agentteams-managers';
import { useTeams } from '@/hooks/use-agentteams-teams';
import { useWorkers } from '@/hooks/use-agentteams-workers';
import { agentteamsApi } from '@/lib/agentteams-api';
import { formatErrorMessage } from '@/lib/api-error';
import { indexModules, moduleInstallDirection } from '@/lib/module-updates';
import { isCodingCliBridgeModule } from '@/lib/qwen-code-bridge';
import { AlertCircle, Loader2, RefreshCw } from '@lucide/vue';
import { useQuery, useQueryClient } from '@tanstack/vue-query';

import {
  CHANNELS,
  isUnsupported,
  loadInstalled,
  TARGET_LABELS,
} from './millforge-modules-tab';
import ModuleRow from './millforge-modules-tab-module-row.vue';

const props = defineProps<{
  canInstall: boolean;
  /** 团队面默认目标（团队抽屉 = 当前团队）。 */
  defaultTeam: string;
}>();

const TARGET_KINDS = Object.keys(TARGET_LABELS) as TargetKind[];

const queryClient = useQueryClient();
const channel = ref<ReleaseChannel>('beta');
const targetKind = ref<TargetKind>('team');
const teamName = ref(props.defaultTeam);
const workerName = ref('');
const managerName = ref('');
const pending = shallowRef<null | PendingInstall>(null);
const installing = ref(false);

const { data: teams } = useTeams();
const { data: workers } = useWorkers();
const { data: managers } = useManagers();

const teamOptions = computed(() =>
  (teams.value ?? [])
    .map((team) => team.name)
    .toSorted((a, b) => a.localeCompare(b)),
);
const workerOptions = computed(() =>
  (workers.value ?? [])
    .map((worker) => worker.name)
    .toSorted((a, b) => a.localeCompare(b)),
);
const managerOptions = computed(() =>
  (managers.value ?? [])
    .map((manager) => manager.name)
    .toSorted((a, b) => a.localeCompare(b)),
);

// 团队面默认当前团队；列表里没有该团队时仍用它（抽屉来源即团队 CR）。
const target = computed(() => {
  if (targetKind.value === 'team') return teamName.value;
  return targetKind.value === 'worker' ? workerName.value : managerName.value;
});
const targetOptions = computed(() => {
  if (targetKind.value === 'team') return teamOptions.value;
  return targetKind.value === 'worker'
    ? workerOptions.value
    : managerOptions.value;
});

const {
  data: indexData,
  error: indexError,
  isError: indexIsError,
  isFetching: indexFetching,
  isLoading: indexLoading,
  refetch: refetchIndex,
} = useQuery({
  queryKey: computed(() => ['millforge-index', channel.value]),
  queryFn: () =>
    agentteamsApi.getMillforgeIndex({
      source: 'github',
      channel: channel.value,
    }),
  retry: 1,
  staleTime: 60_000,
});

const {
  data: installedData,
  error: installedError,
  isError: installedIsError,
  isFetching: installedFetching,
  refetch: refetchInstalled,
} = useQuery({
  queryKey: computed(() => [
    'module-installed',
    targetKind.value,
    target.value,
  ]),
  queryFn: () => loadInstalled(targetKind.value, target.value),
  enabled: computed(() => !!target.value),
  retry: 1,
});

const installed = computed(() =>
  (installedData.value ?? []).filter(
    (row) => !isCodingCliBridgeModule(row.module),
  ),
);
const entries = computed(() =>
  indexModules(indexData.value).filter(
    (entry) => !isCodingCliBridgeModule(entry.module, entry.pluginId),
  ),
);

const rows = computed(() => {
  const byKey = new Map(
    installed.value.map((row) => [row.module, row] as const),
  );
  return entries.value.map((entry) => ({
    entry,
    rawEntry: indexData.value?.modules?.[entry.module],
    installed: byKey.get(entry.module) ?? byKey.get(entry.pluginId),
  }));
});

const unmatched = computed(() =>
  installed.value.filter(
    (row) =>
      !entries.value.some(
        (entry) => entry.module === row.module || entry.pluginId === row.module,
      ),
  ),
);

async function runInstall() {
  const current = pending.value;
  const name = target.value;
  if (!current || !name) return;
  installing.value = true;
  try {
    const body: ModuleInstallRequest = {
      module: current.entry.module,
      source: 'github',
      channel: channel.value,
      version: current.version,
    };
    let result;
    if (targetKind.value === 'team') {
      result = await agentteamsApi.installTeamModule(
        name,
        current.entry.module,
        body,
      );
    } else if (targetKind.value === 'worker') {
      result = await agentteamsApi.installWorkerPlugin(name, body);
    } else {
      result = await agentteamsApi.installManagerPlugin(name, body);
    }
    const memberCount = result.updated?.length ?? 0;
    toast.success(
      `模块「${current.entry.module}」已更新${memberCount > 0 ? `（${memberCount} 个成员）` : ''}`,
    );
    pending.value = null;
    await queryClient.invalidateQueries({ queryKey: ['module-installed'] });
  } catch (error) {
    toast.error(`模块更新失败：${formatErrorMessage(error)}`);
  } finally {
    installing.value = false;
  }
}

const indexUnsupported = computed(() => isUnsupported(indexError.value));
const installedUnsupported = computed(() =>
  isUnsupported(installedError.value),
);
const anyFetching = computed(
  () => indexFetching.value || installedFetching.value,
);

function onChannelChange(value: string) {
  channel.value = value as ReleaseChannel;
}

function onTargetKindChange(value: string) {
  targetKind.value = value as TargetKind;
}

function onTargetChange(value: string) {
  if (targetKind.value === 'team') teamName.value = value;
  else if (targetKind.value === 'worker') workerName.value = value;
  else managerName.value = value;
}

function refreshAll() {
  void refetchIndex();
  void refetchInstalled();
}

function onStart(next: PendingInstall) {
  pending.value = next;
}

function onPendingOpenChange(open: boolean) {
  if (!open && !installing.value) pending.value = null;
}

function onConfirm(event: MouseEvent) {
  event.preventDefault();
  void runInstall();
}
</script>

<template>
  <div class="space-y-3" data-testid="millforge-modules-tab">
    <div class="flex flex-wrap items-end gap-2">
      <div class="space-y-1">
        <Label class="text-xs">发布通道</Label>
        <Select :value="channel" @update:value="onChannelChange">
          <SelectTrigger class="h-8 w-24 text-xs" aria-label="发布通道">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="value in CHANNELS"
              :key="value"
              :value="value"
              class="text-xs"
            >
              {{ value }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div class="space-y-1">
        <Label class="text-xs">目标类型</Label>
        <Select :value="targetKind" @update:value="onTargetKindChange">
          <SelectTrigger class="h-8 w-28 text-xs" aria-label="目标类型">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="kind in TARGET_KINDS"
              :key="kind"
              :value="kind"
              class="text-xs"
            >
              {{ TARGET_LABELS[kind] }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div class="space-y-1">
        <Label class="text-xs">{{ TARGET_LABELS[targetKind] }}</Label>
        <Select
          :value="target || undefined"
          :disabled="targetOptions.length === 0"
          @update:value="onTargetChange"
        >
          <SelectTrigger
            class="h-8 w-44 text-xs"
            :aria-label="TARGET_LABELS[targetKind]"
          >
            <SelectValue
              :placeholder="
                targetOptions.length === 0 ? '暂无可选目标' : '选择目标'
              "
            />
          </SelectTrigger>
          <SelectContent>
            <SelectItem
              v-for="name in targetOptions"
              :key="name"
              :value="name"
              class="text-xs"
            >
              {{ name }}
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Button
        variant="outline"
        size="sm"
        class="h-8 text-xs"
        :disabled="anyFetching"
        @click="refreshAll"
      >
        <RefreshCw
          class="size-3.5"
          :class="anyFetching ? 'animate-spin' : ''"
          aria-hidden="true"
        />
        刷新
      </Button>
    </div>

    <p
      v-if="indexLoading"
      class="flex items-center gap-1.5 text-xs text-muted-foreground"
    >
      <Loader2 class="size-3 animate-spin" aria-hidden="true" />
      正在读取发布索引…
    </p>

    <Alert
      v-if="indexIsError"
      :variant="indexUnsupported ? 'default' : 'destructive'"
      class="py-2"
    >
      <AlertCircle class="size-4" aria-hidden="true" />
      <AlertTitle>
        {{ indexUnsupported ? '控制器不支持' : '发布索引读取失败' }}
      </AlertTitle>
      <AlertDescription class="flex flex-wrap items-center gap-2 text-xs">
        <span>
          {{
            indexUnsupported
              ? '当前 Controller 未提供 /millforge/index（404/405）——升级 Controller 后可用。'
              : formatErrorMessage(indexError)
          }}
        </span>
        <Button
          variant="outline"
          size="sm"
          class="h-7 text-xs"
          @click="void refetchIndex()"
        >
          重试
        </Button>
      </AlertDescription>
    </Alert>

    <Alert
      v-if="installedIsError"
      :variant="installedUnsupported ? 'default' : 'destructive'"
      class="py-2"
    >
      <AlertCircle class="size-4" aria-hidden="true" />
      <AlertTitle>
        {{ installedUnsupported ? '控制器不支持' : '已安装模块读取失败' }}
      </AlertTitle>
      <AlertDescription class="flex flex-wrap items-center gap-2 text-xs">
        <span>
          {{
            installedUnsupported
              ? `当前 Controller 未提供 ${TARGET_LABELS[targetKind]} 模块读端点（404/405）——升级 Controller 后可用。`
              : formatErrorMessage(installedError)
          }}
        </span>
        <Button
          variant="outline"
          size="sm"
          class="h-7 text-xs"
          @click="void refetchInstalled()"
        >
          重试
        </Button>
      </AlertDescription>
    </Alert>

    <p v-if="!target" class="text-xs text-muted-foreground">
      请选择一个目标以查看已安装版本。
    </p>

    <div v-if="!indexLoading && !indexIsError" class="space-y-2">
      <p v-if="rows.length === 0" class="text-xs text-muted-foreground">
        索引中暂无模块
      </p>
      <ModuleRow
        v-for="row in rows"
        :key="row.entry.module"
        :entry="row.entry"
        :raw-entry="row.rawEntry"
        :installed="row.installed"
        :can-install="props.canInstall"
        @start="onStart"
      />
      <div v-if="unmatched.length > 0" class="space-y-1 pt-1">
        <p class="text-xs text-muted-foreground">索引外的已安装模块（只读）</p>
        <div class="flex flex-wrap gap-1">
          <Badge
            v-for="row in unmatched"
            :key="row.module"
            variant="outline"
            class="font-mono text-xs"
          >
            {{ row.module
            }}{{ row.versions.length > 0 ? `@${row.versions.join('/')}` : '' }}
          </Badge>
        </div>
      </div>
    </div>

    <AlertDialog :open="!!pending" @update:open="onPendingOpenChange">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {{
              pending
                ? `${moduleInstallDirection(pending.version, pending.currentVersion) === 'install' ? '安装' : '更新'} ${pending.entry.module}`
                : '确认更新模块'
            }}
          </AlertDialogTitle>
          <!-- 这一段不交给格式化：行内 span 前后紧贴文本（与原版文本逐字一致），自动折行会拆开闭合标签并与 vue/html-closing-bracket-newline 互相改写。 -->
          <!-- prettier-ignore -->
          <AlertDialogDescription>将把{{ TARGET_LABELS[targetKind] }}「{{ target }}」的模块<span class="font-mono"> {{ pending?.entry.module }} </span>从 {{ pending?.installedLabel ?? '未安装' }} 更新到<span class="font-mono"> {{ pending?.version }} </span>（{{ channel }} 通道）。更新会下载并校验发布包，然后推送到目标运行时。</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel :disabled="installing">取消</AlertDialogCancel>
          <AlertDialogAction :disabled="installing" @click="onConfirm">
            <Loader2
              v-if="installing"
              class="mr-1 size-4 animate-spin"
              aria-hidden="true"
            />
            确认更新
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
