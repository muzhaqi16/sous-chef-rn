import { useState } from 'react';
import {
  PantrySortOption,
  PantrySortDirection,
} from '#features/pantry/domain/pantrySort';
import { compareExpiry } from '#domain/expiry';
import { hasRunOut } from '#entities/pantryItem/domain/stockDisplay';

interface SortableItem {
  id: string;
  name: string;
  expiresOn: string | null;
  quantity: number;
  heldQuantity: number;
  /** When it was added, or came back after it had run out. */
  stockedAt: string;
}

// Reference-identity cache: unchanged inputs must return the same array, or
// FlashList re-renders every mounted cell. At module scope so the compiler
// doesn't read the cache writes as side effects inside a hook body.
let _lastSortInput: unknown = null;
let _lastSortOption: PantrySortOption | null = null;
let _lastSortDirection: PantrySortDirection | null = null;
let _lastSortResult: SortableItem[] = [];

function cachedSort<T extends SortableItem>(
  items: readonly T[],
  option: PantrySortOption,
  direction: PantrySortDirection,
): T[] {
  if (
    items === _lastSortInput &&
    option === _lastSortOption &&
    direction === _lastSortDirection
  ) {
    return _lastSortResult as T[];
  }

  // Pre-computed O(n) instead of wrapping each item.
  const stockedMap = new Map<string, number>();
  for (const item of items) {
    if (option === PantrySortOption.RECENT) {
      stockedMap.set(item.id, new Date(item.stockedAt).getTime());
    }
  }

  const sorted = items.slice();
  sorted.sort((a, b) => {
    // A search lists what has run out below what is there, whatever the sort.
    const runOut = Number(hasRunOut(a)) - Number(hasRunOut(b));
    if (runOut !== 0) return runOut;
    let comparison = 0;
    switch (option) {
      case PantrySortOption.NAME:
        comparison = a.name.localeCompare(b.name);
        break;
      case PantrySortOption.EXPIRY:
        comparison = compareExpiry(a.expiresOn, b.expiresOn);
        break;
      case PantrySortOption.QUANTITY:
        comparison = a.quantity - b.quantity;
        break;
      case PantrySortOption.RECENT:
        comparison = (stockedMap.get(a.id) ?? 0) - (stockedMap.get(b.id) ?? 0);
        break;
    }
    return direction === PantrySortDirection.ASC ? comparison : -comparison;
  });

  _lastSortInput = items;
  _lastSortOption = option;
  _lastSortDirection = direction;
  _lastSortResult = sorted;
  return sorted;
}

interface UsePantrySortingOptions {
  /** The sort shown: the account's, so a change from another device shows. */
  sortOption: PantrySortOption;
  sortDirection: PantrySortDirection;
  /** Saves a picked sort; the list shows it once it comes back as props. */
  onSortChange?: (
    option: PantrySortOption,
    direction: PantrySortDirection,
  ) => void;
}

interface UsePantrySortingResult<T extends SortableItem> {
  sortModalVisible: boolean;
  openSortModal: () => void;
  closeSortModal: () => void;
  handleSortSelect: (option: PantrySortOption) => void;
  handleDirectionSelect: (direction: PantrySortDirection) => void;
  sortItems: (items: readonly T[]) => T[];
}

export function usePantrySorting<T extends SortableItem>(
  options: UsePantrySortingOptions,
): UsePantrySortingResult<T> {
  const { sortOption, sortDirection, onSortChange } = options;

  const [sortModalVisible, setSortModalVisible] = useState(false);

  const openSortModal = () => {
    setSortModalVisible(true);
  };

  const closeSortModal = () => {
    setSortModalVisible(false);
  };

  // Each field starts at its usual direction: the newest first, else ascending.
  const handleSortSelect = (option: PantrySortOption) => {
    if (option === sortOption) return;
    onSortChange?.(
      option,
      option === PantrySortOption.RECENT
        ? PantrySortDirection.DESC
        : PantrySortDirection.ASC,
    );
  };

  const handleDirectionSelect = (direction: PantrySortDirection) => {
    if (direction === sortDirection) return;
    onSortChange?.(sortOption, direction);
  };

  const sortItems = (items: readonly T[]): T[] =>
    cachedSort(items, sortOption, sortDirection);

  return {
    sortModalVisible,
    openSortModal,
    closeSortModal,
    handleSortSelect,
    handleDirectionSelect,
    sortItems,
  };
}
