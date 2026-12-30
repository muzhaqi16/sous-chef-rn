/**
 * The read behind every list copy: `listFromTemplate` and `nextRecurringList`
 * both start from one of these.
 */

import type {
  CopyableLine,
  CopyableList,
} from '#features/shoppingList/utils/listFromTemplate';
import { rankOfPriority } from '#entities/shoppingList/linePriority';
import { lineUnitIdOf } from '#entities/shoppingList/lineQuantity';
import { estimatedPriceOf } from '#entities/shoppingList/listedLine';
import { asc, eq } from 'drizzle-orm';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  shoppingListItemRows,
  shoppingListRows,
} from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { holdsScope, type TableNames } from '#replica/localReplica';
import { rowDb } from '#replica/rowDb';
import type { CollectionCoverage } from '#utils/connectionUtils';
import { moneyOf } from '#entities/currency/moneyData';

/** A copy's source: the list only when the device holds every line of it. */
type CopySource =
  | { coverage: 'complete'; list: CopyableList }
  | { coverage: Exclude<CollectionCoverage, 'complete'> };

const COPIED_TABLES: TableNames = [
  SHOPPING_LIST_TABLE.name,
  SHOPPING_LIST_ITEM_TABLE.name,
];

/**
 * The list a copy starts from, as the device holds it: whole once every line
 * of it is held (`holdsScope`), its lines to buy first. One it holds only part of comes back without its lines: a partial copy is worse
 * than none.
 */
export function readCopyableList(id: string): CopySource {
  const store = heldReplica();
  if (!store) return { coverage: 'none' };
  const db = rowDb(store);
  const list = db
    .select()
    .from(shoppingListRows)
    .where(eq(shoppingListRows.id, id))
    .get();
  if (!list) return { coverage: 'none' };
  if (!holdsScope(store, id, COPIED_TABLES)) return { coverage: 'partial' };
  const lines = db
    .select()
    .from(shoppingListItemRows)
    .where(eq(shoppingListItemRows.listId, id))
    .orderBy(
      asc(shoppingListItemRows.isPurchased),
      asc(shoppingListItemRows.positionKey),
      asc(shoppingListItemRows.id),
    )
    .all();
  return {
    coverage: 'complete',
    list: {
      id: list.id,
      name: list.name,
      description: list.description,
      budgetAmount: list.budgetAmount && moneyOf(list.budgetAmount),
      tags: list.tags,
      homeId: list.homeId,
      lines: lines.map(
        (line): CopyableLine => ({
          id: line.id,
          itemName: line.itemName,
          quantity: line.quantity?.value ?? null,
          quantityInput: line.quantityInput,
          categoryName: line.categoryName,
          notes: line.notes,
          unitLabel: line.unitLabel,
          unitId: lineUnitIdOf(line),
          itemId: line.item?.id,
          positionKey: line.positionKey,
          brandName: line.brand?.name,
          netWeight: line.packageSize?.value,
          netWeightUnitId: line.packageSize?.unit.id,
          priority: rankOfPriority(line.priority),
          estimatedPrice: estimatedPriceOf(line.priceEstimate),
          preferredStore: line.storeInfo.preferredStore,
          movedToAisle: line.storeDepartmentOverride,
        }),
      ),
    },
  };
}
