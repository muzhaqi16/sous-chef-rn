import { act } from '@testing-library/react-native';
import { useState } from 'react';
import { anAccount } from '#/test-utils/builders/account';
import { theReference } from '#/test-utils/builders/reference';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import type { Seed } from '#/test-utils/builders/seed';
import {
  aShelfPricesAnswer,
  theShelfPriceUnits,
  SHELF_PRICE_SEEN,
  type ShelfPriceSeed,
  type SimilarPriceSeed,
} from '#/test-utils/builders/shelfPrice';
import { inLanguage } from '#/test-utils/inLanguage';
import { PriceBasis } from '#graphql/generated/schemaTypes';
import { translateIn } from '#i18n';
import { formatMonthDay } from '#utils/formatters/date';
import { formatCurrency } from '#utils/formatters/number';
import { StoreShelfPricesDocument } from '../useStoreShelfPrices.generated';
import {
  useStoreShelfPrices,
  type ShelfPriceTag,
} from '../useStoreShelfPrices';

const t = translateIn('catalog');

const usd = (amount: number) => formatCurrency(amount, 'USD', 2);

const ALDI = { id: 's-aldi', name: 'ALDI' };
const GIANT_EAGLE = { id: 's-ge', name: 'Giant Eagle' };
const KROGER = { id: 's-kroger', name: 'Kroger - Weirton' };

const at = (
  store: ShelfPriceSeed['store'],
  more: Omit<ShelfPriceSeed, 'store' | 'price'> & { price?: number } = {},
): ShelfPriceSeed => ({ store, price: 2.49, ...more });

const perKg = (price: number) => ({ basis: PriceBasis.PerKg, price });

/** Appleton Farms bacon, 12 oz, at $4.49: $13.20 a kilogram. */
const appletonAt = (
  store: SimilarPriceSeed['store'],
  more: Partial<SimilarPriceSeed> = {},
): SimilarPriceSeed => ({
  store,
  product: {
    id: 'item-appleton',
    name: 'Appleton Farms Bacon',
    names: { es: 'Tocino Appleton Farms' },
  },
  price: 4.49,
  size: { value: 12, unit: 'oz' },
  perBasis: { basis: PriceBasis.PerKg, price: 13.2 },
  ...more,
});

interface Visit {
  listId?: string | null;
  /** The currencies the device holds; unstated, none. */
  currencies?: { id: string; currencyCode: string; decimalPlaces: number }[];
  pricesOn?: boolean;
  /** The store whose row is tagged, `as` the list's own unless said. */
  listStore?: { id: string; name: string };
  tag?: ShelfPriceTag;
  similar?: SimilarPriceSeed[];
}

/** No store's row is tagged. */
const NO_STORE = { storeId: undefined, as: 'listStore' } as const;

const seedsOf = ({ pricesOn = true, currencies }: Visit): Seed[] => [
  anAccount({ id: 'user-1', pricesOn }),
  ...(currencies ? [theReference({ currencies })] : []),
];

/** The hook over `item-1`, answered with `prices`, once its answer lands. */
async function pricesFor(prices: ShelfPriceSeed[], visit: Visit = {}) {
  const server = new EdgeServer().answers(
    StoreShelfPricesDocument,
    aShelfPricesAnswer('item-1', prices, visit.similar),
  );
  const { result } = renderHookOnDevice(
    () =>
      useStoreShelfPrices('item-1', visit.listId ?? 'list-1', {
        storeId: visit.listStore?.id,
        as: visit.tag ?? 'listStore',
      }),
    {
      seed: [...seedsOf(visit), theShelfPriceUnits(prices, visit.similar)],
      link: server.link,
    },
  );
  await server.answered(StoreShelfPricesDocument);
  return { server, current: result.current };
}

const rowsFor = async (prices: ShelfPriceSeed[], visit?: Visit) =>
  (await pricesFor(prices, visit)).current.rows;

const onlyRow = async (price: ShelfPriceSeed, visit?: Visit) => {
  const [row] = await rowsFor([price], visit);
  if (!row) throw new Error('no row');
  return row;
};

