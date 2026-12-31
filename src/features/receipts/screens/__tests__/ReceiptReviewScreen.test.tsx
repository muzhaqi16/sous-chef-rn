'use no memo';
import React from 'react';
import { act, screen, userEvent } from '@testing-library/react-native';
import {
  CreateOutcome,
  ReceiptMatchConfidence,
  ReceiptMatchMethod,
} from '#graphql/generated/schemaTypes';
import { addDaysToKey } from '#domain/dateKey';
import {
  RecordPantryStockCheckDocument,
  StockCheckOfStacksDocument,
} from '#features/pantry/hooks/useStockCheck.generated';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { toastService } from '#services/toastService';
import { translateIn } from '#i18n';
import { useStore } from '#store';
import { TOUCH_TARGET_MIN } from '#theme/touchTarget';
import { CreateStoreFromPlaceDocument } from '#features/catalog/hooks/useCreateStoreFromPlace.generated';
import { RemoveUsualStoreDocument } from '#features/catalog/hooks/useUsualStoreWrites.generated';
import { GetUnitBySymbolDocument } from '#operations/item/unit.generated';
import { todayKey } from '#utils/dateUtils';
import { anAccount } from '#/test-utils/builders/account';
import { aHome } from '#/test-utils/builders/home';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { aReceipt, checkInAnswer } from '#/test-utils/builders/receipt';
import { counted } from '#/test-utils/countedEvents';
import {
  EdgeServer,
  renderOnDevice,
  standInText,
  type AnswerOf,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  theReference,
  unitIdOf,
  type ReferenceSeed,
} from '#/test-utils/builders/reference';
import { noShoppingLists } from '#/test-utils/builders/shoppingList';
import { aUsualStore, type StoreSeed } from '#/test-utils/builders/store';
import {
  lineChoice,
  parsedReceipt,
} from '../../__tests__/helpers/receiptFixtures';
import { CreateReceiptCheckInDocument } from '../../hooks/useReceiptCheckIn.generated';
import { ReceiptResolutionDocument } from '../../hooks/useReceiptMatches.generated';
import {
  useReceiptDraftStore,
  type ReceiptDraft,
} from '../../store/receiptDraftStore';
import { receiptsTestIDs } from '../../testIDs';
import { ReceiptReviewScreen } from '../ReceiptReviewScreen';
import {
  ReceiptFlowExitsProvider,
  type ReceiptFlowExits,
} from '#features/receipts/screens/ReceiptFlowExitsContext';

const t = translateIn('receipts');

/** The pantry tab, where a finished review leaves to. */
const PANTRY = standInText('Home', { screen: 'Pantry' });

type PrintedLine = Parameters<typeof parsedReceipt>[0][number];
type Resolved = AnswerOf<typeof ReceiptResolutionDocument>;

/** An item line as printed, at the price printed for it. */
const item = (
  product: string,
  lineTotal?: number,
  more: Partial<PrintedLine> = {},
): PrintedLine => ({
  rawText: product,
  kind: 'item',
  product,
  ...(lineTotal === undefined ? {} : { lineTotal }),
  ...more,
});
/** A saving taken off the line at `index`. */
const off = (index: number, amount: number): PrintedLine => ({
  rawText: `SAVINGS ${amount}-`,
  kind: 'discount',
  lineTotal: -amount,
  appliesToIndex: index,
});

/** A Giant Eagle receipt of `lines`, read and kept for review. */
const receipt = (lines: PrintedLine[], draft: Partial<ReceiptDraft> = {}) =>
  aReceipt({
    parsed: parsedReceipt(lines, 'giant eagle'),
    purchasedOn: '2026-10-15',
    ...draft,
  });

const GIANT_EAGLE = { id: 'store-1', name: 'Giant Eagle' };
const NOWHERE = { address: null, storeNumber: null };
const MILK = lineChoice({ price: 2.79 });
const BREAD = lineChoice({
  itemId: 'cat-bread',
  itemName: 'Bread',
  price: 1.99,
});
const TABLECLOTH = lineChoice({
  itemId: 'cat-tablecloth',
  itemName: 'Tablecloth',
  price: 4.96,
  notStocked: true,
});
/** Milk and bread, both chosen. */
const milkAndBread = (draft: Partial<ReceiptDraft> = {}) =>
  receipt([item('MILK', 2.79), item('BREAD', 1.99)], {
    choices: { 0: MILK, 1: BREAD },
    ...draft,
  });

/** The API places the receipt at Giant Eagle, matching none of its lines. */
const atGiantEagle = (
  resolved: Partial<Resolved['receiptResolution']> = {},
): Resolved => ({
  receiptResolution: {
    store: { ...GIANT_EAGLE, ...NOWHERE },
    lines: [],
    proposedStore: null,
    completableStore: null,
    storeChoices: [],
    ...resolved,
  },
});

/** The API: it records every check-in line and knows no unit the device does not. */
const anApi = (resolved: Resolved = atGiantEagle()) =>
  new EdgeServer()
    .answers(ReceiptResolutionDocument, resolved)
    .answersFrom(CreateReceiptCheckInDocument, checkInAnswer())
    .answers(GetUnitBySymbolDocument, { unitBySymbol: null });

