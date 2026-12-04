import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import {
  renderWithApollo,
  seedFragment,
} from '#/test-utils/apolloMockProvider';
import { writeUnitSystemSettings } from '#/test-utils/fixtures/userSettingsFixtures';
import { makeCache } from '#apollo/cache';
import {
  BatchStatus,
  ExpiryKind,
  UnitSystem,
  UnitType,
} from '#graphql/generated/schemaTypes';
import { t } from '#i18n';
import type { PantryItemBatchFragment } from '#entities/pantryItem/batches.generated';
import { BatchListItem } from '../BatchListItem';
import { BatchListItem_PantryItemFragmentDoc } from '../BatchListItem.generated';
import { useBudgetAndPricesEnabled } from '#hooks/settings/useBudgetAndPricesEnabled';
import {
  asAbbreviation,
  readingAsAbbreviation,
} from '#/test-utils/fixtures/unitLabels';
import { money } from '#/test-utils/fixtures/money';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';

jest.mock('#hooks/settings/useBudgetAndPricesEnabled', () => ({
  useBudgetAndPricesEnabled: jest.fn(() => true),
}));

const batch = (quantity: number): PantryItemBatchFragment => ({
  __typename: 'PantryItemBatch',
  version: 1,
  id: 'b1',
  batchNumber: 1,
  quantity,
  status: BatchStatus.Active,
  expiresOn: null,
  expiresAtIsManual: false,
  expiryKind: null,
  costPerUnit: null,
  totalCost: null,
  notes: null,
  isOpened: false,
  openedAt: null,
  depletedAt: null,
  netWeight: null,
  remainingNetWeight: null,
  packageSize: null,
  remaining: null,
  portionsPerTrackingUnit: null,
  createdAt: '2026-08-01',
  updatedAt: '2026-08-01',
  wasteReason: null,
  pantryItemId: 'pi1',
  store: null,
  purchase: null,
});

const unitOf = (symbol: string) =>
  asAbbreviation({ __typename: 'Unit', id: `unit-${symbol}`, symbol });

/** The batch's stack, where its row reads the stack's units from. */
const stackCache = (
  {
    unit = 'pc',
    unitType = UnitType.Count,
    netWeightUnit,
  }: { unit?: string; unitType?: UnitType; netWeightUnit?: string },
  cache = makeCache(),
) => {
  seedFragment(cache, {
    fragment: BatchListItem_PantryItemFragmentDoc,
    fragmentName: 'BatchListItem_pantryItem',
    data: {
      __typename: 'PantryItem',
      version: 1,
      id: 'pi1',
      unit: { ...unitOf(unit), type: unitType },
      displayUnit: null,
      netWeightUnit: netWeightUnit ? unitOf(netWeightUnit) : null,
    },
  });
  return cache;
};

holdListsInReplica();

