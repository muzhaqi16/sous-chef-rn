import type { StorageState } from '#entities/pantryItem/domain/pantryItem';

export type BuiltInLocationFilter =
  | 'all'
  | 'outOfStock'
  | 'fridge'
  | 'freezer'
  | 'pantry'
  | 'unassigned';

/** A built-in filter or a custom storage location ID. */
export type LocationFilter = BuiltInLocationFilter | string;

/** The stacks of the place a tab names; the foods that are out are in no one place. */
export function filterByLocation<
  T extends {
    storageState?: StorageState | null;
    storageLocationId: string | null;
  },
>(items: readonly T[], locationFilter: LocationFilter): readonly T[] {
  if (locationFilter === 'all') return items;

  return items.filter(item => {
    switch (locationFilter) {
      case 'fridge':
        return item.storageState === 'REFRIGERATED';
      case 'freezer':
        return item.storageState === 'FROZEN';
      case 'pantry':
        // Strictly AMBIENT: the badge counts `storageStateCounts.ambient`, and
        // an unset state counted as Pantry made the tab disagree with it.
        return item.storageState === 'AMBIENT';
      case 'unassigned':
        return item.storageState === 'NONE';
      default:
        return item.storageLocationId === locationFilter;
    }
  });
}
