'use no memo';

import type { Unmasked } from '@apollo/client/masking';
import { makeCache } from '#apollo/cache';
import type { MockDataFor } from '#/test-utils/apolloMockProvider';
import {
  recordMock,
  renderHookWithApollo,
  seedQuery,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import {
  CreatePantryItemDocument,
  DeletePantryItemDocument,
  GetPantryDocument,
  type GetPantryQuery,
} from '#features/pantry/graphql/pantry.generated';
import {
  AcquisitionMethod,
  ErrorCode,
  ItemCondition,
  StorageState,
} from '#graphql/generated/schemaTypes';
import { usePantryItemSelection } from '../usePantryItemSelection';

// Its midnight timer re-arms itself, so a mounted watch never drains.
jest.mock('#hooks/app/useToday', () => ({
  useToday: () => jest.requireActual('#utils/dateUtils').todayKey(),
}));

jest.mock('#services/errorService');
jest.mock('#services/subscriptions/SubscriptionService', () => ({
  subscriptionService: {
    registerPendingDelete: jest.fn(),
    unregisterPendingDelete: jest.fn(),
  },
}));

const PANTRY_VARS = { id: 'p1', itemsFirst: 100 };
// Completed from the SDL; only what the assertions read is stated.
const PANTRY: MockDataFor<typeof GetPantryDocument> = {
  pantry: {
    __typename: 'Pantry',
    id: 'p1',
    stats: { totalItems: 1 },
    itemsConnection: {
      totalCount: 1,
      pageInfo: { hasNextPage: false, endCursor: null },
      edges: [{ node: { id: 'pi-1', item: { id: 'cat-eggs' } } }],
    },
  },
};

const ONBOARDING_INPUT = {
  item: { id: 'cat-milk' },
  amount: { measured: { quantity: 1 } },
  storage: {
    storageState: StorageState.Ambient,
    condition: ItemCondition.Good,
  },
  purchase: { acquisitionMethod: AcquisitionMethod.Purchased },
};

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
});

function readPantry(cache: ReturnType<typeof makeCache>) {
  const pantry = cache.readQuery<Unmasked<GetPantryQuery>>({
    optimistic: true,
    query: GetPantryDocument,
    variables: PANTRY_VARS,
  })?.pantry;
  return {
    rows: pantry?.itemsConnection.edges.map(e => e.node) ?? [],
    totalItems: pantry?.stats.totalItems,
  };
}

const catalogIds = (cache: ReturnType<typeof makeCache>) =>
  readPantry(cache).rows.map(row => row.item.id);

const rowIds = (cache: ReturnType<typeof makeCache>) =>
  readPantry(cache).rows.map(row => row.id);

describe('usePantryItemSelection, a read that fails', () => {
  it('reports it with nothing held', async () => {
    const failed = recordMock(GetPantryDocument, {
      error: new Error('network down'),
    });
    const { result } = renderHookWithApollo(
      () => usePantryItemSelection('p1'),
      {
        cache: makeCache(),
        operationMocks: [failed.mock],
      },
    );

    await drainTimers();
    expect(result.current.state).toBe('error');
    expect(result.current.existingCatalogIds.size).toBe(0);
  });

  it('keeps what it held selected', async () => {
    const cache = makeCache();
    const today = jest.requireActual('#utils/dateUtils').todayKey();
    seedQuery(cache, {
      query: GetPantryDocument,
      variables: { ...PANTRY_VARS, today },
      data: PANTRY,
    });
    const failed = recordMock(GetPantryDocument, {
      error: new Error('network down'),
    });
    const { result } = renderHookWithApollo(
      () => usePantryItemSelection('p1'),
      {
        cache,
        operationMocks: [failed.mock],
      },
    );

    await drainTimers();
    expect(failed.fired).toHaveLength(1);
    expect(result.current.state).toBe('ready');
    expect(result.current.existingCatalogIds.has('cat-eggs')).toBe(true);
  });
});

async function setup(
  cache: ReturnType<typeof makeCache>,
  mutationMock: ReturnType<typeof recordMock>,
) {
  const getPantry = recordMock(GetPantryDocument, { data: PANTRY });
  const rendered = renderHookWithApollo(() => usePantryItemSelection('p1'), {
    cache,
    operationMocks: [getPantry.mock, mutationMock.mock],
  });
  // The pantry read lands before any write, so it cannot race one.
  await drainTimers();
  expect(rendered.result.current.hasLoaded).toBe(true);
  await drainTimers();
  expect(rendered.result.current.loading).toBe(false);
  expect(rowIds(cache)).toEqual(['pi-1']);
  return { ...rendered, getPantry };
}

