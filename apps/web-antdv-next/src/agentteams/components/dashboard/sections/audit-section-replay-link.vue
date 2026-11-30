<script setup lang="ts">
// 原 audit-section.tsx 的 AuditReplayLink。
import type { ParsedAuditRef } from '@/lib/replay/audit-ref';

import { ref } from 'vue';

import { atFetch } from '@/core/request';
import { replayHref, setHash } from '@/core/router-bridge';
import { ExternalLink } from '@lucide/vue';

const props = defineProps<{
  auditRef: ParsedAuditRef;
}>();

const opening = ref(false);
const notice = ref<null | string>(null);

async function handleOpen() {
  const auditRef = props.auditRef;
  if (auditRef.replayId) {
    window.open(replayHref(auditRef.replayId, auditRef.eventId), '_blank');
    return;
  }
  if (auditRef.roomId) {
    const roomId = auditRef.roomId;
    opening.value = true;
    notice.value = null;
    try {
      const res = await atFetch(
        `/api/agentteams/replay/export?room=${encodeURIComponent(roomId)}`,
      );
      if (res.ok) {
        const data = (await res.json()) as {
          found?: boolean;
          replayId?: string;
        };
        if (data.replayId) {
          window.open(replayHref(data.replayId, auditRef.eventId), '_blank');
          opening.value = false;
          return;
        }
      }
      // 未找到已导出的静态回放包时引导至空间对应房间
      notice.value = '已指引至协作空间';
      setTimeout(() => {
        setHash(`#workbench/space/${encodeURIComponent(roomId)}`);
      }, 600);
    } catch {
      notice.value = '查询回放失败';
    } finally {
      opening.value = false;
    }
  }
}
</script>

<template>
  <div
    v-if="props.auditRef.roomId || props.auditRef.replayId"
    class="mt-1 flex items-center gap-1.5 flex-wrap"
  >
    <button
      :disabled="opening"
      class="inline-flex items-center gap-1 text-xs text-primary hover:underline hover:text-primary/80 transition-colors disabled:opacity-50"
      title="在会话回放或空间中打开对应的消息上下文"
      @click.prevent="handleOpen"
    >
      <ExternalLink class="h-3 w-3" aria-hidden="true" />
      <span>{{ opening ? '定位中...' : '在回放中打开' }}</span>
    </button>
    <span v-if="notice" class="text-xs text-muted-foreground">{{
      notice
    }}</span>
  </div>
</template>
