<script setup lang="ts">
import { Card, CardContent } from '@/components/ui/card';

const props = defineProps<{
  viewMode: 'card' | 'compact' | 'table';
}>();
</script>

<template>
  <div
    v-if="props.viewMode === 'card'"
    class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
  >
    <Card v-for="i in 6" :key="i" class="glass-card">
      <CardContent class="p-4 space-y-3">
        <div class="h-5 w-32 rounded shimmer"></div>
        <div class="h-4 w-24 rounded shimmer"></div>
        <div class="h-4 w-20 rounded shimmer"></div>
      </CardContent>
    </Card>
  </div>
  <Card v-else class="glass-card">
    <CardContent class="p-4 space-y-3">
      <div v-for="i in 5" :key="i" class="h-8 w-full rounded shimmer"></div>
    </CardContent>
  </Card>
</template>
