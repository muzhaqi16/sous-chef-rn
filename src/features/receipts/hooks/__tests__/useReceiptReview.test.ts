'use no memo';

import { createElement, Fragment, useEffect } from 'react';
import { act } from '@testing-library/react-native';
import {
  CreateOutcome,
  ErrorCode,
  NetWeightKind,
  ReceiptMatchConfidence,
  ReceiptMatchMethod,
  ReceiptParser,
} from '#graphql/generated/schemaTypes';
import { toDateKey } from '#domain/dateKey';
import { translateIn } from '#i18n';
import { toastService } from '#services/toastService';
import { useStore } from '#store';
import { usePantryItemsIn } from '#entities/pantryItem/pantryItemData';
import { useListedLine } from '#entities/shoppingList/shoppingListData';
import { useHeldUsualStores } from '#entities/store/storeData';
import { useStoreSearch } from '#features/catalog/hooks/useStoreSearch';
import { CreateStoreDocument } from '#features/catalog/hooks/useCreateStore.generated';
import { CreateStoreFromPlaceDocument } from '#features/catalog/hooks/useCreateStoreFromPlace.generated';
import { RemoveUsualStoreDocument } from '#features/catalog/hooks/useUsualStoreWrites.generated';
import { GetUnitBySymbolDocument } from '#operations/item/unit.generated';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { anAccount } from '#/test-utils/builders/account';
import { theReference } from '#/test-utils/builders/reference';
import { aHome } from '#/test-utils/builders/home';
import { namesConnection } from '#/test-utils/builders/itemNames';
import {
  aPantry,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import {
  aReceipt,
  checkInAnswer,
  pickedPurchase,
  sentLinesOf,
  type SentCheckInLine,
} from '#/test-utils/builders/receipt';
import {
  EdgeServer,
  renderHookOnDevice,
  renderOnDevice,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice, type Seed } from '#/test-utils/builders/seed';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
} from '#/test-utils/builders/shoppingList';
import { aStore, aUsualStore } from '#/test-utils/builders/store';
import { inLanguage } from '#/test-utils/inLanguage';
import {
  useReceiptDraft,
  useReceiptDraftStore,
  type ReceiptDraft,
  type ReceiptLineChoice,
} from '../../store/receiptDraftStore';
import {
  lineChoice,
  parsedReceipt,
} from '../../__tests__/helpers/receiptFixtures';
import { useReceiptReview } from '../useReceiptReview';
import { ReceiptResolutionDocument } from '../useReceiptMatches.generated';
import { CreateReceiptCheckInDocument } from '../useReceiptCheckIn.generated';

const t = translateIn('receipts');

type Review = ReturnType<typeof useReceiptReview>;
type Added = Awaited<ReturnType<Review['addChosen']>>;
type PrintedLine = Parameters<typeof parsedReceipt>[0][number];

const PANTRY = 'p1';
const MILK = lineChoice({ price: 2.79 });
const BANANAS = lineChoice({
  itemId: null,
  itemName: 'Bananas',
  quantity: 2.14,
  unitText: 'lb',
  price: 1.26,
});
const PICKED_BANANAS = { ...BANANAS, itemId: 'cat-bananas' };
const KROGER_87 = { id: 'store-99', name: 'Kroger #87' };
const CO_OP = { name: 'East End Food Co-Op', address: '7516 Meade Street' };
const SCANNED_AT = '2026-09-30T10:00:00.000Z';
const OFFLINE = new Error('Network request failed');

const KROGER_LINES: PrintedLine[] = [
  { rawText: 'KROGER', kind: 'other' },
  {
    rawText: 'KRO WHL MILK 3.29',
    kind: 'item',
    product: 'KRO WHL MILK',
    lineTotal: 3.29,
  },
  {
    rawText: 'SC KROGER SAVINGS 0.50-',
    kind: 'discount',
    lineTotal: -0.5,
    appliesToIndex: 1,
  },
  {
    rawText: 'BANANAS',
    kind: 'item',
    product: 'BANANAS',
    quantity: 2.14,
    unit: 'lb',
    lineTotal: 1.26,
  },
  { rawText: 'BALANCE 4.05', kind: 'total', lineTotal: 4.05 },
];
const krogerWith = (at: number, line: PrintedLine) => [
  ...KROGER_LINES.slice(0, at),
  line,
  ...KROGER_LINES.slice(at),
];

/** The Kroger receipt, scanned and read, as the device keeps it for review. */
const kroger = (
  draft: Partial<ReceiptDraft> = {},
  lines: PrintedLine[] = KROGER_LINES,
) =>
  aReceipt({
    pages: ['KROGER'],
    scannedAt: SCANNED_AT,
    purchasedOn: '2026-09-28',
    parsed: parsedReceipt(lines, 'KROGER'),
    ...draft,
  });
const unnamedKroger = () => kroger({ parsed: parsedReceipt(KROGER_LINES) });

/** An amount the check-in states, in the account's currency. */
/** `amount` US dollars as a check-in sends it, a decimal string. */
const usd = (amount: number) => ({
  amount: String(amount),
  currencyCode: 'USD',
});
const sentInput = (variables: Record<string, unknown>) =>
  variables.input as Record<string, unknown>;

// The API is sure of the milk by its code and only guesses at the bananas.
const RESOLVED = {
  receiptResolution: {
    store: { id: 'store-27', name: 'Kroger #412' },
    lines: [
      {
        clientId: '1',
        matchConfidence: ReceiptMatchConfidence.High,
        best: {
          method: ReceiptMatchMethod.Code,
          item: { id: 'cat-milk', name: 'Whole milk' },
        },
        candidates: [{ item: { id: 'cat-milk', name: 'Whole milk' } }],
      },
      {
        clientId: '3',
        matchConfidence: ReceiptMatchConfidence.Low,
        best: {
          method: ReceiptMatchMethod.Search,
          item: { id: 'cat-bananas', name: 'Bananas' },
        },
        candidates: [
          { item: { id: 'cat-bananas', name: 'Bananas' } },
          {
            item: {
              id: 'cat-plantains',
              name: 'Plantains',
              displayNamesConnection: namesConnection({ es: 'Plátanos macho' }),
            },
          },
        ],
      },
    ],
  },
} satisfies AnswerOf<typeof ReceiptResolutionDocument>;

// The API places no store, proposing the receipt's shop to add on confirm
// and the household's unlocated store a check-in would locate.
const proposing = (
  { name, address = null }: { name: string; address?: string | null },
  completableStore: { id: string; name: string } | null = null,
): AnswerOf<typeof ReceiptResolutionDocument> => ({
  receiptResolution: {
    ...RESOLVED.receiptResolution,
    store: null,
    proposedStore: { name, address, storeNumber: null, chain: null },
    completableStore,
  },
});

/**
 * The API: it records every line a check-in sends and knows no unit by a
 * symbol the device does not hold; anything else waits for what a test says.
 */
const anApi = () =>
  new EdgeServer()
    .answersFrom(CreateReceiptCheckInDocument, checkInAnswer())
    .answers(GetUnitBySymbolDocument, { unitBySymbol: null });

const refusing = (refuses: (line: SentCheckInLine) => boolean) =>
  anApi().answersFrom(CreateReceiptCheckInDocument, checkInAnswer({ refuses }));

// Adds the store a confirm creates, under the id the device minted.
const creatingStore = (
  api: EdgeServer,
  store: { name: string; address?: string },
) =>
  api.answersFrom(CreateStoreDocument, variables => ({
    createStore: {
      __typename: 'CreateStorePayload',
      outcome: CreateOutcome.Created,
      store: { id: String(sentInput(variables).id), ...store },
    },
  }));

/** The kitchen of home-1, holding `held`, as the account's open pantry. */
const kitchen = (
  held: readonly PantryItemSeed[] = [],
  storesRead = true,
): Seed[] => [
  aHome({ id: 'home-1', pantries: [PANTRY], storesRead }),
  aPantry({
    id: PANTRY,
    name: 'Kitchen',
    homeId: 'home-1',
    items: held,
    selected: true,
  }),
];

const HOUSEHOLD = { ownerHomeId: 'home-1', ownerUserId: null };
const SHOPPER = { ownerHomeId: null, ownerUserId: 'user-1' };
const NO_STACKS: never[] = [];

interface Options {
  api?: EdgeServer;
  receipt?: Seed;
  /** What the pantry holds before the receipt is added. */
  held?: readonly PantryItemSeed[];
  /** Whether the home and its pantry are known when the review opens. */
  pantryKnown?: boolean;
  /** Whether the household's stores have been read; else only its rows are held. */
  storesRead?: boolean;
  /** Anything else the device holds: a list, the household's stores. */
  seed?: readonly Seed[];
  /** Waits for the matcher's first answer, or its refusal. */
  matched?: boolean;
}

