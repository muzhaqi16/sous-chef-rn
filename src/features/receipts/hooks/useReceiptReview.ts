import { useRef, useState } from 'react';
import { useApolloClient, useFragment } from '@apollo/client/react';
import { useTranslation, type TranslationKey } from '#i18n';
import { useToday } from '#hooks/app/useToday';
import { errorService } from '#services/errorService';
import { isVersionConflictCode } from '#apollo/utils/versionConflict';
import { toastService } from '#services/toastService';
import { useCurrentPantry } from '#features/pantry/hooks/useCurrentPantry';
import { usePantryIntake } from '#features/pantry/hooks/usePantryIntake';
import { useResolveUnit } from '#features/catalog/hooks/useResolveUnit';
import { useOpenListLinesFor } from '#features/shoppingList/hooks/useOpenListLinesFor';
import { useShoppingListsLite } from '#features/shoppingList/hooks/useShoppingListsLite';
import { useActiveShoppingListId } from '#features/shoppingList/hooks/useActiveShoppingListId';
import {
  useReceiptDraft,
  useReceiptDraftActions,
  isReceiptSaved,
  savedCheckIn,
  type ReceiptLineChoice,
} from '../store/receiptDraftStore';
import {
  orderDiscountOf,
  receiptReviewLines,
  seedChoice,
  type ReceiptReviewLine,
} from '../utils/receiptReviewLines';
import {
  checkInLineToSend,
  type CheckInLineNeed,
  type CheckInLineToSend,
} from '../offline/checkInLine';
import {
  receiptLineAmount,
  type ListLineAmount,
} from '../utils/receiptLineAmount';
import {
  formatQuantityDisplay,
  type ShownUnit,
  type UnitLabelSource,
} from '#utils/formatQuantity';
import { type UnitIndex, useUnitIndex } from '#entities/unit/unitData';
import { forgetReceipt } from '../offline/forgetReceipt';
import {
  linkReceiptLines,
  listLineFor,
  type ListMatchKey,
} from '../utils/linkReceiptLines';
import {
  useReceiptCheckIn,
  type ReceiptCheckInOutcome,
} from './useReceiptCheckIn';
import { useReceiptMatches } from './useReceiptMatches';
import type {
  PrintedStoreChoice,
  ReceiptCandidate,
} from '../domain/receiptMatch';
import type { ReceiptCheckInLineInput } from '#graphql/generated/schemaTypes';
import { UseReceiptReview_StoreFragmentDoc } from './useReceiptReview.generated';
import { useHeldStores } from './useHeldStores';
import { unlocatedStoreNamed } from '../utils/unlocatedStoreNamed';
import { merchantInputOf } from '../utils/merchantInput';
import { storeOfferOf } from '../utils/storeOfferOf';
import { purchaseMomentOf } from '../utils/receiptDate';
import { useCreateStore } from '#features/catalog/hooks/useCreateStore';
import { useCreateStoreFromPlace } from '#features/catalog/hooks/useCreateStoreFromPlace';
import { useUsualStores } from '#features/catalog/hooks/useUsualStores';
import { useUsualStoreWrites } from '#features/catalog/hooks/useUsualStoreWrites';
import {
  newUsualStoreOf,
  type NewUsualStore,
} from '#features/receipts/offline/localWrites';
import { useUser } from '#store/useAppStore';
import { useStoreOwner } from '#entities/store/storeData';
import { flexibleQuantityValue } from '#domain/stockAmount';
import {
  storeChoiceKey,
  storeChoiceName,
  type StoreChoice,
} from '#domain/stores';
import { toDateKey } from '#domain/dateKey';
import { boughtQuantity } from '#entities/shoppingList/domain/listLine';
import type { ReceiptLineFact } from '#features/receipts/domain/lineFact';
import { firstNonBlank } from '#domain/firstNonBlank';
import { useReceiptCurrency } from './useReceiptCurrency';
import { useListCurrency } from '#features/shoppingList/hooks/useListCurrency';
import { resolveCurrency } from '#domain/money';
import { usePreferredCurrency } from '#hooks/settings/useMoney';

// The chain and its store number print above the items (`ALDI` / `Store #027`).
const HEADER_LINES = 6;
/** The most of them the API takes (`merchantHeader`). */
const MAX_HEADER_LENGTH = 500;

