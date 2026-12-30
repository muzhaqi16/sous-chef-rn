/**
 * Composition of `usePantryQuery` + `usePantryItemMutations`; new code should
 * prefer those directly.
 */

import type { PantryItemFilters } from '#features/pantry/domain/pantryItemFilters';
import { usePantryQuery, type PantryQueryOptions } from './usePantryQuery';
import type { LocationCounts } from './pantryDataTypes';
import { usePantryItemMutations } from './mutations/usePantryItemMutations';

export interface PantryManagementOptions extends PantryQueryOptions {
  filters?: PantryItemFilters | null;
}

type PantryStats = NonNullable<
  ReturnType<typeof usePantryQuery>['state']['stats']
>;

/** The number each chip of the pantry's filter shows. */
export const locationCountsOf = (
  stats: PantryStats | null,
): LocationCounts => ({
  all: stats?.inStockCount ?? 0,
  outOfStock: stats?.foodsOutCount ?? 0,
  fridge: stats?.storageStateCounts.refrigerated ?? 0,
  freezer: stats?.storageStateCounts.frozen ?? 0,
  pantry: stats?.storageStateCounts.ambient ?? 0,
  unassigned: stats?.storageStateCounts.none ?? 0,
  ...Object.fromEntries(
    (stats?.storageLocationCounts ?? []).map(
      ({ storageLocationId, itemCount }) => [storageLocationId, itemCount],
    ),
  ),
});

export function usePantryManagement(
  pantryId: string | undefined,
  options?: PantryManagementOptions,
) {
  // Query hook - fetches pantry data
  const {
    state: {
      pantryItems,
      foodsOut,
      pantryStorageLocations,
      stats,
      loading,
      hasResult,
      skipped,
    },
    actions: { refetch },
  } = usePantryQuery(pantryId, options?.filters, options);

  const { removeItem } = usePantryItemMutations({ pantryId });

  return {
    state: {
      items: pantryItems,
      foodsOut,
      pantryStorageLocations,
      loading,
      hasResult,
      skipped,
      locationCounts: locationCountsOf(stats),
    },
    actions: {
      removeItem,
      refetch,
    },
  };
}
