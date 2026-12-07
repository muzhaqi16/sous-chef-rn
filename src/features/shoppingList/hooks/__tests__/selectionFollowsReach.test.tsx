import type { ApolloClient } from '@apollo/client';
import { act } from '@testing-library/react-native';
import { FeedEngine } from '#apollo/feed/feedEngine';
import {
  landListSeed,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { clientOver, KIND, listed } from '#/test-utils/feedServer';
import {
  dropReplicaForSeeds,
  HELD_CURSOR,
  holdScopes,
  openReplicaForSeeds,
  seedsLanded,
} from '#/test-utils/listRowSeed';
import { SyncPokeKind } from '#graphql/generated/schemaTypes';
import { clearPositions } from '#replica/feedPositions';
import { getDeviceId } from '#services/auth/deviceId';
import { useStore } from '#store';
import { useShoppingListSelection } from '../useShoppingListSelection';
import { useShoppingListsQuery } from '../useShoppingListsQuery';

jest.mock('#services/auth/deviceId');

let mockClient: ApolloClient | null = null;
jest.mock('#apollo/clientRegistry', () => ({
  getApolloClient: () => mockClient,
  requireApolloClient: () => mockClient,
  registerApolloClient: jest.fn(),
  clearApolloClient: jest.fn(),
}));

// sync/reach-announcements: a list that leaves the device stops being selected.

let engine: FeedEngine;
let reach: { id: string; cursor: string }[];

beforeEach(() => {
  openReplicaForSeeds();
  clearPositions();
  jest.mocked(getDeviceId).mockReturnValue('this-device');
  useStore.setState({ isOnline: true, apiReachable: true });
  landListSeed([
    {
      __typename: 'ShoppingList',
      id: 'list-1',
      name: 'Groceries',
      isDefault: true,
    },
    {
      __typename: 'ShoppingList',
      id: 'list-2',
      name: 'Weekend',
      isDefault: false,
    },
  ]);
  holdScopes(KIND, ['list-1', 'list-2']);
  seedsLanded();
  reach = [
    { id: 'list-1', cursor: HELD_CURSOR },
    { id: 'list-2', cursor: HELD_CURSOR },
  ];
  mockClient = clientOver({ scopes: () => listed(reach) });
  engine = new FeedEngine();
});

afterEach(() => {
  engine.stop();
  dropReplicaForSeeds();
  useStore.setState({ selectedShoppingListId: null });
});

it('falls back to the default list when the selected one is no longer shared', async () => {
  await act(async () => {
    engine.start();
    await engine.whenSettled();
  });
  useStore.setState({ selectedShoppingListId: 'list-2' });
  const { result } = renderHookWithApollo(() =>
    useShoppingListSelection(useShoppingListsQuery().lists),
  );
  expect(result.current.currentListId).toBe('list-2');

  reach = [{ id: 'list-1', cursor: HELD_CURSOR }];
  await act(async () => {
    engine.receivePoke({
      __typename: 'SyncPoke',
      kind: SyncPokeKind.ReachChanged,
      scope: null,
      originDeviceId: null,
      originOperationId: null,
      work: null,
    });
    await engine.whenSettled();
  });

  expect(useStore.getState().selectedShoppingListId).toBe('list-1');
  expect(result.current.currentListId).toBe('list-1');
});
