<script setup lang="ts">
import SectionEmptyState from '@/components/dashboard/section-empty-state.vue';
import { Card, CardContent } from '@/components/ui/card';
import { Bot } from '@lucide/vue';

const props = defineProps<{
  hasQuery: boolean;
}>();

const emit = defineEmits<{
  create: [];
}>();
</script>

<template>
  <Card class="glass-card">
    <CardContent class="p-0">
      <!-- 搜不到不等于一个都没有：筛选出来的空页不推「创建第一个」。 -->
      <SectionEmptyState
        :icon="Bot"
        :title="props.hasQuery ? '没有匹配的 Worker' : '暂无 Worker'"
        :action="
          props.hasQuery
            ? undefined
            : { label: '创建第一个 Worker', onClick: () => emit('create') }
        "
      />
    </CardContent>
  </Card>
</template>
