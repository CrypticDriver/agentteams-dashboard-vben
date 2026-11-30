<script setup lang="ts">
import type { Banner } from './qwenpaw-runtime-config-panel';

import { AlertCircle, AlertTriangle, Check } from '@lucide/vue';

import { bannerClass } from './qwenpaw-runtime-config-panel';

const props = defineProps<{ entry: Banner }>();
</script>

<template>
  <p
    :class="`flex items-start gap-1.5 rounded-md border p-2 text-xs ${bannerClass(props.entry.kind)}`"
  >
    <Check
      v-if="props.entry.kind === 'ok'"
      class="mt-0.5 h-3.5 w-3.5 shrink-0"
      aria-hidden="true"
    />
    <AlertTriangle
      v-else-if="props.entry.kind === 'warn'"
      class="mt-0.5 h-3.5 w-3.5 shrink-0"
      aria-hidden="true"
    />
    <AlertCircle
      v-else
      class="mt-0.5 h-3.5 w-3.5 shrink-0"
      aria-hidden="true"
    />
    <span class="min-w-0 flex-1">{{ props.entry.text }}</span>
  </p>
</template>
