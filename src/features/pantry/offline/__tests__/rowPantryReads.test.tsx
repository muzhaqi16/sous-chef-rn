import { REPLICA_SCOPES } from '#apollo/feed/feedRegistry';
import { ROW_MUTATORS } from '#apollo/pendingWrites/localWriteRegistry';
import {
  ExpiryKind,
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
import { renderHookWithApollo } from '#/test-utils/apolloMockProvider';
import { completeSeed } from '#/test-utils/scopeRowSeed';
import { theReference } from '#/test-utils/builders/reference';
import { isRecord } from '#utils/isRecord';
import { PANTRY_ITEM_DEFAULTS } from '#entities/pantryItem/pantryRows.generated';
import { PantryReplicaChangesDocument } from '../pantryReplica.generated';
import { useHeldPantryCounts } from '../../hooks/useHeldPantryCounts';
import { useHeldStacks } from '../../hooks/useHeldStacks';
import { usePantryItemSelection } from '../../hooks/usePantryItemSelection';
import { usePantryQuery } from '../../hooks/usePantryQuery';
import { useSoonestDatedItem } from '../../hooks/useSoonestDatedItem';
import { usePantryItemDetailData } from '#features/pantry/hooks/usePantryItemDetailData';
import { useDataState } from '#hooks/app/useDataState';

jest.mock('#hooks/app/useToday', () => ({ useToday: () => '2026-12-01' }));

/**
 * With the replica open, the pantry screen's read answers from it: the stacks
 * as filtered and ordered, and the counts the API stopped serving, derived by
 * its rules.
 */

const PIECE = {
  id: 'unit-pc',
  name: 'piece',
  symbol: 'pc',
  type: UnitType.Count,
};
const PIECE_REF = { __typename: 'Unit', id: PIECE.id };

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
    packageSize: null,
    remaining: null,
    portionUnit: null,
    __typename: 'PantryItem',
    id,
    version: 1,
    pantryId: 'pantry-1',
    itemId: `item-${id}`,
    item: itemOf(`item-${id}`),
    itemName,
    quantity: { __typename: 'Quantity', value: 2 },
    heldQuantity: { __typename: 'Quantity', value: 2, unitId: 'unit-pc' },
    minQuantity: null,
    isLowStock: false,
    expiresOn: null,
    expiryKind: null,
    storageState: StorageState.Refrigerated,
    storageNotes: null,
    tags: [],
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    trackingUnit: PIECE_REF,
    displayAmount: {
      __typename: 'DisplayAmount',
      value: 2,
      fraction: null,
      localizedSymbol: 'pcs',
      unit: PIECE_REF,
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
      isEmailVerified: true,
      isOnboarded: true,
    },
    isHomeSelectionReady: true,
  });
  openReplica(REPLICA_SCOPES, ROW_MUTATORS);
  theReference({ units: [PIECE] }).land();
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
        minQuantity: { __typename: 'Quantity', value: 2, unitId: 'unit-pc' },
        createdAt: '2026-11-02T00:00:00.000Z',
      }),
      stack('s-rice', 'Rice', {
        ...NONE_LEFT,
        // The server calls every empty stack low.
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

/** A stack's packages, one row each. */
const packages = (
  pantryItemId: string,
  ...held: { createdAt: string; depletedAt?: string }[]
) =>
  held.map(({ createdAt, depletedAt = null }, index) => ({
    table: 'pantry_item_batch',
    row: {
      __typename: 'PantryItemBatch',
      id: `${pantryItemId}-${index}`,
      version: 1,
      pantryItemId,
      quantity: { __typename: 'Quantity', value: depletedAt ? 0 : 1 },
      status: depletedAt ? 'DEPLETED' : 'ACTIVE',
      createdAt,
      depletedAt,
    },
  }));

const itemOf = (id: string) => ({ ...PANTRY_ITEM_DEFAULTS.fields.item, id });

const NONE_LEFT = {
  heldQuantity: { __typename: 'Quantity', value: 0, unitId: 'unit-pc' },
  quantity: { __typename: 'Quantity', value: 0 },
};

it('lists the stacks newest added first, with the counts derived by the API’s rules', () => {
  const { result } = renderHookWithApollo(() => usePantryQuery('pantry-1'), {
    operationMocks: [],
  });

  expect(names(result)).toEqual(['Whole milk', 'Yogurt', 'Rice']);
  expect(result.current.state.stats).toMatchObject({
    totalItems: 3,
    inStockCount: 2,
    foodsOutCount: 1,
    expiringCount: 1,
    expiredCount: 1,
    lowStockCount: 1,
    storageStateCounts: { refrigerated: 2, ambient: 0, frozen: 0, none: 0 },
    storageLocationCounts: [
      expect.objectContaining({ storageLocationId: 'loc-1', itemCount: 2 }),
    ],
  });
  expect(result.current.state.pantryStorageLocations).toEqual([
    expect.objectContaining({ id: 'loc-1', itemCount: 2 }),
  ]);
});

describe('the day a food came, and went', () => {
  const MARCH = '2026-03-02T09:00:00.000Z';
  const YESTERDAY = '2026-11-30T18:00:00.000Z';
  const TODAY = '2026-12-01T08:00:00.000Z';

  it.each<{
    what: string;
    row?: Record<string, unknown>;
    held: { createdAt: string; depletedAt?: string }[];
    days: { stockedAt: string; ranOutAt: string | null };
  }>([
    {
      what: 'came back with the package bought after the last was used up',
      held: [{ createdAt: MARCH, depletedAt: YESTERDAY }, { createdAt: TODAY }],
      days: { stockedAt: TODAY, ranOutAt: null },
    },
    {
      what: 'came back when it last changed, until the server makes its package',
      held: [{ createdAt: MARCH, depletedAt: YESTERDAY }],
      days: { stockedAt: TODAY, ranOutAt: null },
    },
    {
      what: 'keeps its first day when more comes before it runs out',
      held: [{ createdAt: MARCH }, { createdAt: YESTERDAY }],
      days: { stockedAt: MARCH, ranOutAt: null },
    },
    {
      what: 'keeps it once the package it had then is used up',
      held: [{ createdAt: MARCH, depletedAt: TODAY }, { createdAt: YESTERDAY }],
      days: { stockedAt: MARCH, ranOutAt: null },
    },
    {
      what: 'keeps it when one of a case is opened, which sets the rest apart',
      held: [{ createdAt: MARCH }, { createdAt: MARCH }],
      days: { stockedAt: MARCH, ranOutAt: null },
    },
    {
      what: 'ran out with the last package to be used up',
      row: NONE_LEFT,
      held: [
        { createdAt: MARCH, depletedAt: YESTERDAY },
        { createdAt: MARCH, depletedAt: MARCH },
      ],
      days: { stockedAt: MARCH, ranOutAt: YESTERDAY },
    },
    {
      what: 'ran out when it last changed, where no package was ever known',
      row: NONE_LEFT,
      held: [],
      days: { stockedAt: MARCH, ranOutAt: TODAY },
    },
  ])('$what', ({ row, held, days }) => {
    heldReplicaWrites()?.applyServer({
      rows: [
        stack('s-oats', 'Oats', { createdAt: MARCH, updatedAt: TODAY, ...row }),
        ...packages('s-oats', ...held),
      ],
    });

    const { result } = renderHookWithApollo(() => usePantryQuery('pantry-1'), {
      operationMocks: [],
    });

    expect(
      result.current.state.pantryItems.find(({ id }) => id === 's-oats'),
    ).toMatchObject(days);
  });

  it('puts the food that ran out last first among those that are out', () => {
    heldReplicaWrites()?.applyServer({
      rows: [
        stack('s-salt', 'Salt', { ...NONE_LEFT, item: itemOf('item-salt') }),
        stack('s-flour', 'Flour', { ...NONE_LEFT, item: itemOf('item-flour') }),
        ...packages('s-salt', { createdAt: MARCH, depletedAt: TODAY }),
        ...packages('s-flour', { createdAt: MARCH, depletedAt: YESTERDAY }),
      ],
    });

    const { result } = renderHookWithApollo(() => usePantryQuery('pantry-1'), {
      operationMocks: [],
    });

    expect(result.current.state.foodsOut.map(([last]) => last?.name)).toEqual([
      'Salt',
      'Flour',
      'Rice',
    ]);
  });
});

it.each([
  ['low stock, which a minimum sets', { lowStock: true }, ['Yogurt']],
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
          quantity: { __typename: 'Quantity', value: 2 },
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
    name: 'Whole milk',
  });
  expect(result.current.batches).toEqual([
    expect.objectContaining({ id: 'b-1', quantity: 2 }),
  ]);
  expect(result.current.batchTotalCount).toBe(1);
  // The usage ledger is the online read's, which has not answered.
  expect(result.current.history).toEqual({ records: [], totalCount: 0 });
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

  it('marks the catalog items the pantry holds some of, not the rice that ran out', () => {
    const { result } = renderHookWithApollo(
      () => usePantryItemSelection('pantry-1'),
      { operationMocks: [] },
    );

    expect([...result.current.existingCatalogIds].sort()).toEqual([
      'item-milk',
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

  it('names the soonest-dated stock as the pantry lists it, never a long-life guess', () => {
    const { result } = renderHookWithApollo(
      () => useSoonestDatedItem('pantry-1'),
      { operationMocks: [] },
    );

    expect(result.current).toBe('Whole milk');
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
