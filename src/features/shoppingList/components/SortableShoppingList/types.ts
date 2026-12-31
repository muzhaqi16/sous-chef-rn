import type { ReactElement } from 'react';
import type { ScrollViewProps } from 'react-native';
import type { FlashListProps } from '@shopify/flash-list';
import type {
  SwipeableRef,
  SwipeAction,
} from '#components/organisms/SwipeableItem/types';
import type { ShoppingListEntry } from '#features/shoppingList/domain/listRow';

export interface SortableShoppingListProps
  extends Omit<ScrollViewProps, 'data' | 'renderItem' | 'keyExtractor'> {
  items: ShoppingListEntry[];
  onItemPress: (id: string) => void;
  /** Swipe actions for one row, published via `ItemSwipeActionsProvider`. */
  itemSwipeActions?: (id: string) =>
    | {
        left?: SwipeAction[];
        right?: SwipeAction[];
      }
    | undefined;
  onTogglePurchase?: (id: string, opts?: { withDetails?: boolean }) => void;
  onMoveToPantry?: (id: string) => void;
  onQuantityPress?: (id: string) => void; // Opens quantity edit sheet
  itemHeight?: number;
  disabled?: boolean;
  groupByPurchased?: boolean;
  ListHeaderComponent?: ReactElement | null;
  ListFooterComponent?: FlashListProps<ShoppingListEntry>['ListFooterComponent'];
  onSwipeableWillOpen?: (ref: SwipeableRef) => void;
  onSwipeableClose?: () => void;
  onRefresh?: () => void | Promise<void>;
  refreshing?: boolean;
  onEndReached?: () => void;
  onEndReachedThreshold?: number;
  ListEmptyComponent?: FlashListProps<ShoppingListEntry>['ListEmptyComponent'];
  /** Defaults to true. Threaded through context to keep one list-level
   * subscription on the user preference. */
  showImages?: boolean;
  /**
   * Once per mount, on the first FlashList layout commit with rows present —
   * the earliest frame cells are visible (FlashList holds them at `opacity: 0`
   * until then). The skeleton overlay releases on this, not on data arriving.
   */
  onFirstContentLayout?: () => void;
  /** The name its render and scroll measurements report under. */
  perfName?: string;
}
