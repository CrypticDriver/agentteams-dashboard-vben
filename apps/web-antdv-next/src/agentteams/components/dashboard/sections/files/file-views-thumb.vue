<script setup lang="ts">
import type { HumanFileEntry } from '@/lib/human-files-api';

import { onMounted, onUnmounted, ref, watch } from 'vue';

import { humanFilesApi } from '@/lib/human-files-api';

import { isImageName } from './file-views';
import FileGlyph from './file-views-file-glyph.vue';

const props = defineProps<{
  entry: HumanFileEntry;
  humanName: string;
}>();

const url = ref<null | string>(null);
const el = ref<HTMLDivElement | null>(null);

let dispose: (() => void) | null = null;

function start() {
  const entry = props.entry;
  const humanName = props.humanName;
  if (!isImageName(entry.name)) return;
  let cancelled = false;
  let objectUrl: null | string = null;
  let started = false;

  const load = async () => {
    if (started) return;
    started = true;
    try {
      const blob = await humanFilesApi.download(
        humanName,
        entry.path ?? entry.name,
        { size: entry.size },
      );
      if (cancelled) return;
      objectUrl = URL.createObjectURL(blob);
      url.value = objectUrl;
    } catch {
      /* 缩略图失败 → 图标兜底 */
    }
  };

  const target = el.value;
  if (target && typeof IntersectionObserver !== 'undefined') {
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        void load();
      }
    });
    io.observe(target);
    dispose = () => {
      cancelled = true;
      io.disconnect();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
    return;
  }
  void load();
  dispose = () => {
    cancelled = true;
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  };
}

// 对应原版 useEffect([humanName, entry.name, entry.path, entry.size])：
// 挂载后跑一次（此时根节点 ref 已就绪），依赖变化时先清理再重跑。
onMounted(start);

watch(
  () =>
    [
      props.humanName,
      props.entry.name,
      props.entry.path,
      props.entry.size,
    ] as const,
  () => {
    dispose?.();
    dispose = null;
    start();
  },
  { flush: 'post' },
);

onUnmounted(() => {
  dispose?.();
  dispose = null;
});
</script>

<template>
  <div
    ref="el"
    class="flex h-20 w-full items-center justify-center overflow-hidden rounded-md bg-muted/40"
  >
    <img
      v-if="url"
      :src="url"
      :alt="props.entry.name"
      class="h-full w-full object-cover"
      loading="lazy"
    />
    <FileGlyph v-else :entry="props.entry" class="size-7" />
  </div>
</template>