const anExit = (): jest.Mocked<ReceiptFlowExits> => ({
  toReview: jest.fn(),
  close: jest.fn(),
  added: jest.fn(),
  finished: jest.fn(),
});

/** The arguments `fn` is next called with. */
const nextCall = <A extends unknown[]>(fn: jest.MockInstance<void, A>) =>
  new Promise<A>(resolve => {
    fn.mockImplementationOnce((...args: A) => resolve(args));
  });

/** The review has been left: its receipt is closed, or gone. */
const closed = () => {
  const { draft } = useReceiptDraftStore.getState();
  return !draft || !!draft.checkIn?.closed;
};

interface Options {
  api?: EdgeServer;
  exits?: ReceiptFlowExits;
  /** The household's Giant Eagle as the device holds it; null, none held. */
  heldStore?: StoreSeed | null;
  /** Whether the device holds the account's lists. */
  listsHeld?: boolean;
  /** Waits for the matcher's answer, or its failure. */
  matched?: boolean;
  /** Units the device holds beside those its rows name. */
  units?: ReferenceSeed['units'];
  /** What the pantry already holds. */
  stock?: readonly PantryItemSeed[];
  /** Whether the build checks stock at all. */
  stockChecks?: boolean;
}

/**
 * The review of `scanned` in the Kitchen Pantry, on a device signed in as
 * user-1 whose household already shops at Giant Eagle.
 */
async function openReview(
  scanned: Seed,
  {
    api = anApi(),
    exits,
    heldStore = GIANT_EAGLE,
    listsHeld = true,
    matched = true,
    units,
    stock = [],
    stockChecks = true,
  }: Options = {},
) {
  const review = <ReceiptReviewScreen />;
  const view = renderOnDevice(
    exits ? (
      <ReceiptFlowExitsProvider actions={exits}>
        {review}
      </ReceiptFlowExitsProvider>
    ) : (
      review
    ),
    {
      // Opened over the app's tabs, as the receipts flow is.
      route: { name: 'Receipts' },
      from: { name: 'Home' },
      seed: [
        anAccount({ id: 'user-1', settings: { preferredCurrency: 'USD' } }),
        aHome({ id: 'home-1', pantries: ['p1'] }),
        aPantry({
          id: 'p1',
          name: 'Kitchen Pantry',
          homeId: 'home-1',
          selected: true,
          items: stock,
        }),
        ...(listsHeld ? [noShoppingLists] : []),
        ...(heldStore ? [aUsualStore({ store: heldStore })] : []),
        ...(units ? [theReference({ units })] : []),
        scanned,
      ],
      buildFlags: { pantryTrackingFoundation: stockChecks },
      link: api.link,
    },
  );
  if (matched) await api.answered(ReceiptResolutionDocument);
  return view;
}

const pressAdd = () =>
  userEvent.setup().press(screen.getByTestId(receiptsTestIDs.reviewAdd));

let before: Partial<ReturnType<typeof useStore.getState>> = {};

beforeEach(() => {
  jest.clearAllMocks();
  const { apiReachable, isOnline } = useStore.getState();
  before = { apiReachable, isOnline };
});

afterEach(() => {
  useStore.setState(before);
});

describe('ReceiptReviewScreen, a list it could not read', () => {
  it('says the list is not on the device offline, offering to read it again, the lines in place', async () => {
    useStore.setState({ apiReachable: false, isOnline: false });
    await openReview(receipt([item('MILK')], { choices: { 0: MILK } }), {
      listsHeld: false,
      matched: false,
    });

    expect(screen.getByText('Whole milk')).toBeTruthy();
    expect(screen.getByText(t('errors.notAvailableOffline'))).toBeTruthy();
    expect(screen.getByText(t('labels.tryAgain'))).toBeTruthy();
  });

  it('says nothing while the list was read', async () => {
    await openReview(receipt([item('MILK')], { choices: { 0: MILK } }));

    expect(screen.queryByText(t('labels.tryAgain'))).toBeNull();
  });
});

