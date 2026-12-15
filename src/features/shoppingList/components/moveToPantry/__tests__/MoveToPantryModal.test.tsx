import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import type { ViewProps } from 'react-native';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { theReference } from '#/test-utils/builders/reference';
import {
  aListLine,
  aShoppingList,
  type ShoppingListLineSeed,
} from '#/test-utils/builders/shoppingList';
import { drainTimers } from '#/test-utils/drainTimers';
import { MoveToPantryModal } from '#features/shoppingList/components/moveToPantry/MoveToPantryModal';
import { MoveToPantryPurchaseInfoDocument } from '#features/shoppingList/components/moveToPantry/MoveToPantryModal.generated';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { UnitType } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import { SearchUnitsDocument } from '#operations/item/unit.generated';
import { useStore } from '#store';

jest.mock('#components/atoms/BottomSheetFormScrollView', () => {
  const RN = require('react-native');
  return {
    BottomSheetFormScrollView: (props: ViewProps) =>
      require('react').createElement(RN.View, props),
  };
});

jest.mock('#components/organisms/Header', () => {
  const RN = require('react-native');
  const R = require('react');
  return {
    // Actions are rendered, not just the title: the confirm tap is the only way
    // to observe what the sheet sends.
    Header: ({
      title,
      rightActions = [],
    }: {
      title: string;
      rightActions?: Array<{ icon: string; onPress: () => void }>;
    }) =>
      R.createElement(
        RN.View,
        null,
        R.createElement(RN.Text, null, title),
        ...rightActions.map((action, index) =>
          R.createElement(
            RN.Text,
            {
              key: index,
              testID: `header-action-${action.icon}`,
              onPress: action.onPress,
            },
            action.icon,
          ),
        ),
      ),
  };
});

jest.mock('#components/molecules/FractionInput', () => {
  const RN = require('react-native');
  const R = require('react');
  return {
    FractionInput: ({
      label,
      value,
      onChangeText,
    }: {
      label: string;
      value?: string;
      onChangeText?: (text: string) => void;
    }) =>
      R.createElement(
        RN.View,
        null,
        R.createElement(RN.Text, null, label),
        R.createElement(RN.TextInput, {
          testID: 'move-to-pantry-quantity',
          value,
          onChangeText,
        }),
      ),
  };
});

jest.mock('#components/atoms/FormInput', () => {
  const RN = require('react-native');
  const R = require('react');
  return {
    FormInput: ({
      label,
      value,
      onChangeText,
      placeholder,
      error,
    }: {
      label: string;
      value?: string;
      onChangeText?: (text: string) => void;
      placeholder?: string;
      error?: string;
    }) =>
      R.createElement(
        RN.View,
        null,
        R.createElement(RN.Text, null, label),
        R.createElement(RN.TextInput, {
          testID: `move-to-pantry-field-${label}`,
          value,
          onChangeText,
          placeholder,
        }),
        error ? R.createElement(RN.Text, null, error) : null,
      ),
  };
});

jest.mock('#components/atoms/Icon', () => ({
  Icon: () => null,
}));

const LINE_ID = 'sli-1';
const SIZE_UNIT = shoppingListTestIDs.moveToPantryPackageSizeUnit;

/** The units the device holds, which the server finds by the start of their name or symbol. */
const UNITS = [
  { id: 'unit-kg', name: 'kilogram', symbol: 'kg', type: UnitType.Weight },
  { id: 'unit-gal', name: 'gallon', symbol: 'gal', type: UnitType.Volume },
  { id: 'unit-can', name: 'can', symbol: 'can', type: UnitType.Count },
  { id: 'unit-box', name: 'box', symbol: 'box', type: UnitType.Count },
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
};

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
    link: findingUnits().link,
  });

const confirm = () =>
  fireEvent.press(screen.getByTestId('header-action-checkmark'));
const typeQuantity = (text: string) =>
  fireEvent.changeText(screen.getByTestId('move-to-pantry-quantity'), text);
const quantity = () =>
  screen.getByTestId('move-to-pantry-quantity').props.value;
const totalPaid = () =>
  screen.getByTestId('move-to-pantry-field-Total paid').props.value;
const packageSize = () =>
  screen.getByTestId('move-to-pantry-field-Each holds').props.value;
const lineUnitField = () =>
  screen.getByPlaceholderText(t('moveToPantry.unitPlaceholder'));

