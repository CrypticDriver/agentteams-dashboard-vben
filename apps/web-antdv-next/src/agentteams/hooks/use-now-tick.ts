import type { MaybeRefOrGetter, Ref } from 'vue';

import { ref, toValue, watch } from 'vue';

/**
 * Ticking clock for relative-time displays ("空闲 12 分钟"). Re-renders the
 * subscriber every `intervalMs`; paused when the tab is hidden.
 */
export function useNowTick(
  intervalMs: MaybeRefOrGetter<number> = 30_000,
): Readonly<Ref<number>> {
  const now = ref(Date.now());

  watch(
    () => toValue(intervalMs),
    (ms, _prev, onCleanup) => {
      const tick = () => {
        now.value = Date.now();
      };
      const id = window.setInterval(tick, ms);
      const onVisible = () => {
        if (document.visibilityState === 'visible') tick();
      };
      document.addEventListener('visibilitychange', onVisible);
      onCleanup(() => {
        window.clearInterval(id);
        document.removeEventListener('visibilitychange', onVisible);
      });
    },
    { immediate: true },
  );

  return now;
}
