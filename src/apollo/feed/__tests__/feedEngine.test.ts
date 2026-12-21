import type { ApolloClient } from '@apollo/client';
import { CombinedGraphQLErrors } from '@apollo/client/errors';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import {
  ErrorDisposition,
  SyncPageStatus,
  SyncPokeKind,
  SyncScopeKind,
} from '#graphql/generated/schemaTypes';
import { getDeviceId } from '#services/auth/deviceId';
import { Telemetry } from '#services/telemetry';
import {
  answerHeld,
  clientOver,
  fault,
  holdAnswers,
  KIND,
  line,
  LIST,
  listed,
  page,
  pulled,
  pulls,
  releaseAnswer,
  resetSent,
  scopeReads,
  sendingSettles,
  sent,
  snapshotCalls,
  snapshots,
  whenSent,
  wholeList,
  type Server,
} from '#/test-utils/feedServer';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { listFeedOnStore } from '#features/shoppingList/offline/listRowFeed';
import { useStore } from '#store';
import { runSessionTeardown } from '#store/sessionTeardown';
import { resetSessionScopedStores } from '#store/sessionScopedStores';
import { heldLineIds } from '#/test-utils/fixtures/shoppingListFixtures';
import { landListSeed } from '#/test-utils/scopeRowSeed';
import {
  dropReplicaForSeeds,
  HELD_CURSOR,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { aMealPlan, aPlannedMeal } from '#/test-utils/builders/mealPlan';
import { seedDevice } from '#/test-utils/builders/seed';
import { RECIPE_TABLE } from '#entities/recipe/recipeRows.generated';
import { SHOPPING_LIST_ITEM_TABLE } from '#entities/shoppingList/listRows.generated';
import { heldReplica } from '#replica/heldReplica';
import type { FeedPokesSubscription } from '../feed.generated';
import { FeedEngine } from '../feedEngine';
import type { ReachChange } from '../types';
import {
  clearPositions,
  heldScopes,
  holdPosition,
  positionOf,
} from '#replica/feedPositions';

jest.mock('#services/auth/deviceId');

let mockClient: ApolloClient | null = null;
jest.mock('#apollo/clientRegistry', () => ({
  getApolloClient: () => mockClient,
  requireApolloClient: () => mockClient,
  registerApolloClient: jest.fn(),
  clearApolloClient: jest.fn(),
}));

const hold = (id: string, cursor: string) =>
  holdPosition(id, { kind: KIND, cursor, snapshotAt: 0, language: 'en' });

let engine: FeedEngine;

beforeEach(openReplicaForSeeds);
afterEach(dropReplicaForSeeds);

/** Starts the engine and waits for every pass it leads to. */
async function run(start: () => void = () => engine.start()): Promise<void> {
  start();
  await engine.whenSettled();
}

beforeEach(() => {
  pulls.length = 0;
  snapshots.length = 0;
  snapshotCalls.length = 0;
  scopeReads.length = 0;
  resetSent();
  clearPositions();
  useStore.setState({ isOnline: true, apiReachable: true });
  jest.mocked(getDeviceId).mockReturnValue('this-device');
  engine = new FeedEngine();
});

afterEach(() => {
  engine.stop();
  jest.restoreAllMocks();
});

describe('catching up', () => {
  it('pulls nothing when every list stands at its position', async () => {
    hold(LIST, 'same');
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'same' }]),
    });

    await run();

    expect(pulls).toEqual([]);
  });

  it('tells each kind the scopes the person reaches, once read whole', async () => {
    const reached = jest.spyOn(listFeedOnStore, 'reached');
    hold('list-a', 'a-1');
    hold('list-b', 'b-1');
    mockClient = clientOver({
      scopes: () =>
        listed([
          { id: 'list-a', cursor: 'a-1' },
          { id: 'list-b', cursor: 'b-1' },
        ]),
    });

    await run();

    expect(reached).toHaveBeenCalledWith(['list-a', 'list-b']);
  });

  it('tells no kind its reach from a read that failed', async () => {
    const reached = jest.spyOn(listFeedOnStore, 'reached');
    mockClient = clientOver({ scopes: () => fault() });

    await run();

    expect(reached).not.toHaveBeenCalled();
  });

  it('pulls only the list that moved', async () => {
    hold('list-a', 'a-1');
    hold('list-b', 'b-1');
    hold('list-c', 'c-1');
    mockClient = clientOver({
      scopes: () =>
        listed([
          { id: 'list-a', cursor: 'a-1' },
          { id: 'list-b', cursor: 'b-2' },
          { id: 'list-c', cursor: 'c-1' },
        ]),
      pull: ({ scopes }) => pulled(scopes.map(({ id }) => page(id))),
    });

    await run();

    expect(pulls).toHaveLength(1);
    expect(pulls[0]?.scopes.map(({ id }) => id)).toEqual(['list-b']);
    expect(positionOf('list-b')?.cursor).toBe('list-b-next');
  });

  it('names at most 25 lists in one pull', async () => {
    const lists = Array.from({ length: 30 }, (_, index) => `list-${index}`);
    lists.forEach(id => hold(id, 'old'));
    mockClient = clientOver({
      scopes: () => listed(lists.map(id => ({ id, cursor: 'new' }))),
      pull: ({ scopes }) => pulled(scopes.map(({ id }) => page(id))),
    });

    await run();

    expect(pulls.map(({ scopes }) => scopes.length)).toEqual([25, 5]);
  });

  it('follows hasMore from the cursor each page gives', async () => {
    hold(LIST, 'start');
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'end' }]),
      pull: ({ scopes }) =>
        pulled([
          scopes[0]?.cursor === 'start'
            ? page(LIST, { cursor: 'middle', hasMore: true })
            : page(LIST, { cursor: 'end' }),
        ]),
    });

    await run();

    expect(pulls.map(({ scopes }) => scopes[0]?.cursor)).toEqual([
      'start',
      'middle',
    ]);
    expect(positionOf(LIST)?.cursor).toBe('end');
  });

  it('asks the server for the kinds it was started with', async () => {
    mockClient = clientOver({});

    await run(() => engine.start([SyncScopeKind.ShoppingList]));

    expect(scopeReads.at(-1)?.kinds).toEqual([SyncScopeKind.ShoppingList]);
  });

  it('skips a scope of a kind it was not started for', async () => {
    mockClient = clientOver({
      scopes: () => ({
        data: {
          syncScopesConnection: {
            edges: [{ node: { kind: 'PANTRY', id: 'pantry-1', cursor: 'c' } }],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      }),
    });

    await run(() => engine.start([SyncScopeKind.ShoppingList]));

    expect(pulls).toEqual([]);
    expect(heldScopes().size).toBe(0);
  });
});

