<script setup lang="ts">
// 文本产物的逐行源码视图（原版 SourceView）：点行号锚定 / 取消行级评论。
// pre 内空白会原样保留，所以模板里子节点之间不能有换行缩进。
import { computed } from 'vue';

const props = defineProps<{
  anchorLine: null | number;
  text: string;
}>();

const emit = defineEmits<{ anchor: [line: null | number] }>();

const lines = computed(() => props.text.split('\n'));
</script>

<template>
  <pre
    class="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed"
  ><span v-for="(lineText, i) in lines" :key="i + 1" :class="`flex ${anchorLine === i + 1 ? 'bg-sky-500/15' : 'hover:bg-accent/40'} rounded cursor-pointer`" :title="`点击${anchorLine === i + 1 ? '取消' : '锚定'} L${i + 1} 评论`" @click="emit('anchor', anchorLine === i + 1 ? null : i + 1)"><span class="w-8 shrink-0 select-none text-right pr-2 text-muted-foreground/60">{{ i + 1 }}</span><span class="min-w-0 flex-1">{{ lineText || ' ' }}</span></span></pre>
</template>
