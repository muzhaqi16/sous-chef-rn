import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
  within,
} from '@testing-library/react-native';
import { aDeviceProfile } from '#/test-utils/builders/deviceProfile';
import {
  EdgeServer,
  renderOnDevice,
  settled,
} from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import { seedDevice } from '#/test-utils/builders/seed';
import {
  aLineTakenOff,
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
} from '#/test-utils/builders/shoppingList';
import { labelledField } from '#/test-utils/labelledField';
import { AUTOCOMPLETE_QUIET_MS } from '#features/catalog/hooks/useAutocompleteSearch';
import { MoveToPantryModal } from '#features/shoppingList/components/moveToPantry/MoveToPantryModal';
import { MoveToPantryPurchaseInfoDocument } from '#features/shoppingList/components/moveToPantry/MoveToPantryModal.generated';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { UnitType } from '#graphql/generated/schemaTypes';
import { PIECE_REF } from '#entities/unit/domain/unit';
import { translateIn } from '#i18n';
import { SearchUnitsDocument } from '#operations/item/unit.generated';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { useStore } from '#store';
import { localizeNumericHint } from '#utils/formatters/number';

const t = translateIn('shoppingList');
const tCatalog = translateIn('catalog');

const LINE_ID = 'sli-1';
const SIZE_UNIT = shoppingListTestIDs.moveToPantryPackageSizeUnit;

/** The units the device holds, which the server finds by the start of their name or symbol. */
const UNITS = [
  { id: 'unit-kg', name: 'kilogram', symbol: 'kg', type: UnitType.Weight },
  { id: 'unit-gal', name: 'gallon', symbol: 'gal', type: UnitType.Volume },
  { id: 'unit-can', name: 'can', symbol: 'can', type: UnitType.Count },
  { id: 'unit-box', name: 'box', symbol: 'box', type: UnitType.Count },
  { id: 'unit-l', name: 'liter', symbol: 'L', type: UnitType.Volume },
  { id: 'unit-piece', ...PIECE_REF, name: 'piece', type: UnitType.Count },
].map(unit => ({
  ...unit,
  localizedSymbolForms: { one: unit.symbol, other: unit.symbol },
  localizedNameForms: { one: unit.name, other: `${unit.name}s` },
}));

type Picked = 'kg' | 'gal' | 'can' | 'box';

/** The row a unit shows as in a field's list. */
const ROW_OF: Record<Picked, string> = {
  kg: 'kilogram',
  gal: 'gallon',
  can: 'can',
  box: 'box',
};

/** A server that finds the units, and holds no common units to preload. */
const findingUnits = () =>
  new EdgeServer().answersFrom(SearchUnitsDocument, variables => {
    const query: unknown = variables.query;
    return {
      searchUnits: UNITS.filter(
        unit =>
          typeof query === 'string' &&
          (unit.name.startsWith(query) || unit.symbol.startsWith(query)),
      ).map(({ id }) => ({ id })),
    };
  });

/** This case's server, which finds the units. */
let server: EdgeServer;

/** Milk, 2 gal, to buy: the line the sheet moves, unless a case says. */
const milk = (line: Partial<ShoppingListLineSeed> = {}) =>
  aListLine({
    id: LINE_ID,
    name: 'Milk',
    quantity: 2,
    unit: 'gal',
    unitType: UnitType.Volume,
    version: 1,
    ...line,
  });

const defaultProps = {
  visible: true,
  shoppingListItemId: LINE_ID,
  pantries: [
    { id: 'p1', name: 'Kitchen Pantry', isDefault: true },
    { id: 'p2', name: 'Garage', isDefault: false },
  ],
  selectedPantryId: 'p1',
  onClose: jest.fn(),
  onConfirm: jest.fn().mockResolvedValue(true),
  currency: 'USD',
  // Nobody may correct a store, and prices are off.
  storeCorrection: {
    homeId: null,
    canCorrect: () => false,
    showsStore: () => false,
  },
};

const ALDI = { id: 'store-1', name: 'ALDI' };
const GIANT_EAGLE = { id: 'store-2', name: 'Giant Eagle' };

/** Someone who may correct where the line was bought, with prices on. */
const mayCorrect = {
  homeId: null,
  canCorrect: () => true,
  showsStore: () => true,
};

/** The milk, bought: at `store`, or with none recorded. */
const boughtAt = (store?: typeof ALDI) =>
  milk({ bought: true, purchase: { quantity: 2, at: store } });

/** The sheet open on `line`, on a device holding it on list-1. */
const renderSheet = (
  props: Partial<React.ComponentProps<typeof MoveToPantryModal>> = {},
  line: ShoppingListLineSeed = milk(),
) =>
  renderOnDevice(<MoveToPantryModal {...defaultProps} {...props} />, {
    seed: [
      aShoppingList({ id: 'list-1', lines: [line] }),
      theReference({ units: UNITS }),
    ],
    link: server.link,
  });

