import {
  ApolloClient,
  ApolloLink,
  Observable,
  type OperationVariables,
} from '@apollo/client';
import { MockLink } from '@apollo/client/testing';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { authLink } from '#apollo/links/authLink';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { settleMutation } from '#apollo/utils/settleMutation';
import { ErrorCode, ErrorDisposition } from '#graphql/generated/schemaTypes';
import { Telemetry } from '#services/telemetry';
import { toastService } from '#services/toastService';
import { storage } from '#store/deviceStorage';
import {
  completeMockedResponse,
  recordMock,
  type RecordedMock,
} from '#/test-utils/apolloMockProvider';
import { theReference } from '#/test-utils/builders/reference';
import { landListSeed } from '#/test-utils/scopeRowSeed';
import {
  landPlans,
  planRow,
  recipeDinner,
} from '#/test-utils/fixtures/mealPlanFixtures';
import { heldStack } from '#/test-utils/fixtures/pantryFixtures';
import { holdListsInReplica } from '#/test-utils/fixtures/shoppingListFixtures';
import { attachReplicaForSeeds } from '#/test-utils/listRowSeed';
import { heldReplicaWrites } from '#replica/heldReplica';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';
import { useStore } from '#store';
import { isRecord } from '#utils/isRecord';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { UpdatePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { MarkRecipeAsCookedDocument } from '#features/recipes/graphql/recipe.generated';
import { PantryItemForConflictDocument } from '#features/pantry/offline/pantryItemConflict.generated';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { registerQueueFailureHandler } from '../queueFailureHandler';
import { createQueueLink } from '../queueLink';
import { queueManager } from '../queueManager';
import { queueStore } from '../queueStore';
import { retryRefusedChange } from '../refusedChanges';
import type { QueuedMutation } from '../types';

/**
 * A local-first write is on the device before it goes out, so losing the app
 * while it is on its way loses nothing. On a real client, cache, link and queue:
 * a "restart" is a new client over what storage holds.
 */

let mockClient: ApolloClient | null = null;
jest.mock('#apollo/clientRegistry', () => ({
  getApolloClient: () => mockClient,
  requireApolloClient: () => mockClient,
  registerApolloClient: jest.fn(),
  clearApolloClient: jest.fn(),
}));

const USER = {
  id: 'user-1',
  email: 'test@souschef.dev',
  isEmailVerified: true,
  isOnboarded: true,
};
const ITEM_ID = 'item-1';
const ROW = {
  __typename: 'PantryItem',
  id: ITEM_ID,
  version: 3,
  itemName: 'Milk',
  storageNotes: 'top shelf',
} as const;

/** A link no request gets past, as a connection the app dies on. */
function lostConnection() {
  let arrive: (sent: OperationVariables) => void = () => undefined;
  const reached = new Promise<OperationVariables>(resolve => {
    arrive = resolve;
  });
  const link = new ApolloLink(
    operation =>
      new Observable(() => {
        arrive(operation.variables);
      }),
  );
  return { link, reached };
}

/** `ahead` are the app's links in front of the queue (`src/apollo/links`). */
function clientOver(link: ApolloLink, ahead: ApolloLink[] = []): ApolloClient {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  const client = new ApolloClient({
    cache,
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: ApolloLink.from([...ahead, createQueueLink(), link]),
  });
  mockClient = client;
  return client;
}

const answering = (...answers: RecordedMock[]) =>
  new MockLink(answers.map(({ mock }) => completeMockedResponse(mock)));

function editNotes(client: ApolloClient) {
  return pendingWritesOf(client.cache).send(
    UpdatePantryItemDocument,
    {
      input: { id: ITEM_ID, version: 3, storageNotes: 'my notes' },
    },
    write =>
      settleMutation(
        () => client.mutate({ mutation: UpdatePantryItemDocument, ...write }),
        { document: UpdatePantryItemDocument, fallback: 'failed' },
      ),
    {
      entity: { __typename: 'PantryItem', id: ITEM_ID },
      fields: { storageNotes: 'my notes' },
    },
  );
}

/** An add whose unit the device names by id, which a replay names by symbol. */
const addedLine = {
  input: {
    shoppingListId: 'list-1',
    items: [
      {
        id: 'line-new',
        item: { itemId: 'item-milk' },
        quantity: { value: 1, unit: { id: 'unit-1' } },
      },
    ],
  },
};
/** The same add as a replay restates it. */
const lineBySymbol = {
  input: {
    shoppingListId: 'list-1',
    items: [
      expect.objectContaining({
        quantity: { value: 1, unit: { symbol: 'btl' } },
      }),
    ],
  },
};

const answeringAdd = () =>
  recordMock(AddItemToShoppingListDocument, {
    data: {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        converged: true,
      },
    },
  });

