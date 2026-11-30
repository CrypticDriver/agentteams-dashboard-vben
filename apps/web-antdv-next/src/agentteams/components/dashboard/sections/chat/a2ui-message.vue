<script setup lang="ts">
import type { VueComponentImplementation } from '@/lib/a2ui/catalog-renderer';
import type { A2uiMessage } from '@a2ui/web_core/v0_9';

import { computed } from 'vue';

import { agentteamsChatCatalog } from '@/lib/a2ui/catalog';
import { A2uiSurface } from '@/lib/a2ui/catalog-renderer';
import { MessageProcessor } from '@a2ui/web_core/v0_9';
import { AlertTriangle } from '@lucide/vue';

const props = defineProps<{
  messages: A2uiMessage[];
}>();

// @a2ui/web_core 0.10.6 validates component props against the catalog schema
// and throws on failure. Runtime-produced messages are untrusted input, so a
// malformed one must never crash the message list — degrade to a notice.
const state = computed(() => {
  try {
    const processor = new MessageProcessor<VueComponentImplementation>([
      agentteamsChatCatalog,
    ]);
    processor.processMessages(props.messages);
    return {
      surfaces: [...processor.model.surfacesMap.values()],
      failed: false,
    };
  } catch {
    // Catch any error type: the new validation branch reads a zod v3 shaped
    // `error.errors`, but our catalog bridges zod v4 which only exposes
    // `error.issues` — so a schema mismatch surfaces as an arbitrary type.
    return { surfaces: [], failed: true };
  }
});
</script>

<template>
  <div
    v-if="state.failed"
    class="a2ui-message my-2 rounded-xl border border-red-500/20 bg-red-500/5 px-3 py-2 text-xs text-muted-foreground flex items-start gap-2"
  >
    <AlertTriangle
      class="w-3.5 h-3.5 text-red-500 mt-0.5 shrink-0"
      aria-hidden="true"
    />
    <div class="min-w-0">
      <p>交互消息解析失败，已降级为文本</p>
      <pre
        class="mt-1 whitespace-pre-wrap break-all font-mono text-muted-foreground/80"
        v-text="JSON.stringify(props.messages)"
      ></pre>
    </div>
  </div>
  <div v-else class="a2ui-message my-2 min-w-0 space-y-2">
    <A2uiSurface
      v-for="surface in state.surfaces"
      :key="surface.id"
      :surface="surface"
    />
  </div>
</template>
