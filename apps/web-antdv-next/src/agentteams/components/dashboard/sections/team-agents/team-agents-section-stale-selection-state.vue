<script setup lang="ts">
// A6：选中项已从数据中消失（刷新后改名/删除）→ 回落引导。
import { Button } from '@/components/ui/button';
import { AlertTriangle } from '@lucide/vue';

const props = defineProps<{
  buttonLabel: string;
  text: string;
}>();

const emit = defineEmits<{
  back: [];
}>();
</script>

<template>
  <div
    class="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 p-4 text-center"
  >
    <AlertTriangle class="size-5 text-muted-foreground" aria-hidden="true" />
    <p class="text-xs text-muted-foreground">{{ props.text }}</p>
    <Button
      size="sm"
      variant="outline"
      class="min-h-11 text-xs sm:min-h-9"
      @click="emit('back')"
    >
      {{ props.buttonLabel }}
    </Button>
  </div>
</template>
