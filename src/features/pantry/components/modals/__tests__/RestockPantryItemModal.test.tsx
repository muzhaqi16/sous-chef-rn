import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import { theReference } from '#/test-utils/builders/reference';
import { aPantry, type PantryItemSeed } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { UnitType } from '#domain/measure';
import { Button } from '#components/molecules/Button';
import { kitTestIDs } from '#components/testIDs';
import { addDaysToKey, fromDateKey } from '#domain/dateKey';
import {
  PantryModalsProvider,
  usePantryModals,
} from '#features/pantry/context/PantryModalsContext';
import { RestockPantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { pantryTestIDs } from '#features/pantry/testIDs';
import { translateIn } from '#i18n';
import { SearchUnitsDocument } from '#operations/item/unit.generated';
import { alertService } from '#services/alertService';
import { useStore } from '#store';
import { todayKey } from '#utils/dateUtils';
import { formatMonthDayYear } from '#utils/formatters/date';
import { localizeNumericHint } from '#utils/formatters/number';
import { RestockPantryItemModal } from '../RestockPantryItemModal';
import { labelledField } from '#/test-utils/labelledField';

const t = translateIn('pantry');
const tCatalog = translateIn('catalog');

/** Five pounds of flour, restocked by the pound. */
const FLOUR: PantryItemSeed = {
  id: 'flour',
  name: 'Flour',
  quantity: 5,
  unit: { symbol: 'lbs', type: 'WEIGHT' },
  restockUnits: [{ symbol: 'lbs', type: 'WEIGHT' }],
};
/** A carton of milk, last bought for $3.49 at the corner market. */
const MILK: PantryItemSeed = {
  id: 'milk',
  name: 'Milk',
  quantity: 1,
  unit: { symbol: 'carton' },
  restockUnits: [{ symbol: 'carton' }],
  shelfLifeDays: 7,
  batches: [
    {
      id: 'bought',
      quantity: 1,
      costPerUnit: { amount: 3.49, currencyCode: 'USD' },
      totalCost: { amount: 3.49, currencyCode: 'USD' },
      storeName: 'Corner Market',
      purchasedOn: '2026-12-20T12:00:00Z',
    },
  ],
};
/** Five cases of soup, restocked by the case or the can. */
const SOUP: PantryItemSeed = {
  id: 'soup',
  name: 'Soup',
  quantity: 5,
  unit: { symbol: 'case' },
  restockUnits: [{ symbol: 'case' }, { symbol: 'can' }],
};

/** A dozen eggs, one of which is never split. */
const EGGS: PantryItemSeed = {
  id: 'eggs',
  name: 'Eggs',
  quantity: 12,
  unit: { symbol: 'pc' },
  restockUnits: [{ symbol: 'pc' }],
  isWholePortionsOnly: true,
};

const searched = (symbol: string, name: string, type: UnitType) => ({
  id: `unit-${symbol}`,
  name,
  symbol,
  type,
  localizedSymbolForms: { one: symbol, other: symbol },
  localizedNameForms: { one: name, other: `${name}s` },
});

const nothing = () => Promise.resolve();

/** A control on the pantry that opens the restock sheet on `itemId`. */
function RestockOpener({ itemId }: { itemId: string }) {
  const { handleRestockItem } = usePantryModals();
  return <Button title="Open" onPress={() => handleRestockItem(itemId)} />;
}

/**
 * The pantry holding `stack`, its restock sheet opened on it, prices on
 * unless said. The unit search finds a pound and a can.
 */
function openRestock(
  stack: PantryItemSeed = FLOUR,
  {
    pricesOn = true,
    withoutAccount = false,
    server = new EdgeServer(),
    units = [] as { id: string; name: string; symbol: string; type: string }[],
  } = {},
) {
  const found = [
    searched('lb', 'pound', 'WEIGHT'),
    searched('can', 'can', 'COUNT'),
  ];
  server.answers(SearchUnitsDocument, {
    searchUnits: found.map(({ id }) => ({ id })),
  });
  renderOnDevice(
    <PantryModalsProvider
      pantryId="p1"
      removeItem={() => Promise.resolve(true)}
      navigateTo={{ pantryItem: () => undefined }}
      createLocation={nothing}
      creatingLocation={false}
    >
      <RestockOpener itemId={stack.id} />
    </PantryModalsProvider>,
    {
      seed: [
        withoutAccount ? aDeviceProfile() : anAccount({ pricesOn }),
        aPantry({ id: 'p1', items: [stack] }),
        theReference({ units: [...found, ...units] }),
      ],
      link: server.link,
    },
  );
  fireEvent.press(screen.getByText('Open'));
  return server;
}

const TOTAL_PAID = () => t('labels.totalPaid');
const EACH_HOLDS = () => tCatalog('packageSize.eachHolds');
const MONEY_HINT = () => localizeNumericHint('0.00');
const SIZE_HINT = () => localizeNumericHint(t('labels.eG145'));
const COUNT_HINT = () => t('labels.eG6');
const INVALID_PAID = () => t('errors.invalidAmountPaid');
const TITLE = () => t('jobs.boughtMore');

const typeInto = (label: string, placeholder: string, text: string) =>
  fireEvent.changeText(
    within(labelledField(label)).getByPlaceholderText(placeholder),
    text,
  );
const amountInput = () => screen.getByTestId(pantryTestIDs.restockQuantity);
const typeQuantity = (text: string) =>
  fireEvent.changeText(amountInput(), text);
const typePaid = (text: string) => typeInto(TOTAL_PAID(), MONEY_HINT(), text);

// The form checks as it confirms, and re-checks a field edited after a
// confirm, both asynchronously: each awaits the user's event.
const confirm = () =>
  userEvent.setup().press(screen.getByLabelText(t('labels.save')));
const retypeInto = async (label: string, placeholder: string, text: string) => {
  const user = userEvent.setup();
  const input = within(labelledField(label)).getByPlaceholderText(placeholder);
  await user.clear(input);
  await user.type(input, text);
};

/** Taps Discard on what a close of a sheet holding input asks. */
const discard = () => {
  const buttons = jest.mocked(alertService.alert).mock.lastCall?.[2];
  act(() => {
    buttons?.find(({ text }) => text === t('labels.discard'))?.onPress?.();
  });
};

/** `value` of the unit `unitId` names, as a restock states it. */
const measured = (value: number, unitId: string) => ({
  measured: { value, unit: { id: unitId } },
});

/** A restock as the server receives it: a pound of the flour, unless said. */
const restocked = (over: Record<string, unknown> = {}) => ({
  input: {
    id: 'flour',
    stockAmount: measured(1, 'unit-lbs'),
    expiresOn: null,
    today: todayKey(),
    ...over,
  },
});

beforeEach(() => {
  jest.clearAllMocks();
  useStore.setState({
    isOnline: true,
    apiReachable: true,
  });
});

describe('restocking', () => {
  it('restocks one of the stack’s own unit, asking no price with prices off, and closes as it is sent', async () => {
    const server = openRestock(FLOUR, { pricesOn: false });
    expect(screen.queryByLabelText(TOTAL_PAID())).toBeNull();
    // A stack held in a measure has no package to size.
    expect(screen.queryByTestId(pantryTestIDs.restockDifferentSize)).toBeNull();

    await confirm();
    await server.receives(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      restocked(),
    ]);
    expect(screen.queryByText(TITLE())).toBeNull();
  });

  it('sends what was paid in all, in the account’s currency, the note and the expiry', async () => {
    const server = openRestock();

    typeQuantity('2');
    typePaid('2.50');
    fireEvent.press(screen.getByTestId(pantryTestIDs.restockAddNote));
    fireEvent.changeText(
      screen.getByTestId(pantryTestIDs.restockNote),
      'on sale',
    );
    fireEvent.press(screen.getByText(t('restockItem.willEstimate')));
    // Next month's 20th is ahead of any today; this month's may have passed.
    fireEvent.press(screen.getByLabelText(t('a11y.nextMonth')));
    const [day20] = screen.getAllByText('20');
    if (!day20) throw new Error('the calendar shows no 20th');
    fireEvent.press(day20);
    await confirm();
    await server.receives(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      restocked({
        stockAmount: measured(2, 'unit-lbs'),
        notes: 'on sale',
        totalPrice: { amount: '2.5', currencyCode: 'USD' },
        expiresOn: expect.stringMatching(/-20$/),
      }),
    ]);
  });

  it('sends the part of the last one its slider is moved to', async () => {
    const server = openRestock();

    typeQuantity('2');
    fireEvent.press(
      screen.getByTestId(
        kitTestIDs.partSliderMark(
          kitTestIDs.partSlider(pantryTestIDs.restockQuantity),
          4,
        ),
      ),
    );
    expect(amountInput()).toHaveDisplayValue('1 1/2');
    await confirm();
    await server.receives(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      restocked({ stockAmount: measured(1.5, 'unit-lbs') }),
    ]);
  });

  it('starts fresh each time it opens, with no error left from the last', async () => {
    openRestock();
    typeQuantity('3');
    typePaid('-3');
    await confirm();
    expect(
      within(labelledField(TOTAL_PAID())).getByText(INVALID_PAID()),
    ).toBeTruthy();

    fireEvent.press(screen.getByLabelText(t('labels.close')));
    discard();
    fireEvent.press(screen.getByText('Open'));

    expect(amountInput()).toHaveDisplayValue('1');
    expect(screen.queryByDisplayValue('-3')).toBeNull();
    expect(
      within(labelledField(TOTAL_PAID())).queryByText(INVALID_PAID()),
    ).toBeNull();
  });

  // The add sheet opens it so when a + needs an amount.
  it('says why the amount is asked on it, until it is edited', () => {
    const reason = "We don't know how much one package of this holds.";
    renderOnDevice(
      <RestockPantryItemModal
        visible
        pantryItemId="flour"
        reason={reason}
        onClose={() => undefined}
        onConfirm={() => Promise.resolve(null)}
      />,
      { seed: [aPantry({ id: 'p1', items: [FLOUR] })] },
    );
    expect(screen.getByText(reason)).toBeOnTheScreen();

    typeQuantity('2');

    expect(screen.queryByText(reason)).toBeNull();
  });
});

