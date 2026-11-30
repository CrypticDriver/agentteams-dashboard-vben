import type { Pinia, Store } from 'pinia';

/**
 * zustand 兼容层（PORTING-GUIDE §4）。
 *
 * 源工程的 store 文件写的是 `create<T>()((set, get) => ({...}))`，组件外大量使用
 * `useXStore.getState()/setState()/subscribe()`。这里用 Vue 响应式实现同一套
 * 语义，并把每个 store 额外注册成 Pinia setup store，方便 devtools 与宿主访问。
 *
 * - 状态单例在模块级：不依赖 pinia 是否已激活（单测里没有 app）。
 * - 状态按不可变方式替换：`set` 浅合并出新对象，`getState()` 在两次 `set` 之间
 *   返回同一个普通对象。
 * - `useXStore(selector?)` 返回 `ComputedRef`，组件内外都可调用。
 * - `persist` 的 localStorage 信封与 zustand 完全一致：`{"state":{…},"version":N}`。
 */
import type { ComputedRef, Ref } from 'vue';

import { computed, customRef, shallowRef } from 'vue';

import { defineStore, getActivePinia } from 'pinia';

// ───────────────────────────── 类型 ─────────────────────────────

type AnyFn = (...args: any[]) => any;

export type SetState<T> = (
  partial: ((state: T) => Partial<T> | T) | Partial<T> | T,
  replace?: boolean,
) => void;

export type GetState<T> = () => T;

export type StoreListener<T> = (state: T, prevState: T) => void;

export interface StoreApi<T> {
  getInitialState: () => T;
  getState: () => T;
  setState: SetState<T>;
  subscribe: (listener: StoreListener<T>) => () => void;
}

export type StateCreator<T, U = T> = (
  set: SetState<T>,
  get: GetState<T>,
  api: StoreApi<T>,
) => U;

export type ExtractState<S> = S extends { getState: () => infer T } ? T : never;

/** 同步或异步的字符串存储（localStorage / sessionStorage 形状）。 */
export interface StateStorage {
  getItem: (name: string) => null | Promise<null | string> | string;
  removeItem: (name: string) => unknown;
  setItem: (name: string, value: string) => unknown;
}

export interface StorageValue<S> {
  state: S;
  version?: number;
}

export interface PersistStorage<S> {
  getItem: (
    name: string,
  ) => null | Promise<null | StorageValue<S>> | StorageValue<S>;
  removeItem: (name: string) => unknown;
  setItem: (name: string, value: StorageValue<S>) => unknown;
}

export interface JsonStorageOptions {
  replacer?: (key: string, value: unknown) => unknown;
  reviver?: (key: string, value: unknown) => unknown;
}

export interface PersistOptions<S, PersistedState = S> {
  merge?: (persistedState: unknown, currentState: S) => S;
  migrate?: (
    persistedState: unknown,
    version: number,
  ) => PersistedState | Promise<PersistedState>;
  name: string;
  onRehydrateStorage?: (
    state: S,
    // oxlint-disable-next-line typescript/no-invalid-void-type -- 与 zustand 的 onRehydrateStorage 签名一致
  ) => ((state?: S, error?: unknown) => void) | void;
  partialize?: (state: S) => PersistedState;
  skipHydration?: boolean;
  storage?: PersistStorage<PersistedState> | undefined;
  version?: number;
}

export interface PersistApi<S, PersistedState = unknown> {
  clearStorage: () => void;
  getOptions: () => Partial<PersistOptions<S, PersistedState>>;
  hasHydrated: () => boolean;
  onFinishHydration: (fn: (state: S) => void) => () => void;
  onHydrate: (fn: (state: S) => void) => () => void;
  rehydrate: () => Promise<void> | void;
  setOptions: (options: Partial<PersistOptions<S, PersistedState>>) => void;
}

export interface WithPersist<S> {
  persist: PersistApi<S>;
}

declare const PERSISTED: unique symbol;

/** `persist(...)` 的返回值：类型上带标记，`create` 据此给 store 加上 `.persist`。 */
export type PersistedStateCreator<T> = StateCreator<T> & {
  readonly [PERSISTED]: true;
};