describe('usePantryItemSelection.addItem', () => {
  it('shows an offline (queued) create in the pantry list and keeps it', async () => {
    const cache = makeCache();
    const data: MockDataFor<typeof CreatePantryItemDocument> = {
      createPantryItem: null,
    };
    const queued = recordMock(CreatePantryItemDocument, {
      data,
      partial: true,
    });
    const { result } = await setup(cache, queued);

    let outcome: unknown;
    outcome = await drained(() =>
      result.current.addItem('Milk', ONBOARDING_INPUT),
    );

    expect(outcome).toEqual({ status: 'added' });
    expect(catalogIds(cache)).toContain('cat-milk');
    const added = readPantry(cache).rows.find(r => r.item.id === 'cat-milk');
    expect(added?.itemName).toBe('Milk');
    expect(added?.storageState).toBe(StorageState.Ambient);
    expect(readPantry(cache).totalItems).toBe(2);
    expect(queued.fired).toEqual([
      {
        today: expect.any(String),
        input: expect.objectContaining({
          ...ONBOARDING_INPUT,
          id: added?.id,
          pantryId: 'p1',
        }),
      },
    ]);
  });

  it('withdraws the row, count included, when the server refuses the create', async () => {
    const cache = makeCache();
    const data: MockDataFor<typeof CreatePantryItemDocument> = {
      createPantryItem: {
        __typename: 'ValidationError',
        code: ErrorCode.ValidationFailed,
        issues: [{ path: 'item.id' }],
      },
    };
    const refused = recordMock(CreatePantryItemDocument, {
      data,
    });
    const { result } = await setup(cache, refused);

    let outcome: unknown;
    await drained(async () => {
      const pending = result.current.addItem('Milk', ONBOARDING_INPUT);
      expect(catalogIds(cache)).toContain('cat-milk');
      outcome = await pending;
    });

    expect(outcome).toMatchObject({
      status: 'rejected',
      reason: expect.any(String),
    });
    expect(catalogIds(cache)).not.toContain('cat-milk');
    expect(readPantry(cache).totalItems).toBe(1);
  });

  // USM-2: picking a product the pantry already holds joins its stack. The
  // minted row goes, and the stack it joined is the one the pantry shows.
  it('joins a product the pantry already holds, with no alert', async () => {
    const cache = makeCache();
    const data: MockDataFor<typeof CreatePantryItemDocument> = {
      createPantryItem: {
        __typename: 'CreatePantryItemPayload',
        // Another id than the minted one: the stack it joined.
        pantryItem: { __typename: 'PantryItem', id: 'pi-1' },
      },
    };
    const joined = recordMock(CreatePantryItemDocument, { data });
    const { result } = await setup(cache, joined);

    let outcome: unknown;
    outcome = await drained(() =>
      result.current.addItem('Milk', ONBOARDING_INPUT),
    );

    expect(outcome).toEqual({ status: 'added' });
    expect(joined.fired[0]).toMatchObject({ input: { forceAdd: true } });
    const { alertService } = jest.requireMock('#services/alertService');
    expect(alertService.alert).not.toHaveBeenCalled();
  });
});

describe('usePantryItemSelection.removeItem', () => {
  it('removes the row before the delete settles and keeps the removal when it is queued', async () => {
    const cache = makeCache();
    const data: MockDataFor<typeof DeletePantryItemDocument> = {
      deletePantryItem: null,
    };
    const queued = recordMock(DeletePantryItemDocument, {
      data,
      partial: true,
    });
    const { result } = await setup(cache, queued);

    await drained(async () => {
      const pending = result.current.removeItem('pi-1');
      expect(rowIds(cache)).not.toContain('pi-1');
      await pending;
    });

    expect(queued.fired).toEqual([
      { input: { id: 'pi-1' }, today: expect.any(String) },
    ]);
    expect(rowIds(cache)).not.toContain('pi-1');
    expect(readPantry(cache).totalItems).toBe(0);
  });

  it('shows the row again when the server refuses the delete', async () => {
    const cache = makeCache();
    const data: MockDataFor<typeof DeletePantryItemDocument> = {
      deletePantryItem: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
      },
    };
    const refused = recordMock(DeletePantryItemDocument, {
      data,
    });
    const { result } = await setup(cache, refused);

    await drained(() => result.current.removeItem('pi-1'));

    expect(rowIds(cache)).toContain('pi-1');
    expect(readPantry(cache).totalItems).toBe(1);
  });
});

describe('usePantryItemSelection index', () => {
  // Relinking a row to another catalog item edits only the row, so the pantry
  // query's result stays the same object.
  it('follows a row relinked to another catalog item', async () => {
    const cache = makeCache();
    const getPantry = recordMock(GetPantryDocument, { data: PANTRY });
    const { result } = renderHookWithApollo(
      () => usePantryItemSelection('p1'),
      { cache, operationMocks: [getPantry.mock] },
    );
    await drainTimers();
    expect(result.current.loading).toBe(false);
    expect([...result.current.existingCatalogIds]).toEqual(['cat-eggs']);

    // The new catalog item carries every field the pantry query reads, so the
    // relink leaves that query complete rather than sending it to the network.
    const { 'Item:cat-eggs': eggs, ...rest } = cache.extract(true);
    cache.restore({
      ...rest,
      'Item:cat-eggs': eggs,
      'Item:cat-milk': { ...eggs, id: 'cat-milk' },
    });
    await drained(async () => {
      cache.modify({
        id: cache.identify({ __typename: 'PantryItem', id: 'pi-1' }),
        fields: {
          item: (_existing, { toReference }) =>
            toReference({ __typename: 'Item', id: 'cat-milk' }),
        },
      });
      await Promise.resolve();
    });
    expect([...result.current.existingCatalogIds]).toEqual(['cat-milk']);
    expect(result.current.existingItemMap.get('cat-milk')).toBe('pi-1');
  });
});
