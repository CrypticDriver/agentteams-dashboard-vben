<script setup lang="ts">
const props = defineProps<{
  text: string;
}>();
</script>

<template>
  <p class="py-8 text-center text-xs text-muted-foreground" role="status">
    {{ props.text }}
  </p>
</template>
