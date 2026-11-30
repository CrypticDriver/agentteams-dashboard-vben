<script setup lang="ts">
import type { CreateHumanRequest } from '@/lib/agentteams-api';

import type { TeamCandidateSource } from './team-access-field';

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

import { PERMISSION_LABELS, PERMISSION_LEVELS } from './human-types';
import TeamAccessField from './team-access-field.vue';

const props = defineProps<{
  isPending: boolean;
  open: boolean;
  teamSource: TeamCandidateSource;
  value: CreateHumanRequest;
}>();

const emit = defineEmits<{
  submit: [];
  'update:open': [open: boolean];
  'update:value': [next: CreateHumanRequest];
}>();

function onChange(next: CreateHumanRequest) {
  emit('update:value', next);
}
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <DialogContent
      class="sm:max-w-lg max-w-[95vw] max-h-[90dvh] overflow-y-auto"
    >
      <DialogHeader>
        <DialogTitle>创建 Human</DialogTitle>
      </DialogHeader>
      <div class="space-y-4 py-4">
        <div class="space-y-2">
          <Label for="human-create-name">名称 *</Label>
          <Input
            id="human-create-name"
            :value="props.value.name"
            placeholder="human-name"
            @update:value="(v: string) => onChange({ ...props.value, name: v })"
          />
        </div>
        <div class="space-y-2">
          <Label for="human-create-display-name">显示名称 *</Label>
          <Input
            id="human-create-display-name"
            :value="props.value.displayName"
            placeholder="用户显示名称"
            @update:value="
              (v: string) => onChange({ ...props.value, displayName: v })
            "
          />
        </div>
        <div class="space-y-2">
          <Label for="human-create-email">邮箱</Label>
          <Input
            id="human-create-email"
            :value="props.value.email || ''"
            placeholder="user@example.com"
            @update:value="
              (v: string) => onChange({ ...props.value, email: v || undefined })
            "
          />
        </div>
        <div class="space-y-2">
          <Label for="human-create-permission">权限等级</Label>
          <!-- CR 标尺（1=管理员 2=团队成员 3=Worker）：默认 2，不默认给管理员 -->
          <Select
            :value="String(props.value.permissionLevel ?? 2)"
            @update:value="
              (v: string) =>
                onChange({
                  ...props.value,
                  permissionLevel: Number(v) as 1 | 2 | 3,
                })
            "
          >
            <SelectTrigger id="human-create-permission" class="w-full">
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
          <Label for="human-create-teams">可访问团队</Label>
          <TeamAccessField
            trigger-id="human-create-teams"
            :selected="props.value.accessibleTeams ?? []"
            :source="props.teamSource"
            @change="
              (next: string[]) =>
                onChange({
                  ...props.value,
                  accessibleTeams: next.length > 0 ? next : undefined,
                })
            "
          />
          <p class="text-xs text-muted-foreground">
            只能选择已存在的团队；Controller 会把人拉入对应团队房间。
          </p>
        </div>
        <div class="space-y-2">
          <Label for="human-create-workers">可访问 Workers（逗号分隔）</Label>
          <Input
            id="human-create-workers"
            :value="props.value.accessibleWorkers?.join(', ') || ''"
            placeholder="worker1, worker2, worker3"
            @update:value="
              (v: string) =>
                onChange({
                  ...props.value,
                  accessibleWorkers: v
                    ? v
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean)
                    : undefined,
                })
            "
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
            !props.value.name || !props.value.displayName || props.isPending
          "
          @click="emit('submit')"
        >
          {{ props.isPending ? '创建中...' : '创建' }}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
</template>
