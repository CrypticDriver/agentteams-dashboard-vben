<script setup lang="ts">
import type { TraceScope } from '@/lib/tracing-types';

import type { ObservabilityView } from './tracing-settings-dialog';

import { ref } from 'vue';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Settings2 } from '@lucide/vue';
import { useQuery, useQueryClient } from '@tanstack/vue-query';

import { configuration } from './tracing-settings-dialog';
import ConfigurationForm from './tracing-settings-dialog-configuration-form.vue';

const props = withDefaults(
  defineProps<{
    scope: TraceScope;
    triggerLabel?: string;
  }>(),
  { triggerLabel: '可观测配置' },
);

const open = ref(false);
const client = useQueryClient();
const {
  data: saved,
  error,
  isLoading,
} = useQuery({
  queryKey: ['observability-config'],
  queryFn: () => configuration<ObservabilityView>(),
  enabled: open,
  retry: false,
});

function onSave(value: ObservabilityView) {
  client.setQueryData(['observability-config'], value);
  void client.invalidateQueries({ queryKey: ['trace-resources'] });
  void client.invalidateQueries({ queryKey: ['traces'] });
  void client.invalidateQueries({ queryKey: ['trace'] });
}
</script>

<template>
  <Button size="sm" variant="outline" @click="open = true">
    <Settings2 class="mr-2 h-4 w-4" aria-hidden="true" />
    {{ props.triggerLabel }}
  </Button>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>可观测配置</DialogTitle>
        <DialogDescription>
          可选功能。先保存连接配置，再应用到所选 Worker；保存后无需重启
          Dashboard。
        </DialogDescription>
      </DialogHeader>
      <p v-if="isLoading" class="text-sm text-muted-foreground">
        正在读取配置…
      </p>
      <p v-if="error" role="alert" class="text-sm text-destructive">
        {{ error.message }}
      </p>
      <ConfigurationForm
        v-if="saved"
        :key="saved.revision"
        :value="saved"
        :scope="props.scope"
        @save="onSave"
      />
    </DialogContent>
  </Dialog>
</template>