describe('a list with no position', () => {
  it('reads the whole list without a pull, keeps the first page cursor, then pulls from it', async () => {
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'c-1' }]),
      pull: ({ scopes }) =>
        pulled(
          scopes[0]?.cursor === null
            ? [
                page(LIST, {
                  status: SyncPageStatus.ResyncRequired,
                  cursor: null,
                }),
              ]
            : [page(LIST, { cursor: 'c-1' })],
        ),
      snapshot: ({ after }) =>
        after
          ? wholeList([line('row-2', true)], { cursor: null })
          : wholeList([line('row-1')], {
              cursor: 'kept',
              endCursor: 'page-2',
              hasMore: true,
            }),
    });

    await run();

    expect(snapshots).toHaveLength(2);
    expect(pulls.map(({ scopes }) => scopes[0]?.cursor)).toEqual(['kept']);
    expect(positionOf(LIST)?.cursor).toBe('c-1');
    expect(heldLineIds(LIST, false)).toEqual(['row-1']);
    expect(heldLineIds(LIST, true)).toEqual(['row-2']);
  });

  it('sends no pull from no position at a fresh sign-in, for any kind', async () => {
    mockClient = clientOver({
      scopes: () =>
        listed([
          { id: 'home-1', cursor: 'h-1', kind: SyncScopeKind.Home },
          { id: 'pantry-1', cursor: 'p-1', kind: SyncScopeKind.Pantry },
          { id: LIST, cursor: 'c-1' },
        ]),
    });

    await run();

    const firstOf = (kind: string) => sent.find(name => name.startsWith(kind));
    expect(['HomeReplica', 'PantryReplica', 'ListFeed'].map(firstOf)).toEqual([
      'HomeReplicaSnapshot',
      'PantryReplicaSnapshot',
      'ListFeedSnapshot',
    ]);
  });

  it('reads a list a queued write names in full too, leaving the write to its replay', async () => {
    queueStore.setCurrentUserId('user-1');
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'queued-edit',
        userId: 'user-1',
        ...queuedMutationFor(UpdateShoppingListItemDocument),
        variables: { input: { id: 'row-1', version: 3, notes: 'Two' } },
      }),
    );
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'c-1' }]),
      snapshot: () => wholeList([line('row-1')], { cursor: 'c-1' }),
    });

    await run();

    expect(snapshots).toHaveLength(1);
    expect(pulls.map(({ scopes }) => scopes[0]?.cursor)).toEqual(['c-1']);
    expect(queueStore.getMutation('queued-edit')).toBeTruthy();
    queueStore.removeMutation('queued-edit');
  });

  it('leaves no feed answer in the cache', async () => {
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'c-1' }]),
      pull: () =>
        pulled([
          page(LIST, { status: SyncPageStatus.ResyncRequired, cursor: null }),
        ]),
      snapshot: () => wholeList([line('row-1')], { cursor: 'c-1' }),
    });

    await run();

    const { ROOT_QUERY: root } = mockClient.cache.extract() as Record<
      string,
      Record<string, unknown>
    >;
    expect(
      Object.keys(root ?? {}).filter(field => field.startsWith('sync')),
    ).toEqual([]);
  });
});

describe('a server that keeps asking for a full read', () => {
  it('reads the list once a pass, however often it asks', async () => {
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'c-1' }]),
      pull: () =>
        pulled([
          page(LIST, { status: SyncPageStatus.ResyncRequired, cursor: null }),
        ]),
      snapshot: () => wholeList([line('row-1')], { cursor: 'kept' }),
    });

    await run();

    expect(snapshots).toHaveLength(1);
  });
});

describe('a list the person no longer reaches', () => {
  it('leaves when a pull says it is unavailable', async () => {
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'moved' }]),
      pull: () =>
        pulled([
          page(LIST, { status: SyncPageStatus.Unavailable, cursor: null }),
        ]),
    });
    hold(LIST, 'old');

    await run();

    expect(positionOf(LIST)).toBeUndefined();
  });

  it('leaves when a complete answer does not list it', async () => {
    mockClient = clientOver({ scopes: () => listed([]) });
    hold(LIST, 'old');

    await run();

    expect(positionOf(LIST)).toBeUndefined();
  });

  it('stays through a fault reading what is reached', async () => {
    mockClient = clientOver({ scopes: () => fault() });
    hold(LIST, 'old');

    await run();

    expect(positionOf(LIST)?.cursor).toBe('old');
  });

  it('stays when the answer could not be read to its end', async () => {
    mockClient = clientOver({
      scopes: after =>
        after ? fault() : listed([{ id: 'other', cursor: 'c' }], true),
    });
    hold(LIST, 'old');

    await run();

    expect(positionOf(LIST)?.cursor).toBe('old');
  });

  it('stays through a fault during a pull', async () => {
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'moved' }]),
      pull: () => fault(),
    });
    hold(LIST, 'old');

    await run();

    expect(positionOf(LIST)?.cursor).toBe('old');
  });

  it('stays while the server has not taken its create', async () => {
    jest.spyOn(queueStore, 'holdsCreateFor').mockReturnValue(true);
    mockClient = clientOver({ scopes: () => listed([]) });
    hold(LIST, 'old');

    await run();

    expect(positionOf(LIST)?.cursor).toBe('old');
  });
});

describe('what holds a pull back', () => {
  it('does not pull a list waiting on its own create', async () => {
    jest.spyOn(queueStore, 'holdsCreateFor').mockReturnValue(true);
    hold(LIST, 'old');
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'new' }]),
    });

    await run();

    expect(pulls).toEqual([]);
  });

  it('sends nothing while the API is unavailable', async () => {
    useStore.setState({ apiReachable: false });
    hold(LIST, 'old');
    const scopes = jest.fn(() => listed([]));
    mockClient = clientOver({ scopes });

    await run();

    expect(scopes).not.toHaveBeenCalled();
  });

  it.each(['RATE_LIMIT_EXCEEDED', 'SERVICE_UNAVAILABLE'])(
    'waits as a %s refusal says',
    async code => {
      const scopes = jest.fn(() => fault(code, { retryAfter: 30 }));
      mockClient = clientOver({ scopes });

      await run();
      const asked = scopes.mock.calls.length;
      await run(() => engine.catchUp());

      expect(scopes).toHaveBeenCalledTimes(asked);
    },
  );
});

