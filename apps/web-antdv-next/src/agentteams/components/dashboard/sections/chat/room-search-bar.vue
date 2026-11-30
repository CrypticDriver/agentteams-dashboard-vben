<script setup lang="ts">
import type { MatrixEvent } from '@/lib/matrix-api';
import type { RoomSearchHit } from '@/lib/matrix-search';

import type { MemberMap } from './format';

import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useMatrixRoomSearch } from '@/hooks/use-matrix';
import { searchInLoadedMessages } from '@/lib/matrix-search';
import { ArrowDown, ArrowUp, Loader2, Search, X } from '@lucide/vue';

import HitRow from './room-search-bar-hit-row.vue';

/**
 * 房间内容搜索条（方案 v3 B-1）：Ctrl/⌘+F 唤起，命中计数、上下跳转、点击定位。
 *
 * 为什么要有本地降级这条路：全文检索依赖 homeserver 开启消息索引（Synapse 的
 * `search_indexing_enabled`，运营者可以关）。关掉后上游返回错误而不是空结果，
 * 如果只按「0 条命中」渲染，用户会以为房间里没有这句话。所以这里区分两种情形，
 * 并在退回本地已加载消息匹配时把「仅覆盖已加载消息」明写出来，不静默。
 */
const props = defineProps<{
  /**
   * 预填的检索词：命令面板命中跨房间消息后带 `?q=` 深链进来，
   * 搜索条得替用户把词准备好。只做初始值，不追打外部变化。
   */
  initialTerm?: string;
  /** 当前已加载的原始事件：服务端不支持全文检索时的匹配范围。 */
  loadedEvents: MatrixEvent[];
  /** MXID → 成员显示名，命中行要显示「谁说的」。 */
  memberMap?: MemberMap;
  /** 再加载更早的一页；返回时新事件已进缓存。 */
  onLoadEarlier: () => Promise<unknown>;
  /** 定位一条消息；返回 true 表示已在当前时间线里找到并滚动过去。 */
  onReveal: (_eventId: string) => boolean;
  roomId: string;
}>();

const emit = defineEmits<{ close: [] }>();

/** 命中不在已加载窗口时，最多往前翻几页去找（每页 50 条）。 */
const MAX_EARLIER_PAGES = 8;
/** 边打字边检索的节流：300ms 内继续输入就不打上游。 */
const DEBOUNCE_MS = 300;

// 预填词直接进初始 state（含 debounced）：走 effect 去追打会让 300ms 去抖
// 在挂载时再跑一遍，深链进房的那一下检索会被推迟，还可能盖掉用户已经改掉的输入。
const term = ref(props.initialTerm ?? '');
const debounced = ref(props.initialTerm ?? '');
const activeIndex = ref(0);
const searchingEarlier = ref(false);
const inputRef = ref<InstanceType<typeof Input> | null>(null);

let debounceTimer: number | undefined;
watch(term, (value) => {
  window.clearTimeout(debounceTimer);
  debounceTimer = window.setTimeout(() => {
    debounced.value = value;
  }, DEBOUNCE_MS);
});
onBeforeUnmount(() => window.clearTimeout(debounceTimer));

const search = useMatrixRoomSearch(() => props.roomId, debounced, {
  enabled: () => debounced.value.trim().length >= 2,
});
const result = computed(() => search.data.value);
const unsupported = computed(
  () => result.value?.unsupported === true || search.isError.value,
);

const hits = computed<RoomSearchHit[]>(() => {
  if (debounced.value.trim().length < 2) return [];
  if (unsupported.value) {
    return searchInLoadedMessages(props.loadedEvents, debounced.value);
  }
  return result.value?.hits ?? [];
});

// 换一轮检索就回到第一条，和浏览器内查找的肌肉记忆一致。
watch(
  debounced,
  () => {
    activeIndex.value = 0;
  },
  { flush: 'sync' },
);

onMounted(() => {
  const input = inputRef.value?.el;
  if (!input) return;
  input.focus();
  // 深链预填时把光标落到词尾：用户要接着改词，不是覆盖它。
  const len = input.value.length;
  input.setSelectionRange(len, len);
  // 只在挂载那一次：依赖 term 会让每次按键都把光标弹到末尾。
});

/**
 * 定位一条命中。已加载窗口内直接滚过去；不在窗口内就往前翻页继续找，
 * 翻到上限还没有就明确告诉用户「这条在更早的历史里，当前窗口没加载到」。
 */
