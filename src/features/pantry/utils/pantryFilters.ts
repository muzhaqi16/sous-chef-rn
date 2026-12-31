import type { StorageState } from '#entities/pantryItem/domain/pantryItem';
import type { Translate } from '#i18n/types';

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

/** A filter the pantry offers, and its name. */
export interface PantryTab {
  key: LocationFilter;
  label: string;
}

// A function of the caller's `t`, not a const: a const would keep the language
// the module loaded in, and the module's own `t` the one a caller first
// rendered in.
export const getDefaultPantryTabs = (
  translate: Translate<'pantry'>,
  /** Whether something is out of stock, or a person is looking at what is. */
  { outOfStock = false } = {},
): PantryTab[] => [
  { key: 'all', label: translate('pantryScreen.tabAll') },
  ...(outOfStock
    ? [{ key: 'outOfStock', label: translate('pantryScreen.tabOutOfStock') }]
    : []),
  { key: 'fridge', label: translate('storageState.REFRIGERATED') },
  { key: 'freezer', label: translate('storageState.FROZEN') },
  { key: 'pantry', label: translate('storageState.AMBIENT') },
];