/** Types `unit` into a unit field and picks it from what the server finds. */
async function pickUnit(
  field: ReturnType<typeof screen.getByTestId>,
  unit: Picked,
) {
  fireEvent.changeText(field, unit);
  await drainTimers();
  fireEvent.press(screen.getByText(ROW_OF[unit]));
}

/** Types one package's size, then picks its unit or types one. */
async function typeSize(size: string, unit?: Picked | { typed: string }) {
  fireEvent.changeText(
    screen.getByTestId('move-to-pantry-field-Each holds'),
    size,
  );
  if (unit === undefined) return;
  if (typeof unit === 'object') {
    fireEvent.changeText(screen.getByTestId(SIZE_UNIT), unit.typed);
    return;
  }
  await pickUnit(screen.getByTestId(SIZE_UNIT), unit);
}

beforeEach(() => {
  jest.useFakeTimers();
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

      confirm();

      await drainTimers();
      expect(screen.getByText('Please select a pantry')).toBeTruthy();
      expect(defaultProps.onConfirm).not.toHaveBeenCalled();
    });
  });

  it('reports an emptied unit field, not only on confirm', async () => {
    // The rule reports on the TEXT while reading the id, and the field writes
    // the text before dropping the id — so the write that empties the field
    // leaves nothing to re-run it.
    renderSheet();

    await pickUnit(lineUnitField(), 'kg');
    fireEvent.changeText(lineUnitField(), '');

    await drainTimers();
    expect(screen.getByText(t('moveToPantry.selectUnitError'))).toBeTruthy();
  });

  // The API refuses a unit by a word no unit has.
  it('says a unit typed that nobody can name is not one it knows', async () => {
    useStore.setState({ isOnline: false });
    renderSheet();

    fireEvent.changeText(lineUnitField(), 'flagon');
    confirm();

    await drainTimers();
    expect(screen.getByText(t('moveToPantry.unknownUnit'))).toBeTruthy();
    expect(defaultProps.onConfirm).not.toHaveBeenCalled();
  });

  it.each([
    ['the Move to Pantry title', ['Move to Pantry']],
    ['the item name', ['Milk']],
    ['the pantry options', ['Kitchen Pantry', 'Garage']],
    ['a Default badge on the default pantry', ['Default']],
    ['the Quantity input', ['Quantity']],
    ['the Storage Type section', ['Storage Type']],
    ['every storage state', ['Ambient', 'Refrigerated', 'Frozen']],
    ['the Expiration Date section', ['Expiration Date']],
    ['a blank date as estimated', ['Leave blank for an estimate']],
    ['the Remove from shopping list toggle', ['Remove from shopping list']],
    ['the notes input', ['Notes (Optional)']],
    // The same question Mark Purchased asks.
    ['the total paid question', ['Total paid']],
    ['the shopping list quantity with its unit', [/Shopping list quantity: 2/]],
  ])('renders %s', (_what, texts) => {
    renderSheet();
    for (const text of texts) expect(screen.getByText(text)).toBeTruthy();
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

  it('shows quantity as 1 when no quantity is set', () => {
    renderSheet({}, milk({ quantity: null }));
    expect(screen.getByText(/Shopping list quantity: 1/)).toBeTruthy();
  });

  describe('seeding from the recorded purchase', () => {
    const LB = { symbol: 'lb', type: UnitType.Weight };

    /** The unit a purchase was recorded in, which only the server holds. */
    const purchaseOf = (unit: { symbol: string; type: UnitType }) => ({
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
                quantity: { unit: { id: 'u-purchase', type: unit.type } },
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
      held = [],
    }: OpenWithPurchase = {}) {
      const props = { ...defaultProps, onConfirm, onClose, askPrice };
      const purchased = milk({
        ...line,
        purchase: {
          ...(bought !== null && { quantity: bought }),
          ...(price !== null && {
            price: { amount: price, currencyCode: 'USD' },
          }),
        },
      });
      const view = renderOnDevice(
        <MoveToPantryModal {...props} visible={false} />,
        {
          seed: [
            aShoppingList({ id: 'list-1', lines: [purchased] }),
            theReference({ units: [...UNITS, ...held] }),
          ],
          link: findingUnits().answers(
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
      await drainTimers();
      if (warm) {
        reopen();
        await drainTimers();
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
        header: 'Purchased: 6 can',
      });

      confirm();
      await drainTimers();

      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: { measured: { quantity: 6, unitId: 'unit-can' } },
        }),
      );
    });

    it('prefills the amounts that were bought, not the ones requested', async () => {
      await openWithPurchase();

      expect(quantity()).toBe('5');
      // The field shows the TOTAL; the API stores the $0.59 per unit.
      expect(totalPaid()).toBe('2.95');
    });

    it('prefills a fractional purchased quantity as a cooking fraction', async () => {
      await openWithPurchase({
        quantity: 1.25,
        price: 2,
        header: 'Purchased: 1 1/4 gal',
      });

      expect(quantity()).toBe('1 1/4');
    });

    it('rounds a purchased quantity no fraction fits to three decimals', async () => {
      await openWithPurchase({
        quantity: 177.4412,
        price: null,
        header: 'Purchased: 177.441 gal',
      });

      expect(quantity()).toBe('177.441');
    });

    it('sends the total paid, which the server records exactly', async () => {
      const { onConfirm } = await openWithPurchase();

      confirm();

      await drainTimers();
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

      expect(
        screen.queryByTestId('move-to-pantry-field-Total paid'),
      ).toBeNull();
      confirm();

      await drainTimers();
      expect(onConfirm).toHaveBeenCalled();
      expect(onConfirm.mock.calls[0][0].totalCost).toBeUndefined();
    });

    describe('a total paid that is no amount', () => {
      const INVALID_PAID =
        'Enter the amount paid, like 3.49, or leave it empty.';
      const typeTotal = (text: string) =>
        fireEvent.changeText(
          screen.getByTestId('move-to-pantry-field-Total paid'),
          text,
        );

      // It was dropped without a word, or sent below zero.
      it.each(['-3', '4,99x'])(
        'refuses %p on the field and does not move',
        async typed => {
          const { onConfirm } = await openWithPurchase();

          typeTotal(typed);
          confirm();

          await drainTimers();
          expect(screen.getByText(INVALID_PAID)).toBeTruthy();
          expect(onConfirm).not.toHaveBeenCalled();
        },
      );

      it('clears the refusal once fixed, and sends the total', async () => {
        const { onConfirm } = await openWithPurchase();
        typeTotal('4,99x');
        confirm();
        await drainTimers();
        expect(screen.getByText(INVALID_PAID)).toBeTruthy();

        typeTotal('3.49');
        await drainTimers();
        expect(screen.queryByText(INVALID_PAID)).toBeNull();
        confirm();

        await drainTimers();
        expect(onConfirm).toHaveBeenCalledWith(
          expect.objectContaining({ totalCost: 3.49 }),
        );
      });
    });

    it('holds the per-unit price when fewer units are stocked', async () => {
      const { onConfirm } = await openWithPurchase();

      typeQuantity('3');

      // The total follows the quantity; the unit price is what was paid.
      expect(totalPaid()).toBe('1.77');

      confirm();
      await drainTimers();
      expect(onConfirm).toHaveBeenCalledWith(
        expect.objectContaining({
          amount: { measured: { quantity: 3, unitId: 'unit-gal' } },
          totalCost: 1.77,
        }),
      );
    });

    it('closes once the move stands', async () => {
      const { onClose } = await openWithPurchase();

      confirm();

      await drainTimers();
      expect(onClose).toHaveBeenCalled();
    });

    it('stays open when the move is refused', async () => {
      const { onConfirm, onClose } = await openWithPurchase({
        onConfirm: jest.fn().mockResolvedValue(false),
      });

      confirm();

      await drainTimers();
      expect(onConfirm).toHaveBeenCalled();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('sends a whole count of jars with their size as packages', async () => {
      // A 22 oz jar moving onto a 32 oz stack keeps its size, counted in jars.
      const { onConfirm } = await openWithPurchase({
        line: JAR_LINE,
        header: 'Purchased: 5 jar',
      });

      await typeSize('22', 'kg');
      confirm();

      await drainTimers();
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
      const { onConfirm } = await openWithPurchase({
        line: JAR_LINE,
        header: 'Purchased: 5 jar',
      });

      await typeSize('10', 'can');
      confirm();

      await drainTimers();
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

    // A size is one package's: beside an amount (5 gallons) it would read as
    // five packages of it, so the sheet asks instead of sending it.
    it('refuses a package size beside an amount, on the size', async () => {
      const { onConfirm } = await openWithPurchase();

      await typeSize('22', 'kg');
      confirm();

      await drainTimers();
      expect(screen.getByText(NEEDS_COUNT)).toBeTruthy();
      expect(onConfirm).not.toHaveBeenCalled();
    });

    // 64 fl oz with a size of 1 box is one box of 64 fl oz, stated the other
    // way round.
    it('reads an amount with a count of packages in its size as that many packages of it', async () => {
      const { onConfirm } = await openWithPurchase();

      await typeSize('1', 'box');
      confirm();

      await drainTimers();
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

      await drainTimers();
      expect(packageSize()).toBe('');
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
        confirm();

        await drainTimers();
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
        expect(screen.getByTestId(SIZE_UNIT).props.value).toBe('carton');
      });

      it('says a typed unit nobody can name is not one it knows', async () => {
        useStore.setState({ isOnline: false });
        const { onConfirm } = await openWithPurchase({ held: [CARTON] });

        await typeSize('1', { typed: 'flagon' });
        confirm();

        await drainTimers();
        expect(
          screen.getByText(
            "That isn't a unit we know. Pick one from the list, like carton or jar.",
          ),
        ).toBeTruthy();
        expect(onConfirm).not.toHaveBeenCalled();
      });
    });

    // Bought as 5 gal for $2.95, stocked as 1 box of 5 gal: the same purchase,
    // so the same $2.95, never 1 × the price of a gallon.
    it('keeps what was paid when the purchase is restated in another unit', async () => {
      const { onConfirm } = await openWithPurchase();

      typeQuantity('1');
      expect(totalPaid()).toBe('0.59');
      await pickUnit(lineUnitField(), 'box');
      expect(totalPaid()).toBe('2.95');
      // Back in the unit it was paid in, the price follows the quantity again.
      await pickUnit(lineUnitField(), 'gal');
      typeQuantity('2');
      expect(totalPaid()).toBe('1.18');
      await pickUnit(lineUnitField(), 'box');
      expect(totalPaid()).toBe('2.95');

      await typeSize('5', 'kg');
      confirm();

      await drainTimers();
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
      const { onConfirm } = await openWithPurchase();

      await typeSize('1.5', 'box');
      confirm();

      await drainTimers();
      expect(screen.getByText(NEEDS_COUNT)).toBeTruthy();
      expect(onConfirm).not.toHaveBeenCalled();
    });

    // The rule reads the quantity but reports on the size, so fixing the count
    // has to re-run it.
    it('clears the size refusal once the count is fixed', async () => {
      await openWithPurchase({ line: JAR_LINE, header: 'Purchased: 5 jar' });

      typeQuantity('2.5');
      await typeSize('22', 'kg');
      confirm();
      await drainTimers();
      expect(screen.getByText(NEEDS_COUNT)).toBeTruthy();

      typeQuantity('2');

      await drainTimers();
      expect(screen.queryByText(NEEDS_COUNT)).toBeNull();
    });

    it('raises no size refusal while the count is still being typed', async () => {
      await openWithPurchase({
        price: 1,
        line: JAR_LINE,
        header: 'Purchased: 5 jar',
      });
      await typeSize('22', 'kg');

      typeQuantity('2.5');
      await drainTimers();
      expect(totalPaid()).toBe('2.5');

      expect(screen.queryByText(NEEDS_COUNT)).toBeNull();
    });

    // A line with no unit of its own counts in the purchase's, so the
    // purchase's kind decides whether a size can go with it, on its first
    // read and on one already made alike.
    it.each(['cold', 'warm'])(
      'takes a size beside a count the purchase was recorded in (%s cache)',
      async warmth => {
        const { onConfirm } = await openWithPurchase({
          unit: { symbol: 'jar', type: UnitType.Count },
          line: NO_UNIT_LINE,
          warm: warmth === 'warm',
          header: 'Purchased: 5 jar',
        });

        await typeSize('22', 'kg');
        confirm();

        await drainTimers();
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
      confirm();

      await drainTimers();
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

      confirm();

      await drainTimers();
      expect(onConfirm).toHaveBeenCalled();
      expect(onConfirm.mock.calls[0][0].amount.measured.unitId).toBe(
        'u-purchase',
      );
    });

    it("keeps the line's own unit when a purchase names a different one", async () => {
      // Warm: the normal path after Mark Purchased, where the reset and the
      // seed run in the same render pass and the purchase's unit must not
      // win over the one the line and the header show.
      const { onConfirm } = await openWithPurchase({ warm: true });

      confirm();
      await drainTimers();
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

      expect(quantity()).toBe('2');
      expect(totalPaid()).toBe('');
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
    expect(screen.queryByText('Select Pantry')).toBeNull();
  });

  it('hides empty pantries section label when no pantries', () => {
    renderSheet({ pantries: [] });
    expect(screen.queryByText('Kitchen Pantry')).toBeNull();
    expect(screen.queryByText('Garage')).toBeNull();
  });
});
