<script setup lang="ts">
import SectionEmptyState from '@/components/dashboard/section-empty-state.vue';
import { Card, CardContent } from '@/components/ui/card';
import { Crown } from '@lucide/vue';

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
        :icon="Crown"
        :title="props.hasQuery ? '没有匹配的 Manager' : '暂无 Manager'"
        :action="
          props.hasQuery
            ? undefined
            : { label: '创建第一个 Manager', onClick: () => emit('create') }
        "
      />
    </CardContent>
  </Card>
</template>
