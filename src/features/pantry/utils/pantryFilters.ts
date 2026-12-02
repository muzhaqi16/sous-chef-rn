import {
  StorageState,
  SortOrder,
  PantryItemOrderField,
  type PantryItemFilters,
  type PantryItemOrder,
} from '#graphql/generated/schemaTypes';
import {
  PantrySortOption,
  PantrySortDirection,
} from '#store/slices/preferenceTypes';

export type BuiltInLocationFilter =
  | 'all'
  | 'fridge'
  | 'freezer'
  | 'pantry'
  | 'unassigned';

/** A built-in filter or a custom storage location ID. */
export type LocationFilter = BuiltInLocationFilter | string;

/** Server-side filter for a LocationFilter; null for 'all' (no filter). */
export function locationFilterToQueryFilter(
  filter: LocationFilter,
): PantryItemFilters | null {
  switch (filter) {
    case 'all':
      return null;
    case 'fridge':
      return { storageState: StorageState.Refrigerated };
    case 'freezer':
      return { storageState: StorageState.Frozen };
    case 'pantry':
      return { storageState: StorageState.Ambient };
    case 'unassigned':
      return { storageState: StorageState.None };
    default:
      return { storageLocationId: filter };
  }
}

function sortFieldOf(option: PantrySortOption): PantryItemOrderField {
  switch (option) {
    case PantrySortOption.NAME:
      return PantryItemOrderField.ItemName;
    case PantrySortOption.EXPIRY:
      return PantryItemOrderField.ExpiresOn;
    case PantrySortOption.QUANTITY:
      return PantryItemOrderField.CurrentQuantity;
    case PantrySortOption.RECENT:
      return PantryItemOrderField.AddedAt;
  }
}

/** Maps a UI sort option + direction to the GraphQL `orderBy` list. */
export function sortOptionToOrderBy(
  option: PantrySortOption,
  direction: PantrySortDirection,
): PantryItemOrder[] {
  const sortOrder =
    direction === PantrySortDirection.ASC ? SortOrder.Asc : SortOrder.Desc;
  return [{ field: sortFieldOf(option), direction: sortOrder }];
}

/** Client-side mirror of {@link locationFilterToQueryFilter}. */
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
        // Strictly AMBIENT, so this stays the mirror its docblock claims: the
        // badge reads the server's `storageStateCounts.ambient` and server mode
        // queries `{ storageState: AMBIENT }`. Treating an unset state as
        // Pantry made the tab disagree with its own count, and show different
        // rows either side of the client/server-mode threshold.
        return item.storageState === StorageState.Ambient;
      case 'unassigned':
        return item.storageState === StorageState.None;
      default:
        return item.storageLocation?.id === locationFilter;
    }
  });
}
