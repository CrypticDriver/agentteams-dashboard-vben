<script setup lang="ts">
import { ref, watch } from 'vue';

/** Typing effect: reveals text character by character during streaming. */
const props = defineProps<{ speed?: number; text: string }>();

const cursorClass =
  'inline-block w-[0.4em] h-[1em] ml-0.5 align-text-bottom rounded-sm bg-current animate-pulse';

const count = ref(0);
let seenText = props.text;

// Reset the typing head when the message text is replaced; streaming appends
// extend the same text (the new text starts with what we already saw), so
// they must keep the head where it is.
watch(
  () => props.text,
  (text) => {
    if (seenText !== text && !text.startsWith(seenText)) {
      seenText = text;
      count.value = 0;
    }
  },
  { flush: 'sync' },
);

watch(
  [count, () => props.text.length, () => props.speed],
  (_values, _previous, onCleanup) => {
    if (count.value >= props.text.length) return;
    const timer = setTimeout(() => {
      count.value += 1;
    }, props.speed ?? 12);
    onCleanup(() => clearTimeout(timer));
  },
  { immediate: true },
);
</script>

<template>
  <span>{{ text.slice(0, count) }}<span :class="cursorClass"></span></span>
</template>
