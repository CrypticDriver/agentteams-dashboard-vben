<script setup lang="ts">
// 选中独立 Worker 时的中栏上下文卡（替代「团队不存在」空态）。
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Info } from '@lucide/vue';

const props = defineProps<{
  name: string;
}>();

const emit = defineEmits<{
  back: [];
}>();
</script>

<template>
  <div class="space-y-2.5 p-3">
    <div class="flex min-w-0 items-center gap-2">
      <span class="min-w-0 flex-1 truncate text-sm font-semibold">
        {{ props.name }}
      </span>
      <Badge variant="outline" class="shrink-0 text-xs">未归属团队</Badge>
    </div>
    <div
      class="flex items-start gap-2 rounded-md border bg-muted/20 p-2 text-xs"
    >
      <Info
        class="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
        aria-hidden="true"
      />
      <p class="min-w-0">
        该 Worker 未归属任何团队（独立
        Worker）：能运行、能被私聊，但不参与团队任务。
        <span class="mt-1 block text-muted-foreground">
          加进团队：打开目标团队 → 团队设置 →「加入 Worker」一键加入。
        </span>
      </p>
    </div>
    <Button
      size="sm"
      variant="outline"
      class="min-h-11 text-xs sm:min-h-9"
      @click="emit('back')"
    >
      回团队列表
    </Button>
  </div>
</template>
