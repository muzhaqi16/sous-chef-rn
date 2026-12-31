import { eq } from 'drizzle-orm';
import type {
  PantryItemChanges,
  PickedName,
} from '#entities/pantryItem/domain/pantryItem';
import {
  PANTRY_ITEM_TABLE,
  PANTRY_TABLE,
  pantryItemBatchRows,
  type PantryItemBatchFields,
  type PantryItemFields,
} from '#entities/pantryItem/pantryRows.generated';
import {
  datesOnceVouched,
  type VouchedMove,
} from '#entities/pantryItem/storageMoves';
import { onlyFreezerOf } from '#entities/storageLocation/heldLocations';
import { isTypedLocation } from '#entities/storageLocation/localStorageLocation';
import { BatchStatus } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { rowDb } from '#replica/rowDb';
import { heldRow } from '#replica/useRow';
import type { DatesBeforeFreeze } from './localWrites';
import { useUpdatePantryItem } from './pantryData';

/** A stack's move to the freezer, and the move back that undoes it. */
export interface FreezeOfStack {
  readonly id: string;
  readonly name: string;
  readonly into: PantryItemChanges;
  readonly back: PantryItemChanges;
  readonly datesBefore: DatesBeforeFreeze;
}

/** A stack now in the freezer, and what puts it back as it was. */
export interface FrozenStack {
  readonly id: string;
  readonly name: string;
  readonly undo: () => void;
}

const freezerDatesOf = (row: PantryItemFields | PantryItemBatchFields) => ({
  expiresOn: row.expiresOn,
  expiryKind: row.expiryKind,
  ifFrozenExpiresOn: row.ifFrozenExpiresOn,
  ifFrozenExpiryKind: row.ifFrozenExpiryKind,
  ifThawedDaysLeft: row.ifThawedDaysLeft,
  ifThawedExpiryKind: row.ifThawedExpiryKind,
  wasPastDateWhenFrozen: row.wasPastDateWhenFrozen,
  willLoseDateIfFrozen: row.willLoseDateIfFrozen,
  willLoseDateIfThawed: row.willLoseDateIfThawed,
});

/**
 * Read before the move, off the rows held: the home's one freezer, else no
 * location, as the place it leaves is no freezer. Its dates before are those a
 * Still good in the same write (`vouched`) leaves. Null for a stack not held.
 */
export function readFreeze(
  pantryItemId: string,
  vouched?: VouchedMove | null,
): FreezeOfStack | null {
  const store = heldReplica();
  const stack = heldRow(PANTRY_ITEM_TABLE, pantryItemId);
  if (!store || !stack) return null;
  const pantry = heldRow(PANTRY_TABLE, stack.pantryId);
  const from = stack.storageLocation;
  const left: PickedName | null = from && {
    id: isTypedLocation(from) ? null : from.id,
    name: from.name,
  };
  const batches = rowDb(store)
    .select()
    .from(pantryItemBatchRows)
    .where(eq(pantryItemBatchRows.pantryItemId, pantryItemId))
    .all();
  const active = batches.filter(({ status }) => status === BatchStatus.Active);
  const moved = vouched ? datesOnceVouched(stack, active, vouched) : null;
  const movedTo = new Map(moved?.packages.map(({ id, dates }) => [id, dates]));
  return {
    id: pantryItemId,
    name: stack.itemName,
    into: {
      storageState: 'FROZEN',
      location: pantry && onlyFreezerOf(store, pantry.homeId),
    },
    back: { storageState: stack.storageState, location: left },
    datesBefore: {
      stack: {
        ...freezerDatesOf(stack),
        earliestBatchExpiresOn: stack.earliestBatchExpiresOn,
        ...moved?.stack,
      },
      batches: batches.map(batch => ({
        id: batch.id,
        ...freezerDatesOf(batch),
        isExpiryManual: batch.isExpiryManual,
        ...movedTo.get(batch.id),
      })),
    },
  };
}

/** A stack that was moved to the freezer, with the write that puts it back. */
export function useUndoableFreeze(): (freeze: FreezeOfStack) => FrozenStack {
  const { updatePantryItem } = useUpdatePantryItem();

  return ({ id, name, back, datesBefore }) => ({
    id,
    name,
    undo: () => {
      void updatePantryItem(id, back, { datesBefore });
    },
  });
}
