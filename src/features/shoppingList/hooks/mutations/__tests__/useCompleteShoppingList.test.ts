import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { CompleteShoppingListDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useShoppingListDetails } from '../../useShoppingListDetails';
import { useCompleteShoppingList } from '../useCompleteShoppingList';

/** Finishes `list-1`, priced in no currency yet, on a server that queues it. */
async function finishing(
  completion?: Parameters<
    ReturnType<typeof useCompleteShoppingList>['completeList']
  >[1],
) {
  const server = new EdgeServer().answers(CompleteShoppingListDocument, {
    completeShoppingList: null,
  });
  const { result } = renderHookOnDevice(
    () => ({
      ...useCompleteShoppingList(),
      list: useShoppingListDetails('list-1').shoppingList,
    }),
    { seed: [aShoppingList({ id: 'list-1' })], link: server.link },
  );
  await act(() => result.current.completeList('list-1', completion));
  return result.current.list;
}

describe('a finished list', () => {
  it('shows what it cost, in the currency it was paid in', async () => {
    const paid = { amount: 42.5, currencyCode: 'EUR' };

    expect(await finishing({ totalCost: paid })).toMatchObject({
      status: 'COMPLETED',
      totalCost: paid,
      currencyCode: 'EUR',
    });
  });

  it('shows no cost where none was given', async () => {
    expect(await finishing()).toMatchObject({
      status: 'COMPLETED',
      totalCost: null,
      currencyCode: null,
    });
  });
});
