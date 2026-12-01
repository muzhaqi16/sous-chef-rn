import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import {
  ExpiryKind,
  SortOrder,
  StorageState,
  StorageType,
  UnitType,
} from '#graphql/generated/schemaTypes';
import {
  endReplicaProcess,
  heldReplica,
  heldReplicaWrites,
  openReplica,
  writeReach,
} from '#replica/localReplica';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { usePantryQuery } from '../../hooks/usePantryQuery';

jest.mock('#hooks/app/useToday', () => ({ useToday: () => '2026-12-01' }));

/**
 * With `localReplica` on, the pantry screen's read answers from the replica
 * in the shape `GetPantry` answers: the stacks as filtered and ordered, and
 * the counts the API stopped serving, derived by its rules.
 */

const PIECE = {
  __typename: 'Unit',
  id: 'unit-pc',
  name: 'piece',
  symbol: 'pc',
  localizedSymbolForms: { __typename: 'PluralForms', one: 'pc', other: 'pcs' },
  type: UnitType.Count,
  displayAsFraction: false,
  commonFractions: null,
};

const stack = (
  id: string,
  itemName: string,
  over: Record<string, unknown> = {},
) => ({
  table: 'pantry_item',
  row: {
    __typename: 'PantryItem',
    id,
    version: 1,
    pantryId: 'pantry-1',
    itemId: `item-${id}`,
    itemName,
    quantity: 2,
    heldQuantity: 2,
    minQuantity: null,
    isLowStock: false,
    expiresOn: null,
    expiryKind: null,
    storageState: StorageState.Refrigerated,
    storageNotes: null,
    tags: [],
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    unit: PIECE,
    displayAmount: {
      __typename: 'DisplayAmount',
      quantity: 2,
      fraction: null,
      localizedSymbol: 'pcs',
      unit: {
        __typename: 'Unit',
        id: PIECE.id,
        symbol: PIECE.symbol,
        localizedSymbolForms: PIECE.localizedSymbolForms,
      },
    },
    storageLocation: {
      __typename: 'StorageLocation',
      id: 'loc-1',
      version: 1,
      name: 'Fridge',
      type: StorageType.Refrigerator,
    },
    ...over,
  },
});

beforeEach(() => {
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'test@souschef.dev',
      emailVerified: true,
      onBoarded: true,
    },
    isHomeSelectionReady: true,
  });
  openReplica(REPLICA_SCOPES, ROW_MUTATORS);
  heldReplicaWrites()?.applyServer({
    rows: [
      {
        table: 'pantry',
        row: {
          __typename: 'Pantry',
          id: 'pantry-1',
          version: 1,
          homeId: 'home-1',
          name: 'Kitchen',
          description: null,
          isDefault: true,
        },
      },
      {
        table: 'storage_location',
        row: {
          __typename: 'StorageLocation',
          id: 'loc-1',
          version: 1,
          homeId: 'home-1',
          name: 'Fridge',
          type: StorageType.Refrigerator,
          sortOrder: 0,
          isDefault: true,
          parentLocation: null,
        },
      },
      stack('s-milk', 'Whole milk', {
        expiresOn: '2026-12-03',
        expiryKind: ExpiryKind.Label,
        createdAt: '2026-11-03T00:00:00.000Z',
      }),
      stack('s-yogurt', 'Yogurt', {
        expiresOn: '2026-11-28',
        expiryKind: ExpiryKind.Label,
        storageNotes: 'Greek, top shelf',
        createdAt: '2026-11-02T00:00:00.000Z',
      }),
      stack('s-rice', 'Rice', {
        heldQuantity: 0,
        quantity: 0,
        isLowStock: true,
        storageState: StorageState.Ambient,
        storageLocation: null,
      }),
    ],
  });
});

afterEach(() => {
  resetSessionScopedStores();
  endReplicaProcess();
  useStore.setState({ user: null, isOnline: true, apiReachable: true });
});

const names = (result: { current: ReturnType<typeof usePantryQuery> }) =>
  result.current.state.pantryItems.map(item => item.itemName);

it('lists the stacks newest added first, with the counts derived by the API’s rules', () => {
  const { result } = renderHookWithApollo(() => usePantryQuery('pantry-1'), {
    operationMocks: [],
  });

  expect(names(result)).toEqual(['Whole milk', 'Yogurt', 'Rice']);
  expect(result.current.state.totalCount).toBe(3);
  expect(result.current.state.stats).toMatchObject({
    totalItems: 3,
    expiringCount: 1,
    expiredCount: 1,
    lowStockCount: 1,
    storageStateCounts: { refrigerated: 2, ambient: 1, frozen: 0, none: 0 },
    storageLocationCounts: [
      expect.objectContaining({ storageLocationId: 'loc-1', itemCount: 2 }),
    ],
  });
  expect(result.current.state.pantryStorageLocations).toEqual([
    expect.objectContaining({ id: 'loc-1', currentItemCount: 2 }),
  ]);
});

it.each([
  ['low stock', { lowStock: true }, ['Rice']],
  [
    'expiring, the expired with it',
    { expiringSoon: true },
    ['Whole milk', 'Yogurt'],
  ],
  ['a location', { storageLocationId: 'loc-1' }, ['Whole milk', 'Yogurt']],
  ['a search over the name and notes', { search: 'SHELF greek' }, ['Yogurt']],
])('filters by %s', (_label, filter, expected) => {
  const { result } = renderHookWithApollo(
    () => usePantryQuery('pantry-1', filter),
    { operationMocks: [] },
  );

  expect(names(result)).toEqual(expected);
});

it('orders as asked', () => {
  const { result } = renderHookWithApollo(
    () => usePantryQuery('pantry-1', null, { itemName: SortOrder.Asc }),
    { operationMocks: [] },
  );

  expect(names(result)).toEqual(['Rice', 'Whole milk', 'Yogurt']);
});

it('reads a pantry the reach leaves out as not found, never loading', () => {
  heldReplica()?.transaction(tx => writeReach(tx, 'PANTRY', ['pantry-1']));

  const { result } = renderHookWithApollo(() => usePantryQuery('pantry-9'), {
    operationMocks: [],
  });

  expect(result.current.state.loading).toBe(false);
  expect(result.current.state.hasResult).toBe(true);
  expect(result.current.state.pantryItems).toEqual([]);
});