type DataKeys<T> = {
  [K in keyof T]: T[K] extends AnyFn ? never : K;
}[keyof T];
type ActionKeys<T> = {
  [K in keyof T]: T[K] extends AnyFn ? K : never;
}[keyof T];

/** store 在 Pinia 里的形状：数据字段是 state，函数字段是 action。 */
export type ZPiniaStore<T> = Store<
  string,
  Pick<T, DataKeys<T>>,
  Record<never, never>,
  Pick<T, ActionKeys<T>>
>;

export interface UseBoundStore<T> extends StoreApi<T> {
  (): ComputedRef<T>;
  <U>(
    selector: (state: T) => U,
    equalityFn?: (a: U, b: U) => boolean,
  ): ComputedRef<U>;
  /** Pinia store id：persist name、显式 id，或自动生成的 `zstore:N`。 */
  readonly $id: string;
  /** 懒获取对应的 Pinia setup store；不传则用当前激活的 pinia。 */
  pinia: (pinia?: Pinia) => ZPiniaStore<T>;
}

export interface Create {
  <T>(
    creator: PersistedStateCreator<T>,
    id?: string,
  ): UseBoundStore<T> & WithPersist<T>;
  <T>(creator: StateCreator<T>, id?: string): UseBoundStore<T>;
  <T>(): {
    (
      creator: PersistedStateCreator<T>,
      id?: string,
    ): UseBoundStore<T> & WithPersist<T>;
    (creator: StateCreator<T>, id?: string): UseBoundStore<T>;
  };
}

export interface CreateStore {
  <T>(creator: PersistedStateCreator<T>): StoreApi<T> & WithPersist<T>;
  <T>(creator: StateCreator<T>): StoreApi<T>;
  <T>(): {
    (creator: PersistedStateCreator<T>): StoreApi<T> & WithPersist<T>;
    (creator: StateCreator<T>): StoreApi<T>;
  };
}

// ───────────────────────────── vanilla 内核 ─────────────────────────────

interface Core<T> {
  api: StoreApi<T>;
  /** 每个数据字段一个模块级 ref：读取只追踪该字段，写入走 `setState`。 */
  fieldRef: (key: string) => Ref<unknown>;
  /** 整个 state 快照的 ref，selector 的 computed 依赖它。 */
  stateRef: Ref<T>;
}

function createCore<T>(createState: StateCreator<T>): Core<T> {
  let state = undefined as T;
  const stateRef = shallowRef(state) as Ref<T>;
  const listeners = new Set<StoreListener<T>>();
  const fieldTriggers = new Map<string, () => void>();
  const fieldRefs = new Map<string, Ref<unknown>>();

  const read = (source: T, key: string): unknown =>
    typeof source === 'object' && source !== null
      ? (source as Record<string, unknown>)[key]
      : undefined;

  const setState: SetState<T> = (partial, replace) => {
    const nextState =
      typeof partial === 'function'
        ? (partial as (state: T) => Partial<T> | T)(state)
        : partial;
    if (Object.is(nextState, state)) return;
    const previousState = state;
    state =
      (replace ?? (typeof nextState !== 'object' || nextState === null))
        ? (nextState as T)
        : Object.assign({}, state, nextState);
    stateRef.value = state;
    for (const [key, trigger] of fieldTriggers) {
      if (!Object.is(read(previousState, key), read(state, key))) trigger();
    }
    listeners.forEach((listener) => listener(state, previousState));
  };

  const getState = () => state;
  const getInitialState = () => initialState;
  const subscribe = (listener: StoreListener<T>) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };

  const fieldRef = (key: string): Ref<unknown> => {
    let existing = fieldRefs.get(key);
    if (!existing) {
      existing = customRef<unknown>((track, trigger) => {
        fieldTriggers.set(key, trigger);
        return {
          get: () => {
            track();
            return read(state, key);
          },
          // 经 api 取 setState：persist 会把它换成带落盘的版本。
          set: (value) => api.setState({ [key]: value } as Partial<T>),
        };
      });
      fieldRefs.set(key, existing);
    }
    return existing;
  };

  const api: StoreApi<T> = { getInitialState, getState, setState, subscribe };
  const initialState = (state = createState(setState, getState, api));
  stateRef.value = state;
  return { api, fieldRef, stateRef };
}

