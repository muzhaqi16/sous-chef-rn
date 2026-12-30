import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  ALDI,
  ANSWERED_AT,
  GIANT_EAGLE,
  KROGER,
  storesCompared,
  theComparedReference,
  type ComparedStoreSeed,
} from '#/test-utils/builders/storeSavings';
import { inLanguage } from '#/test-utils/inLanguage';
import { StoreLineMatch } from '#graphql/generated/schemaTypes';
import { formatMonthDay } from '#utils/formatters/date';
import { ListSavingsDocument } from '../useListSavings.generated';
import { useListSavings } from '../useListSavings';

const usd = (amount: number) => ({ amount, currencyCode: 'USD' });

const milk = aListLine({ id: 'l-milk', name: 'Milk', version: 1 });
const bacon = aListLine({ id: 'l-bacon', name: 'Bacon', version: 1 });
const oil = aListLine({ id: 'l-oil', name: 'Olive oil', version: 1 });
const saffron = aListLine({ id: 'l-saffron', name: 'Saffron', version: 1 });

/** The list at Giant Eagle, compared at ALDI and Kroger. */
const threeStores: ComparedStoreSeed[] = [
  {
    store: GIANT_EAGLE,
    isListStore: true,
    prices: [
      { line: milk, price: usd(3.49) },
      { line: bacon, price: usd(7.49) },
      { line: oil, price: usd(9.99) },
    ],
  },
  {
    store: ALDI,
    total: usd(52),
    saving: { amount: 8, coveredLines: 7 },
    prices: [
      { line: milk, price: usd(2.99) },
      {
        line: bacon,
        match: StoreLineMatch.Similar,
        price: usd(5.99),
        product: {
          id: 'i-af',
          name: 'Appleton Farms Bacon',
          names: { es: 'Tocino Appleton Farms' },
          size: { weight: 12, unit: 'oz' },
        },
      },
      { line: oil, match: StoreLineMatch.Estimated, price: usd(8.49) },
    ],
  },
  {
    store: KROGER,
    total: usd(58.8),
    saving: { amount: 1.2, coveredLines: 9, isAboutTheSame: true },
    prices: [
      { line: milk },
      { line: saffron, match: StoreLineMatch.None, price: null },
    ],
  },
];

const comparing = (stores: readonly ComparedStoreSeed[]) =>
  new EdgeServer().answers(ListSavingsDocument, storesCompared(stores));

/** The list's savings on a device holding its lines, for someone reading imperial. */
const savingsOn = (server: EdgeServer, { pricesOn = true } = {}) =>
  renderHookOnDevice(() => useListSavings('list-1'), {
    seed: [
      anAccount({ id: 'u1', readsIn: 'IMPERIAL', pricesOn }),
      aShoppingList({ id: 'list-1', lines: [milk, bacon, oil, saffron] }),
      theComparedReference(threeStores),
    ],
    link: server.link,
    realLinks: true,
  }).result;

/** The list's savings, once `server` has answered the comparison. */
const answeredOn = async (server: EdgeServer) => {
  const result = savingsOn(server);
  await server.answered(ListSavingsDocument);
  return result;
};

const storeAt = (
  result: { current: ReturnType<typeof useListSavings> },
  key: string,
) => result.current.savings?.stores.find(s => s.option.key === key);

