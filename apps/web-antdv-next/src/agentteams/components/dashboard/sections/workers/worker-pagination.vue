<script setup lang="ts">
import { computed } from 'vue';

import { Button } from '@/components/ui/button';
import { ChevronLeft, ChevronRight } from '@lucide/vue';

const props = defineProps<{
  currentPage: number;
  totalItems: number;
  totalPages: number;
}>();

const emit = defineEmits<{
  change: [page: number];
}>();

function buildPageList(
  current: number,
  total: number,
): Array<'ellipsis' | number> {
  const pages: Array<'ellipsis' | number> = [];
  for (let p = 1; p <= total; p++) {
    if (p === 1 || p === total || Math.abs(p - current) <= 1) {
      pages.push(p);
    } else if (pages[pages.length - 1] !== 'ellipsis') {
      pages.push('ellipsis');
    }
  }
  return pages;
}

const pages = computed(() =>
  buildPageList(props.currentPage, props.totalPages),
);
</script>

<template>
  <div
    v-if="props.totalPages > 1"
    class="flex items-center justify-between gap-3 pt-2"
  >
    <p class="text-xs text-muted-foreground">
      共 {{ props.totalItems }} 个 Worker，第 {{ props.currentPage }}/{{
        props.totalPages
      }}
      页
    </p>
    <div class="flex items-center gap-2">
      <Button
        variant="outline"
        size="sm"
        class="h-8 text-xs"
        :disabled="props.currentPage <= 1"
        @click="emit('change', Math.max(1, props.currentPage - 1))"
      >
        <ChevronLeft class="w-4 h-4 mr-1" aria-hidden="true" />
        上一页
      </Button>
      <div class="flex items-center gap-1">
        <template
          v-for="(p, idx) in pages"
          :key="p === 'ellipsis' ? `e-${idx}` : p"
        >
          <span
            v-if="p === 'ellipsis'"
            class="px-1 text-xs text-muted-foreground"
          >
            ...
          </span>
          <Button
            v-else
            :variant="p === props.currentPage ? 'default' : 'outline'"
            size="sm"
            class="h-8 w-8 p-0 text-xs"
            :aria-current="p === props.currentPage ? 'page' : undefined"
            @click="emit('change', p)"
          >
            {{ p }}
          </Button>
        </template>
      </div>
      <Button
        variant="outline"
        size="sm"
        class="h-8 text-xs"
        :disabled="props.currentPage >= props.totalPages"
        @click="
          emit('change', Math.min(props.totalPages, props.currentPage + 1))
        "
      >
        下一页
        <ChevronRight class="w-4 h-4 ml-1" aria-hidden="true" />
      </Button>
    </div>
  </div>
</template>