function addLine(client: ApolloClient) {
  theReference({ units: [{ id: 'unit-1', symbol: 'btl' }] }).land();
  return pendingWritesOf(client.cache).send(
    AddItemToShoppingListDocument,
    addedLine,
    write =>
      settleMutation(
        () =>
          client.mutate({ mutation: AddItemToShoppingListDocument, ...write }),
        { document: AddItemToShoppingListDocument, fallback: 'failed' },
      ),
    { rows: [] },
  );
}

/** The app is gone: only storage is left, and the next launch reads it. */
function restart(link: ApolloLink, ahead: ApolloLink[] = []): ApolloClient {
  queueStore.invalidateCache();
  queueStore.setCurrentUserId('user-1');
  const client = clientOver(link, ahead);
  pendingWritesOf(client.cache).restore(queueStore.getPendingWrites());
  return client;
}

/** The row as the device shows it, its pending writes included. */
const shownRow = () => heldStack(ITEM_ID);

/** The row as the server last stated it, under any pending write. */
const serverRow = () =>
  heldReplicaWrites()?.heldRow(ITEM_ID, 'PantryItem') ?? null;

/** An access token `authLink` reads as live for an hour. */
const LIVE_TOKEN = [
  'e30',
  Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600 }),
  ).toString('base64url'),
  'signature',
].join('.');

let toastError: jest.SpyInstance;

holdListsInReplica();

beforeEach(() => {
  landListSeed([{ ...ROW, pantryId: 'pantry-1' }]);
  storage.clearAll();
  queueStore.invalidateCache();
  queueStore.setCurrentUserId('user-1');
  useStore.setState({
    user: USER,
    accessToken: 'token',
    isOnline: true,
    apiReachable: true,
  });
  registerQueueFailureHandler();
  toastError = jest.spyOn(toastService, 'error').mockImplementation();
  toastError.mockClear();
  jest.mocked(Telemetry.increment).mockClear();
});

afterEach(async () => {
  storage.clearAll();
  queueStore.invalidateCache();
  await queueManager.whenIdle();
  jest.restoreAllMocks();
});

