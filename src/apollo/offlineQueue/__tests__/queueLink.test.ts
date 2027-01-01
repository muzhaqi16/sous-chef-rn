import { ServerError } from '@apollo/client/errors';
import {
  ApolloClient,
  ApolloLink,
  gql,
  Observable,
  type InMemoryCache,
  type OperationVariables,
} from '@apollo/client';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { OperationTypeNode } from 'graphql';
import type { DocumentNode } from 'graphql';
import { createQueueLink } from '../queueLink';
import { Telemetry } from '#services/telemetry';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { generateId } from '#utils/generateId';
import { queueStore } from '../queueStore';
import { queueManager } from '../queueManager';
import {
  isOfflineRejectedError,
  OfflineRejectedError,
} from '../OfflineRejectedError';
import { useStore } from '#store';
import { isNetworkError } from '#utils/isNetworkError';
import { operationNameOf } from '#apollo/utils/documentOperation';
import {
  LoginDocument,
  RefreshTokenDocument,
  RegisterDocument,
  VerifyEmailDocument,
} from '#operations/auth/auth.generated';
import { UpdateItemDocument } from '#features/catalog/hooks/useSuggestItemEdit.generated';
import { UpdatePantryItemDocument } from '#features/pantry/graphql/pantry.generated';
import { UpdateShoppingListItemDocument } from '#features/shoppingList/graphql/shoppingList.generated';
import { CreateRecipeReviewDocument } from '#features/recipes/graphql/recipeReview.generated';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { theReference } from '#/test-utils/builders/reference';
import { seedDevice } from '#/test-utils/builders/seed';
import { TopLevelErrorCode } from '#graphql/generated/schemaTypes';
import { makeCache } from '#apollo/cache';
import { apiReachabilityBreaker } from '#apollo/links/apiReachabilityBreaker';

// Mock the store module
jest.mock('#store', () => ({
  useStore: {
    getState: jest.fn(),
    setState: jest.fn(),
    subscribe: jest.fn(),
    getInitialState: jest.fn(),
    destroy: jest.fn(),
  },
}));

// The probe a refusal asks for runs on its own clock, past this test.
jest.mock('#apollo/links/apiReachabilityBreaker', () => ({
  apiReachabilityBreaker: { checkNow: jest.fn() },
}));

// Mock queueStore so we can spy on addMutation
jest.mock('../queueStore', () => ({
  queueStore: {
    atOnce: (change: () => unknown) => change(),
    addMutation: jest.fn(),
    journal: jest.fn(() => true),
    answered: jest.fn(),
    handBack: jest.fn(),
    getUndeliveredIds: jest.fn(() => new Set<string>()),
    getPendingWrites: jest.fn(() => []),
    getQueuedWriteIds: jest.fn(() => new Set<string>()),
    narrowEarlier: jest.fn(() => []),
  },
}));

jest.mock('#apollo/pendingWrites/localWriteRegistry', () => ({
  LOCAL_WRITES: {
    AddItem: {
      apply: jest.fn(),
      orderedBy: ({
        variables,
      }: {
        variables: { input: { order?: string } };
      }) => variables.input.order,
    },
  },
}));

// Mock queueManager (queueLink calls requestDrain on a successful local-first
// mutation — keep it a no-op spy so no real timer/processing is scheduled).
jest.mock('../queueManager', () => ({
  queueManager: {
    requestDrain: jest.fn(),
    followAnswer: jest.fn(() => true),
    drainAfterPass: jest.fn(),
    withdrawUnqueueableWrite: jest.fn(),
    holdDrain: jest.fn(),
    drainHoldMs: jest.fn(() => 0),
  },
}));

// Mock generateId
jest.mock('#utils/generateId', () => ({
  generateId: jest.fn(() => 'test-uuid'),
}));

// Mock the logger
const MOCK_MUTATION = gql`
  mutation AddItem($input: AddItemInput!) {
    addItem(input: $input) {
      id
      name
    }
  }
`;

const MOCK_QUERY = gql`
  query GetItems {
    items {
      id
      name
    }
  }
`;

/** Build a minimal Apollo Operation */
function makeOperation(options: {
  query: DocumentNode;
  operationName?: string;
  variables?: OperationVariables;
  context?: ApolloLink.OperationContext;
  cache?: InMemoryCache;
}): ApolloLink.Operation {
  const contextMap: ApolloLink.OperationContext = options.context || {};
  return {
    query: options.query,
    operationName: options.operationName ?? '',
    operationType: OperationTypeNode.MUTATION,
    variables: options.variables ?? {},
    getContext: () => contextMap,
    setContext: jest.fn(),
    extensions: {},
    client: new ApolloClient({
      cache: options.cache ?? makeCache(),
      link: ApolloLink.empty(),
      defaultOptions: APOLLO_DEFAULT_OPTIONS,
    }),
  };
}