describe('a full read for what the feed omits', () => {
  const heldAtLatest = async (server: Partial<Server> = {}) => {
    hold(LIST, 'same');
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'same' }]),
      snapshot: () => wholeList([line('row-1')], { cursor: 'same' }),
      ...server,
    });
    await run();
  };

  it('waits for the list’s own create, then reads it', async () => {
    await heldAtLatest();
    const creating = jest
      .spyOn(queueStore, 'holdsCreateFor')
      .mockReturnValue(true);

    await run(() => engine.refresh(KIND, LIST));
    expect(snapshots).toEqual([]);

    creating.mockReturnValue(false);
    await run(() => engine.catchUp());

    expect(snapshots).toHaveLength(1);
  });

  it('sends nothing while the API is unavailable, and reads once it is back', async () => {
    await heldAtLatest();
    useStore.setState({ apiReachable: false });

    await run(() => engine.refresh(KIND, LIST));
    expect(snapshots).toEqual([]);

    useStore.setState({ apiReachable: true });
    await run(() => engine.catchUp());

    expect(snapshots).toHaveLength(1);
  });

  it.each(['RATE_LIMIT_EXCEEDED', 'SERVICE_UNAVAILABLE'])(
    'waits as a %s refusal says',
    async code => {
      await heldAtLatest({ scopes: () => fault(code, { retryAfter: 30 }) });

      await run(() => engine.refresh(KIND, LIST));

      expect(snapshots).toEqual([]);
    },
  );

  it('reads one list at a time, inside the pass', async () => {
    hold('list-a', 'same');
    hold('list-b', 'same');
    let firstReadWhenSecondAsked: number | undefined;
    mockClient = clientOver({
      scopes: () =>
        listed([
          { id: 'list-a', cursor: 'same' },
          { id: 'list-b', cursor: 'same' },
        ]),
      snapshot: ({ id }) => {
        if (id === 'list-b') {
          firstReadWhenSecondAsked = positionOf('list-a')?.snapshotAt;
        }
        return wholeList([line(`${id}-row`, false, id)], { cursor: 'same' });
      },
    });
    await run();

    engine.refresh(KIND, 'list-a');
    engine.refresh(KIND, 'list-b');
    await engine.whenSettled();

    expect(snapshots.map(({ id }) => id)).toEqual(['list-a', 'list-b']);
    expect(firstReadWhenSecondAsked).toBeGreaterThan(0);
  });

  // A pull carries only what moved, so what a whole read wrote in the old
  // language stays in it until every held scope is read again.
  it('reads every held list again in full after a language switch', async () => {
    hold('list-a', 'same');
    hold('list-b', 'same');
    mockClient = clientOver({
      scopes: () =>
        listed([
          { id: 'list-a', cursor: 'same' },
          { id: 'list-b', cursor: 'same' },
        ]),
      snapshot: ({ id }) =>
        wholeList([line(`${id}-row`, false, id)], { cursor: 'same' }),
    });
    await run();
    expect(snapshots).toEqual([]);

    await run(() => engine.refreshHeld());

    expect(snapshots.map(({ id }) => id).sort()).toEqual(['list-a', 'list-b']);
  });

  it('reads the reference data again after a language switch, so units read in the new language', async () => {
    const REFERENCE = 'reference000000000000000000';
    let name = 'pound';
    holdPosition(REFERENCE, {
      kind: SyncScopeKind.Reference,
      cursor: 'same',
      snapshotAt: 0,
      language: 'en',
    });
    mockClient = clientOver({
      scopes: () =>
        listed([
          { id: REFERENCE, cursor: 'same', kind: SyncScopeKind.Reference },
        ]),
      referenceSnapshot: () =>
        wholeList([{ __typename: 'Unit', id: 'unit-lb', name, symbol: 'lb' }], {
          cursor: 'same',
        }),
    });
    await run();
    name = 'libbra';

    await run(() => engine.refreshHeld());

    expect(
      heldReplica()?.read('SELECT name FROM unit WHERE id = ?', ['unit-lb']),
    ).toEqual([{ name: 'libbra' }]);
  });

  it('reads kept reference data again at its start when it was read in another language', async () => {
    const REFERENCE = 'reference000000000000000000';
    holdPosition(REFERENCE, {
      kind: SyncScopeKind.Reference,
      cursor: 'same',
      snapshotAt: 0,
      language: 'es',
    });
    mockClient = clientOver({
      scopes: () =>
        listed([
          { id: REFERENCE, cursor: 'same', kind: SyncScopeKind.Reference },
        ]),
      referenceSnapshot: () =>
        wholeList(
          [{ __typename: 'Unit', id: 'unit-lb', name: 'pound', symbol: 'lb' }],
          { cursor: 'same' },
        ),
    });

    await run();

    expect(
      heldReplica()?.read('SELECT name FROM unit WHERE id = ?', ['unit-lb']),
    ).toEqual([{ name: 'pound' }]);
    expect(positionOf(REFERENCE)?.language).toBe('en');
  });

  it('is asked again by the next pass after a read that failed', async () => {
    let answers = 0;
    await heldAtLatest({
      snapshot: () => {
        answers += 1;
        return answers === 1
          ? fault()
          : wholeList([line('row-1')], { cursor: 'same' });
      },
    });

    await run(() => engine.refresh(KIND, LIST));
    expect(positionOf(LIST)?.snapshotAt).toBe(0);

    await run(() => engine.catchUp());

    expect(snapshots).toHaveLength(2);
    expect(positionOf(LIST)?.snapshotAt).toBeGreaterThan(0);
  });

  it('asks again by itself after a transient fault', async () => {
    let answers = 0;
    const { promise: retried, resolve } = Promise.withResolvers<void>();
    await heldAtLatest({
      snapshot: () => {
        answers += 1;
        if (answers === 2) resolve();
        return answers === 1
          ? fault()
          : wholeList([line('row-1')], { cursor: 'same' });
      },
    });

    await run(() => engine.refresh(KIND, LIST));
    await retried;
    await engine.whenSettled();

    expect(positionOf(LIST)?.snapshotAt).toBeGreaterThan(0);
  });

  it('names no page size, and holds every row of the pages the server makes', async () => {
    const lines = (from: number) =>
      Array.from({ length: 500 }, (_, index) => line(`row-${from + index}`));
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'c-1' }]),
      snapshot: ({ after }) =>
        after
          ? wholeList(lines(500), { cursor: null })
          : wholeList(lines(0), {
              cursor: 'c-1',
              endCursor: 'page-2',
              hasMore: true,
            }),
    });

    await run();

    expect(snapshots.map(({ first }) => first)).toEqual([undefined, undefined]);
    expect(heldLineIds(LIST, false)).toHaveLength(1000);
  });

  it('holds the lists a stopped read finished, and reads only the rest again', async () => {
    hold('list-a', 'same');
    hold('list-b', 'same');
    let listBAnswers = 0;
    mockClient = clientOver({
      scopes: () =>
        listed([
          { id: 'list-a', cursor: 'same' },
          { id: 'list-b', cursor: 'same' },
        ]),
      snapshot: ({ id, after }) => {
        if (id === 'list-a') {
          return wholeList([line('a-row', false, id)], { cursor: 'same' });
        }
        listBAnswers += 1;
        if (listBAnswers === 2) return fault();
        return after || listBAnswers > 2
          ? wholeList([line('b-row', false, id)], { cursor: 'same' })
          : wholeList([], { hasMore: true, endCursor: 'b-2' });
      },
    });
    await run();

    await run(() => engine.refreshHeld());
    expect(positionOf('list-a')?.snapshotAt).toBeGreaterThan(0);
    expect(positionOf('list-b')?.snapshotAt).toBe(0);

    await run(() => engine.catchUp());

    expect(snapshots.filter(({ id }) => id === 'list-a')).toHaveLength(1);
    expect(positionOf('list-b')?.snapshotAt).toBeGreaterThan(0);
  });
});