describe('the app killed while a write is on its way', () => {
  const killedMidSend = async () => {
    const lost = lostConnection();
    void editNotes(clientOver(lost.link));
    return await lost.reached;
  };

  it('shows the change on the first read after the restart', async () => {
    await killedMidSend();

    restart(answering());

    expect(shownRow()).toMatchObject({ storageNotes: 'my notes' });
  });

  it('sends it, and it ends once', async () => {
    await killedMidSend();
    const update = recordMock(UpdatePantryItemDocument, {
      data: {
        updatePantryItem: {
          __typename: 'UpdatePantryItemPayload',
          pantryItem: { ...ROW, version: 4, storageNotes: 'my notes' },
        },
      },
    });
    restart(answering(update));

    await queueManager.processQueue();

    expect(update.fired).toHaveLength(1);
    expect(queueStore.getRefusedCount()).toBe(0);
    expect(queueStore.getPendingMutationsForUser('user-1')).toEqual([]);
  });

  it('reports nothing when the server had already taken an update', async () => {
    await killedMidSend();
    const stale = recordMock(UpdatePantryItemDocument, {
      data: {
        updatePantryItem: {
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
          message: 'stale',
        },
      },
      maxUsageCount: 1,
    });
    const row = recordMock(PantryItemForConflictDocument, {
      data: {
        pantryItem: { ...ROW, version: 4, storageNotes: 'my notes' },
      },
      maxUsageCount: 1,
    });
    restart(answering(stale, row));

    await queueManager.processQueue();

    expect(stale.fired).toHaveLength(1);
    expect(toastError).not.toHaveBeenCalled();
    expect(queueStore.getRefusedCount()).toBe(0);
    expect(heldReplicaWrites()?.pending()).toEqual([]);
  });

  it('converges on its key, with no re-read, when the server had already taken an update', async () => {
    const firstSend = await killedMidSend();
    const update = recordMock(UpdatePantryItemDocument, {
      data: {
        updatePantryItem: {
          __typename: 'UpdatePantryItemPayload',
          converged: true,
          pantryItem: { ...ROW, version: 4, storageNotes: 'my notes' },
        },
      },
      maxUsageCount: 1,
    });
    const row = recordMock(PantryItemForConflictDocument, {
      data: { pantryItem: ROW },
      maxUsageCount: 1,
    });
    restart(answering(update, row));

    await queueManager.processQueue();

    expect(update.fired).toEqual([
      expect.objectContaining({ input: firstSend.input }),
    ]);
    expect(row.fired).toEqual([]);
    expect(toastError).not.toHaveBeenCalled();
    expect(queueStore.getRefusedCount()).toBe(0);
    expect(queueStore.getPendingMutationsForUser('user-1')).toEqual([]);
    expect(serverRow()).toMatchObject({
      version: 4,
      storageNotes: 'my notes',
    });
  });

  it('ends a create once when the server had already taken it', async () => {
    const lost = lostConnection();
    const variables = { input: { id: 'list-new', name: 'Weekly' } };
    const client = clientOver(lost.link);
    void pendingWritesOf(client.cache).send(
      CreateShoppingListDocument,
      variables,
      write =>
        settleMutation(
          () =>
            client.mutate({ mutation: CreateShoppingListDocument, ...write }),
          { document: CreateShoppingListDocument, fallback: 'failed' },
        ),
      { list: { id: 'list-new', name: 'Weekly' }, rows: [] },
    );
    await lost.reached;
    const create = recordMock(CreateShoppingListDocument, {
      data: {
        createShoppingList: {
          __typename: 'CreateShoppingListPayload',
          shoppingList: {
            __typename: 'ShoppingList',
            id: 'list-new',
            version: 1,
            name: 'Weekly',
          },
        },
      },
    });
    restart(answering(create));

    await queueManager.processQueue();

    expect(create.fired).toEqual([
      expect.objectContaining({
        input: expect.objectContaining({ id: 'list-new' }),
      }),
    ]);
    expect(queueStore.getPendingMutationsForUser('user-1')).toEqual([]);
  });

  describe('with an input its replay would restate', () => {
    const addKilledMidSend = async () => {
      const lost = lostConnection();
      void addLine(clientOver(lost.link));
      await lost.reached;
    };

    /** Replayed from the queue, its units by symbol, with no answer. */
    const addReplayedUnanswered = async () => {
      theReference({ units: [{ id: 'unit-1', symbol: 'btl' }] }).land();
      queueStore.addMutation(
        makeQueuedMutation({
          id: 'add',
          ...queuedMutationFor(AddItemToShoppingListDocument),
          variables: addedLine,
          pendingWrite: { id: 'add-key', inputs: { rows: [] } },
          // Its in-run retries are spent.
          retryCount: 3,
        }),
      );
      restart(
        answering(
          recordMock(AddItemToShoppingListDocument, {
            error: new NetworkRequestError('Network request failed'),
            maxUsageCount: 1,
          }),
        ),
      );
      await queueManager.processQueue();
    };

    it('resends the input its key went out with', async () => {
      await addKilledMidSend();
      const add = answeringAdd();
      restart(answering(add));

      await queueManager.processQueue();

      expect(add.fired).toEqual([addedLine]);
      expect(queueStore.getRefusedCount()).toBe(0);
    });

    it('restates it once the server refuses that, which leaves the key unspent', async () => {
      await addKilledMidSend();
      const refusal = recordMock(AddItemToShoppingListDocument, {
        data: {
          addItemsToShoppingList: {
            __typename: 'ValidationError',
            code: ErrorCode.ValidationFailed,
            message: 'refused',
          },
        },
        maxUsageCount: 1,
      });
      const add = answeringAdd();
      restart(answering(refusal, add));

      await queueManager.processQueue();

      expect(refusal.fired).toEqual([addedLine]);
      expect(add.fired).toEqual([lineBySymbol]);
      expect(queueStore.getRefusedCount()).toBe(0);
    });

    it.each([
      {
        what: 'restates the lines its answer refuses, which go on as a write of their own',
        sent: addKilledMidSend,
        wentAs: addedLine,
        goesOn: [lineBySymbol],
      },
      {
        what: 'keeps the lines its answer refuses as already restated',
        sent: addReplayedUnanswered,
        wentAs: lineBySymbol,
        goesOn: [],
      },
    ])('$what', async ({ sent, wentAs, goesOn }) => {
      await sent();
      const refusal = recordMock(AddItemToShoppingListDocument, {
        data: {
          addItemsToShoppingList: {
            __typename: 'AddItemsToShoppingListPayload',
            results: [
              {
                index: 0,
                didSucceed: false,
                failure: {
                  code: ErrorCode.UnitInvalid,
                  disposition: ErrorDisposition.Fail,
                },
                item: null,
              },
            ],
          },
        },
        maxUsageCount: 1,
      });
      const add = answeringAdd();
      restart(answering(refusal, add));

      await queueManager.processQueue();

      expect(refusal.fired).toEqual([wentAs]);
      expect(add.fired).toEqual(goesOn);
      expect(queueStore.getRefusedCount()).toBe(1 - goesOn.length);
    });
  });

  it('replays it under the key its first send went under', async () => {
    useStore.setState({ accessToken: LIVE_TOKEN });
    const keys: unknown[] = [];
    const sentKey = new ApolloLink((operation, forward) => {
      const { headers } = operation.getContext();
      keys.push(isRecord(headers) ? headers['idempotency-key'] : undefined);
      return forward(operation);
    });
    const lost = lostConnection();
    void editNotes(
      clientOver(ApolloLink.from([sentKey, lost.link]), [authLink]),
    );
    await lost.reached;
    const update = recordMock(UpdatePantryItemDocument, {
      data: {
        updatePantryItem: {
          __typename: 'UpdatePantryItemPayload',
          pantryItem: { ...ROW, version: 4, storageNotes: 'my notes' },
        },
      },
    });
    restart(ApolloLink.from([sentKey, answering(update)]), [authLink]);

    await queueManager.processQueue();

    expect(update.fired).toHaveLength(1);
    expect(keys).toEqual([expect.any(String), keys[0]]);
  });
});

