import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { ReceiptMatchMethod } from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import { useStore } from '#store';
import type { UnitType } from '#domain/measure';
import { catalogTestIDs } from '#features/catalog/testIDs';
import { GetUnitBySymbolDocument } from '#operations/item/unit.generated';
import { anAccount } from '#/test-utils/builders/account';
import { theReference } from '#/test-utils/builders/reference';
import { aHome } from '#/test-utils/builders/home';
import { aReceipt, pickedPurchase } from '#/test-utils/builders/receipt';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { ReceiptLineSheet } from '../ReceiptLineSheet';
import { useEarlierPurchases } from '../../hooks/useEarlierPurchases';
import { EarlierPurchasesOfItemDocument } from '../../hooks/useEarlierPurchases.generated';
import type { ReceiptLineFact } from '#features/receipts/domain/lineFact';
import { receiptsTestIDs } from '../../testIDs';
import { lineChoice } from '../../__tests__/helpers/receiptFixtures';
import { checkInLineToSend } from '../../offline/checkInLine';
import type { ReceiptLineChoice } from '../../store/receiptDraftStore';
import { seedChoice } from '../../utils/receiptReviewLines';

// The real slot, so the form's bar renders where the sheet holds it.
jest.mock('#components/templates/Sheet', () => {
  const { View } = require('react-native');
  const slot = jest.requireActual('#components/templates/SheetHeaderSlot');
  return {
    Sheet: ({ children }: { children?: React.ReactNode }) => {
      const store = slot.useSheetHeaderStore();
      return (
        <slot.SheetHeaderStoreProvider value={store}>
          <View>
            <slot.SheetHeaderOutlet store={store} />
            {children}
          </View>
        </slot.SheetHeaderStoreProvider>
      );
    },
  };
});

jest.mock('#components/organisms/Header', () => {
  const { Pressable, View } = require('react-native');
  return {
    Header: ({
      rightActions = [],
    }: {
      rightActions?: { onPress: () => void; testID?: string }[];
    }) => (
      <View>
        {rightActions.map(action => (
          <Pressable
            key={action.testID}
            testID={action.testID}
            onPress={action.onPress}
          />
        ))}
      </View>
    ),
  };
});

jest.mock('#components/molecules/FractionInput', () => ({
  FractionInput: () => null,
}));

jest.mock('#components/atoms/FormInput', () => {
  const { Text, TextInput, View } = require('react-native');
  return {
    FormInput: ({
      label,
      value,
      onChangeText,
      error,
    }: {
      label: string;
      value?: string;
      onChangeText?: (text: string) => void;
      error?: string;
    }) => (
      <View>
        <Text>{label}</Text>
        <TextInput
          testID={`field-${label}`}
          value={value}
          onChangeText={onChangeText}
        />
        {error ? <Text testID={`field-${label}-error`}>{error}</Text> : null}
      </View>
    ),
  };
});

// The units the device holds: "lb", "fl oz" and "carton" resolve; anything
// else is asked of the API, which knows none.
const unitNamed = (
  id: string,
  name: string,
  symbol: string,
  type: UnitType,
) => ({
  id,
  name,
  symbol,
  type,
  localizedSymbolForms: { one: symbol, other: symbol },
  localizedNameForms: { one: name, other: `${name}s` },
});
const HELD_UNITS = [
  unitNamed('unit-lb', 'pound', 'lb', 'WEIGHT'),
  unitNamed('unit-floz', 'fluid ounce', 'fl oz', 'VOLUME'),
  unitNamed('unit-carton', 'carton', 'carton', 'COUNT'),
];

const ME = 'user-1';
const EGGS = 'IN-04-existing-purchase';

/**
 * The buyer's purchases before the receipt's day: the eggs at `version`, 12
 * unless said, or none.
 */
const earlierPurchases = (version?: number, quantity = 12) => ({
  home: {
    id: 'home-1',
    purchasesConnection: {
      edges: (version === undefined ? [] : [version]).map(read => ({
        node: {
          id: EGGS,
          version: read,
          purchasedAt: '2026-11-15T15:00:00.000Z',
          quantity: { value: quantity },
          unitLabel: 'pc',
          purchasedBy: { id: ME },
        },
      })),
      pageInfo: { hasNextPage: false, endCursor: null },
    },
  },
});

