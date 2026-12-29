import { useTranslation } from '#i18n';
import type {
  Recipe,
  RecipeReview,
  ReviewChanges,
} from '#entities/recipe/domain/recipe';
import { useRecipeReviewData } from '#features/recipes/offline/reviewData';
import { useUser } from '#store/useAppStore';
import { useDataState } from '#hooks/app/useDataState';
import { toastService } from '#services/toastService';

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
  | 'status'
>;

interface UseRecipeReviewsOptions {
  recipeId: string;
  recipe: ReviewedRecipe | null;
}

const mostHelpfulFirst = (a: RecipeReview, b: RecipeReview): number =>
  b.helpfulCount !== a.helpfulCount
    ? b.helpfulCount - a.helpfulCount
    : new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();

/** A recipe's reviews, most helpful first, and the person's own. */
export function useRecipeReviews({
  recipeId,
  recipe,
}: UseRecipeReviewsOptions) {
  const { t } = useTranslation('recipes');
  const userId = useUser()?.id;
  const data = useRecipeReviewData(recipeId);
  const reviews = [...(data.reviews ?? [])].sort(mostHelpfulFirst);
  const reviewsState = useDataState({
    loading: data.loading,
    error: data.error,
    hasResult: data.reviews !== undefined,
    isEmpty: reviews.length === 0,
    skipped: !recipeId,
  });

  // A review whose author deleted their account names no one, so it is never
  // the signed-in person's.
  const userReview = userId
    ? reviews.find(review => review.author?.id === userId) ?? null
    : null;

  const createReview = async (rating: number, comment: string | null) => {
    if (await data.writeReview(rating, comment)) {
      toastService.success(t('recipes.reviewSubmitted'));
    }
  };

  const updateReview = async (reviewId: string, changes: ReviewChanges) => {
    if (await data.editReview(reviewId, changes)) {
      toastService.success(t('recipes.reviewUpdated'));
    }
  };

  const deleteReview = async (reviewId: string) => {
    if (await data.deleteReview(reviewId)) {
      toastService.success(t('recipes.reviewDeleted'));
    }
  };

  const toggleHelpful = async (reviewId: string, isHelpful: boolean) => {
    await data.voteHelpful(reviewId, isHelpful);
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
      canReview: recipe?.status === 'PUBLISHED',
      submitting: data.sending,
    },
    actions: {
      retryReviews: data.retry,
      createReview,
      updateReview,
      deleteReview,
      toggleHelpful,
      hasVotedHelpful: (review: Pick<RecipeReview, 'id'>) =>
        data.hasVotedHelpful(review.id),
    },
  };
}
