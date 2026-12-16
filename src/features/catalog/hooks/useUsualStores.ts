import { useState } from 'react';
import { feedEngine } from '#apollo/feed/feedEngine';
import { chainOption, storeOption, type StoreOption } from '#domain/stores';
import {
  byUse,
  comparedSince,
  isCompared,
  type UsualStore,
  type UsualStoreSource,
} from '#entities/store/domain/store';
import {
  useHeldUsualStores,
  useListedStoreIds,
  useStoreOwner,
} from '#entities/store/storeData';
import { useIsApiUnavailable } from '#store/useAppStore';
import {
  heldReadLoading,
  readFeedAgain,
  useFeedStalled,
} from '#hooks/data/feedState';

/** A usual store as a row shows it. */
export interface UsualStoreRow extends StoreOption {
  isPinned: boolean;
  /** Pinned, used within 90 days, or the target of one of its owner's lists. */
  compared: boolean;
  addedVia: UsualStoreSource;
  lastUsedAt: string | null;
}

const toRow = (entry: UsualStore, compared: boolean): UsualStoreRow | null => {
  const option = entry.store
    ? storeOption(entry.store, { added: true })
    : entry.chain
    ? chainOption(entry.chain, true)
    : null;
  if (!option) return null;
  return {
    ...option,
    isPinned: entry.isPinned,
    compared,
    addedVia: entry.addedVia,
    lastUsedAt: entry.lastUsedAt,
  };
};

/**
 * A household's usual stores (`homeId` null: the caller's only household,
 * else their own), from the device's rows: pinned first, then compared, then
 * by most recent use; null until the owner's scope is held, and while `skip`.
 */
export function useUsualStores(
  homeId: string | null,
  { skip = false }: { skip?: boolean } = {},
) {
  const offline = useIsApiUnavailable();
  const stalled = useFeedStalled();
  const owner = useStoreOwner(homeId);
  const held = useHeldUsualStores(skip ? null : owner);
  const listed = useListedStoreIds(owner);
  // Read once per mount: a window of 90 days does not move while it shows.
  const [since] = useState(() => comparedSince(Date.now()));

  return {
    stores: held
      ? held
          .flatMap(
            entry => toRow(entry, isCompared(entry, since, listed)) ?? [],
          )
          .sort(byUse)
      : null,
    /** The owner's scope is not held yet, and the server can be asked. */
    loading:
      !skip &&
      !!owner &&
      heldReadLoading({ held: held !== null, offline, stalled }),
    /** Settles once the feed has read what changed. */
    refetch: async (): Promise<void> => {
      await readFeedAgain();
      return feedEngine.whenSettled();
    },
  };
}