describe('ReceiptReviewScreen rows', () => {
  it('shows what a coupon took off beside the price paid', async () => {
    await openReview(
      receipt([item('MAYONNAISE AC', 7.49), off(0, 1)], {
        choices: { 0: lineChoice({ itemName: 'Mayonnaise', price: 6.49 }) },
      }),
    );

    expect(screen.getByText('$6.49')).toBeTruthy();
    expect(screen.getByText('$1.00 off')).toBeTruthy();
  });

  it('shows a line its discount made free as free', async () => {
    await openReview(
      receipt([item('BOGO CHIPS', 3.99), off(0, 3.99)], {
        choices: { 0: lineChoice({ itemName: 'Chips', price: 0 }) },
      }),
    );

    expect(screen.getByText('Free')).toBeTruthy();
    expect(screen.getByText('$3.99 off')).toBeTruthy();
  });

  it('says a line is not for the pantry', async () => {
    await openReview(
      receipt([item('PAPER TOWELS', 5.99)], {
        choices: {
          0: lineChoice({
            itemName: 'Paper towels',
            price: 5.99,
            notStocked: true,
          }),
        },
      }),
    );

    expect(
      screen.getByText(/PAPER TOWELS · 1 · not for the pantry/),
    ).toBeTruthy();
  });

  // A receipt is a document: what it printed stays printed, whatever unit
  // system the reader keeps; the account reads metric.
  it('keeps a weighed line as printed for a metric user', async () => {
    await openReview(
      receipt([item('BANANAS', 0.88, { quantity: 1.52, unit: 'lb' })], {
        choices: {
          0: lineChoice({
            itemName: 'Bananas',
            price: 0.88,
            quantity: 1.52,
            unitText: 'lb',
          }),
        },
      }),
    );

    expect(screen.getByText(/BANANAS · 1\.52 lb/)).toBeTruthy();
  });

  // The API shows a pound as a number and a cup in cooking fractions.
  it('writes each amount in the notation of the unit it names', async () => {
    await openReview(
      receipt(
        [
          item('BANANAS', 0.74, { quantity: 1.5, unit: 'lb' }),
          item('ZUCCHINI', 3.59),
          item('FLOUR', 2.49),
        ],
        {
          choices: {
            0: lineChoice({
              itemName: 'Bananas',
              price: 0.74,
              quantity: 1.5,
              unitText: 'lb',
            }),
            1: lineChoice({
              itemId: 'cat-zucchini',
              itemName: 'Zucchini',
              price: 3.59,
              quantity: 1.5,
              unitId: unitIdOf('lb'),
              unitText: 'lb',
            }),
            2: lineChoice({
              itemId: 'cat-flour',
              itemName: 'Flour',
              price: 2.49,
              quantity: 1.5,
              unitId: unitIdOf('cup'),
              unitText: 'cup',
            }),
          },
        },
      ),
      {
        units: [
          { id: unitIdOf('lb'), symbol: 'lb', isDisplayedAsFraction: false },
          { id: unitIdOf('cup'), symbol: 'cup', isDisplayedAsFraction: true },
        ],
      },
    );

    expect(screen.getByText(/BANANAS · 1\.5 lb/)).toBeTruthy();
    expect(screen.getByText(/ZUCCHINI · 1\.5 lb/)).toBeTruthy();
    expect(screen.getByText(/FLOUR · 1 1\/2 cups/)).toBeTruthy();
  });

  // The API names the known unit a printed one stands for; the line reads it
  // in the app's copy until the user types a unit of their own.
  it('shows a printed unit as the unit it names, else as printed', async () => {
    const piece = { symbol: 'pc' };
    await openReview(
      receipt(
        [
          item('TOMATOES', undefined, { unit: 'PCS', measureUnit: piece }),
          item('BASIL', undefined, { unit: 'bnch' }),
          item('ONIONS', undefined, { unit: 'pc', measureUnit: piece }),
        ],
        {
          choices: {
            0: lineChoice({ quantity: 2, unitText: 'PCS' }),
            1: lineChoice({ quantity: 1, unitText: 'bnch' }),
            2: lineChoice({ quantity: 3, unitText: 'kg' }),
          },
        },
      ),
    );

    expect(screen.getByText(/TOMATOES · 2 pc/)).toBeTruthy();
    expect(screen.getByText(/BASIL · 1 bnch/)).toBeTruthy();
    expect(screen.getByText(/ONIONS · 3 kg/)).toBeTruthy();
  });

  it('shows packages as how many, each holding what', async () => {
    const fluidOunce = { symbol: 'fl oz' };
    await openReview(
      receipt(
        [
          item('WHOLE MILK', undefined, {
            packages: {
              count: 1,
              size: { quantity: 64, unit: 'fl oz', measureUnit: fluidOunce },
            },
          }),
          item('OAT MILK'),
        ],
        {
          choices: {
            0: lineChoice({
              quantity: 1,
              packageSize: { quantity: 64, unitId: null, unitText: 'fl oz' },
            }),
            1: lineChoice({
              quantity: 2,
              packageSize: { quantity: 1, unitId: 'unit-l', unitText: 'L' },
            }),
          },
        },
      ),
    );

    expect(screen.getByText(/WHOLE MILK · 1 x 64 fl oz/)).toBeTruthy();
    expect(screen.getByText(/OAT MILK · 2 x 1 L/)).toBeTruthy();
  });
});

