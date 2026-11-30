<script setup lang="ts">
import type { MemberPickerOption } from './member-picker';

import { computed } from 'vue';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { X } from '@lucide/vue';

/**
 * 成员名单编辑器（对齐插件 antd Select mode="multiple" 交互）：已选成员
 * 渲染为可删除的 chip，Select 只提供"存在且未选"的名字——从界面上根本
 * 输不出不存在的名字（悬空引用在输入层即不可能）。
 *
 * key={selected.length}：每次增删后重挂载 Select，让触发器回到占位符
 * 状态（已选内容以 chip 呈现，不重复占用触发器）。
 */
const props = withDefaults(
  defineProps<{
    /** 候选已全部被选中时的说明。 */
    allSelectedHint?: string;
    disabled?: boolean;
    /** 没有可选项且没有任何已选时的说明。 */
    emptyHint?: string;
    /** 仍保留但已不在候选里的值（悬空引用）——红色 chip 标记。 */
    invalidValues?: string[];
    /** 候选还在加载：不渲染选择器，避免"空列表 = 没有成员"的误读。 */
    loading?: boolean;
    options: MemberPickerOption[];
    placeholder?: string;
    selected: string[];
    triggerId?: string;
    triggerLabel?: string;
  }>(),
  {
    allSelectedHint: undefined,
    disabled: false,
    emptyHint: undefined,
    invalidValues: undefined,
    loading: false,
    placeholder: '选择成员添加…',
    triggerId: undefined,
    triggerLabel: undefined,
  },
);

const emit = defineEmits<{
  add: [value: string];
  remove: [value: string];
}>();

// 展示层去重：上游数据偶发重复时不会渲染两个同名 chip。
const selectedValues = computed(() => [...new Set(props.selected)]);
const invalid = computed(() => new Set(props.invalidValues));
const remaining = computed(() => [
  ...new Map(
    props.options
      .filter((option) => !selectedValues.value.includes(option.value))
      .map((option) => [option.value, option]),
  ).values(),
]);
</script>

<template>
  <div class="space-y-2">
    <div v-if="selectedValues.length > 0" class="flex flex-wrap gap-2">
      <span
        v-for="name in selectedValues"
        :key="name"
        :data-invalid="invalid.has(name) || undefined"
        :title="invalid.has(name) ? '该团队不存在或不可用' : undefined"
        :class="`inline-flex min-h-11 max-w-full items-center gap-1 rounded-md border bg-muted/50 px-2 py-0.5 text-xs sm:min-h-6 ${
          invalid.has(name)
            ? 'border-destructive/50 text-destructive'
            : 'border-border'
        }`"
      >
        <span class="min-w-0 truncate">{{ name }}</span>
        <button
          type="button"
          :aria-label="`移除 ${name}`"
          :disabled="props.disabled"
          class="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-50 sm:size-4"
          @click="emit('remove', name)"
        >
          <X class="h-3 w-3" aria-hidden="true" />
        </button>
      </span>
    </div>
    <p v-if="props.loading" role="status" class="text-xs text-muted-foreground">
      加载中…
    </p>
    <Select
      v-else-if="remaining.length > 0"
      :key="selectedValues.length"
      :disabled="props.disabled"
      @update:value="emit('add', $event)"
    >
      <SelectTrigger
        :id="props.triggerId"
        class="w-full"
        :aria-label="props.triggerLabel"
      >
        <SelectValue :placeholder="props.placeholder" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem
          v-for="option in remaining"
          :key="option.value"
          :value="option.value"
        >
          {{ option.label }}
        </SelectItem>
      </SelectContent>
    </Select>
    <p v-else class="text-xs text-muted-foreground">
      {{
        selectedValues.length > 0
          ? (props.allSelectedHint ?? '已无其他可选成员')
          : (props.emptyHint ?? '暂无可选成员（先到 Worker 列表创建）')
      }}
    </p>
  </div>
</template>
