/**
 * Zustand's testing mock (zustand.docs.pmnd.rs/learn/guides/testing): every
 * store `create` or `createStore` makes registers a reset, which `jest.setup.js`
 * runs before each test. A persisted store resets to a fresh install: its
 * initial state, which `persist` writes over the stored one, hydrated again.
 * (zustand 5.0.15; probe `storeReset.library.test.ts`)
 */
import type * as Zustand from 'zustand';

const actual = jest.requireActual<typeof Zustand>('zustand');

export const { useStore } = actual;

interface Persisted {
  persist: { rehydrate: () => Promise<void> | void };
}

const isPersisted = (store: object): store is Persisted => 'persist' in store;

// On `globalThis`, so a store a test makes again after `jest.resetModules()`
// still resets.
const RESETS = Symbol.for('sous-chef.storeResets');
const registry = globalThis as { [RESETS]?: Set<() => Promise<void>> };
const resets = (registry[RESETS] ??= new Set());

const register = <S extends Zustand.StoreApi<unknown>>(store: S): S => {
  resets.add(async () => {
    store.setState(store.getInitialState(), true);
    if (isPersisted(store)) await store.persist.rehydrate();
  });
  return store;
};

export const create = (<T>(creator?: Zustand.StateCreator<T>) =>
  creator
    ? register(actual.create(creator))
    : (later: Zustand.StateCreator<T>) =>
        register(actual.create(later))) as typeof Zustand.create;

export const createStore = (<T>(creator?: Zustand.StateCreator<T>) =>
  creator
    ? register(actual.createStore(creator))
    : (later: Zustand.StateCreator<T>) =>
        register(actual.createStore(later))) as typeof Zustand.createStore;

export const resetAllStores = async (): Promise<void> => {
  for (const reset of resets) await reset();
};