describe('kinds read together', () => {
  const at = (id: string, kind: SyncScopeKind, cursor = 'old') =>
    holdPosition(id, { kind, cursor, snapshotAt: 0, language: 'en' });
  const HOME = { id: 'home-1', kind: SyncScopeKind.Home };
  const PANTRY = { id: 'pantry-1', kind: SyncScopeKind.Pantry };
  const PLAN = { id: 'plan-1', kind: SyncScopeKind.MealPlan };
  const ACCOUNT = { id: 'user-1', kind: SyncScopeKind.User };
  const THE_LIST = { id: LIST, kind: KIND };
  const movedTo = (
    cursor: string,
    ...scopes: Array<{ id: string; kind: SyncScopeKind }>
  ) => listed(scopes.map(scope => ({ ...scope, cursor })));

  /** Starts the engine with answers held, and answers the read of the reach. */
  const startHeld = async () => {
    holdAnswers();
    engine.start();
    await whenSent(1);
    await releaseAnswer('FeedScopes');
  };

  it('lands the lists as they answer, while the reference data is on its way', async () => {
    mockClient = clientOver({
      scopes: () =>
        listed([
          { id: LIST, cursor: 'c-1' },
          { id: 'reference', cursor: 'r-1', kind: SyncScopeKind.Reference },
        ]),
      snapshot: () => wholeList([line('row-1')], { cursor: 'c-1' }),
    });
    const linesLand = new Promise<void>(resolve => {
      const stop = heldReplica()?.watch([SHOPPING_LIST_ITEM_TABLE.name], () => {
        stop?.();
        resolve();
      });
    });

    await startHeld();
    await whenSent(3);
    await sendingSettles();
    expect(sent.slice(1)).toEqual([
      'ListFeedSnapshot',
      'ReferenceFeedSnapshot',
    ]);
    await releaseAnswer('ListFeedSnapshot');
    await linesLand;

    expect(heldLineIds(LIST, false)).toEqual(['row-1']);
    await answerHeld();
  });

  it('pulls three kinds that moved at once', async () => {
    const moved = [HOME, PANTRY, THE_LIST];
    moved.forEach(({ id, kind }) => at(id, kind));
    mockClient = clientOver({ scopes: () => movedTo('new', ...moved) });

    await startHeld();
    await whenSent(4);
    await sendingSettles();

    expect(sent.slice(1)).toEqual([
      'HomeReplicaChanges',
      'PantryReplicaChanges',
      'ListFeedChanges',
    ]);
    await answerHeld();
  });

  it('asks for four kinds before any answer, in Today’s order, and a fifth once one ends', async () => {
    const moved = [HOME, PANTRY, THE_LIST, PLAN, ACCOUNT];
    moved.forEach(({ id, kind }) => at(id, kind));
    mockClient = clientOver({ scopes: () => movedTo('new', ...moved) });

    await startHeld();
    await whenSent(5);
    await sendingSettles();
    expect(sent.slice(1)).toEqual([
      'HomeReplicaChanges',
      'PantryReplicaChanges',
      'ListFeedChanges',
      'MealPlanFeedChanges',
    ]);

    await releaseAnswer('PantryReplicaChanges');
    await whenSent(6);

    expect(sent[5]).toBe('UserFeedChanges');
    await answerHeld();
  });

  it('lands the lists when the pantry’s read fails, and owes the pantry to the next pass', async () => {
    at(PANTRY.id, PANTRY.kind);
    hold(LIST, 'old');
    let pantryAsked = 0;
    mockClient = clientOver({
      scopes: () => movedTo('new', PANTRY, THE_LIST),
      pull: ({ scopes }) => pulled(scopes.map(({ id }) => page(id))),
      pantryPull: () => {
        pantryAsked += 1;
        return fault();
      },
    });

    await run();
    expect(positionOf(LIST)?.cursor).toBe(`${LIST}-next`);
    expect(positionOf(PANTRY.id)?.cursor).toBe('old');

    await run(() => engine.catchUp());

    expect(pantryAsked).toBe(2);
  });

  it('stops another kind’s next page on a wait the server tells one', async () => {
    at(HOME.id, HOME.kind);
    const lists = Array.from({ length: 30 }, (_, index) => `list-${index}`);
    lists.forEach(id => hold(id, 'old'));
    mockClient = clientOver({
      scopes: () =>
        listed([
          { ...HOME, cursor: 'new' },
          ...lists.map(id => ({ id, cursor: 'new' })),
        ]),
      homePull: () => fault('RATE_LIMIT_EXCEEDED', { retryAfter: 30 }),
      pull: ({ scopes }) => pulled(scopes.map(({ id }) => page(id))),
    });

    await startHeld();
    await whenSent(3);
    await releaseAnswer('HomeReplicaChanges');
    await answerHeld();
    await engine.whenSettled();

    expect(pulls.map(({ scopes }) => scopes.length)).toEqual([25]);
  });

  it('keeps the earlier of two wakes', async () => {
    at(HOME.id, HOME.kind);
    hold(LIST, 'old');
    let homeAnswers = 0;
    mockClient = clientOver({
      scopes: () => movedTo('new', HOME, THE_LIST),
      homePull: () => {
        homeAnswers += 1;
        // The fourth pass is told to wait a second.
        return homeAnswers < 4
          ? pulled([])
          : fault('RATE_LIMIT_EXCEEDED', { retryAfter: 1 });
      },
      pull: () => fault(),
    });
    // Three failed passes: the next transient fault backs off 8 s.
    await run();
    await run(() => engine.catchUp());
    await run(() => engine.catchUp());

    const asked = sent.length;
    holdAnswers();
    engine.catchUp();
    await whenSent(asked + 1);
    await releaseAnswer('FeedScopes');
    await whenSent(asked + 3);
    await releaseAnswer('HomeReplicaChanges');
    await answerHeld();
    await engine.whenSettled();

    await whenSent(sent.length + 1);
    // The list's backoff is 8 s: a wake put off to it outlasts this test's 6 s.
  }, 6000);
});