// ───────────────────────────── Pinia 外观 ─────────────────────────────

const OWNER = Symbol('zstore-owner');
let autoId = 0;

function createPiniaAccessor<T>(id: string, core: Core<T>) {
  // 原始值：对象会被 pinia 的 reactive 包一层，身份比较会失效。
  const token = Symbol(id);
  const useDefinition = defineStore(id, () => {
    const exposed: Record<string | symbol, unknown> = { [OWNER]: token };
    const current = core.api.getState() as Record<string, unknown>;
    for (const key of Object.keys(current)) {
      exposed[key] =
        typeof current[key] === 'function'
          ? (...args: unknown[]) =>
              (core.api.getState() as Record<string, AnyFn>)[key]!(...args)
          : core.fieldRef(key);
    }
    return exposed;
  });

  return (pinia?: Pinia): ZPiniaStore<T> => {
    const target = pinia ?? getActivePinia();
    if (!target) {
      throw new Error(
        `[zstore] "${id}": no active pinia. Pass one to pinia(), or call it after app.use(pinia).`,
      );
    }
    let store = useDefinition(target) as unknown as Record<symbol, unknown> & {
      $dispose: () => void;
    };
    // 同 id 的旧实例占位（模块被重新求值时会发生）：换成当前这一份。
    if (store[OWNER] !== token) {
      store.$dispose();
      Reflect.deleteProperty(target.state.value, id);
      store = useDefinition(target) as unknown as typeof store;
    }
    return store as unknown as ZPiniaStore<T>;
  };
}

// ───────────────────────────── create / createStore ─────────────────────────────

function bind<T>(createState: StateCreator<T>, explicitId?: string) {
  const core = createCore(createState);
  const { api, stateRef } = core;
  const persistApi = (api as Partial<WithPersist<T>>).persist;
  const id =
    explicitId ?? persistApi?.getOptions().name ?? `zstore:${++autoId}`;

  const useStore = (<U>(
    selector?: (state: T) => U,
    equalityFn?: (a: U, b: U) => boolean,
  ): ComputedRef<T | U> => {
    if (!selector) return computed(() => stateRef.value);
    if (!equalityFn) return computed(() => selector(stateRef.value));
    let hasPrev = false;
    let prev: U;
    return computed(() => {
      const next = selector(stateRef.value);
      if (hasPrev && equalityFn(prev, next)) return prev;
      hasPrev = true;
      prev = next;
      return next;
    });
  }) as UseBoundStore<T>;

  Object.assign(useStore, api, { pinia: createPiniaAccessor(id, core) });
  Object.defineProperty(useStore, '$id', { enumerable: true, value: id });
  return useStore;
}

export const create = (<T>(createState?: StateCreator<T>, id?: string) =>
  createState
    ? bind(createState, id)
    : (creator: StateCreator<T>, curriedId?: string) =>
        bind(creator, curriedId)) as Create;

/** vanilla store：不返回 hook，也不进 Pinia（`plugins/sandbox.ts` 要求每个插件互相隔离）。 */
export const createStore = (<T>(createState?: StateCreator<T>) =>
  createState
    ? createCore(createState).api
    : (creator: StateCreator<T>) => createCore(creator).api) as CreateStore;

// ───────────────────────────── shallow / useShallow ─────────────────────────────

function isIterable(value: object): value is Iterable<unknown> {
  return Symbol.iterator in value;
}

function hasIterableEntries(
  value: Iterable<unknown>,
): value is Iterable<unknown> & {
  entries: () => Iterable<[unknown, unknown]>;
} {
  return 'entries' in value;
}

