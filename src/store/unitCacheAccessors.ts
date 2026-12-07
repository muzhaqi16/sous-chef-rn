import { useStore } from './index';
import type { CachedUnit } from './slices/appSlice';

// The device's copy of the common units OUTSIDE React, by name.

/** Keeps `units` as the copy, read now. */
export const keepCachedUnits = (units: CachedUnit[]): void => {
  const store = useStore.getState();
  store.setCachedUnits(units);
  store.setLastUnitsFetchedAt(Date.now());
};

/** Forgets the copy and when it was read, so the next lookup goes to the network. */
export const forgetCachedUnits = (): void => {
  const store = useStore.getState();
  store.setCachedUnits([]);
  store.setLastUnitsFetchedAt(0);
};

/** Keeps the copy for offline search, but the next online warm re-reads it. */
export const markCachedUnitsStale = (): void => {
  useStore.getState().setLastUnitsFetchedAt(0);
};
