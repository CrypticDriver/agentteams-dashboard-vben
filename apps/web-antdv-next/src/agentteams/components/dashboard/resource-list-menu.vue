<script setup lang="ts">
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { MoreHorizontal } from '@lucide/vue';

const props = defineProps<{
  disabled?: boolean;
  items: {
    destructive?: boolean;
    disabled?: boolean;
    label: string;
    onSelect: () => void;
  }[];
  label: string;
}>();
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger>
      <Button
        variant="ghost"
        size="sm"
        class="h-9 px-2 text-xs max-sm:h-11"
        :aria-label="props.label"
        :disabled="props.disabled"
        @click="$event.stopPropagation()"
      >
        <MoreHorizontal class="h-4 w-4" aria-hidden="true" />
        更多
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" @click="$event.stopPropagation()">
      <DropdownMenuItem
        v-for="item in props.items"
        :key="item.label"
        :disabled="item.disabled"
        :variant="item.destructive ? 'destructive' : 'default'"
        @select="item.onSelect()"
      >
        {{ item.label }}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
