<script setup lang="ts">
import type { RoomSearchHit } from '@/lib/matrix-search';

import type { MemberMap } from './format';

import { computed, h } from 'vue';

import { highlightSnippet, searchableBody } from '@/lib/matrix-search';

import { formatDate, formatTime, shortUserId } from './format';

/** 命中行的一行摘要：发送者 + 时间 + 带 <mark> 的片段。 */
const props = defineProps<{
  active: boolean;
  hit: RoomSearchHit;
  memberMap?: MemberMap;
  term: string;
}>();

const emit = defineEmits<{ select: [] }>();

const body = computed(() => searchableBody(props.hit.event));
const snippet = computed(() => highlightSnippet(body.value, props.term));
const sender = computed(
  () =>
    props.memberMap?.[props.hit.event.sender] ||
    shortUserId(props.hit.event.sender),
);
const ts = computed(() => props.hit.event.origin_server_ts ?? 0);

/**
 * 片段的「前文 + <mark> + 后文」三段必须紧贴、不能有空白；写在模板里时 oxfmt
 * 为保住"紧贴"会把 `>` 折到下一行，又被 eslint 的换行规则打回，所以用渲染函数。
 */
const Snippet = () => {
  const cut = snippet.value;
  return cut
    ? [
        cut.before,
        h(
          'mark',
          { class: 'bg-status-info/25 text-status-info rounded-sm px-0.5' },
          cut.match,
        ),
        cut.after,
      ]
    : body.value || '（该消息没有可搜索的正文）';
};
</script>

<template>
  <li>
    <button
      type="button"
      :aria-current="props.active ? 'true' : undefined"
      class="w-full text-left px-3 py-1.5 text-xs rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-ring"
      :class="
        props.active
          ? 'bg-status-info/15 text-status-info'
          : 'hover:bg-muted text-card-foreground'
      "
      @click="emit('select')"
    >
      <span class="flex items-center gap-2">
        <span class="font-medium shrink-0">{{ sender }}</span>
        <span class="text-muted-foreground shrink-0 tabular-nums">
          {{ formatDate(ts) }} {{ formatTime(ts) }}
        </span>
      </span>
      <span class="block truncate text-muted-foreground">
        <Snippet />
      </span>
    </button>
  </li>
</template>
