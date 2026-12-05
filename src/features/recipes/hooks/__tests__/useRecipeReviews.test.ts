import { toastService } from '#services/toastService';
import { act } from '@testing-library/react-native';
import {
  recordMock,
  renderHookWithApollo,
  type MockedResponse,
} from '#/test-utils/apolloMockProvider';
import { drainTimers } from '#/test-utils/drainTimers';
import {
  landRecipes,
  landReviews,
  landSaves,
  recipeReviewRow,
  recipeRow,
} from '#/test-utils/fixtures/recipeFixtures';
import {
  dropReplicaForSeeds,
  openReplicaForSeeds,
} from '#/test-utils/listRowSeed';
import { heldRecipe, useHeldRecipe } from '#entities/recipe/heldRecipes';
import type { RecipeRow } from '#entities/recipe/recipeRows.generated';
import { GetRecipeReviewsDocument } from '#features/recipes/graphql/recipe.generated';
import {
  CreateRecipeReviewDocument,
  DeleteRecipeReviewDocument,
  ToggleReviewHelpfulDocument,
  UpdateRecipeReviewDocument,
} from '#features/recipes/graphql/recipeReview.generated';
import { ErrorCode, RecipeStatus } from '#graphql/generated/schemaTypes';
import { useStore } from '#store';
import { useRecipeReviews, type ReviewedRecipe } from '../useRecipeReviews';

jest.mock('#utils/generateEntityId', () => ({
  generateEntityId: jest.fn(() => 'rev-new'),
}));

const mockToastSuccess = jest.mocked(toastService.success);
const mockToastError = jest.mocked(toastService.error);

const BO = {
  __typename: 'User',
  id: 'user-2',
  displayName: 'Bo',
  profile: null,
} as const;
const CY = { ...BO, id: 'user-3', displayName: 'Cy' };
const ME = { ...BO, id: 'user-1', displayName: 'Me' };

const SOUP = recipeRow({
  id: 'recipe-1',
  name: 'Soup',
  status: RecipeStatus.Published,
  averageRating: 4,
  totalReviews: 2,
  rating3Count: 1,
  rating5Count: 1,
});
/** Bo's five stars, which three people found helpful, and Cy's newer three. */
const BOS = recipeReviewRow({
  id: 'rev-1',
  userId: BO.id,
  user: BO,
  rating: 5,
  helpful: 3,
});
const CYS = recipeReviewRow({
  id: 'rev-3',
  userId: CY.id,
  user: CY,
  rating: 3,
  createdAt: '2026-11-02T10:00:00.000Z',
});
/** The person's own three stars, in place of Cy's. */
const MINE = recipeReviewRow({
  id: 'rev-2',
  userId: ME.id,
  user: ME,
  rating: 3,
  version: 2,
});

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  openReplicaForSeeds();
  useStore.setState({
    user: {
      id: 'user-1',
      email: 'cook@example.com',
      emailVerified: true,
      onBoarded: true,
    },
  });
  landSaves([]);
});

afterEach(() => {
  dropReplicaForSeeds();
  useStore.setState({ user: null, isOnline: true, apiReachable: null });
  jest.useRealTimers();
});

/** The reviews of a recipe the device holds, beside its row as it shows. */
function renderHeld(operationMocks: MockedResponse[] = []) {
  return renderHookWithApollo(
    () =>
      useRecipeReviews({
        recipeId: SOUP.id,
        recipe: useHeldRecipe(SOUP.id).recipe,
      }),
    { operationMocks },
  );
}

/** The reviews of a recipe opened from search, which no held scope reaches. */
function renderOnline(
  recipe: ReviewedRecipe,
  operationMocks: MockedResponse[] = [],
) {
  return renderHookWithApollo(
    () => useRecipeReviews({ recipeId: 'recipe-9', recipe }),
    { operationMocks },
  );
}

type Rendered = ReturnType<typeof renderHeld>['result'];

/** Runs one write to its toast, or to its end where it tells nothing. */
async function write(
  result: Rendered,
  run: (actions: Rendered['current']['actions']) => Promise<void>,
) {
  act(() => {
    void run(result.current.actions);
  });
  await drainTimers();
}