describe('ReceiptReviewScreen Add', () => {
  it('goes to the pantry as soon as the lines are shown there, without waiting on the API', async () => {
    const api = anApi().holds(CreateReceiptCheckInDocument);
    await openReview(milkAndBread(), { api });

    await pressAdd();
    await api.receives(CreateReceiptCheckInDocument);

    expect(toastService.success).toHaveBeenCalledWith(
      'Added 2 items to Kitchen Pantry',
    );
    expect(screen.getByText(PANTRY)).toBeVisible();
    await api.release(CreateReceiptCheckInDocument);
  });

  it("says a new store joined the household's, behind the items' toast, with Undo", async () => {
    const api = anApi().answers(RemoveUsualStoreDocument, {
      removeUsualStore: {
        __typename: 'RemoveUsualStorePayload',
        usualStores: [],
      },
    });
    // The household has never shopped at Giant Eagle.
    await openReview(milkAndBread(), { api, heldStore: null });
    const learned = nextCall(jest.mocked(toastService.info));

    await pressAdd();
    const [message, options] = await act(() => learned);

    expect(toastService.success).toHaveBeenCalledWith(
      'Added 2 items to Kitchen Pantry',
    );
    expect(message).toBe('Giant Eagle is now one of your stores');
    expect(options?.action?.label).toBe('Undo');
    act(() => {
      options?.action?.onPress();
    });
    await api.answered(RemoveUsualStoreDocument);
    expect(
      api
        .requestsFor(RemoveUsualStoreDocument)
        .map(variables => variables.input),
    ).toEqual([{ homeId: 'home-1', target: { storeId: 'store-1' } }]);
  });

  it('counts for a borrowing flow only what the check-in kept', async () => {
    const exits = anExit();
    const api = anApi().answersFrom(
      CreateReceiptCheckInDocument,
      checkInAnswer({ refuses: line => line.item.id === 'cat-bread' }),
    );
    await openReview(milkAndBread(), { api, exits });
    const reported = nextCall(exits.added);

    await pressAdd();

    expect(await act(() => reported)).toEqual([1]);
  });

  it('reports what it added and finishes through a borrowing flow’s exits', async () => {
    const exits = anExit();
    await openReview(milkAndBread(), { exits });
    const reported = nextCall(exits.added);

    await pressAdd();

    expect(await act(() => reported)).toEqual([2]);
    expect(exits.finished).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(PANTRY)).toBeNull();
  });

  it('leaves the receipt once, when the review is gone, however often it changes while open', async () => {
    const api = anApi();
    // A borrowing flow's exit leaves the review mounted, as a pop's transition
    // does on a device.
    const exits = anExit();
    const view = await openReview(milkAndBread(), { api, exits });

    await pressAdd();
    // The check-in settling re-renders the closing review.
    await api.answered(CreateReceiptCheckInDocument);
    view.rerender(
      <ReceiptFlowExitsProvider actions={exits}>
        <ReceiptReviewScreen />
      </ReceiptFlowExitsProvider>,
    );

    expect(closed()).toBe(false);
    view.unmount();
    expect(closed()).toBe(true);
    expect(counted('receipt_review_left')).toEqual([]);
  });

  it('stays on the review while a line still lacks something', async () => {
    const api = anApi();
    // A unit nobody knows: the line waits for one.
    await openReview(
      milkAndBread({
        choices: { 0: MILK, 1: { ...BREAD, unitText: 'flagon' } },
      }),
      { api },
    );

    await pressAdd();
    await api.answered(CreateReceiptCheckInDocument);

    expect(toastService.success).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(PANTRY)).toBeNull();
  });

  it('stays on the review while a line has no product, keeping it for later', async () => {
    const api = anApi();
    const view = await openReview(
      receipt([item('MILK', 2.79), item('GV EYES', 4.48)], {
        choices: { 0: MILK },
      }),
      { api },
    );

    await pressAdd();
    await api.answered(CreateReceiptCheckInDocument);

    expect(screen.getByText('GV EYES')).toBeTruthy();
    expect(screen.queryByText(PANTRY)).toBeNull();
    view.unmount();
    expect(closed()).toBe(false);
  });

  it("names the API's guess on a line it leaves to choose, and counts it out", async () => {
    const potatoes = { id: 'cat-potatoes', name: 'Russet potatoes' };
    await openReview(
      receipt([item('MILK', 2.79), item('A-POTATO RUSSET ORG 3 LB')], {
        choices: { 0: MILK },
      }),
      {
        api: anApi(
          atGiantEagle({
            lines: [
              {
                clientId: '1',
                matchConfidence: ReceiptMatchConfidence.Low,
                best: { method: ReceiptMatchMethod.Search, item: potatoes },
                candidates: [{ item: potatoes }],
              },
            ],
          }),
        ),
      },
    );

    expect(
      screen.getByText(
        'Suggestion: Russet potatoes. Tap to choose the product.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('A-POTATO RUSSET ORG 3 LB')).toBeTruthy();
    expect(screen.getByText('Add 1 item to the pantry')).toBeTruthy();
  });

  it('says apart what went to the pantry and what was only recorded', async () => {
    const api = anApi();
    await openReview(
      receipt([item('MILK', 2.79), item('TABLECLOTH', 4.96)], {
        choices: { 0: MILK, 1: TABLECLOTH },
      }),
      { api },
    );

    expect(screen.getByText('Add 1 item, record 1')).toBeTruthy();
    expect(screen.getByText('1 item will be added')).toBeTruthy();
    expect(screen.getByText('1 line will be recorded, not added')).toBeTruthy();
    await pressAdd();
    await api.answered(CreateReceiptCheckInDocument);

    expect(toastService.success).toHaveBeenCalledWith(
      'Added 1 item to Kitchen Pantry, recorded 1',
    );
  });

  it('never calls a recorded line added, once it has gone in', async () => {
    await openReview(
      receipt([item('MILK', 2.79), item('TABLECLOTH', 4.96)], {
        choices: { 0: MILK, 1: TABLECLOTH },
        added: [0, 1],
      }),
    );

    expect(screen.getByText('1 item already added')).toBeTruthy();
    expect(screen.getByText('1 line already recorded')).toBeTruthy();
    expect(screen.getByText('Recorded')).toBeTruthy();
  });

  it('reports only what reached the pantry to a borrowing flow', async () => {
    const exits = anExit();
    await openReview(
      receipt([item('MILK', 2.79), item('TABLECLOTH', 4.96)], {
        choices: { 0: MILK, 1: TABLECLOTH },
      }),
      { exits },
    );
    const reported = nextCall(exits.added);

    await pressAdd();

    expect(await act(() => reported)).toEqual([1]);
  });

  it('leaves once every other line was left out by the user', async () => {
    const api = anApi();
    await openReview(
      receipt([item('MILK', 2.79), item('GV EYES', 4.48)], {
        choices: { 0: MILK, 1: null },
      }),
      { api },
    );

    await pressAdd();
    await api.answered(CreateReceiptCheckInDocument);

    expect(screen.getByText(PANTRY)).toBeVisible();
  });

  it('finishes with the open lines left behind, once nothing is left to add', async () => {
    const api = anApi();
    const view = await openReview(
      receipt([item('MILK', 2.79), item('GV EYES', 4.48)], {
        choices: { 0: MILK },
        added: [0],
      }),
      { api },
    );

    expect(screen.getByText('Finish without 1 line')).toBeTruthy();
    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewFinish));

    expect(api.requestsFor(CreateReceiptCheckInDocument)).toEqual([]);
    expect(screen.getByText(PANTRY)).toBeVisible();
    view.unmount();
    expect(closed()).toBe(true);
  });

  it('ends with Done once the last open line is left out, nothing discarded', async () => {
    const view = await openReview(
      receipt([item('MILK', 2.79), item('GV EYES', 4.48)], {
        choices: { 0: MILK, 1: null },
        added: [0],
      }),
    );

    expect(screen.queryByText('Choose the items to add')).toBeNull();
    expect(screen.getByText(t('labels.done'))).toBeTruthy();
    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewFinish));

    expect(screen.getByText(PANTRY)).toBeVisible();
    view.unmount();
    expect(closed()).toBe(true);
  });

  it('counts lines a failed match left open among those it finishes without', async () => {
    await openReview(
      receipt([item('MILK', 2.79), item('GV EYES', 4.48), item('TOWEL', 1.5)], {
        choices: { 0: MILK },
        added: [0],
      }),
      {
        api: anApi().fails(
          ReceiptResolutionDocument,
          new Error('Network request failed'),
        ),
      },
    );

    expect(screen.getByText('Finish without 2 lines')).toBeTruthy();
  });

  it('offers no finish while a match is still running', async () => {
    await openReview(
      receipt([item('MILK', 2.79), item('GV EYES', 4.48)], {
        choices: { 0: MILK },
        added: [0],
      }),
      {
        api: anApi().holds(ReceiptResolutionDocument),
        matched: false,
      },
    );

    expect(screen.queryByTestId(receiptsTestIDs.reviewFinish)).toBeNull();
  });

  it('offers no finish before anything went in, and counts as left if closed then', async () => {
    const view = await openReview(receipt([item('GV EYES', 4.48)]));

    expect(screen.queryByTestId(receiptsTestIDs.reviewFinish)).toBeNull();
    expect(screen.getByText('Choose the items to add')).toBeTruthy();
    expect(counted('receipt_review_left')).toEqual([]);
    view.unmount();
    expect(counted('receipt_review_reached')).toEqual([{ lines: 1 }]);
    expect(counted('receipt_review_left')).toEqual([{ lines: 1 }]);
    expect(counted('receipt_checked_in')).toEqual([]);
  });

  it('never says a line went to the pantry when none did', async () => {
    const api = anApi();
    await openReview(
      receipt([item('TABLECLOTH', 4.96)], { choices: { 0: TABLECLOTH } }),
      { api },
    );

    expect(screen.getByText('Record 1 line')).toBeTruthy();
    await pressAdd();
    await api.answered(CreateReceiptCheckInDocument);

    expect(toastService.success).toHaveBeenCalledWith('Recorded 1 line');
  });
});