describe('BatchListItem', () => {
  // IN-06: a shelf-life estimate says so; a date stated on a label does not.
  it.each([
    [ExpiryKind.PerishableEstimate, true],
    [ExpiryKind.LongLifeEstimate, true],
    [ExpiryKind.Label, false],
  ])('marks a %s date as estimated: %s', (expiryKind, estimated) => {
    renderWithApollo(
      <BatchListItem
        batch={{ ...batch(1), expiresOn: '2099-01-10', expiryKind }}
      />,
      { cache: stackCache({}) },
    );

    expect(screen.queryByText(/^≈ /) !== null).toBe(estimated);
  });

  it('asks for a check, never "expired", on a passed long-life estimate', () => {
    renderWithApollo(
      <BatchListItem
        batch={{
          ...batch(1),
          expiresOn: '2020-01-10',
          expiryKind: ExpiryKind.LongLifeEstimate,
        }}
      />,
      { cache: stackCache({}) },
    );

    expect(screen.getByText(t('labels.expiryDueCheck'))).toBeTruthy();
    expect(screen.queryByText(/expired/i)).toBeNull();
  });

  it('renders a fractional batch quantity as a cooking fraction', () => {
    renderWithApollo(<BatchListItem batch={batch(1.25)} />, {
      cache: stackCache({ unit: 'cup' }),
    });
    expect(screen.getByText('1 1/4 cup')).toBeTruthy();
  });

  describe('what a batch cost', () => {
    afterEach(() => {
      jest.mocked(useBudgetAndPricesEnabled).mockReturnValue(true);
    });

    const priced = {
      ...batch(2),
      costPerUnit: money(1.25),
      totalCost: money(2.5),
    };

    it('shows the cost per unit with budget & prices on', () => {
      renderWithApollo(<BatchListItem batch={priced} />, {
        cache: stackCache({}),
      });
      expect(screen.getByText('$1.25/unit')).toBeTruthy();
    });

    it('shows no cost with budget & prices off, and still the batch', () => {
      jest.mocked(useBudgetAndPricesEnabled).mockReturnValue(false);
      renderWithApollo(<BatchListItem batch={priced} />, {
        cache: stackCache({}),
      });

      expect(screen.queryByText(/1\.25/)).toBeNull();
      expect(screen.getByText('2 pc')).toBeTruthy();
    });
  });

  it("shows the batch's own package size", () => {
    renderWithApollo(<BatchListItem batch={{ ...batch(1), netWeight: 22 }} />, {
      cache: stackCache({ netWeightUnit: 'oz' }),
    });
    expect(screen.getByText('Package: 22 oz')).toBeTruthy();
  });

  it('offers a use from this batch alone', () => {
    const onUse = jest.fn();
    renderWithApollo(<BatchListItem batch={batch(2)} onUse={onUse} />, {
      cache: stackCache({}),
    });
    fireEvent.press(screen.getByLabelText(t('a11y.useFromBatch')));
    expect(onUse).toHaveBeenCalledWith('b1');
  });

  it('offers a correction on a weighed batch', () => {
    const onCorrectSize = jest.fn();
    renderWithApollo(
      <BatchListItem
        batch={{ ...batch(1), netWeight: 32 }}
        onCorrectSize={onCorrectSize}
      />,
    );
    fireEvent.press(screen.getByLabelText('Correct package size'));
    expect(onCorrectSize).toHaveBeenCalledWith('b1');
  });

  // A case with no size yet still has to be able to say it holds 10 cans.
  it('offers a correction on a counted stack, and not on a measured one', () => {
    const onCorrectSize = jest.fn();
    const counted = renderWithApollo(
      <BatchListItem batch={batch(1)} onCorrectSize={onCorrectSize} />,
      { cache: stackCache({ unit: 'case' }) },
    );
    expect(screen.getByLabelText('Correct package size')).toBeTruthy();
    counted.unmount();

    renderWithApollo(
      <BatchListItem batch={batch(1)} onCorrectSize={onCorrectSize} />,
      { cache: stackCache({ unit: 'mL', unitType: UnitType.Volume }) },
    );
    expect(screen.queryByLabelText('Correct package size')).toBeNull();
  });

  it('rounds a batch quantity no fraction fits to three decimals', () => {
    renderWithApollo(<BatchListItem batch={batch(177.4412)} />, {
      cache: stackCache({ unit: 'mL' }),
    });
    expect(screen.getByText('177.441 mL')).toBeTruthy();
  });

  describe('on a stack of pieces shown in dozens', () => {
    const DOZEN_FRACTIONS: number[] = [1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4];
    const eggsCache = () => {
      const cache = makeCache();
      seedFragment(cache, {
        fragment: BatchListItem_PantryItemFragmentDoc,
        fragmentName: 'BatchListItem_pantryItem',
        data: {
          __typename: 'PantryItem',
          version: 1,
          id: 'pi1',
          unit: asAbbreviation({ __typename: 'Unit', id: 'pc', symbol: 'pc' }),
          displayUnit: asAbbreviation({
            __typename: 'Unit',
            id: 'doz',
            symbol: 'doz',
            type: UnitType.Count,
            hasStandardCountFactor: true,
            baseUnitId: 'pc',
            conversionFactor: 12,
            commonFractions: DOZEN_FRACTIONS,
          }),
          netWeightUnit: null,
        },
      });
      return cache;
    };

    it('shows a whole dozen or a common fraction of one in dozens', () => {
      renderWithApollo(<BatchListItem batch={batch(18)} />, {
        cache: eggsCache(),
      });
      expect(screen.getByText('1 1/2 doz')).toBeTruthy();
    });

    it('shows any other count in pieces, never a decimal of a dozen', () => {
      renderWithApollo(<BatchListItem batch={batch(11)} />, {
        cache: eggsCache(),
      });
      expect(screen.getByText('11 pc')).toBeTruthy();
    });
  });

  // A can of Unmeat tuna: 180 g as stored; the API reads its label's "6.35 oz".
  it('shows the package size in the user\u2019s unit system', () => {
    type BatchSize = NonNullable<PantryItemBatchFragment['packageSize']>;
    const reading = (
      value: number,
      id: string,
      symbol: string,
    ): BatchSize['metric'] =>
      readingAsAbbreviation({
        __typename: 'MeasureReading',
        value,
        unitId: id,
        symbol,
        displayAsFraction: false,
        type: UnitType.Weight,
      });
    const packageSize: BatchSize = {
      __typename: 'Measure',
      value: 180,
      unitId: 'unit-g',
      metric: reading(180, 'unit-g', 'g'),
      imperial: reading(6.35, 'unit-oz', 'oz'),
    };
    const cache = stackCache({ netWeightUnit: 'g' });
    writeUnitSystemSettings(cache, UnitSystem.System, UnitSystem.Imperial);

    renderWithApollo(
      <BatchListItem batch={{ ...batch(1), netWeight: 180, packageSize }} />,
      { cache },
    );
    expect(screen.getByText('Package: 6.35 oz')).toBeTruthy();
  });
});
