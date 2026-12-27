import { useEffect } from 'react';
import { create } from 'zustand';
import { createJSONStorage } from 'zustand/middleware';
import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';
import {
  tripEndsAt,
  type ShoppingTrip,
} from '#features/shoppingList/domain/purchaseStore';
import { zustandStorage } from '#store/deviceStorage';
import {
  hydrateWhenStarted,
  persistStore,
  storeLoaded,
} from '#store/persistedStores';
import { registerSessionScopedStore } from '#store/sessionScopedStores';

interface TripsState {
  /** The trip on each list being shopped, by the list's id. */
  trips: Readonly<Record<string, ShoppingTrip>>;
}

const useTripsStore = create<TripsState>()(
  persistStore((): TripsState => ({ trips: {} }), {
    name: 'sous-chef-shopping-trips',
    storage: createJSONStorage(() => zustandStorage),
    skipHydration: true,
    version: 1,
  }),
);

hydrateWhenStarted(useTripsStore);

registerSessionScopedStore('shoppingTrips', () =>
  useTripsStore.setState({ trips: {} }),
);

const isOn = ({ lastActiveAt }: ShoppingTrip, at = Date.now()): boolean =>
  at < tripEndsAt(lastActiveAt);

const storeIn = (
  { trips }: TripsState,
  listId: string | null,
): PurchaseStore | null => {
  const trip = listId === null ? undefined : trips[listId];
  return trip && isOn(trip) ? trip.store : null;
};

const tripsOn = ({ trips }: TripsState, at?: number): TripsState['trips'] =>
  Object.fromEntries(
    Object.entries(trips).filter(([, trip]) => isOn(trip, at)),
  );

/** Runs `write` over the trips the device kept: now, or once they load. */
const overKeptTrips = (write: () => void): void => {
  if (useTripsStore.persist.hasHydrated()) write();
  else void storeLoaded(useTripsStore).then(write);
};

/** Puts the shopper's trip on a list at `store`, on this device alone. */
export function startTrip(listId: string, { id, name }: PurchaseStore): void {
  overKeptTrips(() =>
    useTripsStore.setState(state => ({
      trips: {
        ...tripsOn(state),
        [listId]: { store: { id, name }, lastActiveAt: Date.now() },
      },
    })),
  );
}

/** An item was ticked on the list: the trip on it, if any, lasts from now. */
export function continueTrip(listId: string): void {
  overKeptTrips(() => {
    const store = tripStoreNow(listId);
    if (store) startTrip(listId, store);
  });
}

/** The store of the trip on a list as it is now; null with none on. */
export const tripStoreNow = (listId: string): PurchaseStore | null =>
  storeIn(useTripsStore.getState(), listId);

/**
 * Loads the trips the device kept. A caller of `tripStoreNow` uses it as it
 * mounts: the module loads at its first use, and a press can't wait for it.
 */
export function useTripsLoaded(): void {
  useTripsStore(() => null);
}

/** The store of the trip on a list, live; null with none on. */
export function useTripOn(listId: string | null): PurchaseStore | null {
  const lastActiveAt = useTripsStore(({ trips }) =>
    listId === null ? undefined : trips[listId]?.lastActiveAt,
  );
  useEffect(() => {
    if (lastActiveAt === undefined) return undefined;
    const endsAt = tripEndsAt(lastActiveAt);
    // Over by its own end: a timer may fire a moment before the clock is there.
    const end = setTimeout(
      () =>
        useTripsStore.setState(state => ({ trips: tripsOn(state, endsAt) })),
      Math.max(0, endsAt - Date.now()),
    );
    return () => clearTimeout(end);
  }, [lastActiveAt]);
  return useTripsStore(state => storeIn(state, listId));
}