describe('when what was bought expires', () => {
  const inAWeek = () => addDaysToKey(todayKey(), 7);
  const day = (key: string) => formatMonthDayYear(fromDateKey(key));

  it('needs nothing but Save for one more, and says what there will be and about when it expires', async () => {
    const server = openRestock(MILK);

    expect(
      screen.getByText(t('restockItem.willHave', { amount: '2 cartons' })),
    ).toBeOnTheScreen();
    expect(
      screen.getByText(
        t('restockItem.estimatedDate', { date: day(inAWeek()) }),
      ),
    ).toBeOnTheScreen();
    await confirm();
    await server.receives(RestockPantryItemDocument);

    // The date is the server's to estimate, and a price not given is unknown.
    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      restocked({ id: 'milk', stockAmount: measured(1, 'unit-carton') }),
    ]);
  });

  it.each([
    {
      who: 'says a date will be estimated where its item states no shelf life',
      withoutAccount: false,
      says: () => t('restockItem.willEstimate'),
    },
    {
      who: 'promises none without an account',
      withoutAccount: true,
      says: () => t('stockCount.noDate'),
    },
  ])('$who, and takes one the person gives', ({ withoutAccount, says }) => {
    openRestock({ ...MILK, shelfLifeDays: null }, { withoutAccount });

    fireEvent.press(screen.getByText(says()));
    fireEvent.press(
      screen.getByTestId(
        `${kitTestIDs.datePickerCalendar(
          pantryTestIDs.restockDate,
        )}.day_${todayKey()}`,
      ),
    );

    expect(screen.getByText(day(todayKey()))).toBeOnTheScreen();
    expect(screen.queryByText(says())).toBeNull();
  });
});

