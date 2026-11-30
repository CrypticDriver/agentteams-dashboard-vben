import { effectScope, nextTick, watch, watchEffect } from 'vue';

import { createPinia, getActivePinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  create,
  createJSONStorage,
  createStore,
  persist,
  shallow,
  useShallow,
} from './zstore';

interface CounterState {
  bump: () => void;
  count: number;
  items: string[];
  label: string;
  rename: (label: string) => void;
}

function makeCounter(id?: string) {
  return create<CounterState>()(
    (set, get) => ({
      bump: () => set({ count: get().count + 1 }),
      count: 0,
      items: [],
      label: 'a',
      rename: (label) => set(() => ({ label })),
    }),
    id,
  );
}

beforeEach(() => {
  setActivePinia(undefined);
});

describe('create: zustand semantics', () => {
  it('runs the creator exactly once and exposes the initial state', () => {
    const creator = vi.fn(() => ({ n: 1 }));
    const useStore = create<{ n: number }>()(creator);
    useStore.getState();
    useStore((s) => s.n);
    expect(creator).toHaveBeenCalledTimes(1);
    expect(useStore.getState()).toEqual({ n: 1 });
    expect(useStore.getInitialState()).toBe(useStore.getState());
  });

  it('supports both create<T>()(creator) and create<T>(creator)', () => {
    const curried = create<{ n: number }>()(() => ({ n: 1 }));
    const direct = create<{ n: number }>(() => ({ n: 2 }));
    expect(curried.getState().n).toBe(1);
    expect(direct.getState().n).toBe(2);
  });

  it('shallow-merges object partials and replaces the state object immutably', () => {
    const useStore = makeCounter();
    const before = useStore.getState();
    useStore.setState({ count: 5 });
    const after = useStore.getState();
    expect(after).not.toBe(before);
    expect(before.count).toBe(0);
    expect(after).toMatchObject({ count: 5, label: 'a' });
    expect(after.items).toBe(before.items);
    expect(after.bump).toBe(before.bump);
  });

  it('returns the same snapshot between sets', () => {
    const useStore = makeCounter();
    expect(useStore.getState()).toBe(useStore.getState());
  });

  it('supports functional set, in actions and via setState', () => {
    const useStore = makeCounter();
    useStore.getState().bump();
    useStore.getState().rename('b');
    useStore.setState((s) => ({ count: s.count + 10 }));
    expect(useStore.getState()).toMatchObject({ count: 11, label: 'b' });
  });

  it('treats returning the current state from an updater as a no-op', () => {
    const useStore = makeCounter();
    const listener = vi.fn();
    useStore.subscribe(listener);
    const before = useStore.getState();
    useStore.setState((s) => s);
    expect(listener).not.toHaveBeenCalled();
    expect(useStore.getState()).toBe(before);
  });

  it('replace=true swaps the whole state instead of merging', () => {
    const useStore = create<{ a?: number; b?: number }>()(() => ({
      a: 1,
      b: 2,
    }));
    useStore.setState({ a: 9 }, true);
    expect(useStore.getState()).toEqual({ a: 9 });
    expect('b' in useStore.getState()).toBe(false);
  });

  it('subscribe receives (state, prevState) synchronously and can unsubscribe', () => {
    const useStore = makeCounter();
    const calls: Array<[number, number]> = [];
    const unsubscribe = useStore.subscribe((state, prev) => {
      calls.push([state.count, prev.count]);
    });
    useStore.setState({ count: 1 });
    useStore.getState().bump();
    expect(calls).toEqual([
      [1, 0],
      [2, 1],
    ]);
    unsubscribe();
    useStore.setState({ count: 3 });
    expect(calls).toHaveLength(2);
  });

  it('listeners observe the already-updated snapshot through getState()', () => {
    const useStore = makeCounter();
    let seen = -1;
    useStore.subscribe(() => {
      seen = useStore.getState().count;
    });
    useStore.setState({ count: 4 });
    expect(seen).toBe(4);
  });
});

