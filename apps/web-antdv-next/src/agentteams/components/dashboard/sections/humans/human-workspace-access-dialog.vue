<script setup lang="ts">
import type { HumanConfigRecord } from '@/lib/agentteams-api';
import type {
  WorkspaceAccess,
  WorkspaceAccessRule,
} from '@/lib/workspace-access';

import { computed, ref } from 'vue';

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
import { toast } from '@/core/toast';
import { agentteamsApi } from '@/lib/agentteams-api';
import { ApiError, formatErrorMessage } from '@/lib/api-error';
import {
  buildWorkspaceAccessPayload,
  extractWorkspaceAccess,
  MAX_PATHS_PER_RULE,
  MAX_RULES_PER_LIST,
  validateAccess,
} from '@/lib/workspace-access';
import { DoorOpen, Plus } from '@lucide/vue';

import { issueText } from './human-workspace-access-dialog';
import RuleRow from './human-workspace-access-dialog-rule-row.vue';
import TeamSourceNotice from './team-access-field-notice.vue';

type RuleListKind = 'grants' | 'restrictions';

const props = defineProps<{
  canManage: boolean;
  defaultTeams: string[];
  humanName: string;
  onRetryTeams?: () => void;
  open: boolean;
  record: HumanConfigRecord | null;
  teamNames: string[];
  teamsError?: boolean;
  teamsErrorMessage?: string;
  teamsLoading?: boolean;
}>();

const emit = defineEmits<{
  saved: [];
  'update:open': [open: boolean];
}>();

const LISTS: RuleListKind[] = ['grants', 'restrictions'];

const draft = ref<WorkspaceAccess>(
  extractWorkspaceAccess(props.record) ?? { grants: [], restrictions: [] },
);
const dirty = ref(false);
const busy = ref(false);
const error = ref('');
const warning = ref('');

// 团队列表读不到时不做 unknown_team 判定（缓存不完整 ≠ 团队不存在）。
const teamCatalog = computed(() => {
  if (props.teamsLoading || props.teamsError) return null;
  return props.teamNames.length > 0 ? props.teamNames : null;
});
const issues = computed(() => validateAccess(draft.value, teamCatalog.value));

function rulesOf(list: RuleListKind): WorkspaceAccessRule[] {
  return (
    (list === 'grants' ? draft.value.grants : draft.value.restrictions) ?? []
  );
}

function listIssues(list: RuleListKind) {
  return issues.value.filter(
    (issue) => issue.list === list && issue.index === -1,
  );
}

function setList(list: RuleListKind, rules: WorkspaceAccessRule[]) {
  dirty.value = true;
  draft.value = { ...draft.value, [list]: rules };
}

