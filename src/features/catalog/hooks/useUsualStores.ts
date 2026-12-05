import { useState } from 'react';
import { feedEngine } from '#apollo/feed/feedEngine';
import type { UsualStoreSource } from '#graphql/generated/schemaTypes';
import { chainOption, storeOption, type StoreOption } from '#domain/stores';
import { useHeldUsualStores, useStoreOwner } from '#entities/store/heldStores';
import type { UsualStoreRow as HeldUsualStore } from '#entities/store/storeRows.generated';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { useUser } from '#store/useAppStore';
import { useListedStoreIds } from '#features/catalog/hooks/useListedStoreIds';

/** A usual store as a row shows it. */
export interface UsualStoreRow extends StoreOption {
  pinned: boolean;
  /** Pinned, used within 90 days, or the target of one of its owner's lists. */
  compared: boolean;
  addedVia: UsualStoreSource;
  lastUsedAt: string | null;
}

/** How long a use keeps a usual store in comparisons: 90 days. */
const COMPARED_MS = 90 * 24 * 60 * 60 * 1000;

const toRow = (
  entry: HeldUsualStore,
  compared: boolean,
): UsualStoreRow | null => {
  const option = entry.store
    ? storeOption(entry.store, { added: true })
    : entry.chain
    ? chainOption(entry.chain, true)
    : null;
  if (!option) return null;
  return {
    ...option,
    pinned: entry.pinned,
    compared,
    addedVia: entry.addedVia,
    lastUsedAt: entry.lastUsedAt,
  };
};

const lastUsed = (row: UsualStoreRow) =>
  row.lastUsedAt ? Date.parse(row.lastUsedAt) : 0;

// The API's order: pinned, compared, then most recent.
const byUse = (a: UsualStoreRow, b: UsualStoreRow) =>
  Number(b.pinned) - Number(a.pinned) ||
  Number(b.compared) - Number(a.compared) ||
  lastUsed(b) - lastUsed(a);

/**
 * A household's usual stores (`homeId` null: the caller's only household,
 * else their own), from the device's rows: pinned first, then compared, then
 * by most recent use; null until the owner's scope is held, and while `skip`.
 */
export function useUsualStores(
  homeId: string | null,
  { skip = false }: { skip?: boolean } = {},
) {
  const user = useUser();
  const offline = useIsApiUnavailable();
  const owner = useStoreOwner(homeId, user?.id ?? null);
  const held = useHeldUsualStores(skip ? null : owner);
  const listed = useListedStoreIds(owner?.ownerHomeId ?? null);
  // Read once per mount: a window of 90 days does not move while it shows.
  const [since] = useState(() => Date.now() - COMPARED_MS);
  // The API's rule; the row does not state it.
  const comparedOf = (entry: HeldUsualStore) =>
    entry.pinned ||
    (entry.lastUsedAt !== null && Date.parse(entry.lastUsedAt) >= since) ||
    (entry.store !== null && listed.has(entry.store.id));

  return {
    stores: held
      ? held.flatMap(entry => toRow(entry, comparedOf(entry)) ?? []).sort(byUse)
      : null,
    /** The owner's scope is not held yet, and the server can be asked. */
    loading: !skip && !!owner && held === null && !offline,
    /** Settles once the feed has read what changed. */
    refetch: (): Promise<void> => {
      feedEngine.catchUp();
      return feedEngine.whenSettled();
    },
  };
}
