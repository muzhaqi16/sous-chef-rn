'use no memo';
import React from 'react';
import { act, userEvent } from '@testing-library/react-native';
import { renderWithApollo } from '#/test-utils/apolloMockProvider';
import { writeUnitSystemSettings } from '#/test-utils/fixtures/userSettingsFixtures';
import { makeCache } from '#apollo/cache';
import { ReceiptMatchMethod, UnitSystem } from '#graphql/generated/schemaTypes';
import { toastService } from '#services/toastService';
import { t } from '#i18n';
import { TOUCH_TARGET_MIN } from '#theme/touchTarget';
import type { ReceiptReviewRow } from '../../hooks/useReceiptReview';
import type { DataState } from '#hooks/data/useDataState';
import { lineChoice } from '../../__tests__/helpers/receiptFixtures';
import { receiptsTestIDs } from '../../testIDs';
import { ReceiptReviewScreen } from '../ReceiptReviewScreen';
import { ReceiptFlowExitsProvider } from '../receiptFlowExits';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';

beforeEach(() => {
  openReplicaForSeeds();
});

afterEach(() => {
  dropReplicaForSeeds();
});

// Its midnight timer re-arms itself, so a mounted watch never drains.
jest.mock('#hooks/app/useToday', () => ({
  useToday: () => jest.requireActual('#utils/dateUtils').todayKey(),
}));

const mockToPantryMain = jest.fn();
jest.mock('#hooks/navigation/useAppNavigation', () => ({
  useAppNavigation: () => ({
    toPantryMain: mockToPantryMain,
    goBack: jest.fn(),
  }),
}));

let mockRows: ReceiptReviewRow[] = [];
let mockMatchState: 'matching' | 'done' | 'failed' = 'done';
let mockStoreOffer: { id: string; name: string } | null = null;
let mockStoreLocation: {
  address: string | null;
  storeNumber: string | null;
} | null = null;
const mockChooseStore = jest.fn();
let mockStoreChoices: {
  placeId: string;
  name: string;
  address: string;
  credit: string;
  chainId: string | null;
  storeNumber: string | null;
}[] = [];
const mockChooseStoreChoice = jest.fn();
const mockAddChosen = jest.fn<
  Promise<{
    sent: number;
    recorded: number;
    held: number;
    learned: Promise<{ name: string; undo: () => Promise<void> } | null>;
    stocked: Promise<number>;
  }>,
  []
>();
// A receipt from a store the household already has: nothing learned.
const added = (sent: number, held: number, recorded = 0) => ({
  sent,
  recorded,
  held,
  learned: Promise.resolve(null),
  stocked: Promise.resolve(sent - recorded),
});
const mockFinish = jest.fn();
let mockListState: DataState = 'ready';
const mockRetryList = jest.fn();
jest.mock('../../hooks/useReceiptReview', () => ({
  useReceiptReview: () => ({
    rows: mockRows,
    merchant: 'giant eagle',
    store: mockStoreOffer ? null : { id: 'store-1', name: 'Giant Eagle' },
    proposedStoreName: mockStoreOffer ? 'Giant Eagle' : null,
    storeLocation: mockStoreLocation,
    storeOffer: mockStoreOffer,
    storeChoices: mockStoreChoices,
    chooseStoreChoice: mockChooseStoreChoice,
    storeUnrecognized: false,
    purchasedOn: '2026-10-15',
    dayIsScanDay: false,
    setPurchasedOn: jest.fn(),
    chooseStore: mockChooseStore,
    totalsGap: null,
    matchState: mockMatchState,
    retryMatching: jest.fn(),
    pantryName: 'Kitchen Pantry',
    pendingCount: mockRows.filter(
      ({ choice, status }) => choice && status !== 'added',
    ).length,
    recordedCount: mockRows.filter(
      ({ choice, status }) => choice?.notStocked && status !== 'added',
    ).length,
    applying: false,
    listLoading: false,
    listIncomplete: false,
    listState: mockListState,
    retryList: mockRetryList,
    chooseLine: jest.fn(),
    listItemNameFor: () => undefined,
    pickItem: jest.fn(),
    addChosen: mockAddChosen,
    // A new function each render, as a hook closing over the draft returns.
    finish: () => mockFinish(),
  }),
}));

