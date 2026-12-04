import { useEffect, useState } from 'react';
import { useTranslation } from '#i18n';

import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import { usePantryManagement } from '#features/pantry/hooks/usePantryManagement';
import { useLocalSearch } from '#hooks/search/useLocalSearch';
import { useCreateStorageLocation } from '#features/catalog/hooks/useCreateStorageLocation';
import { useAppStore } from '#store/useAppStore';
import { useShallow } from 'zustand/shallow';
import {
  type LocationFilter,
  filterByLocation,
} from '#features/pantry/utils/pantryFilters';
import { executeRefreshWithFinally } from '#utils/finallyHelpers';
import { endSpansAtPaint, startSpan } from '#utils/measureMarks';
import { useDataState } from '#hooks/data/useDataState';
import type { ChipOption } from '#components/molecules/ChipScrollRow';
import { getDefaultPantryTabs } from '#features/pantry/components/pantryDisplay/constants';
import type { PantryItemsFailure } from '#features/pantry/components/pantryDisplay/types';
import type {
  PantrySortOption,
  PantrySortDirection,
} from '#store/slices/preferenceTypes';

/** Facade hook for PantryMain: the screen only renders and wires navigation. */
export function usePantryScreen() {
  const { t } = useTranslation();
  // 1. User info

  // 2. Home/pantry resolution
  const {
    pantry,
    pantries,
    currentHome,
    selectedHomeId,
    setSelectedPantryId,
    homeCount,
    isReady,
  } = useCurrentPantry();

  // 3. Zustand store — consolidated selector
  const {
    pantrySortOption,
    pantrySortDirection,
    setPantrySortOption,
    setPantrySortDirection,
  } = useAppStore(
    useShallow(s => ({
      pantrySortOption: s.pantrySortOption,
      pantrySortDirection: s.pantrySortDirection,
      setPantrySortOption: s.setPantrySortOption,
      setPantrySortDirection: s.setPantrySortDirection,
    })),
  );

  // 4. Location filter + pantry read + search, all over the stacks held
  const [locationFilter, setLocationFilter] = useState<LocationFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const {
    state: {
      items: rawPantryItems,
      pantryStorageLocations,
      totalCount,
      loading,
      hasResult,
      skipped,
      locationCounts,
    },
    actions: { removeItem, refetch },
  } = usePantryManagement(pantry?.id);

  const pantryItems = useLocalSearch(
    filterByLocation(rawPantryItems, locationFilter),
    searchQuery,
    ['itemName'],
  );

  // 5. Create storage location + tab construction + count merging
  const { createLocation, creating: creatingLocation } =
    useCreateStorageLocation(selectedHomeId ?? undefined);

  const defaultTabs = getDefaultPantryTabs(t);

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
  const unassignedTabs: ChipOption<LocationFilter>[] =
    locationCounts.unassigned > 0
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
  // No home and no answer for the list: the read failed, which is not "none".
  const homesUnanswered = isReady && !selectedHomeId && homeCount === null;
  // Requires the home itself to have resolved. `isReady` alone isn't enough:
  // `useDefaultHome` flips it early off persisted home/pantry ids, before the
  // homes are held, so there is a window where `pantries` is empty purely
  // because nothing has loaded. Treating that as "this home has no pantries"
  // flashed the create-a-pantry empty state and disabled the add button
  // mid-load — "unknown" is not "none".
  const noPantries =
    isReady && !!selectedHomeId && !!currentHome && pantries.length === 0;
  // The API leaves out every pantry for a member whose pantry view is off, so
  // none then means hidden, not none to create.
  const pantriesHidden =
    noPantries && currentHome.myMembership?.canViewPantry === false;

  // Classified on the FETCHED set: a failed read must not reach the
  // "add your first item" empty state, which invites duplicates.
  const itemsState = useDataState({
    loading,
    hasResult,
    skipped: skipped && !homesUnanswered,
    isEmpty: rawPantryItems.length === 0,
  });

  const isLoadingInitial = (!isReady || loading) && pantryItems.length === 0;

  // 7. Sort change handler
  const handleSortChange = (
    option: PantrySortOption,
    direction: PantrySortDirection,
  ) => {
    setPantrySortOption(option);
    setPantrySortDirection(direction);
  };

  const handleRemoveItem = async (id: string) => {
    await removeItem(id);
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

  // Set by this refresh only: a resync refetches the same query unseen.
  const [isRefreshing, setRefreshing] = useState(false);
  const handleRefresh = () => executeRefreshWithFinally(refetch, setRefreshing);

  const itemsFailure: PantryItemsFailure | null =
    itemsState === 'error' || itemsState === 'offline'
      ? {
          state: itemsState,
          onRetry: () => {
            void handleRefresh();
          },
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
    totalCount,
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
    handleRemoveItem,
    handleRefresh,
    createLocation,
    creatingLocation,
  };
}
