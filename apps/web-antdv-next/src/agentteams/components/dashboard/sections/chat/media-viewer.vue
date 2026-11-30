<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';

import { Button } from '@/components/ui/button';
import { Download, Loader2, X } from '@lucide/vue';

/**
 * Full-screen image lightbox for chat media messages (element-web style).
 * Click backdrop / Esc / X to close; header offers a forced-download link.
 * Rendered via a portal-free fixed overlay; keyboard handling is local.
 */
const props = defineProps<{
  /** Filename shown in the header and used by the download link. */
  filename: string;
  /** Direct HTTP URL of the full-size media. */
  src: string;
}>();

const emit = defineEmits<{ close: [] }>();

const loading = ref(true);
const failed = ref(false);

function onClose() {
  emit('close');
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') onClose();
}

let prevOverflow = '';

onMounted(() => {
  document.addEventListener('keydown', onKey);
  // Lock background scroll while open.
  prevOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
});

onBeforeUnmount(() => {
  document.removeEventListener('keydown', onKey);
  document.body.style.overflow = prevOverflow;
});

const downloadHref = computed(() => {
  // src may be relative (Next.js media proxy) — plain string concat handles
  // both relative and absolute URLs without URL() parsing.
  if (props.src.includes('download=true')) return props.src;
  return props.src.includes('?')
    ? `${props.src}&download=true`
    : `${props.src}?download=true`;
});

function onError() {
  loading.value = false;
  failed.value = true;
}
</script>

<template>
  <div
    class="fixed inset-0 z-[100] flex flex-col bg-black/85 backdrop-blur-sm"
    role="dialog"
    aria-modal="true"
    :aria-label="`图片预览 ${props.filename}`"
    @click="onClose"
  >
    <!-- Header: filename + actions. stopPropagation keeps clicks from closing. -->
    <div
      class="flex items-center gap-2 px-4 py-2.5 text-white/90 shrink-0"
      @click.stop
    >
      <p class="text-sm truncate flex-1">{{ props.filename }}</p>
      <a
        :href="downloadHref"
        target="_blank"
        rel="noopener noreferrer"
        download
        class="inline-flex items-center gap-1.5 rounded-md px-2.5 h-8 text-xs bg-white/10 hover:bg-white/20 transition-colors"
        title="下载图片"
      >
        <Download class="w-3.5 h-3.5" aria-hidden="true" />
        下载
      </a>
      <Button
        variant="ghost"
        size="sm"
        class="h-8 w-8 p-0 text-white/80 hover:text-white hover:bg-white/20"
        title="关闭 (Esc)"
        @click="onClose"
      >
        <X class="w-4 h-4" aria-hidden="true" />
      </Button>
    </div>
    <!-- Image stage -->
    <div
      class="flex-1 min-h-0 flex items-center justify-center p-4"
      @click="onClose"
    >
      <Loader2
        v-if="loading && !failed"
        class="w-8 h-8 text-white/70 animate-spin"
        aria-hidden="true"
      />
      <p v-if="failed" class="text-sm text-white/70">
        图片加载失败，请尝试下载查看
      </p>
      <img
        :src="props.src"
        :alt="props.filename"
        :class="
          loading || failed
            ? 'hidden'
            : 'max-w-full max-h-full object-contain rounded-lg shadow-2xl'
        "
        @load="loading = false"
        @error="onError"
        @click.stop
      />
    </div>
  </div>
</template>
