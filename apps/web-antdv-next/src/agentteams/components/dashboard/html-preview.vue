<script setup lang="ts">
import { computed } from 'vue';

import { escapeHtml } from '@/lib/utils';

/**
 * Sandboxed HTML preview. The document is injected with srcDoc so the
 * generated markup never runs inside the dashboard origin: the sandbox
 * intentionally omits `allow-same-origin`, which gives the frame an opaque
 * origin and keeps its scripts away from cookies / storage / the parent DOM.
 *
 * `baseHref` lets a single-file artifact resolve relative asset URLs against
 * its own location (the download proxy URL).
 */
const props = defineProps<{
  baseHref?: string;
  // 这里只收 string：类型里带 boolean 的话，Vue 会把没传的 prop 补成 false，下面的 ?? 缺省类就不生效了。
  class?: string;
  html: string;
  title: string;
}>();

const srcDoc = computed(() => {
  if (!props.baseHref) return props.html;
  const base = `<base href="${escapeHtml(props.baseHref)}" target="_blank" />`;
  return /<head(?=[\s>])/i.test(props.html)
    ? props.html.replace(/<head(?=[\s>])([^>]*)>/i, `<head$1>${base}`)
    : `${base}${props.html}`;
});
</script>

<template>
  <iframe
    sandbox="allow-scripts allow-forms allow-modals allow-popups allow-downloads"
    referrerpolicy="no-referrer"
    :srcdoc="srcDoc"
    :title="props.title"
    :class="
      props.class ?? 'h-[60vh] min-h-[320px] w-full rounded-md border bg-white'
    "
  ></iframe>
</template>
