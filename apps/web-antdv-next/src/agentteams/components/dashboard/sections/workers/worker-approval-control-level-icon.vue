<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  color: string;
  lv: string;
  size: number;
}>();

const APPROVAL_ICON: Record<string, { circle?: boolean; d: string }> = {
  STRICT: { circle: true, d: 'm4.9 4.9 14.2 14.2' },
  SMART: {
    d: 'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z M12 9v4 M12 17h.01',
  },
  AUTO: {
    d: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
  },
  OFF: { circle: true, d: 'm9 12 2 2 4-4' },
};

const spec = computed(() => APPROVAL_ICON[props.lv]);
</script>

<template>
  <svg
    v-if="spec"
    :width="props.size"
    :height="props.size"
    viewBox="0 0 24 24"
    fill="none"
    :stroke="props.color"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    class="shrink-0"
  >
    <circle v-if="spec.circle" cx="12" cy="12" r="10" />
    <path :d="spec.d" />
  </svg>
</template>
