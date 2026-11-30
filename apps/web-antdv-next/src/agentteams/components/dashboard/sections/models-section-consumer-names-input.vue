<script setup lang="ts">
import { ref } from 'vue';

import { Input } from '@/components/ui/input';

const props = defineProps<{
  disabled: boolean;
  value: string[];
}>();

const emit = defineEmits<{ 'update:value': [names: string[]] }>();

// 与原版一致：只在挂载时取一次初值，之后文本框自管（保留用户输入中的逗号与空格）。
const text = ref(props.value.join(', '));

function onInput(next: string) {
  text.value = next;
  emit('update:value', [
    ...new Set(
      next
        .split(',')
        .map((name) => name.trim())
        .filter(Boolean),
    ),
  ]);
}
</script>

<template>
  <Input
    id="route-consumers"
    :value="text"
    :disabled="props.disabled"
    placeholder="worker-alice, manager"
    @update:value="onInput"
  />
</template>
