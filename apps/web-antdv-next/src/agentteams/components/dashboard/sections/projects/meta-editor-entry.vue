<script setup lang="ts">
import type { MetaKind } from './meta-editor';

import { ref } from 'vue';

import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { Pencil } from '@lucide/vue';

import { targetKey, unsupportedMetaTargets } from './meta-editor';
import MetaEditorModal from './meta-editor.vue';

/** 「编辑 meta」入口：默认渲染，GET/PUT 返回 405/404 后静默隐藏（仅支持时可见）。 */
const props = withDefaults(
  defineProps<{
    class?: string;
    id: string;
    kind: MetaKind;
    label?: string;
    /** 卡片/行自身可点击时阻止事件冒泡（避免同时触发选中/展开）。 */
    stopPropagation?: boolean;
    teamId?: string;
    title?: string;
  }>(),
  {
    class: undefined,
    label: '编辑 meta',
    stopPropagation: true,
    teamId: undefined,
    title: undefined,
  },
);

const emit = defineEmits<{ saved: [] }>();

const supported = ref(
  !unsupportedMetaTargets.has(targetKey(props.kind, props.id)),
);
const open = ref(false);

function handleOpen(event: MouseEvent) {
  if (props.stopPropagation) event.stopPropagation();
  open.value = true;
}
function handleKeyDown(event: KeyboardEvent) {
  if (props.stopPropagation) event.stopPropagation();
}
function handleUnsupported() {
  unsupportedMetaTargets.add(targetKey(props.kind, props.id));
  supported.value = false;
}
</script>

<template>
  <template v-if="supported">
    <Button
      type="button"
      variant="outline"
      size="sm"
      :class="cn('h-11 gap-1 text-xs', props.class)"
      :title="`编辑${kind === 'task' ? '任务' : '项目'} meta（JSON，ETag 并发保护）`"
      @click="handleOpen"
      @keydown="handleKeyDown"
    >
      <Pencil class="h-3 w-3" aria-hidden="true" />
      {{ label }}
    </Button>
    <MetaEditorModal
      :open="open"
      :kind="kind"
      :id="id"
      :title="title"
      :team-id="teamId"
      @update:open="(next: boolean) => (open = next)"
      @unsupported="handleUnsupported"
      @saved="emit('saved')"
    />
  </template>
</template>