function compareEntries(
  a: { entries: () => Iterable<[unknown, unknown]> },
  b: { entries: () => Iterable<[unknown, unknown]> },
): boolean {
  const mapA = a instanceof Map ? a : new Map(a.entries());
  const mapB = b instanceof Map ? b : new Map(b.entries());
  if (mapA.size !== mapB.size) return false;
  for (const [key, value] of mapA) {
    if (!mapB.has(key) || !Object.is(value, mapB.get(key))) return false;
  }
  return true;
}

function compareIterables(a: Iterable<unknown>, b: Iterable<unknown>): boolean {
  const iteratorA = a[Symbol.iterator]();
  const iteratorB = b[Symbol.iterator]();
  let nextA = iteratorA.next();
  let nextB = iteratorB.next();
  while (!nextA.done && !nextB.done) {
    if (!Object.is(nextA.value, nextB.value)) return false;
    nextA = iteratorA.next();
    nextB = iteratorB.next();
  }
  return !!nextA.done && !!nextB.done;
}

/** 与 `zustand/shallow` 的 `shallow` 同语义的一层浅比较。 */
export function shallow<T>(a: T, b: T): boolean {
  if (Object.is(a, b)) return true;
  if (
    typeof a !== 'object' ||
    a === null ||
    typeof b !== 'object' ||
    b === null
  ) {
    return false;
  }
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (isIterable(a) && isIterable(b)) {
    if (hasIterableEntries(a) && hasIterableEntries(b)) {
      return compareEntries(a, b);
    }
    return compareIterables(a, b);
  }
  return compareEntries(
    { entries: () => Object.entries(a) },
    { entries: () => Object.entries(b) },
  );
}

/**
 * 包一层 selector：结果与上一次浅相等时返回上一次的引用，
 * 于是 `useXStore(useShallow(sel))` 的 computed 不会因为新数组/新对象而触发更新。
 */
export function useShallow<S, U>(selector: (state: S) => U): (state: S) => U {
  let hasPrev = false;
  let prev: U;
  return (state) => {
    const next = selector(state);
    if (hasPrev && shallow(prev, next)) return prev;
    hasPrev = true;
    prev = next;
    return next;
  };
}

// ───────────────────────────── persist ─────────────────────────────

export function createJSONStorage<S>(
  getStorage: () => StateStorage,
  options?: JsonStorageOptions,
): PersistStorage<S> | undefined {
  let storage: StateStorage;
  try {
    storage = getStorage();
  } catch {
    // 存储不可用（隐私模式、非浏览器环境）
    return undefined;
  }
  return {
    getItem: (name) => {
      const parse = (text: null | string) =>
        text === null
          ? null
          : (JSON.parse(text, options?.reviver) as StorageValue<S>);
      const raw = storage.getItem(name) ?? null;
      return raw instanceof Promise ? raw.then(parse) : parse(raw);
    },
    removeItem: (name) => storage.removeItem(name),
    setItem: (name, value) =>
      storage.setItem(name, JSON.stringify(value, options?.replacer)),
  };
}

interface Thenable<V> {
  catch: (onRejected: (reason: unknown) => unknown) => Thenable<V>;
  then: <R>(
    onFulfilled: (value: V) => Promise<R> | R | Thenable<R>,
  ) => Thenable<R>;
}

/** 同步存储同步完成、异步存储走 Promise：保证 localStorage 在创建时同步 hydrate。 */
function toThenable<V, I>(
  fn: (input: I) => Promise<V> | V,
): (input: I) => Thenable<V> {
  return (input) => {
    try {
      const result = fn(input);
      if (result instanceof Promise) return result as unknown as Thenable<V>;
      return {
        catch() {
          return this;
        },
        // oxlint-disable-next-line unicorn/no-thenable -- 有意实现同步 thenable（同 zustand persist 的 toThenable）
        then(onFulfilled) {
          return toThenable(onFulfilled)(result) as Thenable<never>;
        },
      };
    } catch (error) {
      return {
        catch(onRejected) {
          return toThenable(onRejected)(error) as unknown as Thenable<V>;
        },
        // oxlint-disable-next-line unicorn/no-thenable -- 有意实现同步 thenable（同 zustand persist 的 toThenable）
        then() {
          return this as unknown as Thenable<never>;
        },
      };
    }
  };
}

