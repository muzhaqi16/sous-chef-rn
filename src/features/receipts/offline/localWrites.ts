/**
 * What a receipt check-in changes on the device: the stacks it mints, the
 * lines it ticks and the usual store it adds are the replica's rows; the
 * receipt's record stays online.
 */
import { isRecord } from '#utils/isRecord';
import type { StoreChoice } from '#domain/stores';
import {
  AcquisitionMethod,
  UsualStoreSource,
} from '#graphql/generated/schemaTypes';
import {
  USUAL_STORE_TABLE,
  type UsualStoreFields,
} from '#entities/store/storeRows.generated';
import {
  heldStore,
  usualStoreIdOf,
  type HeldStore,
  type StoreOwner,
} from '#entities/store/heldStores';
import type { Store } from '#entities/store/domain/store';
import type { LocalPantryItem } from '#entities/pantryItem/writeLocalPantryItem';
import { localIntakeRow } from '#entities/pantryItem/localIntake';
import { stockAmountInputOf } from '#entities/pantryItem/stockAmountInput';
import { PIECE_REF } from '#entities/unit/domain/unit';
import { localMoveRow } from '#entities/shoppingList/localMove';
import type { CheckInLineToSend } from './checkInLine';
import {
  reconcileReceiptCheckInReplay,
  refuseReceiptCheckIn,
  settleConvergedReceiptCheckIn,
} from './receiptCheckIn';
import {
  defineRowWrite,
  type RegisteredRowWrite,
} from '#apollo/pendingWrites/defineRowWrite';
import {
  keepFailedElements,
  keptIds,
  rowsAmong,
} from '#apollo/offlineQueue/failedElements';
import { completeLocalStack } from '#entities/pantryItem/localStackRow';
import { landStack } from '#entities/pantryItem/packageRows';
import type { PantryItemFields } from '#entities/pantryItem/pantryRows.generated';
import { markLineBought } from '#entities/shoppingList/listRowEdits';
import type { RowMutator } from '#replica/rowWrites';
import { CreateReceiptCheckInDocument } from '#features/receipts/hooks/useReceiptCheckIn.generated';
import { moneyOf } from '#entities/currency/moneyData';

/** A store new to a household, which a receipt's check-in adds on the server. */
export interface NewUsualStore {
  choice: StoreChoice;
  /**
   * A `RECEIPT` usual store for each owner the API records the use for, the
   * household and the shopper, under the ids it computes.
   */
  rows: UsualStoreFields[];
}

/**
 * When the API dates a check-in's use of its store: the receipt's moment,
 * else its day.
 */
export const receiptUseOf = ({
  purchasedAt,
  purchasedOn,
}: {
  purchasedAt?: string;
  purchasedOn: string;
}): string => purchasedAt ?? `${purchasedOn}T00:00:00.000Z`;

/**
 * `store`, new to the household, as the check-in adds it: a `RECEIPT` usual
 * store used at `usedAt` for the owner, and for the shopper too when the owner
 * is a household.
 */
export const newUsualStoreOf = (
  store: Store,
  owner: StoreOwner,
  shopperId: string | null,
  usedAt: string,
): NewUsualStore => {
  const choice: StoreChoice = { store: { id: store.id, name: store.name } };
  const named: HeldStore = heldStore(store.id) ?? {
    __typename: 'Store',
    id: store.id,
    name: store.name,
    address: store.address,
    storeNumber: store.storeNumber,
    chain: store.chain && { __typename: 'StoreChain', ...store.chain },
  };
  const owners: StoreOwner[] = [
    owner,
    ...(shopperId && owner.ownerHomeId
      ? [{ ownerHomeId: null, ownerUserId: shopperId }]
      : []),
  ];
  return {
    choice,
    rows: owners.map(each => ({
      id: usualStoreIdOf(each, choice),
      ...each,
      addedVia: UsualStoreSource.Receipt,
      isPinned: false,
      lastUsedAt: usedAt,
      store: named,
      chain: named.chain,
    })),
  };
};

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