const row = (overrides: Partial<ReceiptReviewRow>): ReceiptReviewRow => ({
  index: 0,
  printed: 'X',
  status: 'add',
  candidates: [],
  onList: false,
  ...overrides,
});

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('ReceiptReviewScreen, a list it could not read', () => {
  afterEach(() => {
    mockListState = 'ready';
  });

  it('says so and offers to read it again, leaving the lines in place', async () => {
    mockListState = 'error';
    mockRows = [row({ printed: 'MILK' })];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.getAllByText('MILK').length).toBeGreaterThan(0);
    await userEvent.setup().press(screen.getByText(t('labels.tryAgain')));
    expect(mockRetryList).toHaveBeenCalledTimes(1);
  });

  it('says nothing while the list was read', () => {
    mockRows = [row({ printed: 'MILK' })];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.queryByText(t('labels.tryAgain'))).toBeNull();
  });
});

describe('ReceiptReviewScreen rows', () => {
  it('shows what a coupon took off beside the price paid', () => {
    mockRows = [
      row({
        printed: 'MAYONNAISE AC',
        price: 6.49,
        discount: 1,
        choice: lineChoice({ itemName: 'Mayonnaise', price: 6.49 }),
      }),
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.getByText('$6.49')).toBeTruthy();
    expect(screen.getByText('$1.00 off')).toBeTruthy();
  });

  it('shows a line its discount made free as free', () => {
    mockRows = [
      row({
        printed: 'BOGO CHIPS',
        price: 0,
        discount: 3.99,
        choice: lineChoice({ itemName: 'Chips', price: 0 }),
      }),
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.getByText('Free')).toBeTruthy();
    expect(screen.getByText('$3.99 off')).toBeTruthy();
  });

  it('says a line is not for the pantry', () => {
    mockRows = [
      row({
        printed: 'PAPER TOWELS',
        price: 5.99,
        choice: lineChoice({
          itemName: 'Paper towels',
          price: 5.99,
          notStocked: true,
        }),
      }),
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(
      screen.getByText(/PAPER TOWELS · 1 · not for the pantry/),
    ).toBeTruthy();
  });

  // A receipt is a document: what it printed stays printed, whatever unit
  // system the reader keeps (unified-stock-model, quantity-display).
  it('keeps a weighed line as printed for a metric user', () => {
    const cache = makeCache();
    writeUnitSystemSettings(UnitSystem.Metric, UnitSystem.Imperial);
    mockRows = [
      row({
        printed: 'BANANAS',
        price: 0.88,
        choice: lineChoice({
          itemName: 'Bananas',
          price: 0.88,
          quantity: 1.52,
          unitText: 'lb',
        }),
      }),
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />, { cache });

    expect(screen.getByText(/BANANAS · 1\.52 lb/)).toBeTruthy();
  });

  // The API names the known unit a printed one stands for; the line reads it
  // in the app's language until the user types a unit of their own.
  it('shows a printed unit as the unit it names, else as printed', () => {
    const piece = {
      symbol: 'pc',
      localizedSymbolForms: { one: 'pz', other: 'pz' },
    };
    mockRows = [
      row({
        printed: 'TOMATOES',
        unit: 'pc',
        measureUnit: piece,
        choice: lineChoice({ quantity: 2, unitText: 'pc' }),
      }),
      row({
        index: 1,
        printed: 'BASIL',
        unit: 'bnch',
        choice: lineChoice({ quantity: 1, unitText: 'bnch' }),
      }),
      row({
        index: 2,
        printed: 'ONIONS',
        unit: 'pc',
        measureUnit: piece,
        choice: lineChoice({ quantity: 3, unitText: 'kg' }),
      }),
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.getByText(/TOMATOES · 2 pz/)).toBeTruthy();
    expect(screen.getByText(/BASIL · 1 bnch/)).toBeTruthy();
    expect(screen.getByText(/ONIONS · 3 kg/)).toBeTruthy();
  });

  it('shows packages as how many, each holding what', () => {
    const fluidOunce = {
      symbol: 'fl oz',
      localizedSymbolForms: { one: 'oz liq', other: 'oz liq' },
    };
    const size = { quantity: 64, unit: 'fl oz', measureUnit: fluidOunce };
    mockRows = [
      row({
        printed: 'WHOLE MILK',
        packages: { count: 1, size },
        choice: lineChoice({
          quantity: 1,
          packageSize: { quantity: 64, unitId: null, unitText: 'fl oz' },
        }),
      }),
      row({
        index: 1,
        printed: 'OAT MILK',
        choice: lineChoice({
          quantity: 2,
          packageSize: { quantity: 1, unitId: 'unit-l', unitText: 'L' },
        }),
      }),
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.getByText(/WHOLE MILK · 1 x 64 oz liq/)).toBeTruthy();
    expect(screen.getByText(/OAT MILK · 2 x 1 L/)).toBeTruthy();
  });
});

describe('ReceiptReviewScreen Add', () => {
  afterEach(() => {
    mockMatchState = 'done';
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockRows = [
      row({ printed: 'MILK', choice: lineChoice({ price: 2.79 }) }),
      row({ index: 1, printed: 'BREAD', choice: lineChoice({ price: 1.99 }) }),
    ];
  });

  it('goes to the pantry as soon as the lines are shown there, without waiting on the API', async () => {
    mockAddChosen.mockResolvedValue(added(2, 0));
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewAdd));

    expect(toastService.success).toHaveBeenCalledWith(
      'Added 2 items to Kitchen Pantry',
    );
    expect(mockToPantryMain).toHaveBeenCalledTimes(1);
  });

  it("says a new store joined the household's, behind the items' toast, with Undo", async () => {
    const undo = jest.fn(() => Promise.resolve());
    mockAddChosen.mockResolvedValue({
      sent: 2,
      recorded: 0,
      held: 0,
      learned: Promise.resolve({ name: 'ALDI Wilkinsburg', undo }),
      stocked: Promise.resolve(0),
    });
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewAdd));

    expect(toastService.success).toHaveBeenCalledWith(
      'Added 2 items to Kitchen Pantry',
    );
    // Stops short of the mounted list's repeating diagnostics timer.
    await act(() => jest.advanceTimersByTimeAsync(0));
    expect(toastService.info).toHaveBeenCalledWith(
      'ALDI Wilkinsburg is now one of your stores',
      expect.objectContaining({
        action: expect.objectContaining({ label: 'Undo' }),
      }),
    );
    (
      toastService.info as jest.Mock<
        void,
        [string, { action: { onPress: () => void } }]
      >
    ).mock.calls[0]?.[1].action.onPress();
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('counts for a borrowing flow only what the check-in kept', async () => {
    mockAddChosen.mockResolvedValue({
      ...added(2, 0),
      stocked: Promise.resolve(0),
    });
    const exits = {
      toReview: jest.fn(),
      close: jest.fn(),
      added: jest.fn(),
      finished: jest.fn(),
    };
    const screen = renderWithApollo(
      <ReceiptFlowExitsProvider actions={exits}>
        <ReceiptReviewScreen />
      </ReceiptFlowExitsProvider>,
    );

    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewAdd));

    expect(exits.added).not.toHaveBeenCalled();
  });

  it('reports what it added and finishes through a borrowing flow’s exits', async () => {
    mockAddChosen.mockResolvedValue(added(2, 0));
    const exits = {
      toReview: jest.fn(),
      close: jest.fn(),
      added: jest.fn(),
      finished: jest.fn(),
    };
    const screen = renderWithApollo(
      <ReceiptFlowExitsProvider actions={exits}>
        <ReceiptReviewScreen />
      </ReceiptFlowExitsProvider>,
    );

    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewAdd));

    expect(exits.added).toHaveBeenCalledWith(2);
    expect(exits.finished).toHaveBeenCalledTimes(1);
    expect(mockToPantryMain).not.toHaveBeenCalled();
  });

  it('leaves the receipt once, when the review is gone, however often it changes while open', async () => {
    mockAddChosen.mockResolvedValue(added(2, 0));
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewAdd));
    // The check-in settling, then queueing, re-renders the closing review.
    screen.rerender(<ReceiptReviewScreen />);
    screen.rerender(<ReceiptReviewScreen />);

    expect(mockFinish).not.toHaveBeenCalled();
    screen.unmount();
    expect(mockFinish).toHaveBeenCalledTimes(1);
  });

  it('stays on the review while a line still lacks something', async () => {
    mockAddChosen.mockResolvedValue(added(1, 1));
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewAdd));

    expect(toastService.success).toHaveBeenCalledTimes(1);
    expect(mockToPantryMain).not.toHaveBeenCalled();
  });

  it('stays on the review while a line has no product, keeping it for later', async () => {
    mockRows = [
      row({ printed: 'MILK', choice: lineChoice({ price: 2.79 }) }),
      row({ index: 1, printed: 'GV EYES', status: 'unmatched', price: 4.48 }),
    ];
    mockAddChosen.mockResolvedValue(added(1, 0));
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewAdd));

    expect(screen.getByText('GV EYES')).toBeTruthy();
    expect(mockToPantryMain).not.toHaveBeenCalled();
    screen.unmount();
    expect(mockFinish).not.toHaveBeenCalled();
  });

  it("names the API's guess on a line it leaves to choose, and counts it out", () => {
    mockRows = [
      row({ printed: 'MILK', choice: lineChoice({ price: 2.79 }) }),
      row({
        index: 1,
        printed: 'A-POTATO RUSSET ORG 3 LB',
        status: 'unmatched',
        suggestion: {
          itemId: 'cat-potatoes',
          itemName: 'Russet potatoes',
          detail: null,
          method: ReceiptMatchMethod.Search,
        },
      }),
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(
      screen.getByText(
        'Suggestion: Russet potatoes. Tap to choose the product.',
      ),
    ).toBeTruthy();
    expect(screen.getByText('A-POTATO RUSSET ORG 3 LB')).toBeTruthy();
    expect(screen.getByText('Add 1 item to the pantry')).toBeTruthy();
  });

  it('says apart what went to the pantry and what was only recorded', async () => {
    mockRows = [
      row({ printed: 'MILK', choice: lineChoice({ price: 2.79 }) }),
      row({
        index: 1,
        printed: 'TABLECLOTH',
        choice: lineChoice({ price: 4.96, notStocked: true }),
      }),
    ];
    mockAddChosen.mockResolvedValue(added(2, 0, 1));
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.getByText('Add 1 item, record 1')).toBeTruthy();
    expect(screen.getByText('1 item will be added')).toBeTruthy();
    expect(screen.getByText('1 line will be recorded, not added')).toBeTruthy();
    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewAdd));

    expect(toastService.success).toHaveBeenCalledWith(
      'Added 1 item to Kitchen Pantry, recorded 1',
    );
  });

  it('never calls a recorded line added, once it has gone in', () => {
    mockRows = [
      row({
        printed: 'MILK',
        status: 'added',
        choice: lineChoice({ price: 2.79 }),
      }),
      row({
        index: 1,
        printed: 'TABLECLOTH',
        status: 'added',
        choice: lineChoice({ price: 4.96, notStocked: true }),
      }),
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.getByText('1 item already added')).toBeTruthy();
    expect(screen.getByText('1 line already recorded')).toBeTruthy();
    expect(screen.getByText('Recorded')).toBeTruthy();
  });

  it('reports only what reached the pantry to a borrowing flow', async () => {
    mockAddChosen.mockResolvedValue(added(2, 0, 1));
    const exits = {
      toReview: jest.fn(),
      close: jest.fn(),
      added: jest.fn(),
      finished: jest.fn(),
    };
    const screen = renderWithApollo(
      <ReceiptFlowExitsProvider actions={exits}>
        <ReceiptReviewScreen />
      </ReceiptFlowExitsProvider>,
    );

    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewAdd));

    expect(exits.added).toHaveBeenCalledWith(1);
  });

  it('leaves once every other line was left out by the user', async () => {
    mockRows = [
      row({ printed: 'MILK', choice: lineChoice({ price: 2.79 }) }),
      row({ index: 1, printed: 'GV EYES', status: 'skipped', price: 4.48 }),
    ];
    mockAddChosen.mockResolvedValue(added(1, 0));
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewAdd));

    expect(mockToPantryMain).toHaveBeenCalledTimes(1);
  });

  it('finishes with the open lines left behind, once nothing is left to add', async () => {
    mockRows = [
      row({
        printed: 'MILK',
        status: 'added',
        choice: lineChoice({ price: 2.79 }),
      }),
      row({ index: 1, printed: 'GV EYES', status: 'unmatched', price: 4.48 }),
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.getByText('Finish without 1 line')).toBeTruthy();
    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewFinish));

    expect(mockAddChosen).not.toHaveBeenCalled();
    expect(mockToPantryMain).toHaveBeenCalledTimes(1);
    screen.unmount();
    expect(mockFinish).toHaveBeenCalledTimes(1);
  });

  it('ends with Done once the last open line is left out, nothing discarded', async () => {
    mockRows = [
      row({
        printed: 'MILK',
        status: 'added',
        choice: lineChoice({ price: 2.79 }),
      }),
      row({ index: 1, printed: 'GV EYES', status: 'skipped', price: 4.48 }),
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.queryByText('Choose the items to add')).toBeNull();
    expect(screen.getByText(t('labels.done'))).toBeTruthy();
    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewFinish));

    expect(mockToPantryMain).toHaveBeenCalledTimes(1);
    screen.unmount();
    expect(mockFinish).toHaveBeenCalledTimes(1);
  });

  it('counts lines a failed match left open among those it finishes without', () => {
    mockMatchState = 'failed';
    mockRows = [
      row({
        printed: 'MILK',
        status: 'added',
        choice: lineChoice({ price: 2.79 }),
      }),
      row({ index: 1, printed: 'GV EYES', status: 'pending', price: 4.48 }),
      row({ index: 2, printed: 'TOWEL', status: 'unmatched', price: 1.5 }),
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.getByText('Finish without 2 lines')).toBeTruthy();
  });

  it('offers no finish while a match is still running', () => {
    mockMatchState = 'matching';
    mockRows = [
      row({
        printed: 'MILK',
        status: 'added',
        choice: lineChoice({ price: 2.79 }),
      }),
      row({ index: 1, printed: 'GV EYES', status: 'pending', price: 4.48 }),
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.queryByTestId(receiptsTestIDs.reviewFinish)).toBeNull();
  });

  it('offers no finish before anything went in', () => {
    mockRows = [row({ printed: 'GV EYES', status: 'unmatched', price: 4.48 })];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.queryByTestId(receiptsTestIDs.reviewFinish)).toBeNull();
    expect(screen.getByText('Choose the items to add')).toBeTruthy();
  });

  it('never says a line went to the pantry when none did', async () => {
    mockRows = [
      row({
        printed: 'TABLECLOTH',
        choice: lineChoice({ price: 4.96, notStocked: true }),
      }),
    ];
    mockAddChosen.mockResolvedValue(added(1, 0, 1));
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.getByText('Record 1 line')).toBeTruthy();
    await userEvent
      .setup()
      .press(screen.getByTestId(receiptsTestIDs.reviewAdd));

    expect(toastService.success).toHaveBeenCalledWith('Recorded 1 line');
  });
});

