import { eq } from 'drizzle-orm';
import { shoppingListItemRows } from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';

/** What a tick reads of its line before sending: the lock and the state. */
export interface LineSnapshot {
  version: number;
  isPurchased: boolean;
}

/** Reads a line as the device holds it, as the screen shows it. */
export function useLineSnapshot(): (itemId: string) => LineSnapshot | null {
  const rows = heldReplica();
  return itemId =>
    (rows &&
      rowDb(rows)
        .select({
          version: shoppingListItemRows.version,
          isPurchased: shoppingListItemRows.isPurchased,
        })
        .from(shoppingListItemRows)
        .where(eq(shoppingListItemRows.id, itemId))
        .get()) ??
    null;
}
