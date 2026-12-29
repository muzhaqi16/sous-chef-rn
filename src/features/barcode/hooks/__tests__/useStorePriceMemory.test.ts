import { act } from '@testing-library/react-native';
import { aHome } from '#/test-utils/builders/home';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { theReference } from '#/test-utils/builders/reference';
import { PriceBasis, UnitType } from '#graphql/generated/schemaTypes';
import { startTrip } from '#features/shoppingList/store/tripStore';
import { translateIn } from '#i18n';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { formatCurrency } from '#utils/formatters/number';
import { formatMonthDay } from '#utils/formatters/date';
import {
  HouseholdUsualUnitPriceDocument,
  StorePriceMemoryDocument,
} from '../useStorePriceMemory.generated';
import { useStorePriceMemory } from '../useStorePriceMemory';

const t = translateIn('barcode');

const usd = (amount: number) => formatCurrency(amount, 'USD', 2);
const PAID_AT = '2026-10-02T15:00:00.000Z';

const JAR = { id: 'u-jar', symbol: 'jar' };
const LB = { id: 'u-lb', symbol: 'lb' };
/** The units a price per kg, L or piece is stated in: its basis is their type. */
const KG = { id: 'u-kg', symbol: 'kg', type: UnitType.Weight };
const LITRE = { id: 'u-l', symbol: 'L', type: UnitType.Volume };
const PIECE = { id: 'u-pc', symbol: 'pc', type: UnitType.Count };
const BASIS_UNIT = {
  [PriceBasis.PerKg]: KG,
  [PriceBasis.PerL]: LITRE,
  [PriceBasis.Each]: PIECE,
} satisfies Record<PriceBasis, { id: string }>;

/** `amount` US dollars for one of `unit`, as the API states a price. */
const dollars = (amount: number, unit: { id: string } = JAR) => ({
  money: { amount: String(amount), currencyCode: 'USD' },
  per: { value: 1, unitId: unit.id, unit: { id: unit.id } },
});

/** What the household typically pays per kg at a store or across a chain. */
const typicalAt = (
  scope: 'STORE' | 'CHAIN',
  id: string,
  medianPrice: number,
  enough: boolean,
) => ({
  priceScope: scope,
  medianPrice: dollars(medianPrice, KG),
  hasMinimumSample: enough,
  store: scope === 'STORE' ? { id } : null,
  chain: scope === 'CHAIN' ? { id } : null,
});
type Typical = ReturnType<typeof typicalAt>;

const atStore = (storeId: string, medianPrice: number, enough = true) =>
  typicalAt('STORE', storeId, medianPrice, enough);
const atChain = (chainId: string, medianPrice: number, enough = true) =>
  typicalAt('CHAIN', chainId, medianPrice, enough);

interface Memory {
  lastPaid?: {
    unitPrice: number;
    normalizedPrice: number | null;
    basis: PriceBasis | null;
    store: { id: string; name: string } | null;
    isOnSale?: boolean;
  };
  usual?: {
    medianPrice: number;
    /** Per one jar, the unit the usual comes in; null off its basis. */
    unitPrice?: number | null;
  };
  rows?: Typical[];
}

/** A server that remembers what the household paid for the peanut butter. */
const remembering = ({ lastPaid, usual, rows = [] }: Memory) =>
  new EdgeServer().answers(StorePriceMemoryDocument, {
    item: {
      id: 'pb',
      usualUnit: { id: JAR.id },
      householdPriceSummary: {
        lastPaid: lastPaid
          ? {
              purchasedAt: PAID_AT,
              isOnSale: lastPaid.isOnSale ?? false,
              unitPrice: dollars(lastPaid.unitPrice),
              normalizedPrice:
                lastPaid.normalizedPrice === null || lastPaid.basis === null
                  ? null
                  : dollars(
                      lastPaid.normalizedPrice,
                      BASIS_UNIT[lastPaid.basis],
                    ),
              store: lastPaid.store,
            }
          : null,
        usual: usual
          ? {
              medianPrice: dollars(usual.medianPrice, KG),
              unitPrice:
                usual.unitPrice == null ? null : dollars(usual.unitPrice),
            }
          : null,
      },
      priceComparison: { rows },
    },
  });

interface Shelf {
  listId?: string;
  unit?: { id: string; symbol: string };
  recordsIn?: string | null;
}

