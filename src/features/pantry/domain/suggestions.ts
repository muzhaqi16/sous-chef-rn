/** Why the add sheet suggests an item. */
export type PantrySuggestionSource =
  | 'EXPIRING_SOON'
  | 'FREQUENTLY_ADDED'
  | 'LOW_STOCK'
  | 'POPULAR'
  | 'RECENTLY_DELETED';

/** An item the add sheet suggests for a pantry, as its row shows it. */
export interface PantryItemSuggestion {
  readonly id: string;
  /** The catalog item it suggests. */
  readonly itemId: string;
  readonly name: string;
  readonly source: PantrySuggestionSource;
  readonly categoryName: string | null;
  readonly imageUrl: string | null;
  readonly defaultUnitId: string | null;
  /** The stack the row names; a removed one on an Add Again row. */
  readonly pantryItemId: string | null;
  /** The row's own context ("2 L left"), shown in place of its category. */
  readonly subtitle: string | null;
}
