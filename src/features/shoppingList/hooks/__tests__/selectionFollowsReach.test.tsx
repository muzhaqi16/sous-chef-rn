import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  answerReach,
  answerReachAgain,
  reachChangedElsewhere,
  reachRead,
  refuseReach,
} from '#/test-utils/builders/feed';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { useShoppingListSelection } from '../useShoppingListSelection';
import { useShoppingListsQuery } from '../useShoppingListsQuery';

// sync/reach-announcements: a list that leaves the device stops being selected.

it('falls back to the default list when the selected one is no longer shared', async () => {
  const server = new EdgeServer();
  useStore.setState({ selectedShoppingListId: 'list-2' });
  const { result } = renderHookOnDevice(
    () => useShoppingListSelection(useShoppingListsQuery().lists),
    {
      seed: [
        anAccount({ id: 'user-1' }),
        aShoppingList({ id: 'list-1', name: 'Groceries', isDefault: true }),
        aShoppingList({ id: 'list-2', name: 'Weekend' }),
      ],
      link: server.link,
      feed: true,
    },
  );
  await reachRead(server);
  expect(result.current.currentListId).toBe('list-2');

  answerReach(server, [{ kind: SyncScopeKind.ShoppingList, id: 'list-1' }]);
  await reachChangedElsewhere(server);
  await reachRead(server, 2);

  expect(useStore.getState().selectedShoppingListId).toBe('list-1');
  expect(result.current.currentListId).toBe('list-1');

  // An old link names it still, and what the account reaches can't be read.
  refuseReach(server);
  act(() => {
    useStore.setState({ selectedShoppingListId: 'list-2' });
  });
  await reachRead(server, 3);
  expect(result.current.currentListId).toBe('list-2');

  answerReachAgain(server);
  await reachChangedElsewhere(server);
  await reachRead(server, 4);

  expect(result.current.currentListId).toBe('list-1');
});
