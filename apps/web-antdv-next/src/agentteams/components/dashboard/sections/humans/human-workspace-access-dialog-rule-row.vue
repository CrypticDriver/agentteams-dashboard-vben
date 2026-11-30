<script setup lang="ts">
import type {
  AccessIssue,
  AccessMode,
  WorkspaceAccessRule,
} from '@/lib/workspace-access';

import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Trash2 } from '@lucide/vue';

import {
  GRANT_MODES,
  issueText,
  modeLabel,
  RESTRICTION_MODES,
} from './human-workspace-access-dialog';
import PathChips from './human-workspace-access-dialog-path-chips.vue';

const props = defineProps<{
  disabled: boolean;
  humanName: string;
  issues: AccessIssue[];
  list: 'grants' | 'restrictions';
  rule: WorkspaceAccessRule;
  teamNames: string[];
}>();

const emit = defineEmits<{
  change: [next: WorkspaceAccessRule];
  remove: [];
}>();

const modes = computed(() =>
  props.list === 'grants' ? GRANT_MODES : RESTRICTION_MODES,
);
const teams = computed(() =>
  props.rule.team && !props.teamNames.includes(props.rule.team)
    ? [...props.teamNames, props.rule.team]
    : props.teamNames,
);
</script>

<template>
  <div class="space-y-2 rounded-md border border-dashed p-2.5">
    <div class="flex flex-wrap items-center gap-1.5">
      <Select
        v-if="teams.length > 0"
        :value="props.rule.team || undefined"
        :disabled="props.disabled"
        @update:value="
          (value: string) => emit('change', { ...props.rule, team: value })
        "
      >
        <SelectTrigger class="w-[170px]" aria-label="团队">
          <SelectValue placeholder="团队" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem v-for="name in teams" :key="name" :value="name">
            {{ name }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Input
        v-else
        :value="props.rule.team"
        aria-label="团队（自由输入）"
        placeholder="团队名（自由输入）"
        class="w-[170px]"
        :disabled="props.disabled"
        @update:value="
          (value: string) => emit('change', { ...props.rule, team: value })
        "
      />
      <Select
        :value="props.rule.mode"
        :disabled="props.disabled"
        @update:value="
          (value: string) =>
            emit('change', { ...props.rule, mode: value as AccessMode })
        "
      >
        <SelectTrigger class="w-[110px]" aria-label="模式">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem v-for="mode in modes" :key="mode" :value="mode">
            {{ modeLabel(mode) }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Button
        variant="ghost"
        size="icon"
        class="ml-auto min-h-11 min-w-11 text-destructive hover:text-destructive"
        aria-label="删除规则"
        :disabled="props.disabled"
        @click="emit('remove')"
      >
        <Trash2 class="h-3.5 w-3.5" aria-hidden="true" />
      </Button>
    </div>
    <PathChips
      :paths="props.rule.paths"
      :disabled="props.disabled"
      :human-name="props.humanName"
      @change="(paths: string[]) => emit('change', { ...props.rule, paths })"
    />
    <div v-if="props.issues.length > 0" class="space-y-0.5">
      <p
        v-for="(issue, index) in props.issues"
        :key="index"
        class="text-xs text-destructive"
      >
        {{ issueText(issue) }}
      </p>
    </div>
  </div>
</template>
