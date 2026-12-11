import React from 'react';
import { fireEvent, screen, userEvent } from '@testing-library/react-native';
import { t } from '#i18n';
import { anAccount } from '#/test-utils/builders/account';
import {
  aPantry,
  aPantryItem,
  aPantryItemBatch,
  type PantryItemBatchSeed,
  type UnitSeed,
} from '#/test-utils/builders/pantry';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { ReadingSystem } from '#domain/measure';
import { CorrectPackageSizeModal } from '#features/pantry/components/modals/CorrectPackageSizeModal';

const onConfirm = jest.fn().mockResolvedValue(null);

interface Opening {
  name: string;
  netWeightUnit: UnitSeed;
  batch: Omit<PantryItemBatchSeed, 'id'>;
  readsIn?: ReadingSystem;
  batchId?: string | null;
}

/** The sheet opened on batch 2 of a jar stack, its batch stored as given. */
const open = ({
  name,
  netWeightUnit,
  batch,
  readsIn = 'METRIC',
  batchId = 'b-2',
}: Opening) =>
  renderOnDevice(
    <CorrectPackageSizeModal
      visible
      pantryItemId="pi-1"
      batchId={batchId}
      onClose={jest.fn()}
      onConfirm={onConfirm}
    />,
    {
      seed: [
        anAccount({ readsIn }),
        aPantry({
          id: 'p1',
          items: [
            aPantryItem({
              id: 'pi-1',
              name,
              unit: { symbol: 'jar' },
              netWeightUnit,
              batches: [
                aPantryItemBatch({ ...batch, id: 'b-2', batchNumber: 2 }),
              ],
            }),
          ],
        }),
      ],
    },
  );

// A 32 oz jar of sauce, half used, with no size of its own on record.
const sauceJar: Opening = {
  name: 'Pasta sauce',
  netWeightUnit: { symbol: 'oz', type: 'WEIGHT' },
  batch: { netWeight: 32, remainingNetWeight: 16 },
};

// A 3 lb honey jar, stored in the stack's grams, half used.
const honeyJar = (readsIn: ReadingSystem): Opening => ({
  name: 'Honey',
  netWeightUnit: { symbol: 'g', type: 'WEIGHT' },
  readsIn,
  batch: {
    netWeight: 1360.78,
    remainingNetWeight: 680.39,
    packageSize: {
      value: 1360.78,
      unit: 'g',
      type: 'WEIGHT',
      metric: { value: 1.36, unit: 'kg' },
      imperial: { value: 3, unit: 'lb' },
    },
    remaining: {
      value: 680.39,
      unit: 'g',
      type: 'WEIGHT',
      metric: { value: 680, unit: 'g' },
      imperial: { value: 1.5, unit: 'lb' },
    },
  },
});

beforeEach(() => {
  onConfirm.mockClear();
});

describe('CorrectPackageSizeModal', () => {
  it("names the item and the batch's own size, and asks for the size and a reason", () => {
    open(sauceJar);

    expect(screen.getByText(t('correctWeight.title'))).toBeOnTheScreen();
    expect(screen.getByText('Pasta sauce')).toBeOnTheScreen();
    expect(screen.getByText('Package size: 32 oz')).toBeOnTheScreen();
    expect(screen.getByText('Remaining: 16 oz')).toBeOnTheScreen();
    expect(screen.getByText(t('packageSize.eachHolds'))).toBeOnTheScreen();
    expect(
      screen.getByPlaceholderText(t('correctWeight.reasonPlaceholder')),
    ).toBeOnTheScreen();
  });

  it('shows nothing without a batch', () => {
    open({ ...sauceJar, batchId: null });

    expect(screen.queryByText('Pasta sauce')).toBeNull();
  });

  // The size shows as it reads; the field opens as stored, so a correction
  // that leaves the size as it opened leaves it as it was.
  describe('the size it opens on', () => {
    it.each([
      ['IMPERIAL', 'Package size: 3 lb', 'Remaining: 1.5 lb'],
      ['METRIC', 'Package size: 1.36 kg', 'Remaining: 680 g'],
    ] as const)(
      'is the stored grams for a %s reader',
      (readsIn, size, remaining) => {
        open(honeyJar(readsIn));

        expect(screen.getByText(size)).toBeOnTheScreen();
        expect(screen.getByText(remaining)).toBeOnTheScreen();
        expect(screen.getByDisplayValue('1360.78')).toBeOnTheScreen();
        expect(screen.getByDisplayValue('g')).toBeOnTheScreen();
      },
    );

    it('saves what is typed, in the unit the field holds', async () => {
      open(honeyJar('IMPERIAL'));

      fireEvent.changeText(screen.getByDisplayValue('1360.78'), '1133.98');
      fireEvent.changeText(
        screen.getByPlaceholderText(t('correctWeight.reasonPlaceholder')),
        'Misread label',
      );
      await userEvent
        .setup()
        .press(screen.getByLabelText(t('correctWeight.correct')));

      expect(onConfirm).toHaveBeenCalledWith({
        amount: 1133.98,
        unitId: 'unit-g',
        unitType: 'WEIGHT',
        reason: 'Misread label',
      });
    });
  });
});
