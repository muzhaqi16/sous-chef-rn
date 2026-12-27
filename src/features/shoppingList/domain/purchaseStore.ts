import type { PurchaseStore } from '#entities/shoppingList/domain/purchase';

/** How the store of a purchase was known. */
export type PurchaseStoreSource =
  | 'picked'
  | 'trip'
  | 'list'
  | 'lastUsed'
  | 'none';

/** The stores an item may be bought at, as far as they are known. */
interface KnownStores<TStore extends PurchaseStore> {
  /** Picked for this item alone. */
  readonly picked?: TStore | null;
  /** The shopper's trip is there. */
  readonly trip: TStore | null;
  /** The list is kept for it. */
  readonly list: TStore | null;
  /** The usual store used last, assumed only with prices on. */
  readonly lastUsed: TStore | null;
  readonly pricesOn: boolean;
}

/** The store a purchase is recorded at, and how it was known. */
export interface ShoppedStore<TStore extends PurchaseStore = PurchaseStore> {
  readonly store: TStore | null;
  readonly source: PurchaseStoreSource;
}

/**
 * Where an item is bought: the store picked for it, else the trip's, else the
 * list's, else the one used last. None is an answer, never a question.
 */
export function purchaseStoreOf<TStore extends PurchaseStore>({
  picked,
  trip,
  list,
  lastUsed,
  pricesOn,
}: KnownStores<TStore>): ShoppedStore<TStore> {
  if (picked) return { store: picked, source: 'picked' };
  if (trip) return { store: trip, source: 'trip' };
  if (list) return { store: list, source: 'list' };
  if (pricesOn && lastUsed) return { store: lastUsed, source: 'lastUsed' };
  return { store: null, source: 'none' };
}

/** One shopper's trip on a list: its store, and its last tick or pick. */
export interface ShoppingTrip {
  readonly store: PurchaseStore;
  readonly lastActiveAt: number;
}

/** The gap after which the API counts a purchase as another trip's: 3 hours. */
const TRIP_GAP_MS = 3 * 60 * 60 * 1000;

/** When a trip ends, unless another tick or pick comes first. */
export const tripEndsAt = (lastActiveAt: number): number =>
  lastActiveAt + TRIP_GAP_MS;
