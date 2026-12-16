import { act } from '@testing-library/react-native';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { MarkShoppingListAsDefaultDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { useSetDefaultShoppingList } from '../useSetDefaultShoppingList';

/** A server that takes the write as the offline queue does. */
const queuing = () =>
  new EdgeServer().answers(MarkShoppingListAsDefaultDocument, {
    markShoppingListAsDefault: null,
  });

describe('making a list the default', () => {
  it('is sent with the version the device holds, 7', async () => {
    const server = queuing();
    const { result } = renderHookOnDevice(() => useSetDefaultShoppingList(), {
      seed: [aShoppingList({ id: 'list-1', version: 7 })],
      link: server.link,
    });

    act(() => {
      void result.current.setAsDefault('list-1');
    });
    await server.receives(MarkShoppingListAsDefaultDocument);

    expect(server.requestsFor(MarkShoppingListAsDefaultDocument)).toEqual([
      { input: { id: 'list-1', version: 7 } },
    ]);
  });

  it('fails unsent on a list the device does not hold', async () => {
    const server = queuing();
    const { result } = renderHookOnDevice(() => useSetDefaultShoppingList(), {
      link: server.link,
    });

    let made: boolean | undefined;
    await act(async () => {
      made = await result.current.setAsDefault('list-1');
    });

    expect(made).toBe(false);
    expect(server.requestsFor(MarkShoppingListAsDefaultDocument)).toEqual([]);
  });
});
