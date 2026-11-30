<script setup lang="ts">
import type { Component } from 'vue';

import { Card, CardContent } from '@/components/ui/card';

const props = defineProps<{
  icon: Component;
  label: string;
  sub?: string;
  textMode?: boolean;
  value: number | string;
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
        <div
          :class="`${props.textMode ? 'text-base' : 'text-2xl'} font-bold leading-tight`"
        >
          {{ props.value }}
        </div>
        <div class="text-xs text-muted-foreground">{{ props.label }}</div>
        <div v-if="props.sub" class="text-xs text-muted-foreground/70">
          {{ props.sub }}
        </div>
      </div>
    </CardContent>
  </Card>
</template>