/**
 * The review on a device signed in as user-1, its kitchen open, with what the
 * device shows beside it: the kitchen's stacks, the milk's list line, the
 * household's usual stores and a store search.
 */
async function setup({
  api = anApi(),
  receipt = kroger(),
  held = [],
  pantryKnown = true,
  storesRead = true,
  seed = [],
  matched = false,
}: Options = {}) {
  const view = renderHookOnDevice(
    () => ({
      review: useReceiptReview(),
      draft: useReceiptDraft(),
      stacks: usePantryItemsIn(PANTRY) ?? NO_STACKS,
      milk: useListedLine('sli-milk'),
      usual: useHeldUsualStores(HOUSEHOLD),
      own: useHeldUsualStores(SHOPPER),
      search: useStoreSearch(),
    }),
    {
      seed: [
        anAccount({ id: 'user-1', settings: { preferredCurrency: 'USD' } }),
        ...(pantryKnown ? kitchen(held, storesRead) : []),
        receipt,
        // The units the device holds: a typed unit resolves without the API.
        theReference({
          units: [
            { id: 'unit-lb', name: 'pound', symbol: 'lb' },
            { id: 'unit-g', name: 'gram', symbol: 'g' },
          ],
        }),
        ...seed,
      ],
      link: api.link,
    },
  );
  if (matched) await api.answered(ReceiptResolutionDocument);

  const current = () => view.result.current;
  const review = () => current().review;
  const run = (does: (now: Review) => void) =>
    act(async () => {
      does(review());
    });
  const choose = (choices: Record<number, ReceiptLineChoice | null>) =>
    run(now => {
      for (const [index, choice] of Object.entries(choices)) {
        now.chooseLine(Number(index), choice);
      }
    });
  /** Adds the chosen lines; the API may not have answered yet. */
  const confirm = (): Promise<Added> => act(() => review().addChosen());
  /** Adds the chosen lines, and waits for the API to answer the check-in. */
  const addChosen = (): Promise<Added> =>
    act(async () => {
      const added = await review().addChosen();
      await added.stocked;
      return added;
    });
  return {
    ...view,
    current,
    review,
    run,
    choose,
    confirm,
    addChosen,
    statuses: () => review().rows.map(row => row.status),
    stackNames: () => current().stacks.map(stack => stack.name),
    /** The check-ins the API received, as sent. */
    checkIns: () =>
      api.requestsFor(CreateReceiptCheckInDocument).map(sentInput),
    /** The lines the first check-in sent. */
    sentLines: () =>
      sentLinesOf(api.requestsFor(CreateReceiptCheckInDocument)[0] ?? {}),
  };
}

let before: Partial<ReturnType<typeof useStore.getState>> = {};

beforeEach(() => {
  jest.clearAllMocks();
  const { apiReachable, isOnline, selectedShoppingListId } =
    useStore.getState();
  before = { apiReachable, isOnline, selectedShoppingListId };
});

afterEach(() => {
  useStore.setState(before);
});

