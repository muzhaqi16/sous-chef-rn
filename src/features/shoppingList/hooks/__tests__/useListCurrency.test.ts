import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { seedDevice } from '#/test-utils/builders/seed';
import { aListLine, aShoppingList } from '#/test-utils/builders/shoppingList';
import {
  UpdateShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import {
  useEditLineFields,
  useEditList,
} from '#features/shoppingList/offline/listWrites';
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

  describe('once the account’s currency changes', () => {
    type Editing = {
      setPrice: ReturnType<typeof useEditLineFields>;
      list: ReturnType<typeof useEditList>;
    };
    const LEK_3 = { amount: 3, currencyCode: 'ALL' };

    it.each<[string, string, (editing: Editing) => Promise<unknown>]>([
      [
        'keeps the one its first price was in',
        'ALL',
        ({ setPrice }) =>
          setPrice(
            'line-1',
            { pricing: { estimatedPrice: LEK_3 } },
            { store: '', brand: '' },
            jest.fn(),
          ),
      ],
      [
        'keeps the one its budget was set in',
        'ALL',
        ({ list }) => list.setBudget('list-1', 50),
      ],
      [
        'follows it with no amount recorded',
        'EUR',
        ({ list }) => list.saveDetails('list-1', { name: 'Weekly' }),
      ],
    ])('%s', async (_case, named, edit) => {
      const server = new EdgeServer()
        .answers(UpdateShoppingListItemDocument, {
          updateShoppingListItem: null,
        })
        .answers(UpdateShoppingListDocument, { updateShoppingList: null });
      const { result } = renderHookOnDevice(
        () => ({
          currency: useListCurrency('list-1'),
          setPrice: useEditLineFields(),
          list: useEditList(),
        }),
        {
          seed: [
            aShoppingList({
              id: 'list-1',
              currency: null,
              lines: [aListLine({ id: 'line-1' })],
            }),
          ],
          link: server.link,
        },
      );

      await act(async () => {
        await edit(result.current);
      });
      act(() => {
        useStore.setState({ preferredCurrency: 'EUR' });
      });

      expect(result.current.currency).toBe(named);
    });
  });
});
