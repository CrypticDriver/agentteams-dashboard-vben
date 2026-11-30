<script setup lang="ts">
import { ref, watch } from 'vue';

import { Textarea } from '@/components/ui/textarea';

import { MASK, prettyJson } from './schema-field';

const props = defineProps<{
  disabled?: boolean;
  error?: string;
  masked?: boolean;
  value?: unknown;
}>();

const emit = defineEmits<{ change: [value: unknown] }>();

const text = ref(prettyJson(props.value));
const invalid = ref(false);

watch(
  () => JSON.stringify(props.value ?? null),
  () => {
    text.value = prettyJson(props.value);
    invalid.value = false;
  },
);

function handle(raw: string) {
  text.value = raw;
  try {
    const parsed: unknown = JSON.parse(raw);
    invalid.value = false;
    emit('change', parsed);
  } catch {
    invalid.value = true;
  }
}
</script>

<template>
  <div class="space-y-1">
    <Textarea
      class="min-h-[64px] font-mono text-xs"
      :disabled="props.disabled"
      :placeholder="props.masked ? MASK : prettyJson(props.value)"
      aria-label="JSON 值"
      :value="text"
      @update:value="handle"
    />
    <p v-if="invalid" class="text-xs text-red-600 dark:text-red-400">
      JSON 格式不对
    </p>
    <p v-if="props.error" class="text-xs text-red-600 dark:text-red-400">
      {{ props.error }}
    </p>
  </div>
</template>
