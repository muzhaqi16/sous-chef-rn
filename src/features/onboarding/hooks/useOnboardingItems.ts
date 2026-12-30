import { skipToken, useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useCatalogName } from '#hooks/data/useCatalogName';
import { useViewerMembership } from '#features/home/hooks/useViewerMembership';
import { useSelectedHomeId } from '#store/useAppStore';
import type { Staple } from '#features/onboarding/domain/staple';
import { GetOnboardingItemsDocument } from './useOnboardingItems.generated';

/**
 * The catalog foods the kitchen step offers, curated and ranked by how many
 * recipes call for them, never a branded product. A food with any alert for
 * the user's answers is left out, a trace or a diet included: the API raises a
 * meat department as MAY_CONTAIN for a diet. The curated path refuses any
 * filter but `types` and `level`. `hasLoaded` sits beside `loading` because
 * `cache-and-network` reports loading on every mount whatever the cache holds.
 */
export function useOnboardingItems({ first = 50 }: { first?: number } = {}) {
  const homeId = useSelectedHomeId();
  const nameOf = useCatalogName();
  const ownMembershipId = useViewerMembership(homeId)?.id;
  const { data, loading, error, refetch, variables } = useQuery(
    GetOnboardingItemsDocument,
    homeId
      ? {
          variables: {
            filters: {
              curation: { isShownInOnboarding: true },
              level: 'CONCEPT',
              types: ['FOOD', 'FOUNDATION'],
            },
            // No orderBy: the API answers in the staples' curated order.
            first,
            homeId,
          },
        }
      : skipToken,
  );
  useApolloErrorLogger(GetOnboardingItemsDocument, error);

  // `skipToken` keeps the last run's data: it may be another home's.
  const read = homeId && variables.homeId === homeId ? data : undefined;
  const items: Staple[] = (read?.itemsConnection.edges ?? []).flatMap(
    ({ node }) =>
      node.dietaryAlerts.some(alert => alert.membership.id === ownMembershipId)
        ? []
        : [
            {
              id: node.id,
              name: nameOf(node),
              imageUrl: node.imageUrl,
              storageState: node.storageState,
            },
          ],
  );

  return {
    items,
    loading,
    hasLoaded: read !== undefined,
    failed: !!error,
    refetch: () => {
      void refetch();
    },
  };
}