async function reveal(hit: RoomSearchHit) {
  if (props.onReveal(hit.event.event_id)) return;
  searchingEarlier.value = true;
  try {
    for (let page = 0; page < MAX_EARLIER_PAGES; page += 1) {
      if (props.onReveal(hit.event.event_id)) return;
      await props.onLoadEarlier();
    }
  } finally {
    searchingEarlier.value = false;
  }
}

function step(delta: number) {
  const list = hits.value;
  if (list.length === 0) return;
  const next = (activeIndex.value + delta + list.length) % list.length;
  activeIndex.value = next;
  const hit = list[next];
  if (hit) void reveal(hit);
}

// 结果集一变就跳到第一条：用户看到的应该是命中处，不是列表。
const firstHit = computed(() => hits.value[0]);
let jumpedFor: null | string = null;
watch(
  [firstHit, debounced],
  ([hit, word]) => {
    if (!hit || jumpedFor === `${word}:${hit.event.event_id}`) return;
    jumpedFor = `${word}:${hit.event.event_id}`;
    void reveal(hit);
  },
  { immediate: true },
);

function onKeyDown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault();
    emit('close');
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    step(event.shiftKey ? -1 : 1);
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    // 上下键用来逐条跳，不用于移动光标——单行输入框里没有可移的行。
    event.preventDefault();
    step(event.key === 'ArrowDown' ? 1 : -1);
  }
}

const countLabel = computed(() => {
  if (hits.value.length === 0) {
    return debounced.value.trim().length >= 2 ? '无命中' : '';
  }
  const total = result.value?.totalHits;
  return `${activeIndex.value + 1}/${hits.value.length}${total && total > hits.value.length ? `·约${total}` : ''}`;
});

function selectHit(hit: RoomSearchHit) {
  const idx = hits.value.findIndex(
    (h) => h.event.event_id === hit.event.event_id,
  );
  if (idx !== -1) activeIndex.value = idx;
  void reveal(hit);
}
</script>

<template>
  <div
    role="search"
    aria-label="在房间中搜索"
    class="shrink-0 border-b border-border bg-card px-3 py-2 space-y-1.5"
  >
    <div class="flex items-center gap-2">
      <div class="relative flex-1">
        <Search
          class="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground"
          aria-hidden="true"
        />
        <Input
          ref="inputRef"
          v-model:value="term"
          placeholder="搜索房间消息内容，Enter 跳下一条"
          aria-label="搜索房间消息内容"
          class="h-8 pl-8 pr-2 text-sm"
          @keydown="onKeyDown"
        />
      </div>
      <Loader2
        v-if="search.isFetching.value"
        class="w-3.5 h-3.5 animate-spin text-muted-foreground shrink-0"
        aria-hidden="true"
      />
      <span
        v-if="countLabel"
        class="text-xs tabular-nums text-muted-foreground shrink-0"
      >
        {{ countLabel }}
      </span>
      <Button
        variant="ghost"
        size="sm"
        class="h-8 w-8 p-0 shrink-0"
        :disabled="hits.length === 0"
        aria-label="上一条命中"
        @click="step(-1)"
      >
        <ArrowUp class="w-3.5 h-3.5" aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        class="h-8 w-8 p-0 shrink-0"
        :disabled="hits.length === 0"
        aria-label="下一条命中"
        @click="step(1)"
      >
        <ArrowDown class="w-3.5 h-3.5" aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="sm"
        class="h-8 w-8 p-0 shrink-0"
        aria-label="关闭搜索"
        @click="emit('close')"
      >
        <X class="w-3.5 h-3.5" aria-hidden="true" />
      </Button>
    </div>

    <p v-if="unsupported" class="text-xs text-status-waiting">
      该服务端不支持内容检索{{
        result?.reason ? `（${result.reason}）` : ''
      }}，已退回只搜索已加载的消息。
    </p>
    <p v-if="searchingEarlier" class="text-xs text-muted-foreground">
      命中不在当前窗口，正在加载更早的消息…
    </p>
    <ul
      v-if="hits.length > 0"
      class="max-h-56 overflow-y-auto space-y-0.5"
      aria-label="命中列表"
    >
      <HitRow
        v-for="hit in hits.slice(0, 50)"
        :key="hit.event.event_id"
        :hit="hit"
        :term="debounced"
        :member-map="props.memberMap"
        :active="hit.event.event_id === hits[activeIndex]?.event.event_id"
        @select="selectHit(hit)"
      />
    </ul>
    <p
      v-if="
        hits.length === 0 &&
        debounced.trim().length >= 2 &&
        !search.isFetching.value
      "
      class="text-xs text-muted-foreground"
    >
      {{
        unsupported ? '已加载的消息里没有这句话' : '这个房间里没有搜到这句话'
      }}
    </p>
  </div>
</template>
