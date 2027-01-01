/** The list's writes and its lines': each takes ids and values, and reads its lock as it sends. */
import { useApolloClient } from '@apollo/client/react';
import { feedEngine } from '#apollo/feed/feedEngine';
import type { LocalWriteBinding } from '#apollo/pendingWrites/types';
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import {
  settleMutation,
  type Settled,
  type SettleStatus,
} from '#apollo/utils/settleMutation';
import { resolveCurrency } from '#domain/money';
import type { Aisle } from '#entities/shoppingList/domain/aisle';
import type {
  BoughtProduct,
  PurchaseAmounts,
  PurchaseStore,
} from '#entities/shoppingList/domain/purchase';
import {
  SHOPPING_LIST_ITEM_TABLE,
  SHOPPING_LIST_TABLE,
  type ShoppingListItemRow,
  type ShoppingListRow,
} from '#entities/shoppingList/listRows.generated';
import type {
  LineEdit,
  ShownLabels,
} from '#entities/shoppingList/domain/lineAdd';
import type { UpdateRowInputs } from '#entities/shoppingList/localWrites';
import {
  lineUnitIdOf,
  localLineQuantity,
} from '#entities/shoppingList/lineQuantity';
import { ListSavingsDocument } from '#features/shoppingList/hooks/useListSavings.generated';
import {
  SyncScopeKind,
  type ListStatus,
  type PurchasedItemInput,
  type PurchaseTrackingInput,
  type UpdateShoppingListInput,
} from '#graphql/generated/schemaTypes';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { usePreferredCurrency } from '#hooks/settings/useMoney';
import {
  continueTrip,
  useTripsLoaded,
} from '#features/shoppingList/store/tripStore';
import { Telemetry } from '#services/telemetry';
import { useUser } from '#store/useAppStore';
import { useTranslation } from '#i18n';
import type { EntityFieldsInputs } from '#replica/entityFieldsMutator';
import { heldReplica } from '#replica/heldReplica';
import { heldRow } from '#replica/useRow';
import { chunked } from '#utils/chunked';
import { refusedNames } from '#utils/errors/refusedNames';
import { parseFractionalInput } from '#utils/fractionUtils';
import { presentFailure } from '#services/presentFailure';
import { startSpan } from '#utils/measureMarks';
import { normalizeNumericTextForApi } from '#utils/parseDecimalInput';
import {
  bulkRemoveItemsFromShoppingListWrite,
  bulkUpdateShoppingListItemNotesWrite,
  correctPurchasedItemsStoreWrite,
  removeItemFromShoppingListWrite,
  updateShoppingListItemWrite,
  updateShoppingListWrite,
} from './localWrites';
import { flexibleQuantityValue } from '#domain/stockAmount';
import { figureIn, unitIndexIn } from '#entities/unit/unitData';
import { refusedAsUnconvertible } from '#apollo/utils/unnamedUnit';
import { editedLineFields, localUnitPrice } from './editedLineFields';
import { restatedFigures } from './lineFigures';
import { shoppedStoreNow } from './shoppedStore';
import {
  currencyAmountInputOf,
  unitPriceInputOf,
} from '#entities/currency/moneyInput';
import {
  lineUnitOf,
  lineUpdateInput,
  type LineUpdateInput,
} from './lineInputs';

const purchasedItem = (product: BoughtProduct): PurchasedItemInput =>
  'variationId' in product
    ? { variationId: product.variationId }
    : { itemId: product.itemId };

/** Queued is not a failure: the change stands and replays. */
const stands = (status: SettleStatus) => status !== 'failed';

interface LineUpdate {
  input: LineUpdateInput;
  inputs: UpdateRowInputs;
  /** The unit it puts the line in does not convert its prices or bought amount. */
  unconvertible?: boolean;
}

/** Whether `line` keeps its prices and bought amount in the unit an update names. */
const convertsTo = (
  line: ShoppingListItemRow,
  unitId: string,
  statesEstimate: boolean,
): boolean =>
  restatedFigures(line, unitId, unitIndexIn(heldReplica()), {
    statesEstimate,
  }) !== null;