// What each line shows, by its place in the send as its result is: the pantry
// row under its minted id and a listed line's list line stamped as moved. A
// line kept out of the pantry only ticks its list line. A later line of a known
// item in the same unit adds to the first's row, as the server joins them; a
// typed name has no item to compare until the server has matched it.
export const localCheckInLines = (
  pantryId: string,
  lines: readonly CheckInLineToSend[],
): LocalCheckInLine[] => {
  const firstRows = new Map<string, { row: LocalPantryItem }>();
  return lines.map(({ input, amount, itemName, listLine }) => {
    const listLineId = listLine?.id;
    const { pantryItemId } = input;
    if (!pantryItemId) return { listLineId };
    const row = listLine
      ? localMoveRow({
          item: listLine,
          pantryId,
          amount,
          // An unread price stays unknown on the row, never zero; so does a
          // price per unit of an amount the receipt left out.
          totalCost:
            input.stockAmount && input.totalPrice
              ? moneyOf(input.totalPrice)
              : undefined,
        })
      : localIntakeRow(pantryId, itemName, {
          item: input.item,
          stockAmount:
            input.stockAmount ?? stockAmountInputOf(amount, PIECE_REF),
          purchase: { acquisitionMethod: AcquisitionMethod.Purchased },
        });
    const stack = { id: pantryItemId, row };
    const key = input.item.id ? `${input.item.id}:${row.unitId ?? ''}` : null;
    const first = key ? firstRows.get(key) : undefined;
    if (first) {
      const firstSize = first.row.packageSize;
      const nextSize = row.packageSize;
      const firstContents =
        first.row.remainingNetWeight === undefined
          ? (first.row.quantity ?? 1) * (firstSize?.netWeight ?? 0)
          : first.row.remainingNetWeight;
      const remainingNetWeight =
        firstSize &&
        nextSize &&
        firstContents !== null &&
        firstSize.netWeightUnitId === nextSize.netWeightUnitId
          ? firstContents + (row.quantity ?? 1) * nextSize.netWeight
          : null;
      first.row = {
        ...first.row,
        quantity: (first.row.quantity ?? 1) + (row.quantity ?? 1),
        remainingNetWeight,
      };
      return { stack: { ...stack, joined: true }, listLineId };
    }
    if (key) firstRows.set(key, stack);
    return { stack, listLineId };
  });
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
  ownsRows?: boolean;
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
  capture: (read, _variables, context) => {
    const { lines = [], now } = context.given;
    return {
      ownsRows: context.ownsRows,
      stackRows: now
        ? lines.flatMap(({ stack }) =>
            stack && !stack.joined
              ? [completeLocalStack(read, context, stack.id, stack.row, now)]
              : [],
          )
        : [],
    };
  },
  apply: (
    edit,
    { inputs: { listId, lines, now, newStore, stackRows = [], ownsRows } },
  ) => {
    for (const row of stackRows) landStack(edit, row, { ownsRows });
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
    // A failed line joins the receipt in a request of its own: the store its
    // first send added stays added.
    refusedRows: keepFailedElements('lines', (inputs, { kept, places }) => ({
      ...inputs,
      newStore: undefined,
      lines: Array.isArray(inputs.lines)
        ? inputs.lines.filter((_line: unknown, at: number) => places.has(at))
        : inputs.lines,
      stackRows: rowsAmong(inputs.stackRows, keptIds(kept, 'pantryItemId')),
    })),
    settled: reconcileReceiptCheckInReplay,
    converged: settleConvergedReceiptCheckIn,
    // A refusal hands the receipt's lines back to send; its rows settle in the
    // replica.
    refused: refuseReceiptCheckIn,
  },
);

/** The receipt writes, for the kernel's list. */
export const RECEIPT_ROW_WRITES: readonly RegisteredRowWrite[] = [
  createReceiptCheckInWrite,
];
