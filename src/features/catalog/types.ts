import type { TranslationKey } from '#i18n';
import type { DataState } from '#hooks/app/useDataState';
import type { ImageFile } from '#types/media';
import type { AddItemFormData } from '#domain/items/createItemMapping';

/** A server refusal the user can fix, shown on the form field it names. */
export interface AddItemFieldRefusal {
  field: 'upc';
  message: string;
}

export interface SelectedImage extends ImageFile {
  perspective: string;
  /** The hero once uploaded. Set only under `allowPrimarySelection`, on exactly one image. */
  isPrimary?: boolean;
}

/**
 * The flat payload AddItemForm emits on submit; `mapFormToCreateItemInput`
 * turns it into the nested `CreateItemInput`. `AddItemFormData`'s index
 * signature is what lets extra fields (e.g. `editReason`) pass through.
 */
export type AddItemSubmitPayload = AddItemFormData & {
  selectedImages: SelectedImage[];
};

export interface BaseSuggestionItem {
  id: string;
  itemId: string;
  name: string;
  category?: string | null | undefined;
  imageUrl?: string | null | undefined;
  /** The row's own context ("2 L left"), shown in place of the category. */
  subtitle?: string | null | undefined;
}

/** What a sheet does to a suggestion it adds or restocks. */
export interface SuggestionActions {
  /** Leaves it out at once, as its write starts. */
  takeOut: (itemId: string) => void;
  /** Its write was refused: it shows again where the server put it. */
  putBack: (itemId: string) => void;
  /** Its write settled: the next fetch of the suggestions stands. */
  settle: (itemId: string) => void;
}

export interface SuggestionsHookResult<
  T extends BaseSuggestionItem = BaseSuggestionItem,
> {
  grouped: Record<string, T[]>;
  /** A failed or offline read is its own state, never "No suggestions yet". */
  state: DataState;
  refetch: () => void;
}

/** One source of suggestions, as an add sheet lists it. */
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