const quantityInput = () =>
  screen.getByTestId(shoppingListTestIDs.moveToPantryQuantity);
const totalPaidInput = () =>
  within(labelledField(t('labels.totalPaid'))).getByPlaceholderText(
    localizeNumericHint('0.00'),
  );
const packageSizeInput = () =>
  within(labelledField(tCatalog('packageSize.eachHolds'))).getByPlaceholderText(
    localizeNumericHint(t('labels.eG145')),
  );

/** Lets the checks and the move a press or an edit started finish. */
const finished = () => act(async () => undefined);

/** Presses Move to Pantry, and lets its checks and the move finish. */
const confirm = async () => {
  await userEvent
    .setup()
    .press(screen.getByRole('button', { name: t('moveToPantry.title') }));
  await finished();
};
const typeQuantity = (text: string) =>
  fireEvent.changeText(quantityInput(), text);
const lineUnitField = () =>
  screen.getByPlaceholderText(t('moveToPantry.unitPlaceholder'));

/**
 * Types `unit` into a unit field, steps the field's search pause, and picks it
 * from what the server finds.
 */
async function pickUnit(
  field: ReturnType<typeof screen.getByTestId>,
  unit: Picked,
) {
  const nth = server.requestsFor(SearchUnitsDocument).length + 1;
  fireEvent.changeText(field, unit);
  await act(() => jest.advanceTimersByTimeAsync(AUTOCOMPLETE_QUIET_MS));
  await server.requested(SearchUnitsDocument, nth);
  await server.answered(SearchUnitsDocument, nth);
  fireEvent.press(screen.getByText(ROW_OF[unit]));
}

/**
 * As `pickUnit`, for a term searched before: it answers from the cache and
 * sends nothing, so no request is awaited.
 */
async function pickUnitAfterPause(
  field: ReturnType<typeof screen.getByTestId>,
  unit: Picked,
) {
  fireEvent.changeText(field, unit);
  await act(() => jest.advanceTimersByTimeAsync(AUTOCOMPLETE_QUIET_MS));
  fireEvent.press(screen.getByText(ROW_OF[unit]));
}

/** Types one package's size, then picks its unit or types one. */
async function typeSize(size: string, unit?: Picked | { typed: string }) {
  fireEvent.changeText(packageSizeInput(), size);
  if (unit === undefined) return;
  if (typeof unit === 'object') {
    fireEvent.changeText(screen.getByTestId(SIZE_UNIT), unit.typed);
    return;
  }
  await pickUnit(screen.getByTestId(SIZE_UNIT), unit);
}

beforeEach(() => {
  server = findingUnits();
});

afterEach(() => {
  jest.useRealTimers();
});

