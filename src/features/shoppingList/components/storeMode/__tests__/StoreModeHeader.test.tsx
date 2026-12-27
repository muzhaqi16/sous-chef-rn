import React from 'react';
import { fireEvent, screen } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  EdgeServer,
  renderOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { StoreDepartment } from '#graphql/generated/schemaTypes';
import { SearchStoresDocument } from '#operations/store/store.generated';
import { kitTestIDs } from '#components/testIDs';
import { shoppingListTestIDs } from '#features/shoppingList/testIDs';
import { StoreModeHeader } from '../StoreModeHeader';

type Props = React.ComponentProps<typeof StoreModeHeader>;

const props = (overrides: Partial<Props> = {}): Props => ({
  cartCount: 2,
  totalCount: 5,
  estimate: null,
  storeName: 'Costco',
  homeId: null,
  canChooseStore: true,
  onChooseStore: jest.fn(),
  routeNote: null,
  aisles: [
    { id: 'aisle:PRODUCE', department: StoreDepartment.Produce, count: 2 },
    { id: 'aisle:FROZEN', department: StoreDepartment.Frozen, count: 1 },
  ],
  lineCount: 3,
  tab: 'all',
  onTabChange: jest.fn(),
  ...overrides,
});

/** The header, for a person with prices on unless `pricesOn` says otherwise. */
const renderHeader = (
  overrides: Partial<Props> = {},
  { pricesOn = true, server = new EdgeServer() } = {},
) =>
  renderOnDevice(<StoreModeHeader {...props(overrides)} />, {
    seed: [anAccount({ id: 'user-1', pricesOn })],
    link: server.link,
  });

const aisleTab = (id: string) =>
  screen.getByTestId(
    kitTestIDs.filterTab(shoppingListTestIDs.aisleTabPrefix, id),
  );

describe('StoreModeHeader', () => {
  it('says how far the trip is and where it is', () => {
    renderHeader();

    expect(screen.getByText('2 of 5 items in the cart')).toBeTruthy();
    expect(screen.getByText('At Costco')).toBeTruthy();
  });

  it('asks for the store when the list names none, and picks it here', async () => {
    const server = new EdgeServer().answers(SearchStoresDocument, {
      storesConnection: {
        edges: [{ node: { id: 'store-1', name: 'Aldi', address: null } }],
        totalCount: 1,
      },
    });
    const onChooseStore = jest.fn();
    renderHeader({ storeName: null, onChooseStore }, { server });

    expect(screen.getByText('Choose the store you are at')).toBeTruthy();
    fireEvent.press(
      screen.getByTestId(shoppingListTestIDs.storeModeChooseStore),
    );
    fireEvent.changeText(
      screen.getByTestId(shoppingListTestIDs.storeModeStoreField),
      'Aldi',
    );
    await server.answered(SearchStoresDocument);
    fireEvent.press(screen.getByText('Aldi'));

    expect(onChooseStore).toHaveBeenCalledWith({ id: 'store-1', name: 'Aldi' });
  });

  it('asks no one for a store they cannot set', () => {
    renderHeader({ storeName: null, canChooseStore: false });

    expect(screen.queryByText('Choose the store you are at')).toBeNull();
    expect(
      screen.queryByTestId(shoppingListTestIDs.storeModeStoreField),
    ).toBeNull();
  });

  it('says what the rest costs, how much of it is priced and at whose prices', () => {
    const { rerender } = renderHeader({
      estimate: { price: '$12.00', priced: 3, lines: 3, pricedAt: null },
    });
    expect(screen.getByText('≈ $12.00 to go')).toBeTruthy();

    rerender(
      <StoreModeHeader
        {...props({
          estimate: { price: '$8.00', priced: 2, lines: 3, pricedAt: null },
        })}
      />,
    );
    expect(screen.getByText('≈ $8.00 for 2 of the 3 items to go')).toBeTruthy();

    rerender(
      <StoreModeHeader
        {...props({
          estimate: { price: '$12.00', priced: 3, lines: 3, pricedAt: 'ALDI' },
        })}
      />,
    );
    expect(screen.getByText('≈ $12.00 to go · ALDI prices')).toBeTruthy();
  });

  it('reads no cost with prices turned off', () => {
    renderHeader(
      { estimate: { price: '$12.00', priced: 3, lines: 3, pricedAt: null } },
      { pricesOn: false },
    );

    expect(screen.queryByText('≈ $12.00 to go')).toBeNull();
  });

  it('offers every aisle on the list, then the cart', () => {
    const onTabChange = jest.fn();
    renderHeader({ onTabChange });

    expect(aisleTab('all')).toBeTruthy();
    fireEvent.press(aisleTab(StoreDepartment.Frozen));
    fireEvent.press(aisleTab('cart'));

    expect(onTabChange.mock.calls).toEqual([
      [StoreDepartment.Frozen],
      ['cart'],
    ]);
  });
});
