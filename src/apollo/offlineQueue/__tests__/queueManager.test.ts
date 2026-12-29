import { Kind } from 'graphql';
import { CombinedGraphQLErrors, ServerError } from '@apollo/client/errors';
import type { StoreObject } from '@apollo/client';
import { QueueManager } from '../queueManager';
import { noteCleanAnswer } from '../serverAnswers';
import { queueStore } from '../queueStore';
import { useStore } from '#store';
import type { QueuedMutation, QueueError, ProcessingResult } from '../types';
import type { QueueStore } from '../queueStore';
import { QueueStatus } from '../types';
import {
  classifyError as classifyErrorFn,
  calculateRetryDelay,
  ReplayRejectedError,
} from '../queueErrorPolicy';
import { makeCache } from '#apollo/cache';
import {
  AddedContext,
  ErrorCode,
  type MealPlanItem,
} from '#graphql/generated/schemaTypes';
import { Telemetry } from '#services/telemetry';
import { SessionError } from '#apollo/utils/sessionError';
import { TimeoutError } from '#utils/errors/timeoutError';
import { operationNameOf } from '#apollo/utils/documentOperation';
import type { MockDataFor } from '#/test-utils/apolloMockProvider';
import { queuedMutationFor } from '#/test-utils/queuedMutation';
import {
  AddRecipeToFavoritesDocument,
  CreateRecipeDocument,
  ForkRecipeDocument,
  MarkRecipeAsCookedDocument,
} from '#features/recipes/graphql/recipe.generated';
import {
  CreateMealPlanItemDocument,
  UpdateMealPlanItemDocument,
} from '#features/mealPlan/graphql/mealPlan.generated';
import { CreateStoreDocument } from '#features/catalog/hooks/useCreateStore.generated';
import {
  AddItemToShoppingListDocument,
  CreateShoppingListDocument,
  RemoveItemFromShoppingListDocument,
  UpdateShoppingListDocument,
  UpdateShoppingListItemDocument,
} from '#features/shoppingList/graphql/shoppingList.generated';
import { CreatePantryDocument } from '#entities/pantryItem/pantryWrites.generated';
import {
  AdjustPantryItemQuantityDocument,
  CreatePantryItemDocument,
  DeletePantryItemDocument,
  UpdatePantryItemDocument,
  UpdatePantryItemQuantityDocument,
} from '#features/pantry/graphql/pantry.generated';
import { OpenPantryItemBatchDocument } from '#entities/pantryItem/pantryItemWrites.generated';
import {
  CreateHomeDocument,
  UpdateHomeDocument,
} from '#operations/home/home.generated';
import { NetworkRequestError } from '#utils/errors/networkRequestError';
import { RecordPantryStockCheckDocument } from '#features/pantry/hooks/useStockCheck.generated';
import { CreateReceiptCheckInDocument } from '#features/receipts/hooks/useReceiptCheckIn.generated';
import { useReceiptDraftStore } from '#features/receipts/store/receiptDraftStore';
import { forgetDeviceProfile, storeDeviceProfile } from '#store/deviceProfile';
import { seedDraft } from '#features/receipts/__tests__/helpers/receiptFixtures';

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

/** A non-2xx response as Apollo 4 throws it. */
const serverError = (status: number) =>
  new ServerError('Response not successful', {
    response: new Response('', { status }),
    bodyText: '',
  });

/** RN's fetch rejecting a request that never got an answer. */
const fetchFailure = () => new NetworkRequestError('Network request failed');

// Mock the Apollo client
const mockClient = {
  mutate: jest.fn(),
  cache: {
    readFragment: jest.fn(),
    identify: jest.fn((obj: StoreObject) => `${obj.__typename}:${obj.id}`),
    extract: jest.fn(() => ({})),
  },
};
jest.mock('#apollo/clientRegistry', () => ({
  getApolloClient: () => mockClient,
  requireApolloClient: () => mockClient,
  registerApolloClient: jest.fn(),
  clearApolloClient: jest.fn(),
}));

const mockPendingWrites = {
  raisedBy: jest.fn<string[], [string]>(() => []),
  confirm: jest.fn(),
  conflictOf: jest.fn(),
  drop: jest.fn(),
  reopen: jest.fn(),
  restore: jest.fn(),
  sendPolicyOf: jest.fn(() => ({})),
};
jest.mock('#apollo/pendingWrites/pendingWrites', () => ({
  pendingWritesOf: () => mockPendingWrites,
}));

// Mock queueStore
jest.mock('../queueStore', () => ({
  queueStore: {
    getPendingMutationsForUser: jest.fn(() => []),
    getPendingWrites: jest.fn(() => []),
    resetProcessingToPending: jest.fn(() => 0),
    expireStalePending: jest.fn(() => []),
    updateMutation: jest.fn(() => true),
    narrow: jest.fn(() => true),
    removeMutation: jest.fn(() => true),
    incrementRetry: jest.fn(() => true),
    markMutationFailed: jest.fn(() => true),
    cleanupTerminal: jest.fn(() => []),
    getRefusedRows: jest.fn(() => new Map<string, string>()),
    revivePendingAuthErrors: jest.fn(() => 0),
    clearQueueForUser: jest.fn(() => 0),
    keepOnlyUser: jest.fn(),
    getCurrentUserId: jest.fn((): string | null => 'user-1'),
    setCurrentUserId: jest.fn(),
    clearCurrentUserId: jest.fn(),
    getQueueStats: jest.fn(() => ({
      total: 0,
      pending: 0,
      processing: 0,
      failed: 0,
      authErrors: 0,
    })),
    getMutationsForUser: jest.fn(() => []),
    invalidateCache: jest.fn(),
  },
}));

// Mock generateId
jest.mock('#utils/generateId', () => ({
  generateId: jest.fn(() => 'gen-id'),
}));

// Telemetry uses the shared mock from `src/services/telemetry/__mocks__/`
// (applied globally in jest.setup.js). A partial factory here would list only
// the handful of methods the manager reaches for today, so adding one more
// breaks this suite with "Telemetry.debug is not a function".

// Mock the token refresh used on auth errors (dynamically imported by the
// manager). Default: refresh fails (returns undefined) — individual tests
// override with mockResolvedValue('new-token').
jest.mock('../refreshUnitVocabulary', () => ({
  refreshUnitVocabulary: jest.fn(),
}));
const { refreshUnitVocabulary } = jest.requireMock('../refreshUnitVocabulary');

// Mock persisted optimistic-field storage — replay success/convergence must
// clear entries so restoration can't re-apply stale values.

// Mock the logger
const mockedGetState = useStore.getState as jest.Mock;

/** Build a test QueuedMutation */
function makeMutation(overrides: Partial<QueuedMutation> = {}): QueuedMutation {
  return {
    id: `mut-${Math.random().toString(36).slice(2, 8)}`,
    userId: 'user-1',
    operationName: 'TestMutation',
    mutation: { kind: Kind.DOCUMENT, definitions: [] },
    variables: {},
    status: QueueStatus.PENDING,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    retryCount: 0,
    maxRetries: 3,
    requiresAuth: true,
    ...overrides,
  };
}

const realCache = makeCache();

/**
 * A normalized-cache fixture keyed exactly as the real cache keys entities.
 *
 * These were hand-written `Type:id` strings, which matched what
 * `findCachedTypename` looks for and so passed — while the app, whose type
 * policies spelled out `keyFields: ['id']`, actually wrote
 * `Type:{"id":"..."}`. The fixture and the lookup agreed with each other and
 * both disagreed with production, so the tests could not see that the cleanup
 * they cover never ran. Building keys through the real cache is what makes the
 * next such divergence fail here.
 */
const normalizedFixture = (
  entities: Array<{ __typename: string; id: string } & Record<string, unknown>>,
): Record<string, unknown> =>
  Object.fromEntries(
    entities.map(entity => {
      const key = realCache.identify({
        __typename: entity.__typename,
        id: entity.id,
      });
      if (!key) {
        throw new Error(`Cache does not normalize ${entity.__typename}`);
      }
      return [key, entity];
    }),
  );

