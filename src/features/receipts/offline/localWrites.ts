/**
 * What a receipt check-in changes on the device, as a pending layer. The
 * server's answer writes each line's rows and the totals; `commit` lists them.
 */
import type { LocalWrite } from '#apollo/pendingWrites/types';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { isRecord } from '#utils/isRecord';
import {
  listNewUsualStore,
  type NewUsualStore,
} from '#entities/store/usualStores';
import {
  listAnsweredPantryItem,
  showLocalPantryItem,
  type PantryItemRef,
} from '#entities/pantryItem/items';
import type { LocalPantryItem } from '#entities/pantryItem/writeLocalPantryItem';
import {
  stampItemBoughtOnList,
  stampItemKeptOnListAfterMoveToPantry,
} from '#entities/shoppingList/moveToPantry';
import { readIsPurchased } from '#entities/shoppingList/purchase';
import { refuseReceiptCheckIn, resultsOf } from './receiptCheckIn';
import { bindLocalWrite } from '#apollo/pendingWrites/bindLocalWrite';
import { operationNameOf } from '#apollo/utils/documentOperation';
import { completeLocalStack } from '#entities/pantryItem/localStackRow';
import {
  PANTRY_ITEM_TABLE,
  type PantryItemFields,
} from '#entities/pantryItem/pantryRows.generated';
import { markLineBought } from '#entities/shoppingList/listRowEdits';
import type { RowMutator, RowMutatorTable } from '#replica/rowWrites';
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

export const checkIn: LocalWrite<CheckInInputs> = {
  // It adds its store to the usual ones, so taking that store off waits for it.
  orderedBy({ variables }) {
    const input: unknown = variables.input;
    return isRecord(input) && typeof input.storeId === 'string'
      ? input.storeId
      : undefined;
  },
  apply(cache, { inputs: { listId, lines, now, newStore } }) {
    if (newStore) listNewUsualStore(cache, newStore, now);
    for (const { stack, listLineId } of lines) {
      if (stack && !stack.joined) {
        const ref: PantryItemRef = { __typename: 'PantryItem', id: stack.id };
        showLocalPantryItem(cache, ref, stack.row, now);
      }
      if (!listId || !listLineId) continue;
      const wasPurchased = readIsPurchased(cache, listLineId);
      if (stack) {
        stampItemKeptOnListAfterMoveToPantry(
          cache,
          listId,
          listLineId,
          wasPurchased,
          now,
        );
      } else {
        stampItemBoughtOnList(cache, listId, listLineId, wasPurchased);
      }
    }
  },
  // A line the server refused had only its layer, and one it merged into a held
  // stack answers that stack's id, so the minted row was never the server's.
  // The answer states no usual stores, so the new one is listed here.
  commit(cache, { inputs: { pantryId, lines, now, newStore } }, data) {
    const payload: unknown = appliedPayload(data);
    if (!isRecord(payload)) return;
    if (newStore) listNewUsualStore(cache, newStore, now);
    for (const { index, success, pantryItem } of resultsOf(data)) {
      const stack = lines[index]?.stack;
      if (!success || !stack) continue;
      listAnsweredPantryItem(cache, pantryId, stack.id, {
        pantryItem,
        pantry: payload.pantry,
      });
    }
  },
  refused(cache, { variables }) {
    refuseReceiptCheckIn(cache, variables);
  },
  recoverable: false,
  // Held in the replica, its rows settle there; the receipt's record and the
  // household's stores stay online, in Apollo's cache.
  online: {
    commit(cache, { inputs: { now, newStore } }) {
      if (newStore) listNewUsualStore(cache, newStore, now);
    },
    refused(cache, { variables }) {
      refuseReceiptCheckIn(cache, variables);
    },
  },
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
  capture: (_read, _variables, { given: { lines = [], now }, reference }) => ({
    stackRows: now
      ? lines.flatMap(({ stack }) =>
          stack && !stack.joined
            ? [completeLocalStack(reference, stack.id, stack.row, now)]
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

/** What a receipt check-in changes in the replica's rows. */
export const RECEIPT_ROW_MUTATORS: RowMutatorTable = {
  [operationNameOf(CreateReceiptCheckInDocument)]: checkInRows,
};

// Each document this feature sends as a local write, bound to its write.
export const createReceiptCheckInWrite = bindLocalWrite(
  CreateReceiptCheckInDocument,
  {
    ...checkIn,
    subject: { key: 'lines', rowKey: 'pantryItemId', mints: true },
  },
);
