import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { theReference } from '#/test-utils/builders/reference';
import { aPantry, type PantryItemSeed } from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { UnitType } from '#domain/measure';
import { Button } from '#components/molecules/Button';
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
/** Five cases of soup, restocked by the case or the can. */
const SOUP: PantryItemSeed = {
  id: 'soup',
  name: 'Soup',
  quantity: 5,
  unit: { symbol: 'case' },
  restockUnits: [{ symbol: 'case' }, { symbol: 'can' }],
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
      removeItem={nothing}
      navigateTo={{ pantryItem: () => undefined }}
      createLocation={nothing}
      creatingLocation={false}
    >
      <RestockOpener itemId={stack.id} />
    </PantryModalsProvider>,
    {
      seed: [
        anAccount({ pricesOn }),
        aPantry({ id: 'p1', items: [stack] }),
        theReference({ units: [...found, ...units] }),
      ],
      link: server.link,
    },
  );
  fireEvent.press(screen.getByText('Open'));
  return server;
}

const QUANTITY = () => t('restockItem.quantityToAdd');
const COST_PER_UNIT = () => t('restockItem.costPerUnit');
const TOTAL_PAID = () => t('labels.totalPaid');
const EACH_HOLDS = () => tCatalog('packageSize.eachHolds');
const AMOUNT_HINT = () => localizeNumericHint(t('labels.eG1114Or15'));
const MONEY_HINT = () => localizeNumericHint('0.00');
const SIZE_HINT = () => localizeNumericHint(t('labels.eG145'));
const INVALID_PAID = () => t('errors.invalidAmountPaid');
const TITLE = () => t('restockItem.title');

const typeInto = (label: string, placeholder: string, text: string) =>
  fireEvent.changeText(
    within(labelledField(label)).getByPlaceholderText(placeholder),
    text,
  );
const typeQuantity = (text: string) =>
  typeInto(QUANTITY(), AMOUNT_HINT(), text);
const typeCost = (label: string, text: string) =>
  typeInto(label, MONEY_HINT(), text);
const amountInput = () =>
  within(labelledField(QUANTITY())).getByPlaceholderText(AMOUNT_HINT());

// The form checks as it confirms, and re-checks a field edited after a
// confirm, both asynchronously: each awaits the user's event.
const confirm = () =>
  userEvent.setup().press(screen.getByLabelText(t('labels.restock')));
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
  it('restocks one of the stack’s own unit, asking no cost with prices off, and closes as it is sent', async () => {
    const server = openRestock(FLOUR, { pricesOn: false });
    expect(screen.queryByLabelText(COST_PER_UNIT())).toBeNull();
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

  it('sends what was paid, in the account’s currency, the notes and the expiry', async () => {
    const server = openRestock();

    typeQuantity('2');
    typeCost(COST_PER_UNIT(), '1.25');
    typeCost(TOTAL_PAID(), '2.50');
    typeInto(t('labels.notes'), t('restockItem.notesPlaceholder'), 'on sale');
    fireEvent.press(screen.getByText(t('instructions.expiryOptional')));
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
        // The price of one of the unit restocked in.
        unitPrice: {
          money: { amount: '1.25', currencyCode: 'USD' },
          per: { value: 1, unit: { id: 'unit-lbs' } },
        },
        totalPrice: { amount: '2.5', currencyCode: 'USD' },
        expiresOn: expect.stringMatching(/-20$/),
      }),
    ]);
  });

  it('starts fresh each time it opens, with no error left from the last', async () => {
    openRestock();
    typeQuantity('3');
    typeCost(COST_PER_UNIT(), '1.25');
    typeCost(TOTAL_PAID(), '-3');
    await confirm();
    expect(
      within(labelledField(TOTAL_PAID())).getByText(INVALID_PAID()),
    ).toBeTruthy();

    fireEvent.press(screen.getByLabelText(t('labels.close')));
    discard();
    fireEvent.press(screen.getByText('Open'));

    expect(amountInput()).toHaveDisplayValue('1');
    expect(screen.queryByDisplayValue('1.25')).toBeNull();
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
    expect(within(labelledField(QUANTITY())).getByText(reason)).toBeTruthy();

    typeQuantity('2');

    expect(within(labelledField(QUANTITY())).queryByText(reason)).toBeNull();
  });
});