describe('QueueManager', () => {
  let manager: QueueManager;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    manager = new QueueManager({
      retryDelayMs: 10, // Fast retries for tests
      processingTimeoutMs: 5000,
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  // -------------------------------------------------------------------------
  // processQueue
  // -------------------------------------------------------------------------
  describe('processQueue', () => {
    it('skips processing when no user is authenticated', async () => {
      mockedGetState.mockReturnValue({
        user: null,
        accessToken: null,
        isOnline: true,
      });

      await manager.processQueue();

      expect(queueStore.getPendingMutationsForUser).not.toHaveBeenCalled();
    });

    it('skips processing when offline', async () => {
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: false,
      });

      await manager.processQueue();

      expect(queueStore.getPendingMutationsForUser).not.toHaveBeenCalled();
    });

    it('skips processing when no access token', async () => {
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: null,
        isOnline: true,
      });

      await manager.processQueue();

      expect(queueStore.getPendingMutationsForUser).not.toHaveBeenCalled();
    });

    it('completes when queue is empty', async () => {
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([]);

      await manager.processQueue();

      expect(queueStore.getPendingMutationsForUser).toHaveBeenCalledWith(
        'user-1',
      );
      // Cleanup runs even with nothing pending: a queue holding only terminal
      // entries has no pending work to trigger a pass, so gating cleanup on
      // pending work would leave it never cleaned.
      expect(queueStore.cleanupTerminal).toHaveBeenCalled();
    });

    it('refreshes a deferred token before collecting pending work, and settles it', async () => {
      const { proactiveTokenRefresh } = require('../../links/refreshToken');
      const setNeedsTokenRefresh = jest.fn();
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
        needsTokenRefresh: true,
        setNeedsTokenRefresh,
      });
      (proactiveTokenRefresh as jest.Mock).mockResolvedValueOnce('new-token');
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([]);

      await manager.processQueue();

      expect(proactiveTokenRefresh).toHaveBeenCalledTimes(1);
      expect(setNeedsTokenRefresh).toHaveBeenCalledWith(false);
      expect(queueStore.getPendingMutationsForUser).toHaveBeenCalledWith(
        'user-1',
      );
    });

    it('sends nothing while a deferred token refresh fails', async () => {
      const { proactiveTokenRefresh } = require('../../links/refreshToken');
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
        needsTokenRefresh: true,
        setNeedsTokenRefresh: jest.fn(),
      });
      (proactiveTokenRefresh as jest.Mock).mockResolvedValueOnce(null);

      await manager.processQueue();

      expect(queueStore.getPendingMutationsForUser).not.toHaveBeenCalled();
    });

    it('recovers stranded PROCESSING entries before collecting pending work', async () => {
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([]);

      await manager.processQueue();

      expect(queueStore.resetProcessingToPending).toHaveBeenCalledWith(
        'user-1',
      );
      // Reset happens before the pending snapshot so recovered entries join
      // this drain.
      const resetOrder = (queueStore.resetProcessingToPending as jest.Mock).mock
        .invocationCallOrder[0];
      const collectOrder = (queueStore.getPendingMutationsForUser as jest.Mock)
        .mock.invocationCallOrder[0];
      expect(resetOrder).toBeLessThan(collectOrder!);
    });

    it('prevents concurrent processing', async () => {
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([]);

      // Start two concurrent processQueue calls
      const p1 = manager.processQueue();
      const p2 = manager.processQueue();

      await Promise.all([p1, p2]);

      // getPendingMutationsForUser should only be called once (second call returns early)
      expect(queueStore.getPendingMutationsForUser).toHaveBeenCalledTimes(1);
    });

    // `queueLink` requests a drain after every successful response, so the idle
    // path runs constantly. At `warn` these breadcrumbs were 96% of ALL
    // production log volume (896 of 929 lines over two days) and buried the 18
    // real errors. Production's floor is `warn`, so the level IS the contract:
    // an idle drain must be silent there and a drain with work must not be.
    describe('drain log levels', () => {
      const authedOnline = () =>
        mockedGetState.mockReturnValue({
          user: { id: 'user-1' },
          accessToken: 'token',
          isOnline: true,
        });

      it('says nothing at warn when the queue is idle', async () => {
        authedOnline();
        (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue(
          [],
        );

        await manager.processQueue();

        expect(Telemetry.warn).not.toHaveBeenCalled();
        // The trace survives in development, where the floor is `debug`.
        expect(Telemetry.debug).toHaveBeenCalledWith('Queue drain invoked');
        expect(Telemetry.debug).toHaveBeenCalledWith('Queue drain started');
        expect(Telemetry.debug).toHaveBeenCalledWith(
          'Queue drain found no pending mutations',
        );
        // Volume is carried by counters, which no log floor can filter.
        expect(Telemetry.increment).toHaveBeenCalledWith(
          'offline_queue_drain_started_total',
          1,
        );
        expect(Telemetry.gauge).toHaveBeenCalledWith('offline_queue_depth', 0);
      });

      it('logs at warn when a drain actually has work to replay', async () => {
        authedOnline();
        (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
          makeMutation({ id: 'm1' }),
          makeMutation({ id: 'm2' }),
        ]);
        mockClient.mutate.mockResolvedValue({ data: {} });

        await manager.processQueue();

        expect(Telemetry.warn).toHaveBeenCalledWith(
          'Queue drain replaying pending mutations',
          { count: 2 },
        );
      });

      it('times a drain that had writes to send, and no idle one', async () => {
        authedOnline();
        (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue(
          [],
        );
        await manager.processQueue();
        expect(Telemetry.histogram).not.toHaveBeenCalledWith(
          'offline_queue_drain_ms',
          expect.anything(),
        );

        (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
          makeMutation({ id: 'm1' }),
        ]);
        mockClient.mutate.mockResolvedValue({ data: {} });
        await manager.processQueue();

        expect(Telemetry.histogram).toHaveBeenCalledWith(
          'offline_queue_drain_ms',
          expect.any(Number),
        );
      });

      it('keeps a signed-out drain below warn', async () => {
        mockedGetState.mockReturnValue({
          user: null,
          accessToken: null,
          isOnline: true,
        });

        await manager.processQueue();

        expect(Telemetry.warn).not.toHaveBeenCalled();
        expect(Telemetry.debug).toHaveBeenCalledWith(
          'Queue drain skipped: no authenticated user',
        );
        expect(Telemetry.increment).toHaveBeenCalledWith(
          'offline_queue_drain_skipped_total',
          1,
          { reason: 'no_authenticated_user' },
        );
      });

      it('waits while the phone’s own rows are on their way to the account', async () => {
        mockedGetState.mockReturnValue({
          user: { id: 'user-1' },
          accessToken: 'token',
          isOnline: true,
        });
        (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
          makeMutation({ id: 'm1' }),
        ]);
        mockClient.mutate.mockResolvedValue({ data: {} });
        storeDeviceProfile({
          id: 'device-1',
          email: null,
          isEmailVerified: null,
          isOnboarded: true,
        });

        await manager.processQueue();

        expect(mockClient.mutate).not.toHaveBeenCalled();
        expect(Telemetry.increment).toHaveBeenCalledWith(
          'offline_queue_drain_skipped_total',
          1,
          { reason: 'device_upload' },
        );

        forgetDeviceProfile();
        await manager.processQueue();

        expect(mockClient.mutate).toHaveBeenCalledTimes(1);
      });

      it('keeps the API-unavailable skip at warn', async () => {
        mockedGetState.mockReturnValue({
          user: { id: 'user-1' },
          accessToken: 'token',
          isOnline: true,
          apiReachable: false,
        });

        await manager.processQueue();

        expect(Telemetry.warn).toHaveBeenCalledWith(
          'Queue drain skipped: API unavailable',
          { is_online: true },
        );
      });
    });
  });

  // -------------------------------------------------------------------------
  // Strict FIFO replay
  // -------------------------------------------------------------------------
  describe('strict FIFO replay', () => {
    /**
     * Instrument processMutation to record start/end interleaving: strict
     * FIFO alternates start → end per mutation; any concurrency would show a
     * second start before the first end.
     */
    function instrumentProcessing(events: string[]) {
      manager['processMutation'] = jest.fn(
        async (mutation: QueuedMutation): Promise<ProcessingResult> => {
          events.push(`start:${mutation.id}`);
          await Promise.resolve();
          events.push(`end:${mutation.id}`);
          return { success: true, mutationId: mutation.id };
        },
      );
    }

    beforeEach(() => {
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
        apiReachable: true,
      });
      manager['validateTokenBeforeReplay'] = jest.fn().mockResolvedValue(true);
    });

    // `clearAllMocks` keeps implementations, so a stubbed rejection left by a
    // test that failed before its own reset would reject for every later test.
    afterEach(() => {
      mockClient.mutate.mockReset();
    });

    it('replays every mutation strictly in insertion order', async () => {
      // Insertion order is causal order: a list created offline must land
      // before the items that reference its client-minted id, and unrelated
      // entities still replay in the order the user acted.
      const createList = makeMutation({
        id: 'mut-create-list',
        ...queuedMutationFor(CreateShoppingListDocument),
        variables: { input: { id: 'list-1', name: 'Offline list' } },
      });
      const addA = makeMutation({
        id: 'mut-add-a',
        ...queuedMutationFor(AddItemToShoppingListDocument),
        variables: {
          input: { shoppingListId: 'list-1', items: [{ id: 'item-a' }] },
        },
      });
      const unrelatedPantryAdd = makeMutation({
        id: 'mut-pantry',
        ...queuedMutationFor(CreatePantryItemDocument),
        variables: { input: { id: 'pantry-item-1' } },
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
        createList,
        addA,
        unrelatedPantryAdd,
      ]);

      const events: string[] = [];
      instrumentProcessing(events);

      await manager.processQueue();

      expect(events).toEqual([
        'start:mut-create-list',
        'end:mut-create-list',
        'start:mut-add-a',
        'end:mut-add-a',
        'start:mut-pantry',
        'end:mut-pantry',
      ]);
    });

    it('holds an item behind the deferred create of the list it names', async () => {
      // The item's own id is fresh; only its `shoppingListId` ties it to the
      // deferred create. Sent anyway, the server refuses it as NotFound and the
      // refusal withdraws the row — a parent reference is a dependency too.
      const createList = makeMutation({
        id: 'mut-create-list',
        ...queuedMutationFor(CreateShoppingListDocument),
        variables: { input: { id: 'list-1', name: 'Offline list' } },
      });
      const addA = makeMutation({
        id: 'mut-add-a',
        ...queuedMutationFor(AddItemToShoppingListDocument),
        variables: {
          input: { shoppingListId: 'list-1', items: [{ id: 'item-a' }] },
        },
      });
      const unrelatedPantryAdd = makeMutation({
        id: 'mut-pantry',
        ...queuedMutationFor(CreatePantryItemDocument),
        variables: { input: { id: 'pantry-item-1' } },
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
        createList,
        addA,
        unrelatedPantryAdd,
      ]);
      const processed: string[] = [];
      manager['processMutation'] = jest.fn(
        async (mutation: QueuedMutation): Promise<ProcessingResult> => {
          processed.push(mutation.id);
          if (mutation.id === 'mut-create-list') {
            return {
              success: false,
              deferred: true,
              deferralScope: 'entry',
              mutationId: mutation.id,
            };
          }
          return { success: true, mutationId: mutation.id };
        },
      );

      await manager.processQueue();

      expect(processed).toEqual(['mut-create-list', 'mut-pantry']);
      expect(processed).not.toContain('mut-add-a');
    });

    it("holds a pantry add behind the deferred create of its receipt's store", async () => {
      // The store sits two levels down the add (`purchase.receipt.storeId`), and
      // a store a receipt names can be minted offline on confirm.
      const createStore = makeMutation({
        id: 'mut-create-store',
        ...queuedMutationFor(CreateStoreDocument),
        variables: { input: { id: 'store-1', name: 'East End Food Co-Op' } },
      });
      const pantryAdd = makeMutation({
        id: 'mut-pantry',
        ...queuedMutationFor(CreatePantryItemDocument),
        variables: {
          input: {
            id: 'pantry-item-1',
            purchase: {
              receipt: { purchasedOn: '2026-10-05', storeId: 'store-1' },
            },
          },
        },
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
        createStore,
        pantryAdd,
      ]);
      const processed: string[] = [];
      manager['processMutation'] = jest.fn(
        async (mutation: QueuedMutation): Promise<ProcessingResult> => {
          processed.push(mutation.id);
          if (mutation.id === 'mut-create-store') {
            return {
              success: false,
              deferred: true,
              deferralScope: 'entry',
              mutationId: mutation.id,
            };
          }
          return { success: true, mutationId: mutation.id };
        },
      );

      await manager.processQueue();

      expect(processed).toEqual(['mut-create-store']);
    });

    it('holds an item behind a list create parked for re-authentication', async () => {
      const parkedList = makeMutation({
        id: 'mut-create-list',
        ...queuedMutationFor(CreateShoppingListDocument),
        variables: { input: { id: 'list-1', name: 'Offline list' } },
        status: QueueStatus.AUTH_ERROR,
      });
      const addA = makeMutation({
        id: 'mut-add-a',
        ...queuedMutationFor(AddItemToShoppingListDocument),
        variables: {
          input: { shoppingListId: 'list-1', items: [{ id: 'item-a' }] },
        },
      });
      (queueStore.getMutationsForUser as jest.Mock).mockImplementationOnce(
        (_userId: string, status?: QueueStatus) =>
          status === QueueStatus.AUTH_ERROR ? [parkedList] : [],
      );
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
        addA,
      ]);
      const processed: string[] = [];
      manager['processMutation'] = jest.fn(
        async (mutation: QueuedMutation): Promise<ProcessingResult> => {
          processed.push(mutation.id);
          return { success: true, mutationId: mutation.id };
        },
      );

      await manager.processQueue();

      expect(processed).toEqual([]);
    });

    it('holds a fork behind the deferred create of the recipe it forks from', async () => {
      // The fork's subject is the recipe it mints; the source it names in `id`
      // is still something it cannot be sent without.
      const createSource = makeMutation({
        id: 'mut-create-recipe',
        ...queuedMutationFor(CreateRecipeDocument),
        variables: { input: { id: 'recipe-src', name: 'Soup' } },
      });
      const fork = makeMutation({
        id: 'mut-fork',
        ...queuedMutationFor(ForkRecipeDocument),
        variables: { input: { id: 'recipe-src', newRecipeId: 'recipe-fork' } },
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
        createSource,
        fork,
      ]);
      const processed: string[] = [];
      manager['processMutation'] = jest.fn(
        async (mutation: QueuedMutation): Promise<ProcessingResult> => {
          processed.push(mutation.id);
          return mutation.id === 'mut-create-recipe'
            ? {
                success: false,
                deferred: true,
                deferralScope: 'entry',
                mutationId: mutation.id,
              }
            : { success: true, mutationId: mutation.id };
        },
      );

      await manager.processQueue();

      expect(processed).toEqual(['mut-create-recipe']);
    });
  });

  describe('writes that name an offline-created recipe', () => {
    beforeEach(() => {
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
        apiReachable: true,
      });
      manager['validateTokenBeforeReplay'] = jest.fn().mockResolvedValue(true);
    });

    it.each([
      [
        'a cooked log',
        MarkRecipeAsCookedDocument,
        { id: 'log-1', recipeId: 'recipe-new', shouldDeductFromPantry: false },
      ],
      [
        'a favourite',
        AddRecipeToFavoritesDocument,
        { id: 'saved-1', recipeId: 'recipe-new' },
      ],
      [
        'a reviewed cook',
        MarkRecipeAsCookedDocument,
        {
          id: 'log-2',
          recipeId: 'recipe-new',
          pantryId: 'pan-1',
          shouldDeductFromPantry: true,
          shouldUseExactStacks: true,
          ingredientsUsed: [],
        },
      ],
      [
        'its ingredients added to a list',
        AddItemToShoppingListDocument,
        {
          shoppingListId: 'list-1',
          items: [
            {
              id: 'row-1',
              item: { itemName: 'Flour' },
              // The recipe is named only here, on the line.
              recipeContext: {
                recipeId: 'recipe-new',
                addedContext: AddedContext.FromRecipe,
              },
            },
          ],
        },
      ],
      [
        'a planned meal',
        CreateMealPlanItemDocument,
        {
          id: 'meal-1',
          mealPlanId: 'plan-1',
          meal: { recipeId: 'recipe-new' },
        },
      ],
    ])(
      'holds %s behind the deferred recipe create',
      async (_label, document, input) => {
        const createRecipe = makeMutation({
          id: 'mut-create-recipe',
          ...queuedMutationFor(CreateRecipeDocument),
          variables: { input: { id: 'recipe-new', name: 'Soup' } },
        });
        const child = makeMutation({
          id: 'mut-child',
          ...queuedMutationFor(document),
          variables: { input },
        });
        (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
          createRecipe,
          child,
        ]);
        const processed: string[] = [];
        manager['processMutation'] = jest.fn(
          async (mutation: QueuedMutation): Promise<ProcessingResult> => {
            processed.push(mutation.id);
            return mutation.id === 'mut-create-recipe'
              ? {
                  success: false,
                  deferred: true,
                  deferralScope: 'entry',
                  mutationId: mutation.id,
                }
              : { success: true, mutationId: mutation.id };
          },
        );

        await manager.processQueue();

        expect(processed).toEqual(['mut-create-recipe']);
      },
    );
  });

  // -------------------------------------------------------------------------
  // a transient defer holds its dependents only
  // -------------------------------------------------------------------------
  describe('a transient defer holds its dependents only', () => {
    beforeEach(() => {
      // Device online and the reachability breaker closed — the drain would
      // otherwise keep going; only a per-mutation transient defer should stop it.
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
        apiReachable: true,
      });
      manager['validateTokenBeforeReplay'] = jest.fn().mockResolvedValue(true);
    });

    it('holds a dependent behind a deferred entry and drains an unrelated one', async () => {
      // createA fails with a one-off 5xx and is deferred back to PENDING;
      // updateA depends on createA, as does the cook that draws on its stack, so
      // replaying either ahead of the un-synced createA would be out-of-order.
      const createA = makeMutation({
        id: 'mut-create-a',
        ...queuedMutationFor(CreatePantryItemDocument),
        variables: { input: { id: 'a' } },
      });
      const updateA = makeMutation({
        id: 'mut-update-a',
        ...queuedMutationFor(AdjustPantryItemQuantityDocument),
        variables: { input: { id: 'a', newQuantity: 2, reason: 'used' } },
      });
      const cookWithA = makeMutation({
        id: 'mut-cook-a',
        ...queuedMutationFor(MarkRecipeAsCookedDocument),
        variables: {
          input: {
            id: 'cook-1',
            recipeId: 'recipe-1',
            ingredientsUsed: [{ recipeIngredientId: 'i-1', pantryItemId: 'a' }],
          },
        },
      });
      const createB = makeMutation({
        id: 'mut-create-b',
        ...queuedMutationFor(CreatePantryItemDocument),
        variables: { input: { id: 'b' } },
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
        createA,
        updateA,
        cookWithA,
        createB,
      ]);

      const processed: string[] = [];
      manager['processMutation'] = jest.fn(
        async (mutation: QueuedMutation): Promise<ProcessingResult> => {
          processed.push(mutation.id);
          if (mutation.id === 'mut-create-a') {
            return {
              success: false,
              deferred: true,
              deferralScope: 'entry',
              mutationId: mutation.id,
            };
          }
          return { success: true, mutationId: mutation.id };
        },
      );

      await manager.processQueue();

      // Both name the id createA mints, so they wait. createB is a different
      // entity and has no reason to: global FIFO would have stranded it.
      expect(processed).toEqual(['mut-create-a', 'mut-create-b']);
    });

    it('holds a write behind a deferred one it shares an order with, or whose row that one raises', async () => {
      mockPendingWrites.raisedBy.mockImplementation(id =>
        id === 'write-add' ? ['stack-1'] : [],
      );
      const add = makeMutation({
        id: 'mut-add',
        orderedBy: 'usualStores:home-1',
        pendingWrite: { id: 'write-add', inputs: {} },
      });
      const count = makeMutation({
        id: 'mut-count',
        ...queuedMutationFor(AdjustPantryItemQuantityDocument),
        variables: { input: { id: 'stack-1' } },
      });
      const remove = makeMutation({
        id: 'mut-remove',
        orderedBy: 'usualStores:home-1',
      });
      const other = makeMutation({
        id: 'mut-other',
        orderedBy: 'usualStores:home-2',
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
        add,
        remove,
        count,
        other,
      ]);

      const processed: string[] = [];
      manager['processMutation'] = jest.fn(
        async (mutation: QueuedMutation): Promise<ProcessingResult> => {
          processed.push(mutation.id);
          return mutation.id === 'mut-add'
            ? {
                success: false,
                deferred: true,
                deferralScope: 'entry',
                mutationId: mutation.id,
              }
            : { success: true, mutationId: mutation.id };
        },
      );

      await manager.processQueue();

      expect(processed).toEqual(['mut-add', 'mut-other']);
    });

    it('holds a whole parent chain behind a deferred root create', async () => {
      // The chain `createHome` enqueues: the pantry names the home, the items
      // name the pantry. None carries the home's id as its own subject.
      const createHome = makeMutation({
        id: 'mut-home',
        ...queuedMutationFor(CreateHomeDocument),
        variables: { input: { id: 'home-1', name: 'Home' } },
      });
      const createPantry = makeMutation({
        id: 'mut-pantry',
        ...queuedMutationFor(CreatePantryDocument),
        variables: { input: { id: 'pantry-1', homeId: 'home-1' } },
      });
      const createItem = makeMutation({
        id: 'mut-item',
        ...queuedMutationFor(CreatePantryItemDocument),
        variables: { input: { id: 'item-1', pantryId: 'pantry-1' } },
      });
      const batchItems = makeMutation({
        id: 'mut-batch',
        operationName: 'CreatePantryItems',
        variables: {
          input: { items: [{ id: 'item-2', pantryId: 'pantry-1' }] },
        },
      });
      const unrelated = makeMutation({
        id: 'mut-other',
        ...queuedMutationFor(CreateShoppingListDocument),
        variables: { input: { id: 'list-9' } },
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
        createHome,
        createPantry,
        createItem,
        batchItems,
        unrelated,
      ]);
      const processed: string[] = [];
      manager['processMutation'] = jest.fn(
        async (mutation: QueuedMutation): Promise<ProcessingResult> => {
          processed.push(mutation.id);
          if (mutation.id === 'mut-home') {
            return {
              success: false,
              deferred: true,
              deferralScope: 'entry',
              mutationId: mutation.id,
            };
          }
          return { success: true, mutationId: mutation.id };
        },
      );

      await manager.processQueue();

      expect(processed).toEqual(['mut-home', 'mut-other']);
    });

    it('pauses the drain on a server-side deferral instead of trying every entry', async () => {
      // Three unrelated entries and an API answering 503: a loop that
      // continues past the first spends a full retry cycle on every entry.
      // An unmapped operation, so the replay reaches the client as-is.
      const entries = ['a', 'b', 'c'].map(id =>
        makeMutation({
          id: `mut-${id}`,
          ...queuedMutationFor(UpdateHomeDocument),
          variables: { input: { id } },
          maxRetries: 3,
        }),
      );
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue(
        entries,
      );
      mockClient.mutate.mockRejectedValue(serverError(503));

      jest.useRealTimers();
      await manager.processQueue();
      jest.useFakeTimers();

      expect(mockClient.mutate).toHaveBeenCalledTimes(1 + 3);
      expect(queueStore.updateMutation).toHaveBeenCalledWith(
        'mut-a',
        expect.objectContaining({ status: QueueStatus.PENDING }),
      );
      expect(queueStore.updateMutation).not.toHaveBeenCalledWith(
        'mut-b',
        expect.anything(),
      );
      expect(queueStore.markMutationFailed).not.toHaveBeenCalled();
    });

    it('lets unrelated entries past a row-scoped deferral', async () => {
      const entries = ['a', 'b', 'c'].map(id =>
        makeMutation({
          id: `mut-${id}`,
          ...queuedMutationFor(CreatePantryItemDocument),
          variables: { input: { id } },
        }),
      );
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue(
        entries,
      );
      const processed: string[] = [];
      manager['processMutation'] = jest.fn(
        async (mutation: QueuedMutation): Promise<ProcessingResult> => {
          processed.push(mutation.id);
          if (mutation.id === 'mut-a') {
            return {
              success: false,
              deferred: true,
              deferralScope: 'entry',
              mutationId: mutation.id,
            };
          }
          return { success: true, mutationId: mutation.id };
        },
      );

      await manager.processQueue();

      expect(processed).toEqual(['mut-a', 'mut-b', 'mut-c']);
    });
  });

  // -------------------------------------------------------------------------
  // classifyError (tested through handleMutationError behavior)
  // -------------------------------------------------------------------------
  describe('classifyError', () => {
    // classifyError is now a standalone pure function in queueErrorPolicy.
    const classifyError = classifyErrorFn;

    it('classifies UNAUTHENTICATED as auth error', () => {
      const result = classifyError({
        message: 'Not authenticated',
        extensions: { code: 'UNAUTHENTICATED' },
      });
      expect(result.type).toBe('auth');
      expect(result.retryable).toBe(true);
    });

    it('classifies FORBIDDEN as a non-retryable resource-access error, not auth', () => {
      const result = classifyError({
        message: 'Forbidden',
        extensions: { code: 'FORBIDDEN' },
      });
      expect(result.type).not.toBe('auth');
      expect(result.retryable).toBe(false);
    });

    it('classifies AUTH_ACCOUNT_SUSPENDED as non-retryable, not auth', () => {
      const result = classifyError({
        message: 'User account is not active',
        extensions: { code: 'AUTH_ACCOUNT_SUSPENDED' },
      });
      expect(result.type).not.toBe('auth');
      expect(result.retryable).toBe(false);
    });

    // The code must win over the message heuristics: a refresh cannot revive a
    // dead account, so this must not come back retryable.
    it('classifies AUTH_ACCOUNT_SUSPENDED by code even when the message reads as auth', () => {
      const result = classifyError({
        message: 'unauthorized: account suspended',
        extensions: { code: 'AUTH_ACCOUNT_SUSPENDED' },
      });
      expect(result.type).not.toBe('auth');
      expect(result.retryable).toBe(false);
    });

    // Classification is by code alone. Matching these words in the message
    // swept up refusals that have nothing to do with the token — an API key
    // rejected for want of a permission reads "Unauthorized: …" — and cost the
    // queue a doomed refresh for each one before it failed anyway.
    it.each(['Token expired', 'Unauthorized access'])(
      'does not treat a codeless %p message as an auth error',
      message => {
        expect(classifyError({ message }).type).not.toBe('auth');
      },
    );

    it.each([
      'UNAUTHENTICATED',
      'AUTH_TOKEN_EXPIRED',
      'AUTH_TOKEN_MISSING',
      'AUTH_TOKEN_INVALID',
    ])('classifies %s as a retryable auth error', code => {
      const result = classifyError({
        message: 'nothing about this message is auth-shaped',
        extensions: { code },
      });
      expect(result.type).toBe('auth');
      expect(result.retryable).toBe(true);
    });

    it('classifies network errors', () => {
      const result = classifyError(fetchFailure());
      expect(result.type).toBe('network');
      expect(result.retryable).toBe(true);
    });

    it.each([
      [
        'the request deadline',
        new TimeoutError('Request timeout after 10000ms'),
      ],
      ['the processing deadline', new TimeoutError('Operation timed out')],
    ])('classifies %s as a network error', (_label, error) => {
      const result = classifyError(error);
      expect(result.type).toBe('network');
      expect(result.retryable).toBe(true);
    });

    it('does not read network words in a server refusal as a network error', () => {
      const result = classifyError(
        new CombinedGraphQLErrors({
          errors: [{ message: 'Upstream network timeout, connection refused' }],
        }),
      );
      expect(result.type).toBe('unknown');
      expect(result.retryable).toBe(false);
    });

    it('classifies 5xx as server error', () => {
      const result = classifyError(serverError(500));
      expect(result.type).toBe('server');
      expect(result.retryable).toBe(true);
    });

    it('classifies 503 as server error', () => {
      const result = classifyError(serverError(503));
      expect(result.type).toBe('server');
      expect(result.retryable).toBe(true);
    });

    it('classifies unknown/client errors as non-retryable', () => {
      const result = classifyError({
        message: 'Validation error: field X is required',
      });
      expect(result.type).toBe('unknown');
      expect(result.retryable).toBe(false);
    });

    it('includes timestamp in classified error', () => {
      const before = Date.now();
      const result = classifyError({ message: 'test' });
      expect(result.timestamp).toBeGreaterThanOrEqual(before);
    });
  });

  // -------------------------------------------------------------------------
  // handleMutationError (via processMutation)
  // -------------------------------------------------------------------------
  describe('handleMutationError', () => {
    let handleMutationError: (
      mutation: QueuedMutation,
      error: unknown,
    ) => Promise<ProcessingResult>;

    beforeEach(() => {
      handleMutationError = manager['handleMutationError'].bind(manager);
      // Module-level and shared: a declaration left behind would change how
      // every later conflict test resolves.
      // Default: online
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
      });
    });

    it('marks non-retryable errors as failed immediately', async () => {
      const mutation = makeMutation({ id: 'fail-1', retryCount: 0 });
      const error = { message: 'Validation error: field X is required' };

      const result = await handleMutationError(mutation, error);

      expect(result.success).toBe(false);
      expect(queueStore.markMutationFailed).toHaveBeenCalledWith(
        'fail-1',
        expect.objectContaining({ type: 'unknown', retryable: false }),
      );
    });

    it('defers a transient network error to PENDING after max retries (local-first — not lost)', async () => {
      const mutation = makeMutation({
        id: 'maxed-out',
        retryCount: 3,
        maxRetries: 3,
      });
      const result = await handleMutationError(mutation, fetchFailure());

      expect(result.success).toBe(false);
      // The defer is signalled to the drain loop so it holds this entry's
      // dependents rather than replaying them ahead of it.
      expect(result.deferred).toBe(true);
      // A transient network error must NOT permanently fail the mutation — it
      // stays PENDING (reset retryCount) for the next drain/recovery.
      expect(queueStore.markMutationFailed).not.toHaveBeenCalled();
      expect(queueStore.updateMutation).toHaveBeenCalledWith(
        'maxed-out',
        expect.objectContaining({
          status: QueueStatus.PENDING,
          retryCount: 0,
        }),
      );
    });

    it('keeps deferring a transport failure however many drains it takes', async () => {
      // Drains run on every foreground, reconnect and successful write, so a
      // count of them says nothing about whether the entry will ever deliver.
      // The only lifetime bound is the store's age horizon.
      const failureHandler = jest.fn();
      manager.setFailureHandler(failureHandler);
      const mutation = makeMutation({
        id: 'stuck',
        retryCount: 3,
        maxRetries: 3,
      });

      for (let drain = 0; drain < 20; drain++) {
        const result = await handleMutationError(mutation, fetchFailure());
        expect(result.deferred).toBe(true);
      }

      expect(queueStore.markMutationFailed).not.toHaveBeenCalled();
      expect(failureHandler).not.toHaveBeenCalled();
      expect(queueStore.removeMutation).not.toHaveBeenCalled();
      expect(queueStore.updateMutation).toHaveBeenLastCalledWith(
        'stuck',
        expect.objectContaining({ status: QueueStatus.PENDING }),
      );
    });

    it.each([
      ['a network error', fetchFailure(), 'transport'],
      ['a 503', serverError(503), 'transport'],
      [
        'SERVICE_UNAVAILABLE',
        new CombinedGraphQLErrors({
          errors: [
            {
              message: 'Refused',
              extensions: { code: 'SERVICE_UNAVAILABLE', disposition: 'RETRY' },
            },
          ],
        }),
        'transport',
      ],
      [
        'CLIENT_UPGRADE_REQUIRED',
        new CombinedGraphQLErrors({
          errors: [
            {
              message: 'Update required',
              extensions: {
                code: 'CLIENT_UPGRADE_REQUIRED',
                disposition: 'RESOLVE',
              },
            },
          ],
        }),
        'transport',
      ],
      [
        'OPERATION_RATE_LIMITED',
        new CombinedGraphQLErrors({
          errors: [
            {
              message: 'Refused',
              extensions: {
                code: 'OPERATION_RATE_LIMITED',
                disposition: 'RETRY',
              },
            },
          ],
        }),
        'entry',
      ],
      [
        'DEADLOCK',
        new ReplayRejectedError(
          'ConflictError',
          'deadlock',
          'DEADLOCK',
          null,
          'RETRY',
        ),
        'entry',
      ],
    ])('scopes the deferral for %s', async (_label, error, scope) => {
      const mutation = makeMutation({
        id: `scope-${scope}`,
        retryCount: 3,
        maxRetries: 3,
      });

      const result = await handleMutationError(mutation, error);

      expect(result.deferred).toBe(true);
      expect(result.deferralScope).toBe(scope);
    });

    it('parks the write when the refresh token is rejected, rather than withdrawing it', async () => {
      const failureHandler = jest.fn();
      manager.setFailureHandler(failureHandler);
      const mutation = makeMutation({
        id: 'refresh-dead',
        retryCount: 3,
        maxRetries: 3,
      });

      // What `performTokenRefresh` throws once the server refuses the refresh.
      // Device-observed: flattened to a bare Error it classified `unknown`
      // and the queued create was withdrawn.
      const result = await handleMutationError(mutation, {
        message: 'Refresh token expired',
        code: ErrorCode.AuthRefreshTokenInvalid,
      });

      expect(result.success).toBe(false);
      expect(failureHandler).not.toHaveBeenCalled();
      expect(queueStore.markMutationFailed).toHaveBeenCalledWith(
        'refresh-dead',
        expect.objectContaining({ type: 'auth' }),
      );
    });

    // The API documents each of these as clearing on its own. Withdrawing the
    // write over one discards a change the server never refused.
    it.each([
      'SERVICE_UNAVAILABLE',
      'RATE_LIMIT_EXCEEDED',
      'OPERATION_RATE_LIMITED',
    ])('defers %s instead of withdrawing the write', async code => {
      const failureHandler = jest.fn();
      manager.setFailureHandler(failureHandler);
      const mutation = makeMutation({
        id: `transient-${code}`,
        retryCount: 3,
        maxRetries: 3,
      });

      const result = await handleMutationError(
        mutation,
        new CombinedGraphQLErrors({
          errors: [
            { message: 'Refused', extensions: { code, disposition: 'RETRY' } },
          ],
        }),
      );

      expect(result.deferred).toBe(true);
      expect(queueStore.markMutationFailed).not.toHaveBeenCalled();
      expect(failureHandler).not.toHaveBeenCalled();
      expect(queueStore.updateMutation).toHaveBeenCalledWith(
        `transient-${code}`,
        expect.objectContaining({
          status: QueueStatus.PENDING,
          retryCount: 0,
        }),
      );
    });
  });

  // -------------------------------------------------------------------------
  // Rate-limit hold
  // -------------------------------------------------------------------------
  describe('a server fault', () => {
    let handleMutationError: (
      mutation: QueuedMutation,
      error: unknown,
    ) => Promise<ProcessingResult>;
    const handler = jest.fn();
    const crash = () =>
      new CombinedGraphQLErrors({
        data: null,
        errors: [
          {
            message: 'Internal server error',
            extensions: {
              code: ErrorCode.InternalServerError,
              disposition: 'RETRY',
            },
          },
        ],
      });
    const HOUR = 60 * 60 * 1000;
    // Past its in-run retries: a drain's last attempt.
    const lastAttempt = (overrides: Partial<QueuedMutation> = {}) =>
      makeMutation({
        id: 'write-1',
        retryCount: 3,
        maxRetries: 3,
        ...queuedMutationFor(UpdatePantryItemDocument),
        variables: { input: { id: 'item-x' } },
        ...overrides,
      });

    beforeEach(() => {
      handleMutationError = manager['handleMutationError'].bind(manager);
      manager.setFailureHandler(handler);
      handler.mockClear();
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
      });
      jest.spyOn(Date, 'now').mockReturnValue(10 * HOUR);
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('defers a write the schema does not validate, holding back only its row', async () => {
      const invalid = new CombinedGraphQLErrors({
        errors: [
          {
            message: 'Cannot query field',
            extensions: {
              code: 'GRAPHQL_VALIDATION_FAILED',
              disposition: 'RESOLVE',
            },
          },
        ],
      });

      const result = await handleMutationError(lastAttempt(), invalid);

      expect(result).toMatchObject({ deferred: true, deferralScope: 'entry' });
      expect(handler).not.toHaveBeenCalled();
      expect(queueStore.markMutationFailed).not.toHaveBeenCalled();
    });

    it('defers and pauses the drain, withdrawing nothing, on a crash answered 200', async () => {
      const result = await handleMutationError(lastAttempt(), crash());

      expect(result).toMatchObject({
        deferred: true,
        deferralScope: 'transport',
      });
      expect(queueStore.updateMutation).toHaveBeenCalledWith(
        'write-1',
        expect.objectContaining({
          status: QueueStatus.PENDING,
          faults: { count: 1, firstAt: 10 * HOUR, lastAt: 10 * HOUR },
        }),
      );
      expect(handler).not.toHaveBeenCalled();
      expect(queueStore.markMutationFailed).not.toHaveBeenCalled();
    });

    it('keeps ten queued writes through a drain the server cannot answer', async () => {
      const writes = Array.from({ length: 10 }, (_, at) =>
        lastAttempt({
          id: `write-${at}`,
          variables: { input: { id: `item-${at}` } },
        }),
      );
      jest
        .mocked(queueStore.getPendingMutationsForUser)
        .mockReturnValue(writes);
      mockClient.mutate.mockResolvedValue({ data: null, error: crash() });

      await manager.processQueue();

      expect(mockClient.mutate).toHaveBeenCalledTimes(1);
      expect(handler).not.toHaveBeenCalled();
      expect(queueStore.markMutationFailed).not.toHaveBeenCalled();
      expect(queueStore.removeMutation).not.toHaveBeenCalled();
    });

    it('counts a 500, and leaves an outage uncounted', async () => {
      await handleMutationError(lastAttempt(), serverError(500));
      expect(queueStore.updateMutation).toHaveBeenLastCalledWith(
        'write-1',
        expect.objectContaining({
          faults: expect.objectContaining({ count: 1 }),
        }),
      );

      await handleMutationError(lastAttempt(), serverError(503));
      expect(queueStore.updateMutation).toHaveBeenLastCalledWith(
        'write-1',
        expect.not.objectContaining({ faults: expect.anything() }),
      );
    });

    it('stops holding the rest once the server answers others and this still fails', async () => {
      noteCleanAnswer();
      const met = { count: 1, firstAt: 9 * HOUR, lastAt: 9 * HOUR };

      const result = await handleMutationError(
        lastAttempt({ faults: met }),
        crash(),
      );

      expect(result).toMatchObject({ deferred: true, deferralScope: 'entry' });
    });

    it('gives up on a write that outlasted any outage while the server answered', async () => {
      noteCleanAnswer();
      const met = { count: 4, firstAt: 8 * HOUR, lastAt: 9 * HOUR };

      const result = await handleMutationError(
        lastAttempt({ faults: met }),
        crash(),
      );

      expect(result.deferred).toBeUndefined();
      expect(handler).toHaveBeenCalledTimes(1);
    });

    it('keeps waiting through a long outage in which nothing answered', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(20 * HOUR);
      const met = { count: 9, firstAt: 15 * HOUR, lastAt: 19 * HOUR };

      const result = await handleMutationError(
        lastAttempt({ faults: met }),
        crash(),
      );

      expect(result.deferred).toBe(true);
      expect(handler).not.toHaveBeenCalled();
    });
  });

  describe('a rate-limit refusal holds what it covers for about retryAfter', () => {
    const rateLimited = (
      retryAfter?: number,
      budget: Record<string, unknown> = { code: 'OPERATION_RATE_LIMITED' },
    ) => ({
      data: undefined,
      error: new CombinedGraphQLErrors({
        errors: [
          {
            message: 'Rate limit exceeded',
            extensions: { ...budget, disposition: 'RETRY', retryAfter },
          },
        ],
      }),
    });

    beforeEach(() => {
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
        apiReachable: true,
      });
      manager['validateTokenBeforeReplay'] = jest.fn().mockResolvedValue(true);
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([
        makeMutation({ id: 'limited-1', userId: 'user-1' }),
      ]);
    });

    afterEach(() => {
      mockClient.mutate.mockReset();
    });

    it('sends once, keeps the write, and sends nothing until the window passes', async () => {
      mockClient.mutate.mockResolvedValue(rateLimited(30));

      await manager.processQueue();

      expect(mockClient.mutate).toHaveBeenCalledTimes(1);
      expect(queueStore.markMutationFailed).not.toHaveBeenCalled();
      expect(queueStore.updateMutation).toHaveBeenCalledWith(
        'limited-1',
        expect.objectContaining({ status: QueueStatus.PENDING }),
      );

      manager.requestDrain();
      manager.onOnline();
      await manager.processQueue();
      await jest.advanceTimersByTimeAsync(29_000);
      expect(mockClient.mutate).toHaveBeenCalledTimes(1);

      // The wait plus its jitter, at most a fifth more.
      await jest.advanceTimersByTimeAsync(7_000);
      expect(mockClient.mutate).toHaveBeenCalledTimes(2);
    });

    it.each([
      ["one operation's budget", { code: 'OPERATION_RATE_LIMITED' }, 2],
      [
        "the client's budget",
        { code: 'RATE_LIMIT_EXCEEDED', limiter: 'ip' },
        1,
      ],
    ])(
      'after %s is spent, sends the other operations only when they may run',
      async (_budget, extensions, sentAtOnce) => {
        const pending = [
          makeMutation({ id: 'limited-1', operationName: 'RateRecipe' }),
          makeMutation({ id: 'limited-2', operationName: 'RateRecipe' }),
          makeMutation({ id: 'other-1', operationName: 'AddItem' }),
        ];
        (queueStore.getPendingMutationsForUser as jest.Mock).mockImplementation(
          () => pending,
        );
        mockClient.mutate
          .mockResolvedValueOnce(rateLimited(30, extensions))
          .mockResolvedValue({ data: { ok: true } });

        await manager.processQueue();

        expect(mockClient.mutate).toHaveBeenCalledTimes(sentAtOnce);
        expect(manager.drainHoldMs('RateRecipe')).toBeGreaterThan(29_000);
        expect(manager.drainHoldMs('AddItem') > 0).toBe(sentAtOnce === 1);

        // A drain another write asks for runs now, and the held ones still
        // go out when their wait ends.
        pending.splice(2);
        manager.requestDrain();
        await jest.advanceTimersByTimeAsync(29_000);
        expect(mockClient.mutate).toHaveBeenCalledTimes(sentAtOnce);
        await jest.advanceTimersByTimeAsync(7_000);
        expect(mockClient.mutate).toHaveBeenCalledTimes(sentAtOnce + 2);
      },
    );

    it('holds for the per-operation window when retryAfter is absent', async () => {
      mockClient.mutate.mockResolvedValue(rateLimited());

      await manager.processQueue();
      await jest.advanceTimersByTimeAsync(59_000);
      expect(mockClient.mutate).toHaveBeenCalledTimes(1);

      await jest.advanceTimersByTimeAsync(13_000);
      expect(mockClient.mutate).toHaveBeenCalledTimes(2);
    });

    it('lifts the hold for the next session', async () => {
      mockClient.mutate.mockResolvedValue(rateLimited(30));
      await manager.processQueue();

      manager.cancelPendingDrain();
      manager.releaseDrainHold();
      await manager.processQueue();

      expect(mockClient.mutate).toHaveBeenCalledTimes(2);
    });
  });

  // -------------------------------------------------------------------------
  // Event handlers
  // -------------------------------------------------------------------------
  describe('whenIdle', () => {
    beforeEach(() => {
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
      });
    });

    it('drains a scheduled-but-unfired drain instead of reporting idle', async () => {
      // An API-only outage never flips `isOnline`, so the replay arrives
      // through `requestDrain`'s debounce while the resync fires on
      // the reachability edge. Reading "idle" in that gap refetches a server
      // that has not received the queued writes yet.
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([]);
      manager.requestDrain(600);

      await manager.whenIdle();

      expect(queueStore.getPendingMutationsForUser).toHaveBeenCalled();
    });

    it('awaits a drain that is already in flight', async () => {
      let release: (() => void) | undefined;
      const replayed = new Promise<void>(resolve => {
        release = resolve;
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockImplementation(
        () => {
          release?.();
          return [];
        },
      );

      const draining = manager.processQueue();
      await replayed;
      await manager.whenIdle();
      await draining;

      // One drain, not two: an in-flight drain is awaited, never restarted.
      expect(queueStore.getPendingMutationsForUser).toHaveBeenCalledTimes(1);
    });
  });

  describe('event handlers', () => {
    it('onLogout clears queue for user', () => {
      manager.onLogout('user-1');

      expect(queueStore.clearQueueForUser).toHaveBeenCalledWith('user-1');
      expect(queueStore.clearCurrentUserId).toHaveBeenCalled();
    });

    it('onUserChange keeps only the signed-in person’s writes, and reads as theirs', () => {
      mockedGetState.mockReturnValue({
        isOnline: false,
        user: { id: 'user-2' },
      });
      manager.onUserChange('user-2');

      expect(queueStore.keepOnlyUser).toHaveBeenCalledWith('user-2');
      expect(queueStore.setCurrentUserId).toHaveBeenCalledWith('user-2');
    });
  });

  // -------------------------------------------------------------------------
  // processMutation
  // -------------------------------------------------------------------------
  describe('processMutation', () => {
    let processMutation: (
      mutation: QueuedMutation,
    ) => Promise<ProcessingResult>;

    beforeEach(() => {
      processMutation = manager['processMutation'].bind(manager);
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
      });
    });

    it('marks mutation as processing, then success on completion', async () => {
      const mutation = makeMutation({ id: 'proc-1' });
      mockClient.mutate.mockResolvedValue({
        data: { syncPantryItem: { item: {}, converged: false } },
      });

      jest.useRealTimers();
      const result = await processMutation(mutation);
      jest.useFakeTimers();

      expect(result.success).toBe(true);
      expect(queueStore.updateMutation).toHaveBeenCalledWith('proc-1', {
        status: QueueStatus.PROCESSING,
      });
      expect(queueStore.updateMutation).toHaveBeenCalledWith('proc-1', {
        status: QueueStatus.SUCCESS,
        processedAt: expect.any(Number),
      });
    });

    // A stale version applied nothing, and someone else's change stands: the
    // write is withdrawn and reported, never re-sent without its version.
    it('lets the server keep its row after a version conflict', async () => {
      const failureHandler = jest.fn();
      manager.setFailureHandler(failureHandler);
      const mutation = makeMutation({
        id: 'conflict-1',
        ...queuedMutationFor(UpdatePantryItemQuantityDocument),
        variables: {
          input: { id: 'item-1', quantity: '3', version: 7 },
        },
      });
      mockClient.mutate.mockResolvedValue({
        data: {
          updatePantryItemQuantity: {
            __typename: 'ConflictError',
            code: 'VERSION_CONFLICT',
            message: 'Version conflict',
          },
        },
      });

      jest.useRealTimers();
      const result = await processMutation(mutation);
      jest.useFakeTimers();

      expect(result.success).toBe(false);
      expect(mockClient.mutate).toHaveBeenCalledTimes(1);
      expect(queueStore.markMutationFailed).toHaveBeenCalledWith(
        'conflict-1',
        expect.objectContaining({ type: 'conflict', retryable: false }),
      );
      expect(failureHandler).toHaveBeenCalledWith(
        expect.objectContaining({
          mutationId: 'conflict-1',
          error: expect.objectContaining({ type: 'conflict' }),
        }),
      );
      expect(Telemetry.increment).toHaveBeenCalledWith(
        'offline_queue_conflicts_total',
        1,
        { operation: operationNameOf(UpdatePantryItemQuantityDocument) },
      );
    });

    it('reports a conflict on a queued rename the same way', async () => {
      const failureHandler = jest.fn();
      manager.setFailureHandler(failureHandler);
      const mutation = makeMutation({
        id: 'conflict-rename',
        ...queuedMutationFor(UpdatePantryItemDocument),
        variables: {
          input: { id: 'item-8', itemName: 'Oat milk', version: 2 },
        },
      });
      mockClient.mutate.mockResolvedValueOnce({
        data: {
          updatePantryItem: {
            __typename: 'ConflictError',
            code: 'VERSION_CONFLICT',
            message: 'Version conflict',
          },
        },
      });

      jest.useRealTimers();
      const result = await processMutation(mutation);
      jest.useFakeTimers();

      expect(result.success).toBe(false);
      expect(mockClient.mutate).toHaveBeenCalledTimes(1);
      expect(failureHandler).toHaveBeenCalledWith(
        expect.objectContaining({
          mutationId: 'conflict-rename',
          error: expect.objectContaining({ type: 'conflict' }),
        }),
      );
    });

    it('handles mutation failure', async () => {
      const mutation = makeMutation({
        id: 'proc-fail',
        retryCount: 3,
        maxRetries: 3,
      });
      mockClient.mutate.mockRejectedValue(new Error('Server error'));

      jest.useRealTimers();
      const result = await processMutation(mutation);
      jest.useFakeTimers();

      expect(result.success).toBe(false);
    });

    describe('resolved error payloads on replay', () => {
      it('treats AlreadyApplied as converged (success)', async () => {
        const mutation = makeMutation({
          id: 'proc-converged',
          ...queuedMutationFor(CreateShoppingListDocument),
          variables: { input: { id: 'list-1' } },
        });
        mockClient.mutate.mockResolvedValue({
          data: {
            createShoppingList: {
              __typename: 'AlreadyApplied',
              reason: 'RESULT_UNAVAILABLE',
              converged: true,
            },
          },
        });

        jest.useRealTimers();
        const result = await processMutation(mutation);
        jest.useFakeTimers();

        expect(result.success).toBe(true);
        expect(queueStore.markMutationFailed).not.toHaveBeenCalled();
        expect(queueStore.updateMutation).toHaveBeenCalledWith(
          'proc-converged',
          { status: QueueStatus.SUCCESS, processedAt: expect.any(Number) },
        );
      });

      // Its lost answer would have settled the saved receipt, which otherwise
      // says "Waiting to sync" for good.
      it('settles the saved receipt of a check-in an earlier send recorded', async () => {
        useReceiptDraftStore.setState({ draft: null });
        seedDraft();
        useReceiptDraftStore.getState().ensureCheckInIds([0, 1]);
        useReceiptDraftStore.getState().setCheckInState('queued');
        const checkIn = useReceiptDraftStore.getState().draft?.checkIn;
        const checkInId = checkIn?.ids[0];
        mockClient.mutate.mockResolvedValue({
          data: {
            createReceiptCheckIn: {
              __typename: 'AlreadyApplied',
              reason: 'RESULT_UNAVAILABLE',
              converged: true,
            },
          },
        });

        jest.useRealTimers();
        const result = await processMutation(
          makeMutation({
            id: 'checkin-converged',
            ...queuedMutationFor(CreateReceiptCheckInDocument),
            variables: {
              input: {
                id: checkInId,
                pantryId: 'pantry-1',
                lines: [0, 1].map(index => ({
                  purchaseId: checkIn?.lines[index]?.purchaseId,
                })),
              },
            },
          }),
        );
        jest.useFakeTimers();

        expect(result.success).toBe(true);
        const draft = useReceiptDraftStore.getState().draft;
        expect(draft?.checkIn?.state).toBe('idle');
        expect(draft?.added).toEqual([0, 1]);
      });

      describe('a write with a local write', () => {
        const queued = (id: string) =>
          makeMutation({
            id,
            ...queuedMutationFor(CreateShoppingListDocument),
            variables: { input: { id: 'list-1' } },
            pendingWrite: { id: 'write-1', inputs: {} },
          });

        it('confirms it with the server’s answer', async () => {
          const data = {
            createShoppingList: {
              __typename: 'CreateShoppingListPayload',
              shoppingList: { id: 'list-1' },
            },
          };
          mockClient.mutate.mockResolvedValue({ data });

          jest.useRealTimers();
          await processMutation(queued('pending-applied'));
          jest.useFakeTimers();

          expect(mockPendingWrites.confirm).toHaveBeenCalledWith(
            'write-1',
            data,
            expect.any(Number),
          );
        });

        // The op applied once and its row is gone: `confirm` would write it to
        // the root, where the server holds nothing.
        it('drops it when the server answers the row is gone', async () => {
          mockClient.mutate.mockResolvedValue({
            data: {
              createShoppingList: {
                __typename: 'AlreadyApplied',
                reason: 'RESULT_UNAVAILABLE',
                converged: true,
              },
            },
          });

          jest.useRealTimers();
          await processMutation(queued('pending-converged'));
          jest.useFakeTimers();

          expect(mockPendingWrites.drop).toHaveBeenCalledWith('write-1');
          expect(mockPendingWrites.confirm).not.toHaveBeenCalled();
        });

        it('leaves a write with none to the old path', async () => {
          mockClient.mutate.mockResolvedValue({ data: {} });

          jest.useRealTimers();
          await processMutation(
            makeMutation({
              id: 'unmigrated',
              ...queuedMutationFor(CreateShoppingListDocument),
              variables: { input: { id: 'list-1' } },
            }),
          );
          jest.useFakeTimers();

          expect(mockPendingWrites.confirm).not.toHaveBeenCalled();
        });
      });

      it('routes a ValidationError payload to the permanent-failure pipeline', async () => {
        const failureHandler = jest.fn();
        manager.setFailureHandler(failureHandler);
        const mutation = makeMutation({
          id: 'proc-rejected',
          ...queuedMutationFor(UpdateShoppingListDocument),
          variables: { input: { id: 'list-1' } },
        });
        mockClient.mutate.mockResolvedValue({
          data: {
            updateShoppingList: {
              __typename: 'ValidationError',
              message: 'name must not be empty',
              issues: [{ path: 'input.name' }],
            },
          },
        });

        jest.useRealTimers();
        const result = await processMutation(mutation);
        jest.useFakeTimers();

        expect(result.success).toBe(false);
        expect(queueStore.markMutationFailed).toHaveBeenCalledWith(
          'proc-rejected',
          expect.objectContaining({
            type: 'unknown',
            retryable: false,
            code: 'ValidationError',
            message: 'name must not be empty',
          }),
        );
        expect(failureHandler).toHaveBeenCalledWith(
          expect.objectContaining({
            mutationId: 'proc-rejected',
            operationName: operationNameOf(UpdateShoppingListDocument),
            entityId: 'list-1',
            error: expect.objectContaining({ field: 'name' }),
          }),
        );
      });

      it('treats a ConflictError on a replayed UPDATE as a rejection, not convergence', async () => {
        const mutation = makeMutation({
          id: 'proc-conflict-update',
          ...queuedMutationFor(UpdateShoppingListDocument),
          variables: { input: { id: 'list-1' } },
        });
        mockClient.mutate.mockResolvedValue({
          data: {
            updateShoppingList: {
              __typename: 'ConflictError',
              message: 'version conflict',
            },
          },
        });

        jest.useRealTimers();
        const result = await processMutation(mutation);
        jest.useFakeTimers();

        expect(result.success).toBe(false);
        expect(queueStore.markMutationFailed).toHaveBeenCalledWith(
          'proc-conflict-update',
          expect.objectContaining({ code: 'ConflictError', retryable: false }),
        );
      });
    });
  });

  // -------------------------------------------------------------------------
  // Private helpers
  // -------------------------------------------------------------------------
  // The entity type feeds the failure handler's cache evict. It is derived
  // from the normalized cache (`TypeName:id` keys) at failure time — the
  // hook already wrote the entity to the cache before firing, so the cache
  // itself knows the typename; no per-operation bookkeeping exists.
  describe('extractEntityInfo', () => {
    let extractEntityInfo: (mutation: QueuedMutation) => {
      entityType: string | null;
      entityId: string | null;
    };

    beforeEach(() => {
      extractEntityInfo = manager['extractEntityInfo'].bind(manager);
    });

    it('derives the typename from the cached entity, regardless of operation name', () => {
      mockClient.cache.extract.mockReturnValue(
        normalizedFixture([
          { __typename: 'ShoppingList', id: 'list-1' },
          { __typename: 'ShoppingListItem', id: 'item-1' },
        ]),
      );

      // Container-level op resolves to the container entity
      expect(
        extractEntityInfo(
          makeMutation({
            ...queuedMutationFor(UpdateShoppingListDocument),
            variables: { input: { id: 'list-1' } },
          }),
        ),
      ).toEqual({ entityType: 'ShoppingList', entityId: 'list-1' });

      // Compound op names need no special-casing — the id finds the entity
      expect(
        extractEntityInfo(
          makeMutation({
            ...queuedMutationFor(AddItemToShoppingListDocument),
            variables: {
              input: { shoppingListId: 'list-1', items: [{ id: 'item-1' }] },
            },
          }),
        ),
      ).toEqual({ entityType: 'ShoppingListItem', entityId: 'item-1' });
    });

    it('returns null entityType when the entity is not cached (already evicted)', () => {
      mockClient.cache.extract.mockReturnValue({});
      expect(
        extractEntityInfo(
          makeMutation({
            ...queuedMutationFor(DeletePantryItemDocument),
            variables: { input: { id: 'pi-1' } },
          }),
        ),
      ).toEqual({ entityType: null, entityId: 'pi-1' });
    });

    it('targets the recipe a fork creates, never the recipe it forks from', () => {
      mockClient.cache.extract.mockReturnValue(
        normalizedFixture([
          { __typename: 'Recipe', id: 'recipe-src' },
          { __typename: 'Recipe', id: 'recipe-fork' },
        ]),
      );

      // `ForkRecipeInput.id` is the SOURCE; evicting it on a refusal would
      // blank the recipe the user forked from and leave the copy behind.
      expect(
        extractEntityInfo(
          makeMutation({
            ...queuedMutationFor(ForkRecipeDocument),
            variables: {
              input: { id: 'recipe-src', newRecipeId: 'recipe-fork' },
            },
          }),
        ),
      ).toEqual({ entityType: 'Recipe', entityId: 'recipe-fork' });
    });

    it('skips the cache lookup when the mutation has no entity id', () => {
      expect(
        extractEntityInfo(
          makeMutation({
            ...queuedMutationFor(AddItemToShoppingListDocument),
            variables: {},
          }),
        ),
      ).toEqual({ entityType: null, entityId: null });
      expect(mockClient.cache.extract).not.toHaveBeenCalled();
    });
  });

  // The arithmetic is backoffDelay's (backoff.test.ts); this pins the queue's
  // schedule: the base it is given, a 30s cap, and half again at random. Capped
  // before the jitter: capping the sum would put every device that reached the
  // cap back on the same 30s tick.
  describe('calculateRetryDelay', () => {
    it('doubles the base delay, caps at 30 seconds and still spreads retries past the cap', () => {
      const random = jest.spyOn(Math, 'random');
      random
        .mockReturnValueOnce(0)
        .mockReturnValueOnce(0)
        .mockReturnValueOnce(1);
      expect(calculateRetryDelay(1, 10)).toBe(20);
      expect(calculateRetryDelay(20, 10)).toBe(30_000);
      expect(calculateRetryDelay(20, 10)).toBe(45_000);
      random.mockRestore();
    });
  });

  // -------------------------------------------------------------------------
  // convertToSyncMutation
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // processMutation - what a replay sends, and what its answer settles
  // -------------------------------------------------------------------------
  describe('a replay', () => {
    it('replays a queued write as its own document', async () => {
      mockClient.mutate.mockResolvedValue({
        data: {
          updatePantryItem: {
            __typename: 'UpdatePantryItemPayload',
            pantryItem: { __typename: 'PantryItem', id: 'item-1', version: 3 },
          },
        },
      });
      jest.useRealTimers();
      const mutation = makeMutation({
        ...queuedMutationFor(UpdatePantryItemDocument),
        variables: {
          input: { id: 'item-1', itemName: 'Oat milk', version: 2 },
        },
      });
      await manager['processMutation'](mutation);
      jest.useFakeTimers();

      expect(mockClient.mutate).toHaveBeenCalledWith(
        expect.objectContaining({
          mutation: UpdatePantryItemDocument,
          variables: expect.objectContaining({
            input: { id: 'item-1', itemName: 'Oat milk', version: 2 },
          }),
        }),
      );
    });

    it('keeps a write the server committed when a field in its selection errors', async () => {
      // Apollo resolves `{ data, error }` together when the mutation commits
      // and a nullable field under it fails to resolve.
      const failureHandler = jest.fn();
      manager.setFailureHandler(failureHandler);
      const data = {
        createPantryItem: {
          __typename: 'CreatePantryItemPayload',
          pantryItem: { __typename: 'PantryItem', id: 'item-c', brand: null },
        },
      };
      mockClient.mutate.mockResolvedValue({
        data,
        error: new CombinedGraphQLErrors({
          data,
          errors: [
            {
              message: 'brand failed to resolve',
              path: ['createPantryItem', 'pantryItem', 'brand'],
            },
          ],
        }),
      });

      jest.useRealTimers();
      const result = await manager['processMutation'](
        makeMutation({
          id: 'committed-1',
          ...queuedMutationFor(CreatePantryItemDocument),
          variables: { input: { id: 'item-c', pantryId: 'pan-1' } },
        }),
      );
      jest.useFakeTimers();

      expect(result.success).toBe(true);
      expect(failureHandler).not.toHaveBeenCalled();
    });

    it.each([ErrorCode.InternalServerError, ErrorCode.Deadlock])(
      'defers a batch whose row failed with the transient %s',
      async code => {
        const failureHandler = jest.fn();
        manager.setFailureHandler(failureHandler);
        const data: MockDataFor<typeof AddItemToShoppingListDocument> = {
          addItemsToShoppingList: {
            __typename: 'AddItemsToShoppingListPayload',
            results: [
              {
                __typename: 'AddShoppingListItemOutcome',
                index: 0,
                didSucceed: true,
                failure: null,
                item: { __typename: 'ShoppingListItem', id: 'row-1' },
              },
              {
                __typename: 'AddShoppingListItemOutcome',
                index: 1,
                didSucceed: false,
                failure: {
                  __typename: 'BatchElementFailure',
                  code,
                  disposition: 'RETRY',
                },
                item: null,
              },
            ],
          },
        };
        mockClient.mutate.mockResolvedValue({ data });

        jest.useRealTimers();
        const result = await manager['processMutation'](
          makeMutation({
            id: 'batch-transient',
            ...queuedMutationFor(AddItemToShoppingListDocument),
            variables: {
              input: {
                shoppingListId: 'list-1',
                items: [{ id: 'row-1' }, { id: 'row-2' }],
              },
            },
          }),
        );
        jest.useFakeTimers();

        expect(result).toMatchObject({ success: false, deferred: true });
        expect(failureHandler).not.toHaveBeenCalled();
        // A resend under its key answers the row as it failed, so only that
        // row goes again, as a write of its own.
        expect(queueStore.narrow).toHaveBeenCalledWith(
          'batch-transient',
          expect.objectContaining({
            variables: {
              input: { shoppingListId: 'list-1', items: [{ id: 'row-2' }] },
            },
          }),
        );
      },
    );

    const refusedRow: MockDataFor<typeof AddItemToShoppingListDocument> = {
      addItemsToShoppingList: {
        __typename: 'AddItemsToShoppingListPayload',
        results: [
          { index: 0, didSucceed: true, failure: null },
          {
            index: 1,
            didSucceed: false,
            failure: { code: 'VALIDATION_FAILED', disposition: 'FAIL' },
          },
        ],
      },
    };
    const batchEntry = (id: string) =>
      makeMutation({
        id,
        ...queuedMutationFor(AddItemToShoppingListDocument),
        variables: {
          input: {
            shoppingListId: 'list-1',
            items: [{ id: 'row-1' }, { id: 'row-2' }],
          },
        },
      });

    it('reports a batch whose row the server refused, not as a success', async () => {
      const failureHandler = jest.fn();
      manager.setFailureHandler(failureHandler);
      mockClient.mutate.mockResolvedValue({ data: refusedRow });

      jest.useRealTimers();
      const result = await manager['processMutation'](batchEntry('batch-row'));
      jest.useFakeTimers();

      expect(result).toMatchObject({ success: false });
      expect(result.deferred).toBeUndefined();
      expect(failureHandler).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({ code: 'VALIDATION_FAILED' }),
        }),
      );
    });

    // A resend of the first key answers what that send did, so the refused rows
    // become a check of their own; the row that landed is never counted again.
    it('keeps only the stock check rows the server refused, under a new key', async () => {
      const failureHandler = jest.fn();
      manager.setFailureHandler(failureHandler);
      mockClient.mutate.mockResolvedValue({
        data: {
          recordPantryStockCheck: {
            __typename: 'RecordPantryStockCheckPayload',
            converged: false,
            results: [
              { pantryItemId: 'milk', didSucceed: true, failure: null },
              {
                pantryItemId: 'eggs',
                didSucceed: false,
                failure: { code: 'VERSION_CONFLICT', disposition: 'FAIL' },
              },
            ],
          },
        },
      });
      const entry = (pantryItemId: string, version: number) => ({
        pantryItemId,
        answer: 'ALL_GONE',
        version,
      });

      jest.useRealTimers();
      await manager['processMutation'](
        makeMutation({
          id: 'check',
          ...queuedMutationFor(RecordPantryStockCheckDocument),
          variables: {
            today: '2026-11-25',
            input: {
              pantryId: 'pantry-1',
              entries: [entry('milk', 2), entry('eggs', 5)],
            },
          },
          pendingWrite: {
            id: 'write-1',
            inputs: {
              pantryId: 'pantry-1',
              now: '2026-11-25T10:00:00.000Z',
              rows: [
                { pantryItemId: 'milk', itemName: 'Milk', held: 0 },
                { pantryItemId: 'eggs', itemName: 'Eggs', held: 0 },
              ],
            },
          },
        }),
      );
      jest.useFakeTimers();

      const [, narrowed] =
        jest
          .mocked(queueStore.narrow)
          .mock.calls.find(([id]) => id === 'check') ?? [];
      expect(narrowed?.variables?.input).toEqual({
        pantryId: 'pantry-1',
        entries: [entry('eggs', 5)],
      });
      expect(narrowed?.pendingWrite?.id).toEqual(expect.any(String));
      expect(narrowed?.pendingWrite?.id).not.toBe('write-1');
      expect(narrowed?.pendingWrite?.inputs.rows).toEqual([
        { pantryItemId: 'eggs', itemName: 'Eggs', held: 0 },
      ]);
      expect(failureHandler).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({
            type: 'conflict',
            code: 'VERSION_CONFLICT',
          }),
        }),
      );
    });

    // A create resent for a list that exists is refused, so the lines it
    // carried that were refused go on as an add to the list it made.
    it('keeps a list create’s refused lines as an add to the list it made', async () => {
      const failureHandler = jest.fn();
      manager.setFailureHandler(failureHandler);
      mockClient.mutate.mockResolvedValue({
        data: {
          createShoppingList: {
            __typename: 'CreateShoppingListPayload',
            converged: false,
            shoppingList: { __typename: 'ShoppingList', id: 'list-1' },
            itemResults: [
              { index: 0, didSucceed: true, failure: null },
              {
                index: 1,
                didSucceed: false,
                failure: { code: 'NOT_FOUND', disposition: 'FAIL' },
              },
            ],
          },
        },
      });

      jest.useRealTimers();
      await manager['processMutation'](
        makeMutation({
          id: 'create',
          ...queuedMutationFor(CreateShoppingListDocument),
          variables: {
            input: {
              id: 'list-1',
              name: 'Party',
              items: [{ id: 'row-1' }, { id: 'row-2' }],
            },
          },
          pendingWrite: {
            id: 'write-1',
            inputs: {
              list: { id: 'list-1', name: 'Party' },
              owner: null,
              rows: [{ id: 'row-1' }, { id: 'row-2' }],
              now: '2026-12-10T10:00:00.000Z',
            },
          },
        }),
      );
      jest.useFakeTimers();

      expect(queueStore.narrow).toHaveBeenCalledWith('create', {
        mutation: AddItemToShoppingListDocument,
        variables: {
          input: { shoppingListId: 'list-1', items: [{ id: 'row-2' }] },
        },
        pendingWrite: {
          id: expect.not.stringMatching(/^write-1$/),
          inputs: {
            listId: 'list-1',
            rows: [{ id: 'row-2' }],
            now: '2026-12-10T10:00:00.000Z',
          },
        },
      });
      expect(failureHandler).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.objectContaining({ code: 'NOT_FOUND' }),
        }),
      );
    });

    it('fails when mutate returns an error', async () => {
      mockClient.mutate.mockResolvedValue({
        error: new Error('Server error'),
      });

      jest.useRealTimers();
      const mutation = makeMutation({
        ...queuedMutationFor(CreatePantryItemDocument),
        variables: { input: { id: 'item-1', pantryId: 'pan-1' } },
      });
      const result = await manager['processMutation'](mutation);
      jest.useFakeTimers();

      expect(result).toMatchObject({
        success: false,
        error: { message: 'Server error' },
      });
    });
  });

  // -------------------------------------------------------------------------
  // onOnline
  // -------------------------------------------------------------------------
  describe('onOnline', () => {
    it('triggers queue processing', () => {
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([]);

      // Should not throw
      manager.onOnline();
    });
  });

  // -------------------------------------------------------------------------
  // onOffline
  // -------------------------------------------------------------------------
  describe('onOffline', () => {
    it('logs offline message without error', () => {
      expect(() => manager.onOffline()).not.toThrow();
    });
  });

  // -------------------------------------------------------------------------
  // onUserChange - online triggers processQueue
  // -------------------------------------------------------------------------
  describe('onUserChange triggers processQueue when online', () => {
    it('starts processing when online', () => {
      mockedGetState.mockReturnValue({
        user: { id: 'user-new' },
        accessToken: 'token',
        isOnline: true,
      });
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue([]);

      manager.onUserChange('user-new');

      expect(queueStore.setCurrentUserId).toHaveBeenCalledWith('user-new');
    });
  });

  // -------------------------------------------------------------------------
  // processQueue - full integration with mutations
  // -------------------------------------------------------------------------
  describe('processQueue full flow', () => {
    it('processes pending mutations and cleans up', async () => {
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
      });

      const mutations = [
        makeMutation({
          id: 'mut-1',
          userId: 'user-1',
          ...queuedMutationFor(CreatePantryItemDocument),
          variables: { input: { id: 'item-1' } },
        }),
      ];
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue(
        mutations,
      );

      mockClient.mutate.mockResolvedValue({
        data: {
          syncPantryItem: {
            item: { id: 'item-1' },
            converged: true,
            serverId: 'srv-1',
            clientId: 'item-1',
          },
        },
      });

      jest.useRealTimers();
      await manager.processQueue();
      jest.useFakeTimers();

      expect(queueStore.cleanupTerminal).toHaveBeenCalled();
    });

    it('breaks processing when going offline mid-drain', async () => {
      let callCount = 0;
      mockedGetState.mockImplementation(() => {
        callCount++;
        // First call = processQueue check, second = validateToken, third = per-mutation reachability check
        if (callCount <= 2) {
          return {
            user: { id: 'user-1' },
            accessToken: 'token',
            isOnline: true,
          };
        }
        return {
          user: { id: 'user-1' },
          accessToken: 'token',
          isOnline: false,
        };
      });

      const mutations = [makeMutation({ id: 'mut-1', userId: 'user-1' })];
      (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue(
        mutations,
      );

      jest.useRealTimers();
      await manager.processQueue();
      jest.useFakeTimers();

      // Should not process mutation since went offline
      expect(queueStore.updateMutation).not.toHaveBeenCalledWith(
        'mut-1',
        expect.objectContaining({ status: QueueStatus.PROCESSING }),
      );
    });
  });

  // -------------------------------------------------------------------------
  // validateTokenBeforeReplay
  // -------------------------------------------------------------------------
  describe('validateTokenBeforeReplay', () => {
    let validateTokenBeforeReplay: () => Promise<boolean>;

    beforeEach(() => {
      validateTokenBeforeReplay =
        manager['validateTokenBeforeReplay'].bind(manager);
    });

    it('returns true when accessToken exists', async () => {
      mockedGetState.mockReturnValue({ accessToken: 'valid-token' });
      const result = await validateTokenBeforeReplay();
      expect(result).toBe(true);
    });

    it('returns false when no accessToken', async () => {
      mockedGetState.mockReturnValue({ accessToken: null });
      const result = await validateTokenBeforeReplay();
      expect(result).toBe(false);
    });
  });

  // -------------------------------------------------------------------------
  // Auth error handling (via handleMutationError)
  // -------------------------------------------------------------------------
  describe('auth error handling', () => {
    let handleMutationError: (
      mutation: QueuedMutation,
      error: unknown,
    ) => Promise<ProcessingResult>;
    const { proactiveTokenRefresh } = require('../../links/refreshToken');
    const authError = {
      message: 'Unauthorized',
      extensions: { code: 'UNAUTHENTICATED' },
    };

    beforeEach(() => {
      handleMutationError = manager['handleMutationError'].bind(manager);
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
        apiReachable: true,
        setNeedsTokenRefresh: jest.fn(),
      });
    });

    it('refreshes the token and retries through the bounded counter', async () => {
      (proactiveTokenRefresh as jest.Mock).mockResolvedValue('new-token');
      mockClient.mutate.mockResolvedValue({
        data: { syncPantryItem: { item: {}, converged: false } },
      });

      jest.useRealTimers();
      const mutation = makeMutation({ id: 'auth-retry-1', retryCount: 0 });
      const result = await handleMutationError(mutation, authError);
      jest.useFakeTimers();

      expect(proactiveTokenRefresh).toHaveBeenCalledTimes(1);
      expect(queueStore.incrementRetry).toHaveBeenCalledWith('auth-retry-1');
      expect(result.success).toBe(true);
    });

    it('marks AUTH_ERROR without retrying when the refresh fails', async () => {
      (proactiveTokenRefresh as jest.Mock).mockResolvedValue(null);

      jest.useRealTimers();
      const mutation = makeMutation({ id: 'auth-fail-1' });
      const result = await handleMutationError(mutation, authError);
      jest.useFakeTimers();

      expect(result.success).toBe(false);
      expect(mockClient.mutate).not.toHaveBeenCalled();
      expect(queueStore.markMutationFailed).toHaveBeenCalledWith(
        'auth-fail-1',
        expect.objectContaining({ type: 'auth' }),
      );
    });

    it('does not loop on a persistent 401 — retries are bounded by maxRetries', async () => {
      // Regression: the old dedicated auth path re-validated the existing
      // token (without refreshing) and retried unconditionally, looping
      // forever on a revoked session.
      (proactiveTokenRefresh as jest.Mock).mockResolvedValue('new-token');

      jest.useRealTimers();
      const mutation = makeMutation({
        id: 'auth-exhausted-1',
        retryCount: 3,
        maxRetries: 3,
      });
      const result = await handleMutationError(mutation, authError);
      jest.useFakeTimers();

      expect(result.success).toBe(false);
      expect(queueStore.markMutationFailed).toHaveBeenCalledWith(
        'auth-exhausted-1',
        expect.objectContaining({ type: 'auth' }),
      );
    });
  });

  describe('a retired unit reference', () => {
    let handleMutationError: (
      mutation: QueuedMutation,
      error: unknown,
    ) => Promise<ProcessingResult>;

    // What the API answers once a queued write names a `Unit` row its
    // vocabulary repair merged away.
    const staleUnitError = new ReplayRejectedError(
      'NotFoundError',
      'Unit not found',
      'NOT_FOUND',
      'Unit',
    );

    beforeEach(() => {
      handleMutationError = manager['handleMutationError'].bind(manager);
      mockedGetState.mockReturnValue({
        user: { id: 'user-1' },
        accessToken: 'token',
        isOnline: true,
        apiReachable: true,
        setNeedsTokenRefresh: jest.fn(),
      });
    });

    // The construction site, not a hand-built error: the classifier reads
    // `payloadResource`, and only the replay path can prove the refusal the
    // server actually sends carries it that far.
    it('classifies the refusal the server actually sends', async () => {
      const processMutation = manager['processMutation'].bind(manager);
      mockClient.mutate
        .mockResolvedValueOnce({
          data: {
            syncPantryItem: {
              __typename: 'NotFoundError',
              code: 'NOT_FOUND',
              message: 'Unit not found',
              resource: 'Unit',
            },
          },
        })
        .mockResolvedValue({
          data: { syncPantryItem: { item: {}, converged: false } },
        });

      jest.useRealTimers();
      const result = await processMutation(
        makeMutation({ id: 'stale-unit-2' }),
      );
      jest.useFakeTimers();

      expect(refreshUnitVocabulary).toHaveBeenCalledTimes(1);
      expect(result.success).toBe(true);
      expect(queueStore.markMutationFailed).not.toHaveBeenCalled();
    });

    it('refreshes the vocabulary and re-sends rather than reverting', async () => {
      mockClient.mutate.mockResolvedValue({
        data: { syncPantryItem: { item: {}, converged: false } },
      });

      jest.useRealTimers();
      const mutation = makeMutation({ id: 'stale-unit-1' });
      const result = await handleMutationError(mutation, staleUnitError);
      jest.useFakeTimers();

      expect(refreshUnitVocabulary).toHaveBeenCalledTimes(1);
      expect(queueStore.incrementRetry).toHaveBeenCalledWith('stale-unit-1');
      expect(result.success).toBe(true);
      expect(queueStore.markMutationFailed).not.toHaveBeenCalled();
    });

    it('refreshes once per drain, not once per entry', async () => {
      // A backlog of pantry writes all naming the same retired unit must draw
      // one re-fetch between them, not one each.
      mockClient.mutate.mockResolvedValue({
        data: { syncPantryItem: { item: {}, converged: false } },
      });

      jest.useRealTimers();
      for (const id of ['stale-a', 'stale-b', 'stale-c']) {
        await handleMutationError(makeMutation({ id }), staleUnitError);
      }
      jest.useFakeTimers();

      expect(refreshUnitVocabulary).toHaveBeenCalledTimes(1);
    });

    it('reverts and informs when the re-sent write is refused again', async () => {
      // The second refusal is a real one: the write names a unit that is
      // genuinely unusable, not one that had merely gone stale.
      mockClient.mutate.mockResolvedValue({
        data: { syncPantryItem: { item: {}, converged: false } },
      });

      jest.useRealTimers();
      const mutation = makeMutation({ id: 'stale-twice-1' });
      await handleMutationError(mutation, staleUnitError);
      const second = await handleMutationError(mutation, staleUnitError);
      jest.useFakeTimers();

      expect(refreshUnitVocabulary).toHaveBeenCalledTimes(1);
      expect(second.success).toBe(false);
      expect(queueStore.markMutationFailed).toHaveBeenCalledWith(
        'stale-twice-1',
        expect.objectContaining({ type: 'stale-reference' }),
      );
    });

    it('does not stay PENDING like a transient defer', async () => {
      // `stale-reference` is not `server`: deferring it would replay the same
      // dead id on every drain until the 90-day age-out.
      mockClient.mutate.mockResolvedValue({
        data: { syncPantryItem: { item: {}, converged: false } },
      });

      jest.useRealTimers();
      const mutation = makeMutation({ id: 'stale-defer-1' });
      await handleMutationError(mutation, staleUnitError);
      const second = await handleMutationError(mutation, staleUnitError);
      jest.useFakeTimers();

      expect(second.deferred).toBeUndefined();
    });
  });

  // -------------------------------------------------------------------------
  // setFailureHandler / invokeFailureHandler / extractEntityInfo
  // -------------------------------------------------------------------------
  describe('setFailureHandler and failure invocation', () => {
    let invokeFailureHandler: (
      mutation: QueuedMutation,
      error: QueueError,
    ) => void;
    let extractEntityInfo: (mutation: QueuedMutation) => {
      entityType: string | null;
      entityId: string | null;
    };

    beforeEach(() => {
      invokeFailureHandler = manager['invokeFailureHandler'].bind(manager);
      extractEntityInfo = manager['extractEntityInfo'].bind(manager);
      // The failure handler derives the entity typename from the normalized
      // cache — seed the entities these tests fail mutations against.
      mockClient.cache.extract.mockReturnValue(
        normalizedFixture([
          { __typename: 'PantryItem', id: 'item-1' },
          { __typename: 'PantryItem', id: 'item-x' },
          { __typename: 'ShoppingListItem', id: 'sli-99' },
          { __typename: 'ShoppingList', id: 'list-10' },
        ]),
      );
    });

    it('stores the failure handler via setFailureHandler', () => {
      const handler = jest.fn();
      manager.setFailureHandler(handler);

      const mutation = makeMutation({
        id: 'fail-h-1',
        ...queuedMutationFor(UpdatePantryItemDocument),
        variables: { input: { id: 'item-1' } },
      });
      invokeFailureHandler(mutation, {
        type: 'unknown',
        message: 'fail',
        timestamp: Date.now(),
        retryable: false,
      });

      expect(handler).toHaveBeenCalledTimes(1);
      expect(handler).toHaveBeenCalledWith(
        expect.objectContaining({
          mutationId: 'fail-h-1',
          operationName: operationNameOf(UpdatePantryItemDocument),
          entityType: 'PantryItem',
          entityId: 'item-1',
        }),
      );
    });

    it('replaces previous handler when called again', () => {
      const handler1 = jest.fn();
      const handler2 = jest.fn();
      manager.setFailureHandler(handler1);
      manager.setFailureHandler(handler2);

      const mutation = makeMutation({
        id: 'replace-1',
        operationName: 'TestMutation',
      });
      invokeFailureHandler(mutation, {
        type: 'unknown',
        message: 'fail',
        timestamp: Date.now(),
        retryable: false,
      });

      expect(handler1).not.toHaveBeenCalled();
      expect(handler2).toHaveBeenCalledTimes(1);
    });

    it('does not crash when no failure handler is registered', () => {
      // Manager has no handler set (fresh instance)
      const mutation = makeMutation({ id: 'no-handler-1' });
      expect(() => {
        invokeFailureHandler(mutation, {
          type: 'unknown',
          message: 'fail',
          timestamp: Date.now(),
          retryable: false,
        });
      }).not.toThrow();
    });

    it('catches and logs handler errors without crashing', () => {
      const { logger } = require('#utils/environment');
      const throwingHandler = jest.fn(() => {
        throw new Error('handler boom');
      });
      manager.setFailureHandler(throwingHandler);

      const mutation = makeMutation({ id: 'throw-1' });
      expect(() => {
        invokeFailureHandler(mutation, {
          type: 'unknown',
          message: 'fail',
          timestamp: Date.now(),
          retryable: false,
        });
      }).not.toThrow();

      expect(logger.error).toHaveBeenCalledWith(
        'Queue: Failure handler threw an error:',
        expect.any(Error),
      );
    });

    it('passes error object in FailedMutationInfo', () => {
      const handler = jest.fn();
      manager.setFailureHandler(handler);

      const error: QueueError = {
        type: 'network',
        message: 'timeout',
        code: 'TIMEOUT',
        timestamp: 123,
        retryable: true,
      };
      const mutation = makeMutation({
        id: 'err-pass-1',
        ...queuedMutationFor(CreatePantryItemDocument),
        variables: { input: { id: 'p1' } },
      });
      invokeFailureHandler(mutation, error);

      expect(handler).toHaveBeenCalledWith(expect.objectContaining({ error }));
    });

    // A queued meal edit whose row the cache does not hold is still named.
    it('passes the type the input names when the cache does not hold the row', () => {
      const MEAL: NonNullable<MealPlanItem['__typename']> = 'MealPlanItem';
      const handler = jest.fn();
      manager.setFailureHandler(handler);

      invokeFailureHandler(
        makeMutation({
          ...queuedMutationFor(UpdateMealPlanItemDocument),
          variables: { input: { id: 'meal-gone', isCompleted: true } },
        }),
        {
          type: 'server',
          message: 'refused',
          timestamp: Date.now(),
          retryable: false,
        },
      );

      expect(handler).toHaveBeenCalledWith(
        expect.objectContaining({
          entityType: null,
          entityId: 'meal-gone',
          subjectType: MEAL,
        }),
      );
    });

    // --- extractEntityInfo: the subject each input type names ---
    describe('extractEntityInfo', () => {
      it.each([
        [
          'AdjustPantryItemQuantityInput.id',
          AdjustPantryItemQuantityDocument,
          { input: { id: 'pi-1', newQuantity: 1, reason: 'used' } },
          'pi-1',
        ],
        [
          'UpdatePantryItemQuantityInput.id',
          UpdatePantryItemQuantityDocument,
          { input: { id: 'pid-1', quantity: '2' } },
          'pid-1',
        ],
        [
          'UpdateShoppingListItemInput.id',
          UpdateShoppingListItemDocument,
          { input: { id: 'sli-7', version: 1, quantity: '2' } },
          'sli-7',
        ],
        [
          'OpenPantryItemBatchInput.batchId',
          OpenPantryItemBatchDocument,
          { input: { batchId: 'b-1', version: 1 } },
          'b-1',
        ],
      ])(
        'extracts the entity id from %s',
        (_label, mutation, variables, expectedId) => {
          const info = extractEntityInfo(
            makeMutation({ ...queuedMutationFor(mutation), variables }),
          );
          expect(info.entityId).toBe(expectedId);
        },
      );

      it('returns nulls when no recognizable variables exist', () => {
        expect(
          extractEntityInfo(
            makeMutation({
              ...queuedMutationFor(UpdatePantryItemDocument),
              variables: { foo: 'bar' },
            }),
          ),
        ).toEqual({ entityType: null, entityId: null });
        expect(
          extractEntityInfo(
            makeMutation({ operationName: 'UnknownOp', variables: undefined }),
          ),
        ).toEqual({ entityType: null, entityId: null });
      });
    });

    // --- Integration: handleMutationError invokes failure handler ---
    describe('handleMutationError invokes failure handler', () => {
      let handleMutationError: (
        mutation: QueuedMutation,
        error: unknown,
      ) => Promise<ProcessingResult>;

      beforeEach(() => {
        handleMutationError = manager['handleMutationError'].bind(manager);
        mockedGetState.mockReturnValue({
          user: { id: 'user-1' },
          accessToken: 'token',
          isOnline: true,
        });
      });

      it('invokes failure handler for non-retryable errors', async () => {
        const handler = jest.fn();
        manager.setFailureHandler(handler);

        const mutation = makeMutation({
          id: 'non-retry-1',
          ...queuedMutationFor(UpdatePantryItemDocument),
          variables: { input: { id: 'item-x' } },
        });
        const error = { message: 'Validation error: invalid' };

        await handleMutationError(mutation, error);

        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler).toHaveBeenCalledWith(
          expect.objectContaining({
            mutationId: 'non-retry-1',
            operationName: operationNameOf(UpdatePantryItemDocument),
            entityType: 'PantryItem',
            entityId: 'item-x',
          }),
        );
      });

      it('invokes failure handler on a permanent (non-retryable) error', async () => {
        const handler = jest.fn();
        manager.setFailureHandler(handler);

        const mutation = makeMutation({
          id: 'max-retry-1',
          ...queuedMutationFor(UpdateShoppingListItemDocument),
          variables: {
            input: {
              id: 'sli-99',
              version: 1,
              purchaseTracking: { isPurchased: true },
            },
          },
          retryCount: 0,
          maxRetries: 3,
        });
        // Non-retryable (validation) error → permanent failure → notify.
        const error = { message: 'Validation error: invalid input' };

        await handleMutationError(mutation, error);

        expect(handler).toHaveBeenCalledTimes(1);
        expect(handler).toHaveBeenCalledWith(
          expect.objectContaining({
            mutationId: 'max-retry-1',
            entityType: 'ShoppingListItem',
            entityId: 'sli-99',
          }),
        );
      });

      it('does NOT invoke failure handler for a transient network error (deferred, not failed)', async () => {
        const handler = jest.fn();
        manager.setFailureHandler(handler);

        const mutation = makeMutation({
          id: 'net-defer-1',
          retryCount: 3,
          maxRetries: 3,
        });

        await handleMutationError(mutation, fetchFailure());

        expect(handler).not.toHaveBeenCalled();
        expect(queueStore.markMutationFailed).not.toHaveBeenCalled();
      });
    });

    // --- Integration: auth failure invokes failure handler ---
    describe('an auth failure parks the write instead of withdrawing it', () => {
      // The server never saw the write, so nothing about it was rejected — we
      // just could not authenticate. Withdrawing here destroys the local change
      // AND leaves an entry no drain will look at again, under a toast saying
      // the change was rejected. Both are wrong.
      it('does not withdraw the local change when token refresh fails', async () => {
        const { proactiveTokenRefresh } = require('../../links/refreshToken');
        (proactiveTokenRefresh as jest.Mock).mockResolvedValue(null);
        const handler = jest.fn();
        manager.setFailureHandler(handler);
        const handleMutationError =
          manager['handleMutationError'].bind(manager);

        jest.useRealTimers();
        await handleMutationError(
          makeMutation({
            id: 'auth-fail-h',
            ...queuedMutationFor(UpdateShoppingListDocument),
            variables: { input: { id: 'list-10' } },
          }),
          { message: 'Unauthorized', extensions: { code: 'UNAUTHENTICATED' } },
        );
        jest.useFakeTimers();

        expect(handler).not.toHaveBeenCalled();
        expect(queueStore.markMutationFailed).toHaveBeenCalledWith(
          'auth-fail-h',
          expect.objectContaining({ type: 'auth' }),
        );
      });

      it('parks the write when the refresh itself throws a coded session error', async () => {
        // The refresh path rejects with its own coded error — no refresh token
        // stored, a malformed refresh response — and that error is what the
        // replay sees. Coded, it classifies `auth` and parks; a bare Error
        // here would classify `unknown` and destroy the local change.
        const { proactiveTokenRefresh } = require('../../links/refreshToken');
        (proactiveTokenRefresh as jest.Mock).mockResolvedValue(null);
        const handler = jest.fn();
        manager.setFailureHandler(handler);
        const handleMutationError =
          manager['handleMutationError'].bind(manager);

        jest.useRealTimers();
        await handleMutationError(
          makeMutation({
            id: 'session-throw',
            ...queuedMutationFor(UpdateShoppingListDocument),
            variables: { input: { id: 'list-12' } },
          }),
          new SessionError(
            ErrorCode.AuthRefreshTokenInvalid,
            'No refresh token available',
          ),
        );
        jest.useFakeTimers();

        expect(handler).not.toHaveBeenCalled();
        expect(queueStore.markMutationFailed).toHaveBeenCalledWith(
          'session-throw',
          expect.objectContaining({ type: 'auth', retryable: true }),
        );
        expect(queueStore.removeMutation).not.toHaveBeenCalledWith(
          'session-throw',
        );
      });

      // A session the queue never saw signed in (restored or injected): its
      // pending layers would otherwise stay off screen after a cold start.
      it('adopts the queue for a session it holds no user for, restoring its layers', () => {
        (queueStore.getCurrentUserId as jest.Mock).mockReturnValueOnce(null);
        (queueStore.getPendingWrites as jest.Mock).mockReturnValueOnce([]);

        manager.onSessionToken('user-1');

        expect(queueStore.setCurrentUserId).toHaveBeenCalledWith('user-1');
        expect(queueStore.getPendingWrites).toHaveBeenCalled();
        expect(queueStore.clearQueueForUser).not.toHaveBeenCalled();
      });

      it('leaves the queue alone for the user it already holds', () => {
        manager.onSessionToken('user-1');

        expect(queueStore.setCurrentUserId).not.toHaveBeenCalled();
      });

      it('revives auth-parked writes and drains when the session gets a new token', () => {
        (queueStore.revivePendingAuthErrors as jest.Mock).mockReturnValueOnce(
          2,
        );
        const drain = jest.spyOn(manager, 'requestDrain');

        manager.onSessionToken('user-1');

        expect(queueStore.revivePendingAuthErrors).toHaveBeenCalledWith(
          'user-1',
        );
        expect(drain).toHaveBeenCalledTimes(1);
      });

      it('runs another pass for writes revived while a pass is running', async () => {
        mockedGetState.mockReturnValue({
          user: { id: 'user-1' },
          accessToken: 'token',
          isOnline: true,
          apiReachable: true,
        });
        const first = makeMutation({ id: 'in-flight' });
        const revived = makeMutation({ id: 'revived' });
        (queueStore.getPendingMutationsForUser as jest.Mock)
          .mockReturnValueOnce([first])
          .mockReturnValueOnce([])
          .mockReturnValueOnce([revived])
          .mockReturnValue([]);
        let release: () => void = () => {};
        const processed: string[] = [];
        manager['processMutation'] = jest.fn(
          async (mutation: QueuedMutation): Promise<ProcessingResult> => {
            processed.push(mutation.id);
            if (mutation.id === 'in-flight') {
              await new Promise<void>(resolve => {
                release = resolve;
              });
            }
            return { success: true, mutationId: mutation.id };
          },
        );

        jest.useRealTimers();
        const pass = manager.processQueue();
        await new Promise(resolve => setImmediate(resolve));
        (queueStore.revivePendingAuthErrors as jest.Mock).mockReturnValueOnce(
          1,
        );
        manager.onSessionToken('user-1');
        manager.cancelPendingDrain();
        release();
        await pass;
        jest.useFakeTimers();

        expect(processed).toEqual(['in-flight', 'revived']);
      });

      it('sends a delete queued behind a write parked for sign-in once the session returns', async () => {
        mockedGetState.mockReturnValue({
          user: { id: 'user-1' },
          accessToken: 'token',
          isOnline: true,
          apiReachable: true,
        });
        const { QueueStore: RealQueueStore } = jest.requireActual<{
          QueueStore: new () => QueueStore;
        }>('../queueStore');
        const store = new RealQueueStore();
        store.clearAllQueues();
        const delegated = [
          'getPendingMutationsForUser',
          'getMutationsForUser',
          'resetProcessingToPending',
          'expireStalePending',
          'updateMutation',
          'removeMutation',
          'incrementRetry',
          'markMutationFailed',
          'cleanupTerminal',
          'revivePendingAuthErrors',
        ] as const;
        // The module mock's fns are shared by every test, so each keeps its
        // own implementation to hand back afterwards.
        const restores = delegated.map(name => {
          const fn = queueStore[name] as jest.Mock;
          const original = fn.getMockImplementation();
          fn.mockImplementation((...args: unknown[]) =>
            Reflect.apply(store[name], store, args),
          );
          return () => fn.mockImplementation(original);
        });
        mockClient.mutate.mockResolvedValue({ data: {} });

        store.addMutation(
          makeMutation({
            id: 'tick',
            ...queuedMutationFor(UpdateShoppingListItemDocument),
            variables: {
              input: {
                id: 'sli-1',
                version: 2,
                purchaseTracking: { isPurchased: true },
              },
            },
            status: QueueStatus.AUTH_ERROR,
          }),
        );
        store.addMutation(
          makeMutation({
            id: 'delete',
            ...queuedMutationFor(RemoveItemFromShoppingListDocument),
            variables: { input: { id: 'sli-1' } },
          }),
        );

        jest.useRealTimers();
        manager.onSessionToken('user-1');
        await manager.whenIdle();
        jest.useFakeTimers();
        restores.forEach(restore => restore());

        expect(mockClient.mutate).toHaveBeenCalledTimes(1);
        expect(mockClient.mutate).toHaveBeenCalledWith(
          expect.objectContaining({
            variables: { input: { id: 'sli-1' } },
          }),
        );
        expect(
          store.getMutationsForUser('user-1').map(m => [m.id, m.status]),
        ).toEqual([['delete', QueueStatus.SUCCESS]]);
      });

      it('does not drain on a new token when nothing was parked', () => {
        (queueStore.revivePendingAuthErrors as jest.Mock).mockReturnValueOnce(
          0,
        );
        const drain = jest.spyOn(manager, 'requestDrain');

        manager.onSessionToken('user-1');

        expect(drain).not.toHaveBeenCalled();
      });

      it('revives auth-parked writes when a user signs in', () => {
        manager.onUserChange('user-1');
        expect(queueStore.revivePendingAuthErrors).toHaveBeenCalledWith(
          'user-1',
        );
      });

      it('withdraws the change only once the entry is actually aged out', async () => {
        // Ageing the entry out is the last moment it exists: the change is
        // still on screen, never sent, and now has nothing left to send it.
        mockedGetState.mockReturnValue({
          user: { id: 'user-1' },
          accessToken: 'token',
          isOnline: true,
        });
        const handler = jest.fn();
        manager.setFailureHandler(handler);

        const expired = makeMutation({
          id: 'auth-expired',
          ...queuedMutationFor(UpdateShoppingListDocument),
          variables: { input: { id: 'list-11' } },
        });
        expired.status = QueueStatus.AUTH_ERROR;
        (queueStore.cleanupTerminal as jest.Mock).mockReturnValueOnce([
          expired,
        ]);
        (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue(
          [],
        );

        jest.useRealTimers();
        await manager.processQueue();
        jest.useFakeTimers();

        expect(handler).toHaveBeenCalledWith(
          expect.objectContaining({
            mutationId: 'auth-expired',
            entityId: 'list-11',
            error: expect.objectContaining({ type: 'auth' }),
          }),
        );
      });

      it('withdraws a pending write that passed the age limit and tells the user', async () => {
        mockedGetState.mockReturnValue({
          user: { id: 'user-1' },
          accessToken: 'token',
          isOnline: true,
        });
        const handler = jest.fn();
        manager.setFailureHandler(handler);
        const aged = makeMutation({
          id: 'aged-out',
          ...queuedMutationFor(UpdateShoppingListDocument),
          variables: { input: { id: 'list-13' } },
          status: QueueStatus.FAILED,
          lastError: {
            type: 'unknown',
            message: 'expired',
            code: 'OFFLINE_SYNC_WINDOW_EXPIRED',
            timestamp: 0,
            retryable: false,
          },
        });
        (queueStore.expireStalePending as jest.Mock).mockReturnValueOnce([
          aged,
        ]);
        (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue(
          [],
        );

        jest.useRealTimers();
        await manager.processQueue();
        jest.useFakeTimers();

        expect(handler).toHaveBeenCalledWith(
          expect.objectContaining({
            mutationId: 'aged-out',
            entityId: 'list-13',
            error: expect.objectContaining({
              code: 'OFFLINE_SYNC_WINDOW_EXPIRED',
            }),
          }),
        );
      });

      it('leaves an aged-out SUCCESS entry alone', async () => {
        mockedGetState.mockReturnValue({
          user: { id: 'user-1' },
          accessToken: 'token',
          isOnline: true,
        });
        const handler = jest.fn();
        manager.setFailureHandler(handler);

        const done = makeMutation({ id: 'done-1' });
        done.status = QueueStatus.SUCCESS;
        (queueStore.cleanupTerminal as jest.Mock).mockReturnValueOnce([done]);
        (queueStore.getPendingMutationsForUser as jest.Mock).mockReturnValue(
          [],
        );

        jest.useRealTimers();
        await manager.processQueue();
        jest.useFakeTimers();

        expect(handler).not.toHaveBeenCalled();
      });
    });
  });
});

