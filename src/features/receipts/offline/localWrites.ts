/**
 * What a receipt check-in changes on the device: the stacks it mints, the
 * lines it ticks and the usual store it adds are the replica's rows; the
 * receipt's record stays online.
 */
import { isRecord } from '#utils/isRecord';
import type { StoreChoice } from '#domain/stores';
import { UsualStoreSource } from '#graphql/generated/schemaTypes';
import {
  USUAL_STORE_TABLE,
  type UsualStoreFields,
} from '#entities/store/storeRows.generated';
import type { LocalPantryItem } from '#entities/pantryItem/writeLocalPantryItem';
import {
  reconcileReceiptCheckInReplay,
  refuseReceiptCheckIn,
  settleConvergedReceiptCheckIn,
} from './receiptCheckIn';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import { completeLocalStack } from '#entities/pantryItem/localStackRow';
import {
  PANTRY_ITEM_TABLE,
  type PantryItemFields,
} from '#entities/pantryItem/pantryRows.generated';
import { markLineBought } from '#entities/shoppingList/listRowEdits';
import type { RowMutator } from '#replica/rowWrites';
import { CreateReceiptCheckInDocument } from '#features/receipts/hooks/useReceiptCheckIn.generated';

/** A store new to a household, which a receipt's check-in adds on the server. */
export interface NewUsualStore {
  choice: StoreChoice;
  /**
   * A `RECEIPT` usual store for each owner the API records the use for, the
   * household and the shopper, under the ids it computes.
   */
  rows: UsualStoreFields[];
}

const later = (a: string | null, b: string | null) =>
  a && b ? (a > b ? a : b) : a ?? b;

/**
 * A use recorded on a usual store held already, as the API records it: the
 * later use stands, and a picked store stays picked, else it came by receipt.
 */
const usedOn = (held: UsualStoreFields, use: UsualStoreFields) => ({
  lastUsedAt: later(held.lastUsedAt, use.lastUsedAt),
  addedVia:
    held.addedVia === UsualStoreSource.Picked
      ? UsualStoreSource.Picked
      : UsualStoreSource.Receipt,
});

/** What one line shows until the server answers. */
export type LocalCheckInLine = {
  /** The stack it mints, with the row that shows; absent for a line kept out. */
  stack?: {
    id: string;
    row: LocalPantryItem;
    /** Shown on an earlier line's row, as the server joins them. */
    joined?: boolean;
  };
  /** The open list line it ticks. */
  listLineId?: string;
};

export type CheckInInputs = {
  pantryId: string;
  listId?: string;
  lines: LocalCheckInLine[];
  now: string;
  /** The store it adds to the household's, known once the store exists. */
  newStore?: NewUsualStore;
};

type CompletedCheckIn = {
  /** The stacks its lines mint, complete, each its own (a joined line has none). */
  stackRows?: PantryItemFields[];
};

/**
 * A check-in, one write over three scopes: the stacks its lines mint, the list
 * lines it ticks, stamped moved where their stock went to the pantry, and the
 * store it adds to the household's. One write, so a refusal restores them all
 * and a replay records once. The answer states no usual store, so the one it
 * adds lands as the server's once it is answered.
 */
const checkInRows: RowMutator<CheckInInputs & CompletedCheckIn> = {
  captures: ['stackRows'],
  capture: (read, _variables, { given: { lines = [], now }, reference }) => ({
    stackRows: now
      ? lines.flatMap(({ stack }) =>
          stack && !stack.joined
            ? [completeLocalStack(read, reference, stack.id, stack.row, now)]
            : [],
        )
      : [],
  }),
  apply: (
    edit,
    { inputs: { listId, lines, now, newStore, stackRows = [] } },
  ) => {
    for (const row of stackRows) {
      if (!edit.read(PANTRY_ITEM_TABLE, row.id))
        edit.put(PANTRY_ITEM_TABLE, row);
    }
    for (const row of newStore?.rows ?? []) {
      const held = edit.read(USUAL_STORE_TABLE, row.id);
      if (held) edit.patch(USUAL_STORE_TABLE, row.id, usedOn(held, row));
      else edit.put(USUAL_STORE_TABLE, row);
    }
    if (!listId) return;
    for (const { stack, listLineId } of lines) {
      if (listLineId) {
        markLineBought(edit, listLineId, now, { movedToPantry: !!stack });
      }
    }
  },
  commit: ({ read }, { inputs: { newStore } }) =>
    (newStore?.rows ?? []).map(row => {
      const held = read(USUAL_STORE_TABLE, row.id);
      return {
        table: USUAL_STORE_TABLE.name,
        row: held ? { id: row.id, ...usedOn(held, row) } : { ...row },
      };
    }),
};

export const createReceiptCheckInWrite = defineRowWrite(
  CreateReceiptCheckInDocument,
  {
    subject: { key: 'lines', rowKey: 'pantryItemId', mints: true },
    // It adds its store to the usual ones, so taking that store off waits for it.
    orderedBy({ variables }) {
      const input: unknown = variables.input;
      return isRecord(input) && typeof input.storeId === 'string'
        ? input.storeId
        : undefined;
    },
    recoverable: false,
    rows: checkInRows,
    settled: reconcileReceiptCheckInReplay,
    converged: settleConvergedReceiptCheckIn,
    // A refusal hands the receipt's lines back to send, held or not; its rows
    // settle in the replica, and nothing of it is in Apollo's cache.
    apollo: {
      refused(_cache, { variables }) {
        refuseReceiptCheckIn(variables);
      },
      online: {
        refused(_cache, { variables }) {
          refuseReceiptCheckIn(variables);
        },
      },
    },
  },
);

/** The receipt writes, for the kernel's list. */
export const RECEIPT_ROW_WRITES: readonly RegisteredRowWrite[] = [
  createReceiptCheckInWrite,
];
