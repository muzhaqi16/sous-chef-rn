import { act } from '@testing-library/react-native';
import { anAccount } from '#/test-utils/builders/account';
import {
  answerReach,
  answerReachAgain,
  answerScope,
  reachChangedElsewhere,
  reachRead,
  refuseReach,
} from '#/test-utils/builders/feed';
import {
  EdgeServer,
  renderHookOnDevice,
} from '#/test-utils/builders/renderOnDevice';
import { aHome } from '#/test-utils/builders/home';
import { aShoppingList } from '#/test-utils/builders/shoppingList';
import { ListFeedSnapshotDocument } from '#features/shoppingList/offline/listFeed.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { useShoppingListSelection } from '../useShoppingListSelection';
import { useShoppingListsQuery } from '../useShoppingListsQuery';

// sync/reach-announcements: a list that leaves the device stops being selected.

const HOME = { id: 'home-1', name: 'Family' };
const list = (id: string) => ({ kind: SyncScopeKind.ShoppingList, id });

it('stays on the selected list until a read of what is shared leaves it out', async () => {
  const server = new EdgeServer();
  answerScope(server, aHome(HOME));
  answerScope(server, aShoppingList({ id: 'list-3', home: HOME }));
  answerReach(server, [list('list-1'), list('list-2')]);
  useStore.setState({ selectedShoppingListId: 'list-2' });
  const { result } = renderHookOnDevice(
    () => {
      const { lists, archivedLists } = useShoppingListsQuery();
      return useShoppingListSelection(lists, archivedLists);
    },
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

  answerReach(server, [list('list-1')]);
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

  // A list of a home just joined, picked before the read that brings both: the
  // reach names it before its rows are here.
  server.holds(ListFeedSnapshotDocument);
  answerReach(server, [
    { kind: SyncScopeKind.Home, id: HOME.id },
    list('list-1'),
    list('list-3'),
  ]);
  act(() => {
    useStore.setState({ selectedShoppingListId: 'list-3' });
  });
  await server.receives(ListFeedSnapshotDocument);
  expect(result.current.currentListId).toBe('list-3');

  await server.release(ListFeedSnapshotDocument);
  await reachRead(server, 5);

  expect(result.current.currentListId).toBe('list-3');
  expect(useStore.getState().selectedShoppingListId).toBe('list-3');
});