let server = new EdgeServer();

const TOTAL_NEEDED =
  "Enter what you paid for this line, or leave it empty if the receipt doesn't show it.";

const MILK = { index: 0, printed: 'MILK 2%', price: 2.5 };

type SheetProps = React.ComponentProps<typeof ReceiptLineSheet>;

/** Another read of the household's purchases, landing what it answers. */
const AnotherRead = () => {
  useEarlierPurchases('item-bread');
  return null;
};

/**
 * The sheet over a receipt from 15 November its buyer reviews at home;
 * `alsoRender` mounts something beside it, the sheet staying as it is.
 */
const openSheet = (props: Partial<SheetProps> & Pick<SheetProps, 'line'>) => {
  const onSave = jest.fn<void, [ReceiptLineChoice]>();
  const onClose = jest.fn();
  const onRemove = jest.fn();
  const sheet = (
    <ReceiptLineSheet
      visible
      choice={undefined}
      candidates={[]}
      listItemNameFor={() => undefined}
      onPickItem={jest.fn()}
      opening={1}
      onClose={onClose}
      onSave={onSave}
      onRemove={onRemove}
      canLeaveOut
      {...props}
    />
  );
  const beside = (other: React.ReactNode) => (
    <>
      {sheet}
      {other}
    </>
  );
  const view = renderOnDevice(beside(null), {
    seed: [
      anAccount({ id: ME }),
      aHome({ id: 'home-1', pantries: ['pantry-1'] }),
      aReceipt({ purchasedOn: '2026-11-15' }),
      theReference({ units: HELD_UNITS }),
    ],
    link: server.link,
  });
  const alsoRender = (other: React.ReactNode) => view.rerender(beside(other));
  return { onSave, onClose, onRemove, alsoRender };
};

const renderSheet = (
  line: typeof MILK & { discount?: number } = MILK,
  {
    choice = lineChoice({ price: line.price }),
    refusal,
  }: {
    choice?: ReturnType<typeof lineChoice>;
    refusal?: { message: string; on?: ReceiptLineFact };
  } = {},
) => openSheet({ line, choice, refusal });

const renderUnchosenSheet = (canLeaveOut = true) =>
  openSheet({ line: MILK, canLeaveOut });

/** The line as the sheet last saved it. */
const saved = (onSave: jest.Mock<void, [ReceiptLineChoice]>) => {
  const [choice] = onSave.mock.lastCall ?? [];
  if (!choice) throw new Error('the sheet saved nothing');
  return choice;
};

/** The earlier purchase a saved line is sent as the receipt for. */
const sentAsReceiptFor = (choice: ReceiptLineChoice) => {
  const built = checkInLineToSend({
    line: MILK,
    choice,
    ids: { purchaseId: 'pur-0', pantryItemId: 'pi-0', newItemId: 'item-0' },
    heldUnit: null,
    currencyCode: 'USD',
  });
  return 'line' in built ? built.line.input.existingPurchase : built.needs;
};

const typeTotal = (text: string) =>
  fireEvent.changeText(screen.getByTestId('field-Total paid'), text);

const unitField = () => screen.getByPlaceholderText(t('labels.pcsKgEtc'));

beforeEach(() => {
  jest.useFakeTimers();
  server = new EdgeServer()
    .answers(EarlierPurchasesOfItemDocument, earlierPurchases())
    .answers(GetUnitBySymbolDocument, { unitBySymbol: null });
});

afterEach(() => {
  jest.useRealTimers();
  useStore.setState({
    isOnline: true,
    apiReachable: null,
  });
});

