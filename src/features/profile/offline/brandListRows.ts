import type { ApolloCache } from '@apollo/client';
import type {
  BrandListEntryFields,
  BrandListFields,
} from '#entities/account/accountRows.generated';
import { UseBrandLists_HeldBrandFragmentDoc } from '#features/profile/hooks/useBrandLists.generated';
import { NEW_ROW_VERSION } from '#replica/rowDefaults';

/** A list as it shows before its answer: switched on, its first version. */
export const newBrandListRow = (id: string, name: string): BrandListFields => ({
  id,
  name,
  isEnabled: true,
  version: NEW_ROW_VERSION,
});

/** The brand's version as the cache holds it; 0 for one it has never read. */
function heldBrandVersion(cache: ApolloCache, brandId: string): number {
  const cacheId = cache.identify({ __typename: 'Brand', id: brandId });
  const held = cacheId
    ? cache.readFragment({
        id: cacheId,
        fragment: UseBrandLists_HeldBrandFragmentDoc,
        fragmentName: 'useBrandLists_heldBrand',
      })
    : null;
  return held?.version ?? 0;
}

/** A brand's entry on a list as it shows before its answer. */
export const newBrandEntryRow = (
  cache: ApolloCache,
  entry: {
    id: string;
    listId: string;
    brand: { id: string; name: string };
    reason: string | null;
  },
): BrandListEntryFields => ({
  id: entry.id,
  brandListId: entry.listId,
  reason: entry.reason,
  version: NEW_ROW_VERSION,
  brand: {
    __typename: 'Brand',
    id: entry.brand.id,
    name: entry.brand.name,
    version: heldBrandVersion(cache, entry.brand.id),
  },
});
