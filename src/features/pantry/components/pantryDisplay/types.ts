import type { NativeSyntheticEvent, NativeScrollEvent } from 'react-native';
import type { LocationFilter } from '#features/pantry/utils/pantryFilters';
import type { ChipOption } from '#components/molecules/ChipScrollRow';
import type {
  PantrySortOption,
  PantrySortDirection,
} from '#store/slices/preferenceTypes';
import type { DataState } from '#hooks/data/useDataState';
import type { PantryListNode } from './renderItem';

// Aliases of the store preference enums, so display and persisted preference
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
  /** Offline with pages the device never loaded, so a narrowed view may miss rows. */
  mayHoldMore?: boolean;

  // Opaque fragment refs, unmasked by the leaf card. Carries `id` so the
  // keyExtractor and sort comparators work without unmasking.
  items: PantryListNode[];

  locationFilter: LocationFilter;
  onLocationFilterChange: (filter: LocationFilter) => void;
  locationCounts: Record<string, number>;

  /** Falls back to `getDefaultPantryTabs()`. */
  tabs?: ChipOption<LocationFilter>[];
  onAddLocation?: () => void;

  searchQuery: string;
  onSearchChange: (query: string) => void;

  initialSortOption?: SortOption;
  initialSortDirection?: SortDirection;
  onSortChange?: (option: SortOption, direction: SortDirection) => void;

  /** True hands sort+search to the server; false sorts the loaded set locally. */
  useServerSort?: boolean;

  onItemPress: (id: string) => void;
  onItemEdit?: (id: string) => void;
  onItemDelete?: (id: string) => void;
  onItemConsume?: (id: string) => void;
  onItemWaste?: (id: string) => void;
  onItemRestock?: (id: string) => void;

  onRefresh?: () => void;
  onEndReached?: () => void;

  totalCount?: number;
  onAddItem?: () => void;

  noHomeSelected?: boolean;
  noHomes?: boolean;
  noPantries?: boolean;
  /** The home has pantries, but the member's pantry view is off. */
  pantriesHidden?: boolean;
  onSelectHome?: () => void;
  onCreatePantry?: () => void;

  isLoadingMore?: boolean;
  hasMore?: boolean;

  refreshing?: boolean;
  loading?: boolean;
  itemsFailure?: PantryItemsFailure | null;
  /** A server search for the typed term is in flight. */
  searching?: boolean;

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
  /** Offline with pages the device never loaded, so a narrowed view may miss rows. */
  mayHoldMore?: boolean;
  onRetryHeld?: () => void;
  showSkeletons: boolean;
  searchQuery: string;
  itemCount: number;
  locationFilter: LocationFilter;
  tabs: ChipOption<LocationFilter>[];
  onAddItem?: () => void;
  noHomeSelected?: boolean;
  noHomes?: boolean;
  noPantries?: boolean;
  /** The home has pantries, but the member's pantry view is off. */
  pantriesHidden?: boolean;
  onSelectHome?: () => void;
  onCreatePantry?: () => void;
  overallItemCount: number;
  failure?: PantryItemsFailure | null;
}