describe('a recipe no plan the device holds names', () => {
  const RECIPE = 'recipe-1';
  const reachedRecipe = (id = RECIPE) => ({
    id,
    cursor: `${id}-1`,
    kind: SyncScopeKind.Recipe,
  });
  const wholeRecipe = ({ id }: { id: string }) =>
    wholeList([{ __typename: 'Recipe', id, version: 1 }], {
      cursor: `${id}-1`,
    });
  const recipeReads = () =>
    snapshots
      .filter(({ kind }) => kind === SyncScopeKind.Recipe)
      .map(({ id }) => id);
  /** Resolves once a transaction lands a recipe. */
  const recipeLands = () =>
    new Promise<void>(resolve => {
      const stop = heldReplica()?.watch([RECIPE_TABLE.name], () => {
        stop?.();
        resolve();
      });
    });

  it('is read in full after the pass, and never pulled from no position', async () => {
    engine = new FeedEngine();
    const recipePull = jest.fn(() => pulled([]));
    mockClient = clientOver({
      scopes: () => listed([reachedRecipe()]),
      recipePull,
      recipeSnapshot: wholeRecipe,
    });
    const landed = recipeLands();

    await run();
    expect(recipeReads()).toEqual([]);

    await landed;
    expect(recipeReads()).toEqual([RECIPE]);
    expect(positionOf(RECIPE)?.cursor).toBe(`${RECIPE}-1`);
    expect(recipePull).not.toHaveBeenCalled();
  });

  it('is read with the pass while a plan the device holds names it', async () => {
    seedDevice(
      aMealPlan({
        id: 'plan-1',
        meals: [aPlannedMeal({ id: 'meal-1', recipe: { id: RECIPE } })],
      }),
    );
    mockClient = clientOver({
      scopes: () =>
        listed([
          { id: 'plan-1', cursor: HELD_CURSOR, kind: SyncScopeKind.MealPlan },
          reachedRecipe(),
        ]),
      recipePull: () =>
        pulled([
          page(RECIPE, { status: SyncPageStatus.ResyncRequired, cursor: null }),
        ]),
      recipeSnapshot: wholeRecipe,
    });

    await run();

    expect(recipeReads()).toEqual([RECIPE]);
  });

  it('is read at once when asked for by name', async () => {
    mockClient = clientOver({
      scopes: () => listed([reachedRecipe()]),
      recipeSnapshot: wholeRecipe,
    });
    await run();
    expect(recipeReads()).toEqual([]);

    await run(() => engine.refresh(SyncScopeKind.Recipe, RECIPE));

    expect(recipeReads()).toEqual([RECIPE]);
  });

  it('is read again in the background after a language switch', async () => {
    engine = new FeedEngine();
    holdPosition(RECIPE, {
      kind: SyncScopeKind.Recipe,
      cursor: `${RECIPE}-1`,
      snapshotAt: 0,
      language: 'en',
    });
    const { promise: asked, resolve } = Promise.withResolvers<void>();
    mockClient = clientOver({
      scopes: () => listed([reachedRecipe()]),
      recipeSnapshot: input => {
        resolve();
        return wholeRecipe(input);
      },
    });
    await run();

    await run(() => engine.refreshHeld());
    expect(recipeReads()).toEqual([]);

    await asked;
    expect(recipeReads()).toEqual([RECIPE]);
  });

  it('reads them together, in one call', async () => {
    mockClient = clientOver({
      scopes: () => listed([reachedRecipe(), reachedRecipe('recipe-2')]),
      recipeSnapshot: wholeRecipe,
    });
    const landed = recipeLands();

    await run();
    await landed;

    expect(
      snapshotCalls.map(({ scopes }) => scopes.map(({ id }) => id)),
    ).toEqual([[RECIPE, 'recipe-2']]);
    expect(positionOf('recipe-2')?.cursor).toBe('recipe-2-1');
  });

  it('is left out of the first read of the reach, and its reach read after the other kinds', async () => {
    const recipes = Array.from({ length: 95 }, (_, index) =>
      reachedRecipe(`recipe-${index}`),
    );
    hold(LIST, 'old');
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'new' }, ...recipes]),
      pull: ({ scopes }) => pulled(scopes.map(({ id }) => page(id))),
    });

    await run();

    expect(scopeReads[0]?.kinds).not.toContain(SyncScopeKind.Recipe);
    expect(scopeReads[1]?.kinds).toEqual([SyncScopeKind.Recipe]);
    expect(sent.indexOf('ListFeedChanges')).toBeLessThan(
      sent.lastIndexOf('FeedScopes'),
    );
  });

  it('reads the recipe a plan names after the plans, and the rest only when the host is idle', async () => {
    seedDevice(
      aMealPlan({
        id: 'plan-1',
        meals: [aPlannedMeal({ id: 'meal-1', recipe: { id: RECIPE } })],
      }),
    );
    const { promise: idleAsked, resolve } = Promise.withResolvers<() => void>();
    jest
      .spyOn(globalThis, 'requestIdleCallback')
      .mockImplementation(callback => {
        resolve(() => callback({ didTimeout: false, timeRemaining: () => 50 }));
        return 0;
      });
    mockClient = clientOver({
      scopes: () =>
        listed([
          { id: 'plan-1', cursor: 'plan-moved', kind: SyncScopeKind.MealPlan },
          reachedRecipe(),
          reachedRecipe('recipe-2'),
        ]),
      recipePull: ({ scopes }) =>
        pulled(
          scopes.map(({ id }) =>
            page(id, { status: SyncPageStatus.ResyncRequired, cursor: null }),
          ),
        ),
      recipeSnapshot: wholeRecipe,
    });

    await run();
    expect(recipeReads()).toEqual([RECIPE]);
    expect(sent.indexOf('MealPlanFeedChanges')).toBeLessThan(
      sent.indexOf('RecipeFeedSnapshot'),
    );

    const runIdle = await idleAsked;
    expect(recipeReads()).toEqual([RECIPE]);
    const landed = recipeLands();
    runIdle();
    await landed;

    expect(recipeReads()).toEqual([RECIPE, 'recipe-2']);
  });
});

