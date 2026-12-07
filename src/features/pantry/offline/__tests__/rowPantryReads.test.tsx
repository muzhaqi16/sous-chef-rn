import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import {
  ExpiryKind,
  PantryItemOrderField,
  SortOrder,
  StorageState,
  StorageType,
  UnitType,
} from '#graphql/generated/schemaTypes';
import {
  endReplicaProcess,
  openReplica,
  writeReach,
} from '#replica/localReplica';
import { heldReplica, heldReplicaWrites } from '#replica/heldReplica';
import { useStore } from '#store';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import {
  completeSeed,
  renderHookWithApollo,
} from '#/test-utils/apolloMockProvider';
import { isRecord } from '#utils/isRecord';
import { PANTRY_ITEM_DEFAULTS } from '#entities/pantryItem/pantryRows.generated';
import { PantryReplicaChangesDocument } from '../pantryReplica.generated';
import { useHeldPantryCounts } from '../../hooks/useHeldPantryCounts';
import { useHeldStacks } from '../../hooks/useHeldStacks';
import { usePantryItemSelection } from '../../hooks/usePantryItemSelection';
import { usePantryQuery } from '../../hooks/usePantryQuery';
import { useSoonestDatedItem } from '../../hooks/useSoonestDatedItem';
import { usePantryItemDetailData } from '../../screens/usePantryItemDetailData';
import { useDataState } from '#hooks/app/useDataState';

jest.mock('#hooks/app/useToday', () => ({ useToday: () => '2026-12-01' }));

/**
 * With the replica open, the pantry screen's read answers from it: the stacks
 * as filtered and ordered, and the counts the API stopped serving, derived by
 * its rules.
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
  // Held whole: what a list shows is a stack the device holds all of.
  row: {
    ...PANTRY_ITEM_DEFAULTS.fields,
    brand: null,
    netWeightUnit: null,
    portionUnit: null,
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
      // The pantry's locations are its home's.
      {
        table: 'home',
        row: { __typename: 'Home', id: 'home-1', version: 1, name: 'Flat' },
      },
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
  result.current.state.pantryItems.map(item => item.name);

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
    expect.objectContaining({ id: 'loc-1', itemCount: 2 }),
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
    () =>
      usePantryQuery('pantry-1', null, [
        { field: PantryItemOrderField.ItemName, direction: SortOrder.Asc },
      ]),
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

it('reads a pantry never read in full, offline, as not available, never empty', () => {
  useStore.setState({ isOnline: false, apiReachable: null });

  const { result } = renderHookWithApollo(
    () => {
      const { state } = usePantryQuery('pantry-9');
      return useDataState({
        loading: state.loading,
        hasResult: state.hasResult,
        isEmpty: state.pantryItems.length === 0,
      });
    },
    { operationMocks: [] },
  );

  expect(result.current).toBe('offline');
});

it('counts the pantry for Today from the stacks held', () => {
  const { result } = renderHookWithApollo(
    () => useHeldPantryCounts('pantry-1', '2026-12-01'),
    { operationMocks: [] },
  );

  expect(result.current.counts).toMatchObject({
    totalItems: 3,
    expiringCount: 1,
    expiredCount: 1,
    lowStockCount: 1,
  });
  expect(result.current.loading).toBe(false);
});

/** A row completed as one row of a feed page, every field the feed selects. */
const asFeedRow = (row: Record<string, unknown>) => {
  const answer = completeSeed(
    PantryReplicaChangesDocument,
    { input: { scopes: [] } },
    { syncChanges: [{ changed: [row] }] },
  );
  const [page]: unknown[] =
    isRecord(answer) && Array.isArray(answer.syncChanges)
      ? answer.syncChanges
      : [];
  const [completed]: unknown[] =
    isRecord(page) && Array.isArray(page.changed) ? page.changed : [];
  if (!isRecord(completed)) throw new Error('No completed row');
  return { ...completed, id: String(completed.id) };
};

it("reads a stack's detail and its batches from the rows", () => {
  heldReplicaWrites()?.applyServer({
    rows: [
      {
        table: 'pantry_item',
        row: asFeedRow(stack('s-milk', 'Whole milk').row),
      },
      {
        table: 'pantry_item_batch',
        row: {
          __typename: 'PantryItemBatch',
          id: 'b-1',
          version: 1,
          pantryItemId: 's-milk',
          quantity: 2,
          status: 'ACTIVE',
        },
      },
    ],
  });

  const { result } = renderHookWithApollo(
    () => usePantryItemDetailData('s-milk'),
    { operationMocks: [] },
  );

  expect(result.current.item).toMatchObject({
    id: 's-milk',
    itemName: 'Whole milk',
  });
  expect(result.current.batches).toEqual([
    expect.objectContaining({ id: 'b-1', quantity: 2 }),
  ]);
  expect(result.current.batchTotalCount).toBe(1);
  // The usage ledger is the online read's, which has not answered.
  expect(result.current.recentUsage).toBeNull();
});

describe('over whole feed rows', () => {
  const ITEM = {
    __typename: 'Item',
    id: 'item-milk',
    version: 1,
    name: 'Milk',
  };

  beforeEach(() => {
    heldReplicaWrites()?.applyServer({
      rows: [
        {
          table: 'pantry_item',
          row: asFeedRow({
            ...stack('s-milk', 'Whole milk', {
              expiresOn: '2026-12-03',
              expiryKind: ExpiryKind.Label,
              itemId: 'item-milk',
              item: ITEM,
            }).row,
          }),
        },
        {
          table: 'pantry_item',
          row: asFeedRow({
            ...stack('s-yogurt', 'Yogurt', {
              expiresOn: '2026-12-02',
              expiryKind: ExpiryKind.LongLifeEstimate,
              itemId: 'item-yogurt',
              item: { ...ITEM, id: 'item-yogurt', name: 'Yogurt' },
            }).row,
          }),
        },
      ],
    });
  });

  it('marks the catalog items the pantry holds', () => {
    const { result } = renderHookWithApollo(
      () => usePantryItemSelection('pantry-1'),
      { operationMocks: [] },
    );

    expect([...result.current.existingCatalogIds].sort()).toEqual([
      'item-milk',
      'item-s-rice',
      'item-yogurt',
    ]);
    expect(result.current.hasLoaded).toBe(true);
  });

  it("finds an item's held stacks for an add to join", () => {
    const { result } = renderHookWithApollo(
      () => useHeldStacks('pantry-1', 'item-milk'),
      { operationMocks: [] },
    );

    expect(result.current.seedUnit).toEqual({
      id: 'unit-pc',
      type: UnitType.Count,
    });
    expect(result.current.joinedIn('unit-pc')?.id).toBe('s-milk');
  });

  it('names the soonest-dated stock, never a long-life guess', () => {
    const { result } = renderHookWithApollo(
      () => useSoonestDatedItem('pantry-1'),
      { operationMocks: [] },
    );

    expect(result.current).toBe('Milk');
  });

  it('names nothing while skipped, or with no pantry', () => {
    const { result } = renderHookWithApollo(
      () => [
        useSoonestDatedItem('pantry-1', { skip: true }),
        useSoonestDatedItem(undefined),
      ],
      { operationMocks: [] },
    );

    expect(result.current).toEqual([null, null]);
  });
});