describe('an entry that cannot be restocked', () => {
  // Negatives were sent as typed, and `4,99x` was read as 4.99.
  it.each([
    { label: TOTAL_PAID, hint: MONEY_HINT, typed: '-3', error: INVALID_PAID },
    {
      label: TOTAL_PAID,
      hint: MONEY_HINT,
      typed: '4,99x',
      error: INVALID_PAID,
    },
    {
      label: COST_PER_UNIT,
      hint: MONEY_HINT,
      typed: '-3',
      error: INVALID_PAID,
    },
    {
      label: QUANTITY,
      hint: AMOUNT_HINT,
      typed: '0',
      error: () => t('errors.invalidQuantity'),
    },
  ])(
    'refuses $typed on its field, not in an alert, and restocks nothing',
    async ({ label, hint, typed, error }) => {
      const server = openRestock();

      typeInto(label(), hint(), typed);
      await confirm();

      expect(within(labelledField(label())).getByText(error())).toBeTruthy();
      expect(alertService.alert).not.toHaveBeenCalled();
      expect(server.requestsFor(RestockPantryItemDocument)).toEqual([]);
    },
  );

  it('says nothing before a confirm, and clears once fixed', async () => {
    openRestock();

    typeCost(TOTAL_PAID(), '-3');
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
  const typeSize = (text: string) => typeInto(EACH_HOLDS(), SIZE_HINT(), text);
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
    typeSize('12');
    await pickSizeUnit(server, 'can', 'can');

    await confirm();
    await server.receives(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      soupRestocked({ portionsPerPackage: 12 }),
    ]);
  });

  it('adds what packs of the stack’s own unit hold, sharing the cost of one', async () => {
    const server = openRestock({
      ...SOUP,
      unit: { symbol: 'can' },
      restockUnits: [{ symbol: 'can' }],
    });
    askSize();
    typeSize('4');
    await pickSizeUnit(server, 'can', 'can');
    typeQuantity('2');
    typeCost(COST_PER_UNIT(), '5');

    expect(
      screen.getByText(`${t('restockItem.newQuantityPrefix')}13 cans`),
    ).toBeOnTheScreen();
    await confirm();
    await server.receives(RestockPantryItemDocument);

    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([
      soupRestocked({
        stockAmount: measured(8, 'unit-can'),
        unitPrice: {
          money: { amount: '1.25', currencyCode: 'USD' },
          per: { value: 1, unit: { id: 'unit-can' } },
        },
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
    expect(screen.getByLabelText(t('labels.restock'))).toBeDisabled();
  });

  it('holds a stated size to whole packages and a picked unit, on their fields', async () => {
    const server = openRestock(SOUP);
    askSize();
    typeSize('3');
    typeQuantity('1.5');

    await confirm();

    expect(
      within(labelledField(QUANTITY())).getByText(
        t('packageSize.wholePackages'),
      ),
    ).toBeTruthy();
    expect(screen.getByText(t('packageSize.unitRequired'))).toBeTruthy();
    expect(server.requestsFor(RestockPantryItemDocument)).toEqual([]);
  });
});

describe('a stack of pieces shown in dozens', () => {
  const eggs = (
    pieces: number,
    fractions = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4],
  ): PantryItemSeed => ({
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
      screen.getByText(`${t('restockItem.newQuantityPrefix')}${total}`),
    ).toBeOnTheScreen();
  });

  it('takes a quick fraction of a dozen as the amount', () => {
    openRestock(eggs(36, [1 / 2]));

    fireEvent.press(screen.getByText('1/2 doz'));

    expect(amountInput()).toHaveDisplayValue('1/2');
  });
});
