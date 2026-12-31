import type { Aisle } from '#entities/shoppingList/domain/aisle';

/**
 * A line as the shopping list holds it: only what the list itself needs. Its
 * cell reads the rest from the line's row by `id`.
 */
export interface ShoppingListRowItem {
  id: string;
  /** Forced to match the active tab, so the cell is correct before the toggle
   * propagates through the cache. */
  isPurchased: boolean;
  positionKey: string | null;
  /** The aisle Store mode groups it under, as the server names it. */
  storeDepartment: string;
}

/** The heading over one aisle's lines in Store mode. */
export interface AisleHeaderRow {
  id: string;
  department: Aisle;
  /** How many lines the aisle holds. */
  count: number;
}

/** One cell of the shopping list: a line, or an aisle's heading. */
export type ShoppingListEntry = ShoppingListRowItem | AisleHeaderRow;

export const isAisleHeader = (
  entry: ShoppingListEntry,
): entry is AisleHeaderRow => 'department' in entry;
