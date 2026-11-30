<script setup lang="ts">
/**
 * 消息操作行上的小图标按钮。
 *
 * 原版 `iconNode` → 默认插槽；不给插槽且传了 `icon`（svg path）时画内置图标。
 * 原版 `onClick` → `click` 事件（必传回调、不看返回值）。
 */
const props = defineProps<{
  icon?: string;
  title: string;
  /** 追加到按钮上的色类（复制失败时标红），不传就走默认的 muted。 */
  tone?: string;
}>();

const emit = defineEmits<{ click: [event: MouseEvent] }>();
</script>

<template>
  <button
    :class="`group/action relative p-1 text-muted-foreground hover:text-foreground transition-colors ${props.tone ?? ''}`"
    :aria-label="props.title"
    @click="emit('click', $event)"
  >
    <slot>
      <svg
        v-if="props.icon"
        width="12"
        height="12"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        :aria-label="props.title"
      >
        <path :d="props.icon" />
      </svg>
    </slot>
    <span
      aria-hidden="true"
      class="pointer-events-none invisible absolute bottom-full left-1/2 z-20 mb-1 -translate-x-1/2 whitespace-nowrap rounded-md bg-popover px-2 py-1 text-xs text-popover-foreground shadow-sm ring-1 ring-border group-hover/action:visible group-focus-visible/action:visible"
    >
      {{ props.title }}
    </span>
  </button>
</template>