describe('what it reports', () => {
  beforeEach(() => {
    jest.mocked(Telemetry.increment).mockClear();
    jest.mocked(Telemetry.histogram).mockClear();
  });

  const resyncs = () =>
    jest
      .mocked(Telemetry.increment)
      .mock.calls.filter(([name]) => name === 'feed_resync_total');

  it('times a pull', async () => {
    hold(LIST, 'old');
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'new' }]),
      pull: () => pulled([page(LIST, { cursor: 'new' })]),
    });

    await run();

    expect(Telemetry.histogram).toHaveBeenCalledWith(
      'feed_pull_ms',
      expect.any(Number),
    );
  });

  it('counts a position the server no longer serves, and the full read it costs', async () => {
    hold(LIST, 'old');
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'new' }]),
      pull: ({ scopes }) =>
        pulled([
          scopes[0]?.cursor === 'old'
            ? page(LIST, {
                status: SyncPageStatus.ResyncRequired,
                cursor: null,
              })
            : page(LIST, { cursor: 'new' }),
        ]),
      snapshot: () => wholeList([line('row-1')], { cursor: 'kept' }),
    });

    await run();

    expect(resyncs()).toEqual([['feed_resync_total', 1, { kind: KIND }]]);
    expect(Telemetry.increment).toHaveBeenCalledWith('feed_snapshot_total', 1, {
      kind: KIND,
    });
  });

  it('counts a first full read as no resync', async () => {
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'c-1' }]),
      pull: ({ scopes }) =>
        pulled([
          scopes[0]?.cursor === null
            ? page(LIST, {
                status: SyncPageStatus.ResyncRequired,
                cursor: null,
              })
            : page(LIST, { cursor: 'c-1' }),
        ]),
      snapshot: () => wholeList([line('row-1')], { cursor: 'kept' }),
    });

    await run();

    expect(resyncs()).toEqual([]);
    expect(Telemetry.increment).toHaveBeenCalledWith('feed_snapshot_total', 1, {
      kind: KIND,
    });
  });

  it('counts a list that leaves', async () => {
    hold(LIST, 'old');
    mockClient = clientOver({ scopes: () => listed([]) });

    await run();

    expect(Telemetry.increment).toHaveBeenCalledWith('feed_evicted_total', 1, {
      kind: KIND,
    });
  });
});

