import React from 'react';
import { screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import { aUnit } from '#/test-utils/builders/pantry';
import { renderOnDevice } from '#/test-utils/builders/renderOnDevice';
import { addDaysToKey } from '#domain/dateKey';
import type { Money } from '#domain/money';
import { todayKey } from '#utils/dateUtils';
import { PantryDetailInfo } from '../PantryDetailInfo';

type Props = React.ComponentProps<typeof PantryDetailInfo>;
type Item = Props['item'];
type Shown = Partial<Omit<Props, 'item'>>;

const usd = (amount: number): Money => ({ amount, currencyCode: 'USD' });

/** Two litres, bought, added on New Year's Day. */
const LITRES: Item = {
  storageState: 'REFRIGERATED',
  storageLocationType: null,
  itemStorageState: 'AMBIENT',
  wasPastDateWhenFrozen: false,
  quantity: 2,
  heldQuantity: 2,
  unit: {
    id: 'u1',
    name: 'liters',
    symbol: 'L',
    type: 'VOLUME',
    isDisplayedAsFraction: false,
    commonFractions: null,
    isContainer: false,
  },
  displayUnit: null,
  storageLocationName: null,
  storeName: null,
  condition: 'GOOD',
  expiresOn: null,
  expiryKind: null,
  acquisitionMethod: 'PURCHASED',
  costPerUnit: null,
  totalCost: null,
  minQuantity: null,
  restockQuantity: null,
  purchase: null,
  lastUsedAt: null,
  storageNotes: null,
  tags: [],
};

const piece = { ...aUnit({ symbol: 'pc' }), commonFractions: null };
/** Two dozen eggs, counted in pieces and shown in dozens. */
const EGGS: Partial<Item> = {
  quantity: 24,
  heldQuantity: 24,
  unit: piece,
  displayUnit: {
    ...piece,
    id: 'unit-doz',
    name: 'dozen',
    symbol: 'doz',
    baseUnitId: piece.id,
    conversionFactor: 12,
    hasStandardCountFactor: true,
  },
};

/** The detail's rows over `item`, for a person who keeps prices unless said. */
const showDetail = (
  item: Partial<Item> = {},
  { pricesOn = true, ...props }: Shown & { pricesOn?: boolean } = {},
) =>
  renderOnDevice(
    <PantryDetailInfo
      item={{ ...LITRES, ...item }}
      stockedAt="2024-01-01T12:00:00"
      brandName={null}
      packageSizeText={null}
      packageBreakdownText={null}
      shelfLifeDays={null}
      shelfLifeOpenedDays={null}
      {...props}
    />,
    { seed: [anAccount({ pricesOn })] },
  );

const shown = (text: string | RegExp) => screen.queryByText(text) !== null;

describe('PantryDetailInfo', () => {
  it('always shows how it came and when it was added, never what is left', () => {
    showDetail();

    expect(shown('Quantity')).toBe(false);
    expect(shown('2 L')).toBe(false);
    expect(shown('Purchased')).toBe(true);
    expect(shown('Jan 1, 2024')).toBe(true);
  });

  it('shows the total paid on the Purchased row, not the unit price', () => {
    showDetail({
      quantity: 5,
      costPerUnit: usd(0.59),
      totalCost: usd(2.95),
      purchase: { purchasedAt: '2026-08-30T00:00:00Z', totalPrice: usd(2.95) },
    });

    // A receipt's day is UTC midnight, the day it names in every zone.
    expect(shown('Aug 30, 2026 · $2.95')).toBe(true);
    expect(shown('$0.59')).toBe(true);
    expect(shown('$2.95')).toBe(true);
  });

  // The server marks frozen food past its date too, which is only past its best.
  it.each([
    { days: -1, expiryKind: 'PERISHABLE_ESTIMATE', kept: {}, said: true },
    { days: -2, expiryKind: 'PERISHABLE_ESTIMATE', kept: {}, said: true },
    { days: -1, expiryKind: 'LABEL', kept: {}, said: true },
    {
      days: -1,
      expiryKind: 'LABEL',
      kept: { storageState: 'FROZEN' },
      said: false,
    },
    {
      days: -1,
      expiryKind: 'LABEL',
      kept: { storageState: 'AMBIENT', storageLocationType: 'FREEZER' },
      said: false,
    },
    {
      days: -1,
      expiryKind: 'LABEL',
      kept: { storageState: 'AMBIENT', itemStorageState: 'FROZEN' },
      said: false,
    },
    {
      days: -1,
      expiryKind: 'LABEL',
      kept: {
        storageState: 'AMBIENT',
        storageLocationType: 'REFRIGERATOR',
        itemStorageState: 'FROZEN',
      },
      said: true,
    },
    {
      days: 5,
      expiryKind: 'LABEL',
      kept: { storageState: 'FROZEN' },
      said: true,
    },
  ] as const)(
    'says food marked expired, $kept, its $expiryKind date $days days away, has expired: $said',
    ({ days, expiryKind, kept, said }) => {
      showDetail({
        condition: 'EXPIRED',
        expiresOn: addDaysToKey(todayKey(), days),
        expiryKind,
        ...kept,
      });

      expect(shown('Expired')).toBe(said);
    },
  );

  describe('with budget & prices off', () => {
    it('shows no cost rows, and the last purchase day with no total', () => {
      showDetail(
        { costPerUnit: usd(0.74), totalCost: usd(5.95) },
        {
          pricesOn: false,
          pricing: {
            isAveraged: true,
            isRateDiluted: false,
            lastPurchase: { date: '2026-08-31T00:00:00Z', totalPrice: usd(3) },
          },
        },
      );

      expect(shown('Avg cost/unit')).toBe(false);
      expect(shown('Cost/unit')).toBe(false);
      expect(shown('Stock value')).toBe(false);
      expect(shown(/\$/)).toBe(false);
      expect(shown('Last purchase')).toBe(true);
      expect(shown('Aug 31, 2026')).toBe(true);
    });

    it('shows the first purchase day with no total', () => {
      showDetail(
        {
          costPerUnit: usd(0.59),
          totalCost: usd(2.95),
          purchase: {
            purchasedAt: '2026-08-30T00:00:00Z',
            totalPrice: usd(2.95),
          },
        },
        { pricesOn: false },
      );

      expect(shown('Aug 30, 2026')).toBe(true);
      expect(shown(/\$/)).toBe(false);
    });
  });

  it.each<[string, Partial<Item>, Shown, string, string]>([
    ['brand', {}, { brandName: 'Organic Valley' }, 'Brand', 'Organic Valley'],
    ['place', { storageLocationName: 'Top shelf' }, {}, 'Storage', 'Top shelf'],
    ['store', { storeName: 'Whole Foods' }, {}, 'Store', 'Whole Foods'],
    [
      'condition gone bad',
      { condition: 'SPOILED' },
      {},
      'Condition',
      'Spoiled',
    ],
    ['condition past', { condition: 'EXPIRED' }, {}, 'Condition', 'Expired'],
    ['notes', { storageNotes: 'Keep cold' }, {}, 'Notes', 'Keep cold'],
    ['tags', { tags: ['organic', 'dairy'] }, {}, 'Tags', 'dairy'],
    [
      'package',
      {},
      { packageBreakdownText: '6 x 330ml cans' },
      'Package',
      '6 x 330ml cans',
    ],
    [
      'package size',
      {},
      { packageSizeText: '500g' },
      'Default package size',
      '500g',
    ],
    ['rate', { costPerUnit: usd(3.5) }, {}, 'Cost/unit', '$3.50'],
    ['stock value', { totalCost: usd(7) }, {}, 'Stock value', '$7.00'],
    [
      'two-word way it came',
      { acquisitionMethod: 'SHOPPING_LIST' },
      {},
      'Acquired',
      'Shopping list',
    ],
  ])('shows its %s where it has one', (_, item, props, label, value) => {
    showDetail(item, props);

    expect(shown(label)).toBe(true);
    expect(shown(value)).toBe(true);
  });

  it('shows no row for what it does not have', () => {
    showDetail();

    for (const label of [
      'Brand',
      'Storage',
      'Store',
      'Condition',
      'Notes',
      'Tags',
      'Package',
      'Default package size',
      'Cost/unit',
      'Stock value',
      'Alert when down to',
      'Stock up to',
      'Last used',
      'Shelf life',
      'Packages',
    ]) {
      expect([label, shown(label)]).toEqual([label, false]);
    }
  });

  it('shows the packages when one is partly used', () => {
    // 1 1/4 jars held in 2 jars: one full, one a quarter left.
    showDetail({ quantity: 2, heldQuantity: 1.25 });
    expect(shown('Packages')).toBe(true);
    screen.unmount();

    // One amount, rounded twice: nothing more to say than the amount above.
    showDetail({ quantity: 1.666666667, heldQuantity: 1.6666666666666667 });
    expect(shown('Packages')).toBe(false);
  });

  it('states a package size, never what is left by weight, portions or packages', () => {
    showDetail({}, { packageSizeText: '75 fl oz' });

    expect(shown('75 fl oz')).toBe(true);
    expect(shown('Remaining weight')).toBe(false);
    expect(shown('Portions')).toBe(false);
  });

  describe('money the server derived from the batches', () => {
    it('says the rate is an average, and names the last purchase', () => {
      // The server values the remaining stock; the batches only label it.
      showDetail(
        { costPerUnit: usd(0.74), totalCost: usd(5.95) },
        {
          pricing: {
            isAveraged: true,
            isRateDiluted: false,
            lastPurchase: { date: '2026-08-31T00:00:00Z', totalPrice: usd(3) },
          },
        },
      );

      expect(shown('Avg cost/unit')).toBe(true);
      expect(shown('$0.74')).toBe(true);
      expect(shown('$5.95')).toBe(true);
      expect(shown('Aug 31, 2026 · $3.00')).toBe(true);
    });

    // A batch bought abroad keeps its own currency, whatever the stack's.
    it('denominates the last purchase in the currency that batch was bought in', () => {
      showDetail(
        {},
        {
          pricing: {
            isAveraged: true,
            isRateDiluted: false,
            lastPurchase: {
              date: '2026-08-31T00:00:00Z',
              totalPrice: { amount: 12, currencyCode: 'EUR' },
            },
          },
        },
      );

      expect(shown(/€12\.00/)).toBe(true);
      expect(shown(/\$12\.00/)).toBe(false);
    });

    // The server states no amount it cannot denominate; the day still stands.
    it('shows the last purchase day alone when the batch states no total', () => {
      showDetail(
        {},
        {
          pricing: {
            isAveraged: true,
            isRateDiluted: false,
            lastPurchase: { date: '2026-08-31T00:00:00Z', totalPrice: null },
          },
        },
      );

      expect(shown('Last purchase')).toBe(true);
      expect(shown('Aug 31, 2026')).toBe(true);
    });

    it('keeps the plain labels for a stack with one purchase behind it', () => {
      showDetail(
        { costPerUnit: usd(0.59), totalCost: usd(2.95) },
        {
          pricing: {
            isAveraged: false,
            isRateDiluted: false,
            lastPurchase: null,
          },
        },
      );

      expect(shown('Cost/unit')).toBe(true);
      expect(shown('Avg cost/unit')).toBe(false);
      expect(shown('Last purchase')).toBe(false);
    });

    it('hides the rate when unpriced stock dilutes it below any price paid', () => {
      // The value covers only the priced batches; the rate spreads it over
      // every unit, so it is no price anyone paid.
      showDetail(
        { costPerUnit: usd(0.3), totalCost: usd(2.95) },
        {
          pricing: {
            isAveraged: false,
            isRateDiluted: true,
            lastPurchase: null,
          },
        },
      );

      expect(shown('Cost/unit')).toBe(false);
      expect(shown('$0.30')).toBe(false);
      expect(shown('$2.95')).toBe(true);
    });
  });

  it('reads its thresholds in cooking fractions of its unit', () => {
    showDetail({ minQuantity: 0.5, restockQuantity: 1.3333334 });

    expect(shown('Alert when down to')).toBe(true);
    expect(shown('1/2 L')).toBe(true);
    expect(shown('Stock up to')).toBe(true);
    expect(shown('1 1/3 L')).toBe(true);
  });

  it('reads both thresholds in dozens where each comes out in them', () => {
    const { unmount } = showDetail({
      ...EGGS,
      minQuantity: 6,
      restockQuantity: 24,
    });
    expect(shown('1/2 doz')).toBe(true);
    expect(shown('2 doz')).toBe(true);
    unmount();

    showDetail({ ...EGGS, minQuantity: 5, restockQuantity: 24 });
    expect(shown('5 pc')).toBe(true);
    expect(shown('24 pc')).toBe(true);
  });

  it('says when it was last used', () => {
    showDetail({ lastUsedAt: '2024-06-15T12:00:00' });

    expect(shown('Last used')).toBe(true);
    expect(shown('Jun 15, 2024')).toBe(true);
  });

  it.each<[number, number | null, string]>([
    [365, 180, '365d (180d once opened)'],
    [365, null, '365 days'],
  ])('reads a shelf life of %s days, %s once opened', (days, opened, text) => {
    showDetail({}, { shelfLifeDays: days, shelfLifeOpenedDays: opened });

    expect(shown('Shelf life')).toBe(true);
    expect(shown(text)).toBe(true);
  });
});