describe('what it cost', () => {
  const lastPrice = () => screen.queryByTestId(pantryTestIDs.restockLastPrice);

  it('is the price last paid for as many at one tap, from the store it was bought at', async () => {
    const server = openRestock(MILK);
    typeQuantity('2');
    expect(
      screen.getByText(t('restockItem.asLastTime', { price: '$6.98' })),
    ).toBeOnTheScreen();

    fireEvent.press(screen.getByTestId(pantryTestIDs.restockLastPrice));

    expect(screen.getByDisplayValue('6.98')).toBeOnTheScreen();
    expect(lastPrice()).toBeNull();
    expect(
      screen.getByText(
        tCatalog('storePicker.boughtAt', { store: 'Corner Market' }),
      ),
    ).toBeOnTheScreen();
    await confirm();
    await server.receives(RestockPantryItemDocument);
    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      restocked({
        id: 'milk',
        stockAmount: measured(2, 'unit-carton'),
        totalPrice: { amount: '6.98', currencyCode: 'USD' },
        storeId: 'store-Corner Market',
      }),
    ]);
  });

  it('has no last price to offer where nothing was bought, or it was bought in another currency', () => {
    openRestock(SOUP);
    expect(lastPrice()).toBeNull();
    screen.unmount();

    openRestock({
      ...MILK,
      batches: [
        {
          id: 'abroad',
          quantity: 1,
          costPerUnit: { amount: 3, currencyCode: 'EUR' },
          totalCost: { amount: 3, currencyCode: 'EUR' },
          purchasedOn: '2026-12-20T12:00:00Z',
        },
      ],
    });
    expect(lastPrice()).toBeNull();
  });
});

