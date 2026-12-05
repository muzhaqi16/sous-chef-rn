import type { ApolloCache } from '@apollo/client';
import { UseBrandLists_HeldBrandFragmentDoc } from '#features/profile/hooks/useBrandLists.generated';

/** The brand's version as the cache holds it; 0 for one it has never read. */
export function heldBrandVersion(cache: ApolloCache, brandId: string): number {
  const cacheId = cache.identify({ __typename: 'Brand', id: brandId });
  const held = cacheId
    ? cache.readFragment({
        id: cacheId,
        fragment: UseBrandLists_HeldBrandFragmentDoc,
        fragmentName: 'useBrandLists_heldBrand',
        optimistic: true,
      })
    : null;
  return held?.version ?? 0;
}