describe('a cook of a planned meal, sent with the version the device held', () => {
  const holdMealAt = (version: number) => {
    landPlans([planRow()], [recipeDinner({ id: 'mpi-1', version })]);
  };
  /** Queued as made at version 2 of its meal. */
  const queueCook = (attempts: Partial<QueuedMutation> = {}) =>
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'cook',
        ...queuedMutationFor(MarkRecipeAsCookedDocument),
        variables: {
          input: {
            id: 'log-1',
            recipeId: 'recipe-1',
            mealPlanItemId: 'mpi-1',
            mealPlanItemVersion: 2,
          },
        },
        pendingWrite: {
          id: 'cook-key',
          inputs: { draws: [], now: '2026-12-10T10:00:00.000Z' },
        },
        ...attempts,
      }),
    );
  const atVersion = (mealPlanItemVersion: number) => ({
    input: expect.objectContaining({ mealPlanItemVersion }),
  });
  const cooked = () =>
    recordMock(MarkRecipeAsCookedDocument, {
      data: {
        markRecipeAsCooked: { __typename: 'MarkRecipeAsCookedPayload' },
      },
      maxUsageCount: 1,
    });
  const mealChanged = () =>
    recordMock(MarkRecipeAsCookedDocument, {
      data: {
        markRecipeAsCooked: {
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
          message: 'stale',
        },
      },
      maxUsageCount: 1,
    });
  /** A replay at version 3 whose answer is lost, its in-run retries spent. */
  const replayedUnanswered = async () => {
    queueCook({ retryCount: 3 });
    const lost = recordMock(MarkRecipeAsCookedDocument, {
      error: new NetworkRequestError('Network request failed'),
      maxUsageCount: 1,
    });
    restart(answering(lost));
    holdMealAt(3);
    await queueManager.processQueue();
    expect(lost.fired).toEqual([expect.objectContaining(atVersion(3))]);
  };

  it('goes again as its unanswered replay went, whatever the device holds since', async () => {
    await replayedUnanswered();
    const again = cooked();
    restart(answering(again));
    holdMealAt(4);

    await queueManager.processQueue();

    expect(again.fired).toEqual([expect.objectContaining(atVersion(3))]);
    expect(queueStore.getRefusedCount()).toBe(0);
  });

  it('goes at the version held now once the server refuses the one it went with', async () => {
    await replayedUnanswered();
    const refusal = mealChanged();
    const restated = cooked();
    restart(answering(refusal, restated));
    holdMealAt(4);

    await queueManager.processQueue();

    expect(refusal.fired).toEqual([expect.objectContaining(atVersion(3))]);
    expect(restated.fired).toEqual([expect.objectContaining(atVersion(4))]);
    expect(queueStore.getRefusedCount()).toBe(0);
  });

  it('is kept when nothing newer is held, and a retry sends the version held by then', async () => {
    queueCook();
    const refusal = mealChanged();
    const retried = cooked();
    restart(answering(refusal, retried));
    holdMealAt(3);
    await queueManager.processQueue();
    expect(refusal.fired).toHaveLength(1);
    expect(queueStore.getRefusedCount()).toBe(1);
    holdMealAt(4);

    await retryRefusedChange('cook');

    expect(retried.fired).toEqual([expect.objectContaining(atVersion(4))]);
    expect(queueStore.getRefusedCount()).toBe(0);
  });
});

