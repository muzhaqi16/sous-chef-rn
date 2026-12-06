import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ReceiptLineSheet } from '../ReceiptLineSheet';
import { t } from '#i18n';
import { receiptsTestIDs } from '../../testIDs';
import { lineChoice } from '../../__tests__/helpers/receiptFixtures';
import { seedChoice } from '../../utils/receiptReviewLines';
import { drainTimers } from '#/test-utils/drainTimers';
import type { EarlierPurchases } from '../useEarlierPurchases';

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

jest.mock('#features/catalog/ui/autocomplete/ItemAutocompleteField', () => ({
  ItemAutocompleteField: () => null,
}));

jest.mock('#features/catalog/ui/autocomplete/UnitAutocompleteField', () => {
  const { Text, TextInput, View } = require('react-native');
  return {
    UnitAutocompleteField: ({
      value,
      onChangeText,
      error,
      testID = 'field-unit',
      reserveDropdownSpace,
    }: {
      value?: string;
      onChangeText?: (text: string) => void;
      error?: string;
      testID?: string;
      reserveDropdownSpace?: boolean;
    }) => (
      <View>
        <TextInput testID={testID} value={value} onChangeText={onChangeText} />
        {error ? <Text testID={`${testID}-error`}>{error}</Text> : null}
        {reserveDropdownSpace ? <View testID={`${testID}-reserves`} /> : null}
      </View>
    ),
  };
});

// The units the device holds: "lb", "fl oz" and "carton" resolve, anything else does not.
jest.mock('#features/catalog/hooks/useResolveUnit', () => {
  const { UnitType } = jest.requireActual<
    typeof import('#graphql/generated/schemaTypes')
  >('#graphql/generated/schemaTypes');
  const held = new Map([
    ['lb', { id: 'unit-lb', type: UnitType.Weight }],
    ['fl oz', { id: 'unit-floz', type: UnitType.Volume }],
    ['carton', { id: 'unit-carton', type: UnitType.Count }],
  ]);
  return {
    useResolveUnit: () => ({
      heldUnitFor: (text: string) => {
        const unit = held.get(text);
        return unit ? { ...unit, symbol: text, label: text } : null;
      },
      resolveUnitId: async (current: string | null, text: string) =>
        current ?? held.get(text)?.id ?? null,
    }),
  };
});

// The earlier purchases a line may be the receipt for, read through the API.
let mockEarlier: EarlierPurchases = { purchases: [], state: 'empty' };
jest.mock('../useEarlierPurchases', () => ({
  useEarlierPurchases: () => mockEarlier,
}));

// The receipt's own currency is read through the API; here, the account's.
jest.mock('../../hooks/useReceiptCurrency', () => ({
  useReceiptMoney: () =>
    jest
      .requireActual<typeof import('#hooks/settings/useMoney')>(
        '#hooks/settings/useMoney',
      )
      .useMoney(),
}));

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

const TOTAL_NEEDED =
  "Enter what you paid for this line, or leave it empty if the receipt doesn't show it.";

const MILK = { index: 0, printed: 'MILK 2%', price: 2.5 };

const renderSheet = (
  line: typeof MILK & { discount?: number } = MILK,
  {
    choice = lineChoice({ price: line.price }),
    refusal,
  }: {
    choice?: ReturnType<typeof lineChoice>;
    refusal?: { message: string; on?: string };
  } = {},
) => {
  const onSave = jest.fn();
  const onClose = jest.fn();
  render(
    <ReceiptLineSheet
      visible
      line={line}
      choice={choice}
      refusal={refusal}
      candidates={[]}
      listItemNameFor={() => undefined}
      onPickItem={jest.fn()}
      opening={1}
      onClose={onClose}
      onSave={onSave}
      onRemove={jest.fn()}
      canLeaveOut
    />,
  );
  return { onSave, onClose };
};

const renderUnchosenSheet = (canLeaveOut = true) => {
  const onSave = jest.fn();
  const onRemove = jest.fn();
  render(
    <ReceiptLineSheet
      visible
      line={MILK}
      choice={undefined}
      candidates={[]}
      listItemNameFor={() => undefined}
      onPickItem={jest.fn()}
      opening={1}
      onClose={jest.fn()}
      onSave={onSave}
      onRemove={onRemove}
      canLeaveOut={canLeaveOut}
    />,
  );
  return { onSave, onRemove };
};

