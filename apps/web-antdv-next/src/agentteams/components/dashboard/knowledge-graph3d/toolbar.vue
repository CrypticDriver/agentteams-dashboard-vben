<script setup lang="ts">
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';

/** 工具条（插件同款：缩放/适配/自动旋转/引擎标注/回到 2D）。 */
defineProps<{
  autoRotate: boolean;
  ready: boolean;
}>();

const emit = defineEmits<{
  exit3d: [];
  fit: [];
  'update:autoRotate': [checked: boolean];
  zoomIn: [];
  zoomOut: [];
}>();

const ENGINE_CREDIT = '3d-force-graph (MIT) + three.js (MIT)';
</script>

<template>
  <div class="mb-1.5 flex flex-wrap items-center gap-1.5">
    <Button
      variant="outline"
      size="sm"
      class="h-7 w-7 p-0 text-xs"
      :disabled="!ready"
      aria-label="放大"
      @click="emit('zoomIn')"
    >
      ＋
    </Button>
    <Button
      variant="outline"
      size="sm"
      class="h-7 w-7 p-0 text-xs"
      :disabled="!ready"
      aria-label="缩小"
      @click="emit('zoomOut')"
    >
      －
    </Button>
    <Button
      variant="outline"
      size="sm"
      class="h-7 px-2 text-xs"
      :disabled="!ready"
      @click="emit('fit')"
    >
      适配视图
    </Button>
    <Switch
      id="graph3d-rotate"
      :checked="autoRotate"
      :disabled="!ready"
      @update:checked="emit('update:autoRotate', $event)"
    />
    <label
      for="graph3d-rotate"
      class="cursor-pointer select-none text-xs text-muted-foreground"
    >
      自动旋转
    </label>
    <span class="flex-1"></span>
    <span :title="ENGINE_CREDIT" class="text-xs text-muted-foreground">
      引擎：{{ ENGINE_CREDIT }}
    </span>
    <Button
      variant="outline"
      size="sm"
      class="h-7 px-2 text-xs"
      @click="emit('exit3d')"
    >
      回到 2D
    </Button>
  </div>
</template>
