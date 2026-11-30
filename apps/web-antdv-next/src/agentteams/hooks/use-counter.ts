import type { MaybeRefOrGetter, Ref } from 'vue';

import { ref, toValue, watch } from 'vue';

export function useCounter(
  end: MaybeRefOrGetter<number>,
  duration: MaybeRefOrGetter<number> = 1000,
): Readonly<Ref<number>> {
  const count = ref(0);
  let prevEnd = 0;

  watch(
    [() => toValue(end), () => toValue(duration)],
    ([endValue, durationValue], _prev, onCleanup) => {
      if (endValue === prevEnd) return;
      const start = prevEnd;
      const diff = endValue - start;
      if (diff === 0) return;

      const startTime = performance.now();
      let rafId: number;
      const step = (currentTime: number) => {
        const elapsed = currentTime - startTime;
        const progress = Math.min(elapsed / durationValue, 1);
        // Ease out cubic
        const eased = 1 - (1 - progress) ** 3;
        count.value = Math.round(start + diff * eased);
        if (progress < 1) {
          rafId = requestAnimationFrame(step);
        } else {
          prevEnd = endValue;
        }
      };
      rafId = requestAnimationFrame(step);

      onCleanup(() => {
        cancelAnimationFrame(rafId);
        prevEnd = endValue;
      });
    },
    { immediate: true },
  );

  return count;
}
