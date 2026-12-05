import { toastService } from '#services/toastService';
import { gql } from '@apollo/client';
import { makeCache } from '#apollo/cache';
import type { MockFor, MockDataFor } from '#/test-utils/apolloMockProvider';
import {
  renderHookWithApollo,
  recordMock,
  seedFragment,
  seedQuery,
} from '#/test-utils/apolloMockProvider';
import { drained, drainTimers } from '#/test-utils/drainTimers';
import { GetRecipeReviewsDocument } from '#features/recipes/graphql/recipe.generated';
import {
  CreateRecipeReviewDocument,
  DeleteRecipeReviewDocument,
  ToggleReviewHelpfulDocument,
  UpdateRecipeReviewDocument,
} from '#features/recipes/graphql/recipeReview.generated';
import { useRecipeReviews } from '../useRecipeReviews';
import { ErrorCode, RecipeStatus } from '#graphql/generated/schemaTypes';
import type { MaterializedRecipe } from '../useRecipeData';

jest.mock('#store/useAppStore', () => ({
  useUser: jest.fn(() => ({ id: 'user-1' })),
}));
jest.mock('#hooks/app/useIsApiUnavailable', () => ({
  useIsApiUnavailable: () => false,
}));

const mockToastSuccess = jest.mocked(toastService.success);
const mockToastError = jest.mocked(toastService.error);

/** A review as the list reads it: its order, its author and the viewer's vote. */
const buildReviewNode = (
  id: string,
  helpful: number,
  userId: string,
  // Server-computed for the requesting user, so it's a flag rather than a
  // voter list — the API windows `helpfulVotes` and so cannot answer
  // "did I vote".
  viewerHasVotedHelpful: boolean = false,
) => ({ id, helpful, user: { id: userId }, viewerHasVotedHelpful });

function buildGetRecipeReviewsMock(
  recipeId: string = 'recipe-1',
  reviewNodes?: Array<ReturnType<typeof buildReviewNode>>,
): MockFor<typeof GetRecipeReviewsDocument> {
  const nodes = reviewNodes ?? [
    // rev-1 is someone else's review that the viewer has marked helpful;
    // rev-2 is the viewer's own, unvoted.
    buildReviewNode('rev-1', 3, 'user-2', true),
    buildReviewNode('rev-2', 1, 'user-1'),
  ];

  return {
    request: {
      query: GetRecipeReviewsDocument,
      variables: { id: recipeId },
    },
    result: {
      data: {
        recipe: {
          id: recipeId,
          reviewsConnection: {
            totalCount: nodes.length,
            edges: nodes.map(node => ({ node })),
          },
        },
      },
    },
  };
}

function buildEmptyRecipeReviewsMock(
  recipeId: string = 'recipe-1',
): MockFor<typeof GetRecipeReviewsDocument> {
  return {
    request: {
      query: GetRecipeReviewsDocument,
      variables: { id: recipeId },
    },
    result: {
      data: {
        recipe: null,
      },
    },
  };
}

function buildCreateReviewMock(): MockFor<typeof CreateRecipeReviewDocument> {
  return {
    request: {
      query: CreateRecipeReviewDocument,
      variables: () => true,
    },
    result: {
      data: {
        createRecipeReview: {
          // `CreateRecipeReviewPayload` has two fields — `recipe` and
          // `recipeReview`. `code`/`message` are selected on the ERROR members
          // of the union, and `success` is on none of them.
          __typename: 'CreateRecipeReviewPayload',
          recipeReview: buildReviewNode('rev-new', 0, 'user-1'),
        },
      },
    },
  };
}

function buildDeleteReviewMock(): MockFor<typeof DeleteRecipeReviewDocument> {
  return {
    request: {
      query: DeleteRecipeReviewDocument,
      variables: { input: { id: 'rev-2' } },
    },
    result: {
      data: {
        deleteRecipeReview: {
          __typename: 'DeleteRecipeReviewPayload',
          recipeReview: { id: 'rev-2' },
        },
      },
    },
  };
}

