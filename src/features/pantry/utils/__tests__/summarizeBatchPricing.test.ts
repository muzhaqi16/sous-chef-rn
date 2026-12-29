import type { Money } from '#domain/money';
import type { PantryItemBatch } from '#entities/pantryItem/domain/pantryItem';
import { summarizeBatchPricing } from '#features/pantry/utils/summarizeBatchPricing';

const money = (amount: number, currencyCode = 'USD'): Money => ({
  amount,
  currencyCode,
});

/** A price for one of the unit bought in. */
const each = (amount: number) => ({
  money: money(amount),
  per: { quantity: 1, unitId: 'unit-pc' },
});

/** A batch bought the day it was recorded, unless said. */
const batch = (overrides: Partial<PantryItemBatch> & { id: string }) => ({
  status: 'ACTIVE' as const,
  unitPrice: null,
  totalPrice: null,
  createdAt: '2026-08-01',
  purchasedOn: overrides.createdAt ?? '2026-08-01',
  ...overrides,
});

describe('summarizeBatchPricing', () => {
  it('calls the rate an average once two priced batches back it', () => {
    const summary = summarizeBatchPricing([
      batch({ id: 'b1', quantity: 5, unitPrice: each(0.59) }),
      batch({ id: 'b2', quantity: 3, unitPrice: each(1) }),
    ]);

    expect(summary.isAveraged).toBe(true);
    expect(summary.isRateDiluted).toBe(false);
  });

  it.each([
    ['a single priced batch', ['b1']],
    ['one purchase, its opened package set apart', ['opened', 'sealed']],
  ])('does not call %s an average', (_, ids) => {
    expect(
      summarizeBatchPricing(
        ids.map(id =>
          batch({ id, unitPrice: each(0.59), totalPrice: money(2.95) }),
        ),
      ).isAveraged,
    ).toBe(false);
  });

  it('flags a rate diluted by stock that cost nothing on record', () => {
    // The server's totalCost covers only the priced batch, but its unitCost
    // spreads that over all 8 units — below anything actually paid.
    const summary = summarizeBatchPricing([
      batch({ id: 'paid', quantity: 5, unitPrice: each(0.59) }),
      batch({ id: 'gifted', quantity: 3, unitPrice: null }),
    ]);

    expect(summary.isRateDiluted).toBe(true);
  });

  it('does not flag dilution when nothing is priced at all', () => {
    // Then the server reports null and there is no rate to mislead with.
    const summary = summarizeBatchPricing([
      batch({ id: 'b1', quantity: 5, unitPrice: null }),
    ]);

    expect(summary.isRateDiluted).toBe(false);
    expect(summary.lastPurchase).toBeNull();
  });

  it('ignores batches that are no longer active', () => {
    const summary = summarizeBatchPricing([
      batch({ id: 'b1', quantity: 5, unitPrice: each(0.59) }),
      batch({
        id: 'b2',
        quantity: 3,
        unitPrice: each(1),
        status: 'WASTED',
      }),
      batch({
        id: 'b3',
        quantity: 2,
        unitPrice: each(9),
        status: 'DEPLETED',
      }),
    ]);

    expect(summary.isAveraged).toBe(false);
    expect(summary.isRateDiluted).toBe(false);
  });

  it('names the newest priced purchase as the last one', () => {
    // `PantryItem.purchase` is the FIRST acquisition, so the batch is the only
    // place a restock's cost is recorded.
    const summary = summarizeBatchPricing([
      batch({
        id: 'b1',
        unitPrice: each(0.59),
        totalPrice: money(2.95),
        createdAt: '2026-08-01',
      }),
      batch({
        id: 'b2',
        unitPrice: each(1),
        totalPrice: money(3),
        createdAt: '2026-08-31',
      }),
      // A count found these: worth what the stack is, and nobody paid it.
      batch({
        id: 'found',
        unitPrice: each(0.75),
        totalPrice: money(1.5),
        createdAt: '2026-09-02',
        purchasedOn: null,
      }),
    ]);

    expect(summary.lastPurchase).toEqual({
      date: '2026-08-31',
      totalPrice: money(3),
    });
  });

  it('counts a batch known only by what it cost in total as priced', () => {
    // A bag nobody counted: the server states its total and no price per unit.
    const summary = summarizeBatchPricing([
      batch({
        id: 'counted',
        unitPrice: each(0.59),
        totalPrice: money(2.95),
        createdAt: '2026-08-01',
      }),
      batch({ id: 'bag', totalPrice: money(5.89), createdAt: '2026-08-31' }),
    ]);

    expect(summary.lastPurchase).toEqual({
      date: '2026-08-31',
      totalPrice: money(5.89),
    });
    expect(summary.isRateDiluted).toBe(false);
  });

  it('reports nothing for an item with no batches', () => {
    expect(summarizeBatchPricing([])).toEqual({
      isAveraged: false,
      isRateDiluted: false,
      lastPurchase: null,
    });
  });
});