async function save() {
  if (!props.canManage || busy.value || issues.value.length > 0) return;
  busy.value = true;
  error.value = '';
  warning.value = '';
  try {
    const result = await agentteamsApi.saveHumanWorkspaceAccess(
      props.humanName,
      draft.value,
    );
    const submitted = buildWorkspaceAccessPayload(draft.value);
    if (result.verified || Object.keys(submitted).length === 0) {
      toast.success('工作区访问已保存');
      emit('saved');
      emit('update:open', false);
    } else {
      emit('saved');
      warning.value =
        '已提交保存，但控制器未回读 workspaceAccess（旧版本不支持或新版本不回显），请核对控制器版本。';
    }
  } catch (error_) {
    const prefix =
      error_ instanceof ApiError && error_.status === 403
        ? '403 无权限：'
        : '保存失败：';
    error.value = `${prefix}${formatErrorMessage(error_)}`;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <Dialog
    :open="props.open"
    @update:open="(next: boolean) => !busy && emit('update:open', next)"
  >
    <DialogContent class="max-w-[95vw] sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle class="flex items-center gap-2">
          <DoorOpen class="h-4 w-4 text-muted-foreground" aria-hidden="true" />
          工作区访问 · {{ props.humanName }}
        </DialogTitle>
        <DialogDescription>
          只修改 spec.workspaceAccess；路径必须在 files/ 下，支持 *（单段）与
          **（多段），每规则至多
          {{ MAX_PATHS_PER_RULE }}
          条。可手输或用「浏览…」选目录。保存后 re-GET 验证。
        </DialogDescription>
      </DialogHeader>

      <div class="max-h-[62vh] space-y-3 overflow-y-auto py-1">
        <p
          v-if="!props.canManage"
          role="status"
          class="rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting"
        >
          只读（403）：需要 L1 管理员权限才能修改工作区访问。
        </p>
        <p
          v-if="error"
          role="alert"
          class="break-words rounded-md border border-destructive/30 bg-destructive/5 p-2 text-xs text-destructive"
        >
          {{ error }}
        </p>
        <p
          v-if="warning"
          role="status"
          class="break-words rounded-md border border-status-waiting/30 bg-status-waiting/5 p-2 text-xs text-status-waiting"
        >
          {{ warning }}
        </p>

        <TeamSourceNotice
          v-if="
            props.teamsError ||
            (props.teamsLoading && props.teamNames.length > 0)
          "
          :source="{
            names: props.teamNames,
            isLoading: props.teamsLoading,
            isError: props.teamsError,
            errorMessage: props.teamsErrorMessage,
            onRetry: props.onRetryTeams,
          }"
        />

        <div class="space-y-1.5 rounded-lg border p-3">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-xs font-semibold">默认访问</span>
            <Badge variant="outline" class="text-xs">读写 files/**</Badge>
          </div>
          <div class="flex flex-wrap gap-1">
            <template v-if="props.defaultTeams.length > 0">
              <Badge
                v-for="name in props.defaultTeams"
                :key="name"
                variant="secondary"
                class="text-xs"
              >
                {{ name }}
              </Badge>
            </template>
            <span v-else class="text-xs text-muted-foreground">
              无默认团队（无成员关系且未配置 accessibleTeams）
            </span>
          </div>
          <p class="text-xs text-muted-foreground">
            默认访问由成员关系派生，不写字段；限制规则优先于授予规则。
          </p>
        </div>

        <div
          v-for="list in LISTS"
          :key="list"
          class="space-y-2 rounded-lg border p-3"
        >
          <div class="flex flex-wrap items-baseline gap-2">
            <span class="text-xs font-semibold">
              {{ list === 'grants' ? '授予规则' : '限制规则' }}
            </span>
            <span class="text-xs text-muted-foreground">
              {{
                list === 'grants'
                  ? '为非成员团队加授 files/** 访问'
                  : '收窄默认范围（none = 撤销 / read = 降级）'
              }}
            </span>
          </div>
          <p
            v-if="rulesOf(list).length === 0"
            class="rounded-md border border-dashed p-2 text-xs text-muted-foreground"
          >
            未配置（{{ list === 'grants' ? '继承默认' : '不收窄' }}）
          </p>
          <RuleRow
            v-for="(rule, index) in rulesOf(list)"
            :key="index"
            :rule="rule"
            :list="list"
            :team-names="props.teamNames"
            :human-name="props.humanName"
            :disabled="!props.canManage || busy"
            :issues="
              issues.filter(
                (issue) => issue.list === list && issue.index === index,
              )
            "
            @change="
              (next: WorkspaceAccessRule) =>
                setList(
                  list,
                  rulesOf(list).map((item, i) => (i === index ? next : item)),
                )
            "
            @remove="
              setList(
                list,
                rulesOf(list).filter((_, i) => i !== index),
              )
            "
          />
          <p
            v-for="(issue, index) in listIssues(list)"
            :key="index"
            class="text-xs text-destructive"
          >
            {{ issueText(issue) }}
          </p>
          <Button
            variant="outline"
            class="min-h-11"
            :disabled="
              !props.canManage ||
              busy ||
              rulesOf(list).length >= MAX_RULES_PER_LIST
            "
            @click="
              setList(list, [
                ...rulesOf(list),
                {
                  team: '',
                  paths: [],
                  mode: list === 'grants' ? 'read' : 'none',
                },
              ])
            "
          >
            <Plus class="mr-1 h-3.5 w-3.5" aria-hidden="true" />
            {{ list === 'grants' ? '添加授予规则' : '添加限制规则' }}
          </Button>
        </div>
      </div>

      <DialogFooter>
        <Button
          variant="outline"
          class="min-h-11"
          :disabled="busy"
          @click="emit('update:open', false)"
        >
          取消
        </Button>
        <Button
          class="min-h-11"
          :disabled="!props.canManage || busy || issues.length > 0 || !dirty"
          @click="void save()"
        >
          {{ busy ? '保存中…' : '保存' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
