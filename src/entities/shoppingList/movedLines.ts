import type { UploadContext } from '#apollo/deviceUpload/deviceUploads';
import { sameFood } from '#domain/sameFood';
import {
  PANTRY_ITEM_BATCH_TABLE,
  PANTRY_ITEM_TABLE,
  type PantryItemBatchFields,
} from '#entities/pantryItem/pantryRows.generated';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  type ShoppingListFields,
  type ShoppingListItemFields,
} from './listRows.generated';

type RowsOf = UploadContext['rowsOf'];

/** A bought line, and the package its move put in the pantry. */
interface MovedLine {
  line: ShoppingListItemFields;
  pack: PantryItemBatchFields;
}

/** `rows` by the moment each names; a row that names none is left out. */
function byMoment<TRow>(
  rows: readonly TRow[],
  momentOf: (row: TRow) => string | null,
): Map<string, TRow[]> {
  const found = new Map<string, TRow[]>();
  for (const row of rows) {
    const moment = momentOf(row);
    if (moment) found.set(moment, [...(found.get(moment) ?? []), row]);
  }
  return found;
}

/**
 * Each line moved to the pantry on the phone, with its package. No row names
 * the other: a move dates both with its own moment, and lines moved together
 * are told apart by their food. A stack made another food since is told by
 * being the only one of its moment.
 */
function movedLinesIn(rowsOf: RowsOf): MovedLine[] {
  const lines = byMoment(rowsOf(SHOPPING_LIST_ITEM_TABLE), ({ purchaseInfo }) =>
    purchaseInfo.isPurchased ? purchaseInfo.movedToPantryAt : null,
  );
  const packages = byMoment(
    rowsOf(PANTRY_ITEM_BATCH_TABLE),
    ({ createdAt }) => createdAt,
  );
  const stacks = new Map(
    rowsOf(PANTRY_ITEM_TABLE).map(stack => [stack.id, stack]),
  );
  return [...lines].flatMap(([moment, moved]) => {
    const made = [...(packages.get(moment) ?? [])];
    const [line] = moved;
    const [pack] = made;
    if (line && pack && moved.length === 1 && made.length === 1) {
      return [{ line, pack }];
    }
    return moved.flatMap(one => {
      const at = made.findIndex(({ pantryItemId }) => {
        const stack = stacks.get(pantryItemId);
        return (
          stack !== undefined &&
          sameFood(
            { itemId: one.item?.id ?? null, name: one.itemName ?? '' },
            { itemId: stack.itemId, name: stack.itemName },
          )
        );
      });
      // A line has one package at most, and a package one line.
      const [own] = at < 0 ? [] : made.splice(at, 1);
      return own ? [{ line: one, pack: own }] : [];
    });
  });
}

const currencyOf = (
  list: ShoppingListFields,
  moved: readonly MovedLine[],
): string | null =>
  list.currencyCode ??
  list.budgetAmount?.currencyCode ??
  moved.find(
    ({ line, pack }) => line.shoppingList.id === list.id && pack.totalPrice,
  )?.pack.totalPrice?.currencyCode ??
  null;

/**
 * The currency a list's amounts are in; for one that names none, the currency a
 * line moved off it was paid in. Null where nothing on it has a price.
 */
export const listCurrencyIn = (
  rowsOf: RowsOf,
  list: ShoppingListFields,
): string | null => currencyOf(list, movedLinesIn(rowsOf));

/**
 * The moved lines whose purchase their package shares. One paid for in another
 * currency than its list's is a purchase of its own: a line can't hold its price.
 */
function sharedPurchasesIn(rowsOf: RowsOf): MovedLine[] {
  const moved = movedLinesIn(rowsOf);
  const currencies = new Map(
    rowsOf(SHOPPING_LIST_TABLE).map(list => [list.id, currencyOf(list, moved)]),
  );
  return moved.filter(
    ({ line, pack }) =>
      !pack.totalPrice ||
      pack.totalPrice.currencyCode === currencies.get(line.shoppingList.id),
  );
}

/** The package a line's move put in the pantry, used up or not. */
export const packageOfLine = (
  rowsOf: RowsOf,
  lineId: string,
): PantryItemBatchFields | undefined =>
  sharedPurchasesIn(rowsOf).find(({ line }) => line.id === lineId)?.pack;

/** The bought line a package came off. */
export const lineOfPackage = (
  rowsOf: RowsOf,
  packageId: string,
): ShoppingListItemFields | undefined =>
  sharedPurchasesIn(rowsOf).find(({ pack }) => pack.id === packageId)?.line;