describe('useStoreShelfPrices', () => {
  it('asks for the item, and keeps the server order', async () => {
    const { server, current } = await pricesFor([
      at(ALDI, { price: 1.99 }),
      at(GIANT_EAGLE),
      at(KROGER, { price: 2.79 }),
    ]);

    expect(server.requestsFor(StoreShelfPricesDocument)).toEqual([
      { itemId: 'item-1' },
    ]);
    expect(current.rows.map(row => row.storeName)).toEqual([
      'ALDI',
      'Giant Eagle',
      'Kroger - Weirton',
    ]);
  });

  it('asks once: a later reader of the item reads the first answer', async () => {
    const server = new EdgeServer().answers(
      StoreShelfPricesDocument,
      aShelfPricesAnswer('item-1', [at(KROGER)]),
    );
    const { result } = renderHookOnDevice(
      () => {
        const [opened, open] = useState(false);
        return {
          first: useStoreShelfPrices('item-1', 'list-1', NO_STORE),
          later: useStoreShelfPrices(
            opened ? 'item-1' : undefined,
            'list-1',
            NO_STORE,
          ),
          open: () => {
            open(true);
          },
        };
      },
      { seed: seedsOf({}), link: server.link },
    );
    await server.answered(StoreShelfPricesDocument);

    act(() => {
      result.current.open();
    });

    expect(result.current.later.rows.map(row => row.storeName)).toEqual([
      'Kroger - Weirton',
    ]);
    expect(server.requestsFor(StoreShelfPricesDocument)).toHaveLength(1);
  });

  it('reads a lone price at its usual plainly: no sale, usual, low or cheapest', async () => {
    const row = await onlyRow(at(KROGER));

    expect(row).toMatchObject({
      price: t('labels.pricePer.unit', { price: usd(2.49), unit: 'lb' }),
      perBasis: null,
      wasPrice: null,
      usual: null,
      lowest: null,
      lastSeen: null,
      aisle: null,
      isCheapest: false,
      tag: null,
    });
  });

  describe('the price', () => {
    it('reads per the unit it is sold in, with its price per kg', async () => {
      const row = await onlyRow(
        at(KROGER, {
          price: 1.29,
          perBasis: { basis: PriceBasis.PerKg, price: 2.8439631822 },
        }),
      );

      expect(row.price).toBe(
        t('labels.pricePer.unit', { price: usd(1.29), unit: 'lb' }),
      );
      expect(row.perBasis).toBe(t('labels.pricePer.kg', { price: usd(2.84) }));
    });

    it('reads "each" for a piece, once', async () => {
      const row = await onlyRow(
        at(KROGER, {
          price: 0.89,
          per: 'pc',
          perBasis: { basis: PriceBasis.Each, price: 0.89 },
        }),
      );

      expect(row.price).toBe(t('labels.pricePer.each', { price: usd(0.89) }));
      expect(row.perBasis).toBeNull();
    });

    it('reads in its own currency and decimal places', async () => {
      const row = await onlyRow(
        at(KROGER, { price: 298, currency: 'JPY', per: 'pc' }),
        {
          currencies: [
            { id: 'cur-jpy', currencyCode: 'JPY', decimalPlaces: 0 },
          ],
        },
      );

      expect(row.price).toContain('¥298');
      expect(row.price).not.toContain('298.00');
    });
  });

  it('shows the regular price a sale replaces', async () => {
    const row = await onlyRow(at(KROGER, { price: 2.49, was: 2.99 }));

    expect(row.wasPrice).toBe(t('storeShelfPrices.was', { price: usd(2.99) }));
  });

  describe('the usual and the low', () => {
    it('names the usual and a 90-day low under it', async () => {
      const row = await onlyRow(
        at(KROGER, { price: 1.99, usual: 2.39, lowest: 1.99 }),
      );

      expect(row.usual).toBe(
        t('storeShelfPrices.usually', { price: usd(2.39) }),
      );
      expect(row.lowest).toBe(t('storeShelfPrices.lowestIn', { count: 90 }));
    });

    it('names the span of a short history', async () => {
      const row = await onlyRow(
        at(KROGER, { price: 1.29, usual: 1.49, lowest: 1.29, days: 11 }),
      );

      expect(row.usual).toBe(
        t('storeShelfPrices.usuallyOver', { price: usd(1.49), count: 11 }),
      );
      expect(row.lowest).toBe(t('storeShelfPrices.lowestIn', { count: 11 }));
    });
  });

  it('says when a stale price was last seen, and never calls it a low or the cheapest', async () => {
    const [stale, other] = await rowsFor([
      at(KROGER, { current: false, price: 1.99, usual: 2.39, lowest: 1.99 }),
      at(ALDI, { current: false }),
    ]);

    expect(stale?.lastSeen).toBe(
      t('storeShelfPrices.lastSeen', {
        date: formatMonthDay(new Date(SHELF_PRICE_SEEN)),
      }),
    );
    expect(stale?.lowest).toBeNull();
    expect([stale?.isCheapest, other?.isCheapest]).toEqual([false, false]);
  });

  it.each([
    { compared: 'can be compared', perBasis: perKg(4.39), cheapest: true },
    { compared: 'cannot be compared', perBasis: undefined, cheapest: false },
  ])(
    'with another ranked, marks the first current price the cheapest where it $compared: $cheapest',
    async ({ perBasis, cheapest }) => {
      const rows = await rowsFor([
        at(ALDI, { price: 1.99, perBasis }),
        at(KROGER, { price: 2.79 }),
      ]);

      expect(rows.map(row => row.isCheapest)).toEqual([cheapest, false]);
    },
  );

  it('tags the store named as what it is, the cheapest still first', async () => {
    const prices = [
      at(ALDI, { price: 1.99, perBasis: perKg(4.39) }),
      at(GIANT_EAGLE),
    ];
    const rows = await rowsFor(prices, { listStore: GIANT_EAGLE });

    expect(rows.map(row => [row.tag, row.isCheapest])).toEqual([
      [null, true],
      ['listStore', false],
    ]);

    const shopped = await rowsFor(prices, {
      listStore: GIANT_EAGLE,
      tag: 'shoppedStore',
    });
    expect(shopped.map(row => row.tag)).toEqual([null, 'shoppedStore']);
  });

  it('shows the aisle as the store words it, and none for a blank one', async () => {
    const rows = await rowsFor([
      at(ALDI, { aisle: 'Aisle 12' }),
      at(KROGER, { aisle: '  ' }),
    ]);

    expect(rows.map(row => row.aisle)).toEqual(['Aisle 12', null]);
  });

  it.each<[string, Visit & { buildFlags?: { storeShelfPrices: boolean } }]>([
    ['with Budget & prices off', { pricesOn: false }],
    ["with the build's flag off", { buildFlags: { storeShelfPrices: false } }],
    ['outside a list', { listId: null }],
  ])('asks nothing and shows nothing %s', async (_, visit) => {
    const server = new EdgeServer().answers(
      StoreShelfPricesDocument,
      aShelfPricesAnswer('item-1', [at(KROGER)], [appletonAt(ALDI)]),
    );
    const { result } = renderHookOnDevice(
      () =>
        useStoreShelfPrices(
          'item-1',
          visit.listId === undefined ? 'list-1' : visit.listId,
          NO_STORE,
        ),
      {
        seed: seedsOf(visit),
        link: server.link,
        buildFlags: visit.buildFlags,
      },
    );
    // Rendering settles before any request could be sent.
    await act(async () => undefined);

    expect(result.current.rows).toEqual([]);
    expect(result.current.similarRows).toEqual([]);
    expect(server.requestsFor(StoreShelfPricesDocument)).toEqual([]);
  });

  it('shows no rows when the request fails', async () => {
    const server = new EdgeServer().fails(
      StoreShelfPricesDocument,
      new Error('Network request failed'),
    );
    const { result } = renderHookOnDevice(
      () => useStoreShelfPrices('item-1', 'list-1', NO_STORE),
      { seed: seedsOf({}), link: server.link },
    );
    await server.answered(StoreShelfPricesDocument);

    expect(server.failed).toHaveLength(1);
    expect(result.current.rows).toEqual([]);
  });

  // Oscar Mayer bacon 16 oz at Giant Eagle ($15.41/kg) and Kroger ($16.51/kg).
  describe('similar products', () => {
    const oscarMayer = [
      at(GIANT_EAGLE, {
        price: 6.99,
        perBasis: { basis: PriceBasis.PerKg, price: 15.41 },
      }),
      at(KROGER, {
        price: 7.49,
        perBasis: { basis: PriceBasis.PerKg, price: 16.51 },
      }),
    ];
    const similarFor = async (similar: SimilarPriceSeed[]) =>
      (await pricesFor(oscarMayer, { similar })).current.similarRows;

    it('follow the item’s own stores, naming the product, its size and its price per kg', async () => {
      const { current } = await pricesFor(oscarMayer, {
        similar: [appletonAt(ALDI)],
      });

      expect(current.rows.map(row => row.storeName)).toEqual([
        'Giant Eagle',
        'Kroger - Weirton',
      ]);
      expect(current.similarRows).toEqual([
        {
          storeId: 's-aldi',
          storeName: 'ALDI',
          product: 'Appleton Farms Bacon · 12 oz', // a size never splits
          price: t('labels.pricePer.unit', { price: usd(4.49), unit: 'pc' }),
          perBasis: t('labels.pricePer.kg', { price: usd(13.2) }),
          mightBeCheaper: true,
        },
      ]);
      await inLanguage('es', async () => {
        expect(await similarFor([appletonAt(ALDI)])).toMatchObject([
          { product: 'Tocino Appleton Farms · 12 oz' },
        ]);
      });
    });

    it('leave out a product dearer per kg than the item at the same store', async () => {
      expect(
        await similarFor([
          appletonAt(GIANT_EAGLE, {
            perBasis: { basis: PriceBasis.PerKg, price: 18 },
          }),
        ]),
      ).toEqual([]);
    });

    it('never read "might be cheaper" against another basis, and word a piece at its own price once', async () => {
      const [similar] = await similarFor([
        appletonAt(ALDI, {
          perBasis: { basis: PriceBasis.Each, price: 4.49 },
        }),
      ]);

      expect(similar).toMatchObject({
        price: t('labels.pricePer.each', { price: usd(4.49) }),
        perBasis: null,
        mightBeCheaper: false,
      });
    });
  });
});
