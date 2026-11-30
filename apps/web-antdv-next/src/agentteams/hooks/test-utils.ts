import { mount } from '@vue/test-utils';
import { defineComponent } from 'vue';

import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';

const mounted = new Set<() => void>();

/**
 * Vue counterpart of `renderHook`: runs a composable inside the setup of a
 * render-less host component that has vue-query installed.
 */
export function renderComposable<T>(
  setup: () => T,
  queryClient: QueryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  }),
): { queryClient: QueryClient; result: T; unmount: () => void } {
  let result!: T;
  const wrapper = mount(
    defineComponent({
      setup() {
        result = setup();
        return () => null;
      },
    }),
    { global: { plugins: [[VueQueryPlugin, { queryClient }]] } },
  );
  const unmount = () => {
    if (!mounted.delete(unmount)) return;
    wrapper.unmount();
  };
  mounted.add(unmount);
  return { queryClient, result, unmount };
}

/** Unmount every host component still mounted (`afterEach(cleanup)`). */
export function cleanup(): void {
  for (const unmount of mounted) unmount();
}