/**
 * Sends an update of the line as the device holds it at send, its version the
 * lock. Resolves whether the change stands; a line it does not hold fails.
 */
function useLineUpdate(settle: WriteSettle) {
  const update = useLocalWrite(updateShoppingListItemWrite, settle);
  return async (
    lineId: string,
    build: (line: ShoppingListItemRow) => LineUpdate,
    onConflictRefresh?: () => void,
  ): Promise<boolean> => {
    const line = heldRow(SHOPPING_LIST_ITEM_TABLE, lineId);
    if (!line) {
      await settleMutation(
        () => Promise.reject(new UnreadVersionError('ShoppingListItem')),
        { ...settle, document: updateShoppingListItemWrite.document },
      );
      return false;
    }
    const { input, inputs, unconvertible } = build(line);
    const refused = refusedAsUnconvertible(!unconvertible, {
      ...settle,
      document: updateShoppingListItemWrite.document,
    });
    if (refused) {
      await refused;
      return false;
    }
    const settled = await update.send(
      { input: { ...input, id: lineId, version: line.version } },
      inputs,
      { settle: { onConflictRefresh } },
    );
    return stands(settled.status);
  };
}

/**
 * Marks an update whose amounts are in the line's unit while the line names
 * none: its add left the unit to the server, which has not answered yet.
 */
const inLineUnit = (
  line: ShoppingListItemRow,
  update: LineUpdate,
): LineUpdate =>
  lineUnitIdOf(line) === null
    ? { ...update, inputs: { ...update.inputs, inLineUnit: true } }
    : update;

type PurchaseInputs = NonNullable<UpdateRowInputs['purchase']>;

/** A purchase's store as the line's row holds it. */
const storeRow = ({
  id,
  name,
}: PurchaseStore): NonNullable<PurchaseInputs['store']> => ({
  __typename: 'Store',
  id,
  name,
});

/** What a purchase states it took and paid, as the line's row holds it. */
function paidOf({
  purchasedQuantity,
  unitPrice,
}: PurchaseTrackingInput): Pick<PurchaseInputs, 'paid'> {
  const bought =
    purchasedQuantity && flexibleQuantityValue(purchasedQuantity.value);
  if (!bought && !unitPrice) return {};
  return {
    paid: {
      ...(bought && {
        purchasedQuantity: figureIn(bought, purchasedQuantity.unit.id ?? ''),
      }),
      ...(unitPrice && { unitPrice: localUnitPrice(unitPrice) }),
    },
  };
}

const tracked = (
  line: ShoppingListItemRow,
  purchaseTracking: PurchaseTrackingInput & { isPurchased: boolean },
  {
    store = null,
    by,
  }: { store?: PurchaseStore | null; by?: PurchaseInputs['by'] } = {},
): LineUpdate => ({
  input: {
    purchaseTracking: {
      ...purchaseTracking,
      ...(store && { storeId: store.id }),
    },
  },
  inputs: {
    purchase: {
      listId: line.listId,
      isPurchased: purchaseTracking.isPurchased,
      now: new Date().toISOString(),
      ...paidOf(purchaseTracking),
      ...(store && { store: storeRow(store) }),
      by,
    },
  },
});

/**
 * Ticking lines off and recording what they cost. Each shows on the line at
 * once and is sent at the version the device holds as it sends; a refusal puts
 * the line back and says why. Each resolves whether the change stands.
 */
