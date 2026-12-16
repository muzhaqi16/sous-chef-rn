import { ApolloClient, type OperationVariables } from '@apollo/client';
import type { DocumentNode } from 'graphql';
import { MockLink } from '@apollo/client/testing';
import { makeCache } from '#apollo/cache';
import { APOLLO_DEFAULT_OPTIONS } from '#apollo/defaultOptions';
import { pendingWritesOf } from '#apollo/pendingWrites/pendingWrites';
import { registerQueueFailureHandler } from '#apollo/offlineQueue/queueFailureHandler';
import { queueManager } from '#apollo/offlineQueue/queueManager';
import { queueStore } from '#apollo/offlineQueue/queueStore';
import { heldRecipe } from '#entities/recipe/heldRecipes';
import { RECIPE_REVIEW_TABLE } from '#entities/recipe/recipeRows.generated';
import {
  CreateRecipeReviewDocument,
  UpdateRecipeReviewDocument,
} from '#features/recipes/graphql/recipeReview.generated';
import { RecipeReviewForConflictDocument } from '../recipeConflict.generated';
import { ErrorCode, RecipeStatus } from '#graphql/generated/schemaTypes';
import { heldReplica } from '#replica/heldReplica';
import { readRow } from '#replica/rowTables';
import { toastService } from '#services/toastService';
import { storage } from '#store/deviceStorage';
import { useStore } from '#store';
import {
  completeMockedResponse,
  recordMock,
  type RecordedMock,
} from '#/test-utils/apolloMockProvider';
import {
  landRecipes,
  landReviews,
  recipeReviewRow,
  recipeRow,
} from '#/test-utils/fixtures/recipeFixtures';
import {
  attachReplicaForSeeds,
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import {
  makeQueuedMutation,
  queuedMutationFor,
} from '#/test-utils/queuedMutation';

/**
 * A review write made offline, replayed on a real client, queue and replica.
 * Only the server is scripted.
 */

let mockClient: ApolloClient | null = null;
jest.mock('#apollo/clientRegistry', () => ({
  getApolloClient: () => mockClient,
  requireApolloClient: () => mockClient,
  registerApolloClient: jest.fn(),
  clearApolloClient: jest.fn(),
}));

const SOUP = recipeRow({
  id: 'recipe-1',
  status: RecipeStatus.Published,
  averageRating: 3,
  totalReviews: 1,
  rating3Count: 1,
});
const MINE = recipeReviewRow({
  id: 'rev-2',
  userId: 'user-1',
  rating: 3,
  version: 2,
});

/** The server, answering in this order. */
function serverAnswers(...answers: RecordedMock[]): ApolloClient {
  const cache = makeCache();
  attachReplicaForSeeds(cache);
  landRecipes([SOUP]);
  const client = new ApolloClient({
    cache,
    dataMasking: true,
    defaultOptions: APOLLO_DEFAULT_OPTIONS,
    link: new MockLink(answers.map(({ mock }) => completeMockedResponse(mock))),
  });
  mockClient = client;
  return client;
}

/** A write made offline and queued. */
function queueWrite(
  client: ApolloClient,
  id: string,
  document: DocumentNode,
  variables: OperationVariables,
  inputs: Record<string, unknown>,
): void {
  const writes = pendingWritesOf(client.cache);
  const write = writes.begin(document, variables, inputs);
  writes.markQueued(write.id);
  queueStore.addMutation(
    makeQueuedMutation({
      id,
      ...queuedMutationFor(document),
      variables: write.variables,
      pendingWrite: { id: write.id, inputs: write.inputs },
    }),
  );
}

const heldReview = (id: string) => {
  const store = heldReplica();
  return store ? readRow(store, RECIPE_REVIEW_TABLE, id) : null;
};

const drain = () => queueManager.processQueue();

let toastError: jest.SpyInstance;
// A sent entry leaves the queue on a timer, which must find nothing of a later test's.
let entries = 0;
let ENTRY = '';

beforeEach(() => {
  jest.clearAllMocks();
  entries += 1;
  ENTRY = `review-write-${entries}`;
  openReplicaForSeeds();
  storage.clearAll();
  queueStore.invalidateCache();
  queueStore.setCurrentUserId('user-1');
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'test@souschef.dev',
      isEmailVerified: true,
      isOnboarded: true,
    },
    accessToken: 'token',
    isOnline: true,
    apiReachable: true,
  });
  registerQueueFailureHandler();
  toastError = jest.spyOn(toastService, 'error').mockImplementation();
});

afterEach(async () => {
  storage.clearAll();
  queueStore.invalidateCache();
  await queueManager.whenIdle();
  dropReplicaForSeeds();
  jest.restoreAllMocks();
});

describe('a review edit made offline', () => {
  it('over a rating the server moved too is kept for the person', async () => {
    const stale = recordMock(UpdateRecipeReviewDocument, {
      data: {
        updateRecipeReview: {
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
          message: 'stale',
        },
      },
      maxUsageCount: 1,
    });
    const server = recordMock(RecipeReviewForConflictDocument, {
      data: {
        recipeReview: {
          __typename: 'RecipeReview',
          id: 'rev-2',
          version: 3,
          rating: 4,
        },
      },
    });
    const client = serverAnswers(stale, server);
    landReviews([MINE]);
    queueWrite(
      client,
      ENTRY,
      UpdateRecipeReviewDocument,
      { input: { id: 'rev-2', version: 2, rating: 5 } },
      { now: '2026-12-05T10:00:00.000Z' },
    );
    expect(heldReview('rev-2')?.rating).toBe(5);

    await drain();

    expect(stale.fired).toHaveLength(1);
    expect(queueStore.getRefused().map(({ id }) => id)).toEqual([ENTRY]);
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(heldReview('rev-2')?.rating).toBe(4);
  });
});

describe('a review written offline', () => {
  // Its counts are the pull's after the queue drains: a replay names no recipe.
  it('converges on the review an earlier send made', async () => {
    const replayed = recordMock(CreateRecipeReviewDocument, {
      data: {
        createRecipeReview: {
          __typename: 'CreateRecipeReviewPayload',
          recipeReview: recipeReviewRow({
            id: 'rev-new',
            userId: 'user-1',
            rating: 4,
            version: 1,
            isVerifiedCook: true,
          }),
          recipe: null,
        },
      },
      maxUsageCount: 1,
    });
    const client = serverAnswers(replayed);
    landReviews([recipeReviewRow({ id: 'rev-1', rating: 3 })]);
    queueWrite(
      client,
      ENTRY,
      CreateRecipeReviewDocument,
      { input: { id: 'rev-new', recipeId: SOUP.id, rating: 4 } },
      { writerId: 'user-1', now: '2026-12-05T10:00:00.000Z' },
    );
    expect(heldRecipe(SOUP.id)?.totalReviews).toBe(2);

    await drain();

    expect(replayed.fired).toHaveLength(1);
    expect(toastError).not.toHaveBeenCalled();
    expect(queueStore.getPendingMutationsForUser('user-1')).toEqual([]);
    expect(heldReview('rev-new')).toMatchObject({
      rating: 4,
      isVerifiedCook: true,
    });
  });
});
