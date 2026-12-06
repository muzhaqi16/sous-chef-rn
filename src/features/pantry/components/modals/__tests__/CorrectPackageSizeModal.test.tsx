import React from 'react';
import { fireEvent, screen, userEvent } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
} from '#/test-utils/builders/pantry';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { Button } from '#components/molecules/Button';
import {
  CorrectPantryItemPackageSizeDocument,
  UpdatePantryItemDocument,
} from '#features/pantry/graphql/pantry.generated';
import { usePantryItemDetailActions } from '#features/pantry/hooks/usePantryItemDetailActions';
import { alertService } from '#services/alertService';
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

/** The stack's screen as far as a correction goes: its control, its sheet. */
function Correcting() {
  const actions = usePantryItemDetailActions({
    itemId: 'pi-1',
    item: null,
    selectedPantryId: 'p1',
    selectedShoppingListId: null,
    goBack: () => undefined,
    onAddToShoppingListNeedsList: () => undefined,
  });
  return (
    <>
      <Button
        title="Resize"
        onPress={() => actions.setCorrectingBatchId('b-1')}
      />
      <CorrectPackageSizeModal
        visible={!!actions.correctingBatchId}
        pantryItemId="pi-1"
        batchId={actions.correctingBatchId}
        onClose={() => actions.setCorrectingBatchId(null)}
        onConfirm={actions.handleCorrectPackageSize}
      />
    </>
  );
}

/**
 * A case of Diet Coke Minis, 75 fl oz in its one batch, read in imperial: the
 * sheet opened on the batch.
 */
const open = (server = new EdgeServer(), portionUnit: string | null = null) => {
  renderOnDevice(<Correcting />, {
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
    link: server.link,
  });
  fireEvent.press(screen.getByText('Resize'));
  return server;
};

const TITLE = () => t('correctWeight.title');
const REASON = () => t('correctWeight.reasonPlaceholder');

const giveReason = (reason: string) =>
  fireEvent.changeText(screen.getByPlaceholderText(REASON()), reason);

// Confirming adopts a typed unit, then checks the form: both asynchronously.
const confirm = () =>
  userEvent.setup().press(screen.getByLabelText(t('correctWeight.correct')));

/** What the server received of either write a correction sends. */
const sent = (server: EdgeServer) => [
  ...server.requestsFor(CorrectPantryItemPackageSizeDocument),
  ...server.requestsFor(UpdatePantryItemDocument),
];

/** A correction of the batch's size as the server receives it. */
const resized = (netWeight: number, netWeightUnitId: string) => ({
  input: {
    batchId: 'b-1',
    correction: { packageSize: { netWeight, netWeightUnitId } },
    reason: 'Label misread',
    version: 1,
    idempotencyKey: expect.any(String),
  },
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('CorrectPackageSizeModal', () => {
  it('sends a measure as the batch’s size, with its reason, and closes once it stands', async () => {
    const server = open(
      new EdgeServer().answers(CorrectPantryItemPackageSizeDocument, {
        correctPantryItemPackageSize: null,
      }),
    );

    fireEvent.press(screen.getByTestId('pick-lb'));
    fireEvent.changeText(screen.getByTestId('size'), '5');
    giveReason('Label misread');
    await confirm();
    await server.receives(CorrectPantryItemPackageSizeDocument);

    expect(sent(server)).toEqual([resized(5, 'unit-lb')]);
    expect(screen.queryByText(TITLE())).toBeNull();
  });

  it('defines what the stack is used by with a count, with no reason to give', async () => {
    const server = open();

    fireEvent.press(screen.getByTestId('pick-can'));
    fireEvent.changeText(screen.getByTestId('size'), '10');
    expect(screen.queryByPlaceholderText(REASON())).toBeNull();
    await confirm();
    await server.receives(UpdatePantryItemDocument);

    expect(sent(server)).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({
          id: 'pi-1',
          measurementProfile: {
            portionUnitId: 'unit-can',
            portionsPerTrackingUnit: 10,
          },
        }),
      }),
    ]);
  });

  it('still asks why when correcting the count a stack already has', async () => {
    const server = open(new EdgeServer(), 'can');

    fireEvent.press(screen.getByTestId('pick-can'));
    fireEvent.changeText(screen.getByTestId('size'), '12');
    await confirm();

    expect(sent(server)).toEqual([]);
    expect(screen.getByText(t('correctWeight.reasonRequired'))).toBeTruthy();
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
      const server = open();

      fireEvent.changeText(screen.getByTestId('unit'), 'oz');
      fireEvent.changeText(screen.getByTestId('size'), '3');
      giveReason('Label misread');
      await confirm();
      await server.receives(CorrectPantryItemPackageSizeDocument);

      expect(sent(server)).toEqual([resized(3, 'u-oz')]);
    });

    it('saves nothing for text naming no unit, and says so', async () => {
      useStore.setState({ isOnline: false });
      const server = open();

      fireEvent.changeText(screen.getByTestId('unit'), 'flurb');
      fireEvent.changeText(screen.getByTestId('size'), '3');
      giveReason('Label misread');
      await confirm();

      expect(sent(server)).toEqual([]);
      expect(screen.getByText(t('packageSize.unitRequired'))).toBeTruthy();
    });
  });

  it('shows a refusal on the field, with no alert, and stays open', async () => {
    const server = open(
      new EdgeServer().answers(CorrectPantryItemPackageSizeDocument, {
        correctPantryItemPackageSize: {
          __typename: 'ValidationError',
          code: 'VALIDATION_FAILED',
          message: 'raw server words',
          issues: [{ path: 'correction.packageSize' }],
        },
      }),
    );

    fireEvent.press(screen.getByTestId('pick-lb'));
    fireEvent.changeText(screen.getByTestId('size'), '3');
    giveReason('Label misread');
    await confirm();
    await server.answered(CorrectPantryItemPackageSizeDocument);

    expect(screen.getByText(t('errors.field.packageSize'))).toBeTruthy();
    expect(screen.getByText(TITLE())).toBeTruthy();
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});
