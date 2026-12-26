/**
 * Persisted stores hydrate when the host starts them, never as their module
 * loads: creating a store reads nothing, so loading the core reads no platform
 * service. Each one sets `skipHydration` and registers here; a store created
 * after the start hydrates as it registers.
 */
import type { StateCreator, StoreMutatorIdentifier } from 'zustand';
import { persist, type PersistOptions } from 'zustand/middleware';
import type { DISPLAY_STORAGE_KEY, STORAGE_KEY } from './persistedKeys';
import type { SessionScopedPersistedKey } from './sessionScopedStores';

/**
 * Keys a session end leaves on the device, none holding an account's data: the
 * root store's (a session end resets its account fields in place), how this
 * device shows the app, how it was asked for a rating, and what referred this
 * install.
 */
type KeptPersistedKey =
  | typeof STORAGE_KEY
  | typeof DISPLAY_STORAGE_KEY
  | 'sous-chef-review-prompt'
  | 'sous-chef-install-referral';

/**
 * zustand's `persist`, under a key a session end deletes or one kept on
 * purpose; any other is a type error.
 */
export const persistStore: <
  T,
  Mps extends [StoreMutatorIdentifier, unknown][] = [],
  Mcs extends [StoreMutatorIdentifier, unknown][] = [],
  U = T,
>(
  initializer: StateCreator<T, [...Mps, ['zustand/persist', unknown]], Mcs>,
  options: PersistOptions<T, U> & {
    name: SessionScopedPersistedKey | KeptPersistedKey;
  },
) => StateCreator<T, Mps, [['zustand/persist', U], ...Mcs]> = persist;

interface PersistedStore {
  persist: { rehydrate: () => Promise<void> | void };
}

// On `globalThis`, as the platform install is: a test that resets the module
// registry re-evaluates this file, and the start must outlive that.
const STARTED = Symbol.for('sous-chef.persistedStoresStarted');
const registry = globalThis as { [STARTED]?: boolean };

const waiting = new Set<PersistedStore>();

// persist's rehydrate reports a failure to the store's onRehydrateStorage.
const hydrate = (store: PersistedStore): void => {
  void store.persist.rehydrate();
};

export function hydrateWhenStarted(store: PersistedStore): void {
  if (registry[STARTED]) {
    hydrate(store);
    return;
  }
  waiting.add(store);
}

/**
 * Resolves once the store's device copy has loaded. A write before then is
 * saved over it, and a read sees the defaults: with inline requires a store's
 * module first loads at its first use, so its hydration is still running then.
 */
export async function storeLoaded({
  persist: stored,
}: PersistedStore & {
  persist: { hasHydrated: () => boolean };
}): Promise<void> {
  if (!stored.hasHydrated()) await stored.rehydrate();
}

/** Called once by the host, right after it installs the platform. */
export function startPersistedStores(): void {
  if (registry[STARTED]) return;
  registry[STARTED] = true;
  for (const store of waiting) hydrate(store);
  waiting.clear();
}
