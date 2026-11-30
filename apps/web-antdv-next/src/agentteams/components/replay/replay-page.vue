<script setup lang="ts">
import type { ReplayBundle } from './replay-page';

import { computed, shallowRef, watch } from 'vue';
import { useRoute } from 'vue-router';

import { useAuditEvents } from '@/hooks/use-audit-events';

import {
  collectReplayEvents,
  fetchReplayBundle,
  filterRoomAuditEvents,
  isReplayId,
  REPLAY_AUDIT_LIMIT,
} from './replay-page';
import ReplayTimeline from './replay-timeline.vue';

const emit = defineEmits<{
  /** 取回放包被拒（401）：外壳据此显示登录页，登录后回到本页。 */
  unauthorized: [];
}>();

function first(value: unknown): null | string {
  const item = Array.isArray(value) ? value[0] : value;
  return typeof item === 'string' ? item : null;
}

const route = useRoute();
const id = computed(() => first(route.params.id) ?? '');
const highlightEventId = computed(() => first(route.query.eventId));
const validId = computed(() => isReplayId(id.value));

const bundle = shallowRef<null | ReplayBundle>(null);
const loading = shallowRef(false);
const unauthorized = shallowRef(false);

watch(
  id,
  async (current, _previous, onCleanup) => {
    bundle.value = null;
    unauthorized.value = false;
    if (!isReplayId(current)) {
      loading.value = false;
      return;
    }
    let stale = false;
    onCleanup(() => {
      stale = true;
    });
    loading.value = true;
    const loaded = await fetchReplayBundle(current);
    if (stale) return;
    bundle.value = loaded.status === 'ok' ? loaded.bundle : null;
    unauthorized.value = loaded.status === 'unauthorized';
    loading.value = false;
    if (unauthorized.value) emit('unauthorized');
  },
  { immediate: true },
);

const allEvents = computed(() =>
  bundle.value ? collectReplayEvents(bundle.value) : [],
);

// 回放包没带该房间的 hitl.* / release.* 审计快照时回退读审计接口（D-2）
const needsAuditFallback = computed(
  () => bundle.value !== null && (bundle.value.auditEvents ?? []).length === 0,
);
const auditQuery = useAuditEvents(
  { limit: REPLAY_AUDIT_LIMIT },
  { enabled: needsAuditFallback, refetchInterval: false },
);

const auditEvents = computed(() => {
  const current = bundle.value;
  if (!current) return [];
  const bundled = current.auditEvents ?? [];
  if (bundled.length > 0) return bundled;
  return filterRoomAuditEvents(
    auditQuery.data.value?.events ?? [],
    current.room,
  );
});

const createdAtText = computed(() =>
  bundle.value ? new Date(bundle.value.createdAt).toLocaleString() : '',
);
</script>

<template>
  <div
    v-if="!validId"
    class="mx-auto max-w-3xl p-8 text-sm text-muted-foreground"
  >
    无效的回放链接。
  </div>
  <div
    v-else-if="loading"
    class="mx-auto max-w-3xl p-8 text-sm text-muted-foreground"
    data-replay-loading="true"
  >
    正在加载回放…
  </div>
  <div
    v-else-if="unauthorized"
    class="mx-auto max-w-3xl p-8 text-sm text-muted-foreground"
    data-replay-unauthorized="true"
  >
    登录后才能查看该回放。
  </div>
  <div
    v-else-if="!bundle"
    class="mx-auto max-w-3xl p-8 text-sm text-muted-foreground"
  >
    回放不存在或已被清理。
  </div>
  <div v-else class="mx-auto max-w-4xl space-y-6 p-6">
    <header
      class="sticky top-0 z-10 -mx-6 -mt-6 border-b border-border/60 bg-background/95 px-6 py-4 backdrop-blur supports-[backdrop-filter]:bg-background/60"
    >
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 class="text-base font-semibold tracking-tight">
            会话回放（只读）
          </h1>
          <p class="mt-0.5 text-xs text-muted-foreground">
            房间
            <span
              class="font-mono font-medium text-foreground"
              v-text="bundle.room"
            ></span>
            · 导出时间 {{ createdAtText }} · 共 {{ allEvents.length }}
            个原始事件
          </p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <span
            class="inline-flex items-center rounded-full border border-border/80 bg-muted/50 px-2.5 py-0.5 text-xs text-muted-foreground"
          >
            已默认 PII 脱敏
          </span>
          <span
            class="inline-flex items-center rounded-full bg-status-info/10 border border-status-info/30 px-2.5 py-0.5 text-xs font-medium text-status-info"
          >
            链接即凭据，请勿外传
          </span>
        </div>
      </div>
    </header>

    <main>
      <ReplayTimeline
        :events="allEvents"
        :audit-events="auditEvents"
        :highlight-event-id="highlightEventId"
      />
    </main>
  </div>
</template>
