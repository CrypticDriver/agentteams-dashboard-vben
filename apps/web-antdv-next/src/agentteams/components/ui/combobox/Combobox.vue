<script setup lang="ts">
import type { ComboboxProps } from './types';

import { computed, onBeforeUnmount, ref, useId, watch } from 'vue';

import { cn } from '@/lib/utils';
import { CheckIcon, ChevronDownIcon } from '@lucide/vue';

import { Input } from '../input';

/**
 * 可搜索、可自由输入的 Combobox（Input + 内联候选列表），原版手写组件的逐行移植。
 *
 * 为什么不是 Select：模型授权 / CodingCLI 模型名 / provider 这些字段的候选来自网关
 * 配置，配置缺失时必须还能手填（fail-open 的输入路径），纯 Select 会把用户锁死在空
 * 候选里。allowCustom 默认 true：键入即写回 value；回车 / 失焦只负责收起（值已提交，
 * 不会丢）。allowCustom=false 时键入只用于过滤，失焦回退到已选值。
 */
const props = withDefaults(defineProps<ComboboxProps>(), {
  allowCustom: true,
  ariaLabel: undefined,
  class: undefined,
  disabled: false,
  emptyText: '无候选项',
  id: undefined,
  inputClass: undefined,
  placeholder: undefined,
});

const emit = defineEmits<{ 'update:value': [value: string] }>();

const open = ref(false);
const search = ref('');
// -1 = 未用方向键 / 悬停指定，回车按自由输入处理（不劫持用户手填的值）。
const active = ref(-1);
const draft = ref<null | string>(null);
const listId = useId();
const listEl = ref<HTMLUListElement | null>(null);
const containerEl = ref<HTMLDivElement | null>(null);

const unique = computed(() => {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of props.options) {
    const item = raw.trim();
    if (!item || seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
});

const filtered = computed(() => {
  const query = search.value.trim().toLowerCase();
  return query
    ? unique.value.filter((item) => item.toLowerCase().includes(query))
    : unique.value;
});
const text = computed(() => draft.value ?? props.value);
const activeIndex = computed(() =>
  filtered.value.length > 0 && active.value >= 0
    ? Math.min(active.value, filtered.value.length - 1)
    : -1,
);
const showList = computed(
  () =>
    open.value &&
    !props.disabled &&
    (filtered.value.length > 0 || !props.allowCustom),
);

function close(): void {
  open.value = false;
  search.value = '';
  active.value = -1;
  draft.value = null;
}

watch(
  [activeIndex, showList],
  ([index]) => {
    if (index < 0 || !listEl.value) return;
    const node = listEl.value.querySelector<HTMLElement>(
      `[data-index="${index}"]`,
    );
    node?.scrollIntoView?.({ block: 'nearest' });
  },
  { flush: 'post' },
);

function onPointerDown(event: PointerEvent): void {
  const target = event.target;
  if (
    containerEl.value &&
    target instanceof Node &&
    !containerEl.value.contains(target)
  ) {
    close();
  }
}

function unlisten(): void {
  document.removeEventListener('pointerdown', onPointerDown, true);
}

watch(
  showList,
  (shown) => {
    unlisten();
    if (shown) document.addEventListener('pointerdown', onPointerDown, true);
  },
  { flush: 'post', immediate: true },
);

onBeforeUnmount(unlisten);

function choose(next: string): void {
  emit('update:value', next);
  close();
}

function openList(): void {
  open.value = true;
  search.value = '';
  active.value = -1;
}

function handleInput(next: string): void {
  open.value = true;
  search.value = next;
  active.value = -1;
  if (props.allowCustom) emit('update:value', next);
  else draft.value = next;
}

function onFocus(): void {
  if (!props.disabled) openList();
}

function onBlur(): void {
  // 不关闭：直接点击内联候选项时 blur 会先于 mousedown / click；
  // 关闭交给外部 pointerdown / Escape / Tab。
  if (!props.allowCustom) draft.value = null;
}

function onKeydown(event: KeyboardEvent): void {
  const count = filtered.value.length;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    if (!open.value) {
      open.value = true;
      search.value = '';
      active.value = 0;
      return;
    }
    if (count === 0) return;
    active.value = active.value + 1 >= count ? 0 : active.value + 1;
    return;
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault();
    if (!open.value) {
      open.value = true;
      search.value = '';
      active.value = count - 1;
      return;
    }
    if (count === 0) return;
    active.value = active.value - 1 < 0 ? count - 1 : active.value - 1;
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    const item =
      showList.value && activeIndex.value >= 0
        ? filtered.value[activeIndex.value]
        : undefined;
    if (item === undefined) {
      // 自由输入：值已在键入时提交，回车只收起；不可自由输入时回退草稿。
      close();
    } else {
      choose(item);
    }
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    // 候选列表开着时 Esc 只收起列表，不再冒泡去关外层的 Dialog / Popover。
    if (showList.value) event.stopPropagation();
    close();
    return;
  }
  if (event.key === 'Tab') close();
}
</script>

<template>
  <div
    ref="containerEl"
    data-slot="combobox"
    :class="cn('relative w-full min-w-0', props.class)"
  >
    <Input
      :id="id"
      role="combobox"
      :aria-label="ariaLabel"
      :aria-expanded="showList"
      :aria-controls="showList ? listId : undefined"
      aria-autocomplete="list"
      :aria-activedescendant="
        showList && activeIndex >= 0
          ? `${listId}-option-${activeIndex}`
          : undefined
      "
      autocomplete="off"
      :value="text"
      :placeholder="placeholder"
      :disabled="disabled"
      :class="cn('pr-8', inputClass)"
      @update:value="handleInput"
      @focus="onFocus"
      @blur="onBlur"
      @keydown="onKeydown"
    />
    <ChevronDownIcon
      class="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      aria-hidden="true"
    />
    <div
      v-if="showList"
      class="absolute top-full left-0 z-50 mt-1 max-h-[min(50vh,260px)] w-full min-w-40 overflow-y-auto rounded-md border bg-popover p-1 text-popover-foreground shadow-md"
    >
      <ul :id="listId" ref="listEl" role="listbox" class="space-y-0.5">
        <li
          v-for="(item, index) in filtered"
          :id="`${listId}-option-${index}`"
          :key="item"
          :data-index="index"
          role="option"
          :aria-selected="item === value"
          :class="
            cn(
              'flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 text-sm',
              index === activeIndex && 'bg-accent text-accent-foreground',
            )
          "
          @mouseenter="active = index"
          @mousedown.prevent="choose(item)"
          @click="choose(item)"
        >
          <span class="min-w-0 flex-1 truncate">{{ item }}</span>
          <CheckIcon
            v-if="item === value"
            class="size-3.5 shrink-0"
            aria-hidden="true"
          />
        </li>
        <li
          v-if="filtered.length === 0"
          class="px-2 py-1.5 text-xs text-muted-foreground"
        >
          {{ emptyText }}
        </li>
      </ul>
    </div>
  </div>
</template>
