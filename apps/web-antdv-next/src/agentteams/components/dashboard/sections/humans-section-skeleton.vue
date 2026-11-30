<script setup lang="ts">
import { Card, CardContent } from '@/components/ui/card';
</script>

<template>
  <Card class="glass-card">
    <CardContent class="p-4 space-y-3">
      <div v-for="i in 5" :key="i" class="h-8 w-full rounded shimmer"></div>
    </CardContent>
  </Card>
</template>
