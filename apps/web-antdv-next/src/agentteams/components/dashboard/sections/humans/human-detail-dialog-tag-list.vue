<script setup lang="ts">
import { Badge } from '@/components/ui/badge';

const props = defineProps<{
  items: string[] | undefined;
  label: string;
}>();
</script>

<template>
  <div class="pt-2">
    <p class="text-muted-foreground mb-2">{{ props.label }}</p>
    <div class="flex flex-wrap gap-1">
      <template v-if="props.items && props.items.length > 0">
        <Badge
          v-for="item in props.items"
          :key="item"
          variant="outline"
          class="text-xs"
        >
          {{ item }}
        </Badge>
      </template>
      <span v-else class="text-xs text-muted-foreground">-</span>
    </div>
  </div>
</template>
