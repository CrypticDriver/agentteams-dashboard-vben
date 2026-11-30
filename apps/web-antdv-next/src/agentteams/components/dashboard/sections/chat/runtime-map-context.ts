import type { WorkerRuntime } from '@/lib/agentteams-api';

import type { ComputedRef, InjectionKey, PropType } from 'vue';

import { computed, defineComponent, inject, provide } from 'vue';

/**
 * MXID → owning worker lookup. Built in ChatSection from the workers list
 * (`WorkerResponse.matrixUserID`) and consumed by ChatRoom to stamp each
 * DisplayMessage with its runtime / workerName (任务书 §6.2.1 / R1).
 *
 * The context is optional: message components render fine without a provider
 * (runtime stays unknown, no corner badges), which keeps standalone tests
 * and story-style usage free of provider wiring.
 */
export interface RuntimeMapEntry {
  runtime: WorkerRuntime;
  workerName: string;
}

export type RuntimeMap = Record<string, RuntimeMapEntry>;

export const RUNTIME_MAP_KEY: InjectionKey<ComputedRef<RuntimeMap>> =
  Symbol('runtime-map');

const EMPTY_MAP: RuntimeMap = {};
const EMPTY_MAP_REF = computed(() => EMPTY_MAP);

export const RuntimeMapProvider = defineComponent({
  name: 'RuntimeMapProvider',
  props: {
    map: { type: Object as PropType<RuntimeMap>, required: true },
  },
  setup(props, { slots }) {
    provide(
      RUNTIME_MAP_KEY,
      computed(() => props.map),
    );
    return () => slots.default?.();
  },
});

/** Returns the MXID → worker map, or an empty object outside a provider. */
export function useRuntimeMap(): ComputedRef<RuntimeMap> {
  return inject(RUNTIME_MAP_KEY, undefined) ?? EMPTY_MAP_REF;
}
