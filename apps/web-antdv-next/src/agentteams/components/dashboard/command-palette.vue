<script setup lang="ts">
import type { SearchResult } from './command-palette';

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { Badge } from '@/components/ui/badge';
import { ArrowRight } from '@lucide/vue';

import {
  ENTITY_COLORS,
  ENTITY_ICONS,
  ENTITY_LABELS,
  PALETTE_ORDER,
} from './command-palette';

const props = defineProps<{ results: SearchResult[] }>();

const emit = defineEmits<{
  close: [];
  select: [result: SearchResult];
}>();

const selectedIdx = ref(0);
const listRef = ref<HTMLDivElement | null>(null);

// Reset selection when the result count changes
watch(
  () => props.results.length,
  () => {
    selectedIdx.value = 0;
  },
  { flush: 'sync' },
);

function handleKeyDown(e: KeyboardEvent) {
  const results = props.results;
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    selectedIdx.value = (selectedIdx.value + 1) % results.length;
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    selectedIdx.value =
      (selectedIdx.value - 1 + results.length) % results.length;
  } else if (e.key === 'Enter') {
    const result = results[selectedIdx.value];
    if (!result) return;
    e.preventDefault();
    emit('select', result);
  } else if (e.key === 'Escape') {
    emit('close');
  }
}

// Scroll selected item into view
function scrollSelectedIntoView() {
  const el = listRef.value?.children[selectedIdx.value] as
    | HTMLElement
    | undefined;
  el?.scrollIntoView({ block: 'nearest' });
}

onMounted(() => {
  window.addEventListener('keydown', handleKeyDown);
  scrollSelectedIntoView();
});
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeyDown));

watch(selectedIdx, scrollSelectedIntoView, { flush: 'post' });

type Entity = SearchResult['entity'];

interface GroupView {
  entity: Entity;
  items: { idx: number; result: SearchResult }[];
}

// Group by entity type
const groups = computed<GroupView[]>(() => {
  const grouped: Partial<Record<Entity, SearchResult[]>> = {};
  for (const r of props.results) {
    (grouped[r.entity] ??= []).push(r);
  }

  let flatIdx = 0;
  const views: GroupView[] = [];
  for (const entity of PALETTE_ORDER) {
    const items = grouped[entity];
    if (!items || items.length === 0) continue;
    // 降级说明行：没有去处，所以不是按钮；也不占键盘序号（否则高亮
    // 会和列表错开一位）。同一个房间可能出现两条正文一模一样的命中，
    // 所以按钮的 key 靠序号而不只靠 entity+name。
    views.push({
      entity,
      items: items.map((result) => ({
        idx: entity === 'message-notice' ? -1 : flatIdx++,
        result,
      })),
    });
  }
  return views;
});

const NoticeIcon = ENTITY_ICONS['message-notice'];
</script>

<template>
  <div
    v-if="props.results.length > 0"
    class="absolute top-full left-0 right-0 mt-1 bg-popover border border-border rounded-lg shadow-xl max-h-80 overflow-y-auto custom-scrollbar z-50"
  >
    <div ref="listRef" class="py-1">
      <template v-for="group in groups" :key="group.entity">
        <div v-if="group.entity === 'message-notice'" role="status">
          <p
            v-for="item in group.items"
            :key="item.result.name"
            class="flex items-start gap-2 px-3 py-1.5 text-xs text-status-waiting"
          >
            <NoticeIcon
              class="w-3.5 h-3.5 shrink-0 mt-0.5"
              aria-hidden="true"
            />
            <span>{{ item.result.name }}</span>
          </p>
        </div>
        <div v-else>
          <div
            class="px-3 py-1.5 text-xs font-medium text-muted-foreground uppercase tracking-wider"
          >
            {{ ENTITY_LABELS[group.entity] }} ({{ group.items.length }})
          </div>
          <button
            v-for="item in group.items"
            :key="`${item.result.entity}-${item.idx}-${item.result.name}`"
            class="w-full flex items-center gap-3 px-3 py-2 text-left text-sm transition-colors"
            :class="
              item.idx === selectedIdx ? 'bg-accent' : 'hover:bg-accent/50'
            "
            @click="emit('select', item.result)"
            @mouseenter="selectedIdx = item.idx"
          >
            <component
              :is="ENTITY_ICONS[group.entity]"
              class="w-4 h-4 shrink-0"
              :class="ENTITY_COLORS[item.result.entity]"
            />
            <div class="min-w-0 flex-1">
              <p class="text-xs font-medium truncate">{{ item.result.name }}</p>
              <p class="text-xs text-muted-foreground truncate">
                {{ item.result.subtitle }}
              </p>
            </div>
            <Badge variant="outline" class="text-xs shrink-0">
              {{ item.result.phase }}
            </Badge>
            <ArrowRight class="w-3 h-3 text-muted-foreground shrink-0" />
          </button>
        </div>
      </template>
    </div>
  </div>
</template>