describe('useStore(selector): ComputedRef', () => {
  it('returns a computed that follows the selected slice', () => {
    const useStore = makeCounter();
    const count = useStore((s) => s.count);
    expect(count.value).toBe(0);
    useStore.setState({ count: 2 });
    expect(count.value).toBe(2);
  });

  it('returns the whole state when called without a selector', () => {
    const useStore = makeCounter();
    const state = useStore();
    expect(state.value).toBe(useStore.getState());
    useStore.setState({ label: 'z' });
    expect(state.value.label).toBe('z');
    expect(state.value).toBe(useStore.getState());
  });

  it('only notifies dependants when the selected value changes', async () => {
    const useStore = makeCounter();
    const count = useStore((s) => s.count);
    const seen: number[] = [];
    const scope = effectScope();
    scope.run(() => {
      watch(count, (value) => seen.push(value), { flush: 'sync' });
    });
    useStore.setState({ label: 'other' });
    expect(seen).toEqual([]);
    useStore.setState({ count: 1 });
    useStore.setState({ count: 1 });
    expect(seen).toEqual([1]);
    scope.stop();
  });

  it('drives watchEffect outside of a component', async () => {
    const useStore = makeCounter();
    const label = useStore((s) => s.label);
    const seen: string[] = [];
    const stop = watchEffect(() => {
      seen.push(label.value);
    });
    useStore.getState().rename('b');
    await nextTick();
    expect(seen).toEqual(['a', 'b']);
    stop();
  });

  it('without useShallow a derived array is a new reference on every set', () => {
    const useStore = makeCounter();
    const derived = useStore((s) => s.items.map((item) => item.toUpperCase()));
    const first = derived.value;
    useStore.setState({ count: 1 });
    expect(derived.value).not.toBe(first);
  });

  it('useShallow keeps the previous reference while the result is shallow-equal', () => {
    const useStore = makeCounter();
    useStore.setState({ items: ['x', 'y'] });
    const derived = useStore(
      useShallow((s) => s.items.map((item) => item.toUpperCase())),
    );
    const runs = vi.fn();
    const scope = effectScope();
    scope.run(() => {
      watch(derived, runs, { flush: 'sync' });
    });
    const first = derived.value;
    expect(first).toEqual(['X', 'Y']);

    useStore.setState({ count: 1 });
    expect(derived.value).toBe(first);
    expect(runs).not.toHaveBeenCalled();

    useStore.setState({ items: ['x', 'y', 'z'] });
    expect(derived.value).toEqual(['X', 'Y', 'Z']);
    expect(runs).toHaveBeenCalledTimes(1);
    scope.stop();
  });

  it('accepts an equality function as the second argument', () => {
    const useStore = makeCounter();
    const picked = useStore(
      (s) => ({ count: s.count }),
      (a, b) => a.count === b.count,
    );
    const first = picked.value;
    useStore.setState({ label: 'changed' });
    expect(picked.value).toBe(first);
    useStore.setState({ count: 7 });
    expect(picked.value).toEqual({ count: 7 });
  });
});

describe('shallow', () => {
  it('compares one level deep for objects, arrays, maps and sets', () => {
    expect(shallow({ a: 1, b: 'x' }, { a: 1, b: 'x' })).toBe(true);
    expect(shallow({ a: 1 }, { a: 1, b: 2 })).toBe(false);
    expect(shallow({ a: {} }, { a: {} })).toBe(false);
    expect(shallow([1, 2], [1, 2])).toBe(true);
    expect(shallow([1, 2], [2, 1])).toBe(false);
    expect(shallow([1], [1, 2])).toBe(false);
    expect(shallow(new Map([['a', 1]]), new Map([['a', 1]]))).toBe(true);
    expect(shallow(new Map([['a', 1]]), new Map([['a', 2]]))).toBe(false);
    expect(shallow(new Set([1, 2]), new Set([1, 2]))).toBe(true);
    expect(shallow(new Set([1, 2]), new Set([1, 3]))).toBe(false);
    expect(shallow(1, 1)).toBe(true);
    expect(shallow(null, {})).toBe(false);
    expect(shallow([], {})).toBe(false);
  });
});

interface PrefsState {
  setTheme: (theme: string) => void;
  setTransient: (value: number) => void;
  theme: string;
  transient: number;
}

function makePrefs(
  name: string,
  extra: Partial<Parameters<typeof persist<PrefsState, unknown>>[1]> = {},
) {
  return create<PrefsState>()(
    persist(
      (set) => ({
        setTheme: (theme) => set({ theme }),
        setTransient: (transient) => set({ transient }),
        theme: 'light',
        transient: 0,
      }),
      { name, ...extra },
    ),
  );
}