describe('the total paid on a receipt line', () => {
  it.each(['-3', '4,99x'])(
    'refuses %p on the field and does not save',
    async typed => {
      const { onSave } = renderSheet();

      typeTotal(typed);
      fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

      await drainTimers();
      expect(screen.getByTestId('field-Total paid-error')).toHaveTextContent(
        TOTAL_NEEDED,
      );
      expect(onSave).not.toHaveBeenCalled();
    },
  );

  it('saves a usable total as the line price', async () => {
    const { onSave, onClose } = renderSheet();

    typeTotal('3.49');
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ price: 3.49 }),
    );
    expect(onClose).toHaveBeenCalled();
  });

  it('asks for what was paid when the total is 0 and no discount made it free', async () => {
    const { onSave } = renderSheet();

    typeTotal('0');
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(screen.getByTestId('field-Total paid-error')).toHaveTextContent(
      TOTAL_NEEDED,
    );
    expect(onSave).not.toHaveBeenCalled();
  });

  // IN-01: an unreadable total is left empty and the line still goes in, its
  // price unknown rather than zero.
  it('saves an emptied total as a price the receipt did not show', async () => {
    const { onSave } = renderSheet();

    typeTotal('');
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ price: null }),
    );
  });

  it('saves a line its discount made free at nothing paid', async () => {
    const { onSave } = renderSheet({ ...MILK, price: 0, discount: 2.5 });

    typeTotal('0');
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ price: 0 }));
  });
});