export function usePurchaseListLine() {
  const { t } = useTranslation('shoppingList');
  const preferred = usePreferredCurrency();
  // The server does not hold an update carrying only `purchaseTracking` to its
  // `version`, so a tick replays over a reorder.
  const send = useLineUpdate({ fallback: t('errors.updateItemFailed') });
  const correctStore = useCorrectPurchaseStore();
  const pricesOn = useBudgetAndPricesEnabled();
  const user = useUser();
  const userId = user?.id ?? null;
  useTripsLoaded();

  /**
   * `line` bought at the store shopped now, which the tick always states: sent
   * later, it stands whatever the list's store has become.
   */
  const boughtNow = (
    line: ShoppingListItemRow,
    purchase: Omit<PurchaseTrackingInput, 'isPurchased' | 'storeId'> = {},
    picked?: PurchaseStore | null,
  ): LineUpdate => {
    const { listId } = line;
    const { store, source } = shoppedStoreNow(
      listId,
      { userId, pricesOn },
      picked,
    );
    continueTrip(listId);
    if (!line.isPurchased) {
      Telemetry.trackEvent('item_purchased', { store_source: source });
    }
    return tracked(
      line,
      { ...purchase, isPurchased: true },
      {
        store,
        by: user && {
          __typename: 'User',
          id: user.id,
          displayName: user.displayName ?? null,
          profile: null,
        },
      },
    );
  };

  return {
    /** The flag alone: the server refuses amounts beside an un-tick. */
    toggleBought: (lineId: string) =>
      send(lineId, line => {
        startSpan(`${line.isPurchased ? 'toBuy' : 'bought'}:${lineId}`);
        return line.isPurchased
          ? tracked(line, { isPurchased: false })
          : boughtNow(line);
      }),
    /** Puts a line in the cart and never takes it out, however often it is sent. */
    markBought: (lineId: string, product?: BoughtProduct) =>
      send(lineId, line => {
        startSpan(`bought:${lineId}`);
        return boughtNow(
          line,
          product && { purchasedItem: purchasedItem(product) },
        );
      }),
    /**
     * Puts a line in the cart with what was bought, priced in the list's
     * currency, at the store `picked` for it alone, else the one shopped.
     */
    recordPurchase: async (
      lineId: string,
      { purchasedQuantity, purchasedPrice, picked }: PurchaseAmounts,
      product?: BoughtProduct,
    ) => {
      // A tick states the store only as it buys the line. One already bought is
      // corrected, and first, so the price recorded next is recorded there.
      const held = heldRow(SHOPPING_LIST_ITEM_TABLE, lineId);
      const isElsewhere =
        held?.isPurchased && held.purchaseInfo.store?.id !== picked?.id;
      if (picked && isElsewhere) {
        const isCorrected = await correctStore(held.listId, [lineId], picked);
        if (!isCorrected) return false;
      }
      return send(lineId, line => {
        // Both are in the line's unit: the price per one of it.
        const unit = lineUnitOf(line);
        return inLineUnit(
          line,
          boughtNow(
            line,
            {
              purchasedQuantity: { value: purchasedQuantity, unit },
              ...(purchasedPrice !== null && {
                unitPrice: unitPriceInputOf(
                  {
                    amount: purchasedPrice,
                    currencyCode: resolveCurrency(
                      heldRow(SHOPPING_LIST_TABLE, line.listId)?.currencyCode,
                      preferred,
                    ),
                  },
                  unit,
                ),
              }),
              ...(product && { purchasedItem: purchasedItem(product) }),
            },
            picked,
          ),
        );
      });
    },
  };
}

/**
 * A line's amount and aisle. Each shows on the line at once and is sent at the
 * version the device holds as it sends; a refusal puts it back and says why.
 */
export function useEditListLine() {
  const { t } = useTranslation('shoppingList');
  const sendQuantity = useLineUpdate({
    fallback: t('errors.adjustQuantityFailed'),
  });
  const sendAisle = useLineUpdate({
    fallback: t('shoppingListScreens.serverNotUpdated', {
      action: t('shoppingListScreens.updated'),
    }),
  });

  return {
    /** The amount as typed, in `unitId`, or in the line's own unit with null. */
    setQuantity: (lineId: string, typed: string, unitId: string | null) =>
      sendQuantity(lineId, line => {
        // Separators normalized, fraction preserved: the server parses this
        // string itself and rejects a comma decimal outright.
        const quantityInput = normalizeNumericTextForApi(typed);
        // The RAW text: normalizing is not idempotent on a comma device, and a
        // second pass reads the period it just wrote as thousands grouping.
        const parsed = parseFractionalInput(typed);
        // A unit that leaves the line's price behind waits for the server.
        const converts = unitId === null || convertsTo(line, unitId, false);
        const relabels = unitId !== null && unitId !== lineUnitIdOf(line);
        const update: LineUpdate = {
          input: {
            quantity: {
              value: quantityInput,
              unit: unitId === null ? lineUnitOf(line) : { id: unitId },
            },
          },
          inputs: {
            fields: converts
              ? {
                  quantityInput,
                  // As the server labels a line put in another unit.
                  ...(relabels && {
                    unitLabel:
                      unitIndexIn(heldReplica()).get(unitId)?.symbol ?? null,
                  }),
                  ...(parsed !== null && {
                    quantity: localLineQuantity(
                      line.quantity,
                      parsed,
                      unitId ?? lineUnitIdOf(line) ?? '',
                    ),
                  }),
                }
              : {},
          },
          unconvertible: !converts,
        };
        return unitId === null ? inLineUnit(line, update) : update;
      }),
    /** To `aisle`, or back under its item's aisle with null. */
    moveToAisle: (lineId: string, aisle: Aisle | null) =>
      sendAisle(lineId, line => ({
        input: { storePrefs: { storeDepartmentOverride: aisle } },
        inputs: {
          fields: {
            storeDepartment: aisle ?? line.item?.storeDepartment ?? 'OTHER',
            storeDepartmentOverride: aisle,
          },
        },
      })),
  };
}