export function persist<T, PersistedState = T>(
  config: StateCreator<T>,
  baseOptions: PersistOptions<T, PersistedState>,
): PersistedStateCreator<T> {
  const creator: StateCreator<T> = (set, get, api) => {
    let options = {
      merge: (persistedState: unknown, currentState: T): T => ({
        ...currentState,
        ...(persistedState as Partial<T>),
      }),
      partialize: (state: T) => state as unknown as PersistedState,
      storage: createJSONStorage<PersistedState>(() => localStorage),
      version: 0,
      ...baseOptions,
    };
    let hasHydrated = false;
    const hydrationListeners = new Set<(state: T) => void>();
    const finishHydrationListeners = new Set<(state: T) => void>();
    let storage = options.storage;

    if (!storage) {
      return config(
        (...args) => {
          console.warn(
            `[zustand persist middleware] Unable to update item '${options.name}', the given storage is currently unavailable.`,
          );
          set(...args);
        },
        get,
        api,
      );
    }

    const setItem = () => {
      const state = options.partialize({ ...get() });
      return storage!.setItem(options.name, {
        state,
        version: options.version,
      });
    };

    const savedSetState = api.setState;
    api.setState = (state, replace) => {
      savedSetState(state, replace);
      void setItem();
    };

    const configResult = config(
      (...args) => {
        set(...args);
        void setItem();
      },
      get,
      api,
    );
    api.getInitialState = () => configResult;

    let stateFromStorage: T | undefined;

    const hydrate = (): Promise<void> | void => {
      if (!storage) return;
      hasHydrated = false;
      hydrationListeners.forEach((cb) => cb(get() ?? configResult));
      const postRehydrationCallback =
        options.onRehydrateStorage?.(get() ?? configResult) || undefined;

      return toThenable(storage.getItem.bind(storage))(options.name)
        .then(
          (deserialized): [boolean, unknown] | Promise<[boolean, unknown]> => {
            if (deserialized) {
              if (
                typeof deserialized.version === 'number' &&
                deserialized.version !== options.version
              ) {
                if (options.migrate) {
                  const migration = options.migrate(
                    deserialized.state,
                    deserialized.version,
                  );
                  if (migration instanceof Promise) {
                    return migration.then((result): [boolean, unknown] => [
                      true,
                      result,
                    ]);
                  }
                  return [true, migration];
                }
                console.error(
                  `State loaded from storage couldn't be migrated since no migrate function was provided`,
                );
              } else {
                return [false, deserialized.state];
              }
            }
            return [false, undefined];
          },
        )
        .then(([migrated, migratedState]) => {
          stateFromStorage = options.merge(
            migratedState,
            get() ?? configResult,
          );
          set(stateFromStorage, true);
          if (migrated) return setItem();
        })
        .then(() => {
          postRehydrationCallback?.(stateFromStorage, undefined);
          stateFromStorage = get();
          hasHydrated = true;
          finishHydrationListeners.forEach((cb) => cb(stateFromStorage as T));
        })
        .catch((error) => {
          postRehydrationCallback?.(undefined, error);
        }) as unknown as Promise<void> | void;
    };

    const persistApi: PersistApi<T, PersistedState> = {
      clearStorage: () => {
        storage?.removeItem(options.name);
      },
      getOptions: () => options,
      hasHydrated: () => hasHydrated,
      onFinishHydration: (cb) => {
        finishHydrationListeners.add(cb);
        return () => {
          finishHydrationListeners.delete(cb);
        };
      },
      onHydrate: (cb) => {
        hydrationListeners.add(cb);
        return () => {
          hydrationListeners.delete(cb);
        };
      },
      rehydrate: () => hydrate(),
      setOptions: (newOptions) => {
        options = { ...options, ...newOptions };
        if (newOptions.storage) storage = newOptions.storage;
      },
    };
    (api as StoreApi<T> & { persist: unknown }).persist = persistApi;

    if (!options.skipHydration) void hydrate();
    return stateFromStorage || configResult;
  };
  return creator as PersistedStateCreator<T>;
}