const held = (): RecipeRow | null => heldRecipe(SOUP.id);

const queued = {
  create: () =>
    recordMock(CreateRecipeReviewDocument, {
      data: { createRecipeReview: null },
    }),
  update: () =>
    recordMock(UpdateRecipeReviewDocument, {
      data: { updateRecipeReview: null },
    }),
  delete: () =>
    recordMock(DeleteRecipeReviewDocument, {
      data: { deleteRecipeReview: null },
    }),
  vote: () =>
    recordMock(ToggleReviewHelpfulDocument, {
      data: { toggleReviewHelpful: null },
    }),
};

describe('a held recipe', () => {
  beforeEach(() => {
    landRecipes([SOUP]);
    landReviews([BOS, CYS]);
  });

  it('reads its reviews from the device, most helpful first', () => {
    const { result } = renderHeld();

    expect(result.current.state.reviews.map(review => review.id)).toEqual([
      'rev-1',
      'rev-3',
    ]);
    expect(result.current.state).toMatchObject({
      reviewsState: 'ready',
      totalReviews: 2,
      averageRating: 4,
      rating5Count: 1,
      userReview: null,
      hasReviewed: false,
      isOwnRecipe: false,
    });
  });

  it("finds the person's own review", () => {
    landReviews([MINE]);
    const { result } = renderHeld();

    expect(result.current.state.userReview?.id).toBe('rev-2');
    expect(result.current.state.hasReviewed).toBe(true);
  });

  it('is the own recipe of the person who wrote it', () => {
    landRecipes([{ ...SOUP, createdBy: ME, createdById: ME.id }]);
    const { result } = renderHeld();

    expect(result.current.state.isOwnRecipe).toBe(true);
  });

  it('shows a review written offline at once, with the counts moved', async () => {
    const { result } = renderHeld([queued.create().mock]);

    await write(result, actions => actions.createReview(4, 'Lovely'));

    expect(result.current.state.userReview).toMatchObject({
      id: 'rev-new',
      rating: 4,
      comment: 'Lovely',
      user: { id: 'user-1' },
    });
    expect(held()).toMatchObject({
      totalReviews: 3,
      averageRating: 4,
      rating3Count: 1,
      rating4Count: 1,
      rating5Count: 1,
    });
    expect(result.current.state.totalReviews).toBe(3);
    expect(mockToastSuccess).toHaveBeenCalledTimes(1);
  });

  it("lands the server's review and counts once it answers", async () => {
    const created = recordMock(CreateRecipeReviewDocument, {
      data: {
        createRecipeReview: {
          __typename: 'CreateRecipeReviewPayload',
          recipeReview: recipeReviewRow({
            id: 'rev-new',
            userId: ME.id,
            user: ME,
            rating: 4,
            verified: true,
          }),
          recipe: {
            id: SOUP.id,
            version: SOUP.version,
            averageRating: 4,
            totalReviews: 3,
            rating1Count: 0,
            rating2Count: 0,
            rating3Count: 1,
            rating4Count: 1,
            rating5Count: 1,
          },
        },
      },
    });
    const { result } = renderHeld([created.mock]);

    await write(result, actions => actions.createReview(4));

    expect(created.fired).toEqual([
      {
        input: {
          id: 'rev-new',
          recipeId: SOUP.id,
          rating: 4,
          comment: undefined,
        },
      },
    ]);
    expect(result.current.state.userReview?.verified).toBe(true);
    expect(held()?.totalReviews).toBe(3);
  });

  it('shows an edit made offline at once, with the average moved', async () => {
    landReviews([MINE]);
    landRecipes([{ ...SOUP, totalReviews: 3, averageRating: 11 / 3 }]);
    const { result } = renderHeld([queued.update().mock]);

    await write(result, actions =>
      actions.updateReview({ id: 'rev-2', version: 2 }, { rating: 5 }),
    );

    expect(result.current.state.userReview?.rating).toBe(5);
    expect(held()).toMatchObject({
      averageRating: 13 / 3,
      rating3Count: 1,
      rating5Count: 2,
    });
  });

  it('sends the version shown, keyed so a resend converges', async () => {
    landReviews([MINE]);
    const updated = queued.update();
    const { result } = renderHeld([updated.mock]);

    await write(result, actions =>
      actions.updateReview({ id: 'rev-2', version: 2 }, { comment: 'Better' }),
    );

    expect(updated.fired).toEqual([
      {
        input: expect.objectContaining({
          id: 'rev-2',
          version: 2,
          comment: 'Better',
          idempotencyKey: expect.any(String),
        }),
      },
    ]);
  });

  it('shows the review as the server holds it when an edit meets a newer version', async () => {
    landReviews([MINE]);
    const stale = recordMock(UpdateRecipeReviewDocument, {
      data: {
        updateRecipeReview: {
          __typename: 'ConflictError',
          code: ErrorCode.VersionConflict,
          message: 'stale',
        },
      },
    });
    const { result } = renderHeld([stale.mock]);

    await write(result, actions =>
      actions.updateReview({ id: 'rev-2', version: 2 }, { rating: 1 }),
    );

    expect(result.current.state.userReview?.rating).toBe(3);
    expect(held()?.rating1Count).toBe(0);
    expect(mockToastError).toHaveBeenCalledTimes(1);
    expect(mockToastSuccess).not.toHaveBeenCalled();
  });

  it('removes a review deleted offline, with the counts moved', async () => {
    landReviews([MINE]);
    const { result } = renderHeld([queued.delete().mock]);

    await write(result, actions => actions.deleteReview('rev-2'));

    expect(result.current.state.userReview).toBeNull();
    expect(result.current.state.reviews.map(review => review.id)).toEqual([
      'rev-1',
      'rev-3',
    ]);
    expect(held()).toMatchObject({ totalReviews: 2, rating3Count: 1 });
    expect(mockToastSuccess).toHaveBeenCalledTimes(1);
  });

  it('puts a deleted review back when the server refuses the delete', async () => {
    landReviews([MINE]);
    landRecipes([{ ...SOUP, totalReviews: 3, rating3Count: 2 }]);
    const refused = recordMock(DeleteRecipeReviewDocument, {
      data: {
        deleteRecipeReview: {
          __typename: 'ForbiddenError',
          code: ErrorCode.Forbidden,
          message: 'no',
        },
      },
    });
    const { result } = renderHeld([refused.mock]);

    await write(result, actions => actions.deleteReview('rev-2'));

    expect(result.current.state.userReview?.id).toBe('rev-2');
    expect(held()).toMatchObject({ totalReviews: 3, rating3Count: 2 });
    expect(mockToastError).toHaveBeenCalledTimes(1);
  });

  it('shows a helpful vote made offline, with the count moved', async () => {
    const { result } = renderHeld([queued.vote().mock]);

    await write(result, actions => actions.toggleHelpful('rev-1', true));

    const [first] = result.current.state.reviews;
    expect(first).toMatchObject({ id: 'rev-1', helpful: 4 });
    expect(result.current.actions.hasVotedHelpful(BOS)).toBe(true);
    expect(result.current.actions.hasVotedHelpful(CYS)).toBe(false);
  });

  it('takes back a vote, with the count moved', async () => {
    landReviews([], ['rev-1']);
    const { result } = renderHeld([queued.vote().mock]);
    expect(result.current.actions.hasVotedHelpful(BOS)).toBe(true);

    await write(result, actions => actions.toggleHelpful('rev-1', false));

    expect(result.current.actions.hasVotedHelpful(BOS)).toBe(false);
    expect(result.current.state.reviews[0]?.helpful).toBe(2);
  });

  it('keeps the count the vote showed once the server answers with the vote alone', async () => {
    const voted = recordMock(ToggleReviewHelpfulDocument, {
      data: {
        toggleReviewHelpful: {
          __typename: 'ToggleReviewHelpfulPayload',
          converged: false,
          reviewHelpful: {
            id: 'user:user-1:rev-1',
            reviewId: 'rev-1',
            isHelpful: true,
          },
        },
      },
    });
    const { result } = renderHeld([voted.mock]);

    await write(result, actions => actions.toggleHelpful('rev-1', true));

    expect(voted.fired).toEqual([
      {
        input: {
          id: 'rev-1',
          isHelpful: true,
          idempotencyKey: expect.any(String),
        },
      },
    ]);
    expect(result.current.state.reviews[0]?.helpful).toBe(4);
    expect(result.current.actions.hasVotedHelpful(BOS)).toBe(true);
  });
});