describe('the receipt for an earlier purchase', () => {
  const EGGS_CHIP = receiptsTestIDs.lineEarlierPurchase(EGGS);

  // Offering none would read as "you bought none".
  it.each([
    [
      'loading',
      'receipts.review.earlierLoading',
      () => {
        server.holds(EarlierPurchasesOfItemDocument);
      },
    ],
    [
      'offline',
      'receipts.review.earlierOffline',
      () => {
        useStore.setState({ isOnline: false, apiReachable: null });
        server.fails(
          EarlierPurchasesOfItemDocument,
          new Error('Network request failed'),
        );
      },
    ],
    [
      'error',
      'receipts.review.earlierFailed',
      () => {
        server.fails(
          EarlierPurchasesOfItemDocument,
          new Error('Network request failed'),
        );
      },
    ],
  ] as const)('says when it has not checked, %s', async (_, copy, arrange) => {
    server.answers(EarlierPurchasesOfItemDocument, earlierPurchases(3));
    arrange();
    renderSheet();
    await drainTimers();

    expect(screen.getByText(t(copy))).toBeOnTheScreen();
    expect(screen.queryByTestId(EGGS_CHIP)).toBeNull();
  });

  // IN-04: picked, the line fills in that purchase and stocks nothing again.
  it('saves the line as the receipt for the purchase picked, at the version it read', async () => {
    server.answers(EarlierPurchasesOfItemDocument, earlierPurchases(3));
    const { onSave } = renderSheet();
    await drainTimers();

    fireEvent.press(screen.getByTestId(EGGS_CHIP));
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(saved(onSave)).toMatchObject({ notStocked: true });
    expect(sentAsReceiptFor(saved(onSave))).toEqual({ id: EGGS, version: 3 });
  });

  // The pick is the purchase as the person saw it: another read landing it
  // newer while the sheet is open moves what the chip shows, not what is sent.
  it('sends the version a purchase was picked at, though it moved while the sheet was open', async () => {
    let held = { version: 3, quantity: 12 };
    server.answersFrom(EarlierPurchasesOfItemDocument, () =>
      earlierPurchases(held.version, held.quantity),
    );
    const { onSave, alsoRender } = renderSheet();
    await drainTimers();
    fireEvent.press(screen.getByTestId(EGGS_CHIP));

    held = { version: 4, quantity: 6 };
    alsoRender(<AnotherRead />);
    await drainTimers();
    expect(screen.getByTestId(EGGS_CHIP)).toHaveTextContent(/^6 pc/);
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(sentAsReceiptFor(saved(onSave))).toEqual({ id: EGGS, version: 3 });
  });

  // Refused as stale, the purchase it fills is offered as it reads now.
  it('sends a purchase that changed since it was picked as it reads now', async () => {
    server.answers(EarlierPurchasesOfItemDocument, earlierPurchases(4));
    const { onSave } = renderSheet(MILK, {
      choice: lineChoice({
        price: MILK.price,
        notStocked: true,
        existingPurchase: pickedPurchase(EGGS, 3),
      }),
      refusal: { message: t('receipts.review.purchaseChanged') },
    });
    await drainTimers();

    expect(screen.getByTestId(receiptsTestIDs.lineRefusal)).toHaveTextContent(
      t('receipts.review.purchaseChanged'),
    );
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(sentAsReceiptFor(saved(onSave))).toEqual({ id: EGGS, version: 4 });
  });

  // A conflicting fact fails the line on that field, for review, never by the
  // purchase. The quantity input renders nothing here (mocked above).
  it.each([
    ['quantity', t('receipts.review.purchaseDiffersAmount'), false],
    ['price', t('receipts.review.purchaseDiffersPaid'), true],
    ['item', t('receipts.review.purchaseDiffersItem'), true],
  ] as const)(
    'shows a refusal on its %s under that field',
    async (on, message, fieldShown) => {
      renderSheet(MILK, {
        choice: lineChoice({
          price: MILK.price,
          notStocked: true,
          existingPurchase: pickedPurchase(EGGS, 3),
        }),
        refusal: { message, on },
      });

      await drainTimers();
      expect(screen.queryByTestId(receiptsTestIDs.lineRefusal)).toBeNull();
      expect(screen.queryByText(message) !== null).toBe(fieldShown);
    },
  );

  // The milk's purchase picked, then the line made cream: Save books the
  // price on a new purchase of the cream and stocks it, never on the milk's.
  it.each([
    [
      'a suggested product',
      () =>
        fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSuggestion(0))),
    ],
    [
      'a typed name',
      () =>
        fireEvent.changeText(
          screen.getByPlaceholderText(t('receipts.review.productPlaceholder')),
          'Heavy cream',
        ),
    ],
  ])(
    'drops a purchase picked for the product the line named once it is %s',
    async (_, makeCream) => {
      server.answersFrom(EarlierPurchasesOfItemDocument, ({ itemId }) =>
        earlierPurchases(itemId === 'cat-milk' ? 3 : undefined),
      );
      const { onSave } = openSheet({
        line: MILK,
        choice: lineChoice({ price: MILK.price }),
        candidates: [
          {
            itemId: 'cat-cream',
            itemName: 'Heavy cream',
            detail: null,
            method: ReceiptMatchMethod.Search,
          },
        ],
      });
      await drainTimers();
      fireEvent.press(screen.getByTestId(EGGS_CHIP));

      makeCream();
      await drainTimers();
      fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

      await drainTimers();
      expect(saved(onSave)).toMatchObject({ itemName: 'Heavy cream' });
      expect(sentAsReceiptFor(saved(onSave))).toBeUndefined();
      expect(saved(onSave)).not.toHaveProperty('notStocked');
    },
  );

  // A similar purchase may be another one: it is offered, never assumed.
  it('keeps the line a new purchase unless one is picked', async () => {
    server.answers(EarlierPurchasesOfItemDocument, earlierPurchases(3));
    const { onSave } = renderSheet();
    await drainTimers();

    expect(screen.getByTestId(EGGS_CHIP)).toBeOnTheScreen();
    expect(screen.getByText('A new purchase')).toBeOnTheScreen();
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(saved(onSave)).not.toHaveProperty('existingPurchase');
  });
});