describe('useListSavings', () => {
  it('compares three stores, with the list’s store marked', async () => {
    const result = await answeredOn(comparing(threeStores));

    expect(
      result.current.savings?.stores.map(s => [s.option.key, s.isTarget]),
    ).toEqual([
      ['store:s-ge', true],
      ['store:s-aldi', false],
      ['store:s-kroger', false],
    ]);
  });

  it('sends no request with Budget & prices off', async () => {
    const server = comparing(threeStores);
    const result = savingsOn(server, { pricesOn: false });

    expect(result.current.loading).toBe(false);
    expect(server.requestsFor(ListSavingsDocument)).toEqual([]);
    expect(result.current.savings).toBeNull();
  });

  it('reads "milk" as Same, and Appleton Farms bacon as Similar at $5.99, 12 oz', async () => {
    const result = await answeredOn(comparing(threeStores));

    const [aldiMilk, aldiBacon] = storeAt(result, 'store:s-aldi')?.lines ?? [];
    expect(aldiMilk).toMatchObject({
      name: 'Milk',
      kind: 'same',
      price: '$2.99',
      product: null,
    });
    expect(aldiBacon).toMatchObject({
      kind: 'similar',
      price: '$5.99',
      product: 'Appleton Farms Bacon · 12 oz', // a size never splits
    });
    await inLanguage('es', () => {
      expect(storeAt(result, 'store:s-aldi')?.lines[1]).toMatchObject({
        product: 'Tocino Appleton Farms · 12 oz',
      });
    });
  });

  it('reads Estimated with its price, and No price with none', async () => {
    const result = await answeredOn(comparing(threeStores));

    expect(storeAt(result, 'store:s-aldi')?.lines[2]).toMatchObject({
      kind: 'estimated',
      price: '$8.49',
    });
    expect(storeAt(result, 'store:s-kroger')?.lines[1]).toMatchObject({
      kind: 'none',
      price: null,
    });
  });

  it('gives no total where 2 of 10 lines are priced', async () => {
    const result = await answeredOn(comparing([{ store: ALDI, total: null }]));

    expect(result.current.savings?.stores[0]).toMatchObject({
      total: null,
      saving: null,
    });
  });

  it('states the lines the saving covers, and an Estimated line moves no difference', async () => {
    const result = await answeredOn(comparing(threeStores));

    const aldi = storeAt(result, 'store:s-aldi');
    expect(aldi?.saving).toEqual({
      kind: 'save',
      amount: '$8',
      coveredLines: 7,
    });
    // Olive oil is Estimated at ALDI: left out of the saving, no difference.
    expect(aldi?.lines[2]).toMatchObject({
      atListStore: '$9.99',
      difference: null,
    });
    expect(aldi?.lines[0]).toMatchObject({
      atListStore: '$3.49',
      difference: { kind: 'cheaper', amount: '$0.50' },
    });
  });

  it('takes the server’s "About the same" for $1.20 on $60', async () => {
    const result = await answeredOn(comparing(threeStores));

    expect(storeAt(result, 'store:s-kroger')?.saving).toEqual({
      kind: 'aboutTheSame',
      coveredLines: 9,
    });
  });

  it('reads a price 11 days old as "Last seen"', async () => {
    const result = await answeredOn(
      comparing([
        {
          store: ALDI,
          prices: [{ line: milk, lastSeen: '2026-10-18T12:00:00.000Z' }],
        },
      ]),
    );

    expect(result.current.savings?.stores[0]?.lines[0]?.lastSeen).toBe(
      `Last seen ${formatMonthDay(new Date('2026-10-18T12:00:00.000Z'))}`,
    );
  });

  it('names a stand-in 4 mi away, and none for a chain beyond it', async () => {
    const result = await answeredOn(
      comparing([
        {
          store: ALDI,
          pricesFrom: {
            store: { id: 's-aldi-w', name: 'ALDI Wilkinsburg' },
            km: 6.4,
          },
        },
        {
          store: null,
          chain: { id: 'c-trader', name: "Trader Joe's" },
          total: null,
        },
      ]),
    );

    expect(result.current.savings?.stores.map(s => s.standIn)).toEqual([
      'Prices from ALDI Wilkinsburg, 4 mi away',
      null,
    ]);
  });

  it('keeps the last answer when asking again fails, with when it was given', async () => {
    const server = comparing(threeStores);
    const result = await answeredOn(server);

    server.fails(ListSavingsDocument, new Error('Network request failed'));
    act(() => {
      result.current.retry();
    });
    await server.answered(ListSavingsDocument, 2);

    expect(server.requestsFor(ListSavingsDocument)).toHaveLength(2);
    expect(result.current.failed).toBe(true);
    expect(result.current.savings?.answeredAt).toBe(ANSWERED_AT);
    expect(result.current.savings?.stores).toHaveLength(3);
  });

  it('has nothing to show when the first request fails', async () => {
    const result = await answeredOn(
      new EdgeServer().fails(
        ListSavingsDocument,
        new Error('Network request failed'),
      ),
    );

    expect(result.current.failed).toBe(true);
    expect(result.current).toMatchObject({ savings: null, loading: false });
  });
});
