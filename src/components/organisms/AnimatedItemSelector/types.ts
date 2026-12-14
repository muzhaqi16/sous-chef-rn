import type { IconLibrary } from '#components/atoms/Icon';
import type { BarAction } from '#components/molecules/BarActions';

export interface SelectableItem {
  id: string;
}

export interface ActionButtonConfig {
  icon: string;
  label: string;
  onPress: () => void;
  iconLibrary?: IconLibrary;
  variant?: 'primary' | 'secondary';
  disabled?: boolean;
  color?: string;
}

export interface SelectorPagination {
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  /** The caller's copy for the trailing load-more row. */
  loadMoreLabel: string;
}

export interface SelectorConfig<T extends SelectableItem> {
  title: string;
  data: readonly T[];
  selectedId?: string;
  onSelect: (id: string, item: T) => void;
  displayProperty: keyof T;
  actions: ActionButtonConfig[];
  headerActions?: BarAction[];
  // Optional node rendered above the list (and above the empty state, so a
  // filter UI stays reachable when a filter yields no matches).
  listHeader?: React.ReactNode;
  // The header holds something to answer: once it has height, the tray shows
  // it instead of centring the selected row, also when it arrives later.
  listHeaderLeads?: boolean;
  loading?: boolean;
  // `data` is one page of more: a trailing row fetches the next. A row, not an
  // end-reached callback, because the tray's scroll view reports no position.
  pagination?: SelectorPagination;
  emptyMessage?: string;
  // Replaces the empty state when no rows mean something else, as a failed read.
  emptyContent?: React.ReactNode;
  keyExtractor?: (item: T) => string;
  renderCustomItem?: (
    item: T,
    isSelected: boolean,
    onPress: () => void,
  ) => React.ReactElement;
  extraData?: unknown;
}

export interface AnimatedItemSelectorProps<T extends SelectableItem> {
  config: SelectorConfig<T>;
  /** Opens and closes the tray from a flag; the ref does the same imperatively. */
  isVisible?: boolean;
  onClose?: () => void;
  onOpen?: (afterDone?: () => void) => void;
  ref?: React.Ref<ItemSelectorRef>;
}

export interface ItemSelectorRef {
  open: () => void;
  close: () => void;
  isActive: () => boolean;
  toggle: () => void;
}
