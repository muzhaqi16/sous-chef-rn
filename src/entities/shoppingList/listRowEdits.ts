import type { RowEdit } from '#replica/rowWrites';
import { completionRateOf } from './completionRate';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
} from './listRows.generated';

type ListEdit = Pick<RowEdit, 'read' | 'patch'>;

/**
 * A list's counts moved by `added` lines and `ticked` lines bought, on its row
 * in the replica, as the server counts them.
 */
export function moveListCounts(
  edit: ListEdit,
  listId: string,
  added: number,
  ticked: number,
): void {
  const list = edit.read(SHOPPING_LIST_TABLE, listId);
  if (!list) return;
  const totalItems = Math.max(0, list.totalItems + added);
  const completedItems = Math.min(
    totalItems,
    Math.max(0, list.completedItems + ticked),
  );
  edit.patch(SHOPPING_LIST_TABLE, listId, {
    totalItems,
    completedItems,
    remainingItems: totalItems - completedItems,
    completionPercent: completionRateOf(completedItems, totalItems),
  });
}

/**
 * A list with no currency of its own keeps that of the first amount recorded
 * on it: the API holds a list's amounts in one, and the account's may change.
 */
export function priceListIn(
  edit: ListEdit,
  listId: string,
  currencyCode: string,
): void {
  const list = edit.read(SHOPPING_LIST_TABLE, listId);
  if (!list || list.currencyCode) return;
  edit.patch(SHOPPING_LIST_TABLE, listId, { currencyCode });
}

/**
 * A line a purchase names, left bought as the server leaves it, and stamped
 * moved to the pantry when its stock went there; its list counts it bought.
 */
export function markLineBought(
  edit: ListEdit,
  lineId: string,
  now: string,
  { movedToPantry }: { movedToPantry: boolean },
): void {
  const line = edit.read(SHOPPING_LIST_ITEM_TABLE, lineId);
  if (!line) return;
  edit.patch(SHOPPING_LIST_ITEM_TABLE, line.id, {
    purchaseInfo: {
      ...line.purchaseInfo,
      isPurchased: true,
      ...(!line.isPurchased && { purchasedAt: now }),
      ...(movedToPantry && { movedToPantryAt: now }),
    },
    updatedAt: now,
  });
  if (!line.isPurchased) moveListCounts(edit, line.listId, 0, 1);
}
