import { inArray, sql } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import {
  pantryItemRows,
  type PantryItemFields,
} from '#entities/pantryItem/pantryRows.generated';
import {
  recipeIngredientRows,
  type RecipeIngredientFields,
} from '#entities/recipe/recipeRows.generated';
import {
  shoppingListItemRows,
  type ShoppingListItemFields,
} from '#entities/shoppingList/listRows.generated';
import type { RowRead } from '#replica/rowWrites';

// A catalog item has no table of its own: each list line, stack and recipe
// ingredient on the device holds a copy of the fields it shows.

type LineItem = NonNullable<ShoppingListItemFields['item']>;
type StackItem = PantryItemFields['item'];
type IngredientItem = NonNullable<RecipeIngredientFields['item']>;

/** The newest copy of each item. One no server stated is at version 0 and tells nothing. */
function newestOf<TItem extends { id: string; version: number }>(
  copies: readonly (TItem | null)[],
): ReadonlyMap<string, TItem> {
  const newest = new Map<string, TItem>();
  for (const item of copies) {
    if (item && item.version > (newest.get(item.id)?.version ?? 0)) {
      newest.set(item.id, item);
    }
  }
  return newest;
}

const naming = (item: SQLiteColumn, ids: readonly string[]) =>
  inArray(sql`json_extract(${item}, '$.id')`, [...ids]);

const onLines = (read: RowRead, ids: readonly string[]) =>
  newestOf<LineItem>(
    read
      .select(shoppingListItemRows, naming(shoppingListItemRows.item, ids))
      .map(({ item }) => item),
  );

const onStacks = (read: RowRead, ids: readonly string[]) =>
  newestOf<StackItem>(
    read
      .select(pantryItemRows, inArray(pantryItemRows.itemId, [...ids]))
      .map(({ item }) => item),
  );

const onIngredients = (read: RowRead, ids: readonly string[]) =>
  newestOf<IngredientItem>(
    read
      .select(recipeIngredientRows, naming(recipeIngredientRows.item, ids))
      .map(({ item }) => item),
  );

/** What a line's copy and a stack's both hold; `version` stays with a whole copy. */
const sharedBy = ({
  canEdit,
  canSuggest,
  images,
  imageUrl,
  photos,
  shownNutrition,
}: LineItem | StackItem) => ({
  canEdit,
  canSuggest,
  images,
  imageUrl,
  photos,
  shownNutrition,
});

/**
 * What the device's rows hold of the items `ids` names, for a new list line:
 * another line's copy, else what a stack's and an ingredient's tell of it.
 */
export function heldLineItems(
  read: RowRead,
  ids: readonly string[],
): ReadonlyMap<string, Partial<LineItem>> {
  const lines = onLines(read, ids);
  const rest = ids.filter(id => !lines.has(id));
  const stacks = onStacks(read, rest);
  const ingredients = onIngredients(read, rest);
  const items = new Map<string, Partial<LineItem>>(lines);
  for (const id of rest) {
    const stack = stacks.get(id);
    const ingredient = ingredients.get(id);
    items.set(id, {
      ...(ingredient && {
        imageUrl: ingredient.imageUrl,
        storeDepartment: ingredient.storeDepartment,
      }),
      ...(stack && sharedBy(stack)),
    });
  }
  return items;
}

/** `heldLineItems` for a new stack: another stack's copy comes first. */
export function heldStackItems(
  read: RowRead,
  ids: readonly string[],
): ReadonlyMap<string, Partial<StackItem>> {
  const stacks = onStacks(read, ids);
  const rest = ids.filter(id => !stacks.has(id));
  const lines = onLines(read, rest);
  const ingredients = onIngredients(read, rest);
  const items = new Map<string, Partial<StackItem>>(stacks);
  for (const id of rest) {
    const line = lines.get(id);
    const ingredient = ingredients.get(id);
    items.set(id, {
      ...(ingredient && {
        imageUrl: ingredient.imageUrl,
        name: ingredient.name,
      }),
      ...(line && sharedBy(line)),
    });
  }
  return items;
}