// A session the server ended must not leave a timer waiting to replay against
// credentials that cannot come back.
describe('session teardown step', () => {
  it('cancels a pending drain without touching the queued entries', async () => {
    const { queueManager } = require('../queueManager');
    const { runSessionTeardown } = require('#store/sessionTeardown');

    jest.useFakeTimers();
    const processQueue = jest
      .spyOn(queueManager, 'processQueue')
      .mockResolvedValue(undefined);
    (queueStore.clearQueueForUser as jest.Mock).mockClear();
    (queueStore.clearCurrentUserId as jest.Mock).mockClear();

    queueManager.requestDrain(600);
    queueManager['rerunAfterPass'] = true;
    await runSessionTeardown();
    jest.advanceTimersByTime(5000);

    expect(processQueue).not.toHaveBeenCalled();
    expect(queueManager['rerunAfterPass']).toBe(false);
    // The entries stay: a rejected refresh token is not the user choosing to
    // discard unsynced work. Only `onLogout` deletes them.
    expect(queueStore.clearQueueForUser).not.toHaveBeenCalled();
    // The RAM mirror goes, so the next session reads the blob rather than the
    // previous user's entries still sitting in memory.
    expect(queueStore.invalidateCache).toHaveBeenCalled();
    // Nobody is signed in, so a launch shows no one their entries.
    expect(queueStore.clearCurrentUserId).toHaveBeenCalled();

    processQueue.mockRestore();
    jest.useRealTimers();
  });
});
