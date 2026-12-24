import type { ItemSuggestion } from '#domain/items/itemSuggestion';
import type { TranslationKey } from '#i18n';
import type {
  BaseSuggestionItem,
  SuggestionsHookResult,
} from '#features/catalog/types';

export interface SuggestionGroupConfig<
  T extends BaseSuggestionItem = BaseSuggestionItem,
> {
  key: string;
  titleKey: TranslationKey<'catalog'>;
  accessor: (grouped: Record<string, T[]>) => T[];
  /** Lower renders first. */
  priority: number;
  /**
   * Shows a ✕ on each row. Only valid for sources the API can suppress (Add
   * Again / Favorites / Popular), not Low Stock / Expiring Soon.
   */
  dismissible?: boolean;
}

export interface QuickAddConfig {
  /** Interpolates `{{name}}`. */
  toastMessageKey: TranslationKey<'common'>;
}

export interface AddDetailsConfig {
  /** Shows the "Add Manually" affordance. */
  enabled: boolean;
}

export interface AddItemSheetConfig<
  T extends BaseSuggestionItem = BaseSuggestionItem,
> {
  /**
   * Every user-facing string on this config is an i18n KEY, resolved by
   * `AddItemSheet` at render: these configs are module-level constants, so a
   * `t()` here would freeze the copy in the bootstrap language.
   */
  titleKey: TranslationKey<'catalog'>;
  testIDPrefix: string;
  searchPlaceholderKey: TranslationKey<'catalog'>;
  suggestionGroups: SuggestionGroupConfig<T>[];
  quickAdd: QuickAddConfig;
  addDetails: AddDetailsConfig;
  /** Defer the query past the sheet's open animation (a frame, then idle). */
  deferFetch: boolean;
  barcodeSource: 'pantry' | 'shoppingList';
  emptyStateMessageKey: TranslationKey<'catalog'>;
  emptyStateSubtextKey: TranslationKey<'catalog'>;
}

export interface AddItemSheetProps {
  visible: boolean;
  /** pantryId or shoppingListId. */
  contextId: string | undefined;
  onClose: () => void;
  /**
   * One opening: an `AddItemSheetContent` under the component that reads the
   * owner's data, so what that data changes re-renders the content in place.
   */
  children: React.ReactNode;
}

export interface AddItemSheetContentProps<
  T extends BaseSuggestionItem = BaseSuggestionItem,
> {
  onClose: () => void;
  config: AddItemSheetConfig<T>;
  suggestions: SuggestionsHookResult<T>;
  onQuickAddSearchSuggestion: (item: ItemSuggestion) => void;
  onQuickAddSuggestion: (item: T) => void;
  /** Hides the suggestion from this surface. */
  onDismissSuggestion?: (item: T) => void;
  /** Readies what the details step reads besides the name, as it opens. */
  onAddManually?: (searchValue: string) => void;
  /**
   * The step the sheet opens on. `details` is the + menu's "Add manually": the
   * sheet opens on the form, after asking `onAddManually('')` to prep it.
   */
  startStep?: 'search' | 'details';
  initialSearchQuery?: string;
  /** Defaults to true. */
  showImages?: boolean;
  /** Rendered above the action buttons. */
  tutorialHint?: React.ReactNode;
  /**
   * The details step, rendered IN PLACE in this sheet: one BottomSheetModal,
   * one backdrop, no stacking. Its form asks the sheet before input is lost.
   * `itemName` is what the search held: gorhom renders a sheet's content a
   * render behind its owner, so a name the owner stores reaches a form that
   * has already read its defaults.
   */
  renderDetails?: (step: {
    /** Leaves the step: back to the search, or closed if it opened here. */
    goBack: () => void;
    /** The header's leading button, which `goBack` answers. */
    leading: 'back' | 'close';
    itemName: string;
  }) => React.ReactNode;
}
