import { skipToken, useFragment, useQuery } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import {
  householdCheckOf,
  toHouseholdAlert,
  type HouseholdAlert,
  type HouseholdCheck,
} from '#domain/dietary';
import { useRestrictionsInPlay } from '#features/profile/hooks/useRestrictionsInPlay';
import { useHomeMembers } from '#features/home/hooks/useHomeMembers';
import { useUser, useIsApiUnavailable } from '#store/useAppStore';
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
 * product was scanned for, whose household they are.
 */
export function useProductDietaryAlerts(itemId: string, listId?: string) {
  const { t } = useTranslation('barcode');
  const homeId = useScanHomeId(listId);
  const currentUserId = useUser()?.id;
  const offline = useIsApiUnavailable();
  const restrictionsInPlay = useRestrictionsInPlay(homeId);
  const members = useHomeMembers(homeId);
  // The scan's lookup stores these with the item, so this asks only for an
  // item that came another way.
  const { loading, error, refetch } = useQuery(
    ProductDietaryAlertsDocument,
    homeId
      ? { variables: { itemId, homeId }, fetchPolicy: 'cache-first' }
      : skipToken,
  );
  const { data, complete } = useFragment({
    fragment: UseProductDietaryAlerts_ItemFragmentDoc,
    fragmentName: 'useProductDietaryAlerts_item',
    from: homeId ? { __typename: 'Item', id: itemId } : null,
    variables: { homeId: homeId ?? '' },
  });
  const item = complete ? data : undefined;
  const alerts: HouseholdAlert[] = (item?.dietaryAlerts ?? []).map(alert =>
    toHouseholdAlert(alert, members, t, currentUserId),
  );
  const alternatives: DietaryAlternative[] = (
    item?.dietaryAlternatives ?? []
  ).map(({ id, name, imageUrl, primaryUpc }) => ({
    id,
    name,
    imageUrl,
    primaryUpc,
  }));

  const check: HouseholdCheck = householdCheckOf({
    hasHome: !!homeId,
    answered: !!item,
    offline,
    failed: !!error,
    loading,
  });

  const answered = check === 'checked' || check === 'stale';
  // An answer with no alert still shows the caveat unless no restriction can alert.
  const caveat =
    answered && (alerts.length > 0 || restrictionsInPlay !== false);

  return {
    check,
    alerts,
    alternatives,
    caveat,
    /** Asks again after a failed check. */
    retry: () => {
      void refetch();
    },
  };
}
