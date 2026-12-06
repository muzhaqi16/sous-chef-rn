import { act } from '@testing-library/react-native';
import { renderHookOnDevice } from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { useStore } from '#store';
import { useListCurrency } from '../useListCurrency';

beforeEach(() => {
  useStore.setState({ preferredCurrency: 'ALL' });
});

describe('useListCurrency', () => {
  // The API records a cost on a list with no currency in the account's.
  it.each([
    ["the list's own", 'EUR', 'EUR'],
    ["the account's, for a list with none", null, 'ALL'],
  ])('names %s', (_case, currency, named) => {
    const { result } = renderHookOnDevice(() => useListCurrency('list-1'), {
      seed: [aShoppingList({ id: 'list-1', currency })],
    });

    expect(result.current).toBe(named);
  });

  // The account's would name the wrong one: the server records the price in
  // the list's, which the device has not read yet (a scan at launch).
  it('names none until the device holds the list', () => {
    const { result } = renderHookOnDevice(() => useListCurrency('list-1'));

    expect(result.current).toBeNull();
    act(() => {
      seedDevice(aShoppingList({ id: 'list-1', currency: 'USD' }));
    });
    expect(result.current).toBe('USD');
  });
});