describe('an entry that cannot be restocked', () => {
  // Negatives were sent as typed, and `4,99x` was read as 4.99.
  it.each([
    {
      field: 'the price',
      type: typePaid,
      typed: '-3',
      error: INVALID_PAID,
    },
    {
      field: 'the price',
      type: typePaid,
      typed: '4,99x',
      error: INVALID_PAID,
    },
    {
      field: 'the amount',
      type: typeQuantity,
      typed: '0',
      error: () => t('errors.invalidQuantity'),
    },
    {
      field: 'the amount of eggs',
      of: EGGS,
      type: typeQuantity,
      typed: '1/2',
      error: () => t('errors.countedWhole'),
    },
  ])(
    'refuses $typed for $field under it, not in an alert, and restocks nothing',
    async ({ of, type, typed, error }) => {
      const server = openRestock(of);

      type(typed);
      await confirm();

      expect(screen.getByText(error())).toBeOnTheScreen();
      expect(alertService.alert).not.toHaveBeenCalled();
      expect(server.requestsFor(RestockPantryItemDocument)).toEqual([]);
    },
  );

  it('says nothing before a confirm, and clears once fixed', async () => {
    openRestock();

    typePaid('-3');
    expect(
      within(labelledField(TOTAL_PAID())).queryByText(INVALID_PAID()),
    ).toBeNull();
    await confirm();
    expect(
      within(labelledField(TOTAL_PAID())).getByText(INVALID_PAID()),
    ).toBeTruthy();
    await retypeInto(TOTAL_PAID(), MONEY_HINT(), '3.49');

    expect(
      within(labelledField(TOTAL_PAID())).queryByText(INVALID_PAID()),
    ).toBeNull();
  });
});

