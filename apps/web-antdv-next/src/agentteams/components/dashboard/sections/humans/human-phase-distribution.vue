<script setup lang="ts">
import { Card, CardContent } from '@/components/ui/card';
import { UserCheck } from '@lucide/vue';

const props = defineProps<{
  stats: Record<string, number>;
}>();

const PHASE_TILES = [
  { key: 'Active', label: '活跃', color: 'text-green-500' },
  { key: 'Pending', label: '等待中', color: 'text-yellow-500' },
  { key: 'Failed', label: '失败', color: 'text-red-500' },
] as const;
</script>

<template>
  <div class="grid grid-cols-2 md:grid-cols-3 gap-3">
    <Card v-for="tile in PHASE_TILES" :key="tile.key" class="glass-card">
      <CardContent class="p-3 flex items-center gap-3">
        <UserCheck :class="`w-5 h-5 ${tile.color}`" aria-hidden="true" />
        <div>
          <p class="text-xs text-muted-foreground">{{ tile.label }}</p>
          <p class="text-lg font-bold">{{ props.stats[tile.key] || 0 }}</p>
        </div>
      </CardContent>
    </Card>
  </div>
</template>