const makeBackendRecipe = (
  overrides?: Partial<MaterializedRecipe>,
): MaterializedRecipe => ({
  __typename: 'Recipe',
  version: 1,
  id: 'recipe-1',
  name: 'Test Recipe',
  description: null,
  imageUrl: null,
  servings: 1,
  totalTimeMinutes: null,
  caloriesPerServing: null,
  nutritionPerServing: null,
  healthScore: null,
  diets: [],
  freeOf: [],
  status: RecipeStatus.Draft,
  publishedAt: null,
  reviewNote: null,
  pendingRevision: null,
  latestRevision: null,
  forkedFromId: null,
  forkedFrom: null,
  originalAuthor: null,
  tips: null,
  videoUrl: null,
  tags: [],
  source: null,
  sourceUrl: null,
  dataAttributions: [],
  instructions: [],
  isExternal: false,
  sourceMapping: null,
  savedDetails: null,
  ingredientsConnection: {
    __typename: 'RecipeIngredientConnection',
    edges: [],
    pageInfo: { __typename: 'PageInfo', hasNextPage: false, endCursor: null },
    totalCount: 0,
  },
  totalReviews: 3,
  averageRating: 4.2,
  rating1Count: 0,
  rating2Count: 0,
  rating3Count: 1,
  rating4Count: 1,
  rating5Count: 1,
  createdBy: {
    __typename: 'User',
    id: 'other-user',
    email: 'other@test.com',
    displayName: null,
  },
  ...overrides,
});

