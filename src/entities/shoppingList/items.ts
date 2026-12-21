import type { BatchAddShoppingListItemInput } from '#graphql/generated/schemaTypes';
import type { NewLineShown } from './domain/lineAdd';

/** One shopping list line as the device shows it until the server answers. */
export interface OptimisticShoppingListItemFields extends NewLineShown {
  /** The row names its list by it; `moveToPantry` reads it back. */
  readonly shoppingListId: string;
}

/** What a create knows about the line it adds, under its client-minted id. */
export type LocalShoppingListItem = OptimisticShoppingListItemFields & {
  id: string;
  /** The add as sent, whose brand, price, size, priority and store the row shows. */
  sent?: Omit<BatchAddShoppingListItemInput, 'id'>;
};

/**
 * The line a local-first create adds. `id` is the client-minted cuid (the row's
 * PK), so the online create and the queued replay converge on one row.
 */
export const createLocalShoppingListItem = (
  id: string,
  fields: Omit<LocalShoppingListItem, 'id'>,
): LocalShoppingListItem => ({ ...fields, id });
