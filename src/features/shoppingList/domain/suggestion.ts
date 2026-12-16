/** An item the add sheet suggests putting on the list. */
export interface ListSuggestion {
  readonly id: string;
  readonly itemId: string;
  readonly name: string;
  readonly categoryName: string | null;
  readonly imageUrl: string | null;
  /** The unit one tap adds it in: an Add Again row's own, else the item's. */
  readonly defaultUnitId: string | null;
}