/** Forward function that returns a simple observable */
function makeForward(
  data: ApolloLink.Result['data'] = { testData: true },
): ApolloLink.ForwardFunction {
  return jest.fn(
    () =>
      new Observable<ApolloLink.Result>(observer => {
        observer.next({ data });
        observer.complete();
      }),
  );
}

describe('createQueueLink', () => {
  const mockedGetState = useStore.getState as jest.Mock;
  let link: ReturnType<typeof createQueueLink>;

  beforeEach(() => {
    jest.clearAllMocks();
    link = createQueueLink();
  });

  // -------------------------------------------------------------------------
  // isMutation helper (tested indirectly through link behavior)
  // -------------------------------------------------------------------------
  describe('query pass-through', () => {
    it('forwards queries directly regardless of online status', done => {
      mockedGetState.mockReturnValue({ isOnline: false });
      const operation = makeOperation({
        query: MOCK_QUERY,
        operationName: 'GetItems',
      });
      const forward = makeForward();

      const observable = link.request(operation, forward);
      observable.subscribe({
        next(result) {
          expect(result.data).toEqual({ testData: true });
        },
        complete() {
          expect(forward).toHaveBeenCalledTimes(1);
          done();
        },
      });
    });
  });

  // -------------------------------------------------------------------------
  // Online pass-through
  // -------------------------------------------------------------------------
  describe('online pass-through', () => {
    it('forwards mutations normally when online', done => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'AddItem',
        variables: { input: { name: 'Apple' } },
      });
      const forward = makeForward({ addItem: { id: '1', name: 'Apple' } });

      const observable = link.request(operation, forward);
      observable.subscribe({
        next(result) {
          expect(result.data).toEqual({ addItem: { id: '1', name: 'Apple' } });
        },
        complete() {
          expect(forward).toHaveBeenCalledTimes(1);
          expect(queueStore.addMutation).not.toHaveBeenCalled();
          done();
        },
      });
    });
  });

  // -------------------------------------------------------------------------
  // Online network-error → queue (opt-in via context.localFirst)
  // -------------------------------------------------------------------------
  describe('online network-error interception (localFirst)', () => {
    const failingForward = (error: unknown): ApolloLink.ForwardFunction =>
      jest.fn(
        () =>
          new Observable<ApolloLink.Result>(observer => {
            observer.error(error);
          }),
      );

    it.each([
      [502, 'gateway-fault'],
      [503, 'gateway-fault'],
      [504, 'gateway-fault'],
      [500, 'server-fault'],
    ])('queues a localFirst mutation answered %i', async (status, reason) => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'DeleteItem',
        variables: { input: { id: 'item-1' } },
        context: { localFirst: true },
      });
      const forward = failingForward(
        new ServerError('HTTP', {
          response: new Response('', { status }),
          bodyText: '',
        }),
      );

      const queuedReason = await new Promise((resolve, reject) => {
        let seen: unknown;
        link.request(operation, forward).subscribe({
          next: result => {
            seen = result.extensions?.queuedReason;
          },
          error: reject,
          complete: () => resolve(seen),
        });
      });

      expect(queuedReason).toBe(reason);
      expect(queueStore.journal).toHaveBeenCalledTimes(1);
      expect(queueStore.handBack).toHaveBeenCalledTimes(1);
      expect(queueStore.addMutation).not.toHaveBeenCalled();
    });

    it('leaves a 4xx to surface on its own', done => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'DeleteItem',
        variables: { input: { id: 'item-1' } },
        context: { localFirst: true },
      });
      const refused = new ServerError('HTTP', {
        response: new Response('', { status: 400 }),
        bodyText: '',
      });

      link.request(operation, failingForward(refused)).subscribe({
        error(err) {
          expect(err).toBe(refused);
          expect(queueStore.addMutation).not.toHaveBeenCalled();
          done();
        },
      });
    });

    it('queues a write refused for a rate limit, and holds replays for its wait', async () => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'DeleteItem',
        variables: { input: { id: 'item-1' } },
        context: { localFirst: true },
      });
      const refused = new ServerError('HTTP', {
        response: new Response('', { status: 429 }),
        bodyText: JSON.stringify({
          errors: [
            {
              message: 'Rate limit exceeded',
              extensions: {
                code: TopLevelErrorCode.OperationRateLimited,
                retryAfter: 17,
              },
            },
          ],
        }),
      });

      const queuedReason = await new Promise((resolve, reject) => {
        let seen: unknown;
        link.request(operation, failingForward(refused)).subscribe({
          next: result => {
            seen = result.extensions?.queuedReason;
          },
          error: reject,
          complete: () => resolve(seen),
        });
      });

      expect(queuedReason).toBe('asked-to-wait');
      expect(queueStore.handBack).toHaveBeenCalledTimes(1);
      expect(queueManager.holdDrain).toHaveBeenCalledWith(17_000, 'DeleteItem');
    });

    // The API answers its refusals in `application/graphql-response+json`,
    // which the HTTP link passes on as an answer rather than an error.
    it.each([
      [
        "its operation's rate limit",
        { code: TopLevelErrorCode.OperationRateLimited },
        'DeleteItem',
      ],
      [
        "the client's rate limit",
        { code: TopLevelErrorCode.RateLimitExceeded, limiter: 'ip' },
        undefined,
      ],
      ['a shed', { code: TopLevelErrorCode.ServiceUnavailable }, undefined],
    ])(
      'queues a write whose answer is %s naming a wait',
      async (_why, extensions, heldOperation) => {
        mockedGetState.mockReturnValue({
          isOnline: true,
          user: { id: 'user-1' },
        });
        const operation = makeOperation({
          query: MOCK_MUTATION,
          operationName: 'DeleteItem',
          variables: { input: { id: 'item-1' } },
          context: { localFirst: true },
        });
        const refusedAnswer: ApolloLink.ForwardFunction = jest.fn(
          () =>
            new Observable<ApolloLink.Result>(observer => {
              observer.next({
                data: null,
                errors: [
                  {
                    message: 'Refused',
                    extensions: { ...extensions, retryAfter: 17 },
                  },
                ],
              });
              observer.complete();
            }),
        );

        const queuedReason = await new Promise((resolve, reject) => {
          let seen: unknown;
          link.request(operation, refusedAnswer).subscribe({
            next: result => {
              seen = result.extensions?.queuedReason;
            },
            error: reject,
            complete: () => resolve(seen),
          });
        });

        expect(queuedReason).toBe('asked-to-wait');
        expect(queueStore.handBack).toHaveBeenCalledTimes(1);
        expect(queueStore.answered).not.toHaveBeenCalled();
        expect(queueManager.holdDrain).toHaveBeenCalledWith(
          17_000,
          heldOperation,
        );
      },
    );

    it('queues a write sent inside a wait the API asked for without sending it', async () => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        user: { id: 'user-1' },
      });
      (queueManager.drainHoldMs as jest.Mock).mockReturnValueOnce(9_000);
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'DeleteItem',
        variables: { input: { id: 'item-1' } },
        context: { localFirst: true },
      });
      const forward = makeForward();

      const queuedReason = await new Promise((resolve, reject) => {
        let seen: unknown;
        link.request(operation, forward).subscribe({
          next: result => {
            seen = result.extensions?.queuedReason;
          },
          error: reject,
          complete: () => resolve(seen),
        });
      });

      expect(queuedReason).toBe('asked-to-wait');
      expect(forward).not.toHaveBeenCalled();
      expect(queueStore.addMutation).toHaveBeenCalledTimes(1);
      expect(queueManager.drainHoldMs).toHaveBeenCalledWith('DeleteItem');
      expect(queueManager.requestDrain).toHaveBeenCalledWith(9_000);
    });

    it('queues a localFirst mutation when online and the request fails with a network error', done => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'DeleteItem',
        variables: { input: { id: 'item-1' } },
        context: { localFirst: true },
      });
      const forward = failingForward(
        new NetworkRequestError('Network request failed'),
      );

      let sawQueued = false;
      link.request(operation, forward).subscribe({
        next(result) {
          // The 'network-error' reason is load-bearing: networkStatusLink only
          // counts THIS flavor of queued result as a breaker failure.
          sawQueued =
            result.extensions?.queued === true &&
            result.extensions?.queuedReason === 'network-error';
        },
        error(err) {
          done(new Error(`should not error — should queue instead: ${err}`));
        },
        complete() {
          expect(sawQueued).toBe(true);
          expect(queueStore.handBack).toHaveBeenCalledTimes(1);
          const queued = (queueStore.journal as jest.Mock).mock.calls[0][0];
          expect(queued.operationName).toBe('DeleteItem');
          done();
        },
      });
    });

    it('persists only the allowlisted context key (localFirst) and drops everything else', done => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        user: { id: 'user-1' },
      });
      // The live Apollo operation context carries client internals that must
      // not be persisted: functions vanish under JSON serialization and a
      // circular value would make the MMKV write throw, losing the enqueue.
      // Idempotency rides on the stored pending write's id, not on the context,
      // so only localFirst survives here.
      const circular: Record<string, unknown> = {};
      circular.self = circular;
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'AdjustItem',
        variables: { input: { itemId: 'item-1' } },
        context: {
          localFirst: true,
          operationId: 'op-1',
          cache: circular,
          fetchOptions: () => undefined,
        },
      });
      const forward = failingForward(
        new NetworkRequestError('Network request failed'),
      );

      link.request(operation, forward).subscribe({
        complete() {
          const queued = (queueStore.journal as jest.Mock).mock.calls[0][0];
          expect(queued.context).toEqual({ localFirst: true });
          done();
        },
      });
    });

    describe('a write answered online', () => {
      const answering = (): ApolloLink.ForwardFunction =>
        jest.fn(
          () =>
            new Observable<ApolloLink.Result>(observer => {
              observer.next({ data: { addItem: { id: 'item-1' } } });
              observer.complete();
            }),
        );
      const localFirst = () => {
        mockedGetState.mockReturnValue({
          isOnline: true,
          user: { id: 'user-1' },
        });
        return makeOperation({
          query: MOCK_MUTATION,
          operationName: 'AddItem',
          variables: { input: { name: 'Apple' } },
          context: { localFirst: true },
        });
      };

      it('is saved before it is sent, and let go on the answer', done => {
        const operation = localFirst();
        const forward = jest.fn(() => {
          expect(queueStore.journal).toHaveBeenCalledTimes(1);
          expect(queueStore.answered).not.toHaveBeenCalled();
          return answering()(operation);
        });

        link.request(operation, forward).subscribe({
          complete() {
            expect(queueStore.answered).toHaveBeenCalledWith('test-uuid');
            expect(queueStore.handBack).not.toHaveBeenCalled();
            done();
          },
        });
      });

      it('is let go when the answer is a refusal', done => {
        const refused = new Error('Bad request');

        link.request(localFirst(), failingForward(refused)).subscribe({
          error() {
            expect(queueStore.answered).toHaveBeenCalledWith('test-uuid');
            done();
          },
        });
      });

      it('still goes when it cannot be saved, and the counter says so', done => {
        (queueStore.journal as jest.Mock).mockReturnValueOnce(false);
        const forward = answering();

        link.request(localFirst(), forward).subscribe({
          complete() {
            expect(forward).toHaveBeenCalledTimes(1);
            expect(queueStore.answered).not.toHaveBeenCalled();
            expect(Telemetry.increment).toHaveBeenCalledWith(
              'offline_queue_journal_failed_total',
              1,
              { operation: 'AddItem' },
            );
            done();
          },
        });
      });

      it('still goes when saving throws', done => {
        (queueStore.journal as jest.Mock).mockImplementationOnce(() => {
          throw new Error('storage full');
        });
        const forward = answering();

        link.request(localFirst(), forward).subscribe({
          complete() {
            expect(forward).toHaveBeenCalledTimes(1);
            done();
          },
        });
      });

      it('goes back to the queue if the send is torn down unanswered', () => {
        const forward: ApolloLink.ForwardFunction = jest.fn(
          () => new Observable<ApolloLink.Result>(() => undefined),
        );

        link.request(localFirst(), forward).subscribe().unsubscribe();

        expect(queueStore.handBack).toHaveBeenCalledWith('test-uuid');
      });
    });

    it('propagates the error (current behavior) when localFirst is NOT set', done => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'DeleteItem',
        variables: { input: { id: 'item-1' } },
        // no localFirst
      });
      const forward = failingForward(
        new NetworkRequestError('Network request failed'),
      );

      link.request(operation, forward).subscribe({
        error(err) {
          expect((err as Error).message).toBe('Network request failed');
          expect(queueStore.addMutation).not.toHaveBeenCalled();
          done();
        },
      });
    });

    it('propagates a non-network (validation) error even with localFirst — does NOT queue', done => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: UpdateItemDocument,
        operationName: operationNameOf(UpdateItemDocument),
        variables: { input: { id: 'item-1' } },
        context: { localFirst: true },
      });
      const forward = failingForward(
        new Error('Validation failed: name required'),
      );

      link.request(operation, forward).subscribe({
        error(err) {
          expect((err as Error).message).toContain('Validation failed');
          expect(queueStore.addMutation).not.toHaveBeenCalled();
          done();
        },
      });
    });

    it('passes a successful localFirst mutation through without queuing', done => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: UpdateItemDocument,
        operationName: operationNameOf(UpdateItemDocument),
        variables: { input: { id: 'item-1' } },
        context: { localFirst: true },
      });
      const forward = makeForward({ updateItem: { id: 'item-1' } });

      link.request(operation, forward).subscribe({
        next(result) {
          expect(result.data).toEqual({ updateItem: { id: 'item-1' } });
        },
        complete() {
          expect(queueStore.addMutation).not.toHaveBeenCalled();
          done();
        },
      });
    });
  });

  // -------------------------------------------------------------------------
  // Offline interception
  // -------------------------------------------------------------------------
  describe('an online write behind an undelivered one', () => {
    const undelivered = queueStore.getUndeliveredIds as jest.Mock;
    const online = () =>
      mockedGetState.mockReturnValue({
        isOnline: true,
        user: { id: 'user-1' },
      });
    const send = (input: Record<string, unknown>) =>
      makeOperation({
        query: UpdateShoppingListItemDocument,
        operationName: operationNameOf(UpdateShoppingListItemDocument),
        variables: { input },
        context: { localFirst: true },
      });

    it.each([
      { how: 'names', named: 'item-1', raised: [] },
      { how: 'raises without naming', named: 'recipe-1', raised: ['item-1'] },
    ])('queues behind an undelivered write that $how its row', row => {
      online();
      undelivered.mockReturnValueOnce(new Set([row.named]));
      (queueStore.getPendingWrites as jest.Mock).mockReturnValueOnce([
        { id: 'earlier' },
      ]);
      const operation = send({ id: 'item-1', name: 'Oat milk' });
      jest
        .spyOn(pendingWritesOf(operation.client.cache), 'raisedBy')
        .mockImplementation(id => (id === 'earlier' ? row.raised : []));
      const forward = makeForward();
      const results: ApolloLink.Result[] = [];

      link
        .request(operation, forward)
        .subscribe(result => results.push(result));

      expect(results.map(result => result.extensions)).toEqual([
        { queued: true, queuedReason: 'behind-queued' },
      ]);
      expect(forward).not.toHaveBeenCalled();
      expect(queueStore.addMutation).toHaveBeenCalledTimes(1);
      expect(queueManager.drainAfterPass).toHaveBeenCalledTimes(1);
    });

    it('queues behind a write that mints the parent it names', done => {
      online();
      undelivered.mockReturnValueOnce(new Set(['list-1']));
      const forward = makeForward();

      link
        .request(send({ id: 'item-1', shoppingListId: 'list-1' }), forward)
        .subscribe({
          complete() {
            expect(forward).not.toHaveBeenCalled();
            expect(queueStore.addMutation).toHaveBeenCalledTimes(1);
            done();
          },
        });
    });

    it('sends a write that names no undelivered row', done => {
      online();
      undelivered.mockReturnValueOnce(new Set(['item-2']));
      const forward = makeForward();

      link.request(send({ id: 'item-1' }), forward).subscribe({
        complete() {
          expect(forward).toHaveBeenCalledTimes(1);
          expect(queueStore.addMutation).not.toHaveBeenCalled();
          done();
        },
      });
    });
  });

  describe('a write with a local write', () => {
    const offline = () =>
      mockedGetState.mockReturnValue({
        isOnline: false,
        user: { id: 'user-1' },
      });
    const send = (
      cache: ReturnType<typeof makeCache>,
      pendingWriteId: string,
    ) =>
      makeOperation({
        query: MOCK_MUTATION,
        operationName: 'AddItem',
        variables: { input: { name: 'Apple' } },
        context: { localFirst: true, pendingWriteId },
        cache,
      });

    it('queues the write with its id and captured inputs', () => {
      offline();
      const cache = makeCache();
      const write = pendingWritesOf(cache).begin(MOCK_MUTATION, {
        input: { name: 'Apple' },
      });

      link.request(send(cache, write.id), makeForward()).subscribe();

      expect(queueStore.addMutation).toHaveBeenCalledWith(
        expect.objectContaining({
          pendingWrite: { id: write.id, inputs: {} },
        }),
      );
    });

    // A check-in learns its store only when it is sent, so the order is read
    // off the variables that leave, never those it began with.
    const sendOrdered = (cache: ReturnType<typeof makeCache>) => {
      const write = pendingWritesOf(cache).begin(MOCK_MUTATION, {
        input: { name: 'Apple' },
      });
      return makeOperation({
        query: MOCK_MUTATION,
        operationName: 'AddItem',
        variables: { input: { name: 'Apple', order: 'list-1' } },
        context: { localFirst: true, pendingWriteId: write.id },
        cache,
      });
    };

    it('queues the write with the order it keeps', () => {
      offline();

      link.request(sendOrdered(makeCache()), makeForward()).subscribe();

      expect(queueStore.addMutation).toHaveBeenCalledWith(
        expect.objectContaining({ orderedBy: 'list-1' }),
      );
    });

    it('queues an online write behind one that keeps its order', () => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        user: { id: 'user-1' },
      });
      (queueStore.getUndeliveredIds as jest.Mock).mockReturnValueOnce(
        new Set(['list-1']),
      );
      const forward = makeForward();

      link.request(sendOrdered(makeCache()), forward).subscribe();

      expect(forward).not.toHaveBeenCalled();
      expect(queueStore.addMutation).toHaveBeenCalledTimes(1);
    });

    it('drops the layer of a write the enqueue superseded', () => {
      offline();
      const cache = makeCache();
      const pending = pendingWritesOf(cache);
      (generateId as jest.Mock)
        .mockReturnValueOnce('first')
        .mockReturnValueOnce('second');
      const first = pending.begin(MOCK_MUTATION, { input: { name: 'Apple' } });
      const second = pending.begin(MOCK_MUTATION, { input: { name: 'Pear' } });
      (queueStore.getQueuedWriteIds as jest.Mock).mockReturnValue(
        new Set([first.id]),
      );
      link.request(send(cache, first.id), makeForward()).subscribe();

      (queueStore.getQueuedWriteIds as jest.Mock).mockReturnValue(
        new Set([second.id]),
      );
      link.request(send(cache, second.id), makeForward()).subscribe();

      expect(pending.get(first.id)).toBeUndefined();
      expect(pending.get(second.id)).toBeDefined();
    });
  });

  describe('offline interception', () => {
    // The queue is durable at enqueue, so the cache row it replays against must
    // be too: a kill before a deferred save relaunched with no row.
    it('writes the owed cache save in the same step that queues the write', done => {
      mockedGetState.mockReturnValue({
        isOnline: false,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: operationNameOf(MOCK_MUTATION),
        context: { localFirst: true },
      });

      link.request(operation, makeForward()).subscribe({
        complete() {
          expect(queueStore.addMutation).toHaveBeenCalledTimes(1);
          done();
        },
      });
    });

    // The replay may run after the reference data has renamed or retired the
    // unit, so the symbol its reference restates is read now.
    it('records the unit symbols the replay reads when it queues', done => {
      mockedGetState.mockReturnValue({
        isOnline: false,
        user: { id: 'user-1' },
      });
      seedDevice(theReference({ units: [{ id: 'unit-1', symbol: 'tbsp' }] }));
      const cache = makeCache();
      const operation = makeOperation({
        query: UpdateShoppingListItemDocument,
        operationName: operationNameOf(UpdateShoppingListItemDocument),
        variables: {
          input: {
            id: 'row-1',
            version: 3,
            quantity: '2',
            unit: { id: 'unit-1' },
          },
        },
        context: { localFirst: true },
        cache,
      });

      link.request(operation, makeForward()).subscribe({
        complete() {
          expect(
            jest.mocked(queueStore.addMutation).mock.calls[0]?.[0].replayInputs,
          ).toEqual({ 'unit:unit-1': 'tbsp' });
          done();
        },
      });
    });

    it('queues a localFirst mutation when offline without hitting the network', done => {
      mockedGetState.mockReturnValue({
        isOnline: false,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'AddItem',
        variables: { input: { name: 'Apple' } },
        context: { localFirst: true },
      });
      const forward = makeForward();

      const observable = link.request(operation, forward);
      observable.subscribe({
        next(result) {
          // The hook's own pre-fired cache write provides the UI change; the
          // queued result carries each top-level field as null plus the
          // `queued` marker.
          expect(result.data).toEqual({ addItem: null });
          expect(result.extensions).toEqual({
            queued: true,
            queuedReason: 'offline',
          });
        },
        complete() {
          // Should NOT have forwarded to the network
          expect(forward).not.toHaveBeenCalled();
          // Should have queued the mutation
          expect(queueStore.addMutation).toHaveBeenCalledTimes(1);
          const queued = (queueStore.addMutation as jest.Mock).mock.calls[0][0];
          expect(queued.operationName).toBe('AddItem');
          expect(queued.userId).toBe('user-1');
          done();
        },
      });
    });

    it('queues a localFirst mutation, returns null-field data', done => {
      mockedGetState.mockReturnValue({
        isOnline: false,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'AddItem',
        context: { localFirst: true },
      });
      const forward = makeForward();

      const observable = link.request(operation, forward);
      observable.subscribe({
        next(result) {
          // Each top-level mutation field is emitted as null so Apollo's result
          // write doesn't warn "Missing field"; the classifier reads a null
          // payload field as queued.
          expect(result.data).toEqual({ addItem: null });
          expect(result.extensions).toEqual({
            queued: true,
            queuedReason: 'offline',
          });
        },
        complete() {
          expect(forward).not.toHaveBeenCalled();
          expect(queueStore.addMutation).toHaveBeenCalledTimes(1);
          done();
        },
      });
    });

    it('queues a Sync*-mapped operation even WITHOUT localFirst (idempotent replay)', done => {
      mockedGetState.mockReturnValue({
        isOnline: false,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: UpdatePantryItemDocument,
        operationName: operationNameOf(UpdatePantryItemDocument),
        variables: { input: { id: 'item-1', quantity: 2 } },
        // no localFirst — allowlisted via SYNC_REGISTRY
      });
      const forward = makeForward();

      link.request(operation, forward).subscribe({
        next(result) {
          expect(result.extensions).toEqual({
            queued: true,
            queuedReason: 'offline',
          });
        },
        complete() {
          expect(forward).not.toHaveBeenCalled();
          expect(queueStore.addMutation).toHaveBeenCalledTimes(1);
          done();
        },
      });
    });

    it('refuses a write that needs the server, and asks the probe to check now', done => {
      mockedGetState.mockReturnValue({
        isOnline: false,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: CreateRecipeReviewDocument,
        operationName: operationNameOf(CreateRecipeReviewDocument),
        variables: { input: { rating: 5 } },
        // no localFirst, no Sync* mapping → online-only
      });
      const forward = makeForward();

      link.request(operation, forward).subscribe({
        next() {
          done(new Error('should not emit a result'));
        },
        error(err) {
          // The hook's error path shows an honest failure; nothing replays later.
          // It is the named OfflineRejectedError, never a network failure: the
          // breaker and telemetry skip it, since it never touched the wire.
          expect(err).toBeInstanceOf(OfflineRejectedError);
          expect(isOfflineRejectedError(err)).toBe(true);
          expect(isNetworkError(err)).toBe(false);
          expect((err as Error).message).toContain('CreateRecipeReview');
          expect(forward).not.toHaveBeenCalled();
          expect(queueStore.addMutation).not.toHaveBeenCalled();
          expect(apiReachabilityBreaker.checkNow).toHaveBeenCalledTimes(1);
          done();
        },
      });
    });

    it('errors when offline with no authenticated user', done => {
      mockedGetState.mockReturnValue({
        isOnline: false,
        user: null,
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'AddItem',
        context: { localFirst: true },
      });
      const forward = makeForward();

      const observable = link.request(operation, forward);
      observable.subscribe({
        error(err) {
          expect(err.message).toBe(
            'Cannot queue mutation: No authenticated user',
          );
          expect(queueStore.addMutation).not.toHaveBeenCalled();
          done();
        },
      });
    });
  });

  // -------------------------------------------------------------------------
  // Never-queue operations
  // -------------------------------------------------------------------------
  // -------------------------------------------------------------------------
  // API unreachable while online (reachability circuit breaker open)
  // -------------------------------------------------------------------------
  describe('api-unreachable interception (apiReachable === false)', () => {
    it('queues a localFirst mutation immediately, without firing a doomed request', done => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        apiReachable: false,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'AddItem',
        variables: { input: { name: 'Apple' } },
        context: { localFirst: true },
      });
      const forward = makeForward();

      link.request(operation, forward).subscribe({
        next(result) {
          expect(result.extensions).toEqual({
            queued: true,
            queuedReason: 'api-unreachable',
          });
        },
        complete() {
          expect(forward).not.toHaveBeenCalled();
          expect(queueStore.addMutation).toHaveBeenCalledTimes(1);
          done();
        },
      });
    });

    it('refuses a write that needs the server, without sending it, while the API is down on working Wi-Fi', done => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        apiReachable: false,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'AddItem',
        variables: { input: { name: 'Apple' } },
        // no localFirst
      });
      const forward = makeForward();

      link.request(operation, forward).subscribe({
        error(err) {
          expect(err).toBeInstanceOf(OfflineRejectedError);
          expect(forward).not.toHaveBeenCalled();
          expect(queueStore.addMutation).not.toHaveBeenCalled();
          expect(apiReachabilityBreaker.checkNow).toHaveBeenCalledTimes(1);
          done();
        },
      });
    });

    it('queues a Sync*-mapped operation WITHOUT localFirst (matches the offline allowlist)', done => {
      mockedGetState.mockReturnValue({
        isOnline: true,
        apiReachable: false,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: UpdatePantryItemDocument,
        operationName: operationNameOf(UpdatePantryItemDocument),
        variables: { input: { id: 'item-1', quantity: 2 } },
        // no localFirst — allowlisted via SYNC_REGISTRY, same as the offline path
      });
      const forward = makeForward();

      link.request(operation, forward).subscribe({
        next(result) {
          expect(result.extensions).toEqual({
            queued: true,
            queuedReason: 'api-unreachable',
          });
        },
        complete() {
          expect(forward).not.toHaveBeenCalled();
          expect(queueStore.addMutation).toHaveBeenCalledTimes(1);
          done();
        },
      });
    });
  });

  describe('never-queue operations', () => {
    it('forwards a token refresh even when offline', done => {
      mockedGetState.mockReturnValue({
        isOnline: false,
        user: { id: 'user-1' },
      });
      const opName = operationNameOf(RefreshTokenDocument);
      const operation = makeOperation({
        query: RefreshTokenDocument,
        operationName: opName,
      });
      const forward = makeForward({ [opName.toLowerCase()]: { ok: true } });

      link.request(operation, forward).subscribe({
        complete() {
          expect(forward).toHaveBeenCalledTimes(1);
          expect(queueStore.addMutation).not.toHaveBeenCalled();
          done();
        },
      });
    });

    [LoginDocument, RegisterDocument, VerifyEmailDocument].forEach(document => {
      const opName = operationNameOf(document);

      it(`forwards ${opName} online, never queuing it`, done => {
        mockedGetState.mockReturnValue({
          isOnline: true,
          apiReachable: true,
          user: null,
        });
        const operation = makeOperation({
          query: document,
          operationName: opName,
        });
        const forward = makeForward({ [opName.toLowerCase()]: { ok: true } });

        link.request(operation, forward).subscribe({
          complete() {
            expect(forward).toHaveBeenCalledTimes(1);
            expect(queueStore.addMutation).not.toHaveBeenCalled();
            done();
          },
        });
      });

      it(`refuses ${opName} offline as needing the server for identity`, done => {
        mockedGetState.mockReturnValue({ isOnline: false, user: null });
        const operation = makeOperation({
          query: document,
          operationName: opName,
        });
        const forward = makeForward();

        link.request(operation, forward).subscribe({
          error(err) {
            expect(err).toBeInstanceOf(OfflineRejectedError);
            expect(err).toHaveProperty('needs', 'identity');
            expect(forward).not.toHaveBeenCalled();
            done();
          },
        });
      });
    });
  });

  // -------------------------------------------------------------------------
  // skipQueueLink context
  // -------------------------------------------------------------------------
  describe('skipQueueLink context', () => {
    it('forwards mutation directly when skipQueueLink is set', done => {
      mockedGetState.mockReturnValue({
        isOnline: false,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'AddItem',
        context: { skipQueueLink: true },
      });
      const forward = makeForward();

      const observable = link.request(operation, forward);
      observable.subscribe({
        complete() {
          expect(forward).toHaveBeenCalledTimes(1);
          expect(queueStore.addMutation).not.toHaveBeenCalled();
          done();
        },
      });
    });
  });

  describe('capacity rejection withdraws the write that already landed', () => {
    // The house pattern writes the cache permanently and THEN fires. A refused
    // enqueue therefore leaves the change on screen, in the persisted cache, with
    // no queue entry and no drain that will ever carry it — the one way this
    // system could diverge from the server silently and permanently.
    const { QueueCapacityError } = require('../types');

    beforeEach(() => {
      jest.clearAllMocks();
      (queueStore.addMutation as jest.Mock).mockImplementation(() => {
        throw new QueueCapacityError();
      });
    });

    afterEach(() => {
      (queueStore.addMutation as jest.Mock).mockReset();
    });

    it('withdraws the local change and surfaces the error', done => {
      mockedGetState.mockReturnValue({
        isOnline: false,
        user: { id: 'user-1' },
      });
      const operation = makeOperation({
        query: MOCK_MUTATION,
        operationName: 'AddItem',
        variables: { input: { name: 'Apple' } },
        context: { localFirst: true },
      });

      link.request(operation, makeForward()).subscribe({
        next() {
          done(new Error('a refused enqueue must not report success'));
        },
        error(error) {
          expect(error).toBeInstanceOf(QueueCapacityError);
          expect(queueManager.withdrawUnqueueableWrite).toHaveBeenCalledWith(
            expect.objectContaining({ operationName: 'AddItem' }),
            expect.objectContaining({ retryable: false }),
          );
          done();
        },
      });
    });
  });
});
