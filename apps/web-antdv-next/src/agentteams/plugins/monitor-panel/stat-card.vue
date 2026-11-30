<script setup lang="ts">
import type { Component } from 'vue';

import { Card, CardContent } from '@/components/ui/card';
import { Server } from '@lucide/vue';

const props = defineProps<{
  icon: Component;
  label: string;
  value: string;
}>();
</script>

<template>
  <Card>
    <CardContent class="pt-4 flex items-center gap-3">
      <div
        class="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center"
      >
        <component :is="props.icon" class="w-4 h-4" />
      </div>
      <div>
        <div class="text-2xl font-bold leading-tight">{{ props.value }}</div>
        <div class="text-xs text-muted-foreground flex items-center gap-1">
          <Server class="w-3 h-3" />
          {{ props.label }}
        </div>
      </div>
    </CardContent>
  </Card>
</template>