describe('persist', () => {
  it('writes the zustand envelope {"state":…,"version":N} under the same key', () => {
    const useStore = makePrefs('prefs-envelope', { version: 3 });
    expect(localStorage.getItem('prefs-envelope')).toBeNull();
    useStore.getState().setTheme('dark');
    expect(localStorage.getItem('prefs-envelope')).toBe(
      '{"state":{"theme":"dark","transient":0},"version":3}',
    );
  });

  it('defaults to version 0 and persists through api.setState as well', () => {
    const useStore = makePrefs('prefs-default-version');
    useStore.setState({ transient: 5 });
    expect(JSON.parse(localStorage.getItem('prefs-default-version')!)).toEqual({
      state: { theme: 'light', transient: 5 },
      version: 0,
    });
  });

  it('partialize limits what is written', () => {
    const useStore = makePrefs('prefs-partialize', {
      partialize: (state) => ({ theme: state.theme }),
    });
    useStore.getState().setTransient(9);
    expect(JSON.parse(localStorage.getItem('prefs-partialize')!)).toEqual({
      state: { theme: 'light' },
      version: 0,
    });
  });

  it('hydrates synchronously on creation and keeps actions', () => {
    localStorage.setItem(
      'prefs-hydrate',
      JSON.stringify({ state: { theme: 'dark' }, version: 0 }),
    );
    const useStore = makePrefs('prefs-hydrate');
    expect(useStore.getState().theme).toBe('dark');
    expect(useStore.getState().transient).toBe(0);
    expect(typeof useStore.getState().setTheme).toBe('function');
    expect(useStore.persist.hasHydrated()).toBe(true);
    expect(useStore.getInitialState().theme).toBe('light');
    expect(useStore((s) => s.theme).value).toBe('dark');
  });

  it('migrates older versions and rewrites the envelope with the new version', () => {
    localStorage.setItem(
      'prefs-migrate',
      JSON.stringify({ state: { mode: 'dark' }, version: 1 }),
    );
    const migrate = vi.fn((persisted: unknown, version: number) => {
      expect(version).toBe(1);
      return { theme: (persisted as { mode: string }).mode };
    });
    const useStore = makePrefs('prefs-migrate', {
      migrate,
      partialize: (state) => ({ theme: state.theme }),
      version: 2,
    });
    expect(migrate).toHaveBeenCalledTimes(1);
    expect(useStore.getState().theme).toBe('dark');
    expect(JSON.parse(localStorage.getItem('prefs-migrate')!)).toEqual({
      state: { theme: 'dark' },
      version: 2,
    });
  });

  it('does not call migrate when the stored version matches', () => {
    localStorage.setItem(
      'prefs-same-version',
      JSON.stringify({ state: { theme: 'warm' }, version: 2 }),
    );
    const migrate = vi.fn((persisted: unknown) => persisted);
    const useStore = makePrefs('prefs-same-version', { migrate, version: 2 });
    expect(migrate).not.toHaveBeenCalled();
    expect(useStore.getState().theme).toBe('warm');
  });

  it('ignores a mismatched version when no migrate is provided', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.setItem(
      'prefs-no-migrate',
      JSON.stringify({ state: { theme: 'dark' }, version: 1 }),
    );
    const useStore = makePrefs('prefs-no-migrate', { version: 2 });
    expect(useStore.getState().theme).toBe('light');
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('uses a custom merge', () => {
    localStorage.setItem(
      'prefs-merge',
      JSON.stringify({ state: { theme: 'scheduled' }, version: 0 }),
    );
    const useStore = makePrefs('prefs-merge', {
      merge: (persisted, current) => {
        const saved = persisted as Partial<PrefsState> | undefined;
        return {
          ...current,
          theme: saved?.theme === 'scheduled' ? 'light' : (saved?.theme ?? ''),
        };
      },
    });
    expect(useStore.getState().theme).toBe('light');
  });

  it('rehydrate() re-reads storage; clearStorage() removes the key', async () => {
    const useStore = makePrefs('prefs-rehydrate');
    expect(useStore.getState().theme).toBe('light');
    localStorage.setItem(
      'prefs-rehydrate',
      JSON.stringify({ state: { theme: 'dark' }, version: 0 }),
    );
    await useStore.persist.rehydrate();
    expect(useStore.getState().theme).toBe('dark');

    useStore.persist.clearStorage();
    expect(localStorage.getItem('prefs-rehydrate')).toBeNull();
    expect(useStore.getState().theme).toBe('dark');
  });

  it('skipHydration defers reading storage until rehydrate()', () => {
    localStorage.setItem(
      'prefs-skip',
      JSON.stringify({ state: { theme: 'dark' }, version: 0 }),
    );
    const useStore = makePrefs('prefs-skip', { skipHydration: true });
    expect(useStore.getState().theme).toBe('light');
    expect(useStore.persist.hasHydrated()).toBe(false);
    void useStore.persist.rehydrate();
    expect(useStore.getState().theme).toBe('dark');
    expect(useStore.persist.hasHydrated()).toBe(true);
  });

  it('calls onRehydrateStorage and onFinishHydration listeners', () => {
    localStorage.setItem(
      'prefs-callbacks',
      JSON.stringify({ state: { theme: 'dark' }, version: 0 }),
    );
    const after = vi.fn();
    const before = vi.fn(() => after);
    const useStore = makePrefs('prefs-callbacks', {
      onRehydrateStorage: before,
    });
    expect(before).toHaveBeenCalledTimes(1);
    expect(after).toHaveBeenCalledTimes(1);
    expect(after.mock.calls[0]![0]).toMatchObject({ theme: 'dark' });
    expect(after.mock.calls[0]![1]).toBeUndefined();

    const finished = vi.fn();
    const off = useStore.persist.onFinishHydration(finished);
    void useStore.persist.rehydrate();
    expect(finished).toHaveBeenCalledTimes(1);
    off();
    void useStore.persist.rehydrate();
    expect(finished).toHaveBeenCalledTimes(1);
  });

  it('reports a hydration failure to the onRehydrateStorage callback', () => {
    localStorage.setItem('prefs-broken', '{not json');
    const after = vi.fn();
    const useStore = makePrefs('prefs-broken', {
      onRehydrateStorage: () => after,
    });
    expect(useStore.getState().theme).toBe('light');
    expect(after).toHaveBeenCalledTimes(1);
    expect(after.mock.calls[0]![0]).toBeUndefined();
    expect(after.mock.calls[0]![1]).toBeInstanceOf(Error);
  });

  it('getOptions exposes name and version; explicit storage is honoured', () => {
    const backing = new Map<string, string>();
    const useStore = makePrefs('prefs-custom-storage', {
      storage: createJSONStorage(() => ({
        getItem: (key) => backing.get(key) ?? null,
        removeItem: (key) => backing.delete(key),
        setItem: (key, value) => backing.set(key, value),
      })),
      version: 4,
    });
    expect(useStore.persist.getOptions()).toMatchObject({
      name: 'prefs-custom-storage',
      version: 4,
    });
    useStore.getState().setTheme('dark');
    expect(localStorage.getItem('prefs-custom-storage')).toBeNull();
    expect(JSON.parse(backing.get('prefs-custom-storage')!)).toEqual({
      state: { theme: 'dark', transient: 0 },
      version: 4,
    });
  });

  it('keeps working (without persisting) when storage is unavailable', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const useStore = makePrefs('prefs-no-storage', {
      storage: createJSONStorage(() => {
        throw new Error('denied');
      }),
    });
    useStore.getState().setTheme('dark');
    expect(useStore.getState().theme).toBe('dark');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('awaits asynchronous storage', async () => {
    const backing = new Map<string, string>([
      ['prefs-async', JSON.stringify({ state: { theme: 'dark' }, version: 0 })],
    ]);
    const useStore = makePrefs('prefs-async', {
      storage: createJSONStorage(() => ({
        getItem: async (key) => backing.get(key) ?? null,
        removeItem: async (key) => void backing.delete(key),
        setItem: async (key, value) => void backing.set(key, value),
      })),
    });
    expect(useStore.getState().theme).toBe('light');
    expect(useStore.persist.hasHydrated()).toBe(false);
    await vi.waitFor(() => expect(useStore.persist.hasHydrated()).toBe(true));
    expect(useStore.getState().theme).toBe('dark');
  });
});

describe('createStore (vanilla)', () => {
  it('exposes getState/setState/subscribe without a hook', () => {
    const store = createStore<{ n: number }>()(() => ({ n: 1 }));
    const listener = vi.fn();
    const off = store.subscribe(listener);
    store.setState({ n: 2 });
    expect(store.getState()).toEqual({ n: 2 });
    expect(listener).toHaveBeenCalledWith({ n: 2 }, { n: 1 });
    off();
    expect(typeof store).toBe('object');
    expect('pinia' in store).toBe(false);
  });

  it('persists with the same envelope and isolates instances', () => {
    const make = (name: string) =>
      createStore<{ n: number }>()(
        persist(() => ({ n: 0 }), {
          name,
          storage: createJSONStorage(() => localStorage),
        }),
      );
    const a = make('vanilla-a');
    const b = make('vanilla-b');
    a.setState({ n: 1 });
    expect(b.getState().n).toBe(0);
    expect(localStorage.getItem('vanilla-a')).toBe(
      '{"state":{"n":1},"version":0}',
    );
    expect(localStorage.getItem('vanilla-b')).toBeNull();
    expect(make('vanilla-a').getState().n).toBe(1);
  });
});

describe('pinia integration', () => {
  afterEach(() => {
    setActivePinia(undefined);
  });

  it('works with no pinia at all', () => {
    expect(getActivePinia()).toBeUndefined();
    const useStore = makeCounter();
    useStore.getState().bump();
    expect(useStore((s) => s.count).value).toBe(1);
    expect(() => useStore.pinia()).toThrow(/no active pinia/);
  });

  it('uses the persist name or the explicit id as the pinia id', () => {
    expect(makePrefs('prefs-id').$id).toBe('prefs-id');
    expect(makeCounter('counter-explicit').$id).toBe('counter-explicit');
    expect(makeCounter().$id).toMatch(/^zstore:\d+$/);
  });

  it('pinia() and the facade read and write the same state', () => {
    const pinia = createPinia();
    setActivePinia(pinia);
    const useStore = makeCounter('counter-shared');
    useStore.setState({ count: 3 });

    const store = useStore.pinia();
    expect(store.$id).toBe('counter-shared');
    expect(store.count).toBe(3);
    expect(store.items).toBe(useStore.getState().items);

    // 外观写 → pinia 读
    useStore.getState().bump();
    expect(store.count).toBe(4);
    expect(store.$state.count).toBe(4);
    expect(pinia.state.value['counter-shared']!.count).toBe(4);

    // pinia 写 → 外观读（直接赋值、$patch、action）
    const listener = vi.fn();
    useStore.subscribe(listener);
    store.count = 10;
    expect(useStore.getState().count).toBe(10);
    store.$patch({ label: 'patched' });
    expect(useStore.getState().label).toBe('patched');
    store.bump();
    expect(useStore.getState().count).toBe(11);
    expect(listener).toHaveBeenCalledTimes(3);
    expect(useStore((s) => s.label).value).toBe('patched');
  });

  it('accepts an explicit pinia instance and returns the same store each time', () => {
    const pinia = createPinia();
    const useStore = makeCounter('counter-explicit-pinia');
    const store = useStore.pinia(pinia);
    expect(useStore.pinia(pinia)).toBe(store);
    useStore.setState({ label: 'x' });
    expect(store.label).toBe('x');
  });

  it('state fields are pinia state, function fields are actions', () => {
    const pinia = createPinia();
    const useStore = makeCounter('counter-shape');
    const store = useStore.pinia(pinia);
    expect(Object.keys(store.$state).toSorted()).toEqual([
      'count',
      'items',
      'label',
    ]);
    expect(typeof store.rename).toBe('function');
    const onAction = vi.fn();
    store.$onAction(onAction);
    store.rename('via-action');
    expect(onAction).toHaveBeenCalledTimes(1);
    expect(useStore.getState().label).toBe('via-action');
  });

  it('pinia-side writes are persisted through the same envelope', () => {
    const pinia = createPinia();
    const useStore = makePrefs('prefs-pinia-write');
    const store = useStore.pinia(pinia);
    store.theme = 'dark';
    expect(
      JSON.parse(localStorage.getItem('prefs-pinia-write')!).state.theme,
    ).toBe('dark');
  });

  it('a re-created store with the same id replaces the stale pinia entry', () => {
    const pinia = createPinia();
    const first = makeCounter('counter-dup');
    first.setState({ count: 1 });
    expect(first.pinia(pinia).count).toBe(1);

    const second = makeCounter('counter-dup');
    const store = second.pinia(pinia);
    expect(store.count).toBe(0);
    second.setState({ count: 5 });
    expect(store.count).toBe(5);
    expect(first.getState().count).toBe(1);
  });
});