/**
 * What a picked purchase can be refused on, as the API names the input field:
 * a fact it holds otherwise, or the purchase itself.
 */
type DiffersOn = Extract<
  keyof ReceiptCheckInLineInput,
  'stockAmount' | 'totalPrice' | 'discount' | 'item' | 'existingPurchase'
>;

const PURCHASE_DIFFERS: Record<DiffersOn, TranslationKey<'receipts'>> = {
  stockAmount: 'receipts.review.purchaseDiffersAmount',
  totalPrice: 'receipts.review.purchaseDiffersPaid',
  discount: 'receipts.review.purchaseDiffersDiscount',
  item: 'receipts.review.purchaseDiffersItem',
  existingPurchase: 'receipts.review.purchaseNotUsable',
};

/** The line fact each refusable input field is, as the API names the field. */
const LINE_FACTS: Record<
  Extract<
    keyof ReceiptCheckInLineInput,
    'stockAmount' | 'totalPrice' | 'discount' | 'item'
  >,
  ReceiptLineFact
> = {
  stockAmount: 'quantity',
  totalPrice: 'price',
  discount: 'price',
  item: 'item',
};

const namesLineFact = (
  field: string | undefined,
): field is keyof typeof LINE_FACTS =>
  field !== undefined && Object.hasOwn(LINE_FACTS, field);

const differsOn = (field: string | undefined): field is DiffersOn =>
  field !== undefined && Object.hasOwn(PURCHASE_DIFFERS, field);

const purchaseDiffers = (
  field: string | undefined,
): TranslationKey<'receipts'> | null =>
  differsOn(field) ? PURCHASE_DIFFERS[field] : null;

const NEED_COPY: Record<
  Exclude<CheckInLineNeed, 'amount' | 'sizeUnit'>,
  TranslationKey<'receipts'>
> = {
  item: 'errors.itemNameRequired',
  unit: 'receipts.review.needsUnit',
  quantity: 'errors.invalidQuantity',
  price: 'receipts.review.totalNeeded',
  purchase: 'receipts.review.purchaseChanged',
};

/** An amount the review shows in its list line's unit. */
interface ListAmount {
  quantity: number;
  unitId: string;
  /** The unit as the line sheet's unit field shows it. */
  unitText: string;
  unit: ShownUnit;
}

/** A choice with its typed units, the amount's and its package size's, as ids. */
async function withUnitIds(
  choice: ReceiptLineChoice,
  resolveUnitId: (id: string | null, text: string) => Promise<string | null>,
): Promise<ReceiptLineChoice> {
  const unitId = await resolveUnitId(choice.unitId, choice.unitText);
  const { packageSize } = choice;
  if (!packageSize) return { ...choice, unitId };
  const sizeUnitId = await resolveUnitId(
    packageSize.unitId,
    packageSize.unitText,
  );
  return {
    ...choice,
    unitId,
    packageSize: { ...packageSize, unitId: sizeUnitId },
  };
}

/** What a linked list line says was bought, in its own unit; null with no unit. */
const askedBy = (
  listLine:
    | (Omit<ListLineAmount, 'unit'> & {
        unit:
          | (ListLineAmount['unit'] & { symbol: string } & UnitLabelSource)
          | null;
      })
    | undefined,
  units: UnitIndex,
): ListAmount | null =>
  listLine?.unit
    ? {
        quantity: boughtQuantity(
          listLine.purchaseInfo.purchasedQuantity,
          listLine.quantity,
        ),
        unitId: listLine.unit.id,
        unitText: listLine.unit.symbol,
        unit: {
          ...listLine.unit,
          isDisplayedAsFraction: units.get(listLine.unit.id)
            ?.isDisplayedAsFraction,
        },
      }
    : null;

/**
 * What adding does with a line: `add` it, retry it once `failed`; or nothing:
 * `added` already, `queued` until the server takes it, `pending` the API's
 * match, `unmatched` until the user picks one, or `skipped` by the user.
 */
export type ReceiptRowStatus =
  | 'add'
  | 'failed'
  | 'added'
  | 'queued'
  | 'pending'
  | 'unmatched'
  | 'skipped';

