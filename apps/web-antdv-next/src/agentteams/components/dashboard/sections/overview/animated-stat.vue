<script setup lang="ts">
import type { Component } from 'vue';

import { Card, CardContent } from '@/components/ui/card';
import { useCounter } from '@/hooks/use-counter';

const props = defineProps<{
  color: string;
  icon: Component;
  label: string;
  value: null | number;
}>();

const animatedValue = useCounter(() => props.value ?? 0, 800);
</script>

<template>
  <Card class="glass-card hover-lift h-full">
    <CardContent class="p-4">
      <div class="flex items-center justify-between">
        <div class="min-w-0 flex-1">
          <p class="text-xs text-muted-foreground">{{ label }}</p>
          <p v-if="value !== null" class="text-2xl font-bold mt-1">
            {{ animatedValue }}
          </p>
          <p v-else class="text-2xl font-bold mt-1 text-muted-foreground">—</p>
          <div v-if="$slots.sub" class="mt-1">
            <slot name="sub"></slot>
          </div>
        </div>
        <component
          :is="icon"
          :class="`w-8 h-8 ${color} opacity-80 flex-shrink-0`"
        />
      </div>
    </CardContent>
  </Card>
</template>
