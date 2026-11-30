<script setup lang="ts">
import type { ClassProp } from '../_shared/types';
import type { AvatarImageStatus } from './context';

import { inject, onBeforeUnmount, ref, watch } from 'vue';

import { cn } from '@/lib/utils';

import { AVATAR_KEY } from './context';

const props = withDefaults(
  defineProps<{ class?: ClassProp; src?: null | string }>(),
  { class: undefined, src: undefined },
);

const emit = defineEmits<{
  loadingStatusChange: [status: AvatarImageStatus];
}>();

const ctx = inject(AVATAR_KEY, undefined);
const status = ref<AvatarImageStatus>('idle');
let probe: HTMLImageElement | undefined;

function setStatus(next: AvatarImageStatus) {
  status.value = next;
  if (ctx) ctx.status.value = next;
  if (next !== 'idle') emit('loadingStatusChange', next);
}

// 与 Radix 一致：先在内存里探测图片能否加载，成功才渲染 <img>，否则由
// AvatarFallback 顶上（不会闪出浏览器的破图图标）。
watch(
  () => props.src,
  (src) => {
    if (probe) {
      probe.removeEventListener('load', onLoad);
      probe.removeEventListener('error', onError);
      probe = undefined;
    }
    if (!src) {
      setStatus('error');
      return;
    }
    if (typeof window === 'undefined') return;
    const image = new window.Image();
    probe = image;
    setStatus('loading');
    image.addEventListener('load', onLoad);
    image.addEventListener('error', onError);
    image.src = src;
    if (image.complete && image.naturalWidth > 0) setStatus('loaded');
  },
  { immediate: true },
);

function onLoad() {
  setStatus('loaded');
}

function onError() {
  setStatus('error');
}

onBeforeUnmount(() => {
  if (probe) {
    probe.removeEventListener('load', onLoad);
    probe.removeEventListener('error', onError);
  }
  if (ctx) ctx.status.value = 'idle';
});
</script>

<template>
  <img
    v-if="status === 'loaded'"
    data-slot="avatar-image"
    :src="props.src ?? undefined"
    :class="cn('aspect-square size-full', props.class)"
  />
</template>
