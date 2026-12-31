import { useEffect, useState } from 'react';
import { useTranslation } from '#i18n';
import { hasRunOut } from '#entities/pantryItem/domain/stockDisplay';

import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import { usePantryPermissions } from '#features/pantry/hooks/usePantryPermissions';
import { usePantryManagement } from '#features/pantry/hooks/usePantryManagement';
import { filterByTerm, useLocalSearch } from '#hooks/search/useLocalSearch';
import { useCreateStorageLocation } from '#features/catalog/hooks/useCreateStorageLocation';
import { usePantrySort } from '#features/pantry/hooks/usePantrySort';
import {
  type LocationFilter,
  type PantryTab,
  filterByLocation,
  getDefaultPantryTabs,
} from '#features/pantry/utils/pantryFilters';
import { usePullToRefresh } from '#hooks/app/usePullToRefresh';
import { endSpansAtPaint, startSpan } from '#utils/measureMarks';
import { useDataState, type DataState } from '#hooks/app/useDataState';
import type {
  PantrySortOption,
  PantrySortDirection,
} from '#features/pantry/domain/pantrySort';

/** A failed items read; it replaces the empty state, which would claim none exist. */
export interface PantryItemsFailure {
  state: Extract<DataState, 'error' | 'offline'>;
  onRetry: () => void;
}

type PantryStep = 'getStarted' | 'chooseHome' | 'createPantry';

const nextPantryStep = ({
  noHomes,
  noHomeSelected,
  noPantries,
  pantriesHidden,
}: {
  noHomes: boolean;
  noHomeSelected: boolean;
  noPantries: boolean;
  pantriesHidden: boolean;
}): PantryStep | null => {
  if (noHomes) return 'getStarted';
  if (noHomeSelected) return 'chooseHome';
  return noPantries && !pantriesHidden ? 'createPantry' : null;
};

/** Facade hook for PantryMain: the screen only renders and wires navigation. */
export function usePantryScreen() {
  const { t } = useTranslation('pantry');
  // Home/pantry resolution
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

  // The pantry's sort, the account's
  const {
    option: pantrySortOption,
    direction: pantrySortDirection,
    setSort,
  } = usePantrySort();

  // Location filter + pantry read + search, all over the stacks held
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

  // Create storage location + tab construction + count merging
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
  const customTabs: PantryTab[] = pantryStorageLocations.map(location => {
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
  });

  // Only when something is in it. The API counts a DELIBERATE shelf-stable
  // choice as ambient, so an unassigned item has no other tab to appear
  // under — but most pantries have none, and an always-empty tab is noise.
  const unassignedTabs: PantryTab[] = isOffered('unassigned')
    ? [{ key: 'unassigned', label: t('pantryScreen.tabUnassigned') }]
    : [];

  const combinedTabs: PantryTab[] = [
    ...defaultTabs,
    ...unassignedTabs,
    ...customTabs,
  ];

  // Every custom location gets a count entry (default 0) so badges always render
  const completeCounts = {
    ...Object.fromEntries(pantryStorageLocations.map(loc => [loc.id, 0])),
    ...locationCounts,
  };

  // Derived states
  const noHomeSelected =
    isReady && !selectedHomeId && homeCount !== null && homeCount > 0;
  const noHomes = isReady && !selectedHomeId && homeCount === 0;
  const pantriesPending = pantriesUnheld && pantriesLoading;
  // The API leaves out every pantry for a member whose pantry view is off, so
  // none then means hidden, not none to create.
  const pantriesHidden =
    noPantries && currentHome?.myMembership?.canViewPantry === false;

  const permissions = usePantryPermissions();
  const nextStep = nextPantryStep({
    noHomes,
    noHomeSelected,
    noPantries,
    pantriesHidden,
  });
  const refusalOf = () => {
    if (pantriesHidden) return t('pantryScreen.pantriesHiddenDescription');
    if (permissions.canAddItems) return undefined;
    return currentHome?.name
      ? t('moveToPantry.cannotAddBody', { home: currentHome.name })
      : t('errors.codes.forbidden');
  };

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

  // Sort change handler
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
    /** What gets a person a pantry to add to; null with one, or none they may see. */
    nextStep,

    // Rights
    permissions,
    /** Why the member may not add, and who can let them. */
    addRefusal: refusalOf(),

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