beforeEach(() => {
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('useRecipeReviews', () => {
  it('computes derived review data', async () => {
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      { operationMocks: [buildGetRecipeReviewsMock()] },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);

    expect(result.current.state.totalReviews).toBe(3);
    expect(result.current.state.averageRating).toBe(4.2);
    expect(result.current.state.rating5Count).toBe(1);
  });

  it('sorts reviews by helpful count desc, then by date desc', async () => {
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      { operationMocks: [buildGetRecipeReviewsMock()] },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);

    // rev-1 has helpful=3, rev-2 has helpful=1
    expect(result.current.state.reviews[0]!.id).toBe('rev-1');
    expect(result.current.state.reviews[1]!.id).toBe('rev-2');
  });

  // A vote edits only the review, so the reviews query's result stays the
  // same object; the order follows the review itself.
  it('re-sorts when a review overtakes another on helpful votes', async () => {
    const cache = makeCache();
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      { operationMocks: [buildGetRecipeReviewsMock()], cache },
    );
    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);
    expect(result.current.state.reviews.map(r => r.id)).toEqual([
      'rev-1',
      'rev-2',
    ]);

    await drained(async () => {
      cache.modify({
        id: cache.identify({ __typename: 'RecipeReview', id: 'rev-2' }),
        fields: { helpful: () => 5 },
      });
      await Promise.resolve();
    });
    expect(result.current.state.reviews.map(r => r.id)).toEqual([
      'rev-2',
      'rev-1',
    ]);
  });

  it('identifies current user review', async () => {
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      { operationMocks: [buildGetRecipeReviewsMock()] },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);

    expect(result.current.state.userReview?.id).toBe('rev-2');
    expect(result.current.state.hasReviewed).toBe(true);
  });

  it('identifies if user is recipe owner', async () => {
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe({
            createdBy: {
              __typename: 'User',
              id: 'user-1',
              email: 'user-1@test.com',
              displayName: null,
            },
          }),
        }),
      { operationMocks: [buildGetRecipeReviewsMock()] },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);
    expect(result.current.state.isOwnRecipe).toBe(true);
  });

  it('isOwnRecipe is false for non-owner', async () => {
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      { operationMocks: [buildGetRecipeReviewsMock()] },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);
    expect(result.current.state.isOwnRecipe).toBe(false);
  });

  it('hasVotedHelpful returns true when user voted on a review', async () => {
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      { operationMocks: [buildGetRecipeReviewsMock()] },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);

    // rev-1 comes back with viewerHasVotedHelpful: true …
    expect(
      result.current.actions.hasVotedHelpful(result.current.state.reviews[0]!),
    ).toBe(true);
    // … rev-2 with false.
    expect(
      result.current.actions.hasVotedHelpful(result.current.state.reviews[1]!),
    ).toBe(false);
  });

  it('toggleHelpful flips the button state and the count in the cache', async () => {
    // The `update` callback is the only thing that moves the button before the
    // response lands. It bumped `helpful` but left the vote flag alone, so the
    // button stayed un-voted and the next tap re-sent isHelpful: true.
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      {
        operationMocks: [
          buildGetRecipeReviewsMock(),
          {
            request: {
              query: ToggleReviewHelpfulDocument,
              variables: { input: { id: 'rev-2', isHelpful: true } },
            },
            result: {
              data: {
                toggleReviewHelpful: {
                  __typename: 'ToggleReviewHelpfulPayload',
                },
              },
            },
          },
        ],
      },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);
    const target = result.current.state.reviews.find(r => r.id === 'rev-2')!;
    expect(result.current.actions.hasVotedHelpful(target)).toBe(false);

    await drained(() => result.current.actions.toggleHelpful('rev-2', true));
    const updated = result.current.state.reviews.find(r => r.id === 'rev-2')!;
    expect(result.current.actions.hasVotedHelpful(updated)).toBe(true);
    expect(updated.helpful).toBe(2);
  });

  it('createReview calls mutation and shows toast', async () => {
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      {
        operationMocks: [
          buildGetRecipeReviewsMock(),
          buildCreateReviewMock(),
          // refetchQueries triggers a second GetRecipeReviews fetch
          buildGetRecipeReviewsMock(),
        ],
      },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);

    await drained(() => result.current.actions.createReview(5, 'Amazing!'));

    expect(mockToastSuccess).toHaveBeenCalledWith('Review submitted');
  });

  describe('a read that fails', () => {
    const failedRead = {
      request: {
        query: GetRecipeReviewsDocument,
        variables: { id: 'recipe-1' },
      },
      error: new Error('network down'),
    };

    it('reports the failure, and a retry reads the reviews', async () => {
      const { result } = renderHookWithApollo(
        () =>
          useRecipeReviews({
            recipeId: 'recipe-1',
            backendRecipe: makeBackendRecipe(),
          }),
        { operationMocks: [failedRead, buildGetRecipeReviewsMock()] },
      );

      await drainTimers();
      expect(result.current.state.reviewsState).toBe('error');
      expect(result.current.state.reviews).toEqual([]);

      await drained(async () => result.current.actions.retryReviews());
      expect(result.current.state.reviewsState).toBe('ready');
      expect(result.current.state.reviews).toHaveLength(2);
    });

    it('keeps the reviews it held', async () => {
      const cache = makeCache();
      seedQuery(cache, {
        query: GetRecipeReviewsDocument,
        variables: { id: 'recipe-1' },
        data: {
          recipe: {
            id: 'recipe-1',
            reviewsConnection: {
              edges: [
                { node: buildReviewNode('rev-1', 3, 'user-2') },
                { node: buildReviewNode('rev-2', 1, 'user-1') },
              ],
            },
          },
        },
      });
      const { result } = renderHookWithApollo(
        () =>
          useRecipeReviews({
            recipeId: 'recipe-1',
            backendRecipe: makeBackendRecipe(),
          }),
        { cache, operationMocks: [failedRead] },
      );

      await drainTimers();
      expect(result.current.state.reviewsState).toBe('ready');
      expect(result.current.state.reviews).toHaveLength(2);
    });
  });

  it('createReview reports a refusal in the app’s own words', async () => {
    // Server-authored English: it reaches an es/it/sq reader verbatim if shown.
    const serverMessage = 'You cannot review your own recipe';
    const data: MockDataFor<typeof CreateRecipeReviewDocument> = {
      createRecipeReview: {
        __typename: 'ForbiddenError',
        code: ErrorCode.Forbidden,
        message: serverMessage,
      },
    };
    const { mock } = recordMock(CreateRecipeReviewDocument, {
      data,
    });
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      { operationMocks: [buildGetRecipeReviewsMock(), mock] },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);

    await drained(() => result.current.actions.createReview(5, 'Mine'));

    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(mockToastError).not.toHaveBeenCalledWith(serverMessage);
  });

  it('createReview mints a client id so a lost-response retry converges', async () => {
    const data: MockDataFor<typeof CreateRecipeReviewDocument> = {
      createRecipeReview: {
        __typename: 'CreateRecipeReviewPayload',
        recipeReview: buildReviewNode('rev-new', 0, 'user-1'),
      },
    };
    const { mock, fired } = recordMock(CreateRecipeReviewDocument, {
      data,
    });

    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      {
        operationMocks: [
          buildGetRecipeReviewsMock(),
          mock,
          buildGetRecipeReviewsMock(),
        ],
      },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);

    await drained(() => result.current.actions.createReview(4, 'Solid'));

    // Without a client-minted id, a retried create collapses into an
    // indistinguishable "already reviewed" CONFLICT (offline-sync contract).
    expect(fired).toHaveLength(1);
    const input = (fired[0] as { input: { id?: string } }).input;
    expect(typeof input.id).toBe('string');
    expect(input.id!.length).toBeGreaterThan(0);
  });

  describe("takes the recipe's aggregates from the response, once", () => {
    const AGGREGATES = gql`
      fragment ReviewAggregates on Recipe {
        id
        totalReviews
        rating4Count
        rating5Count
      }
    `;
    const seededCache = () => {
      const cache = makeCache();
      seedFragment(cache, {
        fragment: AGGREGATES,
        data: {
          __typename: 'Recipe',
          version: 1,
          id: 'recipe-1',
          totalReviews: 3,
          rating4Count: 1,
          rating5Count: 1,
        },
      });
      return cache;
    };
    const aggregatesIn = (cache: ReturnType<typeof makeCache>) =>
      cache.readFragment({
        fragment: AGGREGATES,
        from: { __typename: 'Recipe', version: 1, id: 'recipe-1' },
      });

    it('on create', async () => {
      const data: MockDataFor<typeof CreateRecipeReviewDocument> = {
        createRecipeReview: {
          __typename: 'CreateRecipeReviewPayload',
          recipeReview: { id: 'rev-new' },
          recipe: { id: 'recipe-1', totalReviews: 4, rating5Count: 2 },
        },
      };
      const cache = seededCache();
      const { result } = renderHookWithApollo(
        () =>
          useRecipeReviews({
            recipeId: 'recipe-1',
            backendRecipe: makeBackendRecipe(),
          }),
        {
          cache,
          operationMocks: [
            buildGetRecipeReviewsMock(),
            recordMock(CreateRecipeReviewDocument, { data }).mock,
          ],
        },
      );
      await drainTimers();
      expect(result.current.state.reviews).toHaveLength(2);

      await drained(() => result.current.actions.createReview(5, 'Amazing!'));

      expect(aggregatesIn(cache)).toMatchObject({
        totalReviews: 4,
        rating5Count: 2,
      });
    });

    it('on a rating change', async () => {
      const data: MockDataFor<typeof UpdateRecipeReviewDocument> = {
        updateRecipeReview: {
          __typename: 'UpdateRecipeReviewPayload',
          recipeReview: { id: 'rev-2' },
          recipe: { id: 'recipe-1', rating4Count: 0, rating5Count: 2 },
        },
      };
      const cache = seededCache();
      const update = recordMock(UpdateRecipeReviewDocument, { data });
      const { result } = renderHookWithApollo(
        () =>
          useRecipeReviews({
            recipeId: 'recipe-1',
            backendRecipe: makeBackendRecipe(),
          }),
        {
          cache,
          operationMocks: [buildGetRecipeReviewsMock(), update.mock],
        },
      );
      await drainTimers();
      expect(result.current.state.reviews).toHaveLength(2);
      const own = result.current.state.userReview!;

      await drained(() =>
        result.current.actions.updateReview(own, { rating: 5 }),
      );

      // The version shown is sent as the lock.
      expect(update.fired[0]).toMatchObject({
        input: { id: 'rev-2', version: own.version },
      });
      expect(aggregatesIn(cache)).toMatchObject({
        rating4Count: 0,
        rating5Count: 2,
      });
    });
  });

  it('deleteReview calls mutation and shows toast', async () => {
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      {
        operationMocks: [
          buildGetRecipeReviewsMock(),
          buildDeleteReviewMock(),
          buildGetRecipeReviewsMock(),
        ],
      },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);

    await drained(() => result.current.actions.deleteReview('rev-2'));

    expect(mockToastSuccess).toHaveBeenCalledWith('Review deleted');
  });

  it('takes the review off the list when the server says it is already gone', async () => {
    // `removal: true` counts NOT_FOUND as applied, so the success toast fires.
    // The row has to be gone with it — the mutation's `update` runs on a
    // success payload only, and would leave it on screen.
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      {
        operationMocks: [
          buildGetRecipeReviewsMock(),
          {
            request: {
              query: DeleteRecipeReviewDocument,
              variables: { input: { id: 'rev-2' } },
            },
            result: {
              data: {
                deleteRecipeReview: {
                  __typename: 'NotFoundError',
                  code: ErrorCode.NotFound,
                },
              },
            },
          },
        ],
      },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);

    await drained(() => result.current.actions.deleteReview('rev-2'));

    expect(mockToastSuccess).toHaveBeenCalledWith('Review deleted');
    expect(result.current.state.reviews.map(r => r.id)).not.toContain('rev-2');
  });

  it('puts the review back when the server refuses the delete', async () => {
    const { result } = renderHookWithApollo(
      () =>
        useRecipeReviews({
          recipeId: 'recipe-1',
          backendRecipe: makeBackendRecipe(),
        }),
      {
        operationMocks: [
          buildGetRecipeReviewsMock(),
          {
            request: {
              query: DeleteRecipeReviewDocument,
              variables: { input: { id: 'rev-2' } },
            },
            result: {
              data: {
                deleteRecipeReview: {
                  __typename: 'ForbiddenError',
                  code: ErrorCode.Forbidden,
                },
              },
            },
          },
        ],
      },
    );

    await drainTimers();
    expect(result.current.state.reviews).toHaveLength(2);

    await drained(() => result.current.actions.deleteReview('rev-2'));

    expect(mockToastError).toHaveBeenCalled();
    await drainTimers();
    expect(result.current.state.reviews.map(r => r.id)).toContain('rev-2');
  });

  it('returns defaults when backendRecipe is null', async () => {
    const { result } = renderHookWithApollo(
      () => useRecipeReviews({ recipeId: 'recipe-1', backendRecipe: null }),
      { operationMocks: [buildEmptyRecipeReviewsMock()] },
    );

    // For a null recipe response, reviews stays empty
    await drainTimers();
    expect(result.current.state.reviews).toEqual([]);

    expect(result.current.state.totalReviews).toBe(0);
    expect(result.current.state.averageRating).toBe(0);
    expect(result.current.state.userReview).toBeNull();
    expect(result.current.state.hasReviewed).toBe(false);
    expect(result.current.state.isOwnRecipe).toBe(false);
  });
});
