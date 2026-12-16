import React from 'react';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
  standIn,
  standInText,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  ALDI,
  GIANT_EAGLE,
  KROGER,
  storesCompared,
  type ComparedStoreSeed,
} from '#/test-utils/builders/storeSavings';
import { drainTimers } from '#/test-utils/drainTimers';
import { useStore } from '#store';
import { ListSavingsDocument } from '#features/shoppingList/hooks/useListSavings.generated';
import { ListSavingsSection } from '../ListSavingsSection';
import { t } from '#i18n';

const usd = (amount: number) => ({ amount, currencyCode: 'USD' });

const STORES: ComparedStoreSeed[] = [
  { store: GIANT_EAGLE, isListStore: true },
  {
    store: ALDI,
    total: usd(52),
    saving: { amount: 8, coveredLines: 7 },
    pricesFrom: {
      store: { id: 's-aldi-w', name: 'ALDI Wilkinsburg' },
      km: 6.4,
    },
  },
  {
    store: KROGER,
    total: usd(58.8),
    saving: { amount: 1.2, coveredLines: 9, isAboutTheSame: true },
  },
  { store: { id: 's-iga', name: 'IGA' }, total: null },
];

const comparing = (stores: readonly ComparedStoreSeed[] = STORES) =>
  new EdgeServer().answers(ListSavingsDocument, storesCompared(stores));

/** The section for list-1, for someone reading imperial; each `remount` opens it again. */
const renderSection = (server: EdgeServer, { pricesOn = true } = {}) => {
  const view = renderOnDevice(
    <ListSavingsSection key="0" listId="list-1" homeId="home-1" />,
    {
      seed: [
        anAccount({ id: 'u1', readsIn: 'IMPERIAL', pricesOn }),
        aShoppingList({ id: 'list-1' }),
      ],
      link: server.link,
      screens: { StoreSavingsItems: standIn, UsualStores: standIn },
    },
  );
  return {
    remount: () =>
      view.rerender(
        <ListSavingsSection key="1" listId="list-1" homeId="home-1" />,
      ),
  };
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});

afterEach(() => {
  jest.useRealTimers();
  useStore.setState({ isOnline: true, apiReachable: true });
});

describe('ListSavingsSection', () => {
  it("shows each store's total and saving, with the list's store marked", async () => {
    renderSection(comparing());

    await drainTimers();
    expect(screen.getByText('Save about $8 on 7 items')).toBeTruthy();
    expect(screen.getByText("Your list's store")).toBeTruthy();
    expect(screen.getByText('About the same on 9 items')).toBeTruthy();
    expect(screen.getByText('$52.00')).toBeTruthy();
    expect(screen.getByText('Not enough prices yet')).toBeTruthy();
  });

  it('names where a store’s prices come from', async () => {
    renderSection(comparing());

    await drainTimers();
    expect(
      screen.getByText('Prices from ALDI Wilkinsburg, 4 mi away'),
    ).toBeTruthy();
  });

  it('shows the last answer when asking again fails, and when it was given', async () => {
    const server = comparing();
    const view = renderSection(server);
    await drainTimers();

    server.fails(ListSavingsDocument, new Error('Network request failed'));
    view.remount();
    await drainTimers();

    expect(server.requestsFor(ListSavingsDocument)).toHaveLength(2);
    expect(screen.getByText(/^Prices as of /)).toBeTruthy();
    expect(screen.getByText('Save about $8 on 7 items')).toBeTruthy();
  });

  it('says how old the prices are once the API is out of reach', async () => {
    renderSection(comparing());
    await drainTimers();

    act(() => {
      useStore.setState({ isOnline: false, apiReachable: null });
    });

    expect(screen.getByText(/^Prices as of /)).toBeTruthy();
    expect(screen.getByText('Save about $8 on 7 items')).toBeTruthy();
  });

  it('says the comparison could not be read, and offers to try again', async () => {
    renderSection(
      new EdgeServer().fails(
        ListSavingsDocument,
        new Error('Network request failed'),
      ),
    );

    await drainTimers();
    expect(screen.getByText(t('dataState.errorTitle'))).toBeTruthy();
    expect(screen.getByText(t('labels.tryAgain'))).toBeTruthy();
  });

  it('asks for stores when the household has none to compare', async () => {
    renderSection(comparing([]));

    await drainTimers();
    expect(
      screen.getByText('No stores to compare yet. Add the stores you shop at.'),
    ).toBeTruthy();
  });

  it('is left out with Budget & prices off, asking nothing', async () => {
    const server = comparing();
    renderSection(server, { pricesOn: false });

    await drainTimers();
    expect(screen.queryByText('Could you save?')).toBeNull();
    expect(
      screen.queryByText('Comparing stores needs a connection'),
    ).toBeNull();
    expect(server.requestsFor(ListSavingsDocument)).toEqual([]);
  });

  it.each([
    [
      "a store's items",
      'ALDI Banksville',
      standInText('StoreSavingsItems', {
        listId: 'list-1',
        storeKey: 'store:s-aldi',
      }),
    ],
    [
      "the household's stores",
      'Your stores',
      standInText('UsualStores', { homeId: 'home-1' }),
    ],
  ])('opens %s', async (_what, press, opened) => {
    renderSection(comparing());

    await drainTimers();
    fireEvent.press(screen.getByText(press));

    expect(screen.getByText(opened)).toBeVisible();
  });
});