describe('a recipe no held scope reaches', () => {
  const FOUND = recipeRow({
    id: 'recipe-9',
    status: RecipeStatus.Published,
    totalReviews: 1,
    averageRating: 5,
    rating5Count: 1,
  });
  const reviewsRead = (reviews: ReturnType<typeof recipeReviewRow>[]) =>
    recordMock(GetRecipeReviewsDocument, {
      data: {
        recipe: {
          id: 'recipe-9',
          version: 1,
          averageRating: 5,
          totalReviews: reviews.length,
          rating1Count: 0,
          rating2Count: 0,
          rating3Count: 0,
          rating4Count: 0,
          rating5Count: reviews.length,
          reviewsConnection: {
            totalCount: reviews.length,
            edges: reviews.map(node => ({ node })),
          },
        },
      },
      maxUsageCount: 1,
    });
  const ITS_REVIEW = recipeReviewRow({
    id: 'rev-9',
    recipeId: 'recipe-9',
    userId: BO.id,
    user: BO,
    rating: 5,
    helpful: 2,
  });

  it("reads its reviews online, and the person's vote from the device", async () => {
    landReviews([], ['rev-9']);
    const { result } = renderOnline(FOUND, [reviewsRead([ITS_REVIEW]).mock]);
    await drainTimers();

    expect(result.current.state.reviews).toEqual([
      expect.objectContaining({ id: 'rev-9', helpful: 2, user: BO }),
    ]);
    expect(result.current.actions.hasVotedHelpful(ITS_REVIEW)).toBe(true);
    expect(result.current.state.totalReviews).toBe(1);
  });

  it('reads its reviews again once a write applies', async () => {
    const mine = recipeReviewRow({
      id: 'rev-new',
      recipeId: 'recipe-9',
      userId: ME.id,
      user: ME,
      rating: 5,
    });
    const created = recordMock(CreateRecipeReviewDocument, {
      data: {
        createRecipeReview: {
          __typename: 'CreateRecipeReviewPayload',
          recipeReview: mine,
          recipe: null,
        },
      },
    });
    const { result } = renderOnline(FOUND, [
      reviewsRead([ITS_REVIEW]).mock,
      created.mock,
      reviewsRead([mine, ITS_REVIEW]).mock,
    ]);
    await drainTimers();
    expect(result.current.state.hasReviewed).toBe(false);

    await write(result, actions => actions.createReview(5));
    await drainTimers();

    expect(result.current.state.userReview?.id).toBe('rev-new');
  });

  it('reports a read that fails, and a retry reads the reviews', async () => {
    const failed = recordMock(GetRecipeReviewsDocument, {
      error: new Error('down'),
      maxUsageCount: 1,
    });
    const { result } = renderOnline(FOUND, [
      failed.mock,
      reviewsRead([ITS_REVIEW]).mock,
    ]);
    await drainTimers();
    expect(result.current.state.reviewsState).toBe('error');

    act(() => {
      result.current.actions.retryReviews();
    });
    await drainTimers();

    expect(result.current.state.reviewsState).toBe('ready');
    expect(result.current.state.reviews).toHaveLength(1);
  });
});

it('reads nothing without a recipe', () => {
  const { result } = renderHookWithApollo(() =>
    useRecipeReviews({ recipeId: '', recipe: null }),
  );

  expect(result.current.state).toMatchObject({
    reviews: [],
    reviewsState: 'empty',
    totalReviews: 0,
    averageRating: 0,
    isOwnRecipe: false,
  });
});
