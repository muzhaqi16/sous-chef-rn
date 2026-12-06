import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { drainTimers } from '#/test-utils/drainTimers';
import { useStore } from '#store';
import { t } from '#i18n';
import { CorrectPackageSizeModal } from '../CorrectPackageSizeModal';
jest.mock('#features/pantry/ui/PackageContentsFields', () => {
  const { Pressable, TextInput, View } = require('react-native');
  const { Text: RnText } = require('react-native');
  return {
    PackageContentsFields: ({
      size,
      onSizeChange,
      sizeError,
      unit,
      onUnitChange,
      onUnitSelected,
      unitError,
    }: {
      size: string;
      onSizeChange: (text: string) => void;
      sizeError?: string;
      unit: string;
      onUnitChange: (text: string) => void;
      onUnitSelected: (
        id: string | null,
        name: string | null,
        type: string | null,
      ) => void;
      unitError?: string;
    }) => (
      <View>
        <TextInput testID="size" value={size} onChangeText={onSizeChange} />
        {/* As the field does: a keystroke writes the text, then drops the pick. */}
        <TextInput
          testID="unit"
          value={unit}
          onChangeText={(text: string) => {
            onUnitChange(text);
            onUnitSelected(null, null, null);
          }}
        />
        {unitError ? <RnText>{unitError}</RnText> : null}
        <Pressable
          testID="pick-can"
          onPress={() => onUnitSelected('unit-can', 'can', 'COUNT')}
        />
        <Pressable
          testID="pick-lb"
          onPress={() => onUnitSelected('unit-lb', 'lb', 'WEIGHT')}
        />
        {sizeError ? <RnText>{sizeError}</RnText> : null}
      </View>
    ),
  };
});

/** A case of Diet Coke Minis, 75 fl oz in its one batch, read in imperial. */
const open = (onConfirm: jest.Mock, portionUnit: string | null = null) =>
  renderOnDevice(
    <CorrectPackageSizeModal
      visible
      pantryItemId="pi-1"
      batchId="b-1"
      onClose={jest.fn()}
      onConfirm={onConfirm}
    />,
    {
      seed: [
        anAccount({ readsIn: 'IMPERIAL' }),
        aPantry({
          id: 'p1',
          items: [
            aPantryItem({
              id: 'pi-1',
              name: 'Diet Coke Mini',
              unit: { symbol: 'case' },
              netWeightUnit: { symbol: 'fl oz', type: 'VOLUME' },
              portionUnit,
              batches: [
                aPantryItemBatch({
                  id: 'b-1',
                  netWeight: 75,
                  remainingNetWeight: 75,
                }),
              ],
            }),
          ],
        }),
      ],
    },
  );

const confirm = async () => {
  fireEvent.press(screen.getByLabelText('Correct'));
  await drainTimers();
};

describe('CorrectPackageSizeModal', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('sends a measure as a size, with its reason', async () => {
    const onConfirm = jest.fn().mockResolvedValue(null);
    open(onConfirm);

    fireEvent.press(screen.getByTestId('pick-lb'));
    fireEvent.changeText(screen.getByTestId('size'), '5');
    fireEvent.changeText(
      screen.getByPlaceholderText('Why is the size being corrected?'),
      'Label misread',
    );
    await confirm();

    expect(onConfirm).toHaveBeenCalledWith({
      amount: 5,
      unitId: 'unit-lb',
      unitType: 'WEIGHT',
      reason: 'Label misread',
    });
  });

  it('sends a count with no reason to give', async () => {
    const onConfirm = jest.fn().mockResolvedValue(null);
    open(onConfirm);

    fireEvent.press(screen.getByTestId('pick-can'));
    fireEvent.changeText(screen.getByTestId('size'), '10');
    await drainTimers();
    expect(
      screen.queryByPlaceholderText('Why is the size being corrected?'),
    ).toBeNull();
    await confirm();

    expect(onConfirm).toHaveBeenCalledWith({
      amount: 10,
      unitId: 'unit-can',
      unitType: 'COUNT',
      reason: '',
    });
  });

  it('still asks why when correcting the count a stack already has', async () => {
    const onConfirm = jest.fn().mockResolvedValue(null);
    open(onConfirm, 'can');

    fireEvent.press(screen.getByTestId('pick-can'));
    fireEvent.changeText(screen.getByTestId('size'), '12');
    await drainTimers();
    await confirm();

    expect(onConfirm).not.toHaveBeenCalled();
    expect(
      screen.getByText('Please provide a reason for the correction'),
    ).toBeTruthy();
  });

  describe('with a unit typed, not picked', () => {
    beforeEach(() => {
      useStore.setState({
        cachedUnits: [
          { id: 'u-oz', name: 'ounce', symbol: 'oz', type: 'WEIGHT' },
        ],
      });
    });

    afterEach(() => {
      useStore.setState({ cachedUnits: [], isOnline: true });
    });

    it('sends the unit the text names, never the size’s earlier one', async () => {
      const onConfirm = jest.fn().mockResolvedValue(null);
      open(onConfirm);

      fireEvent.changeText(screen.getByTestId('unit'), 'oz');
      fireEvent.changeText(screen.getByTestId('size'), '3');
      fireEvent.changeText(
        screen.getByPlaceholderText('Why is the size being corrected?'),
        'Label misread',
      );
      await confirm();

      expect(onConfirm).toHaveBeenCalledWith({
        amount: 3,
        unitId: 'u-oz',
        unitType: 'WEIGHT',
        reason: 'Label misread',
      });
    });

    it('saves nothing for text naming no unit, and says so', async () => {
      useStore.setState({ isOnline: false });
      const onConfirm = jest.fn().mockResolvedValue(null);
      open(onConfirm);

      fireEvent.changeText(screen.getByTestId('unit'), 'flurb');
      fireEvent.changeText(screen.getByTestId('size'), '3');
      fireEvent.changeText(
        screen.getByPlaceholderText('Why is the size being corrected?'),
        'Label misread',
      );
      await confirm();

      expect(onConfirm).not.toHaveBeenCalled();
      expect(screen.getByText(t('packageSize.unitRequired'))).toBeTruthy();
    });
  });

  it('shows a refusal on the field and stays open', async () => {
    const onConfirm = jest.fn().mockResolvedValue('That size won’t work');
    open(onConfirm);

    fireEvent.press(screen.getByTestId('pick-can'));
    fireEvent.changeText(screen.getByTestId('size'), '10');
    await confirm();

    expect(screen.getByText('That size won’t work')).toBeTruthy();
    expect(screen.getByTestId('size')).toBeTruthy();
  });
});
