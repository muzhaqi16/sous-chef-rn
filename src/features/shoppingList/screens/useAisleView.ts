import { useQuery } from '@apollo/client/react';
import { StoreRouteSource } from '#graphql/generated/schemaTypes';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import type {
  ShoppingListEntry,
  ShoppingListRowItem,
} from '#features/shoppingList/components/SortableShoppingList/types';
import { groupByAisle } from '#features/shoppingList/components/SortableShoppingList/aisleRows';
import { AisleViewRouteDocument } from './useAisleView.generated';
import {
  useLearnedRouteNote,
  type AisleRouteNote,
} from '#features/shoppingList/hooks/useLearnedRouteNote';

/**
 * The still-to-buy lines grouped by aisle in the walking order of `storeId`,
 * else of the list's store. The API learns the order nightly, so `cache-first` reads it once per
 * (list, store) and resync refreshes it; offline it is the cached answer.
 */
export function useAisleView(
  listId: string,
  storeId: string | null,
  rows: ShoppingListRowItem[],
): { aisleEntries: ShoppingListEntry[]; routeNote: AisleRouteNote | null } {
  const { data, previousData, error } = useQuery(AisleViewRouteDocument, {
    variables: { id: listId, storeId },
    fetchPolicy: 'cache-first',
  });
  useApolloErrorLogger(AisleViewRouteDocument, error);

  const route = data?.shoppingList?.storeRoute;
  // Another store's order keeps the aisles in place while this one's loads.
  const departments =
    (route ?? previousData?.shoppingList?.storeRoute)?.departments ?? null;

  const routeNote = useLearnedRouteNote(
    route?.store && route.source !== StoreRouteSource.Default
      ? {
          ownTrips: route.source === StoreRouteSource.Household,
          storeName: route.store.name,
        }
      : null,
  );

  return {
    aisleEntries: groupByAisle(rows, departments),
    routeNote,
  };
}