describe('useReceiptReview', () => {
  it('lists the item lines priced after their discounts, none chosen yet', async () => {
    const { review } = await setup();

    expect(review().merchant).toBe('KROGER');
    // No answer from the matcher: the lines wait for it rather than read as unmatched.
    expect(
      review().rows.map(row => [row.printed, row.price, row.status]),
    ).toEqual([
      ['KRO WHL MILK', 2.79, 'pending'],
      ['BANANAS', 1.26, 'pending'],
    ]);
    expect(review().pendingCount).toBe(0);
  });

  it('asks for the store only when neither the receipt nor the API names the shop', async () => {
    const named = await setup();
    expect(named.review().storeUnrecognized).toBe(false);
    named.unmount();

    const { review } = await setup({ receipt: unnamedKroger() });
    expect(review().storeUnrecognized).toBe(true);
  });

  // A markdown the API found was never taken off reads as OTHER, which a sum
  // of the lines counts as a fee: only the reader's verdict is shown.
  it.each([
    [
      'shows the mismatch the server found in its reading',
      { counted: 3.55, printed: 4.05 },
    ],
    ['shows none when the server found its reading adds up', undefined],
  ])('%s', async (_name, totalsGap) => {
    const { review } = await setup({
      receipt: kroger(
        { parsedBy: 'server', totalsGap },
        krogerWith(3, {
          rawText: 'Markdown: $1.70',
          kind: 'other',
          lineTotal: 1.7,
        }),
      ),
    });

    expect(review().totalsGap).toEqual(totalsGap ?? null);
  });

  it('checks the chosen lines in at once, keeps what landed, and names why the rest failed', async () => {
    // The typed bananas are refused.
    const api = refusing(line => !!line.item.inline).holds(
      CreateReceiptCheckInDocument,
      { times: 1 },
    );
    const {
      current,
      review,
      choose,
      confirm,
      statuses,
      stackNames,
      checkIns,
      addChosen,
    } = await setup({ api });
    await choose({ 1: MILK, 3: BANANAS });
    expect(review().pendingCount).toBe(2);

    const added = await confirm();
    await api.receives(CreateReceiptCheckInDocument);
    // Both show in the pantry before the API answers.
    expect(added).toMatchObject({ sent: 2, held: 0 });
    expect(stackNames().sort()).toEqual(['Bananas', 'Whole milk']);

    const ids = current().draft?.checkIn;
    const [milkIds, bananaIds] = [ids?.lines[1], ids?.lines[3]];
    expect(checkIns()).toEqual([
      {
        id: ids?.ids[0],
        pantryId: PANTRY,
        purchasedOn: '2026-09-28',
        // No time was read: noon that day, on the phone's clock.
        purchasedAt: new Date(2026, 8, 28, 12).toISOString(),
        today: expect.any(String),
        language: expect.any(String),
        // No store is on file for it: the API places the receipt by its header.
        merchantHeader: 'KROGER',
        lines: [
          {
            purchaseId: milkIds?.purchaseId,
            pantryItemId: milkIds?.pantryItemId,
            item: { id: 'cat-milk' },
            // A bare 1 with no unit is one package, for the API to size.
            stockAmount: { packages: { count: 1 } },
            // What was paid, with the saving apart: the API records 3.29.
            totalPrice: usd(2.79),
            discount: usd(0.5),
            rawText: 'KRO WHL MILK',
            resolvedBy: null,
            wasEdited: true,
          },
          {
            purchaseId: bananaIds?.purchaseId,
            pantryItemId: bananaIds?.pantryItemId,
            // A typed name goes under the id the device minted for it.
            item: { inline: { id: bananaIds?.newItemId, name: 'Bananas' } },
            stockAmount: { measured: { value: 2.14, unit: { id: 'unit-lb' } } },
            totalPrice: usd(1.26),
            rawText: 'BANANAS',
            resolvedBy: null,
            wasEdited: true,
          },
        ],
      },
    ]);

    await api.release(CreateReceiptCheckInDocument);
    await act(() => added.stocked);
    expect(stackNames()).toEqual(['Whole milk']);
    expect(statuses()).toEqual(['added', 'failed']);
    expect(review().rows[1]?.failure).toEqual(expect.any(String));
    expect(review().pendingCount).toBe(1);
    expect(current().draft?.added).toEqual([1]);

    // A retry sends the line that failed alone, under the ids it was given.
    await addChosen();
    const [first, retry] = api.requestsFor(CreateReceiptCheckInDocument);
    expect(sentLinesOf(retry ?? {})).toEqual([sentLinesOf(first ?? {})[1]]);
  });

  it('shows two lines of one product as one row, at the total the answer states', async () => {
    const api = anApi().answersFrom(CreateReceiptCheckInDocument, variables => {
      const lines = sentLinesOf(variables);
      return {
        createReceiptCheckIn: {
          __typename: 'CreateReceiptCheckInPayload',
          // Every result states the row as committed.
          results: lines.map((_line, index) => ({
            index,
            didSucceed: true,
            failure: null,
            item: { id: 'cat-milk' },
            pantryItem: {
              id: lines[0]?.pantryItemId ?? '',
              pantryId: PANTRY,
              itemName: 'Whole milk',
              item: { id: 'cat-milk' },
              quantity: { value: 2 },
              version: 3,
            },
            shoppingListItem: null,
          })),
        },
      };
    });
    const { current, choose, addChosen, stackNames } = await setup({ api });
    await choose({ 1: MILK, 3: MILK });

    expect(await addChosen()).toMatchObject({ sent: 2, held: 0 });

    expect(stackNames()).toEqual(['Whole milk']);
    expect(current().stacks[0]).toMatchObject({ quantity: 2 });
  });

  it('counts a check-in queued offline as added, shows it at once, and as the API took it once it answers', async () => {
    const { current, review, choose, addChosen, stackNames, statuses } =
      await setup({
        // The offline queue completes a write it takes with a null payload.
        api: anApi().answers(CreateReceiptCheckInDocument, {
          createReceiptCheckIn: null,
        }),
      });
    await choose({ 1: MILK, 3: PICKED_BANANAS });

    expect(await addChosen()).toMatchObject({ sent: 2, held: 0 });

    expect(stackNames().sort()).toEqual(['Bananas', 'Whole milk']);
    expect(review().pendingCount).toBe(0);
    // Shown apart from lines the server took, until it answers.
    expect(statuses()).toEqual(['queued', 'queued']);
    const checkInId = current().draft?.checkIn?.ids[0] ?? '';
    act(() => {
      useReceiptDraftStore.getState().settleCheckIn(checkInId, [
        { index: 1, didSucceed: true },
        { index: 3, didSucceed: true },
      ]);
    });
    expect(statuses()).toEqual(['added', 'added']);
  });

  it.each<[string, Partial<ReceiptLineChoice>, string]>([
    [
      'it was bought in a unit the device cannot name',
      { unitText: 'flagon' },
      'Give it a unit to add it',
    ],
    [
      'it names no product',
      { itemId: null, itemName: ' ' },
      'Please enter an item name',
    ],
  ])(
    'holds a line back, saying why, when %s, and sends the rest',
    async (_case, lacking, why) => {
      const { review, choose, addChosen, sentLines } = await setup();
      await choose({ 1: { ...MILK, ...lacking }, 3: PICKED_BANANAS });

      expect(await addChosen()).toMatchObject({ sent: 1, held: 1 });

      expect(sentLines()).toEqual([
        expect.objectContaining({ rawText: 'BANANAS' }),
      ]);
      expect(review().rows[0]).toMatchObject({
        status: 'failed',
        failure: expect.stringContaining(why),
      });
      expect(review().pendingCount).toBe(1);
    },
  );

  // IN-01: a line whose price went unread goes in with the rest, nothing
  // typed, its cost unknown: no total is stated, never zero.
  it('adds a line whose price was not read, stating no total for it', async () => {
    const { choose, addChosen, sentLines } = await setup();
    await choose({ 1: { ...MILK, price: null }, 3: PICKED_BANANAS });

    expect(await addChosen()).toMatchObject({ sent: 2, held: 0 });

    const [milk] = sentLines().filter(line => line.rawText === 'KRO WHL MILK');
    expect(milk).toBeDefined();
    expect(milk).not.toHaveProperty('totalPrice');
  });

  // IN-04: the milk already moved to the pantry gets its receipt: the line
  // fills that purchase in, records it, and adds no stock or second purchase.
  it('sends a line picked as the receipt for an earlier purchase as that purchase', async () => {
    const { current, choose, addChosen, sentLines } = await setup({
      // The milk that purchase stocked, once: one arrival, nothing added since.
      held: [
        {
          id: 'p1-milk',
          name: 'Whole milk',
          item: { id: 'cat-milk' },
          quantity: 1,
          batches: [aPantryItemBatch({ id: 'p1-milk-1' })],
        },
      ],
    });
    await choose({
      1: {
        ...MILK,
        notStocked: true,
        existingPurchase: pickedPurchase('IN-04-existing-purchase', 3),
      },
    });

    expect(await addChosen()).toMatchObject({ sent: 1, recorded: 1 });

    const [attached] = sentLines();
    expect(attached).toMatchObject({
      rawText: 'KRO WHL MILK',
      shouldAddToPantry: false,
      existingPurchase: { id: 'IN-04-existing-purchase', version: 3 },
    });
    expect(attached).not.toHaveProperty('pantryItemId');
    expect(attached).not.toHaveProperty('shoppingListItemId');
    // Still the one stack, holding what it held, from one arrival.
    expect(current().stacks).toEqual([
      expect.objectContaining({
        id: 'p1-milk',
        quantity: 1,
        activeBatchCount: 1,
      }),
    ]);
  });

  // REL-01: two confirms in flight carry the identities the first minted, so
  // the API records the receipt once; once it has, a confirm sends nothing.
  it('sends confirms made together under one set of ids, and none once landed', async () => {
    const api = anApi();
    const { review, choose, addChosen } = await setup({ api });
    await choose({ 1: MILK, 3: PICKED_BANANAS });

    const both = await act(() =>
      Promise.all([review().addChosen(), review().addChosen()]),
    );
    await act(() => Promise.all(both.map(added => added.stocked)));

    const [first, second] = api
      .requestsFor(CreateReceiptCheckInDocument)
      .map(variables => ({
        id: sentInput(variables).id,
        purchases: sentLinesOf(variables).map(line => line.purchaseId),
      }));
    expect(second ?? first).toEqual(first);
    const sends = api.requestsFor(CreateReceiptCheckInDocument).length;

    expect(await addChosen()).toMatchObject({ sent: 0 });
    expect(api.requestsFor(CreateReceiptCheckInDocument)).toHaveLength(sends);
  });

  // A line filling an earlier purchase is told what that purchase holds otherwise.
  // `shownOn`: the line fact the sheet shows it under; none for the purchase itself.
  it.each([
    [
      ErrorCode.VersionConflict,
      undefined,
      'receipts.review.purchaseChanged',
      undefined,
    ],
    [
      ErrorCode.ValidationFailed,
      'stockAmount',
      'receipts.review.purchaseDiffersAmount',
      'quantity',
    ],
    [
      ErrorCode.ValidationFailed,
      'existingPurchase',
      'receipts.review.purchaseNotUsable',
      undefined,
    ],
    [
      ErrorCode.ValidationFailed,
      'totalPrice',
      'receipts.review.purchaseDiffersPaid',
      'price',
    ],
  ] as const)(
    'says a picked purchase refused with %s on %s why, for the line to be checked again',
    async (code, field, said, shownOn) => {
      const { review } = await setup({
        receipt: kroger({
          choices: {
            1: {
              ...MILK,
              notStocked: true,
              existingPurchase: pickedPurchase('IN-04-existing-purchase', 3),
            },
          },
          failed: { 1: code },
          ...(field ? { failedOn: { 1: field } } : {}),
        }),
      });

      expect(review().rows[0]).toMatchObject({
        status: 'failed',
        failure: t(said),
      });
      expect(review().rows[0]?.failedOn).toBe(shownOn);
    },
  );

  it('says a line refused with no code this build knows was not added', async () => {
    const { review } = await setup({
      receipt: kroger({ choices: { 1: MILK }, failed: { 1: null } }),
    });

    expect(review().rows[0]).toMatchObject({
      status: 'failed',
      failure: t('errors.addItemFailedRetry'),
    });
  });

  it('sends the server reading it was confirmed from, and a saving off the whole order', async () => {
    const { choose, addChosen, checkIns } = await setup({
      receipt: kroger(
        { parsedBy: 'server', parseId: 'parse-1' },
        krogerWith(4, {
          rawText: '$5 OFF $50 2.00-',
          kind: 'discount',
          lineTotal: -2,
        }),
      ),
    });
    await choose({ 1: MILK });

    await addChosen();

    expect(checkIns()[0]).toEqual(
      expect.objectContaining({
        receiptParseId: 'parse-1',
        orderDiscount: usd(2),
      }),
    );
  });

  it('states the currency the receipt prints, as read, on every amount it sends', async () => {
    const { choose, addChosen, sentLines } = await setup({
      receipt: kroger({
        parsed: { ...parsedReceipt(KROGER_LINES, 'KROGER'), currency: 'MXN' },
      }),
    });
    await choose({ 1: MILK });

    await addChosen();

    expect(sentLines()[0]).toEqual(
      expect.objectContaining({
        totalPrice: { amount: '2.79', currencyCode: 'MXN' },
        discount: { amount: '0.5', currencyCode: 'MXN' },
      }),
    );
  });

  it('adds on the scan day when the receipt printed none, and at its printed time on the day the user sets', async () => {
    const { review, run, addChosen, checkIns } = await setup({
      receipt: kroger({ purchasedOn: undefined, purchaseTime: '18:42' }),
    });

    expect(review().purchasedOn).toBe(toDateKey(new Date(SCANNED_AT)));
    expect(review().dayIsScanDay).toBe(true);

    await run(now => {
      now.setPurchasedOn('2026-09-26');
      now.chooseLine(1, MILK);
    });
    expect(review().dayIsScanDay).toBe(false);

    await addChosen();

    expect(checkIns()).toEqual([
      expect.objectContaining({
        purchasedOn: '2026-09-26',
        purchasedAt: new Date(2026, 8, 26, 18, 42).toISOString(),
      }),
    ]);
  });

  describe('with the API proposing items', () => {
    const resolving = (
      answer: AnswerOf<typeof ReceiptResolutionDocument> = RESOLVED,
    ) => anApi().answers(ReceiptResolutionDocument, answer);

    it.each([
      ['the phone', undefined, ReceiptParser.Device, 'KROGER'],
      ['the server', 'server', ReceiptParser.Server, 'KROGER '.repeat(90)],
    ] as const)(
      'asks once for the item lines %s read, with as much header as the API takes, the pantry and each plain name',
      async (_reader, parsedBy, parser, page) => {
        const api = resolving();
        const { review } = await setup({
          api,
          matched: true,
          receipt: kroger(
            { parsedBy, pages: [page] },
            KROGER_LINES.map(line =>
              line.product === 'BANANAS' ? { ...line, name: 'bananas' } : line,
            ),
          ),
        });
        expect(review().matchState).toBe('done');

        expect(api.requestsFor(ReceiptResolutionDocument)).toEqual([
          {
            input: {
              merchantHeader: page.slice(0, 500),
              pantryId: PANTRY,
              language: expect.any(String),
              parsedBy: parser,
              lines: [
                { clientId: '1', text: 'KRO WHL MILK' },
                { clientId: '3', text: 'BANANAS', name: 'bananas' },
              ],
            },
          },
        ]);
      },
    );

    // The code is what the API is surest of a line by.
    it('sends a line its printed article code', async () => {
      const api = resolving();
      const { review } = await setup({
        api,
        matched: true,
        receipt: kroger(
          {},
          KROGER_LINES.map(line =>
            line.product === 'KRO WHL MILK'
              ? { ...line, code: '0001111041700' }
              : line,
          ),
        ),
      });
      expect(review().matchState).toBe('done');

      const [sent] = api.requestsFor(ReceiptResolutionDocument);
      expect(sentInput(sent ?? {}).lines).toContainEqual({
        clientId: '1',
        text: 'KRO WHL MILK',
        articleCode: '0001111041700',
      });
    });

    it('reads its matches again on a return without asking, and asks afresh for a receipt after it finished', async () => {
      const api = resolving();
      const shown: { review?: Review } = {};
      // The review screen, opened, left and opened again on one device.
      const Visit = () => {
        const review = useReceiptReview();
        useEffect(() => {
          shown.review = review;
        });
        return null;
      };
      const view = renderOnDevice(createElement(Visit), {
        seed: [anAccount({ id: 'user-1' }), ...kitchen(), kroger()],
        link: api.link,
      });
      await api.answered(ReceiptResolutionDocument);
      expect(shown.review?.matchState).toBe('done');

      view.rerender(createElement(Fragment));
      view.rerender(createElement(Visit));
      expect(shown.review?.matchState).toBe('done');
      expect(api.requestsFor(ReceiptResolutionDocument)).toHaveLength(1);

      await act(async () => {
        shown.review?.finish();
      });
      view.rerender(createElement(Fragment));
      act(() => {
        seedDevice(kroger());
      });
      view.rerender(createElement(Visit));
      await api.answered(ReceiptResolutionDocument, 2);
      expect(shown.review?.matchState).toBe('done');
    });

    it('waits for the pantry to be known rather than asking twice', async () => {
      const api = resolving();
      const { review } = await setup({ api, pantryKnown: false });
      expect(api.requestsFor(ReceiptResolutionDocument)).toHaveLength(0);
      expect(review().matchState).toBe('matching');

      act(() => {
        seedDevice(...kitchen());
      });
      await api.answered(ReceiptResolutionDocument);
      expect(review().matchState).toBe('done');
      expect(api.requestsFor(ReceiptResolutionDocument)).toEqual([
        { input: expect.objectContaining({ pantryId: PANTRY }) },
      ]);
    });

    it('keeps the lines waiting when the lookup fails, and matches them on a retry', async () => {
      const api = resolving().fails(ReceiptResolutionDocument, OFFLINE, {
        times: 1,
      });
      const { review, run, statuses } = await setup({ api, matched: true });
      expect(review().matchState).toBe('failed');
      expect(statuses()).toEqual(['pending', 'pending']);

      await run(now => now.retryMatching());

      await api.answered(ReceiptResolutionDocument, 2);
      expect(review().matchState).toBe('done');
      expect(statuses()).toEqual(['add', 'unmatched']);
    });

    // IN-01: what the receipt and the API resolve goes in as read, with
    // nothing typed, a line whose price went unread included at no cost.
    it('adds the lines it is sure of with nothing typed, an unread price unknown', async () => {
      const { addChosen, sentLines } = await setup({
        api: resolving(),
        matched: true,
        receipt: kroger({}, [
          { rawText: 'KROGER', kind: 'other' },
          { rawText: 'KRO WHL MILK', kind: 'item', product: 'KRO WHL MILK' },
          { rawText: 'BALANCE 3.29', kind: 'total', lineTotal: 3.29 },
        ]),
      });

      expect(await addChosen()).toMatchObject({ sent: 1, held: 0 });

      const [milk] = sentLines();
      expect(milk).toMatchObject({
        rawText: 'KRO WHL MILK',
        item: { id: 'cat-milk' },
      });
      expect(milk).not.toHaveProperty('totalPrice');
    });

    it('adds the item it is sure of, and only suggests the one it guesses', async () => {
      const { review, choose, statuses } = await setup({
        api: resolving(),
        matched: true,
      });

      const [milk, bananas] = review().rows;
      expect(statuses()).toEqual(['add', 'unmatched']);
      expect(milk?.choice).toEqual(MILK);
      // A guess is named, never the line's product, until the user picks it.
      expect(bananas?.choice).toBeUndefined();
      expect(bananas?.suggestion?.itemName).toBe('Bananas');
      expect(bananas?.candidates.map(candidate => candidate.itemName)).toEqual([
        'Bananas',
        'Plantains',
      ]);
      await inLanguage('es', () => {
        expect(review().rows[1]?.candidates).toMatchObject([
          { itemName: 'Bananas' },
          { itemName: 'Plátanos macho' },
        ]);
      });
      expect(review().pendingCount).toBe(1);

      await choose({
        3: lineChoice({ itemId: 'cat-plantains', itemName: 'Plantains' }),
      });
      expect(review().rows[1]?.status).toBe('add');
    });

    // No brand and no pack size: nothing the sheet could show sets them apart.
    const spinach = (id: string) => ({
      id,
      name: 'Baby Spinach',
      brands: [],
      netWeightKind: NetWeightKind.Reference,
    });
    it.each([
      [
        'tells candidates of one name apart by their one brand, else their pack size',
        [
          {
            id: 'milk-kirkland',
            name: 'Whole milk',
            brands: [{ brand: { name: 'Kirkland' } }],
          },
          {
            id: 'milk-gallon',
            name: 'Whole milk',
            netWeight: { value: 1, unitId: 'unit-gal' },
            netWeightKind: NetWeightKind.Package,
          },
          {
            id: 'milk-label',
            name: 'Whole milk',
            netWeight: { value: 100, unitId: 'unit-g' },
            netWeightKind: NetWeightKind.Reference,
          },
          {
            id: 'bananas-dole',
            name: 'Bananas',
            brands: [{ brand: { name: 'Dole' } }],
          },
        ],
        [
          { itemId: 'milk-kirkland', detail: 'Kirkland' },
          { itemId: 'milk-gallon', detail: '1 gal' },
          // A 100 g nutrition basis is no pack size.
          { itemId: 'milk-label', detail: null },
          // No other candidate shares its name: nothing to tell apart.
          { itemId: 'bananas-dole', detail: null },
        ],
      ],
      [
        'offers one choice for candidates nothing tells apart: the first',
        [spinach('spinach-1'), spinach('spinach-2'), spinach('spinach-3')],
        [{ itemId: 'spinach-1', detail: null }],
      ],
    ])('%s', async (_name, items, expected) => {
      const { review } = await setup({
        seed: [
          theReference({
            units: [
              { id: 'unit-gal', symbol: 'gal', name: 'gallon' },
              { id: 'unit-g', symbol: 'g', name: 'gram' },
            ],
          }),
        ],
        matched: true,
        api: resolving({
          receiptResolution: {
            lines: [
              {
                clientId: '3',
                best: null,
                candidates: items.map(item => ({ item })),
              },
            ],
          },
        }),
      });

      expect(review().matchState).toBe('done');
      expect(
        review().rows[1]?.candidates.map(({ itemId, detail }) => ({
          itemId,
          detail,
        })),
      ).toEqual(expected);
    });

    it('keeps a line the user left out, out, whatever the API proposes', async () => {
      const { review, choose, statuses } = await setup({
        api: resolving(),
        matched: true,
      });
      expect(statuses()[0]).toBe('add');

      await choose({ 1: null, 3: null });

      // A sure match and an unsure guess alike stay out once left out.
      expect(review().rows.map(row => row.choice)).toEqual([
        undefined,
        undefined,
      ]);
      expect(statuses()).toEqual(['skipped', 'skipped']);
      expect(review().pendingCount).toBe(0);
    });

    it.each([
      ['a candidate it did not guess', 'cat-plantains', 'Plantains'],
      ['its suggestion as it stands', 'cat-bananas', 'Bananas'],
    ])(
      'adds at the receipt store, sending its sure match as kept and %s as the user picked it',
      async (_pick, itemId, itemName) => {
        const { choose, addChosen, checkIns, sentLines } = await setup({
          api: resolving(),
          matched: true,
        });
        await choose({ 3: { ...BANANAS, itemId, itemName } });

        await addChosen();

        const [input] = checkIns();
        expect(input).toEqual(
          expect.objectContaining({
            storeId: 'store-27',
            purchasedOn: '2026-09-28',
          }),
        );
        // The store is known, so its header is not sent to place it.
        expect(input).not.toHaveProperty('merchantHeader');
        expect(sentLines()).toEqual([
          expect.objectContaining({
            item: { id: 'cat-milk' },
            rawText: 'KRO WHL MILK',
            resolvedBy: ReceiptMatchMethod.Code,
            wasEdited: false,
          }),
          expect.objectContaining({
            item: { id: itemId },
            rawText: 'BANANAS',
            resolvedBy: ReceiptMatchMethod.Search,
            wasEdited: true,
          }),
        ]);
      },
    );

    it('keeps the store field and the proposals while the picked store is asked', async () => {
      const api = resolving({
        receiptResolution: { ...RESOLVED.receiptResolution, store: null },
      });
      const { review, run, statuses } = await setup({
        api,
        matched: true,
        receipt: unnamedKroger(),
      });
      expect(review().matchState).toBe('done');
      expect(review().storeUnrecognized).toBe(true);

      // The API echoes the picked store, and is sure of the bananas there.
      api
        .answers(ReceiptResolutionDocument, {
          receiptResolution: {
            store: KROGER_87,
            lines: RESOLVED.receiptResolution.lines.map(line => ({
              ...line,
              matchConfidence: ReceiptMatchConfidence.High,
            })),
          },
        })
        .holds(ReceiptResolutionDocument);
      await run(now => now.chooseStore(KROGER_87));
      await api.receives(ReceiptResolutionDocument, 2);
      expect(statuses()).toEqual(['add', 'unmatched']);

      await api.release(ReceiptResolutionDocument);
      expect(statuses()).toEqual(['add', 'add']);
      // The pick stays open to change.
      expect(review().storeUnrecognized).toBe(true);
      expect(review().store).toEqual(KROGER_87);
    });

    it('shows the store the header names and where it is, then the one the user picks, and adds there', async () => {
      const api = resolving({
        receiptResolution: {
          ...RESOLVED.receiptResolution,
          store: {
            id: 'store-27',
            name: 'Kroger #412',
            address: '100 Main St',
            storeNumber: '412',
          },
        },
      });
      const { review, run, choose, addChosen, checkIns, sentLines } =
        await setup({
          api,
          matched: true,
          // The household's branch the user picks, with its address.
          seed: [
            aStore({ ...KROGER_87, address: '200 Side St', storeNumber: '87' }),
          ],
        });
      expect(review().store).toEqual({ id: 'store-27', name: 'Kroger #412' });
      expect(review().storeLocation).toEqual({
        address: '100 Main St',
        storeNumber: '412',
      });

      await run(now => now.chooseStore(KROGER_87));

      expect(review().store).toEqual(KROGER_87);
      expect(review().storeLocation).toEqual({
        address: '200 Side St',
        storeNumber: '87',
      });
      // The matcher is asked again, at the store the user named.
      await api.answered(ReceiptResolutionDocument, 2);
      expect(api.requestsFor(ReceiptResolutionDocument)).toContainEqual({
        input: expect.objectContaining({ storeId: 'store-99' }),
      });
      expect(review().rows[0]?.status).toBe('add');

      await addChosen();

      expect(checkIns()).toEqual([
        expect.objectContaining({ storeId: 'store-99' }),
      ]);
      // The bananas, only guessed at, wait for the user to choose them.
      expect(sentLines().map(line => line.item)).toEqual([{ id: 'cat-milk' }]);

      // A pick the API refuses goes, so the next Add names the header's store.
      api.answersFrom(CreateReceiptCheckInDocument, variables =>
        sentInput(variables).storeId === 'store-99'
          ? {
              createReceiptCheckIn: {
                __typename: 'ValidationError',
                code: ErrorCode.ValidationFailed,
                issues: [{ path: 'storeId' }],
              },
            }
          : checkInAnswer()(variables),
      );
      await choose({ 3: PICKED_BANANAS });
      await addChosen();

      expect(review().rows[1]).toMatchObject({
        status: 'failed',
        failure: t('errors.addItemFailedRetry'),
      });
      expect(toastService.error).toHaveBeenLastCalledWith(
        "That store can't be used. Check the store and try again.",
      );
      expect(review().store).toEqual({ id: 'store-27', name: 'Kroger #412' });

      await addChosen();

      expect(checkIns().map(({ storeId }) => storeId)).toEqual([
        'store-99',
        'store-99',
        'store-27',
      ]);
      expect(review().pendingCount).toBe(0);
    });

    it('says where the shop it proposes to add is', async () => {
      const { review } = await setup({
        api: resolving(proposing(CO_OP)),
        matched: true,
      });

      expect(review().storeLocation).toEqual({
        address: CO_OP.address,
        storeNumber: null,
      });
    });

    it('adds the shop the receipt names but nobody has, then the lines at it', async () => {
      const api = creatingStore(resolving(proposing(CO_OP)), CO_OP);
      const { current, review, addChosen, checkIns } = await setup({
        api,
        matched: true,
        receipt: kroger({ parsedBy: 'server', printedStore: CO_OP }),
      });
      expect(review().matchState).toBe('done');
      expect(api.requestsFor(ReceiptResolutionDocument)[0]).toEqual({
        input: expect.objectContaining({ merchant: CO_OP }),
      });
      expect(review().proposedStoreName).toBe(CO_OP.name);

      await addChosen();

      // Added on confirm, under an id the client minted, before the lines.
      const created = api.requestsFor(CreateStoreDocument).map(sentInput);
      expect(created).toEqual([{ id: expect.any(String), ...CO_OP }]);
      const storeId = String(created[0]?.id);
      expect(checkIns()).toEqual([expect.objectContaining({ storeId })]);
      // Kept as the pick, so a retry adds no second store.
      expect(current().draft?.store).toEqual({ id: storeId, name: CO_OP.name });
    });

    it('shows the lines while the shop is added, and checks them in once it is', async () => {
      const api = creatingStore(resolving(proposing({ name: 'Corner Deli' })), {
        name: 'Corner Deli',
      }).holds(CreateStoreDocument);
      const { confirm, stackNames } = await setup({
        api,
        matched: true,
        receipt: kroger({ printedStore: { name: 'Corner Deli' } }),
      });

      const added = await confirm();

      // The lines show while the store is still being added.
      expect(api.requestsFor(CreateStoreDocument)).toHaveLength(1);
      expect(api.requestsFor(CreateReceiptCheckInDocument)).toHaveLength(0);
      expect(stackNames()).toEqual(['Whole milk']);
      // A second tap sends nothing, and adds no second store.
      expect(await confirm()).toMatchObject({ sent: 0, held: 0 });

      await api.release(CreateStoreDocument);
      await act(() => added.stocked);
      expect(api.requestsFor(CreateReceiptCheckInDocument)).toHaveLength(1);
      expect(api.requestsFor(CreateStoreDocument)).toHaveLength(1);
    });
  });

  describe('asking which place the printed address is', () => {
    const TRADER_JOES = { id: 'chain-tj', name: "Trader Joe's" };
    const CHOICES = [
      {
        placeId: 'osm-1',
        name: "Trader Joe's",
        address: '6343 Penn Ave, Pittsburgh',
        credit: '© OpenStreetMap contributors',
        storeNumber: '0638',
        chain: TRADER_JOES,
      },
      {
        placeId: 'osm-2',
        name: "Trader Joe's",
        address: '6343 Penn Ave Suite 2, Pittsburgh',
        credit: '© OpenStreetMap contributors',
        storeNumber: '0638',
        chain: TRADER_JOES,
      },
    ];
    // As the review offers them: the receipt's chain and number ride along.
    const OFFERED = CHOICES.map(({ chain, ...choice }) => ({
      ...choice,
      chainId: chain.id,
    }));
    const [, SECOND] = OFFERED;
    // The search could not settle on one place for the printed street.
    const unsettled = () =>
      anApi().answers(ReceiptResolutionDocument, {
        receiptResolution: {
          ...RESOLVED.receiptResolution,
          store: null,
          proposedStore: {
            name: "Trader Joe's",
            address: '6343 Penn Ave, Pittsburgh, PA 15206',
            storeNumber: null,
            chain: null,
          },
          storeChoices: CHOICES,
        },
      });
    // Asked again for the picked store, which the API places.
    const placesIt = (api: EdgeServer) =>
      api.answers(ReceiptResolutionDocument, {
        receiptResolution: {
          ...RESOLVED.receiptResolution,
          store: { id: 'store-tj', name: "Trader Joe's" },
          storeChoices: [],
        },
      });

    it('checks in at the place picked, made a store', async () => {
      const api = unsettled().answers(CreateStoreFromPlaceDocument, {
        createStoreFromPlace: {
          __typename: 'CreateStorePayload',
          outcome: CreateOutcome.Created,
          store: { id: 'store-tj', name: "Trader Joe's" },
        },
      });
      const { review, choose, addChosen, checkIns } = await setup({
        api,
        matched: true,
      });
      expect(review().storeChoices).toEqual(OFFERED);
      // Asked, never placed.
      expect(review().store).toBeNull();

      placesIt(api);
      if (!SECOND) throw new Error('two places are offered');
      await act(() => review().chooseStoreChoice(SECOND));
      await api.answered(ReceiptResolutionDocument, 2);

      // The receipt's chain and number: the store of that number completes.
      expect(
        api.requestsFor(CreateStoreFromPlaceDocument).map(sentInput),
      ).toEqual([
        { placeId: 'osm-2', chainId: 'chain-tj', storeNumber: '0638' },
      ]);
      expect(review().store).toEqual({ id: 'store-tj', name: "Trader Joe's" });
      expect(review().storeChoices).toEqual([]);

      await choose({ 1: MILK });
      await addChosen();

      expect(checkIns()[0]).toEqual(
        expect.objectContaining({ storeId: 'store-tj' }),
      );
    });

    it('keeps asking, and says why, when the place cannot be made a store', async () => {
      const { review } = await setup({
        api: unsettled().fails(CreateStoreFromPlaceDocument, OFFLINE),
        matched: true,
      });

      if (!SECOND) throw new Error('two places are offered');
      await act(() => review().chooseStoreChoice(SECOND));

      expect(toastService.error).toHaveBeenCalledWith(
        t('receipts.review.storeChoiceFailed'),
      );
      expect(review().store).toBeNull();
      expect(review().storeChoices).toEqual(OFFERED);
    });

    // Two places tapped in a row answer in any order: the first one's late
    // answer never replaces the place picked last.
    it('makes the place picked last the store, though the first answers after it', async () => {
      const api = unsettled()
        .answersFrom(CreateStoreFromPlaceDocument, variables => ({
          createStoreFromPlace: {
            __typename: 'CreateStorePayload',
            outcome: CreateOutcome.Created,
            store: {
              id: `store-${String(sentInput(variables).placeId)}`,
              name: "Trader Joe's",
            },
          },
        }))
        .holds(CreateStoreFromPlaceDocument, {
          when: variables => sentInput(variables).placeId === 'osm-1',
        });
      const { review } = await setup({ api, matched: true });
      const [FIRST] = OFFERED;
      if (!FIRST || !SECOND) throw new Error('two places are offered');

      let first: Promise<void> | undefined;
      await act(async () => {
        first = review().chooseStoreChoice(FIRST);
      });
      await api.receives(CreateStoreFromPlaceDocument);
      await act(() => review().chooseStoreChoice(SECOND));
      await api.release(CreateStoreFromPlaceDocument);
      await act(() => first);

      expect(
        api
          .requestsFor(CreateStoreFromPlaceDocument)
          .map(variables => sentInput(variables).placeId),
      ).toEqual(['osm-1', 'osm-2']);
      expect(review().store).toEqual({
        id: 'store-osm-2',
        name: "Trader Joe's",
      });
    });

    it('asks beside the store it placed when that store has no address', async () => {
      const { review } = await setup({
        matched: true,
        api: anApi().answers(ReceiptResolutionDocument, {
          receiptResolution: {
            ...RESOLVED.receiptResolution,
            store: { id: 'store-tj', name: "Trader Joe's" },
            storeChoices: CHOICES,
          },
        }),
      });

      expect(review().store).toEqual({ id: 'store-tj', name: "Trader Joe's" });
      expect(review().storeChoices).toEqual(OFFERED);
    });
  });

  describe('offering a store the receipt would locate', () => {
    // The household's "Kroger", added before any receipt located it.
    const KROGER_LABEL = aStore({ id: 'store-label', name: 'Kroger' });
    // A branch of that name the household shops at, which has its address.
    const KROGER_BRANCH = aUsualStore({
      store: { id: 'store-27', name: 'Kroger', address: '412 Main St' },
    });
    const OFFER = { id: 'store-label', name: 'Kroger' };
    const PRINTED = { name: 'Kroger', address: '412 Main St' };

    // Read by the server: the check-in sends the parse that locates a store.
    const readByServer = (readBy: Partial<ReceiptDraft> = {}) =>
      kroger({ parsedBy: 'server', parseId: 'parse-1', ...readBy });
    // The API places no store, proposes the receipt's, and names the offer.
    const unplaced = () =>
      anApi().answers(ReceiptResolutionDocument, proposing(PRINTED, OFFER));

    it('offers the unlocated store the device holds, offline, and checks in there once picked', async () => {
      const { review, run, addChosen, checkIns } = await setup({
        api: anApi().fails(ReceiptResolutionDocument, OFFLINE),
        matched: true,
        receipt: readByServer(),
        seed: [KROGER_LABEL, KROGER_BRANCH],
      });
      expect(review().matchState).toBe('failed');

      expect(review().storeOffer).toEqual(OFFER);
      // Offered, never placed.
      expect(review().store).toBeNull();

      await run(now => {
        now.chooseStore(OFFER);
        now.chooseLine(1, MILK);
      });
      expect(review().store).toEqual(OFFER);
      expect(review().storeOffer).toBeNull();

      await addChosen();

      expect(checkIns()).toEqual([
        expect.objectContaining({
          storeId: 'store-label',
          receiptParseId: 'parse-1',
        }),
      ]);
      // The server's parse locates it: the phone's reading stays home.
      expect(checkIns()[0]).not.toHaveProperty('merchant');
    });

    it("offers the active list's shop once the device has read that it has no address", async () => {
      useStore.getState().setSelectedShoppingListId('list-1');
      const api = anApi()
        .fails(ReceiptResolutionDocument, OFFLINE)
        .answers(SearchStoresDocument, {
          storesConnection: {
            totalCount: 1,
            edges: [
              {
                node: {
                  ...OFFER,
                  address: null,
                  storeNumber: null,
                  chain: null,
                },
              },
            ],
          },
        });
      const { current, review } = await setup({
        api,
        matched: true,
        receipt: readByServer(),
        seed: [aShoppingList({ id: 'list-1', store: OFFER })],
      });
      expect(review().matchState).toBe('failed');
      // Its name alone: an address the device never read is not none.
      expect(review().storeOffer).toBeNull();

      // The store picker's search reads it, with no address.
      act(() => {
        current().search.setTerm('kroger');
      });
      await api.answered(SearchStoresDocument);

      expect(review().storeOffer).toEqual(OFFER);
    });

    it("offers the API's unlocated store when the device holds none, and never places it", async () => {
      const { current, review } = await setup({
        api: unplaced(),
        matched: true,
        receipt: readByServer(),
      });
      expect(review().matchState).toBe('done');

      expect(review().storeOffer).toEqual(OFFER);
      expect(review().store).toBeNull();
      expect(current().draft?.store).toBeUndefined();
      expect(review().proposedStoreName).toBe('Kroger');
    });

    // The check-in places a store with no place of its own where the receipt
    // says, so the line keeps saying it once the offer is taken.
    it("keeps the receipt's place on the line once the offered store is picked", async () => {
      const { review, run } = await setup({
        api: unplaced(),
        matched: true,
        receipt: readByServer({ printedStore: PRINTED }),
        seed: [KROGER_LABEL],
      });
      const printedPlace = { address: PRINTED.address, storeNumber: null };
      expect(review().storeOffer).toEqual(OFFER);
      expect(review().storeLocation).toEqual(printedPlace);

      await run(now => now.chooseStore(OFFER));

      expect(review().store).toEqual(OFFER);
      expect(review().storeLocation).toEqual(printedPlace);
    });

    it('offers none for a receipt read on the phone that names no place', async () => {
      const { review } = await setup({
        api: unplaced(),
        matched: true,
        receipt: readByServer({ parsedBy: 'device' }),
        seed: [KROGER_LABEL],
      });
      expect(review().matchState).toBe('done');

      expect(review().storeOffer).toBeNull();
    });

    // The API takes the merchant the phone read as read, so a check-in at the
    // household's own store places it at that address.
    it('offers it for a receipt read on the phone that names its address, and sends what the phone read', async () => {
      const { review, run, addChosen, checkIns } = await setup({
        api: unplaced(),
        matched: true,
        receipt: readByServer({ parsedBy: 'device', printedStore: PRINTED }),
      });
      expect(review().storeOffer).toEqual(OFFER);

      await run(now => {
        now.chooseStore(OFFER);
        now.chooseLine(1, MILK);
      });
      await addChosen();

      expect(checkIns()).toEqual([
        expect.objectContaining({ storeId: 'store-label', merchant: PRINTED }),
      ]);
      expect(checkIns()[0]).not.toHaveProperty('receiptParseId');
    });
  });

  describe('with the milk open on the shopping list', () => {
    /** Milk open on the active list; nothing has been bought from it yet. */
    const MILK_LINE = aListLine({
      id: 'sli-milk',
      name: 'Milk',
      itemId: 'cat-milk',
    });
    // Milk open on the list as `quantity` bottles: a counted unit, unlike a weight.
    const milkInBottles = (quantity: number) =>
      aListLine({ ...MILK_LINE, quantity, unit: 'btl', unitType: 'COUNT' });
    const theList = (milk: ShoppingListLineSeed = MILK_LINE) =>
      aShoppingList({ id: 'list-1', lines: [milk] });

    /** The review over the kitchen, with `milk` open on the list unless null. */
    const setupOnList = async ({
      milk = MILK_LINE,
      seed = [],
      ...options
    }: Options & { milk?: ShoppingListLineSeed | null } = {}) => {
      const opened = await setup({
        ...options,
        seed: [...seed, ...(milk ? [theList(milk)] : [])],
      });
      return {
        ...opened,
        /** Chooses lines, and finds the milk on its list line. */
        chooseOnList: async (
          choices: Record<number, ReceiptLineChoice | null>,
        ) => {
          await opened.choose(choices);
          expect(opened.review().rows[0]?.onList).toBe(true);
        },
      };
    };

    beforeEach(() => {
      useStore.getState().setSelectedShoppingListId('list-1');
    });

    it('offers the list line for a product as it is picked, before it is saved', async () => {
      const { review, run } = await setupOnList();
      await run(now => now.pickItem('cat-milk'));

      expect(review().listItemNameFor(1, MILK)).toBe('Milk');
      expect(
        review().listItemNameFor(1, { ...MILK, unitText: 'kg' }),
      ).toBeUndefined();
      expect(review().rows[0]?.onList).toBe(false);
    });

    it('ticks the list line off instead of adding the milk again', async () => {
      const api = anApi().holds(CreateReceiptCheckInDocument);
      const { current, review, chooseOnList, confirm, checkIns, sentLines } =
        await setupOnList({ api });
      await chooseOnList({ 1: MILK, 3: PICKED_BANANAS });
      expect(review().rows[1]?.onList).toBe(false);
      // The milk's list line is taken, so no other line is offered it.
      expect(review().listItemNameFor(1, MILK)).toBe('Milk');
      expect(review().listItemNameFor(3, MILK)).toBeUndefined();

      const added = await confirm();
      // Stamped moved on the device before the API answers.
      expect(current().milk?.purchaseInfo.movedToPantryAt).toEqual(
        expect.any(String),
      );
      await api.release(CreateReceiptCheckInDocument);
      await act(() => added.stocked);

      expect(checkIns()).toEqual([
        expect.objectContaining({ shoppingListId: 'list-1' }),
      ]);
      // Neither line names a unit and the pantry holds no milk: one package,
      // for the API to size, never 1 of a unit nobody named.
      expect(sentLines()).toEqual([
        expect.objectContaining({
          shoppingListItemId: 'sli-milk',
          stockAmount: { packages: { count: 1 } },
          totalPrice: usd(2.79),
        }),
        expect.not.objectContaining({ shoppingListItemId: expect.anything() }),
      ]);
      expect(current().draft?.added).toEqual([1, 3]);
    });

    it.each([
      {
        name: 'settles the milk ticked in the shop, so its stock lands once',
        milk: aListLine({ ...MILK_LINE, bought: true }),
        onList: true,
      },
      {
        name: 'adds the milk anew once the ticked line is already in the pantry',
        milk: aListLine({
          ...MILK_LINE,
          bought: true,
          stockedAt: '2026-12-01T10:00:00.000Z',
        }),
        onList: false,
      },
    ])('$name', async ({ milk, onList }) => {
      const { review, choose, addChosen, sentLines } = await setupOnList({
        milk,
      });
      await choose({ 1: MILK });
      expect(review().rows[0]?.onList).toBe(onList);

      await addChosen();

      expect(sentLines()[0]?.shoppingListItemId).toBe(
        onList ? 'sli-milk' : undefined,
      );
    });

    it('holds the add until the list lines have loaded', async () => {
      const { review, choose } = await setupOnList({ milk: null });
      await choose({ 1: MILK });

      expect(review().listLoading).toBe(true);
      act(() => {
        seedDevice(theList());
      });
      expect(review().listLoading).toBe(false);
    });

    it.each([
      {
        name: 'matches against the list the user still has when the selected one is gone',
        selected: 'list-gone',
        expected: { onList: true },
      },
      {
        name: 'says when the list is not on the device offline',
        isOffline: true,
        expected: { listState: 'offline', onList: false },
      },
    ])('$name', async ({ selected, isOffline, expected }) => {
      if (selected) useStore.getState().setSelectedShoppingListId(selected);
      if (isOffline)
        useStore.setState({ apiReachable: false, isOnline: false });
      const { review, choose } = await setupOnList(
        isOffline ? { milk: null } : {},
      );
      await choose({ 1: MILK });

      const { listState, listIncomplete, listLoading, rows } = review();
      expect({
        listState,
        listIncomplete,
        listLoading,
        onList: rows[0]?.onList,
      }).toMatchObject(expected);
    });

    it.each([
      { name: 'the list planned', milk: milkInBottles(2), quantity: 2 },
      {
        name: 'the tick in the shop recorded',
        milk: aListLine({ ...milkInBottles(2), purchase: { quantity: 3 } }),
        quantity: 3,
      },
    ])(
      'shows the amount $name for a bare count, and leaves the API to record it',
      async ({ milk, quantity }) => {
        const api = anApi().holds(CreateReceiptCheckInDocument);
        const { current, review, chooseOnList, confirm, sentLines } =
          await setupOnList({ api, milk });
        // The receipt printed only "1", which says nothing of how many bottles.
        await chooseOnList({ 1: MILK });
        expect(review().rows[0]?.fromList).toMatchObject({
          quantity,
          unitId: 'unit-btl',
        });

        const added = await confirm();

        expect(sentLines()).toEqual([
          expect.objectContaining({ shoppingListItemId: 'sli-milk' }),
        ]);
        expect(sentLines()[0]).not.toHaveProperty('stockAmount');
        // In the pantry before the API answers.
        expect(current().stacks).toEqual([
          expect.objectContaining({ quantity }),
        ]);
        await api.release(CreateReceiptCheckInDocument);
        await act(() => added.stocked);
      },
    );

    it('claims no amount from the list for a line filling an earlier purchase', async () => {
      const { review, chooseOnList } = await setupOnList({
        milk: milkInBottles(2),
      });
      await chooseOnList({
        1: {
          ...MILK,
          notStocked: true,
          existingPurchase: pickedPurchase('earlier-milk', 3),
        },
      });

      expect(review().rows[0]).not.toHaveProperty('fromList');
    });

    it('asks the amount of a count a counted list line cannot read, starting from the list', async () => {
      const api = anApi();
      const { review, chooseOnList, confirm } = await setupOnList({
        api,
        milk: milkInBottles(2),
      });
      // Three of what: bottles, or packs of them? Nothing is sent for it.
      await chooseOnList({ 1: { ...MILK, quantity: 3 } });

      await confirm();

      expect(api.requestsFor(CreateReceiptCheckInDocument)).toEqual([]);
      expect(review().rows[0]).toMatchObject({
        status: 'failed',
        failure: t('receipts.review.needsAmount', { amount: '2 btl' }),
        asked: { quantity: 2, unitId: 'unit-btl', unitText: 'btl' },
      });
      expect(review().rows[0]).not.toHaveProperty('fromList');
    });

    it('states a line no unit names as that many sold, whatever the pantry counts it in', async () => {
      const { chooseOnList, addChosen, sentLines } = await setupOnList({
        held: [
          {
            id: 'p1-milk',
            item: { id: 'cat-milk' },
            unit: { symbol: 'carton' },
          },
        ],
      });
      await chooseOnList({ 1: MILK });
      await addChosen();

      // One carton, or a crate of them? Only a stated size says.
      expect(sentLines()).toEqual([
        expect.objectContaining({ stockAmount: { packages: { count: 1 } } }),
      ]);
    });

    it('names a line the API cannot size, puts it back on the list, and adds the rest', async () => {
      const { current, review, statuses, stackNames, chooseOnList, addChosen } =
        await setupOnList({
          api: refusing(line => !!line.shoppingListItemId),
        });
      await chooseOnList({ 1: MILK, 3: PICKED_BANANAS });

      await addChosen();

      expect(stackNames()).toEqual(['Bananas']);
      expect(current().milk?.purchaseInfo.movedToPantryAt).toBeNull();
      expect(statuses()).toEqual(['failed', 'added']);
      expect(review().pendingCount).toBe(1);
    });

    it('counts a line kept out of the pantry as recorded, apart from the rest', async () => {
      const { review, choose, confirm } = await setupOnList();
      await choose({ 1: { ...MILK, notStocked: true } });
      expect(review().recordedCount).toBe(1);

      expect(await confirm()).toMatchObject({ sent: 1, recorded: 1, held: 0 });
    });

    it('ticks the list line of a line kept out of the pantry at once, and puts it back when refused', async () => {
      const api = refusing(() => true).holds(CreateReceiptCheckInDocument);
      const { current, chooseOnList, confirm, sentLines } = await setupOnList({
        api,
      });
      await chooseOnList({ 1: { ...MILK, notStocked: true } });

      const added = await confirm();

      expect(sentLines()).toEqual([
        expect.not.objectContaining({ pantryItemId: expect.anything() }),
      ]);
      // Bought, and not stamped as moved to the pantry.
      expect(current().milk?.purchaseInfo).toMatchObject({
        isPurchased: true,
        movedToPantryAt: null,
      });

      await api.release(CreateReceiptCheckInDocument);
      await act(() => added.stocked);
      expect(current().milk?.purchaseInfo.isPurchased).toBe(false);
    });

    it('adds a line on its own when the user keeps it off the list', async () => {
      const { review, choose, addChosen, checkIns, sentLines } =
        await setupOnList();
      await choose({ 1: { ...MILK, offList: true } });
      // Still offered, so the line can be put back on the list.
      expect(review().listItemNameFor(1, MILK)).toBe('Milk');
      expect(review().rows[0]?.onList).toBe(false);

      await addChosen();

      expect(checkIns()[0]).not.toHaveProperty('shoppingListId');
      expect(sentLines()).toEqual([
        expect.not.objectContaining({ shoppingListItemId: expect.anything() }),
      ]);
    });
  });

  // The check-in adds a receipt's new store on the server; the device shows it.
  describe('a store new to the household', () => {
    // The household's stores, each one a receipt added.
    const knowing = (storeIds: readonly string[]) =>
      storeIds.map(id =>
        aUsualStore({
          store: { id, name: id },
          addedVia: 'RECEIPT',
          lastUsedAt: '2026-10-20T12:00:00.000Z',
        }),
      );

    /** Confirms the lines the API is sure of, and waits for what it learned. */
    const confirmed = async ({ api = anApi(), ...options }: Options) => {
      const opened = await setup({
        matched: true,
        ...options,
        api: api.answers(ReceiptResolutionDocument, RESOLVED),
      });
      expect(opened.review().matchState).toBe('done');
      const { learned } = await opened.addChosen();
      return {
        ...opened,
        learned: await act(() => learned),
        storeIds: () =>
          (opened.current().usual ?? [])
            .flatMap(usual => (usual.store ? [usual.store.id] : []))
            .sort(),
      };
    };

    it("learns the receipt's store, and shows it among the household's", async () => {
      const { current, learned } = await confirmed({
        seed: knowing(['store-ge']),
      });

      expect(learned).toEqual({
        name: 'Kroger #412',
        undo: expect.any(Function),
      });
      expect(
        current().usual?.find(usual => usual.store?.id === 'store-27'),
      ).toMatchObject({ addedVia: 'RECEIPT' });
    });

    it("undoes the learned store, and the receipt's items stay in the pantry", async () => {
      const api = anApi().answers(RemoveUsualStoreDocument, {
        removeUsualStore: {
          __typename: 'RemoveUsualStorePayload',
          usualStores: [{ id: 'home-1:store-ge' }],
        },
      });
      const { learned, stackNames, storeIds } = await confirmed({
        api,
        seed: knowing(['store-ge']),
      });
      const added = stackNames();
      expect(added).toContain('Whole milk');

      await act(async () => {
        await learned?.undo();
      });

      expect(api.requestsFor(RemoveUsualStoreDocument).map(sentInput)).toEqual([
        { homeId: 'home-1', target: { storeId: 'store-27' } },
      ]);
      expect(storeIds()).toEqual(['store-ge']);
      expect(stackNames()).toEqual(added);
    });

    it.each([
      {
        when: 'when the check-in is refused whole',
        known: ['store-ge'],
        api: () =>
          anApi().answers(CreateReceiptCheckInDocument, {
            createReceiptCheckIn: {
              __typename: 'ValidationError',
              code: ErrorCode.ValidationFailed,
              message: 'Refused',
              issues: [{ path: 'storeId' }],
            },
          }),
      },
      { when: 'of a store the household already has', known: ['store-27'] },
      // An Undo then could remove a store the household already had.
      { when: "while the household's stores were never read", unread: true },
    ])('learns nothing $when', async ({ known = [], api, unread }) => {
      const { learned, storeIds, checkIns } = await confirmed({
        api: api?.(),
        seed: knowing(known),
        storesRead: !unread,
      });

      expect(checkIns()).toHaveLength(1);
      expect(learned).toBeNull();
      expect(storeIds()).toEqual(known);
    });

    it("dates the learned store's use by the receipt, as the API does", async () => {
      const { current, checkIns } = await confirmed({
        seed: knowing(['store-ge']),
      });

      const [sent] = checkIns();
      expect(
        current().usual?.find(usual => usual.store?.id === 'store-27'),
      ).toMatchObject({ lastUsedAt: sent?.purchasedAt });
    });

    it("keeps the shopper's own later use of the store", async () => {
      const { current } = await confirmed({
        seed: [
          ...knowing(['store-ge']),
          aUsualStore({
            home: null,
            store: { id: 'store-27', name: 'Kroger #412' },
            addedVia: 'RECEIPT',
            lastUsedAt: '2026-10-20T12:00:00.000Z',
          }),
        ],
      });

      expect(
        current().own?.find(usual => usual.store?.id === 'store-27'),
      ).toMatchObject({ lastUsedAt: '2026-10-20T12:00:00.000Z' });
    });

    it('learns a store the confirm adds, under the id it minted', async () => {
      const api = creatingStore(anApi(), CO_OP);
      const opened = await setup({
        api: api.answers(ReceiptResolutionDocument, proposing(CO_OP)),
        matched: true,
        seed: knowing(['store-ge']),
      });
      const { learned } = await opened.addChosen();

      const minted = String(
        api.requestsFor(CreateStoreDocument).map(sentInput)[0]?.id,
      );
      expect(await act(() => learned)).toMatchObject({ name: CO_OP.name });
      expect(
        (opened.current().usual ?? []).map(usual => usual.store?.id),
      ).toContain(minted);
    });
  });
});
