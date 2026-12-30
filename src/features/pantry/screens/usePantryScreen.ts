import { useEffect, useState } from 'react';
import { useTranslation } from '#i18n';
import { hasRunOut } from '#entities/pantryItem/domain/stockDisplay';

import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import { usePantryManagement } from '#features/pantry/hooks/usePantryManagement';
import { filterByTerm, useLocalSearch } from '#hooks/search/useLocalSearch';
import { useCreateStorageLocation } from '#features/catalog/hooks/useCreateStorageLocation';
import { usePantrySort } from '#features/pantry/hooks/usePantrySort';
import {
  type LocationFilter,
  filterByLocation,
} from '#features/pantry/utils/pantryFilters';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { endSpansAtPaint, startSpan } from '#utils/measureMarks';
import { useDataState } from '#hooks/app/useDataState';
import type { ChipOption } from '#components/molecules/ChipScrollRow';
import { getDefaultPantryTabs } from '#features/pantry/components/pantryDisplay/constants';
import type { PantryItemsFailure } from '#features/pantry/components/pantryDisplay/types';
import type {
  PantrySortOption,
  PantrySortDirection,
} from '#features/pantry/domain/pantrySort';

/** Facade hook for PantryMain: the screen only renders and wires navigation. */
export function usePantryScreen() {
  const { t } = useTranslation('pantry');
  // 1. User info

  // 2. Home/pantry resolution
  const {
    pantry,
    pantries,
    currentHome,
    selectedHomeId,
    setSelectedPantryId,
    homeCount,
    noPantry: noPantries,
    pantriesUnheld,
    pantriesLoading,
    isReady,
  } = useCurrentPantry();

  // 3. The pantry's sort, the account's
  const {
    option: pantrySortOption,
    direction: pantrySortDirection,
    setSort,
  } = usePantrySort();

  // 4. Location filter + pantry read + search, all over the stacks held
  const [locationFilter, setLocationFilter] = useState<LocationFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const {
    state: {
      items: rawPantryItems,
      foodsOut,
      pantryStorageLocations,
      loading,
      hasResult,
      skipped,
      locationCounts,
    },
    actions: { removeItem, refetch },
  } = usePantryManagement(pantry?.id);

  // Food that has run out is left out until a search looks for it by name.
  const isSearching = searchQuery.trim() !== '';
  const inStock = rawPantryItems.filter(stack => !hasRunOut(stack));
  const matches = useLocalSearch(rawPantryItems, searchQuery, ['name']);
  const foodsOutFound = foodsOut.map(food =>
    filterByTerm(food, searchQuery, ['name']),
  );
  const listsFoodsOut = locationFilter === 'outOfStock';
  // A food out of stock shows once, as the last of its stacks the search names.
  const pantryItems = listsFoodsOut
    ? foodsOutFound.flatMap(([last]) => last ?? [])
    : filterByLocation(isSearching ? matches : inStock, locationFilter);
  const matchesHere = listsFoodsOut
    ? foodsOutFound.flat().length
    : pantryItems.length;

  // 5. Create storage location + tab construction + count merging
  const { createLocation, creating: creatingLocation } =
    useCreateStorageLocation(selectedHomeId ?? undefined);

  // A chip somebody is on stays when its last row goes, for them to leave.
  const isOffered = (filter: 'outOfStock' | 'unassigned') =>
    locationCounts[filter] > 0 || locationFilter === filter;

  const defaultTabs = getDefaultPantryTabs(t, {
    outOfStock: isOffered('outOfStock'),
  });

  // One line each: a location names its parent only when another shares its name.
  const sharedNames = new Set(
    pantryStorageLocations
      .map(location => location.name.trim().toLowerCase())
      .filter((name, index, names) => names.indexOf(name) !== index),
  );
  const customTabs: ChipOption<LocationFilter>[] = pantryStorageLocations.map(
    location => {
      const parent = location.parentName;
      const shared = sharedNames.has(location.name.trim().toLowerCase());
      return {
        key: location.id,
        label:
          shared && parent
            ? t('pantryScreen.locationInParent', {
                parent,
                name: location.name,
              })
            : location.name,
      };
    },
  );

  // Only when something is in it. The API counts a DELIBERATE shelf-stable
  // choice as ambient, so an unassigned item has no other tab to appear
  // under — but most pantries have none, and an always-empty tab is noise.
  const unassignedTabs: ChipOption<LocationFilter>[] = isOffered('unassigned')
    ? [{ key: 'unassigned', label: t('pantryScreen.tabUnassigned') }]
    : [];

  const combinedTabs: ChipOption<LocationFilter>[] = [
    ...defaultTabs,
    ...unassignedTabs,
    ...customTabs,
  ];

  // Every custom location gets a count entry (default 0) so badges always render
  const completeCounts = {
    ...Object.fromEntries(pantryStorageLocations.map(loc => [loc.id, 0])),
    ...locationCounts,
  };

  // 6. Derived states
  const noHomeSelected =
    isReady && !selectedHomeId && homeCount !== null && homeCount > 0;
  const noHomes = isReady && !selectedHomeId && homeCount === 0;
  const pantriesPending = pantriesUnheld && pantriesLoading;
  // The API leaves out every pantry for a member whose pantry view is off, so
  // none then means hidden, not none to create.
  const pantriesHidden =
    noPantries && currentHome?.myMembership?.canViewPantry === false;

  // Classified on the FETCHED set: a failed read must not reach the
  // "add your first item" empty state, which invites duplicates.
  const itemsState = useDataState({
    loading: loading || pantriesPending,
    hasResult,
    skipped: skipped && !pantriesUnheld,
    isEmpty: rawPantryItems.length === 0,
  });

  const isLoadingInitial =
    (!isReady || loading || pantriesPending) && pantryItems.length === 0;

  // 7. Sort change handler
  const handleSortChange = (
    option: PantrySortOption,
    direction: PantrySortDirection,
  ) => {
    setSort({ option, direction });
  };

  // Handle location filter change
  const handleLocationFilterChange = (filter: LocationFilter) => {
    startSpan(`pantryFilter:${filter}`);
    setLocationFilter(filter);
  };
  // A measuring build's filter span ends once the tab's rows paint.
  useEffect(() => {
    endSpansAtPaint('filterToPaint', 'pantryFilter', [{ id: locationFilter }]);
  }, [locationFilter]);

  const { refreshing: isRefreshing, onRefresh: handleRefresh } =
    usePullToRefresh(refetch);

  const itemsFailure: PantryItemsFailure | null =
    itemsState === 'error' || itemsState === 'offline'
      ? {
          state: itemsState,
          onRetry: handleRefresh,
        }
      : null;

  // Reset UI state on pantry switch, via adjusting-state-during-render (no
  // ref.current read). The row read follows the pantry id by itself.
  const [prevPantryId, setPrevPantryId] = useState<string | undefined>(
    pantry?.id,
  );
  if (prevPantryId !== pantry?.id) {
    setPrevPantryId(pantry?.id);
    setLocationFilter('all');
    setSearchQuery('');
  }

  // Return flat interface
  return {
    // Home / Pantry resolution
    pantry,
    pantries,
    selectedHomeId,
    setSelectedPantryId,
    noHomeSelected,
    noHomes,
    noPantries,
    pantriesHidden,

    // Store state
    pantrySortOption,
    pantrySortDirection,

    // Pantry data
    pantryItems,
    /** How many a search finds outside the filter it runs in. */
    matchesElsewhere: isSearching ? matches.length - matchesHere : 0,
    itemsFailure,

    // Loading states
    loading,
    isLoadingInitial,
    isRefreshing,

    // Search
    searchQuery,
    setSearchQuery,

    // Location filter
    locationFilter,
    handleLocationFilterChange,
    combinedTabs,
    completeCounts,

    // Sort
    handleSortChange,

    // Mutations / actions
    removeItem,
    handleRefresh,
    createLocation,
    creatingLocation,
  };
}
