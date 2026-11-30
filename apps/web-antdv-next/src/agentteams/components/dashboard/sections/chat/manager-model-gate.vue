<script setup lang="ts">
import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { atFetch } from '@/core/request';
import { getHash, setHash } from '@/core/router-bridge';
import { apiUrl } from '@/lib/api-base';
import { hashForSection } from '@/lib/nav-hash';
import { useQuery } from '@tanstack/vue-query';

const props = defineProps<{ name: string }>();

defineSlots<{ default?: (props: { configured: boolean }) => unknown }>();

const status = useQuery({
  queryKey: computed(() => ['manager-model-status', props.name]),
  queryFn: async () => {
    const response = await atFetch(
      apiUrl(
        `/api/agentteams/managers/${encodeURIComponent(props.name)}/model-status`,
      ),
    );
    // Discovery is optional for older Controllers and non-admin members.
    if (response.status === 403 || response.status === 404) return null;
    if (!response.ok) throw new Error('暂时无法检查模型配置，请稍后重试。');
    return response.json() as Promise<{ configured: boolean; model: string }>;
  },
  refetchInterval: 15_000,
  retry: false,
});
const missing = computed(() => status.data.value?.configured === false);

function configure() {
  const params = new URLSearchParams({
    manager: props.name,
    returnTo: getHash().slice(1) || hashForSection('chat'),
  });
  setHash(`${hashForSection('models')}?${params.toString()}`);
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <div
      v-if="missing"
      role="status"
      class="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/40 px-4 py-3"
    >
      <p class="text-sm">配置模型后，就可以开始和 Manager 对话。</p>
      <Button size="sm" @click="configure">配置模型</Button>
    </div>
    <div
      v-if="status.isError.value"
      role="status"
      class="flex items-center gap-3 border-b px-4 py-2 text-sm text-muted-foreground"
    >
      {{ status.error.value?.message
      }}<Button variant="ghost" size="sm" @click="status.refetch()">
        重试
      </Button>
    </div>
    <div class="min-h-0 flex-1">
      <slot :configured="!missing && !status.isPending.value"></slot>
    </div>
  </div>
</template>