describe('ReceiptReviewScreen store', () => {
  const milk = () => receipt([item('MILK', 2.79)], { choices: { 0: MILK } });
  /** The household's Giant Eagle, held where the API also places it. */
  const placedAt = (where: Pick<StoreSeed, 'address' | 'storeNumber'>) => ({
    api: anApi(
      atGiantEagle({ store: { ...GIANT_EAGLE, ...NOWHERE, ...where } }),
    ),
    heldStore: { ...GIANT_EAGLE, ...where },
  });

  it('says which branch of the chain it is, and opens the store field from it', async () => {
    await openReview(
      milk(),
      placedAt({ address: '100 Main St, Springfield', storeNumber: '42' }),
    );

    const where = screen.getByTestId(receiptsTestIDs.reviewStoreWhere);
    expect(where).toHaveTextContent('100 Main St, Springfield');
    // A caption-height line in a whole target, inside the header's bounds.
    expect(where).toHaveStyle({ minHeight: TOUCH_TARGET_MIN });
    expect(where).not.toHaveProp('hitSlop');
    expect(where).toHaveProp('accessibilityHint', 'Changes the store');
    expect(screen.queryByTestId(receiptsTestIDs.reviewStore)).toBeNull();

    await userEvent.setup().press(where);

    expect(screen.getByTestId(receiptsTestIDs.reviewStore)).toBeTruthy();
  });

  it('names the branch by its number when no address is on file', async () => {
    await openReview(milk(), placedAt({ address: null, storeNumber: '42' }));

    expect(
      screen.getByTestId(receiptsTestIDs.reviewStoreWhere),
    ).toHaveTextContent('Store #42');
  });

  it('says nothing of where the store is when nothing is known', async () => {
    await openReview(milk(), placedAt(NOWHERE));

    expect(screen.queryByTestId(receiptsTestIDs.reviewStoreWhere)).toBeNull();
  });

  it("offers the unlocated store, saying it takes the receipt's address, and picks it on a tap", async () => {
    const offered = { id: 'store-label', name: 'Giant Eagle (home)' };
    const api = anApi(
      atGiantEagle({
        store: null,
        proposedStore: {
          name: 'Giant Eagle',
          address: '1 Penn Ave',
          storeNumber: null,
          chain: null,
        },
        completableStore: offered,
      }),
    );
    // Read by the server, whose reading locates the store it is checked in at.
    await openReview(
      receipt([item('MILK', 2.79)], {
        choices: { 0: MILK },
        parsedBy: 'server',
        parseId: 'parse-1',
      }),
      { api, heldStore: null },
    );

    const offer = screen.getByTestId(receiptsTestIDs.reviewStoreOffer);
    expect(offer).toHaveTextContent(/Giant Eagle \(home\)/);
    expect(offer).toHaveTextContent(/Adds this receipt's address/);

    await userEvent.setup().press(screen.getByText('Giant Eagle (home)'));

    // Picked: offered no more, and the lines are matched at that store.
    expect(screen.queryByTestId(receiptsTestIDs.reviewStoreOffer)).toBeNull();
    await api.receives(ReceiptResolutionDocument, 2);
    expect(api.requestsFor(ReceiptResolutionDocument)[1]).toEqual({
      input: expect.objectContaining({ storeId: 'store-label' }),
    });
  });

  it('asks which place the printed address is, with its credit, and picks one on a tap', async () => {
    const credit = '© OpenStreetMap contributors';
    const place = {
      name: 'Giant Eagle',
      credit,
      storeNumber: null,
      chain: null,
    };
    const api = anApi(
      atGiantEagle({
        storeChoices: [
          { ...place, placeId: 'osm-1', address: '1 Penn Ave' },
          { ...place, placeId: 'osm-2', address: '9 Penn Ave' },
        ],
      }),
    ).answers(CreateStoreFromPlaceDocument, {
      createStoreFromPlace: {
        __typename: 'CreateStorePayload',
        outcome: CreateOutcome.Created,
        store: { id: 'store-penn', name: 'Giant Eagle' },
      },
    });
    await openReview(milk(), { api });

    expect(screen.getByText('Which store was it?')).toBeTruthy();
    expect(screen.getByText('1 Penn Ave')).toBeTruthy();
    // One credit for the places it names, however many there are.
    expect(screen.getAllByText(credit)).toHaveLength(1);

    await userEvent.setup().press(screen.getByText('9 Penn Ave'));

    await api.answered(CreateStoreFromPlaceDocument);
    expect(
      api
        .requestsFor(CreateStoreFromPlaceDocument)
        .map(variables => variables.input),
    ).toEqual([expect.objectContaining({ placeId: 'osm-2' })]);
  });

  it('offers no store when there is none to complete', async () => {
    await openReview(milk());

    expect(screen.queryByTestId(receiptsTestIDs.reviewStoreOffer)).toBeNull();
    expect(screen.queryByText("Adds this receipt's address")).toBeNull();
  });
});

describe('ReceiptReviewScreen, the old food', () => {
  const daysAgo = (days: number) => addDaysToKey(todayKey(), -days);
  const noonOf = (day: string) => `${day}T12:00:00.000Z`;

  /** Food the pantry holds, of another product than the receipt's. */
  interface OldFood {
    /** The food it is; the one it goes by unless said. */
    of?: string;
    /** How many days ago it was bought, and last touched. */
    bought: number;
    /** How many days ago its date passed; undated unless said. */
    passed?: number;
    /** How many days ago somebody last checked it; never unless said. */
    checked?: number;
  }
  type Pantry = Readonly<Record<string, OldFood>>;

  const stackOf = (food: string) => `old-${food}`;
  const stockOf = (pantry: Pantry) =>
    Object.entries(pantry).map(([food, { of = food, bought, passed }]) => {
      const arrivedAt = noonOf(daysAgo(bought));
      return aPantryItem({
        id: stackOf(food),
        name: `Old ${food}`,
        foodId: `food-${of}`,
        createdAt: arrivedAt,
        ...(passed !== undefined && { expiresOn: daysAgo(passed) }),
        batches: [
          aPantryItemBatch({
            id: `batch-${food}`,
            purchasedOn: arrivedAt,
            createdAt: arrivedAt,
          }),
        ],
      });
    });

  /** A check recorded, `left` of each food it answered for. */
  const recorded = (
    left: Readonly<Record<string, number>>,
  ): AnswerOf<typeof RecordPantryStockCheckDocument> => ({
    recordPantryStockCheck: {
      __typename: 'RecordPantryStockCheckPayload',
      pantry: {
        id: 'p1',
        homeId: 'home-1',
        name: 'Kitchen Pantry',
        stockToConfirm: [],
      },
      results: Object.entries(left).map(([food, value]) => ({
        pantryItemId: stackOf(food),
        didSucceed: true,
        failure: null,
        pantryItem: {
          id: stackOf(food),
          version: 2,
          itemName: `Old ${food}`,
          quantity: { value },
          heldQuantity: { value, unitId: 'unit-pc' },
        },
      })),
    },
  });

  /** The API, which knows what food each line is and doubts what `pantry` holds. */
  const anApiOf = (foods: readonly string[], pantry: Pantry) =>
    anApi(
      atGiantEagle({
        lines: foods.map((food, index) => ({
          clientId: `${index}`,
          matchConfidence: ReceiptMatchConfidence.High,
          best: {
            method: ReceiptMatchMethod.Search,
            item: { id: `new-${food}`, name: food, rootId: `food-${food}` },
          },
          candidates: [],
        })),
      }),
    ).answersFrom(StockCheckOfStacksDocument, ({ ids }) => ({
      pantryItemsByIds: Object.entries(pantry)
        .filter(([food]) => [ids].flat().includes(stackOf(food)))
        .map(([food, { bought, passed, checked = bought }]) => ({
          id: stackOf(food),
          version: 1,
          stockConfidence: {
            level: 'LOW' as const,
            reasons:
              passed !== undefined && checked > passed
                ? ['PAST_EXPIRY' as const]
                : [],
            lastConfirmedAt: noonOf(daysAgo(checked)),
          },
        })),
    }));

  /** The review of a receipt of `foods`, the pantry holding `pantry`. */
  const buyAgain = async (
    foods: readonly string[],
    pantry: Pantry,
    {
      choices = {},
      purchasedOn = todayKey(),
      ...options
    }: Options & Pick<Partial<ReceiptDraft>, 'choices' | 'purchasedOn'> = {},
  ) => {
    const api = anApiOf(foods, pantry);
    const view = await openReview(
      receipt(
        foods.map(food => item(food, 1)),
        {
          purchasedOn,
          choices: {
            ...foods.map(food =>
              lineChoice({ itemId: `new-${food}`, itemName: food, price: 1 }),
            ),
            ...choices,
          },
        },
      ),
      { api, stock: stockOf(pantry), ...options },
    );
    return { api, view, user: userEvent.setup() };
  };

  const card = () => screen.queryByTestId(pantryTestIDs.stockCheckEntry);
  const answer = (food: string, given: 'STILL_HAVE' | 'USED_UP') =>
    screen.getByTestId(pantryTestIDs.stockCheckAnswer(stackOf(food), given));
  const MILK_PAST_DATE = { milk: { bought: 20, passed: 3 } };

  it('asks about what a line buys again, whatever its brand, once it is past its date or long untouched', async () => {
    const { api } = await buyAgain(
      ['milk', 'flour', 'eggs', 'butter', 'beans', 'rice', 'yogurt'],
      {
        milk: { bought: 40, passed: 3 },
        flour: { bought: 60 },
        // In date, and lately bought.
        eggs: { bought: 12, passed: -5 },
        // Found since its date passed.
        butter: { bought: 40, passed: 9, checked: 2 },
        beans: { bought: 60, checked: 2 },
        rice: { bought: 60 },
        // Newer than the receipt.
        yogurt: { bought: 5, passed: 1 },
        // On no line.
        salt: { bought: 90 },
      },
      {
        purchasedOn: daysAgo(8),
        choices: { 5: lineChoice({ itemId: 'new-rice', notStocked: true }) },
      },
    );
    await api.answered(StockCheckOfStacksDocument);

    expect(card()).toHaveTextContent(
      'Are the old ones gone?Old milk, Old flour',
    );
  });

  it('reads up to 100 of them, as the API refuses more, and asks about every one past its date', async () => {
    const cartons = Array.from({ length: 101 }, (_, index) => [
      `milk ${index}`,
      { of: 'milk', bought: 20, passed: 3 },
    ]);
    const { api } = await buyAgain(['milk'], Object.fromEntries(cartons));
    await api.answered(StockCheckOfStacksDocument);

    const [read] = api.requestsFor(StockCheckOfStacksDocument);
    expect(read?.ids).toHaveLength(100);
    expect(card()).toHaveTextContent(/ and 100 more$/);
  });

  it('takes one row for any number of foods, and asks about five at a time', async () => {
    const foods = ['milk', 'eggs', 'spinach', 'cream', 'ham', 'rice', 'flour'];
    const pantry = Object.fromEntries(
      foods.map((food, index) => [
        food,
        index < 5 ? { bought: 50 - index, passed: 3 } : { bought: 60 - index },
      ]),
    );
    const { api, user } = await buyAgain(foods, pantry);
    api.answers(
      RecordPantryStockCheckDocument,
      recorded({ milk: 0, eggs: 1, spinach: 1, cream: 1, ham: 1 }),
    );
    await api.answered(StockCheckOfStacksDocument);
    expect(card()).toHaveTextContent(
      'Are the old ones gone?Old milk and 6 more',
    );

    await user.press(screen.getByText(/Old milk/));
    expect(
      foods.filter(food =>
        screen.queryByTestId(pantryTestIDs.stockCheckRow(stackOf(food))),
      ),
    ).toEqual(foods.slice(0, 5));
    await user.press(answer('milk', 'USED_UP'));
    for (const food of foods.slice(1, 5)) {
      await user.press(answer(food, 'STILL_HAVE'));
    }
    await user.press(screen.getByTestId(pantryTestIDs.stockCheckSave));
    await api.answered(RecordPantryStockCheckDocument);

    expect(card()).toHaveTextContent(
      'Are the old ones gone?Old rice, Old flour',
    );
    expect(screen.getByText('Add 7 items to the pantry')).toBeVisible();
    expect(counted('receipt_stock_check_shown')).toEqual([{ foods: 7 }]);
    expect(counted('receipt_stock_check_saved')).toEqual([
      { foods_checked: 5, foods_gone: 1 },
    ]);
  });

  it('records an answer about the old food alone, before the receipt is added', async () => {
    const { api, user } = await buyAgain(['milk'], MILK_PAST_DATE);
    api.answers(RecordPantryStockCheckDocument, recorded({ milk: 0 }));
    await api.answered(StockCheckOfStacksDocument);

    await user.press(screen.getByText(/Old milk/));
    await user.press(answer('milk', 'USED_UP'));
    await user.press(screen.getByTestId(pantryTestIDs.stockCheckSave));
    await api.answered(RecordPantryStockCheckDocument);
    expect(card()).toBeNull();
    expect(api.requestsFor(CreateReceiptCheckInDocument)).toEqual([]);

    await pressAdd();
    await api.answered(CreateReceiptCheckInDocument);

    expect(api.requestsFor(RecordPantryStockCheckDocument)).toMatchObject([
      {
        input: {
          entries: [{ pantryItemId: stackOf('milk'), answer: 'USED_UP' }],
        },
      },
    ]);
    expect(toastService.success).toHaveBeenLastCalledWith(
      'Added 1 item to Kitchen Pantry',
    );
  });

  it('adds the receipt and leaves the old food as it was when nobody opens it', async () => {
    const { api } = await buyAgain(['milk'], MILK_PAST_DATE);
    expect(card()).toHaveTextContent('Is the old one gone?Old milk');

    await pressAdd();
    await api.answered(CreateReceiptCheckInDocument);

    expect(api.requestsFor(RecordPantryStockCheckDocument)).toEqual([]);
    expect(screen.getByText(PANTRY)).toBeVisible();
  });

  it('stays away from a receipt it was closed on, opened again', async () => {
    const { api, view, user } = await buyAgain(['milk'], MILK_PAST_DATE);

    await user.press(screen.getByTestId(pantryTestIDs.stockCheckNotNow));
    expect(card()).toBeNull();
    view.unmount();
    const { draft } = useReceiptDraftStore.getState();
    await openReview(aReceipt(draft ?? {}), {
      api,
      stock: stockOf(MILK_PAST_DATE),
    });

    expect(screen.getByText('Add 1 item to the pantry')).toBeVisible();
    expect(card()).toBeNull();
    expect(api.requestsFor(RecordPantryStockCheckDocument)).toEqual([]);
  });

  it('asks nothing where stock checks are off or the API is out of reach', async () => {
    const { view } = await buyAgain(['milk'], MILK_PAST_DATE, {
      stockChecks: false,
    });
    expect(card()).toBeNull();
    view.unmount();

    await buyAgain(['milk'], MILK_PAST_DATE);
    expect(card()).toBeVisible();
    act(() => {
      useStore.setState({ apiReachable: false, isOnline: false });
    });
    expect(card()).toBeNull();
    expect(screen.getByText('Add 1 item to the pantry')).toBeVisible();
  });
});
