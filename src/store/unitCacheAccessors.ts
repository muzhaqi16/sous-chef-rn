import { useStore } from './index';

// The device's copy of the common units OUTSIDE React, by name.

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
