'use no memo';
import React from 'react';
import { screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import type { MeasureReadingShape, ReadingSystem } from '#domain/measure';
import type {
  AdjustmentKind,
  UsagePurpose,
} from '#entities/pantryItem/domain/usage';
import { translateIn } from '#i18n';
import { UsageHistoryRow } from '#features/pantry/components/UsageHistoryRow';
import type { UsageRecord } from '#features/pantry/types';

const t = translateIn('pantry');

const record = (overrides: Partial<UsageRecord> = {}): UsageRecord => ({
  id: '1',
  usedAt: '2024-01-15T12:00:00Z',
  quantityUsed: 1,
  purpose: 'GENERAL',
  adjustmentKind: null,
  usageUnit: { symbol: 'L' },
  who: null,
  note: null,
  wasteReason: null,
  totalCost: null,
  statedAmount: null,
  isEstimated: false,
  ...overrides,
});

/** The row on a device whose account shows prices unless it says otherwise. */
const showRow = (
  usage: UsageRecord,
  {
    pricesOn = true,
    readingSystem = 'IMPERIAL',
  }: { pricesOn?: boolean; readingSystem?: ReadingSystem } = {},
) =>
  renderOnDevice(
    <UsageHistoryRow usage={usage} readingSystem={readingSystem} />,
    { seed: [anAccount({ pricesOn })] },
  );

describe('UsageHistoryRow', () => {
  it('shows the day, and who recorded it where that is known', () => {
    showRow(record());
    expect(screen.getByText('Jan 15, 2024')).toBeTruthy();
    screen.unmount();

    showRow(record({ who: 'Ana' }));
    expect(screen.getByText('Jan 15, 2024 · Ana')).toBeTruthy();
  });

  it.each<[UsagePurpose, number, string, string]>([
    ['GENERAL', 2, 'Used', '-2 L'],
    ['COOKING', 1.25, 'Cooked', '-1 1/4 L'],
    ['MEAL_PREP', 1, 'Meal prep', '-1 L'],
    ['WASTE', 0.5, 'Threw out', '-1/2 L'],
    ['RESTOCK', 1, 'Bought', '+1 L'],
  ])('says %s of %s as %s, %s', (purpose, quantityUsed, did, shown) => {
    showRow(record({ quantityUsed, purpose }));
    expect(screen.getByText(did)).toBeTruthy();
    expect(screen.getByText(shown)).toBeTruthy();
  });

  it('shows the note and the reason food was thrown out', () => {
    showRow(
      record({ purpose: 'WASTE', wasteReason: 'MOLD', note: 'Left out' }),
    );
    expect(screen.getByText(t('labels.mold'))).toBeTruthy();
    expect(screen.getByText('Left out')).toBeTruthy();
  });

  it('omits the unit when the record carries none', () => {
    showRow(record({ quantityUsed: 3, usageUnit: null }));
    expect(screen.getByText('-3')).toBeTruthy();
  });

  it('shows what a restock was bought for, in its own currency', () => {
    showRow(
      record({
        purpose: 'RESTOCK',
        totalCost: { amount: 1.49, currencyCode: 'EUR' },
      }),
    );
    expect(screen.getByText('€1.49')).toBeTruthy();
  });

  it('shows no price when the purchase recorded none', () => {
    showRow(record({ purpose: 'RESTOCK', totalCost: null }));
    expect(screen.queryByText(/\$|€/)).toBeNull();
  });

  it('shows no price with budget & prices off, and still the restock', () => {
    showRow(
      record({
        purpose: 'RESTOCK',
        totalCost: { amount: 1.49, currencyCode: 'USD' },
      }),
      { pricesOn: false },
    );
    expect(screen.queryByText(/1\.49/)).toBeNull();
    expect(screen.getByText('+1 L')).toBeTruthy();
  });

  it.each<[AdjustmentKind, string]>([
    ['STACK_MERGE', 'Combined with another entry of the same item'],
    ['STACK_PURGED', 'Administrative removal'],
  ])('says what the server corrected for %s', (adjustmentKind, copy) => {
    showRow(record({ purpose: 'ADJUSTMENT', adjustmentKind }));
    expect(screen.getByText('Counted')).toBeTruthy();
    expect(screen.getByText(copy)).toBeTruthy();
  });

  // A correction that finds stock is recorded as a restock, and nobody bought it.
  it.each<[UsagePurpose, string]>([
    ['ADJUSTMENT', '-1 L'],
    ['RESTOCK', '+1 L'],
  ])(
    "reads a person's correction on a %s row as counted, with their note",
    (purpose, shown) => {
      showRow(
        record({
          purpose,
          adjustmentKind: 'USER',
          note: 'Found two more at the back',
        }),
      );
      expect(screen.getByText('Counted')).toBeTruthy();
      expect(screen.queryByText('Bought')).toBeNull();
      expect(screen.getByText(shown)).toBeTruthy();
      expect(screen.getByText('Found two more at the back')).toBeTruthy();
    },
  );

  // A recount typed as "2.5 lb" on a gram stack says so, in the reader's system.
  describe('an amount stated in a unit', () => {
    const reading = (
      value: number,
      unitId: string,
      symbol: string,
    ): MeasureReadingShape & { unitId: string } => ({
      value,
      unitId,
      symbol,
      isDisplayedAsFraction: false,
      type: 'WEIGHT',
    });
    const recount = record({
      purpose: 'ADJUSTMENT',
      adjustmentKind: 'USER',
      quantityUsed: 226.8,
      usageUnit: { symbol: 'g' },
      statedAmount: {
        metric: reading(1.13, 'unit-kg', 'kg'),
        imperial: reading(2.5, 'unit-lb', 'lb'),
      },
    });

    it.each<[ReadingSystem, string]>([
      ['IMPERIAL', '2.5 lb'],
      ['METRIC', '1.13 kg'],
    ])('reads it in %s as %s', (readingSystem, amount) => {
      showRow(recount, { readingSystem });
      expect(
        screen.getByText(t('adjustQuantity.countedAs', { amount })),
      ).toBeTruthy();
    });

    it.each<UsagePurpose>(['COOKING', 'GENERAL', 'WASTE'])(
      'is what a %s by an estimate shows, marked as one',
      purpose => {
        showRow({
          ...recount,
          purpose,
          adjustmentKind: null,
          quantityUsed: 0.094,
          usageUnit: { symbol: 'carton' },
          isEstimated: true,
        });
        expect(screen.getByText('-2.5 lb')).toBeTruthy();
        expect(screen.getByText(t('consumeItem.estimated'))).toBeTruthy();
        expect(screen.queryByText(/carton|Counted/)).toBeNull();
      },
    );

    it('says nothing of the kind on any other row', () => {
      showRow(record());
      expect(screen.queryByText(/lb|kg/)).toBeNull();
    });
  });
});
