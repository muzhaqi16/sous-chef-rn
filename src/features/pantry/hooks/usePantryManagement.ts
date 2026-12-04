/**
 * Composition of `usePantryQuery` + `usePantryStats` + `usePantryItemMutations`;
 * new code should prefer those directly.
 */

import type {
  PantryItemFilters,
  PantryItemOrder,
} from '#graphql/generated/schemaTypes';
import { usePantryQuery, type PantryQueryOptions } from './usePantryQuery';
import { usePantryStats } from './usePantryStats';
import { usePantryItemMutations } from './mutations/usePantryItemMutations';

export interface PantryManagementOptions extends PantryQueryOptions {
  filters?: PantryItemFilters | null;
  orderBy?: PantryItemOrder[] | null;
}

export function usePantryManagement(
  pantryId: string | undefined,
  options?: PantryManagementOptions,
) {
  // Query hook - fetches pantry data
  const {
    state: {
      pantryItems,
      pantryStorageLocations,
      stats,
      totalCount,
      loading,
      hasResult,
      skipped,
    },
    actions: { refetch },
  } = usePantryQuery(pantryId, options?.filters, options?.orderBy, options);

  // The "all" tab counts every stack, not the filtered set.
  const { locationCounts } = usePantryStats({
    pantryItems,
    totalCount: stats?.totalItems,
    storageStateCounts: stats?.storageStateCounts ?? null,
    storageLocationCounts: stats?.storageLocationCounts ?? [],
  });

  const { removeItem } = usePantryItemMutations({ pantryId });

  return {
    state: {
      items: pantryItems,
      pantryStorageLocations,
      stats,
      totalCount,
      loading,
      hasResult,
      skipped,
      locationCounts,
    },
    actions: {
      removeItem,
      refetch,
    },
  };
}
