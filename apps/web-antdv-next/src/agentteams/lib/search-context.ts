import type { InjectionKey, Ref } from 'vue';

import { hasInjectionContext, inject, provide, ref } from 'vue';

interface SearchContextType {
  searchQuery: Ref<string>;
  setSearchQuery: (_query: string) => void;
}

const SEARCH_KEY: InjectionKey<SearchContextType> = Symbol('agentteams-search');

/**
 * Vue counterpart of the React `<SearchProvider>`: call once in the setup of
 * the component that wrapped the dashboard with the provider.
 */
export function provideSearch(): SearchContextType {
  const searchQuery = ref('');
  const context: SearchContextType = {
    searchQuery,
    setSearchQuery: (query) => {
      searchQuery.value = query;
    },
  };
  provide(SEARCH_KEY, context);
  return context;
}

/** Without a provider: empty query and a no-op setter (the React context default). */
export function useSearch(): SearchContextType {
  const context = hasInjectionContext()
    ? inject(SEARCH_KEY, undefined)
    : undefined;
  return context ?? { searchQuery: ref(''), setSearchQuery: () => {} };
}
