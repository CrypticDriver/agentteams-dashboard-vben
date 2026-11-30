<script setup lang="ts">
import { ref, watch } from 'vue';

import { Loader2 } from '@lucide/vue';

const props = defineProps<{ chart: string }>();

const svg = ref<null | string>(null);
const error = ref<null | string>(null);
const loading = ref(true);

watch(
  () => props.chart,
  (chart, _previous, onCleanup) => {
    let cancelled = false;
    onCleanup(() => {
      cancelled = true;
    });

    const initAndRender = async () => {
      loading.value = true;
      error.value = null;
      svg.value = null;
      try {
        const mod = await import('mermaid');
        if (cancelled) return;
        const mermaid = mod.default || mod;
        // Theme follows the app theme classes (see lib/theme/apply.ts):
        // dark / high-contrast roots get mermaid's dark palette, light
        // roots get 'default' (UI-04).
        const root = document.documentElement;
        const mermaidTheme =
          root.classList.contains('dark') ||
          root.classList.contains('high-contrast')
            ? 'dark'
            : 'default';
        mermaid.initialize({
          startOnLoad: false,
          theme: mermaidTheme,
          // Explicit: v-html below relies on mermaid's
          // sanitizing; never depend on the library default silently.
          securityLevel: 'strict',
          flowchart: { useMaxWidth: true, htmlLabels: true },
          sequence: { useMaxWidth: true },
          gantt: { useMaxWidth: true },
        });

        const id = `mermaid-${Date.now()}-${Math.random().toString(36).slice(2)}`;
        const { svg: renderedSvg } = await mermaid.render(id, chart);
        if (!cancelled) {
          svg.value = renderedSvg;
          loading.value = false;
        }
      } catch (error_) {
        if (!cancelled) {
          error.value = error_ instanceof Error ? error_.message : '渲染失败';
          loading.value = false;
        }
      }
    };

    void initAndRender();
  },
  { immediate: true },
);
</script>

<template>
  <div class="my-2 rounded-lg border border-border bg-muted/30 overflow-hidden">
    <div
      class="flex items-center justify-between px-3 py-1.5 bg-muted text-xs text-muted-foreground border-b border-border"
    >
      <span class="flex items-center gap-1.5 font-medium">
        <svg
          viewBox="0 0 24 24"
          width="12"
          height="12"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          class="text-emerald-500 shrink-0"
        >
          <polygon points="12 2 2 7 12 12 22 7 12 2" />
          <polyline points="2 17 12 22 22 17" />
          <polyline points="2 12 12 17 22 12" />
        </svg>
        流程图
      </span>
    </div>
    <div class="p-3 overflow-x-auto">
      <div v-if="loading" class="flex items-center justify-center py-8">
        <Loader2
          class="w-4 h-4 animate-spin text-muted-foreground"
          aria-hidden="true"
        />
        <span class="ml-2 text-xs text-muted-foreground">渲染中...</span>
      </div>
      <div
        v-else-if="error"
        class="text-xs text-red-600 dark:text-red-400 py-2 font-mono break-all"
      >
        {{ error }}
      </div>
      <div v-else-if="svg" class="mermaid-svg min-w-max" v-html="svg"></div>
    </div>
  </div>
</template>