const typeTotal = (text: string) =>
  fireEvent.changeText(screen.getByTestId('field-Total paid'), text);

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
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
  const EGGS_BOUGHT = {
    id: 'IN-04-existing-purchase',
    version: 3,
    amount: '12 pc',
    boughtOn: '11/15/2026',
  };
  beforeEach(() => {
    mockEarlier = { purchases: [EGGS_BOUGHT], state: 'ready' };
  });
  afterEach(() => {
    mockEarlier = { purchases: [], state: 'empty' };
  });

  // Offering none would read as "you bought none".
  it.each([
    ['loading', 'receipts.review.earlierLoading'],
    ['offline', 'receipts.review.earlierOffline'],
    ['error', 'receipts.review.earlierFailed'],
  ] as const)('says when it has not checked, %s', (state, copy) => {
    mockEarlier = { purchases: [], state };
    renderSheet();

    expect(screen.getByText(t(copy))).toBeOnTheScreen();
    expect(screen.queryByText('12 pc on 11/15/2026')).toBeNull();
  });

  // IN-04: picked, the line fills in that purchase and stocks nothing again.
  it('saves the line as the receipt for the purchase picked', async () => {
    const { onSave } = renderSheet();

    fireEvent.press(screen.getByText('12 pc on 11/15/2026'));
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        existingPurchase: { id: 'IN-04-existing-purchase', version: 3 },
        notStocked: true,
      }),
    );
  });

  // Refused as stale, the purchase it fills is offered as it reads now.
  it('sends a purchase that changed since it was picked as it reads now', async () => {
    mockEarlier = {
      purchases: [{ ...EGGS_BOUGHT, version: 4 }],
      state: 'ready',
    };
    const { onSave } = renderSheet(MILK, {
      choice: lineChoice({
        price: MILK.price,
        notStocked: true,
        existingPurchase: { id: EGGS_BOUGHT.id, version: 3 },
      }),
      refusal: { message: t('receipts.review.purchaseChanged') },
    });

    expect(screen.getByTestId(receiptsTestIDs.lineRefusal)).toHaveTextContent(
      t('receipts.review.purchaseChanged'),
    );
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        existingPurchase: { id: EGGS_BOUGHT.id, version: 4 },
      }),
    );
  });

  // A conflicting fact fails the line on that field, for review.
  it('shows a refusal on the field it names', async () => {
    renderSheet(MILK, {
      choice: lineChoice({
        price: MILK.price,
        notStocked: true,
        existingPurchase: { id: EGGS_BOUGHT.id, version: 3 },
      }),
      refusal: {
        message: t('receipts.review.purchaseDiffersPaid'),
        on: 'totalPaid',
      },
    });

    await drainTimers();
    expect(screen.getByTestId('field-Total paid-error')).toHaveTextContent(
      t('receipts.review.purchaseDiffersPaid'),
    );
    expect(screen.queryByTestId(receiptsTestIDs.lineRefusal)).toBeNull();
  });

  // A similar purchase may be another one: it is offered, never assumed.
  it('keeps the line a new purchase unless one is picked', async () => {
    const { onSave } = renderSheet();

    expect(screen.getByText('A new purchase')).toBeTruthy();
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.not.objectContaining({ existingPurchase: expect.anything() }),
    );
  });
});

describe('the unit of a receipt line', () => {
  it('saves a typed unit as the unit it resolves to', async () => {
    const { onSave } = renderSheet();

    fireEvent.changeText(screen.getByTestId('field-unit'), 'lb');
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({ unitId: 'unit-lb', unitText: 'lb' }),
    );
  });

  it('refuses a unit it cannot resolve on the field, and does not save', async () => {
    const { onSave } = renderSheet();

    fireEvent.changeText(screen.getByTestId('field-unit'), 'tin');
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(screen.getByTestId('field-unit-error')).toHaveTextContent(
      '"tin" isn\'t a unit we recognise. Pick one from the list.',
    );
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

  const renderCarton = () => {
    const onSave = jest.fn();
    render(
      <ReceiptLineSheet
        visible
        line={MILK_CARTON}
        choice={{
          ...seedChoice(MILK_CARTON),
          itemId: 'cat-milk',
          itemName: 'Whole milk',
        }}
        candidates={[]}
        listItemNameFor={() => undefined}
        onPickItem={jest.fn()}
        opening={1}
        onClose={jest.fn()}
        onSave={onSave}
        onRemove={jest.fn()}
        canLeaveOut
      />,
    );
    return { onSave };
  };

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
    expect(screen.getByTestId(`${SIZE_UNIT}-error`)).toHaveTextContent(
      t('itemForm.unknownUnit', { unit: 'tin' }),
    );
    expect(onSave).not.toHaveBeenCalled();
  });

  it('asks for the unit of a size given without one', async () => {
    const { onSave } = renderCarton();

    fireEvent.changeText(screen.getByTestId(SIZE_UNIT), '');
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));

    await drainTimers();
    expect(screen.getByTestId(`${SIZE_UNIT}-error`)).toHaveTextContent(
      t('packageSize.unitRequired'),
    );
    expect(onSave).not.toHaveBeenCalled();
  });

  it('takes a size only for a count: an amount in a measure holds nothing', async () => {
    const { onSave } = renderCarton();

    fireEvent.changeText(screen.getByTestId('field-unit'), 'fl oz');

    expect(screen.queryByTestId(EACH_HOLDS)).toBeNull();
    fireEvent.press(screen.getByTestId(receiptsTestIDs.lineSave));
    await drainTimers();
    expect(onSave).toHaveBeenCalledWith(
      expect.not.objectContaining({ packageSize: expect.anything() }),
    );
  });

  it('takes a size for a count in a counted unit', () => {
    renderCarton();

    fireEvent.changeText(screen.getByTestId('field-unit'), 'carton');

    expect(screen.getByTestId(EACH_HOLDS)).toBeOnTheScreen();
  });

  // The sheet sizes to its content: a unit's suggestions get room under the
  // field, or the last ones open past the sheet's bottom edge.
  it('reserves room for the suggestions under both unit fields', () => {
    renderCarton();

    expect(screen.getByTestId('field-unit-reserves')).toBeOnTheScreen();
    expect(screen.getByTestId(`${SIZE_UNIT}-reserves`)).toBeOnTheScreen();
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
    const onSave = jest.fn();
    render(
      <ReceiptLineSheet
        visible
        line={MILK}
        choice={lineChoice({ quantity: 3, price: MILK.price })}
        asked={{ quantity: 2, unitId: 'unit-bottle', unitText: 'btl' }}
        candidates={[]}
        listItemNameFor={() => undefined}
        onPickItem={jest.fn()}
        opening={1}
        onClose={jest.fn()}
        onSave={onSave}
        onRemove={jest.fn()}
        canLeaveOut
      />,
    );
    expect(screen.getByTestId('field-unit')).toHaveProp('value', 'btl');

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
