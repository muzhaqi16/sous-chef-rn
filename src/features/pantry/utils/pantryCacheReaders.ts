/**
 * Answers "does this pantry already stock that item?" from the stacks the
 * device holds, so an add does not have to reach the server to find out.
 * Offline the server cannot answer at all, and its refusal carries no usable
 * ids on the replay path.
 */
import { UnitType } from '#graphql/generated/schemaTypes';
import {
  PANTRY_ITEM_TABLE,
  type PantryItemRow,
} from '#entities/pantryItem/pantryRows.generated';
import { heldReplica } from '#replica/heldReplica';
import { decodeRow } from '#replica/rowTables';

/** The matched row, plus what an optimistic restock needs to bump it locally. */
export interface CachedPantryItemDuplicate {
  existingPantryItemId: string;
  existingPantryItemIds: string[];
  quantity: number | null;
}

const normalizeName = (name: string | null | undefined): string =>
  (name ?? '').trim().toLowerCase();

/** The pantry's stacks the replica holds. */
function heldStacks(pantryId: string | null | undefined): PantryItemRow[] {
  const store = heldReplica();
  if (!store || !pantryId) return [];
  return store
    .read(`SELECT * FROM ${PANTRY_ITEM_TABLE.name} WHERE pantryId = ?`, [
      pantryId,
    ])
    .map(row => decodeRow(PANTRY_ITEM_TABLE, row));
}

/** Oldest first; ISO times order as text. */
function byOldest(a: PantryItemRow, b: PantryItemRow): number {
  if (a.createdAt === b.createdAt) return 0;
  return a.createdAt < b.createdAt ? -1 : 1;
}

/**
 * The server's key is `(pantryId, itemId, unitId)` among active rows;
 * `itemName` stands in for the details form, which has no catalog id, and only
 * drives a prompt. No `unitId` matches any unit, the oldest stack first.
 */
export function findCachedPantryItemDuplicate(
  pantryId: string | null | undefined,
  match: {
    itemId?: string | null;
    itemName?: string | null;
    unitId?: string | null;
  },
): CachedPantryItemDuplicate | null {
  const itemId = match.itemId ?? null;
  const unitId = match.unitId ?? null;
  const itemName = normalizeName(match.itemName);
  if (!itemId && !itemName) return null;

  for (const stack of heldStacks(pantryId).sort(byOldest)) {
    // An id match is authoritative; the name match only runs when the caller
    // has no catalog id to offer.
    const matched = itemId
      ? stack.itemId === itemId
      : normalizeName(stack.itemName) === itemName;
    if (matched && (!unitId || stack.unit.id === unitId)) {
      return {
        existingPantryItemId: stack.id,
        existingPantryItemIds: [stack.id],
        quantity: stack.quantity,
      };
    }
  }

  return null;
}

export interface StackUnit {
  id: string;
  type: UnitType;
}

const unitOf = (stack: PantryItemRow): StackUnit => ({
  id: stack.unit.id,
  type: stack.unit.type,
});

/** The unit a held stack is counted in; null when the device holds none. */
export function readStackUnit(pantryItemId: string): StackUnit | null {
  const [row] =
    heldReplica()?.read(
      `SELECT * FROM ${PANTRY_ITEM_TABLE.name} WHERE id = ?`,
      [pantryItemId],
    ) ?? [];
  return row ? unitOf(decodeRow(PANTRY_ITEM_TABLE, row)) : null;
}

/**
 * The unit the pantry holds `itemId` in, a counted stack first: an item can be
 * held both by the carton and in mL. Null when the device holds no stack of it.
 */
export function readHeldStackUnit(
  pantryId: string | null | undefined,
  itemId: string,
): StackUnit | null {
  const units = heldStacks(pantryId)
    .filter(stack => stack.itemId === itemId)
    .map(unitOf);
  return units.find(unit => unit.type === UnitType.Count) ?? units[0] ?? null;
}