describe('a signal', () => {
  const poke = (
    kind: SyncPokeKind,
    cursor: string | null,
    originDeviceId: string | null = null,
  ): FeedPokesSubscription['mySyncPokes'] => ({
    __typename: 'SyncPoke',
    kind,
    scope: cursor
      ? { __typename: 'SyncScope', kind: KIND, id: LIST, cursor }
      : null,
    originDeviceId,
    originOperationId: null,
    work: null,
  });

  const started = async (server: Partial<Server>) => {
    mockClient = clientOver(server);
    await run();
  };

  it('pulls a list that moved', async () => {
    hold(LIST, 'old');
    await started({
      scopes: () => listed([{ id: LIST, cursor: 'old' }]),
      pull: () => pulled([page(LIST, { cursor: 'new' })]),
    });

    await run(() => engine.receivePoke(poke(SyncPokeKind.ScopeChanged, 'new')));

    expect(pulls).toHaveLength(1);
    expect(positionOf(LIST)?.cursor).toBe('new');
  });

  // What a poked pull adds arrived while the app was connected.
  it('tells the pull a poke asked for it, and a catch-up not', async () => {
    hold(LIST, 'old');
    const pull = jest.spyOn(listFeedOnStore, 'pull');
    await started({
      scopes: () => listed([{ id: LIST, cursor: 'mid' }]),
      pull: ({ scopes: [scope] }) =>
        pulled([
          page(LIST, { cursor: scope?.cursor === 'old' ? 'mid' : 'new' }),
        ]),
    });

    await run(() => engine.receivePoke(poke(SyncPokeKind.ScopeChanged, 'new')));

    expect(pull.mock.calls.map(([, [scope]]) => scope?.poked)).toEqual([
      false,
      true,
    ]);
  });

  it('pulls nothing for the position it holds', async () => {
    hold(LIST, 'same');
    await started({ scopes: () => listed([{ id: LIST, cursor: 'same' }]) });

    await run(() =>
      engine.receivePoke(poke(SyncPokeKind.ScopeChanged, 'same')),
    );

    expect(pulls).toEqual([]);
  });

  it('pulls nothing for this device’s own write', async () => {
    hold(LIST, 'old');
    await started({ scopes: () => listed([{ id: LIST, cursor: 'old' }]) });

    await run(() =>
      engine.receivePoke(poke(SyncPokeKind.ScopeChanged, 'new', 'this-device')),
    );

    expect(pulls).toEqual([]);
  });

  it('pulls for another device', async () => {
    hold(LIST, 'old');
    await started({
      scopes: () => listed([{ id: LIST, cursor: 'old' }]),
      pull: () => pulled([page(LIST, { cursor: 'new' })]),
    });

    await run(() =>
      engine.receivePoke(
        poke(SyncPokeKind.ScopeChanged, 'new', 'other-device'),
      ),
    );

    expect(pulls).toHaveLength(1);
  });

  it('reads a list it does not hold as one gained', async () => {
    await started({
      pull: () =>
        pulled([
          page(LIST, { status: SyncPageStatus.ResyncRequired, cursor: null }),
        ]),
      snapshot: () => wholeList([line('row-1')], { cursor: 'kept' }),
    });

    await run(() => engine.receivePoke(poke(SyncPokeKind.ScopeChanged, 'any')));

    expect(snapshots).toHaveLength(1);
    expect(positionOf(LIST)?.cursor).toBe('kept');
  });

  it('re-reads what is reached when reach changes', async () => {
    const scopes = jest.fn(() => listed([]));
    await started({ scopes });
    scopes.mockClear();

    await run(() => engine.receivePoke(poke(SyncPokeKind.ReachChanged, null)));

    expect(scopes).toHaveBeenCalledTimes(1);
  });

  it('pulls once more, not once per signal, after a burst', async () => {
    hold(LIST, 'old');
    await started({
      scopes: () => listed([{ id: LIST, cursor: 'old' }]),
      pull: ({ scopes }) =>
        pulled([page(LIST, { cursor: `${scopes[0]?.cursor}+` })]),
    });

    engine.receivePoke(poke(SyncPokeKind.ScopeChanged, 'a'));
    engine.receivePoke(poke(SyncPokeKind.ScopeChanged, 'b'));
    engine.receivePoke(poke(SyncPokeKind.ScopeChanged, 'c'));
    await engine.whenSettled();

    expect(pulls.map(({ scopes }) => scopes[0]?.cursor)).toEqual([
      'old',
      'old+',
    ]);
    expect(positionOf(LIST)?.cursor).toBe('old++');
  });

  it('reads again when reach changes during a read', async () => {
    const scopes = jest.fn(() => listed([]));
    await started({ scopes });
    scopes.mockClear();

    engine.catchUp();
    engine.receivePoke(poke(SyncPokeKind.ReachChanged, null));
    await engine.whenSettled();

    expect(scopes).toHaveBeenCalledTimes(2);
  });

  it('owes a failed pull to the next pass', async () => {
    hold(LIST, 'old');
    let answers = 0;
    await started({
      scopes: () => listed([{ id: LIST, cursor: 'old' }]),
      pull: () => {
        answers += 1;
        return answers === 1
          ? fault()
          : pulled([page(LIST, { cursor: 'new' })]);
      },
    });

    await run(() => engine.receivePoke(poke(SyncPokeKind.ScopeChanged, 'new')));
    expect(positionOf(LIST)?.cursor).toBe('old');

    await run(() => engine.catchUp());

    expect(positionOf(LIST)?.cursor).toBe('new');
  });

  it('reads what is reached again after a failed read', async () => {
    let answers = 0;
    const scopes = jest.fn(() => {
      answers += 1;
      return answers === 2 ? fault() : listed([]);
    });
    await started({ scopes });

    await run(() => engine.catchUp());
    await run(() => engine.receivePoke(poke(SyncPokeKind.ScopeChanged, 'any')));

    expect(scopes).toHaveBeenCalledTimes(3);
  });
});

// sync/reach-announcements: only a change made on another device, while the
// app is connected, is announced.
describe('what a change of reach announces', () => {
  const reachChanged = (
    originDeviceId: string | null,
  ): FeedPokesSubscription['mySyncPokes'] => ({
    __typename: 'SyncPoke',
    kind: SyncPokeKind.ReachChanged,
    scope: null,
    originDeviceId,
    originOperationId: null,
    work: null,
  });

  let reach: { id: string; cursor: string }[];
  let announced: ReachChange[];

  // A scope with no position is read in full, as the API asks.
  const server = (scopes: Server['scopes'] = () => listed(reach)) => ({
    scopes,
    pull: () =>
      pulled([
        page(LIST, { status: SyncPageStatus.ResyncRequired, cursor: null }),
      ]),
    snapshot: () => wholeList([], { cursor: 'kept' }),
  });

  beforeEach(() => {
    reach = [];
    announced = [];
    mockClient = clientOver(server());
    engine.onReachChanged(change => announced.push(change));
  });

  const changedBy = (origin: string | null) =>
    run(() => engine.receivePoke(reachChanged(origin)));

  it('announces a list its owner added the person to', async () => {
    await run();

    reach = [{ id: LIST, cursor: 'c' }];
    await changedBy(null);

    expect(announced).toEqual([
      { gained: [{ id: LIST, kind: KIND }], dropped: [] },
    ]);
    expect(positionOf(LIST)?.cursor).toBe('kept');
  });

  it('announces nothing for an invitation accepted on this device', async () => {
    await run();

    reach = [{ id: LIST, cursor: 'c' }];
    await changedBy('this-device');

    expect(announced).toEqual([]);
    expect(positionOf(LIST)?.cursor).toBe('kept');
  });

  it('announces a list its owner removed the person from, and drops it', async () => {
    hold(LIST, 'c');
    reach = [{ id: LIST, cursor: 'c' }];
    await run();

    reach = [];
    await changedBy(null);

    expect(announced).toEqual([
      { gained: [], dropped: [{ id: LIST, kind: KIND }] },
    ]);
    expect(positionOf(LIST)).toBeUndefined();
  });

  it('announces a list left on another of the person’s devices', async () => {
    hold(LIST, 'c');
    reach = [{ id: LIST, cursor: 'c' }];
    await run();

    reach = [];
    await changedBy('tablet');

    expect(announced).toEqual([
      { gained: [], dropped: [{ id: LIST, kind: KIND }] },
    ]);
  });

  it('drops a list left on this device without announcing it', async () => {
    hold(LIST, 'c');
    reach = [{ id: LIST, cursor: 'c' }];
    await run();

    reach = [];
    await changedBy('this-device');

    expect(announced).toEqual([]);
    expect(positionOf(LIST)).toBeUndefined();
  });

  it('announces nothing it finds signing in or opening the app', async () => {
    hold('left-while-closed', 'c');
    reach = [{ id: LIST, cursor: 'c' }];

    await run();

    expect(announced).toEqual([]);
    expect(positionOf(LIST)?.cursor).toBe('kept');
    expect(positionOf('left-while-closed')).toBeUndefined();
  });

  it('announces nothing a reconnect finds', async () => {
    await run();

    reach = [{ id: LIST, cursor: 'c' }];
    await run(() => engine.catchUp());

    expect(announced).toEqual([]);
  });

  // Its rows are on the device before the server has read it to it.
  it('does not announce a list this device created as one gained', async () => {
    await run();
    landListSeed({ __typename: 'ShoppingList', id: LIST });

    reach = [{ id: LIST, cursor: 'c' }];
    await changedBy('tablet');

    expect(announced).toEqual([]);
  });

  it('announces a change whose first read failed once it is read', async () => {
    await run();
    let answers = 0;
    mockClient = clientOver(
      server(() => {
        answers += 1;
        return answers === 1 ? fault() : listed(reach);
      }),
    );

    reach = [{ id: LIST, cursor: 'c' }];
    await changedBy(null);
    expect(announced).toEqual([]);
    await run(() => engine.catchUp());

    expect(announced).toEqual([
      { gained: [{ id: LIST, kind: KIND }], dropped: [] },
    ]);
  });
});

