import { gql, type ApolloClient } from '@apollo/client';
import { FeedEngine } from '#apollo/feed/feedEngine';
import { clearPositions, positionOf } from '#apollo/feed/feedPositions';
import { SyncPageStatus, SyncScopeKind } from '#graphql/generated/schemaTypes';
import { seedFragment, seedQuery } from '#/test-utils/apolloMockProvider';
import {
  clientOver,
  page,
  pantryPulls,
  pulled,
  summaries,
  wholeList,
} from '#/test-utils/feedServer';
import { GetPantryDocument } from '#features/pantry/graphql/pantry.generated';
import { GetPantryItemBatchesDocument } from '#entities/pantryItem/batches.generated';
import { useStore } from '#store';
import { replacePantryStacks } from '#features/pantry/cache/feedRows';
import { dropPantryItem } from '#entities/pantryItem/items';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';

jest.mock('#services/auth/deviceId');

let mockClient: ApolloClient | null = null;
jest.mock('#apollo/clientRegistry', () => ({
  getApolloClient: () => mockClient,
  requireApolloClient: () => mockClient,
  registerApolloClient: jest.fn(),
  clearApolloClient: jest.fn(),
}));

const PANTRY = 'pantry-1';

const STACKS = gql`
  fragment TestPantryStacks on Pantry {
    id
    itemsConnection(first: 50) {
      edges {
        node {
          id
        }
      }
    }
  }
`;

const FROZEN_STACKS = gql`
  fragment TestFrozenStacks on Pantry {
    id
    itemsConnection(filters: { storageState: FROZEN }, first: 50) {
      edges {
        node {
          id
        }
      }
    }
  }
`;

const pantry = () => ({
  __typename: 'Pantry',
  id: PANTRY,
  version: 1,
  homeId: 'home-1',
});

const stack = (id: string, overrides: Record<string, unknown> = {}) => ({
  __typename: 'PantryItem',
  id,
  version: 1,
  pantryId: PANTRY,
  storageState: 'REFRIGERATED',
  ...overrides,
});

const batch = (id: string, pantryItemId: string) => ({
  __typename: 'PantryItemBatch',
  id,
  version: 1,
  pantryItemId,
});

const listedPantry = (cursor: string) => ({
  data: {
    syncScopes: {
      edges: [{ node: { kind: SyncScopeKind.Pantry, id: PANTRY, cursor } }],
      pageInfo: { hasNextPage: false, endCursor: null },
    },
  },
});

let engine: FeedEngine;

/** A pantry held at `kept` from a full read of `rows`, then one pull's changes. */
async function pullAfter(
  rows: unknown[],
  changes: Record<string, unknown>,
  before: (client: ApolloClient) => void = () => {},
): Promise<ApolloClient> {
  const client = clientOver({
    scopes: () => listedPantry('latest'),
    pantryPull: ({ scopes }) => {
      const [{ cursor } = { cursor: null }] = scopes;
      if (cursor === null) {
        return pulled([
          page(PANTRY, { status: SyncPageStatus.ResyncRequired, cursor: null }),
        ]);
      }
      before(client);
      return pulled([page(PANTRY, { cursor: 'latest', ...changes })]);
    },
    pantrySnapshot: () => wholeList(rows, { cursor: 'kept' }),
  });
  mockClient = client;
  engine.start([SyncScopeKind.Pantry]);
  await engine.whenSettled();
  return client;
}

const stacksOf = (client: ApolloClient) =>
  client.cache
    .readFragment<{ itemsConnection: { edges: { node: { id: string } }[] } }>({
      id: `Pantry:${PANTRY}`,
      fragment: STACKS,
    })
    ?.itemsConnection.edges.map(edge => edge.node.id);

const batchPageOf = (client: ApolloClient, pantryItemId: string) =>
  client.cache.readQuery({
    query: GetPantryItemBatchesDocument,
    variables: { pantryItemId },
  });

