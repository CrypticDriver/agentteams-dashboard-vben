<script setup lang="ts">
import type { TeamCandidateSource } from './team-access-field';

import { computed } from 'vue';

import MemberPicker from '@/components/dashboard/sections/shared/member-picker.vue';
import { Button } from '@/components/ui/button';

import { uniqueTeamNames } from './team-access-field';
import TeamSourceNotice from './team-access-field-notice.vue';

/**
 * 可访问团队字段：候选 chips 多选（无逗号手输），悬空团队名保留可见
 * 并给出明确移除动作，而不是静默丢弃。
 */
const props = withDefaults(
  defineProps<{
    disabled?: boolean;
    selected: string[];
    source: TeamCandidateSource;
    triggerId?: string;
    triggerLabel?: string;
  }>(),
  {
    disabled: false,
    triggerId: undefined,
    triggerLabel: '可访问团队',
  },
);

const emit = defineEmits<{
  change: [next: string[]];
}>();

const selectedNames = computed(() => uniqueTeamNames(props.selected));
const candidateNames = computed(() => uniqueTeamNames(props.source.names));
// 加载中/失败时不判悬空：列表不完整不代表团队不存在。
const unavailable = computed(() =>
  props.source.isLoading || props.source.isError
    ? []
    : selectedNames.value.filter(
        (name) => !candidateNames.value.includes(name),
      ),
);

function add(name: string) {
  if (selectedNames.value.includes(name)) return;
  emit('change', [...selectedNames.value, name]);
}

const emptyHint = computed(() => {
  if (props.source.isError) return '团队列表不可用，暂不能新增团队';
  if (props.source.isLoading) return '团队列表加载中…';
  return '暂无可选团队（先在团队页创建）';
});
</script>

<template>
  <div class="space-y-2">
    <TeamSourceNotice
      v-if="
        props.source.isError ||
        (props.source.isLoading && candidateNames.length > 0)
      "
      :source="props.source"
    />
    <MemberPicker
      :options="candidateNames.map((name) => ({ value: name, label: name }))"
      :selected="selectedNames"
      :invalid-values="unavailable"
      placeholder="选择团队添加…"
      :empty-hint="emptyHint"
      all-selected-hint="已选全部可访问团队"
      :loading="props.source.isLoading && candidateNames.length === 0"
      :disabled="props.disabled"
      :trigger-id="props.triggerId"
      :trigger-label="props.triggerLabel"
      @add="add"
      @remove="
        (name: string) =>
          emit(
            'change',
            selectedNames.filter((item) => item !== name),
          )
      "
    />
    <div
      v-if="unavailable.length > 0"
      role="alert"
      class="space-y-1.5 rounded-md border border-destructive/30 bg-destructive/5 p-2"
    >
      <p class="text-xs text-destructive">
        以下团队不存在或不可用：{{
          unavailable.join('、')
        }}（保留不会自动清除；保存会被服务端拒绝，请先移除）
      </p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        class="min-h-11"
        :disabled="props.disabled"
        @click="
          emit(
            'change',
            selectedNames.filter((name) => !unavailable.includes(name)),
          )
        "
      >
        移除不可用团队
      </Button>
    </div>
  </div>
</template>