// What the feed cannot read is failed, not loading, until a retry.
describe('a feed that cannot read', () => {
  /** A query over the server's cost limit: asked again, it is refused again. */
  const refused = () =>
    fault('GRAPHQL_VALIDATION_FAILED', { disposition: ErrorDisposition.Fail });

  it('stalls on a read refused for a reason asking again does not change', async () => {
    mockClient = clientOver({ scopes: refused });

    await run();

    expect(engine.isStalled()).toBe(true);
  });

  it('waits through a transient fault, and stalls once passes keep failing', async () => {
    mockClient = clientOver({ scopes: () => fault() });

    await run();
    expect(engine.isStalled()).toBe(false);

    await run(() => engine.catchUp());
    await run(() => engine.catchUp());
    expect(engine.isStalled()).toBe(true);
  });

  it('loads again on a retry, and stays current once the read is answered', async () => {
    let answers = 0;
    mockClient = clientOver({
      scopes: () => {
        answers += 1;
        return answers === 1 ? refused() : listed([]);
      },
    });
    await run();
    const watcher = jest.fn();
    engine.watchStalled(watcher);

    const retried = engine.retry();
    expect(engine.isStalled()).toBe(false);
    await expect(retried).resolves.toEqual({ error: undefined });

    expect(engine.isStalled()).toBe(false);
    expect(watcher).toHaveBeenCalledTimes(1);
  });

  it('tells a retry what kept it from reading, a wait it was told included', async () => {
    let answers = 0;
    mockClient = clientOver({
      scopes: () => {
        answers += 1;
        return answers < 3
          ? refused()
          : fault('RATE_LIMIT_EXCEEDED', { retryAfter: 30 });
      },
    });
    await run();
    const failure = { error: expect.any(CombinedGraphQLErrors) };

    await expect(engine.retry()).resolves.toEqual(failure);
    await expect(engine.retry()).resolves.toEqual(failure);

    // The server is not asked again until its wait ends.
    await expect(engine.retry()).resolves.toEqual(failure);
    expect(answers).toBe(3);
  });

  it('is current again at a session end', async () => {
    mockClient = clientOver({ scopes: refused });
    await run();

    engine.stop();

    expect(engine.isStalled()).toBe(false);
  });
});

describe('a pass outlived by its session', () => {
  it('holds no position after a stop', async () => {
    hold(LIST, 'old');
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'moved' }]),
      pull: () => pulled([page(LIST, { cursor: 'next' })]),
    });

    engine.start();
    engine.stop();
    await engine.whenSettled();

    expect(positionOf(LIST)?.cursor).toBe('old');
  });
});

describe('a page that cannot be applied', () => {
  it('keeps the position, so the next pull answers it again', async () => {
    hold(LIST, 'old');
    mockClient = clientOver({
      scopes: () => listed([{ id: LIST, cursor: 'moved' }]),
    });
    jest.spyOn(listFeedOnStore, 'pull').mockResolvedValue({
      data: [
        {
          scopeId: LIST,
          status: SyncPageStatus.Current,
          cursor: 'next',
          hasMore: false,
          applied: [],
          apply: () => {
            throw new Error('Could not place a row');
          },
        },
      ],
    });

    await run();

    expect(positionOf(LIST)?.cursor).toBe('old');
  });
});

describe('a sign-out', () => {
  it('keeps the reference data, so signing in again reads none of it in full', async () => {
    mockClient = clientOver({
      scopes: () =>
        listed([
          { id: 'reference', cursor: 'r-1', kind: SyncScopeKind.Reference },
          { id: LIST, cursor: 'c-1' },
        ]),
      snapshot: () => wholeList([line('row-1')], { cursor: 'c-1' }),
      referenceSnapshot: () => wholeList([], { cursor: 'r-1' }),
    });
    await run();
    expect(sent).toContain('ReferenceFeedSnapshot');

    await runSessionTeardown();
    resetSessionScopedStores();
    resetSent();
    engine = new FeedEngine();
    await run();

    expect(sent).toContain('ListFeedSnapshot');
    expect(sent).not.toContain('ReferenceFeedSnapshot');
  });
});

describe('a queued write on a list that leaves', () => {
  it('stays queued, for its replay to reach the changes not saved', async () => {
    queueStore.setCurrentUserId('user-1');
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'queued-edit',
        userId: 'user-1',
        ...queuedMutationFor(UpdateShoppingListItemDocument),
        variables: { input: { id: 'row-1', version: 3, notes: 'Two' } },
      }),
    );
    mockClient = clientOver({ scopes: () => listed([]) });
    hold(LIST, 'old');

    await run();

    expect(positionOf(LIST)).toBeUndefined();
    expect(queueStore.getMutation('queued-edit')).toBeTruthy();
    queueStore.removeMutation('queued-edit');
  });
});
