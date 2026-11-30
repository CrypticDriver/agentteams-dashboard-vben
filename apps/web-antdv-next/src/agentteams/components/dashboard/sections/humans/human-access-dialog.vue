<script setup lang="ts">
import type { HumanConfigRecord, HumanResponse } from '@/lib/agentteams-api';

import { computed, ref } from 'vue';

import MemberPicker from '@/components/dashboard/sections/shared/member-picker.vue';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useUpdateHuman } from '@/hooks/use-agentteams-mutations';
import { ApiError, formatErrorMessage } from '@/lib/api-error';
import { Shield } from '@lucide/vue';

import {
  PERMISSION_BADGE_CLASSES,
  PERMISSION_LABELS,
  PERMISSION_LEVELS,
} from './human-types';
import { uniqueTeamNames } from './team-access-field';
import TeamAccessField from './team-access-field.vue';

const props = defineProps<{
  canManage: boolean;
  human: HumanResponse;
  onRetryTeams?: () => void;
  open: boolean;
  record: HumanConfigRecord | null;
  teamNames: string[];
  teamsError?: boolean;
  teamsErrorMessage?: string;
  teamsLoading?: boolean;
  workerNames: string[];
}>();

const emit = defineEmits<{
  saved: [];
  'update:open': [open: boolean];
}>();

function recordList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : [];
}

const updateHuman = useUpdateHuman();
const currentLevel = computed(
  () => props.record?.permissionLevel ?? props.human.permissionLevel ?? 2,
);
const currentTeams = computed(() =>
  uniqueTeamNames(
    recordList(props.record?.accessibleTeams ?? props.human.accessibleTeams),
  ),
);
const currentWorkers = computed(() =>
  recordList(props.record?.accessibleWorkers ?? props.human.accessibleWorkers),
);

const level = ref<number>(currentLevel.value);
const teams = ref<string[]>(currentTeams.value);
const workers = ref<string[]>(currentWorkers.value);
const error = ref('');

const changed = computed(
  () =>
    level.value !== currentLevel.value ||
    teams.value.join('|') !== currentTeams.value.join('|') ||
    workers.value.join('|') !== currentWorkers.value.join('|'),
);
const pending = computed(() => updateHuman.isPending.value);
// 列表读不到时不判悬空（保留已有值，不做无依据的拦截）。
const unavailableTeams = computed(() =>
  props.teamsLoading || props.teamsError
    ? []
    : teams.value.filter((name) => !props.teamNames.includes(name)),
);

async function save() {
  if (!props.canManage || pending.value || unavailableTeams.value.length > 0)
    return;
  error.value = '';
  try {
    await updateHuman.mutateAsync({
      name: props.human.name,
      data: {
        permissionLevel: level.value as 1 | 2 | 3,
        accessibleTeams: teams.value,
        accessibleWorkers: workers.value,
      },
    });
    emit('saved');
    emit('update:open', false);
  } catch (error_) {
    const prefix =
      error_ instanceof ApiError && error_.status === 403
        ? '403 无权限：'
        : '保存失败：';
    error.value = `${prefix}${formatErrorMessage(error_)}`;
  }
}
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="(next: boolean) => !pending && emit('update:open', next)"
  >
    <DialogContent class="max-w-[95vw] sm:max-w-lg">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2">
          <Shield class="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          访问与权限 · {{ props.human.name }}
        </DialogTitle>
        <DialogDescription>
          权限档位、可访问团队与可访问 Worker 一次保存；只改这三个字段。
        </DialogDescription>
      </DialogHeader>

      <div class="max-h-[60vh] space-y-4 overflow-y-auto py-1">
        <p
          v-if="!props.canManage"
          role="status"
          class="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting"
        >
          只读（403）：需要 L1 管理员权限（Controller 管理员 token）才能保存。
        </p>
        <p
          v-if="error"
          role="alert"
          class="break-words rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive"
        >
          {{ error }}
        </p>

        <div class="space-y-2">
          <Label for="human-access-level">权限档位</Label>
          <div class="flex flex-wrap items-center gap-2">
            <Select
              :value="String(level)"
              :disabled="!props.canManage || pending"
              @update:value="(value: string) => (level = Number(value))"
            >
              <SelectTrigger id="human-access-level" class="w-[200px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem
                  v-for="item in PERMISSION_LEVELS"
                  :key="item"
                  :value="String(item)"
                >
                  {{ item }} - {{ PERMISSION_LABELS[item] }}
                </SelectItem>
              </SelectContent>
            </Select>
            <Badge
              variant="outline"
              :class="`text-xs ${PERMISSION_BADGE_CLASSES[level] || ''}`"
            >
              L{{ level }}
            </Badge>
          </div>
          <p class="text-xs text-muted-foreground">
            L1 = 管理员（Controller 管理员 token）；L2 = 团队成员；L3 = Worker
            级。
          </p>
        </div>

        <div class="space-y-2">
          <Label for="human-access-teams">可访问团队</Label>
          <TeamAccessField
            trigger-id="human-access-teams"
            :selected="teams"
            :source="{
              names: props.teamNames,
              isLoading: props.teamsLoading,
              isError: props.teamsError,
              errorMessage: props.teamsErrorMessage,
              onRetry: props.onRetryTeams,
            }"
            :disabled="!props.canManage || pending"
            @change="(next: string[]) => (teams = next)"
          />
        </div>

        <div class="space-y-2">
          <Label>可访问 Workers</Label>
          <MemberPicker
            :options="
              props.workerNames.map((name) => ({ value: name, label: name }))
            "
            :selected="workers"
            placeholder="选择 Worker 添加…"
            @add="(name: string) => (workers = [...workers, name])"
            @remove="
              (name: string) =>
                (workers = workers.filter((item) => item !== name))
            "
          />
        </div>
      </div>

      <DialogFooter>
        <Button
          variant="outline"
          class="min-h-11"
          :disabled="pending"
          @click="emit('update:open', false)"
        >
          取消
        </Button>
        <Button
          class="min-h-11"
          :disabled="
            !props.canManage ||
            pending ||
            !changed ||
            unavailableTeams.length > 0
          "
          @click="save()"
        >
          {{ pending ? '保存中…' : '保存' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