/** The peanut butter's price lines, on the list shopped at store-1 of chain-1. */
const atTheShelf = async (
  server: EdgeServer,
  { listId = 'list-1', unit = JAR, recordsIn = 'USD' }: Shelf = {},
) => {
  const rendered = renderHookOnDevice(
    () => useStorePriceMemory('pb', listId, unit, recordsIn),
    {
      link: server.link,
      seed: [
        aHome({ id: 'home-1' }),
        theReference({
          units: [JAR, LB, KG, LITRE, PIECE],
          currencies: [
            { id: 'cur-usd', currencyCode: 'USD', decimalPlaces: 2 },
          ],
        }),
        aShoppingList({
          id: 'list-1',
          store: {
            id: 'store-1',
            name: 'Giant Eagle Shadyside',
            chain: { id: 'chain-1', name: 'Giant Eagle' },
          },
        }),
      ],
    },
  );
  await server.answered(StorePriceMemoryDocument);
  return rendered;
};

beforeEach(() => {
  resetSessionScopedStores();
});

describe('what the household paid, at the shelf', () => {
  it('shows nothing for a product never bought, with thin data here', async () => {
    const server = remembering({ rows: [atStore('store-1', 12, false)] });
    const { result } = await atTheShelf(server);

    expect(server.requestsFor(StorePriceMemoryDocument)).toEqual([
      { itemId: 'pb', homeId: 'home-1' },
    ]);
    expect(result.current).toMatchObject({
      lastPaid: null,
      usual: null,
      typical: null,
    });
  });

  it('shows one purchase per kg, with no usual below the minimum', async () => {
    const { result } = await atTheShelf(
      remembering({
        lastPaid: {
          unitPrice: 6.49,
          normalizedPrice: 14.3,
          basis: 'PER_KG',
          store: { id: 'store-1', name: 'Giant Eagle' },
          isOnSale: true,
        },
      }),
    );

    expect(result.current.lastPaid).toEqual({
      price: t('labels.pricePer.kg', { price: usd(14.3) }),
      storeName: 'Giant Eagle',
      paidOn: formatMonthDay(new Date(PAID_AT)),
      isOnSale: true,
    });
    expect(result.current.usual).toBeNull();
  });

  it('reads every line on the usual basis, and a last price off it per its own unit', async () => {
    const { result } = await atTheShelf(
      remembering({
        lastPaid: {
          unitPrice: 3.49,
          normalizedPrice: 3.49,
          basis: 'EACH',
          store: null,
        },
        usual: { medianPrice: 7.69 },
      }),
    );

    expect(result.current.usual).toBe(
      t('labels.pricePer.kg', { price: usd(7.69) }),
    );
    expect(result.current.lastPaid).toMatchObject({
      price: t('labels.pricePer.unit', { price: usd(3.49), unit: 'jar' }),
      storeName: null,
    });
  });

  it.each<[string, Typical[], number | null, string | null]>([
    [
      "of this store on enough data, over its chain's",
      [atStore('store-2', 6), atChain('chain-1', 8.1), atStore('store-1', 9.5)],
      9.5,
      null,
    ],
    [
      'of its chain, named, while this store has too little',
      [atStore('store-1', 9.5, false), atChain('chain-1', 8.1)],
      8.1,
      'Giant Eagle',
    ],
    [
      'never on too little',
      [atStore('store-1', 9.5, false), atChain('chain-1', 8.1, false)],
      null,
      null,
    ],
    ['never of another chain', [atChain('chain-2', 7)], null, null],
  ])('shows the typical price %s', async (_name, rows, typical, chainName) => {
    const { result } = await atTheShelf(remembering({ rows }));

    expect(result.current.typical).toEqual(
      typical === null
        ? null
        : {
            price: t('labels.pricePer.kg', { price: usd(typical) }),
            chainName,
          },
    );
  });

  it('shows the typical price where the trip is, not at the store the list is kept for', async () => {
    startTrip('list-1', { id: 'store-2', name: 'ALDI Banksville' });
    const { result } = await atTheShelf(
      remembering({ rows: [atStore('store-1', 9.5), atStore('store-2', 6)] }),
    );

    expect(result.current.typical?.price).toBe(
      t('labels.pricePer.kg', { price: usd(6) }),
    );
  });

  // The card stays open while Budget & prices is switched off: store mode
  // then shows no money, though the device still holds the comparison.
  it('drops the typical price once prices are switched off', async () => {
    let listId: string | undefined = 'list-1';
    const server = remembering({ rows: [atStore('store-1', 9.5)] });
    const { result, rerender } = renderHookOnDevice(
      () => useStorePriceMemory('pb', listId, JAR, 'USD'),
      {
        link: server.link,
        seed: [
          aHome({ id: 'home-1' }),
          aShoppingList({ id: 'list-1', store: { id: 'store-1', name: 'GE' } }),
        ],
      },
    );
    await server.answered(StorePriceMemoryDocument);
    expect(result.current.typical).not.toBeNull();

    listId = undefined;
    rerender(undefined);

    expect(result.current.typical).toBeNull();
  });

  it('reads nothing outside store mode', async () => {
    const server = remembering({ rows: [atStore('store-1', 9.5)] });
    const { result } = renderHookOnDevice(
      () => useStorePriceMemory('pb', undefined, JAR, 'USD'),
      { link: server.link, seed: [aHome({ id: 'home-1' })] },
    );
    await act(async () => undefined);

    expect(server.received).toEqual([]);
    expect(result.current.typical).toBeNull();
  });
});

