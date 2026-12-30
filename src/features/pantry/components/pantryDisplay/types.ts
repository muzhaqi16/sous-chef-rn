import type { Ref } from 'react';
import type { NativeSyntheticEvent, NativeScrollEvent } from 'react-native';
import type { LocationFilter } from '#features/pantry/utils/pantryFilters';
import type { ChipOption } from '#components/molecules/ChipScrollRow';
import type {
  PantrySortOption,
  PantrySortDirection,
} from '#features/pantry/domain/pantrySort';
import type { DataState } from '#hooks/app/useDataState';
import type { PantryListNode } from './renderItem';

// Aliases of the pantry's sort enums, so the display and the account's order
// share one source of truth.
export type SortOption = PantrySortOption;
export type SortDirection = PantrySortDirection;

/** A failed items read; it replaces the empty state, which would claim none exist. */
export interface PantryItemsFailure {
  state: Extract<DataState, 'error' | 'offline'>;
  onRetry: () => void;
}

export interface PantryContentRef {
  scrollToTop(): void;
}

export interface PantryContentProps {
  ref?: Ref<PantryContentRef>;
  /** Whose rows `items` are. */
  pantryId: string | undefined;
  // Opaque fragment refs, unmasked by the leaf card. Carries `id` so the
  // keyExtractor and sort comparators work without unmasking.
  items: readonly PantryListNode[];

  locationFilter: LocationFilter;
  onLocationFilterChange: (filter: LocationFilter) => void;
  locationCounts: Record<string, number>;

  /** Falls back to `getDefaultPantryTabs()`. */
  tabs?: ChipOption<LocationFilter>[];
  onAddLocation?: () => void;

  searchQuery: string;
  onSearchChange: (query: string) => void;
  /** How many a search finds outside the filter it runs in. */
  matchesElsewhere?: number;

  sortOption?: SortOption;
  sortDirection?: SortDirection;
  onSortChange?: (option: SortOption, direction: SortDirection) => void;

  onItemPress: (id: string) => void;
  onItemEdit?: (id: string) => void;
  onItemDelete?: (id: string) => void;
  onItemConsume?: (id: string) => void;
  onItemWaste?: (id: string) => void;
  onItemRestock?: (id: string) => void;
  onItemFixCount?: (id: string) => void;
  onItemFreeze?: (id: string) => void;
  onItemStillGood?: (id: string) => void;

  onRefresh?: () => void;

  onAddItem?: () => void;
  /** Why the member may not add, which the greyed action says. */
  addDisabledReason?: string;

  noHomeSelected?: boolean;
  noHomes?: boolean;
  noPantries?: boolean;
  /** The home has pantries, but the member's pantry view is off. */
  pantriesHidden?: boolean;
  onSelectHome?: () => void;
  onCreatePantry?: () => void;

  refreshing?: boolean;
  loading?: boolean;
  itemsFailure?: PantryItemsFailure | null;

  /** Scroll handler for tab bar direction tracking */
  scrollHandler?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  /** Marks the scroll as finger-driven so only user scrolls hide the tab bar */
  onScrollBeginDrag?: () => void;
  /** Shows tab bar when drag ends without momentum */
  onScrollEndDrag?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void;
  /** Shows tab bar when momentum scrolling ends */
  onMomentumScrollEnd?: () => void;
}

export interface PantryEmptyStateProps {
  showSkeletons: boolean;
  searchQuery: string;
  itemCount: number;
  locationFilter: LocationFilter;
  tabs: ChipOption<LocationFilter>[];
  onAddItem?: () => void;
  /** Why the member may not add, which the greyed action says. */
  addDisabledReason?: string;
  noHomeSelected?: boolean;
  noHomes?: boolean;
  noPantries?: boolean;
  /** The home has pantries, but the member's pantry view is off. */
  pantriesHidden?: boolean;
  onSelectHome?: () => void;
  onCreatePantry?: () => void;
  /** How many rows of the whole pantry have something left. */
  overallItemCount: number;
  /** How many foods the pantry is out of. */
  foodsOutCount: number;
  /** How many a search finds outside the filter it runs in. */
  matchesElsewhere?: number;
  /** Leaves the filter for the whole pantry, keeping the search. */
  onShowAll?: () => void;
  onShowOutOfStock?: () => void;
  failure?: PantryItemsFailure | null;
}
