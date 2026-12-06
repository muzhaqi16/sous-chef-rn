import { useTranslation } from '#i18n';
import { skipToken, useQuery } from '@apollo/client/react';
import { generateEntityId } from '#utils/generateEntityId';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { rowFirst, useHeldReviews } from '#entities/recipe/heldRecipes';
import { RecipeReview_RowFragmentDoc } from '#entities/recipe/recipe.generated';
import type { RecipeReviewRow } from '#entities/recipe/recipeRows.generated';
import type { Recipe } from '#entities/recipe/domain/recipe';
import { GetRecipeReviewsDocument } from '#features/recipes/graphql/recipe.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import {
  createRecipeReviewWrite,
  deleteRecipeReviewWrite,
  helpfulVoteId,
  toggleReviewHelpfulWrite,
  updateRecipeReviewWrite,
} from '#features/recipes/offline/localWrites';
import { useUser } from '#store/useAppStore';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { usePreservedQueryData } from '#hooks/apollo/usePreservedQueryData';
import { useDataState } from '#hooks/data/useDataState';
import { toastService } from '#services/toastService';
import { firstNonBlank } from '#utils/firstNonBlank';

/** What the reviews read off the recipe the screen shows, the held row first. */
export type ReviewedRecipe = Pick<
  Recipe,
  | 'averageRating'
  | 'totalReviews'
  | 'rating1Count'
  | 'rating2Count'
  | 'rating3Count'
  | 'rating4Count'
  | 'rating5Count'
  | 'createdBy'
>;

interface UseRecipeReviewsOptions {
  recipeId: string;
  recipe: ReviewedRecipe | null;
}

const mostHelpfulFirst = (a: RecipeReviewRow, b: RecipeReviewRow): number =>
  b.helpful !== a.helpful
    ? b.helpful - a.helpful
    : new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();

/**
 * A recipe's reviews and the person's own: written, edited, deleted and voted
 * on the device's rows for a held recipe, online for one no held scope reaches.
 */
export function useRecipeReviews({
  recipeId,
  recipe,
}: UseRecipeReviewsOptions) {
  const { t } = useTranslation();
  const userId = useUser()?.id;
  const { standing, voted } = useHeldReviews(recipeId || null);
  const online = standing === null;

  const { data, loading, error, refetch } = useQuery(
    GetRecipeReviewsDocument,
    recipeId && online ? { variables: { id: recipeId } } : skipToken,
  );
  const answered = usePreservedQueryData(data, undefined, recipeId);
  const answeredReviews = useFragmentList({
    fragment: RecipeReview_RowFragmentDoc,
    fragmentName: 'recipeReview_row',
    from:
      answered?.recipe?.reviewsConnection.edges.map(edge => edge.node) ?? [],
  }).filter(review => review !== null);
  const shown = rowFirst<RecipeReviewRow[]>(
    standing,
    answered ? answeredReviews : undefined,
  );
  const reviews = [...(shown ?? [])].sort(mostHelpfulFirst);
  const reviewsState = useDataState({
    loading,
    error: online ? error : undefined,
    hasResult: shown !== undefined,
    isEmpty: reviews.length === 0,
    skipped: !recipeId,
  });

  // A review whose author deleted their account names no one, so it is never
  // the signed-in person's.
  const userReview = userId
    ? reviews.find(review => review.userId === userId) ?? null
    : null;

  const createWrite = useLocalWrite(createRecipeReviewWrite, {
    fallback: t('recipes.submitReviewFailed'),
    present: 'toast',
  });
  const updateWrite = useLocalWrite(updateRecipeReviewWrite, {
    fallback: t('recipes.updateReviewFailed'),
    present: 'toast',
  });
  const deleteWrite = useLocalWrite(deleteRecipeReviewWrite, {
    fallback: t('recipes.deleteReviewFailed'),
    removal: true,
    present: 'toast',
  });
  const voteWrite = useLocalWrite(toggleReviewHelpfulWrite, {
    fallback: t('recipes.helpfulVoteFailed'),
    present: 'toast',
  });

  // A recipe the device does not hold shows a write once read again.
  const reread = (status: string) => {
    if (online && status === 'applied') void refetch();
  };

  const createReview = async (rating: number, comment?: string) => {
    const settled = await createWrite.send(
      {
        // The id is minted here, so a replay converges on the review instead
        // of reading as a second review of the recipe.
        input: {
          id: generateEntityId(),
          recipeId,
          rating,
          comment: firstNonBlank(comment),
        },
      },
      { writerId: userId, now: new Date().toISOString() },
    );
    reread(settled.status);
    if (!settled.failure) toastService.success(t('recipes.reviewSubmitted'));
  };

  // The version shown is the lock: an edit made over a newer one is refused.
  const updateReview = async (
    { id, version }: Pick<RecipeReviewRow, 'id' | 'version'>,
    input: { rating?: number; comment?: string },
  ) => {
    const settled = await updateWrite.send(
      {
        input: { id, version, rating: input.rating, comment: input.comment },
      },
      { now: new Date().toISOString() },
    );
    reread(settled.status);
    if (!settled.failure) toastService.success(t('recipes.reviewUpdated'));
  };

  const deleteReview = async (id: string) => {
    const settled = await deleteWrite.send({ input: { id } });
    reread(settled.status);
    if (!settled.failure) toastService.success(t('recipes.reviewDeleted'));
  };

  const toggleHelpful = async (reviewId: string, isHelpful: boolean) => {
    if (!userId) return;
    const settled = await voteWrite.send(
      { input: { id: reviewId, isHelpful } },
      { voteId: helpfulVoteId(userId, reviewId) },
    );
    reread(settled.status);
  };

  return {
    state: {
      reviews,
      reviewsState,
      totalReviews: recipe?.totalReviews ?? 0,
      averageRating: recipe?.averageRating ?? 0,
      rating1Count: recipe?.rating1Count ?? 0,
      rating2Count: recipe?.rating2Count ?? 0,
      rating3Count: recipe?.rating3Count ?? 0,
      rating4Count: recipe?.rating4Count ?? 0,
      rating5Count: recipe?.rating5Count ?? 0,
      userReview,
      hasReviewed: !!userReview,
      isOwnRecipe: !!userId && recipe?.createdBy?.id === userId,
      submitting:
        createWrite.sending || updateWrite.sending || deleteWrite.sending,
    },
    actions: {
      // A held recipe's reviews come with its scope: the feed reads it again.
      retryReviews: () => {
        if (online) void refetch();
        else if (recipeId) feedEngine.refresh(SyncScopeKind.Recipe, recipeId);
      },
      createReview,
      updateReview,
      deleteReview,
      toggleHelpful,
      hasVotedHelpful: (review: Pick<RecipeReviewRow, 'id'>) =>
        voted.has(review.id),
    },
  };
}
