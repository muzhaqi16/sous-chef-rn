/** A chain of stores: "ALDI". */
export interface StoreChain {
  readonly id: string;
  readonly name: string;
}

/** A store: a household's label, or a located store on file. */
export interface Store {
  readonly id: string;
  readonly name: string;
  readonly address: string | null;
  readonly storeNumber: string | null;
  readonly chain: StoreChain | null;
}

/** A store to add. A name alone is a label; an address or number shares it. */
export interface NewStore {
  readonly name: string;
  readonly address?: string | null;
  readonly storeNumber?: string | null;
  /** The chain it belongs to; a store number needs one. */
  readonly chainId?: string | null;
  /** The household a label is for; unstated, the API picks as it does. */
  readonly homeId?: string | null;
}

/** How a store became a usual one. */
export type UsualStoreSource = 'LIST_STORE' | 'PICKED' | 'PURCHASE' | 'RECEIPT';

/** A store, or a whole chain, its owner shops at. */
export interface UsualStore {
  readonly id: string;
  /** The store it names; null for a whole chain. */
  readonly store: Store | null;
  /** The chain: the store's, or the one added whole. */
  readonly chain: StoreChain | null;
  readonly isPinned: boolean;
  readonly addedVia: UsualStoreSource;
  readonly lastUsedAt: string | null;
}

/** How long a use keeps a usual store in comparisons: 90 days. */
const COMPARED_MS = 90 * 24 * 60 * 60 * 1000;

/** The earliest use that still keeps a usual store compared at `now`. */
export const comparedSince = (now: number): number => now - COMPARED_MS;

/**
 * The API's rule: a usual store is compared when pinned, used since `since`,
 * or the store one of its owner's lists is for (`listed`).
 */
export const isCompared = (
  {
    isPinned,
    lastUsedAt,
    store,
  }: Pick<UsualStore, 'isPinned' | 'lastUsedAt' | 'store'>,
  since: number,
  listed: ReadonlySet<string>,
): boolean =>
  isPinned ||
  (lastUsedAt !== null && Date.parse(lastUsedAt) >= since) ||
  (store !== null && listed.has(store.id));

/**
 * The store used last among the usual stores compared since `since`; null
 * where none was used. A whole chain is no store to have been at.
 */
export function lastUsedStoreOf(
  usual: readonly UsualStore[],
  since: number,
  listed: ReadonlySet<string>,
): Store | null {
  let last: { store: Store; at: number } | null = null;
  for (const entry of usual) {
    const { store, lastUsedAt } = entry;
    if (!store || !lastUsedAt || !isCompared(entry, since, listed)) continue;
    const at = Date.parse(lastUsedAt);
    if (!last || at > last.at) last = { store, at };
  }
  return last && last.store;
}

type Ranked = {
  isPinned: boolean;
  compared: boolean;
  lastUsedAt: string | null;
};

const lastUsed = ({ lastUsedAt }: Ranked) =>
  lastUsedAt ? Date.parse(lastUsedAt) : 0;

/** The API's order: pinned, then compared, then the most recently used. */
export const byUse = (a: Ranked, b: Ranked): number =>
  Number(b.isPinned) - Number(a.isPinned) ||
  Number(b.compared) - Number(a.compared) ||
  lastUsed(b) - lastUsed(a);