/** Each stack's batch page, listing the one batch named for it. */
function seedBatchPages(
  client: ApolloClient,
  pages: readonly (readonly [stackId: string, batchId: string])[],
): void {
  for (const [stackId, batchId] of pages) {
    seedQuery(client.cache, {
      query: GetPantryItemBatchesDocument,
      variables: { pantryItemId: stackId },
      data: {
        pantryItem: {
          id: stackId,
          batchesConnection: {
            edges: [
              {
                node: {
                  __typename: 'PantryItemBatch',
                  id: batchId,
                  pantryItemId: stackId,
                },
              },
            ],
          },
        },
      },
    });
  }
}

beforeEach(() => {
  pantryPulls.length = 0;
  summaries.length = 0;
  clearPositions();
  useStore.setState({ isOnline: true, apiReachable: true });
  engine = new FeedEngine();
});

afterEach(() => engine.stop());

describe('a full read of a pantry', () => {
  it('holds its stacks in the unfiltered list, at the first page’s position', async () => {
    const client = await pullAfter(
      [pantry(), stack('stack-1'), stack('stack-2')],
      {},
    );

    expect(stacksOf(client)).toEqual(['stack-1', 'stack-2']);
    expect(positionOf(PANTRY)?.cursor).toBe('latest');
  });

  // The mock answers a read by its variables once, so the later read is the replace alone.
  it('takes out a stack a later read does not hold', async () => {
    const client = await pullAfter(
      [pantry(), stack('stack-1'), stack('stack-2')],
      {},
    );

    client.cache.batch({
      optimistic: false,
      update: cache => replacePantryStacks(cache, PANTRY, ['stack-2']),
    });

    expect(stacksOf(client)).toEqual(['stack-2']);
    expect(client.cache.extract()).not.toHaveProperty('PantryItem:stack-1');
  });
});

describe('a pantry known only through the feed', () => {
  it('is complete for the pantry screen, so it opens offline', async () => {
    const client = await pullAfter([pantry(), stack('stack-1')], {});

    expect(
      client.cache.readQuery({
        query: GetPantryDocument,
        variables: { id: PANTRY, today: '2026-11-03', itemsFirst: 100 },
      })?.pantry?.id,
    ).toBe(PANTRY);
  });
});