describe('a package of a different size', () => {
  const askSize = () =>
    fireEvent.press(screen.getByTestId(pantryTestIDs.restockDifferentSize));
  const typeSize = (text: string, hint = SIZE_HINT()) =>
    typeInto(EACH_HOLDS(), hint, text);
  /** Types a unit for the size and picks it from the search. */
  const pickSizeUnit = async (
    server: EdgeServer,
    typed: string,
    name: string,
  ) => {
    fireEvent.changeText(
      screen.getByPlaceholderText(tCatalog('packageSize.unitPlaceholder')),
      typed,
    );
    // The search term is debounced: its update renders before the request.
    await server.requested(SearchUnitsDocument);
    await server.answered(SearchUnitsDocument);
    fireEvent.press(screen.getByText(name));
  };
  /** A restock of the soup as the server receives it. */
  const soupRestocked = (over: Record<string, unknown>) =>
    restocked({
      id: 'soup',
      stockAmount: measured(1, 'unit-case'),
      ...over,
    });

  it('is asked only when pressed, and only of the stack’s own count', () => {
    openRestock(SOUP);

    fireEvent.press(screen.getByRole('button', { name: 'can' }));
    expect(screen.queryByTestId(pantryTestIDs.restockDifferentSize)).toBeNull();
    fireEvent.press(screen.getByRole('button', { name: 'case' }));
    expect(screen.queryByLabelText(EACH_HOLDS())).toBeNull();

    askSize();
    expect(labelledField(EACH_HOLDS())).toBeTruthy();
  });

  it('stays the stack’s own restock when no size is typed', async () => {
    const server = openRestock(SOUP);

    askSize();
    await confirm();
    await server.receives(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      soupRestocked({}),
    ]);
    expect(screen.queryByText(TITLE())).toBeNull();
  });

  it('sends a measure as the new package’s size, and closes once the server takes it', async () => {
    const server = openRestock(SOUP, {
      server: new EdgeServer().answers(RestockPantryItemDocument, {
        restockPantryItem: {
          __typename: 'RestockPantryItemPayload',
          pantryItemUsage: { id: 'usage-1', pantryItem: { id: 'soup' } },
        },
      }),
    });
    askSize();
    typeSize('3');
    await pickSizeUnit(server, 'pou', 'pound');

    await confirm();
    await server.receives(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      soupRestocked({
        stockAmount: {
          packages: {
            count: 1,
            unit: { id: 'unit-case' },
            size: { value: 3, unit: { id: 'unit-lb' } },
          },
        },
      }),
    ]);
    expect(screen.queryByText(TITLE())).toBeNull();
  });

  it('keeps a count in the stack’s portion unit on the batch', async () => {
    const server = openRestock({
      ...SOUP,
      restockUnits: [{ symbol: 'case' }],
      portionUnit: 'can',
      portionsPerTrackingUnit: 12,
      remainingPortions: 60,
    });
    askSize();
    typeSize('12', COUNT_HINT());
    await pickSizeUnit(server, 'can', 'can');

    await confirm();
    await server.receives(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      soupRestocked({ portionsPerPackage: 12 }),
    ]);
  });

  it('adds what packs of the stack’s own unit hold, at what they all cost', async () => {
    const server = openRestock({
      ...SOUP,
      unit: { symbol: 'can' },
      restockUnits: [{ symbol: 'can' }],
    });
    askSize();
    typeSize('4');
    await pickSizeUnit(server, 'can', 'can');
    typeQuantity('2');
    typePaid('10');

    expect(
      screen.getByText(t('restockItem.willHave', { amount: '13 cans' })),
    ).toBeOnTheScreen();
    await confirm();
    await server.receives(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      soupRestocked({
        stockAmount: measured(8, 'unit-can'),
        totalPrice: { amount: '10', currencyCode: 'USD' },
      }),
    ]);
  });

  it('counts in the held unit a typed plural names, not picked', async () => {
    const server = openRestock(SOUP, {
      units: [{ id: 'unit-can', name: 'can', symbol: 'can', type: 'COUNT' }],
    });
    askSize();
    typeSize('12');
    fireEvent.changeText(
      screen.getByPlaceholderText(tCatalog('packageSize.unitPlaceholder')),
      'cans',
    );

    await confirm();
    await server.receives(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      soupRestocked({
        measurementProfile: {
          portionUnit: { id: 'unit-can' },
          portionsPerTrackingUnit: 12,
        },
      }),
    ]);
  });

  it('stays open on a refused size, says why on the field, and takes another try', async () => {
    const server = openRestock(SOUP, {
      server: new EdgeServer().answers(RestockPantryItemDocument, {
        restockPantryItem: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          issues: [{ path: 'stockAmount.packages.size' }],
        },
      }),
    });
    const REFUSED = t('errors.field.packageSize');
    askSize();
    typeSize('3');
    await pickSizeUnit(server, 'pou', 'pound');

    await confirm();
    await server.receives(RestockPantryItemDocument);

    expect(within(labelledField(EACH_HOLDS())).getByText(REFUSED)).toBeTruthy();
    expect(alertService.alert).not.toHaveBeenCalled();
    expect(screen.getByText(TITLE())).toBeOnTheScreen();
    await retypeInto(EACH_HOLDS(), SIZE_HINT(), '4');
    expect(within(labelledField(EACH_HOLDS())).queryByText(REFUSED)).toBeNull();
    await confirm();
    await server.receives(RestockPantryItemDocument, 2);
  });

  it('sends one restock while the answer is on its way, and says it is saving', async () => {
    const server = openRestock(SOUP);
    askSize();
    typeSize('3');
    await pickSizeUnit(server, 'pou', 'pound');

    await confirm();
    await server.receives(RestockPantryItemDocument);
    await confirm();

    expect(server.requestsFor(RestockPantryItemDocument)).toHaveLength(1);
    expect(screen.getByLabelText(t('labels.save'))).toBeDisabled();
  });

  it('holds a stated size to whole packages and a picked unit, on their fields', async () => {
    const server = openRestock(SOUP);
    askSize();
    typeSize('3');
    typeQuantity('1.5');

    await confirm();

    expect(screen.getByText(t('packageSize.wholePackages'))).toBeOnTheScreen();
    expect(screen.getByText(t('packageSize.unitRequired'))).toBeTruthy();
    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([]);
  });
});

describe('a stack of pieces shown in dozens', () => {
  const fractions = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4];
  const eggs = (pieces: number): PantryItemSeed => ({
    id: 'eggs',
    name: 'Eggs',
    quantity: pieces,
    unit: { symbol: 'pc' },
    displayUnit: { symbol: 'doz', of: 'pc', factor: 12, fractions },
    displayAmount: { value: pieces / 12, unit: 'doz' },
    restockUnits: [{ symbol: 'doz', of: 'pc', factor: 12, fractions }],
  });

  it.each<[string, number, string]>([
    ['in dozens when it is a common fraction of one', 36, '4 doz'],
    ['in pieces otherwise, never a decimal of a dozen', 11, '23 pc'],
  ])('reads the new total %s', (_case, pieces, total) => {
    openRestock(eggs(pieces));

    expect(
      screen.getByText(t('restockItem.willHave', { amount: total })),
    ).toBeOnTheScreen();
  });
});
