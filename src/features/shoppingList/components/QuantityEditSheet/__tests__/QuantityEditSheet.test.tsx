'use no memo';
import React from 'react';
import {
  act,
  fireEvent,
  screen,
  userEvent,
} from '@testing-library/react-native';
import {
  GRAM,
  heldUnit,
  KILOGRAM,
  POUND,
} from '#/test-utils/builders/measuringUnits';
import { theReference } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { kitTestIDs } from '#components/testIDs';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { translateIn } from '#i18n';
import { GetUnitBySymbolDocument } from '#operations/item/unit.generated';
import { alertService } from '#services/alertService';
import { getDeviceDecimalSeparator } from '#utils/deviceLocale';
import { QuantityEditSheet } from '../QuantityEditSheet';

const t = translateIn('shoppingList');

type QuantityEditSheetProps = React.ComponentProps<typeof QuantityEditSheet>;
type QuantityEditSheetItem = NonNullable<QuantityEditSheetProps['item']>;

jest.mock('#utils/deviceLocale', () => ({
  ...jest.requireActual('#utils/deviceLocale'),
  getDeviceDecimalSeparator: jest.fn(() => '.'),
}));

const UNITS = [GRAM, KILOGRAM, POUND].map(unit => ({ ...heldUnit(unit) }));

/** Two pounds of rice, unless a case says. */
const rice = (
  over: Partial<QuantityEditSheetItem> = {},
): QuantityEditSheetItem => ({
  id: 'item-1',
  itemName: 'Rice',
  quantity: 2,
  unitName: 'lb',
  unitId: POUND.id,
  ...over,
});

const onSave = jest.fn();
const onClose = jest.fn();

const sheet = (props: Partial<QuantityEditSheetProps> = {}) => (
  <QuantityEditSheet
    visible
    item={rice()}
    onSave={onSave}
    onClose={onClose}
    {...props}
  />
);

const openSheet = (props: Partial<QuantityEditSheetProps> = {}) =>
  renderOnDevice(sheet(props), {
    seed: [theReference({ units: UNITS })],
    // A word the device holds no unit for is asked of the server, which has none.
    link: new EdgeServer().answers(GetUnitBySymbolDocument, {
      unitBySymbol: null,
    }).link,
  });

const QUANTITY = shoppingListTestIDs.quantityEditInput;
const quantityField = () => screen.getByTestId(QUANTITY);
const unitField = () =>
  screen.getByTestId(shoppingListTestIDs.quantityEditUnit);
const increase = () =>
  fireEvent.press(screen.getByTestId(kitTestIDs.amountIncrease(QUANTITY)));
const save = () =>
  userEvent
    .setup()
    .press(screen.getByTestId(shoppingListTestIDs.quantityEditSaveButton));

describe('QuantityEditSheet', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(getDeviceDecimalSeparator).mockReturnValue('.');
  });

  it('opens on the line’s amount and unit, and shows nothing without a line', () => {
    openSheet();
    expect(quantityField()).toHaveDisplayValue('2');
    expect(unitField()).toHaveDisplayValue('lb');

    screen.rerender(sheet({ item: rice({ id: 'item-2', quantity: 5 }) }));
    expect(quantityField()).toHaveDisplayValue('5');

    screen.rerender(sheet({ item: null }));
    expect(screen.queryByText(t('quantityEditSheet.title'))).toBeNull();
  });

  it('reads and steps an amount in the device’s decimals', () => {
    jest.mocked(getDeviceDecimalSeparator).mockReturnValue(',');
    openSheet({ item: rice({ quantity: 1.3 }) });
    expect(quantityField()).toHaveDisplayValue('1,3');

    increase();
    expect(quantityField()).toHaveDisplayValue('2,3');
  });

  it('saves the amount the slider sets, in the unit it was shown in', async () => {
    openSheet();

    fireEvent.press(
      screen.getByTestId(
        kitTestIDs.partSliderMark(kitTestIDs.partSlider(QUANTITY), 4),
      ),
    );
    await save();

    expect(onSave).toHaveBeenCalledWith('1 1/2', POUND.id);
  });

  it.each([
    ['the unit it names', 'kilogram', KILOGRAM.id],
    ['the one shown when it is left blank', '', POUND.id],
  ])('takes a unit typed and not picked as %s', async (_, typed, unitId) => {
    openSheet();

    increase();
    fireEvent.changeText(unitField(), typed);
    await save();

    expect(onSave).toHaveBeenCalledWith('3', unitId);
  });

  it('refuses a word no unit has, on its field', async () => {
    openSheet();

    fireEvent.changeText(unitField(), 'handful');
    await save();

    expect(await screen.findByText(t('errors.unknownUnit'))).toBeOnTheScreen();
    expect(onSave).not.toHaveBeenCalled();
  });

  it.each([
    ['none', ''],
    ['one that reads as no amount', '1/0'],
  ])('refuses an amount of %s, on its field', async (_, typed) => {
    openSheet();

    fireEvent.changeText(quantityField(), typed);
    await save();

    expect(screen.getByText(t('errors.invalidQuantity'))).toBeOnTheScreen();
    expect(onSave).not.toHaveBeenCalled();
  });

  // The seed is rounded to three places: 0.3334 shows as 1/3, and writing it
  // back would store the approximation.
  it('closes without saving an amount nobody touched', async () => {
    openSheet({ item: rice({ quantity: 0.3334 }) });
    expect(quantityField()).toHaveDisplayValue('1/3');

    await save();

    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('holds Save while a save is in flight', () => {
    openSheet({ loading: true });
    expect(
      screen.getByTestId(shoppingListTestIDs.quantityEditSaveButton),
    ).toBeDisabled();
  });

  it('asks before a close drops what was typed, and opens fresh the next time', async () => {
    openSheet();
    increase();

    fireEvent.press(screen.getByLabelText(t('labels.close')));
    expect(alertService.alert).toHaveBeenCalledWith(
      t('confirmations.discardChangesTitle'),
      t('confirmations.discardChanges'),
      expect.any(Array),
    );
    expect(onClose).not.toHaveBeenCalled();

    screen.rerender(sheet({ visible: false }));
    await act(async () => {
      await Promise.resolve();
    });
    screen.rerender(sheet());
    expect(quantityField()).toHaveDisplayValue('2');
  });
});