describe('MoveToPantryModal', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('a confirm the schema refuses', () => {
    it('names the field on the field rather than doing nothing', async () => {
      // Opened with no pantry picked, a bare confirm is refused on a field the
      // user can fix.
      renderSheet({ selectedPantryId: null });

      await confirm();

      expect(screen.getByText('Please select a pantry')).toBeTruthy();
      expect(defaultProps.onConfirm).not.toHaveBeenCalled();
    });
  });

  it('reports an emptied unit field, not only on confirm', async () => {
    jest.useFakeTimers();
    // The rule reports on the TEXT while reading the id, and the field writes
    // the text before dropping the id — so the write that empties the field
    // leaves nothing to re-run it.
    renderSheet();

    await pickUnit(lineUnitField(), 'kg');
    fireEvent.changeText(lineUnitField(), '');

    await finished();
    expect(screen.getByText(t('moveToPantry.selectUnitError'))).toBeTruthy();
  });

  // The API refuses a unit by a word no unit has.
  it('says a unit typed that nobody can name is not one it knows', async () => {
    useStore.setState({ isOnline: false });
    renderSheet();

    fireEvent.changeText(lineUnitField(), 'flagon');
    await confirm();

    expect(screen.getByText(t('errors.unknownUnit'))).toBeTruthy();
    expect(defaultProps.onConfirm).not.toHaveBeenCalled();
  });

  it.each([
    ['the Move to Pantry title', ['Move to pantry']],
    ['the item name', ['Milk']],
    ['the pantry options', ['Kitchen Pantry', 'Garage']],
    ['a Default badge on the default pantry', ['Default']],
    ['the Quantity input, marked required', ['Quantity *']],
    ['the Storage Type section', ['Storage type']],
    ['every storage state', ['Dry pantry', 'Fridge', 'Freezer']],
    ['the Expiration Date section', ['Expiration date']],
    ['a blank date as estimated', ['Leave blank for an estimate']],
    ['the Remove from shopping list toggle', ['Remove from shopping list']],
    ['the notes input', ['Notes (optional)']],
    // The same question Mark Purchased asks.
    ['the total paid question', ['Total paid']],
    ['the shopping list quantity with its unit', [/Shopping list quantity: 2/]],
  ])('renders %s', (_what, texts) => {
    renderSheet();
    for (const text of texts) expect(screen.getByText(text)).toBeTruthy();
  });

  it('offers the pantries as one choice, the chosen one checked', () => {
    renderSheet();
    const choice = within(screen.getByLabelText(t('labels.selectPantry')));

    expect(choice.getByRole('radio', { name: /Kitchen Pantry/ })).toBeChecked();
    expect(choice.getByRole('radio', { name: 'Garage' })).not.toBeChecked();
  });

  it('promises no estimated date without an account, since the server makes it', () => {
    renderSheet();
    act(() => seedDevice(aDeviceProfile()));

    expect(screen.getByText('Expiration date')).toBeTruthy();
    expect(screen.queryByText(t('instructions.expiryOptional'))).toBeNull();
  });

  it('does not render item info when shoppingListItemId is null', () => {
    renderSheet({ shoppingListItemId: null });
    expect(screen.queryByText('Milk')).toBeNull();
  });

  // A line with an amount always has a unit; one with none keeps its typed name.
  it('names the unit typed on a line holding no amount', () => {
    renderSheet(
      {},
      milk({ quantity: null, unit: undefined, unitName: 'gallons' }),
    );
    expect(screen.getByText(/Shopping list quantity: 1 gallons/)).toBeTruthy();
  });

  describe('a line naming no unit', () => {
    const NO_UNIT = { quantity: null, unit: undefined };

    it.each([
      ['pieces, confirmed at once', undefined, 'unit-piece'],
      ['the unit it is corrected to', 'liter', 'unit-l'],
    ])('moves in %s', async (_, typed, unitId) => {
      const onConfirm = jest.fn().mockResolvedValue(true);
      renderSheet({ onConfirm }, milk(NO_UNIT));
      expect(lineUnitField()).toHaveDisplayValue('pc');

      if (typed) fireEvent.changeText(lineUnitField(), typed);
      await confirm();

      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: { measured: { quantity: 1, unitId } },
        }),
      );
    });

    it('keeps a word no unit has, and says so on confirm', async () => {
      useStore.setState({ isOnline: false });
      const onConfirm = jest.fn();
      renderSheet({ onConfirm }, milk({ ...NO_UNIT, unitName: 'bunches' }));
      expect(lineUnitField()).toHaveDisplayValue('bunches');

      await confirm();

      expect(screen.getByText(t('errors.unknownUnit'))).toBeTruthy();
      expect(onConfirm).not.toHaveBeenCalled();
    });
  });

  it('asks whether the line leaves the list right after the amount, then where it was bought', () => {
    renderSheet({ storeCorrection: mayCorrect }, boughtAt(ALDI));

    const tree = JSON.stringify(screen.toJSON());
    const at = [
      t('labels.quantity'),
      t('moveToPantry.removeFromShopping'),
      tCatalog('storePicker.boughtAt', { store: ALDI.name }),
      t('moveToPantry.packageSizeHint'),
      t('moveToPantry.storageType'),
    ].map(label => tree.indexOf(`"${label}`));
    expect(at).not.toContain(-1);
    expect(at).toEqual([...at].sort((a, b) => a - b));
  });

  it('goes where the food is usually kept, unless a place is picked', async () => {
    const onConfirm = jest.fn().mockResolvedValue(false);
    renderSheet({ onConfirm });

    await confirm();
    expect(onConfirm.mock.lastCall?.[0]).toHaveProperty(
      'storageState',
      undefined,
    );

    fireEvent.press(
      screen.getByRole('radio', { name: t('storageState.FROZEN') }),
    );
    await confirm();
    expect(onConfirm.mock.lastCall?.[0]).toMatchObject({
      storageState: 'FROZEN',
    });
  });

  describe('the store it was bought at', () => {
    const storeLine = () =>
      screen.queryByTestId(shoppingListTestIDs.moveToPantryStore);

    it('is named with no way to change it for someone who may not', () => {
      renderSheet(
        { storeCorrection: { ...mayCorrect, canCorrect: () => false } },
        boughtAt(ALDI),
      );

      expect(
        screen.getByText(
          tCatalog('storePicker.boughtAt', { store: ALDI.name }),
        ),
      ).toBeTruthy();
      expect(screen.queryByRole('button', { name: /ALDI/ })).toBeNull();
    });

    it('is corrected as the move is confirmed', async () => {
      server.answers(SearchStoresDocument, {
        storesConnection: { edges: [{ node: GIANT_EAGLE }], totalCount: 1 },
      });
      const onConfirm = jest.fn().mockResolvedValue(true);
      renderSheet({ onConfirm, storeCorrection: mayCorrect }, boughtAt(ALDI));

      fireEvent.press(
        screen.getByTestId(shoppingListTestIDs.moveToPantryStore),
      );
      fireEvent.changeText(
        screen.getByTestId(shoppingListTestIDs.moveToPantryStoreField),
        'Gia',
      );
      await server.answered(SearchStoresDocument);
      fireEvent.press(screen.getByText(GIANT_EAGLE.name));

      expect(
        screen.getByText(
          tCatalog('storePicker.boughtAt', { store: GIANT_EAGLE.name }),
        ),
      ).toBeTruthy();
      expect(onConfirm).not.toHaveBeenCalled();

      await confirm();
      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({ correctedStore: GIANT_EAGLE }),
      );
    });

    it.each([
      ['offered', mayCorrect, true],
      ['left out', defaultProps.storeCorrection, false],
    ])(
      'is never waited for: %s, a line with none moves with none',
      async (_, storeCorrection, offered) => {
        const onConfirm = jest.fn().mockResolvedValue(true);
        renderSheet({ onConfirm, storeCorrection }, boughtAt());
        expect(storeLine() !== null).toBe(offered);

        await confirm();

        expect(onConfirm).toHaveBeenCalledTimes(1);
        expect(onConfirm.mock.calls[0][0]).not.toHaveProperty('correctedStore');
      },
    );
  });

  it('shows quantity as 1 when no quantity is set', () => {
    renderSheet({}, milk({ quantity: null }));
    expect(screen.getByText(/Shopping list quantity: 1/)).toBeTruthy();
  });

  describe('seeding from the recorded purchase', () => {
    const LB = { symbol: 'lb', type: UnitType.Weight };

    /** The unit a purchase was recorded in, which only the server holds. */
    const purchaseOf = (unit: {
      id?: string;
      symbol: string;
      type: UnitType;
    }) => ({
      shoppingListItem: {
        id: LINE_ID,
        version: 1,
        purchasesConnection: {
          pageInfo: { hasNextPage: false, endCursor: null },
          edges: [
            {
              node: {
                id: 'pu1',
                version: 1,
                unitLabel: unit.symbol,
                quantity: {
                  unit: { id: unit.id ?? 'u-purchase', type: unit.type },
                },
              },
            },
          ],
        },
      },
    });

    const NEEDS_COUNT =
      'A package size goes with a whole number of packages in a counted unit, like 2 jars. Leave it empty for an amount like 500 g.';
    const JAR_LINE = { unit: 'jar', unitType: UnitType.Count, unitName: 'jar' };
    // A line with an amount always has a unit; only one with none lacks it.
    const NO_UNIT_LINE = { quantity: null, unit: undefined };

    interface OpenWithPurchase {
      /** Overrides on the line being moved. */
      line?: Partial<ShoppingListLineSeed>;
      /** How many were bought; none recorded when null. */
      quantity?: number | null;
      /** The price of one; none recorded when null. */
      price?: number | null;
      /** The unit the purchase was recorded in. */
      unit?: { symbol: string; type: UnitType };
      /** The purchase is already read when the sheet opens. */
      warm?: boolean;
      onConfirm?: jest.Mock;
      onClose?: jest.Mock;
      /** What the sheet's header reads once it is seeded. */
      header?: string;
      askPrice?: boolean;
      /** The list's, which the price is in. */
      currency?: string;
      /** The units the device holds. */
      held?: { id: string; name: string; symbol: string; type: UnitType }[];
    }

    // A line requested as 2 but BOUGHT as 5 for $0.59 each. Mounted closed,
    // then opened: the seed runs on the closed -> open transition, which is
    // the lifecycle the sheet actually sees. Warm is an opening after one that
    // read the purchase.
    async function openWithPurchase({
      line,
      quantity: bought = 5,
      price = 0.59,
      unit = LB,
      warm = false,
      onConfirm = jest.fn().mockResolvedValue(true),
      onClose = jest.fn(),
      header = 'Purchased: 5 gal',
      askPrice,
      currency = 'USD',
      held = [],
    }: OpenWithPurchase = {}) {
      const props = { ...defaultProps, onConfirm, onClose, askPrice, currency };
      const purchased = milk({
        ...line,
        purchase: {
          ...(bought !== null && { quantity: bought }),
          ...(price !== null && {
            price: { amount: price, currencyCode: currency },
          }),
        },
      });
      const view = renderOnDevice(
        <MoveToPantryModal {...props} visible={false} />,
        {
          seed: [
            aShoppingList({ id: 'list-1', lines: [purchased] }),
            theReference({
              units: [...UNITS, ...held],
              currencies: [
                { id: 'cur-usd', currencyCode: 'USD', decimalPlaces: 2 },
                { id: 'cur-jpy', currencyCode: 'JPY', decimalPlaces: 0 },
              ],
            }),
          ],
          link: server.answers(
            MoveToPantryPurchaseInfoDocument,
            purchaseOf(unit),
          ).link,
        },
      );
      const reopen = () => {
        view.rerender(<MoveToPantryModal {...props} visible={false} />);
        view.rerender(<MoveToPantryModal {...props} />);
      };
      view.rerender(<MoveToPantryModal {...props} />);
      await server.answered(MoveToPantryPurchaseInfoDocument);
      if (warm) {
        // Read once, the purchase opens from the cache.
        reopen();
        await settled();
      }
      expect(screen.getByText(header)).toBeTruthy();
      return { onConfirm, onClose, reopen };
    }

    // The six-pack bought goes in as six cans with nothing typed; the API
    // sizes them from the item's own 250 mL record, so 1500 mL lands.
    it('IN-02: moves six cans bought as six cans, with nothing typed', async () => {
      const { onConfirm } = await openWithPurchase({
        line: { unit: 'can', unitType: UnitType.Count, unitName: 'can' },
        quantity: 6,
        price: 0.5,
        unit: { symbol: 'can', type: UnitType.Count },
        header: 'Purchased: 6 cans',
      });

      await confirm();

      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: { measured: { quantity: 6, unitId: 'unit-can' } },
        }),
      );
    });

    // The field shows the TOTAL, to the list currency's coins; the API stores
    // the price per unit.
    it.each([
      ['USD', 0.59, '2.95', '$0.59'],
      ['JPY', 333.33, '1667', '¥333'],
    ])(
      'prefills the amounts that were bought, not the ones requested, in %s',
      async (currency, price, total, perUnit) => {
        await openWithPurchase({ currency, price });

        expect(quantityInput()).toHaveDisplayValue('5');
        expect(totalPaidInput()).toHaveDisplayValue(total);
        expect(
          screen.getByText(
            t('purchaseAmountSheet.perUnitOfHint', {
              price: perUnit,
              unit: 'gal',
            }),
          ),
        ).toBeTruthy();
      },
    );

    it('prefills a fractional purchased quantity as a cooking fraction', async () => {
      await openWithPurchase({
        quantity: 1.25,
        price: 2,
        header: 'Purchased: 1 1/4 gal',
      });

      expect(quantityInput()).toHaveDisplayValue('1 1/4');
    });

    it('rounds a purchased quantity no fraction fits to three decimals', async () => {
      await openWithPurchase({
        quantity: 177.4412,
        price: null,
        header: 'Purchased: 177.441 gal',
      });

      expect(quantityInput()).toHaveDisplayValue('177.441');
    });

    it('sends the total paid, which the server records exactly', async () => {
      const { onConfirm } = await openWithPurchase();

      await confirm();

      expect(onConfirm).toHaveBeenCalled();
      const sent = onConfirm.mock.calls[0][0];
      expect(sent.amount).toEqual({
        measured: { quantity: 5, unitId: 'unit-gal' },
      });
      // The total as shown; the server derives the unit price, never the client.
      expect(sent.totalCost).toBeCloseTo(2.95, 10);
      expect(sent).not.toHaveProperty('actualPrice');
    });

    // Prices off, or a list that doesn't track them: nothing asks or sends one.
    it('asks for no amount paid, and sends none, when the list asks no price', async () => {
      const { onConfirm } = await openWithPurchase({ askPrice: false });

      expect(screen.queryByLabelText(t('labels.totalPaid'))).toBeNull();
      await confirm();

      expect(onConfirm).toHaveBeenCalled();
      expect(onConfirm.mock.calls[0][0].totalCost).toBeUndefined();
    });

    describe('a total paid that is no amount', () => {
      const INVALID_PAID =
        'Enter the amount paid, like 3.49, or leave it empty.';
      const typeTotal = (text: string) =>
        fireEvent.changeText(totalPaidInput(), text);

      // It was dropped without a word, or sent below zero.
      it.each(['-3', '4,99x'])(
        'refuses %p on the field and does not move',
        async typed => {
          const { onConfirm } = await openWithPurchase();

          typeTotal(typed);
          await confirm();

          expect(screen.getByText(INVALID_PAID)).toBeTruthy();
          expect(onConfirm).not.toHaveBeenCalled();
        },
      );

      it('clears the refusal once fixed, and sends the total', async () => {
        const { onConfirm } = await openWithPurchase();
        typeTotal('4,99x');
        await confirm();
        expect(screen.getByText(INVALID_PAID)).toBeTruthy();

        typeTotal('3.49');
        await finished();
        expect(screen.queryByText(INVALID_PAID)).toBeNull();
        await confirm();

        expect(onConfirm).toHaveBeenCalledWith(
          expect.objectContaining({ totalCost: 3.49 }),
        );
      });
    });

    it('holds the per-unit price when fewer units are stocked', async () => {
      const { onConfirm } = await openWithPurchase();

      typeQuantity('3');

      // The total follows the quantity; the unit price is what was paid.
      expect(totalPaidInput()).toHaveDisplayValue('1.77');

      await confirm();
      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: { measured: { quantity: 3, unitId: 'unit-gal' } },
          totalCost: 1.77,
        }),
      );
    });

    it('closes once the move stands', async () => {
      const { onClose } = await openWithPurchase();

      await confirm();

      expect(onClose).toHaveBeenCalled();
    });

    it('keeps what was typed when the move is refused, though the line left the list as it was sent', async () => {
      const { onConfirm, onClose } = await openWithPurchase({
        onConfirm: jest.fn(async () => {
          seedDevice(aLineTakenOff(LINE_ID));
          return false;
        }),
      });
      typeQuantity('3');

      await confirm();

      expect(onConfirm).toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
      expect(quantityInput()).toHaveDisplayValue('3');
    });

    it('sends a whole count of jars with their size as packages', async () => {
      jest.useFakeTimers();
      // A 22 oz jar moving onto a 32 oz stack keeps its size, counted in jars.
      const { onConfirm } = await openWithPurchase({
        line: JAR_LINE,
        header: 'Purchased: 5 jars',
      });

      await typeSize('22', 'kg');
      await confirm();

      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: {
            packages: {
              count: 5,
              size: { netWeight: 22, netWeightUnitId: 'unit-kg' },
              unitId: 'unit-jar',
            },
          },
        }),
      );
    });

    it('sends a count of cans in a case as what the case holds', async () => {
      jest.useFakeTimers();
      const { onConfirm } = await openWithPurchase({
        line: JAR_LINE,
        header: 'Purchased: 5 jars',
      });

      await typeSize('10', 'can');
      await confirm();

      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: { packages: { count: 5, unitId: 'unit-jar' } },
          measurementProfile: {
            portionUnitId: 'unit-can',
            portionsPerTrackingUnit: 10,
          },
        }),
      );
    });

    it('sends packs of the unit counted in as what they hold', async () => {
      jest.useFakeTimers();
      const { onConfirm } = await openWithPurchase({
        line: { unit: 'can', unitType: UnitType.Count, unitName: 'can' },
        header: 'Purchased: 5 cans',
      });

      await typeSize('6', 'can');
      await confirm();

      const [input] = onConfirm.mock.lastCall ?? [];
      expect(input).toMatchObject({
        amount: { measured: { quantity: 30, unitId: 'unit-can' } },
      });
      expect(input.measurementProfile).toBeUndefined();
    });

    // A size is one package's: beside an amount (5 gallons) it would read as
    // five packages of it, so the sheet asks instead of sending it.
    it('refuses a package size beside an amount, on the size', async () => {
      jest.useFakeTimers();
      const { onConfirm } = await openWithPurchase();

      await typeSize('22', 'kg');
      await confirm();

      expect(screen.getByText(NEEDS_COUNT)).toBeTruthy();
      expect(onConfirm).not.toHaveBeenCalled();
    });

    // 64 fl oz with a size of 1 box is one box of 64 fl oz, stated the other
    // way round.
    it('reads an amount with a count of packages in its size as that many packages of it', async () => {
      jest.useFakeTimers();
      const { onConfirm } = await openWithPurchase();

      await typeSize('1', 'box');
      await confirm();

      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: {
            packages: {
              count: 1,
              size: { netWeight: 5, netWeightUnitId: 'unit-gal' },
              unitId: 'unit-box',
            },
          },
        }),
      );
      expect(screen.queryByText(NEEDS_COUNT)).toBeNull();
    });

    it('opens again with no package size from the last time', async () => {
      const { reopen } = await openWithPurchase();
      await typeSize('1');

      reopen();

      await settled();
      expect(packageSizeInput()).toHaveDisplayValue('');
    });

    describe('with the units the device holds', () => {
      const CARTON = {
        id: 'unit-carton',
        name: 'carton',
        symbol: 'carton',
        type: UnitType.Count,
      };
      afterEach(() => {
        useStore.setState({ isOnline: true });
      });

      // The shopper types the container rather than picking it, one letter
      // wrong: "1 cartoon" beside the 5 gal bought.
      it('reads a unit typed and not picked as the unit it names', async () => {
        const { onConfirm } = await openWithPurchase({ held: [CARTON] });

        await typeSize('1', { typed: 'cartoon' });
        // Named as it is typed: nothing says it is unknown.
        expect(screen.queryByText(/isn't a unit we know/)).toBeNull();
        await confirm();

        expect(onConfirm).toHaveBeenCalledWith(
          expect.objectContaining({
            amount: {
              packages: {
                count: 1,
                size: { netWeight: 5, netWeightUnitId: 'unit-gal' },
                unitId: 'unit-carton',
              },
            },
            totalCost: 2.95,
          }),
        );
        expect(screen.getByTestId(SIZE_UNIT)).toHaveDisplayValue('carton');
      });

      it('says a typed unit nobody can name is not one it knows', async () => {
        useStore.setState({ isOnline: false });
        const { onConfirm } = await openWithPurchase({ held: [CARTON] });

        await typeSize('1', { typed: 'flagon' });
        await confirm();

        expect(screen.getByText(t('errors.unknownUnit'))).toBeTruthy();
        expect(onConfirm).not.toHaveBeenCalled();
      });
    });

    // Bought as 5 gal for $2.95, stocked as 1 box of 5 gal: the same purchase,
    // so the same $2.95, never 1 × the price of a gallon.
    it('keeps what was paid when the purchase is restated in another unit', async () => {
      // Box is picked twice, and its second search sends nothing.
      jest.useFakeTimers();
      const { onConfirm } = await openWithPurchase();

      typeQuantity('1');
      expect(totalPaidInput()).toHaveDisplayValue('0.59');
      await pickUnitAfterPause(lineUnitField(), 'box');
      expect(totalPaidInput()).toHaveDisplayValue('2.95');
      // Back in the unit it was paid in, the price follows the quantity again.
      await pickUnitAfterPause(lineUnitField(), 'gal');
      typeQuantity('2');
      expect(totalPaidInput()).toHaveDisplayValue('1.18');
      await pickUnitAfterPause(lineUnitField(), 'box');
      expect(totalPaidInput()).toHaveDisplayValue('2.95');

      fireEvent.changeText(packageSizeInput(), '5');
      await pickUnitAfterPause(screen.getByTestId(SIZE_UNIT), 'kg');
      await confirm();

      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: {
            packages: {
              count: 2,
              size: { netWeight: 5, netWeightUnitId: 'unit-kg' },
              unitId: 'unit-box',
            },
          },
          totalCost: 2.95,
        }),
      );
    });

    it('still refuses a part of a package in the size', async () => {
      jest.useFakeTimers();
      const { onConfirm } = await openWithPurchase();

      await typeSize('1.5', 'box');
      await confirm();

      expect(screen.getByText(NEEDS_COUNT)).toBeTruthy();
      expect(onConfirm).not.toHaveBeenCalled();
    });

    // The rule reads the quantity but reports on the size, so fixing the count
    // has to re-run it.
    it('clears the size refusal once the count is fixed', async () => {
      jest.useFakeTimers();
      await openWithPurchase({ line: JAR_LINE, header: 'Purchased: 5 jars' });

      typeQuantity('2.5');
      await typeSize('22', 'kg');
      await confirm();
      expect(screen.getByText(NEEDS_COUNT)).toBeTruthy();

      typeQuantity('2');

      await finished();
      expect(screen.queryByText(NEEDS_COUNT)).toBeNull();
    });

    it('raises no size refusal while the count is still being typed', async () => {
      jest.useFakeTimers();
      await openWithPurchase({
        price: 1,
        line: JAR_LINE,
        header: 'Purchased: 5 jars',
      });
      await typeSize('22', 'kg');

      typeQuantity('2.5');
      await finished();
      expect(totalPaidInput()).toHaveDisplayValue('2.5');

      expect(screen.queryByText(NEEDS_COUNT)).toBeNull();
    });

    // A line with no unit of its own counts in the purchase's, so the
    // purchase's kind decides whether a size can go with it, on its first
    // read and on one already made alike.
    it.each(['cold', 'warm'])(
      'takes a size beside a count the purchase was recorded in (%s cache)',
      async warmth => {
        jest.useFakeTimers();
        const { onConfirm } = await openWithPurchase({
          unit: { symbol: 'jar', type: UnitType.Count },
          line: NO_UNIT_LINE,
          warm: warmth === 'warm',
          header: 'Purchased: 5 jars',
        });

        await typeSize('22', 'kg');
        await confirm();

        expect(onConfirm).toHaveBeenCalledWith(
          expect.objectContaining({
            amount: {
              packages: {
                count: 5,
                size: { netWeight: 22, netWeightUnitId: 'unit-kg' },
                unitId: 'u-purchase',
              },
            },
          }),
        );
        expect(screen.queryByText(NEEDS_COUNT)).toBeNull();
      },
    );

    it('asks for the unit of a size given without one', async () => {
      const { onConfirm } = await openWithPurchase();

      await typeSize('22');
      await confirm();

      expect(screen.getByText(t('errors.field.netWeight'))).toBeTruthy();
      expect(onConfirm).not.toHaveBeenCalled();
    });

    it('takes the unit from the purchase when the line carries none', async () => {
      // A line's own unit is nullable and `Purchase.unit` is not, so the
      // header names the unit the fields resolved to, the one the move sends.
      const { onConfirm } = await openWithPurchase({
        line: NO_UNIT_LINE,
        header: 'Purchased: 5 lb',
      });

      await confirm();

      expect(onConfirm).toHaveBeenCalled();
      expect(onConfirm.mock.calls[0][0].amount.measured.unitId).toBe(
        'u-purchase',
      );
    });

    it('keeps a unit picked before the purchase landed', async () => {
      server.answers(MoveToPantryPurchaseInfoDocument, purchaseOf(LB));
      const onConfirm = jest.fn().mockResolvedValue(true);
      renderSheet(
        { onConfirm },
        milk({ ...NO_UNIT_LINE, purchase: { quantity: 5 } }),
      );
      fireEvent.changeText(lineUnitField(), 'liter');

      await server.answered(MoveToPantryPurchaseInfoDocument);
      await confirm();

      expect(onConfirm.mock.calls[0][0].amount.measured.unitId).toBe('unit-l');
    });

    it('keeps the price of one in the unit bought, whatever unit was typed first', async () => {
      server.answers(
        MoveToPantryPurchaseInfoDocument,
        purchaseOf({ id: 'unit-gal', symbol: 'gal', type: UnitType.Volume }),
      );
      renderSheet(
        {},
        milk({
          ...NO_UNIT_LINE,
          purchase: {
            quantity: 5,
            price: { amount: 0.59, currencyCode: 'USD' },
          },
        }),
      );
      fireEvent.changeText(lineUnitField(), 'liter');
      await server.answered(MoveToPantryPurchaseInfoDocument);

      // In another unit the purchase cost what it cost.
      typeQuantity('3');
      expect(totalPaidInput()).toHaveDisplayValue('2.95');
      fireEvent.changeText(lineUnitField(), 'gal');
      expect(totalPaidInput()).toHaveDisplayValue('1.77');
      await finished();
    });

    it('asks for the unit of a bought line while the one it was bought in is unknown', async () => {
      server.fails(MoveToPantryPurchaseInfoDocument, new Error('down'));
      const onConfirm = jest.fn();
      renderSheet(
        { onConfirm },
        milk({ ...NO_UNIT_LINE, purchase: { quantity: 5 } }),
      );
      expect(lineUnitField()).toHaveDisplayValue('');
      await server.answered(MoveToPantryPurchaseInfoDocument);

      await confirm();

      expect(screen.getByText(t('moveToPantry.selectUnitError'))).toBeTruthy();
      expect(onConfirm).not.toHaveBeenCalled();
    });

    it('counts a bought line in pieces once the server holds no purchase of it', async () => {
      server.answers(MoveToPantryPurchaseInfoDocument, {
        shoppingListItem: {
          id: LINE_ID,
          version: 1,
          purchasesConnection: {
            pageInfo: { hasNextPage: false, endCursor: null },
            edges: [],
          },
        },
      });
      renderSheet({}, milk({ ...NO_UNIT_LINE, purchase: { quantity: 5 } }));

      await server.answered(MoveToPantryPurchaseInfoDocument);

      expect(lineUnitField()).toHaveDisplayValue('pc');
    });

    it('prices one in the unit the field shows', async () => {
      await openWithPurchase();
      const priceOfOne = (unit: string) =>
        screen.queryByText(
          t('purchaseAmountSheet.perUnitOfHint', { price: '$0.59', unit }),
        );
      expect(priceOfOne('gal')).toBeTruthy();

      fireEvent.changeText(lineUnitField(), 'liter');
      await finished();

      expect(priceOfOne('liter')).toBeTruthy();
      expect(priceOfOne('gal')).toBeNull();
    });

    it("keeps the line's own unit when a purchase names a different one", async () => {
      // Warm: the normal path after Mark Purchased, where the reset and the
      // seed run in the same render pass and the purchase's unit must not
      // win over the one the line and the header show.
      const { onConfirm } = await openWithPurchase({ warm: true });

      await confirm();
      expect(onConfirm).toHaveBeenCalled();

      // The line's unit, not `u-purchase`.
      expect(onConfirm.mock.calls[0][0].amount.measured.unitId).toBe(
        'unit-gal',
      );
    });

    it('falls back to the requested quantity when nothing was recorded', async () => {
      await openWithPurchase({
        quantity: null,
        price: null,
        header: 'Shopping list quantity: 2 gal',
      });

      expect(quantityInput()).toHaveDisplayValue('2');
      expect(totalPaidInput()).toHaveDisplayValue('');
    });
  });

  it('resets form when modal opens with new item', () => {
    const view = renderSheet({
      visible: false,
      shoppingListItemId: null,
    });
    view.rerender(<MoveToPantryModal {...defaultProps} />);
    expect(screen.getByText('Milk')).toBeTruthy();
  });

  it('renders with empty pantries list', () => {
    renderSheet({ pantries: [] });
    // Should still render but without pantry selector
    expect(screen.getByText('Milk')).toBeTruthy();
    expect(screen.queryByText('Select pantry')).toBeNull();
  });

  it('hides empty pantries section label when no pantries', () => {
    renderSheet({ pantries: [] });
    expect(screen.queryByText('Kitchen Pantry')).toBeNull();
    expect(screen.queryByText('Garage')).toBeNull();
  });
});