describe('a batch recorded at zero cost', () => {
  // A batch's `unitPrice` is nullable, so 0.00 is a recordable price — a gift or
  // a sample. Treating it as UNPRICED makes a fully-known set look partial.
  it('counts as priced, not as unknown', () => {
    const summary = summarizeBatchPricing([
      batch({ id: 'b1', quantity: 5, unitPrice: each(2) }),
      batch({ id: 'b2', quantity: 1, unitPrice: each(0) }),
    ]);

    expect(summary.isRateDiluted).toBe(false);
  });

  it('still dilutes when a batch has no recorded cost at all', () => {
    const summary = summarizeBatchPricing([
      batch({ id: 'b1', quantity: 5, unitPrice: each(2) }),
      batch({ id: 'b2', quantity: 1, unitPrice: null }),
    ]);

    expect(summary.isRateDiluted).toBe(true);
  });
});

describe('which acquisition is the newest', () => {
  it('compares timestamps as instants, not as text', () => {
    // Same moment, two ISO spellings the API may both emit. Lexicographically
    // '.' (0x2E) sorts below 'Z' (0x5A), so the millisecond form loses.
    const summary = summarizeBatchPricing([
      batch({
        id: 'older',
        unitPrice: each(1),
        totalPrice: money(10),
        createdAt: '2026-08-20',
      }),
      batch({
        id: 'newer',
        unitPrice: each(2),
        totalPrice: money(99),
        createdAt: '2026-08-20T00:00:00.500Z',
      }),
    ]);

    expect(summary.lastPurchase?.totalPrice?.amount).toBe(99);
  });

  it('does not move backwards when the newest batch is consumed', () => {
    // A summary that walks back to an older acquisition reports a purchase that
    // did not happen — an earlier date and a smaller total than a moment ago.
    const older = batch({
      id: 'older',
      unitPrice: each(1),
      totalPrice: money(10),
      createdAt: '2026-08-01',
    });
    const newest = batch({
      id: 'newest',
      unitPrice: each(2),
      totalPrice: money(40),
      createdAt: '2026-08-28',
    });

    const before = summarizeBatchPricing([older, newest]);
    const after = summarizeBatchPricing([
      older,
      { ...newest, status: 'DEPLETED' },
    ]);

    expect(after.lastPurchase?.date).toBe(before.lastPurchase?.date);
    expect(after.lastPurchase?.totalPrice).toEqual(
      before.lastPurchase?.totalPrice,
    );
  });

  it('goes by the day the stock was bought, not the day it was recorded', () => {
    // A receipt confirmed after a later shop is the older purchase.
    const summary = summarizeBatchPricing([
      batch({
        id: 'receipt',
        unitPrice: each(1.85),
        totalPrice: money(1.85),
        createdAt: '2026-10-19T09:00:00Z',
        purchasedOn: '2026-10-10T00:00:00Z',
      }),
      batch({
        id: 'shop',
        unitPrice: each(2),
        totalPrice: money(4),
        createdAt: '2026-10-15T18:30:00Z',
        purchasedOn: '2026-10-15T18:30:00Z',
      }),
    ]);

    expect(summary.lastPurchase).toMatchObject({
      date: '2026-10-15T18:30:00Z',
      totalPrice: money(4),
    });
  });

  it("dates the last purchase by its receipt's day", () => {
    const summary = summarizeBatchPricing([
      batch({
        id: 'b1',
        unitPrice: each(2.99),
        totalPrice: money(2.99),
        createdAt: '2026-10-19T09:00:00Z',
        purchasedOn: '2026-10-17T00:00:00Z',
      }),
    ]);

    expect(summary.lastPurchase?.date).toBe('2026-10-17T00:00:00Z');
  });
});