describe('a drain while a write is on its way', () => {
  it('leaves that write to its send', async () => {
    const lost = lostConnection();
    void editNotes(clientOver(lost.link));
    await lost.reached;

    await queueManager.processQueue();

    expect(queueStore.getPendingMutationsForUser('user-1')).toEqual([]);
    expect(queueStore.getPendingWrites()).toHaveLength(1);
  });

  it('holds a queued write on the same row behind it', async () => {
    const lost = lostConnection();
    void editNotes(clientOver(lost.link));
    await lost.reached;
    const behind = recordMock(UpdatePantryItemDocument, { maxUsageCount: 1 });
    queueStore.addMutation(
      makeQueuedMutation({
        id: 'queued behind',
        ...queuedMutationFor(UpdatePantryItemDocument),
        variables: { input: { id: ITEM_ID, version: 3 } },
      }),
    );

    await queueManager.processQueue();

    expect(behind.fired).toEqual([]);
    expect(queueStore.getMutation('queued behind')?.status).toBe('pending');
  });
});

describe('a write the device cannot store', () => {
  const answered = () =>
    recordMock(UpdatePantryItemDocument, {
      data: {
        updatePantryItem: {
          __typename: 'UpdatePantryItemPayload',
          pantryItem: { ...ROW, version: 4, storageNotes: 'my notes' },
        },
      },
    });

  const fillQueue = () => {
    for (let i = 0; i < 500; i++) {
      queueStore.addMutation(
        makeQueuedMutation({
          id: `held-${i}`,
          ...queuedMutationFor(UpdatePantryItemDocument),
          variables: { input: { id: `other-${i}`, version: 1 } },
        }),
      );
    }
  };

  it('still reaches the server with the queue full', async () => {
    const update = answered();
    const client = clientOver(answering(update));
    fillQueue();

    await editNotes(client);

    expect(update.fired).toHaveLength(1);
    expect(Telemetry.increment).toHaveBeenCalledWith(
      'offline_queue_journal_failed_total',
      1,
      expect.anything(),
    );
    queueStore.clearQueueForUser('user-1');
  });

  it('still reaches the server with storage full', async () => {
    const update = answered();
    const client = clientOver(answering(update));
    const full = jest.spyOn(storage, 'set').mockImplementation(() => {
      throw new Error('no space left on device');
    });

    await editNotes(client);
    // Full for the send alone: the session's teardown writes its stores.
    full.mockRestore();

    expect(update.fired).toHaveLength(1);
  });

  it('goes again as it went once that send gets no answer', async () => {
    const dropped = new ApolloLink(() => {
      // The queue drained while the write was on its way.
      queueStore.clearQueueForUser('user-1');
      return new Observable(observer => {
        observer.error(new NetworkRequestError('Network request failed'));
      });
    });
    const client = clientOver(dropped);
    fillQueue();
    await addLine(client);
    const add = answeringAdd();
    restart(answering(add));

    await queueManager.processQueue();

    expect(add.fired).toEqual([addedLine]);
  });
});