export interface ReceiptReviewRow extends ReceiptReviewLine {
  status: ReceiptRowStatus;
  choice?: ReceiptLineChoice;
  /** Items the API proposes for the line, best first. */
  candidates: ReceiptCandidate[];
  /** The API's unsure best match on a line with no product: named, never added. */
  suggestion?: ReceiptCandidate;
  /** Why the last attempt to add it failed. */
  failure?: string;
  /** The fact the API refused it on, which the line sheet shows the failure under. */
  failedOn?: ReceiptLineFact;
  /** Adding it ticks a shopping-list line off rather than adding it again. */
  onList: boolean;
  /** The amount its list line supplied for a bare count, shown so it can be corrected. */
  fromList?: ListAmount;
  /** What its list line asked for, which the question about its amount starts from. */
  asked?: ListAmount;
}

/** A store new to the household, which the receipt's check-in adds to it. */
export interface LearnedStore {
  name: string;
  /** Takes it back out, in order behind the check-in that adds it. */
  undo: () => Promise<boolean>;
}

/** The sent lines a check-in put in the pantry; queued, it is keeping them. */
const stockedBy = (
  outcome: ReceiptCheckInOutcome,
  sent: readonly CheckInLineToSend[],
): number => {
  if (outcome.status === 'refused') return 0;
  const added = outcome.status === 'recorded' ? new Set(outcome.added) : null;
  return sent.filter(
    ({ index, stocked }) => stocked && (added === null || added.has(index)),
  ).length;
};

/**
 * The saved receipt's item lines, each with what the user chose it to be (else
 * the item the API is sure of) and the open line of the active shopping list
 * it matches, and the step that adds the chosen ones to the current pantry.
 */
