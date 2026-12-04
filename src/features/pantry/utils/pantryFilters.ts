import { StorageState } from '#graphql/generated/schemaTypes';

export type BuiltInLocationFilter =
  | 'all'
  | 'fridge'
  | 'freezer'
  | 'pantry'
  | 'unassigned';

/** A built-in filter or a custom storage location ID. */
export type LocationFilter = BuiltInLocationFilter | string;

/** The stacks a location tab shows; the tab's badge counts the same. */
export function filterByLocation<
  T extends {
    storageState?: string | null;
    storageLocation?: { id: string } | null;
  },
>(items: T[], locationFilter: LocationFilter): T[] {
  if (locationFilter === 'all') return items;

  return items.filter(item => {
    switch (locationFilter) {
      case 'fridge':
        return item.storageState === StorageState.Refrigerated;
      case 'freezer':
        return item.storageState === StorageState.Frozen;
      case 'pantry':
        // Strictly AMBIENT: the badge counts `storageStateCounts.ambient`, and
        // an unset state counted as Pantry made the tab disagree with it.
        return item.storageState === StorageState.Ambient;
      case 'unassigned':
        return item.storageState === StorageState.None;
      default:
        return item.storageLocation?.id === locationFilter;
    }
  });
}
