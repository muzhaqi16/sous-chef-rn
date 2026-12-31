import type { TranslationKey } from '#i18n/types';

/**
 * `edit` proposes changes for admin review (createItemEditSuggestion); `directEdit`
 * writes them straight through (updateItem). They render identically — the
 * caller picks with `writesItemDirectly`, and only the wording differs.
 */
export type AddItemFormMode = 'create' | 'edit' | 'variant' | 'directEdit';

/** Either edit: both ask for the same fields. */
export const isEditMode = (mode: AddItemFormMode): boolean =>
  mode === 'edit' || mode === 'directEdit';

/**
 * Only the review path needs, or can send, a note:
 * `CreateItemEditSuggestionInput.note` is `String!` and the admin's sole context for
 * the diff, while a direct edit's `UpdateItemInput` takes none.
 */
export const requiresEditNote = (mode: AddItemFormMode): boolean =>
  mode === 'edit';

/**
 * Whether a photo added can be made the item's main one. On a suggestion photos
 * wait for review and the server ignores the pick; every other mode writes as
 * the owner.
 */
export const picksMainPhoto = (mode: AddItemFormMode): boolean =>
  mode !== 'edit';

/** The most net weights the form takes: an edit's input carries a single one. */
export const maxNetWeights = (mode: AddItemFormMode): number | undefined =>
  isEditMode(mode) ? 1 : undefined;

/** The pages an item's forms split into, adding one or editing a stack of it. */
export type PageName = 'Basics' | 'Product' | 'Storage' | 'Inventory';

export const PAGES: readonly [PageName, ...PageName[]] = [
  'Basics',
  'Product',
  'Storage',
  'Inventory',
];

/** Page names double as record keys, so the display label is looked up here. */
export const PAGE_LABEL_KEYS: Record<PageName, TranslationKey<'common'>> = {
  Basics: 'addItemForm.tabs.basics',
  Product: 'addItemForm.tabs.product',
  Storage: 'labels.storage',
  Inventory: 'labels.stock',
};
