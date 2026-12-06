import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  aPantry,
  aPantryItem,
  type PantryItemSeed,
} from '#/test-utils/builders/pantry';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { money } from '#/test-utils/fixtures/money';
import type { ExpiryKind } from '#domain/expiry';
import type { Measure } from '#domain/measure';
import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import { t } from '#i18n';
import { BatchListItem } from '../BatchListItem';

jest.mock('#hooks/settings/useBudgetAndPricesEnabled', () => ({
  useBudgetAndPricesEnabled: jest.fn(() => true),
}));

const batch = (quantity: number): PantryItemBatch => ({
  id: 'b1',
  pantryItemId: 'pi1',
  batchNumber: 1,
  quantity,
  status: 'ACTIVE',
  isOpened: false,
  expiresOn: null,
  expiryKind: null,
  expiresAtIsManual: false,
  netWeight: null,
  packageSize: null,
  remaining: null,
  remainingNetWeight: null,
  storeName: null,
  costPerUnit: null,
  totalCost: null,
  purchasedOn: null,
  createdAt: '2026-08-01',
  depletedAt: null,
  notes: null,
});

/** The batch's stack on the device, which the row reads its units from. */
const stack = (item: Omit<PantryItemSeed, 'id'> = {}) =>
  aPantry({ id: 'p1', items: [aPantryItem({ id: 'pi1', ...item })] });

describe('BatchListItem', () => {
  // IN-06: a shelf-life estimate says so; a date stated on a label does not.
  it.each<[ExpiryKind, boolean]>([
    ['PERISHABLE_ESTIMATE', true],
    ['LONG_LIFE_ESTIMATE', true],
    ['LABEL', false],
  ])('marks a %s date as estimated: %s', (expiryKind, estimated) => {
    renderOnDevice(
      <BatchListItem
        batch={{ ...batch(1), expiresOn: '2099-01-10', expiryKind }}
      />,
      { seed: [stack()] },
    );

    expect(screen.queryByText(/^≈ /) !== null).toBe(estimated);
  });

  it('asks for a check, never "expired", on a passed long-life estimate', () => {
    renderOnDevice(
      <BatchListItem
        batch={{
          ...batch(1),
          expiresOn: '2020-01-10',
          expiryKind: 'LONG_LIFE_ESTIMATE',
        }}
      />,
      { seed: [stack()] },
    );

    expect(screen.getByText(t('labels.expiryDueCheck'))).toBeTruthy();
    expect(screen.queryByText(/expired/i)).toBeNull();
  });

  it('renders a fractional batch quantity as a cooking fraction', () => {
    renderOnDevice(<BatchListItem batch={batch(1.25)} />, {
      seed: [stack({ unit: { symbol: 'cup' } })],
    });
    expect(screen.getByText('1 1/4 cup')).toBeTruthy();
  });

  describe('what a batch cost', () => {
    afterEach(() => {
      jest.mocked(useBudgetAndPricesEnabled).mockReturnValue(true);
    });

    const priced = { ...batch(2), costPerUnit: money(1.25) };

    it('shows the cost per unit with budget & prices on', () => {
      renderOnDevice(<BatchListItem batch={priced} />, { seed: [stack()] });
      expect(screen.getByText('$1.25/unit')).toBeTruthy();
    });

    it('shows no cost with budget & prices off, and still the batch', () => {
      jest.mocked(useBudgetAndPricesEnabled).mockReturnValue(false);
      renderOnDevice(<BatchListItem batch={priced} />, { seed: [stack()] });

      expect(screen.queryByText(/1\.25/)).toBeNull();
      expect(screen.getByText('2 pc')).toBeTruthy();
    });
  });

  it("shows the batch's own package size", () => {
    renderOnDevice(<BatchListItem batch={{ ...batch(1), netWeight: 22 }} />, {
      seed: [stack({ netWeightUnit: { symbol: 'oz' } })],
    });
    expect(screen.getByText('Package: 22 oz')).toBeTruthy();
  });

  it('offers a use from this batch alone', () => {
    const onUse = jest.fn();
    renderOnDevice(<BatchListItem batch={batch(2)} onUse={onUse} />, {
      seed: [stack()],
    });
    fireEvent.press(screen.getByLabelText(t('a11y.useFromBatch')));
    expect(onUse).toHaveBeenCalledWith('b1');
  });

  it('offers a correction on a weighed batch', () => {
    const onCorrectSize = jest.fn();
    renderOnDevice(
      <BatchListItem
        batch={{ ...batch(1), netWeight: 32 }}
        onCorrectSize={onCorrectSize}
      />,
    );
    fireEvent.press(screen.getByLabelText('Correct package size'));
    expect(onCorrectSize).toHaveBeenCalledWith('b1');
  });

  // A case with no size yet still has to be able to say it holds 10 cans.
  it('offers a correction on a counted stack', () => {
    renderOnDevice(
      <BatchListItem batch={batch(1)} onCorrectSize={jest.fn()} />,
      {
        seed: [stack({ unit: { symbol: 'case' } })],
      },
    );
    expect(screen.getByLabelText('Correct package size')).toBeTruthy();
  });

  it('offers no correction on a measured stack', () => {
    renderOnDevice(
      <BatchListItem batch={batch(1)} onCorrectSize={jest.fn()} />,
      {
        seed: [stack({ unit: { symbol: 'mL', type: 'VOLUME' } })],
      },
    );
    expect(screen.queryByLabelText('Correct package size')).toBeNull();
  });

  it('rounds a batch quantity no fraction fits to three decimals', () => {
    renderOnDevice(<BatchListItem batch={batch(177.4412)} />, {
      seed: [stack({ unit: { symbol: 'mL' } })],
    });
    expect(screen.getByText('177.441 mL')).toBeTruthy();
  });

  describe('on a stack of pieces shown in dozens', () => {
    const eggs = stack({
      unit: { symbol: 'pc' },
      displayUnit: {
        symbol: 'doz',
        of: 'pc',
        factor: 12,
        fractions: [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4],
      },
    });

    it('shows a whole dozen or a common fraction of one in dozens', () => {
      renderOnDevice(<BatchListItem batch={batch(18)} />, { seed: [eggs] });
      expect(screen.getByText('1 1/2 doz')).toBeTruthy();
    });

    it('shows any other count in pieces, never a decimal of a dozen', () => {
      renderOnDevice(<BatchListItem batch={batch(11)} />, { seed: [eggs] });
      expect(screen.getByText('11 pc')).toBeTruthy();
    });
  });

  // A can of Unmeat tuna: 180 g as stored; the API reads its label's "6.35 oz".
  it('shows the package size in the reader’s unit system', () => {
    const reading = (value: number, unitId: string, symbol: string) => ({
      value,
      unitId,
      symbol,
      localizedSymbol: symbol,
      displayAsFraction: false,
      type: 'WEIGHT' as const,
    });
    const packageSize: Measure = {
      value: 180,
      unitId: 'unit-g',
      metric: reading(180, 'unit-g', 'g'),
      imperial: reading(6.35, 'unit-oz', 'oz'),
    };

    renderOnDevice(
      <BatchListItem batch={{ ...batch(1), netWeight: 180, packageSize }} />,
      {
        seed: [
          anAccount({ readsIn: 'IMPERIAL' }),
          stack({ netWeightUnit: { symbol: 'g', type: 'WEIGHT' } }),
        ],
      },
    );
    expect(screen.getByText('Package: 6.35 oz')).toBeTruthy();
  });
});
