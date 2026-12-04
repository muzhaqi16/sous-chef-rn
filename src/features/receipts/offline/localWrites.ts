/**
 * What a receipt check-in changes on the device: the stacks it mints and the
 * lines it ticks are the replica's rows; the receipt's record and the
 * household's stores stay online, in Apollo's cache.
 */
import { isRecord } from '#utils/isRecord';
import {
  listNewUsualStore,
  type NewUsualStore,
} from '#entities/store/usualStores';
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
 * A check-in, one write over two scopes: the stacks its lines mint, and the
 * list lines it ticks, stamped moved where their stock went to the pantry.
 * One write, so a refusal restores both and a replay records once.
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
  apply: (edit, { inputs: { listId, lines, now, stackRows = [] } }) => {
    for (const row of stackRows) {
      if (!edit.read(PANTRY_ITEM_TABLE, row.id))
        edit.put(PANTRY_ITEM_TABLE, row);
    }
    if (!listId) return;
    for (const { stack, listLineId } of lines) {
      if (listLineId) {
        markLineBought(edit, listLineId, now, { movedToPantry: !!stack });
      }
    }
  },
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
    apollo: {
      // Where the replica did not open, the stacks show nowhere until the feed.
      apply(cache, { inputs: { now, newStore } }) {
        if (newStore) listNewUsualStore(cache, newStore, now);
      },
      // The answer states no usual stores, so the new one is listed here.
      commit(cache, { inputs: { now, newStore } }) {
        if (newStore) listNewUsualStore(cache, newStore, now);
      },
      refused(cache, { variables }) {
        refuseReceiptCheckIn(cache, variables);
      },
      // Held in the replica, its rows settle there; the receipt's record and
      // the household's stores stay online, in Apollo's cache.
      online: {
        commit(cache, { inputs: { now, newStore } }) {
          if (newStore) listNewUsualStore(cache, newStore, now);
        },
        refused(cache, { variables }) {
          refuseReceiptCheckIn(cache, variables);
        },
      },
    },
  },
);

/** The receipt writes, for the kernel's list. */
export const RECEIPT_ROW_WRITES: readonly RegisteredRowWrite[] = [
  createReceiptCheckInWrite,
];
