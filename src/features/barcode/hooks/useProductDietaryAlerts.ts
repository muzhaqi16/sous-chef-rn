import { skipToken, useFragment, useQuery } from '@apollo/client/react';
import { useCatalogName } from '#hooks/data/useCatalogName';
import { useHouseholdCheck } from '#features/profile/hooks/useHouseholdCheck';
import {
  ProductDietaryAlertsDocument,
  UseProductDietaryAlerts_ItemFragmentDoc,
} from './useProductDietaryAlerts.generated';
import { useScanHomeId } from './useScanHomeId';

/** A product of the same kind that meets no member's restriction. */
export interface DietaryAlternative {
  id: string;
  name: string;
  imageUrl: string | null;
  primaryUpc: string | null;
}

/**
 * The household's alerts for one product, read through the persisted cache so
 * a product checked before still shows them offline. `listId` is the list the
 * product was scanned for, whose household they are. A null item is one not
 * known yet, or to nobody: it is never checked.
 */
export function useProductDietaryAlerts(
  itemId: string | null,
  listId?: string,
) {
  const homeId = useScanHomeId(listId);
  const { checkOf, wordAlerts, restrictionsApply } = useHouseholdCheck(homeId);
  const nameOf = useCatalogName();
  // The scan's lookup stores these with the item, so this asks only for an
  // item that came another way.
  const { loading, error, refetch } = useQuery(
    ProductDietaryAlertsDocument,
    homeId && itemId
      ? { variables: { itemId, homeId }, fetchPolicy: 'cache-first' }
      : skipToken,
  );
  const { data, complete } = useFragment({
    fragment: UseProductDietaryAlerts_ItemFragmentDoc,
    fragmentName: 'useProductDietaryAlerts_item',
    from: homeId && itemId ? { __typename: 'Item', id: itemId } : null,
    variables: { homeId: homeId ?? '' },
  });
  const item = complete ? data : undefined;
  const alerts = wordAlerts(item?.dietaryAlerts ?? []);
  const alternatives: DietaryAlternative[] = (
    item?.dietaryAlternatives ?? []
  ).map(product => ({
    id: product.id,
    name: nameOf(product),
    imageUrl: product.imageUrl,
    primaryUpc: product.primaryUpc,
  }));

  const check = checkOf({ answered: !!item, failed: !!error, loading });

  const answered = check === 'checked' || check === 'stale';
  // An answer with no alert still shows the caveat unless no restriction can alert.
  const caveat = answered && (alerts.length > 0 || restrictionsApply);

  return {
    check,
    alerts,
    alternatives,
    caveat,
    restrictionsApply,
    /** Asks again after a failed check. */
    retry: () => {
      void refetch();
    },
  };
}
