<script setup lang="ts">
import { computed } from 'vue';

import { Dialog } from '@/components/ui/dialog';
import { useNacosConfig } from '@/hooks/use-nacos-config';

import NacosConfigDialogContent from './nacos-config-dialog-content.vue';

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{ 'update:open': [open: boolean] }>();

const { data: config } = useNacosConfig();

const configKey = computed(() =>
  config.value
    ? JSON.stringify([
        config.value.registryUrl,
        config.value.namespace,
        config.value.alias,
        config.value.protocol,
        config.value.apiPrefix,
        config.value.mode,
        config.value.username,
        config.value.password,
      ])
    : 'empty',
);
</script>

<template>
  <Dialog :open="props.open" @update:open="emit('update:open', $event)">
    <NacosConfigDialogContent
      v-if="props.open"
      :key="configKey"
      :config="config"
      @update:open="emit('update:open', $event)"
    />
  </Dialog>
</template>