/**
 * The edit form's change to a line, with the fields it shows at once. It is
 * sent at the version the device holds as it saves; a conflict offers
 * `onConflictRefresh`. Resolves whether the change stands.
 */
export function useEditLineFields() {
  const { t } = useTranslation('shoppingList');
  const send = useLineUpdate({
    fallback: t('shoppingListScreens.serverNotUpdated', {
      action: t('shoppingListScreens.updated'),
    }),
  });
  const { cache } = useApolloClient();
  return (
    lineId: string,
    input: LineEdit,
    labels: ShownLabels,
    onConflictRefresh: () => void,
  ) =>
    send(
      lineId,
      line => {
        const sent = lineUpdateInput(input, line);
        const converts =
          input.unit === undefined ||
          convertsTo(
            line,
            sent.quantity?.unit.id ?? '',
            sent.pricing !== undefined,
          );
        // A unit that leaves a price behind waits for the server, with the
        // amount and estimate stated in it.
        const { quantity, unitLabel, pricing, ...rest } = sent;
        const update: LineUpdate = {
          input: sent,
          inputs: {
            fields: editedLineFields(
              cache,
              converts ? sent : rest,
              line,
              labels,
            ),
          },
          unconvertible: !converts,
        };
        // A unit the edit names is the person's, not the line's.
        return input.unit === undefined ? inLineUnit(line, update) : update;
      },
      onConflictRefresh,
    );
}

/** The API's cap on the lines one write names: more go in several. */
const LINES_PER_WRITE = 200;

/** A note for one line of a list. */
export interface LineNote {
  readonly lineId: string;
  readonly note: string;
}

/**
 * Rewriting the notes the app itself put on a list's lines. Nobody asked for
 * it, so a refused line gets its old one back and nothing is said.
 */
export function useRewriteLineNotes() {
  const { t } = useTranslation('shoppingList');
  const rewrite = useLocalWrite(bulkUpdateShoppingListItemNotesWrite, {
    fallback: t('errors.updateItemFailed'),
    present: 'none',
  });
  return async (listId: string, notes: readonly LineNote[]): Promise<void> => {
    const lineNotes = notes.flatMap(({ lineId, note }) => {
      const line = heldRow(SHOPPING_LIST_ITEM_TABLE, lineId);
      return line ? [{ id: lineId, notes: note, version: line.version }] : [];
    });
    for (const page of chunked(lineNotes, LINES_PER_WRITE)) {
      await rewrite.send(
        { input: { shoppingListId: listId, lineNotes: page } },
        {},
      );
    }
  };
}

/**
 * Correcting where bought lines were bought. Each shows its store at once; one
 * the server refuses goes back to its own, and the person is told. Resolves
 * whether every line's change stands.
 */