describe('a page on a held pantry', () => {
  it('shows a stack another member added', async () => {
    const client = await pullAfter([pantry(), stack('stack-1')], {
      changed: [pantry(), stack('stack-2')],
    });

    expect(stacksOf(client)).toEqual(
      expect.arrayContaining(['stack-1', 'stack-2']),
    );
  });

  it('takes out a stack another member removed', async () => {
    const client = await pullAfter([pantry(), stack('stack-1')], {
      changed: [pantry()],
      removed: [{ entityType: 'PantryItem', id: 'stack-1' }],
    });

    expect(stacksOf(client)).toEqual([]);
    expect(client.cache.extract()).not.toHaveProperty('PantryItem:stack-1');
  });

  it('reads the server’s filtered lists again, as a page cannot place a stack in them', async () => {
    const client = await pullAfter(
      [pantry(), stack('stack-1')],
      { changed: [pantry(), stack('stack-1', { storageState: 'FROZEN' })] },
      seeded =>
        seedFragment(seeded.cache, {
          id: `Pantry:${PANTRY}`,
          fragment: FROZEN_STACKS,
          data: {
            __typename: 'Pantry',
            id: PANTRY,
            itemsConnection: { edges: [] },
          },
        }),
    );

    expect(
      client.cache.readFragment({
        id: `Pantry:${PANTRY}`,
        fragment: FROZEN_STACKS,
      }),
    ).toBeNull();
    expect(stacksOf(client)).toEqual(['stack-1']);
  });

  it('reads the counts again after a page that moved a stack', async () => {
    await pullAfter([pantry(), stack('stack-1')], {
      changed: [pantry(), stack('stack-2')],
    });

    expect(summaries).toEqual([PANTRY]);
  });

  it('reads nothing again for a page that only repeats this device’s own delete', async () => {
    const client = await pullAfter(
      [pantry(), stack('stack-1'), stack('stack-2')],
      {
        removed: [
          { entityType: 'PantryItem', id: 'stack-1' },
          { entityType: 'PantryItemBatch', id: 'batch-1' },
        ],
      },
      seeded => {
        seedFragment(seeded.cache, {
          id: `Pantry:${PANTRY}`,
          fragment: FROZEN_STACKS,
          data: {
            __typename: 'Pantry',
            id: PANTRY,
            itemsConnection: { edges: [] },
          },
        });
        // The delete's answer took the row out before its poke arrived.
        seeded.cache.batch({
          optimistic: false,
          update: cache => dropPantryItem(cache, PANTRY, 'stack-1'),
        });
      },
    );

    expect(summaries).toEqual([]);
    expect(
      client.cache.readFragment({
        id: `Pantry:${PANTRY}`,
        fragment: FROZEN_STACKS,
      }),
    ).not.toBeNull();
    expect(stacksOf(client)).toEqual(['stack-2']);
  });

  it('reads no counts for a stack this device’s own answer returned at that version', async () => {
    await pullAfter(
      [pantry(), stack('stack-1')],
      { changed: [pantry(), stack('stack-1', { version: 2 })] },
      seeded =>
        jest
          .spyOn(pendingWritesOf(seeded.cache), 'answeredVersionOf')
          .mockImplementation(id => (id === 'stack-1' ? 2 : undefined)),
    );

    expect(summaries).toEqual([]);
  });

  it('reads the counts again when the stack moved past this device’s answer', async () => {
    await pullAfter(
      [pantry(), stack('stack-1')],
      { changed: [pantry(), stack('stack-1', { version: 3 })] },
      seeded =>
        jest
          .spyOn(pendingWritesOf(seeded.cache), 'answeredVersionOf')
          .mockImplementation(id => (id === 'stack-1' ? 2 : undefined)),
    );

    expect(summaries).toEqual([PANTRY]);
  });

  it('reads no counts for a page that only renamed the pantry', async () => {
    await pullAfter([pantry(), stack('stack-1')], { changed: [pantry()] });

    expect(summaries).toEqual([]);
  });

  it('keeps a batch page that lists the batch, and reads one again that does not', async () => {
    const client = await pullAfter(
      [pantry(), stack('stack-1'), stack('stack-2')],
      {
        changed: [
          pantry(),
          batch('batch-1', 'stack-1'),
          batch('batch-9', 'stack-2'),
        ],
      },
      seeded =>
        seedBatchPages(seeded, [
          ['stack-1', 'batch-1'],
          ['stack-2', 'batch-2'],
        ]),
    );

    expect(batchPageOf(client, 'stack-1')).not.toBeNull();
    expect(batchPageOf(client, 'stack-2')).toBeNull();
  });

  it('reads a batch page again when another member removed a batch it lists', async () => {
    const client = await pullAfter(
      [pantry(), stack('stack-1'), stack('stack-2')],
      {
        changed: [pantry()],
        removed: [{ entityType: 'PantryItemBatch', id: 'batch-1' }],
      },
      seeded =>
        seedBatchPages(seeded, [
          ['stack-1', 'batch-1'],
          ['stack-2', 'batch-2'],
        ]),
    );

    expect(batchPageOf(client, 'stack-1')).toBeNull();
    expect(batchPageOf(client, 'stack-2')).not.toBeNull();
    expect(client.cache.extract()).not.toHaveProperty(
      'PantryItemBatch:batch-1',
    );
  });
});

describe('a pantry the person no longer reaches', () => {
  it('leaves with its stacks', async () => {
    const client = await pullAfter([pantry(), stack('stack-1')], {
      status: SyncPageStatus.Unavailable,
      cursor: null,
    });

    expect(client.cache.extract()).not.toHaveProperty(`Pantry:${PANTRY}`);
    expect(client.cache.extract()).not.toHaveProperty('PantryItem:stack-1');
    expect(positionOf(PANTRY)).toBeUndefined();
  });
});