describe('a shelf price against the usual', () => {
  it.each([
    { usually: 3.49, above: [4.29, 0.8], alike: 3.491, below: [3.48, 0.01] },
    // A price per gram shows more figures than its currency's coins.
    {
      usually: 0.0042,
      above: [0.0051, 0.0009],
      alike: 0.00421,
      below: [0.004, 0.0002],
    },
  ] as const)(
    'says how a price compares with the usual $usually, as each is shown',
    async ({ usually, above, alike, below }) => {
      const server = remembering({
        usual: { medianPrice: 7.69, unitPrice: usually },
      });
      const { result } = await atTheShelf(server);

      // The jar is the unit the usual comes in: nothing more is asked.
      expect(server.requestsFor(HouseholdUsualUnitPriceDocument)).toEqual([]);
      const usual = t('labels.pricePer.unit', {
        price: usd(usually),
        unit: 'jar',
      });
      expect(result.current.compareToUsual(above[0])).toBe(
        t('barcode.price.aboveUsual', { difference: usd(above[1]), usual }),
      );
      expect(result.current.compareToUsual(alike)).toBe(
        t('barcode.price.sameAsUsual', { usual }),
      );
      expect(result.current.compareToUsual(below[0])).toBe(
        t('barcode.price.belowUsual', { difference: usd(below[1]), usual }),
      );
    },
  );

  // A list line counting in pounds: the usual per pound is asked on its own.
  it("asks the usual per one of a list line's own unit", async () => {
    const server = remembering({
      usual: { medianPrice: 13.2, unitPrice: 3.49 },
    }).answers(HouseholdUsualUnitPriceDocument, {
      item: {
        id: 'pb',
        householdPriceSummary: { usual: { unitPrice: dollars(5.99, LB) } },
      },
    });
    const { result } = await atTheShelf(server, {
      unit: { id: 'u-lb', symbol: 'lb' },
    });
    await server.answered(HouseholdUsualUnitPriceDocument);

    expect(server.requestsFor(HouseholdUsualUnitPriceDocument)).toEqual([
      { itemId: 'pb', homeId: 'home-1', unit: { id: 'u-lb' } },
    ]);
    expect(result.current.compareToUsual(5.99)).toBe(
      t('barcode.price.sameAsUsual', {
        usual: t('labels.pricePer.unit', { price: usd(5.99), unit: 'lb' }),
      }),
    );
    // The pound's price joins the summary the first answer stored.
    expect(result.current.usual).toBe(
      t('labels.pricePer.kg', { price: usd(13.2) }),
    );
  });

  // The typed price is in the list's currency, the usual in the household's:
  // compared as bare numbers they would read "€0.50 below $2.50".
  it.each<[string, Memory, string | null]>([
    [
      'in another currency',
      { usual: { medianPrice: 7.69, unitPrice: 2.5 } },
      'EUR',
    ],
    [
      'while the list’s currency is unknown',
      { usual: { medianPrice: 7.69, unitPrice: 2.5 } },
      null,
    ],
    [
      'when the usual cannot be put on the unit',
      { usual: { medianPrice: 7.69, unitPrice: null } },
      'USD',
    ],
    ['when there is no usual', {}, 'USD'],
  ])('compares nothing %s', async (_name, memory, recordsIn) => {
    const { result } = await atTheShelf(remembering(memory), { recordsIn });

    expect(result.current.compareToUsual(2)).toBeNull();
  });
});
