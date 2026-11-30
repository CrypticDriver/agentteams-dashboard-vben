<script setup lang="ts">
import type { SurfaceField } from '@/lib/runtime-surface';

import { Badge } from '@/components/ui/badge';

const props = defineProps<{ applies: SurfaceField['applies'] }>();
</script>

<template>
  <Badge
    v-if="props.applies === 'next-turn'"
    variant="secondary"
    class="text-xs"
  >
    下一轮生效
  </Badge>
  <Badge
    v-else-if="props.applies === 'restart'"
    variant="outline"
    class="border-red-500/40 text-xs text-red-600 dark:text-red-400"
  >
    需重启
  </Badge>
</template>
