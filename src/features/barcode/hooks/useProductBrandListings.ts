import { useFragment, useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import type { BrandListView } from '#features/profile/hooks/useBrandLists';
import {
  ProductBrandListingsDocument,
  UseProductBrandListings_ItemFragmentDoc,
} from './useProductBrandListings.generated';

/** One of the user's lists a scanned product's brand is on. */
export interface BrandListing {
  key: string;
  listName: string;
  /** The parent company the list names, when it reached the brand through it. */
  viaParent: string | null;
  /** The user's own note on the entry. */
  reason: string | null;
}

/**
 * The user's own lists the scanned product's brand is on: lists switched on
 * only, each named from the device's rows, so a list switched off, deleted or
 * renamed offline shows so at once. A list holding the scanned brand itself is
 * that list's nearest match, so an add shows before the matches are read
 * again. `lists` is null until the user's lists are held; until then no match
 * is named.
 */
export function useProductBrandListings(
  itemId: string,
  scannedBrandId: string | null,
  lists: readonly BrandListView[] | null,
) {
  // The scan's lookup stores these with the item, so this asks only for an
  // item that came another way.
  const { error } = useQuery(ProductBrandListingsDocument, {
    variables: { itemId },
    fetchPolicy: 'cache-first',
  });
  useApolloErrorLogger(ProductBrandListingsDocument, error);
  const { data, complete } = useFragment({
    fragment: UseProductBrandListings_ItemFragmentDoc,
    fragmentName: 'useProductBrandListings_item',
    from: { __typename: 'Item', id: itemId },
  });

  const byList = new Map<string, BrandListing>();
  for (const match of complete ? data.listMatches : []) {
    const list = lists?.find(held => held.id === match.brandList.id);
    // A match stays on the item after its list or entry is gone.
    const entry = list?.brands.find(brand => brand.entryId === match.entry.id);
    if (!list?.isEnabled || !entry) continue;
    byList.set(list.id, {
      key: `${list.id}:${entry.entryId}`,
      listName: list.name,
      viaParent: match.isMatchedViaParent ? entry.name : null,
      reason: entry.reason,
    });
  }
  for (const list of lists ?? []) {
    if (!list.isEnabled) continue;
    const entry = list.brands.find(brand => brand.brandId === scannedBrandId);
    if (!entry) continue;
    byList.set(list.id, {
      key: `${list.id}:${entry.entryId}`,
      listName: list.name,
      viaParent: null,
      reason: entry.reason,
    });
  }

  return { listings: [...byList.values()] };
}
