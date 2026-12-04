import { act } from '@testing-library/react-native';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import {
  holdListsInReplica,
  landLists,
  ownShoppingList,
} from '#/test-utils/fixtures/shoppingListFixtures';
import { useStore } from '#store';
import { useListCurrency } from '../useListCurrency';

const listIn = (currency: string | null) => ({
  ...ownShoppingList('list-1', 'Weekly'),
  currency,
});

holdListsInReplica();

describe('useListCurrency', () => {
  beforeEach(() => {
    useStore.setState({ preferredCurrency: 'ALL' });
  });

  it("reads the list's own currency first", () => {
    landLists([listIn('EUR')]);

    const { result } = renderHookWithApollo(() => useListCurrency('list-1'), {
      operationMocks: [],
    });

    expect(result.current).toBe('EUR');
  });

  // The API records a cost on a list with no currency in the account's.
  it("falls back to the account's currency for a list with none", () => {
    landLists([listIn(null)]);

    const { result } = renderHookWithApollo(() => useListCurrency('list-1'), {
      operationMocks: [],
    });

    expect(result.current).toBe('ALL');
  });

  // The account's would name the wrong one: the server records the price in
  // the list's, which the device has not read yet (a scan at launch).
  it('names none until the feed lands the list', () => {
    const { result } = renderHookWithApollo(() => useListCurrency('list-1'), {
      operationMocks: [],
    });

    expect(result.current).toBeNull();
    act(() => {
      landLists([listIn('USD')]);
    });
    expect(result.current).toBe('USD');
  });

  it('names none without a list', () => {
    const { result } = renderHookWithApollo(() => useListCurrency(null), {
      operationMocks: [],
    });

    expect(result.current).toBeNull();
  });
});
