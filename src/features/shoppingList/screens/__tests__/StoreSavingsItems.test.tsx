import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  ALDI,
  GIANT_EAGLE,
  storesCompared,
} from '#/test-utils/builders/storeSavings';
import { StoreLineMatch } from '#graphql/generated/schemaTypes';
import { useAppNavigation } from '#hooks/navigation/useAppNavigation';
import { formatMonthDay } from '#utils/formatters/date';
import { ListSavingsDocument } from '#features/shoppingList/hooks/useListSavings.generated';
import { ListSavingsSection } from '#features/shoppingList/components/listBudget/ListSavingsSection';
import { StoreSavingsItems } from '../StoreSavingsItems';

jest.mock('#hooks/navigation/useAppNavigation');
jest.mock('#hooks/performance/useScreenTransition');

const usd = (amount: number) => ({ amount, currencyCode: 'USD' });

const milk = aListLine({ id: 'l-milk', name: 'Milk', version: 1 });
const bacon = aListLine({ id: 'l-bacon', name: 'Bacon', version: 1 });
const oil = aListLine({ id: 'l-oil', name: 'Olive oil', version: 1 });
const saffron = aListLine({ id: 'l-saffron', name: 'Saffron', version: 1 });
const SEEN = '2026-10-18T12:00:00.000Z';

/** ALDI against Giant Eagle, the list's store. */
const comparing = () =>
  new EdgeServer().answers(
    ListSavingsDocument,
    storesCompared([
      {
        store: GIANT_EAGLE,
        isListStore: true,
        prices: [
          { line: milk, price: usd(3.49) },
          { line: bacon, price: usd(7.49) },
          { line: oil, price: usd(9.99) },
          { line: saffron, price: usd(12.99) },
        ],
      },
      {
        store: ALDI,
        total: usd(52),
        saving: { amount: 8, coveredLines: 7 },
        pricesFrom: {
          store: { id: 's-aldi-w', name: 'ALDI Wilkinsburg' },
          km: 6.4,
        },
        prices: [
          { line: milk, price: usd(2.99) },
          {
            line: bacon,
            match: StoreLineMatch.Similar,
            price: usd(5.99),
            product: {
              id: 'i-af',
              name: 'Appleton Farms Bacon',
              size: { weight: 12, unit: 'oz' },
            },
          },
          {
            line: oil,
            match: StoreLineMatch.Estimated,
            price: usd(8.49),
            lastSeen: SEEN,
          },
          { line: saffron, match: StoreLineMatch.None, price: null },
        ],
      },
    ]),
  );

const route = {
  key: 'StoreSavingsItems',
  name: 'StoreSavingsItems' as const,
  params: { listId: 'list-1', storeKey: 'store:s-aldi' },
};

/** `ui` on a device holding list-1's lines, for someone reading imperial. */
const renderAt = (server: EdgeServer, ui: React.ReactElement) =>
  renderOnDevice(ui, {
    seed: [
      anAccount({ id: 'u1', readsIn: 'IMPERIAL', pricesOn: true }),
      aShoppingList({ id: 'list-1', lines: [milk, bacon, oil, saffron] }),
    ],
    link: server.link,
  });

/** The screen on ALDI, once the comparison it reads has answered. */
const openScreen = async () => {
  const server = comparing();
  renderAt(server, <StoreSavingsItems route={route} />);
  await server.answered(ListSavingsDocument);
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('StoreSavingsItems', () => {
  it("prices ALDI's lines against Giant Eagle's, each as the server judged it", async () => {
    await openScreen();

    expect(screen.getByText('ALDI Banksville')).toBeTruthy();
    expect(
      screen.getByText('Prices from ALDI Wilkinsburg, 4 mi away'),
    ).toBeTruthy();
    // Same: the price, the list store's, and the gap.
    expect(screen.getByText('$2.99')).toBeTruthy();
    expect(
      screen.getByText("$3.49 at your list's store · $0.50 cheaper"),
    ).toBeTruthy();
    // Similar: the badge and the product priced.
    expect(screen.getByText('Similar')).toBeTruthy();
    expect(screen.getByText('Appleton Farms Bacon · 12 oz')).toBeTruthy();
    expect(
      screen.getByText("$7.49 at your list's store · $1.50 cheaper"),
    ).toBeTruthy();
    // Estimated and stale: why it's estimated, no gap, and when it was seen.
    expect(screen.getByText('Estimated')).toBeTruthy();
    expect(screen.getByText("A typical price, not this store's")).toBeTruthy();
    expect(screen.getByText("$9.99 at your list's store")).toBeTruthy();
    expect(
      screen.getByText(`Last seen ${formatMonthDay(new Date(SEEN))}`),
    ).toBeTruthy();
    // None: no amount.
    expect(screen.getByText('No price')).toBeTruthy();
  });

  it('opens on the answer the section was given, asking nothing more', async () => {
    const server = comparing();
    const view = renderAt(
      server,
      <ListSavingsSection listId="list-1" homeId="home-1" />,
    );
    await server.answered(ListSavingsDocument);

    view.rerender(<StoreSavingsItems route={route} />);

    expect(screen.getByText('Milk')).toBeTruthy();
    expect(server.requestsFor(ListSavingsDocument)).toHaveLength(1);
  });

  it("opens a line's detail", async () => {
    await openScreen();

    fireEvent.press(screen.getByText('Milk'));
    expect(useAppNavigation().toShoppingListItemDetail).toHaveBeenCalledWith({
      listId: 'list-1',
      itemId: 'l-milk',
    });
  });
});
