/**
 * One shopping list line as the device shows it until the server answers.
 */

export interface OptimisticShoppingListItemFields {
  /** The row names its list by it; `moveToPantry` reads it back. */
  shoppingListId: string;
  itemName: string;
  quantity?: number | null;
  quantityInput?: string | null;
  unitName?: string | null;
  category?: string | null;
  itemId?: string | null;
  unitId?: string | null;
  /** The place the create asks for, which the API keeps; none puts it on top. */
  sortOrder?: string | null;
}

/** What a create knows about the line it adds, under its client-minted id. */
export type LocalShoppingListItem = OptimisticShoppingListItemFields & {
  id: string;
};

/**
 * The line a local-first create adds. `id` is the client-minted cuid (the row's
 * PK), so the online create and the queued replay converge on one row.
 */
export const createLocalShoppingListItem = (
  id: string,
  fields: OptimisticShoppingListItemFields,
): LocalShoppingListItem => ({ ...fields, id });