export function useReceiptReview() {
  const { t } = useTranslation('receipts');
  const draft = useReceiptDraft();
  const receiptCurrency = useReceiptCurrency();
  const preferredCurrency = usePreferredCurrency();
  const {
    chooseLine,
    setPurchasedOn,
    chooseStore,
    ensureCheckInIds,
    closeReceipt,
  } = useReceiptDraftActions();
  const today = useToday();
  const client = useApolloClient();
  // The product being picked in a line's sheet, asked about before it is saved.
  const [pickingItemId, setPickingItemId] = useState<string | null>(null);
  // The list the user works in, checked against the lists they still have.
  const {
    lists,
    loading: listsLoading,
    state: listsState,
    refetch: refetchLists,
  } = useShoppingListsLite();
  const listId = useActiveShoppingListId(lists);
  // The receipt's own currency, else the list's, else the account's: every
  // amount the check-in sends states it.
  const listCurrency = useListCurrency(listId);
  const currency = resolveCurrency(
    receiptCurrency ?? listCurrency,
    preferredCurrency,
  );
  const { pantry, currentHome } = useCurrentPantry();
  // The household's stores, to tell a receipt's new store from a known one.
  const homeId = currentHome?.id ?? null;
  const { stores: usualStores } = useUsualStores(homeId, {
    skip: !currentHome,
  });
  const user = useUser();
  const storeOwner = useStoreOwner(homeId);
  const usualStoreWrites = useUsualStoreWrites(homeId);
  const pantryId = pantry?.id;
  const { heldUnitOf } = usePantryIntake(pantryId);
  const { resolveUnitId } = useResolveUnit();
  const units = useUnitIndex();
  const { checkIn } = useReceiptCheckIn(listId);
  // What the lines held back at the last Add still lack, by line index.
  const [needs, setNeeds] = useState<Partial<Record<number, CheckInLineNeed>>>(
    {},
  );
  const [preparing, setPreparing] = useState(false);

  const lines = draft?.parsed ? receiptReviewLines(draft.parsed) : [];
  const [firstPage = ''] = draft?.pages ?? [];
  // A receipt sent as photos keeps no pages: the merchant the server read stands in.
  const merchantHeader = (
    firstPage.split('\n').slice(0, HEADER_LINES).join('\n') ||
    draft?.parsed?.merchant
  )?.slice(0, MAX_HEADER_LENGTH);
  const {
    matchFor,
    matchState,
    retryMatching,
    resolvedStore,
    proposedStore,
    completableStore,
    storeChoices,
  } = useReceiptMatches(
    lines.map(line => ({
      index: line.index,
      text: line.printed,
      name: line.name,
      code: line.code,
    })),
    merchantHeader,
    draft?.parsedBy,
    draft?.store?.id,
    draft?.printedStore,
  );
  const chosen = lines.map(line => {
    const explicit = draft?.choices?.[line.index];
    const match = matchFor(line.index);
    // Only a match the API is sure of is the line's product: an unsure one is
    // suggested, so a wrong guess never reaches the pantry unchecked.
    const proposed = match?.preselect;
    const proposal =
      explicit === undefined && proposed
        ? {
            ...seedChoice(line),
            itemId: proposed.itemId,
            itemName: proposed.itemName,
          }
        : undefined;
    return {
      line,
      match,
      // Null is the user leaving the line out, proposal or not.
      choice: explicit === undefined ? proposal : explicit ?? undefined,
      skipped: explicit === null,
    };
  });
  // A list line links by its catalog item: the lines naming an item a receipt
  // line is, a line ticked in the shop included, so its stock lands once.
  const {
    lines: openLines,
    loading: openLinesLoading,
    incomplete: listIncomplete,
    state: openLinesState,
    retry: retryOpenLines,
  } = useOpenListLinesFor(
    listId,
    chosen
      .flatMap(({ choice }) => choice?.itemId ?? [])
      .concat(pickingItemId ?? []),
    { unstocked: true },
  );
  const { createStore } = useCreateStore();
  // What the user picked, else the store the receipt's header names.
  const store =
    draft?.store ??
    (resolvedStore ? { id: resolvedStore.id, name: resolvedStore.name } : null);
  // Read live by id: a store the user picks was read with its address.
  const placed = useFragment({
    fragment: UseReceiptReview_StoreFragmentDoc,
    fragmentName: 'useReceiptReview_store',
    from: store ? { __typename: 'Store', id: store.id } : null,
  });
  // What the check-in locates an unlocated store from: the server's reading,
  // else the merchant the phone read, which the API takes as read.
  const receiptParseId =
    draft?.parsedBy === 'server' ? draft.parseId : undefined;
  const phoneMerchant = receiptParseId
    ? null
    : merchantInputOf(draft?.printedStore);
  const locates =
    !!receiptParseId ||
    !!firstNonBlank(phoneMerchant?.address, phoneMerchant?.storeNumber);
  // A store the device holds reads from its row; one a search found, from its answer.
  const heldStores = useHeldStores(listId);
  const heldPick = store
    ? heldStores.find(held => held.id === store.id) ?? null
    : null;
  const picked = heldPick ?? (placed.complete ? placed.data : null);
  // A pick with no place of its own is placed where the receipt says on check-in.
  const takesReceiptPlace =
    !!picked && locates && !firstNonBlank(picked.address, picked.storeNumber);
  const pickedPlace = takesReceiptPlace ? draft?.printedStore ?? null : picked;
  const located = store ? pickedPlace : proposedStore;
  // Offered, never placed.
  const storeOffer = storeOfferOf({ locates, store }, matchState, {
    api: completableStore
      ? { id: completableStore.id, name: completableStore.name }
      : null,
    device: unlocatedStoreNamed(
      [
        draft?.parsed?.merchant,
        draft?.printedStore?.name,
        proposedStore?.name,
        proposedStore?.chain?.name,
      ],
      heldStores,
    ),
  });
  // Judged where it was read, by the rule its lines follow: the server's, or
  // the same rules on the phone, which know a discount never taken off.
  const totalsGap = draft?.totalsGap ?? null;
  // A receipt that printed no readable day was bought the day it was scanned.
  const purchasedOn =
    draft?.purchasedOn ??
    (draft ? toDateKey(new Date(draft.scannedAt)) : today);

  const added = new Set(draft?.added);
  const unconfirmed = new Set(draft?.unconfirmed);
  const pending = chosen.flatMap(({ line, choice }) =>
    choice && !added.has(line.index)
      ? [{ index: line.index, printed: line.printed, choice }]
      : [],
  );
  const links = linkReceiptLines(pending, openLines);

  const statusOf = (
    { line, choice, skipped }: (typeof chosen)[number],
    failure: string | undefined,
  ): ReceiptRowStatus => {
    if (added.has(line.index)) {
      // Sent while offline: on the device, not yet taken by the server.
      return unconfirmed.has(line.index) && draft?.checkIn?.state === 'queued'
        ? 'queued'
        : 'added';
    }
    if (choice) return failure ? 'failed' : 'add';
    if (skipped) return 'skipped';
    if (matchState !== 'done') return 'pending';
    return 'unmatched';
  };

  // Why a line did not land: what it still lacks, else the API's refusal,
  // told from its code.
  const failureOf = (index: number): string | undefined => {
    const need = needs[index];
    if (need === 'amount') {
      // Asked against its list line; once unlinked, its count stands alone.
      const asked = askedBy(links.get(index), units);
      if (asked) {
        return t('receipts.review.needsAmount', {
          amount: formatQuantityDisplay(asked.quantity, asked.unit),
        });
      }
    } else if (need) {
      return need === 'sizeUnit'
        ? t('packageSize.unitRequired')
        : t(NEED_COPY[need]);
    }
    const code = draft?.failed?.[index];
    if (code === undefined) return undefined;
    // A line filling an earlier purchase is refused on what that purchase holds.
    if (draft?.choices?.[index]?.existingPurchase) {
      if (isVersionConflictCode(code)) {
        return t('receipts.review.purchaseChanged');
      }
      const differs = purchaseDiffers(draft.failedOn?.[index]);
      if (differs) return t(differs);
    }
    return code
      ? errorService.messageForCode(code, t, t('errors.addItemFailedRetry'))
      : t('errors.addItemFailedRetry');
  };

  const rows: ReceiptReviewRow[] = chosen.map(entry => {
    const { line, match, choice } = entry;
    const failure = failureOf(line.index);
    const refusedField = draft?.failedOn?.[line.index];
    const failedOn = namesLineFact(refusedField)
      ? LINE_FACTS[refusedField]
      : undefined;
    const listLine = links.get(line.index);
    const asked = askedBy(listLine, units);
    const bought = choice && asked ? receiptLineAmount(choice, listLine) : null;
    // A line filling an earlier purchase takes that purchase's amount.
    const measured =
      bought &&
      'amount' in bought &&
      bought.fromList &&
      !choice?.existingPurchase
        ? bought.amount.measured
        : undefined;
    const fromListQuantity = measured
      ? flexibleQuantityValue(measured.quantity)
      : null;
    return {
      ...line,
      status: statusOf(entry, failure),
      ...(choice ? { choice } : {}),
      candidates: match?.candidates ?? [],
      ...(match?.guess && !choice ? { suggestion: match.guess } : {}),
      failure,
      ...(failure && failedOn ? { failedOn } : {}),
      onList: !!listLine,
      ...(asked && fromListQuantity !== null
        ? { fromList: { ...asked, quantity: fromListQuantity } }
        : {}),
      ...(asked && bought && 'needs' in bought && bought.needs === 'amount'
        ? { asked }
        : {}),
    };
  });

  // Every other row keeps its link, so a line never shows one already taken.
  const listItemNameFor = (index: number, key: ListMatchKey) => {
    const held = new Set(
      [...links].flatMap(([other, line]) => (other === index ? [] : [line])),
    );
    const open = openLines.filter(line => !held.has(line));
    return listLineFor(key, open)?.itemName ?? undefined;
  };

  // The shop the receipt names but nobody has added: added now, on confirm,
  // and kept as the pick so a retry reuses it. A queued create's id names the
  // store at once, and the shop it merges into when it is already on file.
  const addProposedStore = async () => {
    if (!proposedStore) return undefined;
    const { name, address, storeNumber, chain } = proposedStore;
    const created = await createStore({
      name,
      ...(address ? { address } : {}),
      // A store number means something only within its chain.
      ...(chain
        ? { chainId: chain.id, ...(storeNumber ? { storeNumber } : {}) }
        : {}),
    });
    if (created) chooseStore(created);
    return created?.id;
  };

  const { createStoreFromPlace } = useCreateStoreFromPlace();
  // Picks answer in any order, so only the last place picked becomes the store.
  const lastStoreChoice = useRef<string | null>(null);
  // The place picked among those the printed address could be, made a store
  // once for every household, or completing the receipt's store of that
  // number; it needs the search, so not offline.
  const chooseStoreChoice = async ({
    placeId,
    chainId,
    storeNumber,
  }: PrintedStoreChoice) => {
    lastStoreChoice.current = placeId;
    const created = await createStoreFromPlace(
      placeId,
      chainId ? { chainId, storeNumber } : undefined,
    );
    if (lastStoreChoice.current !== placeId) return;
    if (created.status === 'made') chooseStore(created.store);
    else toastService.error(t('receipts.review.storeChoiceFailed'));
  };

  /**
   * The receipt's store when it is new to the household, as the check-in adds
   * it on the server. Nothing is new while the household's stores were never
   * read: an Undo must not remove a store the household already had.
   */
  const newStoreOf = (id: string, usedAt: string): NewUsualStore | null => {
    const name = store?.name ?? proposedStore?.name;
    if (!usualStores || !name || !storeOwner) return null;
    const choice: StoreChoice = { store: { id, name } };
    const key = storeChoiceKey(choice);
    if (usualStores.some(row => row.key === key)) return null;
    return newUsualStoreOf(
      {
        id,
        name,
        address: firstNonBlank(proposedStore?.address) ?? null,
        storeNumber: proposedStore?.storeNumber ?? null,
        chain: proposedStore?.chain ?? null,
      },
      storeOwner,
      user?.id ?? null,
      usedAt,
    );
  };

  // Refused whole, the check-in recorded nothing: the store never joined.
  const learnedFrom = (outcome: ReceiptCheckInOutcome): LearnedStore | null => {
    if (outcome.status === 'refused' || !outcome.newStore) return null;
    const choice = outcome.newStore;
    return {
      name: storeChoiceName(choice, t),
      undo: () => usualStoreWrites.remove(choice),
    };
  };

  /**
   * Records the chosen lines in one check-in, without waiting on the API: every
   * line shows in the pantry before this returns. A line that still lacks its
   * product, unit or price stays, saying which. `recorded` is how many of the
   * sent lines stock nothing; `learned` is the receipt's store, once known,
   * when it is new to the household; `stocked` is how many sent lines the
   * check-in kept in the pantry, once it answers.
   */
  const addChosen = async (): Promise<{
    sent: number;
    recorded: number;
    held: number;
    learned: Promise<LearnedStore | null>;
    stocked: Promise<number>;
  }> => {
    const none = Promise.resolve(null);
    const noStock = Promise.resolve(0);
    const nothingSent = {
      sent: 0,
      recorded: 0,
      held: pending.length,
      learned: none,
      stocked: noStock,
    };
    if (!pantryId) return nothingSent;
    setPreparing(true);
    // A typed unit goes as the unit it names, from the device's units first.
    const resolved = await Promise.all(
      pending.map(async entry => ({
        ...entry,
        choice: await withUnitIds(entry.choice, resolveUnitId),
      })),
    );
    setPreparing(false);
    ensureCheckInIds(resolved.map(entry => entry.index));
    const minted = savedCheckIn();
    if (!minted) return nothingSent;

    const toSend: CheckInLineToSend[] = [];
    const lacking: Partial<Record<number, CheckInLineNeed>> = {};
    for (const entry of resolved) {
      const ids = minted.lines[entry.index];
      const line = lines.find(candidate => candidate.index === entry.index);
      if (!ids || !line) continue;
      const listLine = links.get(entry.index);
      const itemId = entry.choice.itemId ?? listLine?.item?.id;
      const match = matchFor(entry.index);
      const built = checkInLineToSend({
        line,
        choice: entry.choice,
        ids,
        listLine,
        heldUnit: itemId ? heldUnitOf(itemId) : null,
        currencyCode: currency,
        proposed: match?.preselect
          ? { ...match.preselect, preselected: true }
          : match?.guess && { ...match.guess, preselected: false },
      });
      if ('needs' in built) lacking[entry.index] = built.needs;
      else toSend.push(built.line);
    }
    setNeeds(lacking);

    const orderDiscount = draft?.parsed ? orderDiscountOf(draft.parsed) : 0;
    let learned: Promise<LearnedStore | null> = none;
    let stocked = noStock;
    if (toSend.length > 0) {
      // Online, the check-in waits for the store's create; its lines don't.
      const checkedIn = checkIn(
        {
          checkInIds: minted.ids,
          pantryId,
          purchasedOn,
          purchasedAt: purchaseMomentOf(purchasedOn, draft?.purchaseTime),
          storeId: store?.id ?? addProposedStore(),
          newStoreOf,
          ...(listId && links.size > 0 ? { shoppingListId: listId } : {}),
          ...(receiptParseId ? { receiptParseId } : {}),
          ...(phoneMerchant ? { merchant: phoneMerchant } : {}),
          ...(!store && merchantHeader ? { merchantHeader } : {}),
          ...(orderDiscount
            ? {
                orderDiscount: {
                  amount: orderDiscount,
                  currencyCode: currency,
                },
              }
            : {}),
        },
        toSend,
      );
      learned = checkedIn.then(learnedFrom, (error: unknown) => {
        errorService.reportError(error, { operation: 'Check in a receipt' });
        return null;
      });
      stocked = checkedIn.then(
        outcome => stockedBy(outcome, toSend),
        () => 0,
      );
    }
    return {
      sent: toSend.length,
      recorded: toSend.filter(sent => !sent.stocked).length,
      held: Object.keys(lacking).length,
      learned,
      stocked,
    };
  };

  return {
    rows,
    /** The products still to add whose food goes into the pantry as new stock. */
    toStockItemIds: pending.flatMap(({ index, choice }) => {
      if (choice.notStocked || choice.existingPurchase) return [];
      return choice.itemId ?? links.get(index)?.item?.id ?? [];
    }),
    merchant: draft?.parsed?.merchant ?? null,
    /** The receipt's store: the user's pick, else the one its header names. */
    store,
    /** The shop the receipt names that is not on file; added on confirm. */
    proposedStoreName: proposedStore?.name ?? null,
    /** Where the store, or the proposed one, is: which branch of a chain. */
    storeLocation: located
      ? {
          address: firstNonBlank(located.address) ?? null,
          storeNumber: located.storeNumber ?? null,
        }
      : null,
    /**
     * A store on file with no address that this receipt's address would
     * complete, offered before adding a new one; picked with `chooseStore`.
     */
    storeOffer,
    /**
     * The places the printed address could be, when the search could not
     * settle on one; picked with `chooseStoreChoice`. Unpicked, the receipt's
     * own name and address are added.
     */
    storeChoices,
    chooseStoreChoice,
    /** Neither the receipt nor the API names the shop, so the user is asked for it. */
    storeUnrecognized: !resolvedStore && !draft?.parsed?.merchant,
    /** The day of the shop, YYYY-MM-DD; the scan's day when none was read. */
    purchasedOn,
    /** No day was read from the receipt and the user set none: it is the scan's. */
    dayIsScanDay: !draft?.purchasedOn,
    setPurchasedOn,
    chooseStore,
    /** The read lines disagree with the receipt's own total: one may be missing. */
    totalsGap,
    /** Whether the API has matched the lines, is matching them, or could not be asked. */
    matchState,
    retryMatching,
    pantryName: pantry?.name ?? null,
    pendingCount: pending.length,
    /** How many of the pending lines record a purchase and stock nothing. */
    recordedCount: pending.filter(({ choice }) => choice.notStocked).length,
    /** Resolving the lines' units before they are sent. */
    applying: preparing,
    /** Later list pages are still loading: adding now could miss a list line. */
    listLoading: openLinesLoading || (listsLoading && lists.length === 0),
    /** The list is longer than the review can see, so a line may miss its list line. */
    listIncomplete,
    /** A failure here leaves a line on the list reading as not on it. */
    listState:
      listsState === 'error' || listsState === 'offline'
        ? listsState
        : openLinesState,
    retryList: () => {
      void refetchLists();
      retryOpenLines();
    },
    chooseLine,
    /** The list line a line would tick off with this product and unit, as they are picked. */
    listItemNameFor,
    /** Names the product a line's sheet has picked, or null once it closes. */
    pickItem: setPickingItemId,
    addChosen,
    /**
     * The review is done. A receipt still landing, or with a refused line to
     * retry, stays saved; one that went keeps no lookups behind it.
     */
    finish: () => {
      const parseId = draft?.parseId ?? draft?.serverParse?.id;
      closeReceipt();
      if (!isReceiptSaved()) {
        forgetReceipt(client.cache, parseId);
      }
    },
  };
}

export type ReceiptReview = ReturnType<typeof useReceiptReview>;
