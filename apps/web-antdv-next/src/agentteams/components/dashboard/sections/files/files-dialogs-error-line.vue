<script setup lang="ts">
const props = defineProps<{
  text: string;
}>();
</script>

<template>
  <p v-if="props.text" role="alert" class="text-xs text-destructive">
    {{ props.text }}
  </p>
</template>