export function useCorrectPurchaseStore() {
  const { t } = useTranslation('shoppingList');
  const body = t('shoppingListScreens.storeNotCorrected');
  const correct = useLocalWrite(correctPurchasedItemsStoreWrite, {
    fallback: body,
    // The code's own copy asks to check what was typed, and nothing was.
    copy: { VALIDATION_FAILED: { title: t('labels.error'), body } },
  });

  return async (
    listId: string,
    lineIds: readonly string[],
    store: PurchaseStore,
  ): Promise<boolean> => {
    for (const ids of chunked(lineIds, LINES_PER_WRITE)) {
      const { status, refusedElement, refusedElements } = await correct.send(
        { input: { shoppingListId: listId, ids, storeId: store.id } },
        { store: storeRow(store) },
      );
      if (refusedElement && refusedElements) {
        // One line alone is the one the person is correcting.
        const nameAt = (at: number) =>
          lineIds.length > 1
            ? heldRow(SHOPPING_LIST_ITEM_TABLE, ids[at] ?? '')?.itemName
            : null;
        const why = refusedNames(refusedElements, nameAt);
        presentFailure({ ...refusedElement, body: why });
      }
      if (!stands(status) || refusedElement) return false;
    }
    Telemetry.trackEvent('purchase_store_corrected', {
      item_count: lineIds.length,
    });
    return true;
  };
}

/**
 * Taking lines off a list. They leave it at once; a refusal puts them back and
 * says why. Unlocked: the server ignores a line already gone, so a replay is
 * safe. Each resolves whether the removal stands. `refused` says what several
 * lines were taken off for; absent, the list was being cleared.
 */
export function useRemoveListLines({ refused }: { refused?: string } = {}) {
  const { t } = useTranslation('shoppingList');
  const removeOne = useLocalWrite(removeItemFromShoppingListWrite, {
    fallback: t('errors.deleteItemFailed'),
    removal: true,
  });
  const removeMany = useLocalWrite(bulkRemoveItemsFromShoppingListWrite, {
    fallback: refused ?? t('shoppingListScreens.failedToClear'),
  });

  /** How many the server kept; null once a removal is refused. */
  const removeIn = async (
    listId: string,
    lines: readonly { readonly id: string; readonly version?: number }[],
  ): Promise<number | null> => {
    let kept = 0;
    for (const page of chunked(lines, LINES_PER_WRITE)) {
      const versions = page.flatMap(({ id, version }) =>
        version === undefined ? [] : [{ id, version }],
      );
      const { status, refusedElements } = await removeMany.send(
        {
          input: {
            shoppingListId: listId,
            ids: page.map(({ id }) => id),
            ...(versions.length > 0 && { versions }),
          },
        },
        { listId },
      );
      if (!stands(status)) return null;
      kept += refusedElements?.size ?? 0;
    }
    return kept;
  };

  return {
    removeLine: async (listId: string, lineId: string) =>
      stands(
        (await removeOne.send({ input: { id: lineId } }, { listId })).status,
      ),
    /** The lines named, never a filter: a replay removes none added since. */
    removeLines: async (listId: string, lineIds: readonly string[]) =>
      (await removeIn(
        listId,
        lineIds.map(id => ({ id })),
      )) !== null,
    /**
     * Each line only as its version left it: one changed since comes back.
     * Resolves how many did, and null once the removal is refused.
     */
    removeUnchanged: (
      listId: string,
      lines: readonly { readonly id: string; readonly version: number }[],
    ) => removeIn(listId, lines),
  };
}

interface ListSet<TInput> {
  input: TInput;
  /** What the list's row shows meanwhile. */
  fields: Partial<ShoppingListRow>;
}

/**
 * Sends `write`, a change to the list's own fields, built from the list as the
 * device holds it at send: its input carries that row's version, the lock. A
 * list it does not hold fails unsent.
 */
export function useHeldListWrite<
  TData,
  TInput extends { id: string; version: number },
>(
  write: LocalWriteBinding<TData, { input: TInput }, EntityFieldsInputs>,
  settle: WriteSettle,
) {
  const local = useLocalWrite(write, settle);
  const send = async (
    listId: string,
    build: (list: ShoppingListRow) => ListSet<TInput>,
  ): Promise<Pick<Settled<TData>, 'status' | 'data'>> => {
    const list = heldRow(SHOPPING_LIST_TABLE, listId);
    if (!list) {
      await settleMutation(
        () => Promise.reject(new UnreadVersionError('ShoppingList')),
        { ...settle, document: write.document },
      );
      return { status: 'failed', data: undefined };
    }
    const { input, fields } = build(list);
    // The list as the device held it: a stale change is compared with it.
    return local.send(
      { input },
      {
        entity: { __typename: 'ShoppingList', id: listId },
        fields,
        baseline: { ...list },
      },
    );
  };
  return { send, sending: local.sending };
}