describe('the unit of a receipt line', () => {
  it('saves a typed unit as the unit it resolves to', async () => {
    const { onSave } = renderSheet();

    fireEvent.changeText(unitField(), 'lb');
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ unitId: 'unit-lb', unitText: 'lb' }),
    );
  });

  it('refuses a unit it cannot resolve on the field, and does not save', async () => {
    const { onSave } = renderSheet();

    fireEvent.changeText(unitField(), 'tin');
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(
      screen.getByText(t('itemForm.unknownUnit', { unit: 'tin' })),
    ).toBeOnTheScreen();
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('a receipt line that counts packages', () => {
  const EACH_HOLDS = `field-${t('packageSize.eachHolds')}`;
  const SIZE_UNIT = receiptsTestIDs.lineSizeUnit;
  const MILK_CARTON = {
    index: 0,
    printed: 'WHOLE MILK 64 FL OZ',
    price: 4.29,
    packages: { count: 1, size: { quantity: 64, unit: 'fl oz' } },
  };

  const renderCarton = () =>
    openSheet({
      line: MILK_CARTON,
      choice: {
        ...seedChoice(MILK_CARTON),
        itemId: 'cat-milk',
        itemName: 'Whole milk',
      },
    });

  it('opens a printed size as one package holding it, and saves it so', async () => {
    const { onSave } = renderCarton();

    expect(screen.getByTestId(EACH_HOLDS)).toHaveProp('value', '64');
    expect(screen.getByTestId(SIZE_UNIT)).toHaveProp('value', 'fl oz');
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        quantity: 1,
        unitText: '',
        packageSize: { quantity: 64, unitId: 'unit-floz', unitText: 'fl oz' },
      }),
    );
  });

  it('refuses a size unit it cannot resolve on its field, and does not save', async () => {
    const { onSave } = renderCarton();

    fireEvent.changeText(screen.getByTestId(SIZE_UNIT), 'tin');
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(
      screen.getByText(t('itemForm.unknownUnit', { unit: 'tin' })),
    ).toBeOnTheScreen();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('asks for the unit of a size given without one', async () => {
    const { onSave } = renderCarton();

    fireEvent.changeText(screen.getByTestId(SIZE_UNIT), '');
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(screen.getByText(t('packageSize.unitRequired'))).toBeOnTheScreen();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('takes a size only for a count: an amount in a measure holds nothing', async () => {
    const { onSave } = renderCarton();

    fireEvent.changeText(unitField(), 'fl oz');

    expect(screen.queryByTestId(EACH_HOLDS)).toBeNull();
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));
    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.not.objectContaining({ packageSize: expect.anything() }),
    );
  });

  it('takes a size for a count in a counted unit', () => {
    renderCarton();

    fireEvent.changeText(unitField(), 'carton');

    expect(screen.getByTestId(EACH_HOLDS)).toBeOnTheScreen();
  });

  // The sheet sizes to its content: a unit's suggestions get room under the
  // field, or the last ones open past the sheet's bottom edge.
  it.each([
    ['its unit', () => unitField()],
    ['its size unit', () => screen.getByTestId(SIZE_UNIT)],
  ])('reserves room for the suggestions under %s', (_, field) => {
    renderCarton();

    fireEvent.changeText(field(), 'l');
    act(() => {
      jest.advanceTimersByTime(300);
    });

    expect(screen.getByTestId(catalogTestIDs.dropdownSpacer)).toBeOnTheScreen();
  });
});

describe('a receipt line not for the pantry', () => {
  it('saves the switch onto the line', async () => {
    const { onSave } = renderSheet();

    fireEvent(
      screen.getByTestId(receiptsTestIDs.lineNotStocked),
      'valueChange',
      true,
    );
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ notStocked: true, itemName: 'Whole milk' }),
    );
  });

  it('lets a line with no product be left out', () => {
    const { onRemove } = renderUnchosenSheet();

    fireEvent.press(screen.getByText(t('receipts.review.dontAdd')));

    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('does not offer to leave out a line already left out', () => {
    renderUnchosenSheet(false);

    expect(screen.queryByText(t('receipts.review.dontAdd'))).toBeNull();
  });

  it('takes the printed name when nothing is chosen, so nothing need be typed', async () => {
    const { onSave } = renderUnchosenSheet();

    fireEvent(
      screen.getByTestId(receiptsTestIDs.lineNotStocked),
      'valueChange',
      true,
    );
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        notStocked: true,
        itemId: null,
        itemName: 'MILK 2%',
      }),
    );
  });
});

describe('a line whose amount is asked', () => {
  it('opens on what its list line asked for, so one save confirms it', async () => {
    const { onSave } = openSheet({
      line: MILK,
      choice: lineChoice({ quantity: 3, price: MILK.price }),
      asked: { quantity: 2, unitId: 'unit-bottle', unitText: 'btl' },
    });
    expect(unitField()).toHaveProp('value', 'btl');

    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        quantity: 2,
        unitId: 'unit-bottle',
        unitText: 'btl',
      }),
    );
  });
});
