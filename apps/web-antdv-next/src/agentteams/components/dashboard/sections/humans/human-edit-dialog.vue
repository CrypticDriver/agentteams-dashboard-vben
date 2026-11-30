<script setup lang="ts">
import type { HumanResponse, UpdateHumanRequest } from '@/lib/agentteams-api';

import type { HumanEditDraft } from './human-edit-dialog';
import type { TeamCandidateSource } from './team-access-field';

import { computed, ref, watch } from 'vue';

import InfoTip from '@/components/dashboard/info-tip.vue';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';

import MemberPicker from '../shared/member-picker.vue';
import { buildHumanUpdatePayload, parseNameList } from './human-edit-dialog';
import { PERMISSION_LABELS, PERMISSION_LEVELS } from './human-types';
import TeamAccessField from './team-access-field.vue';

const props = defineProps<{
  human: HumanResponse | null;
  isPending: boolean;
  teams: string[];
  /** 团队候选来源（含加载/失败态）；缺省时只用 teams 列表。 */
  teamSource?: TeamCandidateSource;
  workers: string[];
}>();

const emit = defineEmits<{
  submit: [payload: UpdateHumanRequest];
  'update:open': [open: boolean];
}>();

function toDraft(human: HumanResponse | null): HumanEditDraft {
  return {
    displayName: human?.displayName ?? '',
    email: human?.email ?? '',
    // 无级别时默认 2（团队成员）——与 controller/插件默认一致（不是 1：
    // 1 = 管理员，默认给最高权限是错的）。
    permissionLevel: (human?.permissionLevel ?? 2) as 1 | 2 | 3,
    accessibleTeams: (human?.accessibleTeams ?? []).join(', '),
    accessibleWorkers: (human?.accessibleWorkers ?? []).join(', '),
    note: human?.note ?? '',
  };
}

// Re-sync the draft whenever the target human changes (dialog open/close).
const draft = ref<HumanEditDraft>(toDraft(props.human));
watch(
  () => props.human,
  (human) => {
    draft.value = toDraft(human);
  },
  { flush: 'sync' },
);

// Client-side pre-flight for the server's dangling-reference rejection
// (#1209: missing team/worker → 400 named) — surface it before submit.
// 团队列表读不到时不做悬空判定（不能把"列表不完整"当成"团队不存在"）。
const teamCandidates = computed<TeamCandidateSource>(
  () => props.teamSource ?? { names: props.teams },
);
const missingTeams = computed(() =>
  teamCandidates.value.isLoading || teamCandidates.value.isError
    ? []
    : parseNameList(draft.value.accessibleTeams).filter(
        (t) => !teamCandidates.value.names.includes(t),
      ),
);
const missingWorkers = computed(() =>
  parseNameList(draft.value.accessibleWorkers).filter(
    (w) => !props.workers.includes(w),
  ),
);
const payload = computed<UpdateHumanRequest>(() =>
  props.human ? buildHumanUpdatePayload(props.human, draft.value) : {},
);
const hasChanges = computed(() => Object.keys(payload.value).length > 0);
</script>

<template>
  <Dialog :open="!!props.human" @update:open="emit('update:open', $event)">
    <DialogContent
      class="sm:max-w-lg max-w-[95vw] max-h-[90vh] overflow-y-auto"
    >
      <DialogHeader>
        <DialogTitle>编辑 Human - {{ props.human?.name }}</DialogTitle>
      </DialogHeader>
      <div v-if="props.human" class="space-y-4 py-4">
        <div class="space-y-2">
          <Label>显示名称</Label>
          <Input
            :value="draft.displayName"
            placeholder="用户显示名称"
            @update:value="
              (v: string) => (draft = { ...draft, displayName: v })
            "
          />
        </div>
        <div class="space-y-2">
          <Label>邮箱</Label>
          <Input
            :value="draft.email"
            placeholder="user@example.com"
            @update:value="(v: string) => (draft = { ...draft, email: v })"
          />
        </div>
        <div class="space-y-2">
          <div class="flex items-center gap-1">
            <Label>权限等级</Label>
            <InfoTip label="权限等级说明">
              L1 = 管理员（Controller 管理员 token；Matrix 登录获得 L2）
            </InfoTip>
          </div>
          <Select
            :value="String(draft.permissionLevel)"
            @update:value="
              (v: string) =>
                (draft = { ...draft, permissionLevel: Number(v) as 1 | 2 | 3 })
            "
          >
            <SelectTrigger class="w-full min-w-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem
                v-for="lvl in PERMISSION_LEVELS"
                :key="lvl"
                :value="String(lvl)"
              >
                {{ lvl }} - {{ PERMISSION_LABELS[lvl] }}
              </SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div class="space-y-2">
          <Label for="human-edit-teams">可访问团队（留空 = 清空）</Label>
          <TeamAccessField
            trigger-id="human-edit-teams"
            :selected="parseNameList(draft.accessibleTeams)"
            :source="teamCandidates"
            @change="
              (next: string[]) =>
                (draft = { ...draft, accessibleTeams: next.join(', ') })
            "
          />
        </div>
        <div class="space-y-2">
          <Label>可访问 Workers（留空 = 清空）</Label>
          <MemberPicker
            :options="
              props.workers.map((worker) => ({ value: worker, label: worker }))
            "
            :selected="parseNameList(draft.accessibleWorkers)"
            placeholder="选择 Worker 添加…"
            @add="
              (worker: string) =>
                (draft = {
                  ...draft,
                  accessibleWorkers: [
                    ...parseNameList(draft.accessibleWorkers),
                    worker,
                  ].join(', '),
                })
            "
            @remove="
              (worker: string) =>
                (draft = {
                  ...draft,
                  accessibleWorkers: parseNameList(draft.accessibleWorkers)
                    .filter((name) => name !== worker)
                    .join(', '),
                })
            "
          />
          <p v-if="missingWorkers.length > 0" class="text-xs text-destructive">
            以下 Workers 不存在：{{
              missingWorkers.join('、')
            }}（服务端拒绝悬空引用，请核对后再保存）
          </p>
        </div>
        <div class="space-y-2">
          <Label>备注</Label>
          <Textarea
            :value="draft.note"
            placeholder="备注（可选）"
            :rows="2"
            @update:value="(v: string) => (draft = { ...draft, note: v })"
          />
        </div>
      </div>
      <DialogFooter>
        <Button
          variant="outline"
          class="min-h-11"
          @click="emit('update:open', false)"
        >
          取消
        </Button>
        <Button
          class="min-h-11"
          :disabled="
            !hasChanges ||
            missingTeams.length > 0 ||
            missingWorkers.length > 0 ||
            props.isPending
          "
          @click="emit('submit', payload)"
        >
          {{ props.isPending ? '保存中...' : '保存' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