/** An update of the list's settings, stamped as edited now. */
function useListUpdate(settle: WriteSettle) {
  const { send } = useHeldListWrite(updateShoppingListWrite, settle);
  return async (
    listId: string,
    build: (
      list: ShoppingListRow,
    ) => ListSet<Omit<UpdateShoppingListInput, 'id' | 'version'>>,
  ): Promise<SettleStatus> => {
    const { status } = await send(listId, list => {
      const { input, fields } = build(list);
      return {
        input: { ...input, id: listId, version: list.version },
        fields: { ...fields, updatedAt: new Date().toISOString() },
      };
    });
    return status;
  };
}

/**
 * A list's settings. Each shows on the list at once and is sent at the version
 * the device holds as it sends. Each resolves whether the change stands, and
 * says nothing itself: its caller says it did not save.
 */
export function useEditList() {
  const { t } = useTranslation('shoppingList');
  const client = useApolloClient();
  const preferred = usePreferredCurrency();
  const send = useListUpdate({
    fallback: t('errors.saveSettingsFailed'),
    present: 'none',
  });

  return {
    /**
     * Its name, and its default flag turned off; turning it on is its own
     * write. A name left as it is goes unsent, so it stands against none given
     * elsewhere.
     */
    saveDetails: async (
      listId: string,
      { name, ...flag }: { name: string; isDefault?: boolean },
    ) => {
      const isRenamed = name !== heldRow(SHOPPING_LIST_TABLE, listId)?.name;
      const details = { ...(isRenamed && { name }), ...flag };
      if (Object.keys(details).length === 0) return true;
      return stands(
        await send(listId, () => ({ input: details, fields: details })),
      );
    },
    /** The API takes the other statuses, and reopening a completed list, as writes of their own. */
    setStatus: async (
      listId: string,
      status: Exclude<ListStatus, 'COMPLETED' | 'TEMPLATE'>,
    ) =>
      stands(
        await send(listId, () => ({ input: { status }, fields: { status } })),
      ),
    /** In the list's currency, else the account's; null clears it. */
    setBudget: async (listId: string, amount: number | null) =>
      stands(
        await send(listId, list => {
          const budgetAmount =
            amount === null
              ? null
              : currencyAmountInputOf({
                  amount,
                  currencyCode: resolveCurrency(list.currencyCode, preferred),
                });
          return {
            input: {
              planning: list.currencyCode
                ? { budgetAmount, currencyCode: list.currencyCode }
                : { budgetAmount },
            },
            fields: {
              budgetAmount: budgetAmount && {
                __typename: 'CurrencyAmount',
                ...budgetAmount,
              },
              // Its amounts stay in the currency its first was recorded in.
              ...(budgetAmount && { currencyCode: budgetAmount.currencyCode }),
            },
          };
        }),
      ),
    /** The trip's store, where a ticked line's price is recorded; null clears it. */
    pickStore: async (
      listId: string,
      store: { id: string; name: string } | null,
    ) => {
      const status = await send(listId, () => ({
        input: { planning: { targetStoreId: store?.id ?? null } },
        fields: {
          // The chain is the answer's to state.
          targetStore: store && {
            __typename: 'Store',
            id: store.id,
            name: store.name,
            chain: null,
          },
        },
      }));
      // The list's store prices every line's suggestion and the savings
      // against it; the feed reports only the list, so the lines are read
      // again in full.
      if (status === 'applied') {
        feedEngine.refresh(SyncScopeKind.ShoppingList, listId);
        void client.refetchQueries({ include: [ListSavingsDocument] });
      }
      return stands(status);
    },
    setPriceTracking: async (listId: string, on: boolean) =>
      stands(
        await send(listId, () => ({
          input: { settings: { isPriceTrackingEnabled: on } },
          fields: { isPriceTrackingEnabled: on },
        })),
      ),
  };
}