describe('ReceiptReviewScreen store', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRows = [row({ printed: 'MILK', choice: lineChoice({ price: 2.79 }) })];
  });
  afterEach(() => {
    mockStoreOffer = null;
    mockStoreLocation = null;
    mockStoreChoices = [];
  });

  it('says which branch of the chain it is, and opens the store field from it', async () => {
    mockStoreLocation = {
      address: '100 Main St, Springfield',
      storeNumber: '42',
    };
    const screen = renderWithApollo(<ReceiptReviewScreen />);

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

  it('names the branch by its number when no address is on file', () => {
    mockStoreLocation = { address: null, storeNumber: '42' };
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(
      screen.getByTestId(receiptsTestIDs.reviewStoreWhere),
    ).toHaveTextContent('Store #42');
  });

  it('says nothing of where the store is when nothing is known', () => {
    mockStoreLocation = { address: null, storeNumber: null };
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.queryByTestId(receiptsTestIDs.reviewStoreWhere)).toBeNull();
  });

  it("offers the unlocated store, saying it takes the receipt's address, and picks it on a tap", async () => {
    mockStoreOffer = { id: 'store-label', name: 'Giant Eagle (home)' };
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    const offer = screen.getByTestId(receiptsTestIDs.reviewStoreOffer);
    expect(offer).toHaveTextContent(/Giant Eagle \(home\)/);
    expect(offer).toHaveTextContent(/Adds this receipt's address/);
    expect(mockChooseStore).not.toHaveBeenCalled();

    await userEvent.setup().press(screen.getByText('Giant Eagle (home)'));

    expect(mockChooseStore).toHaveBeenCalledWith({
      id: 'store-label',
      name: 'Giant Eagle (home)',
    });
  });

  it('asks which place the printed address is, with its credit, and picks one on a tap', async () => {
    const credit = '© OpenStreetMap contributors';
    const place = {
      name: 'Giant Eagle',
      credit,
      chainId: null,
      storeNumber: null,
    };
    mockStoreChoices = [
      { ...place, placeId: 'osm-1', address: '1 Penn Ave' },
      { ...place, placeId: 'osm-2', address: '9 Penn Ave' },
    ];
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.getByText('Which store was it?')).toBeTruthy();
    expect(screen.getByText('1 Penn Ave')).toBeTruthy();
    // One credit for the places it names, however many there are.
    expect(screen.getAllByText(credit)).toHaveLength(1);

    await userEvent.setup().press(screen.getByText('9 Penn Ave'));

    expect(mockChooseStoreChoice).toHaveBeenCalledWith(mockStoreChoices[1]);
  });

  it('offers no store when there is none to complete', () => {
    const screen = renderWithApollo(<ReceiptReviewScreen />);

    expect(screen.queryByTestId(receiptsTestIDs.reviewStoreOffer)).toBeNull();
    expect(screen.queryByText("Adds this receipt's address")).toBeNull();
  });
});
