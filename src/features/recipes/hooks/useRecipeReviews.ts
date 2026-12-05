import { useTranslation } from '#i18n';
import {
  skipToken,
  useApolloClient,
  useMutation,
  useQuery,
} from '@apollo/client/react';
import { generateEntityId } from '#utils/generateEntityId';
import {
  CreateRecipeReviewDocument,
  UpdateRecipeReviewDocument,
  DeleteRecipeReviewDocument,
  ToggleReviewHelpfulDocument,
} from '#features/recipes/graphql/recipeReview.generated';
import { GetRecipeReviewsDocument } from '#features/recipes/graphql/recipe.generated';
import {
  RecipeReviewFragmentDoc,
  type RecipeReviewFragment,
} from '#features/recipes/graphql/recipeFragments.generated';
import type { MaterializedRecipe } from './useRecipeData';
import { useUser } from '#store/useAppStore';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { usePreservedQueryData } from '#hooks/apollo/usePreservedQueryData';
import { useDataState } from '#hooks/data/useDataState';
import { toastService } from '#services/toastService';
import { settleMutation } from '#apollo/utils/settleMutation';
import { appliedPayload } from '#utils/errors/mutationPayload';
import { firstNonBlank } from '#utils/firstNonBlank';
import {
  addReviewEdge,
  addReviewToRecipe,
  removeReviewFromRecipe,
} from '#features/recipes/cache/reviews';

interface UseRecipeReviewsOptions {
  recipeId: string;
  backendRecipe: MaterializedRecipe | null | undefined;
}

/** Recipe reviews: fetch, create, update, delete, and helpfulness voting. */
export function useRecipeReviews({
  recipeId,
  backendRecipe,
}: UseRecipeReviewsOptions) {
  const { t } = useTranslation();
  const user = useUser();
  const userId = user?.id;
  const apolloClient = useApolloClient();

  // Fetch reviews separately to avoid exceeding query depth limit
  const { data, loading, error, refetch } = useQuery(
    GetRecipeReviewsDocument,
    recipeId ? { variables: { id: recipeId } } : skipToken,
  );
  const reviewsData = usePreservedQueryData(data, undefined, recipeId);

  // Derived data from recipe
  const totalReviews = backendRecipe?.totalReviews ?? 0;
  const averageRating = backendRecipe?.averageRating ?? 0;
  const rating1Count = backendRecipe?.rating1Count ?? 0;
  const rating2Count = backendRecipe?.rating2Count ?? 0;
  const rating3Count = backendRecipe?.rating3Count ?? 0;
  const rating4Count = backendRecipe?.rating4Count ?? 0;
  const rating5Count = backendRecipe?.rating5Count ?? 0;

  // Live per review, so a vote or an edit re-sorts the list.
  const reviewEntries = useFragmentList({
    fragment: RecipeReviewFragmentDoc,
    fragmentName: 'RecipeReviewFragment',
    from:
      reviewsData?.recipe?.reviewsConnection.edges.map(edge => edge.node) ?? [],
  });
  const reviews = reviewEntries
    .filter((r): r is RecipeReviewFragment => r !== null)
    .sort((a, b) => {
      if (b.helpful !== a.helpful) return b.helpful - a.helpful;
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
  const reviewsState = useDataState({
    loading,
    error,
    hasResult: reviewsData !== undefined,
    isEmpty: reviews.length === 0,
    skipped: !recipeId,
  });

  // Current user's review. `r.user` is null for reviews whose author deleted
  // their account, which can never be the signed-in viewer.
  const userReview = userId
    ? reviews.find(r => r.user?.id === userId) ?? null
    : null;

  const hasReviewed = !!userReview;
  const isOwnRecipe = backendRecipe?.createdBy?.id === userId;

  // Mutations
  const [createReviewMutation, { loading: createLoading }] = useMutation(
    CreateRecipeReviewDocument,
    {
      update: (cache, { data }) => {
        const payload = appliedPayload(data);
        if (!payload) return;
        addReviewEdge(cache, recipeId, payload.recipeReview.id);
      },
    },
  );

  const [updateReviewMutation, { loading: updateLoading }] = useMutation(
    UpdateRecipeReviewDocument,
  );

  const [deleteReviewMutation, { loading: deleteLoading }] = useMutation(
    DeleteRecipeReviewDocument,
    {
      update: (cache, { data }, { variables }) => {
        if (!appliedPayload(data) || !variables?.input.id) return;
        removeReviewFromRecipe(cache, recipeId, variables.input.id);
      },
    },
  );

  const [toggleHelpfulMutation] = useMutation(ToggleReviewHelpfulDocument, {
    update: (cache, { data }, { variables }) => {
      if (!appliedPayload(data) || !variables?.input) return;
      const { id, isHelpful } = variables.input;
      // Both fields are client-derived until the next GetRecipeReviews read —
      // see the mutation's selection for why the server's own values aren't
      // taken here.
      cache.modify({
        id: cache.identify({ __typename: 'RecipeReview', id }),
        fields: {
          helpful(existing: number = 0) {
            return isHelpful ? existing + 1 : Math.max(0, existing - 1);
          },
          // Drives the button's state. Nothing updated it before, so the
          // button stayed put until the next refetch.
          viewerHasVotedHelpful() {
            return isHelpful;
          },
        },
      });
    },
  });

  const submitting = createLoading || updateLoading || deleteLoading;

  // Actions
  // Each write reports through one toast: the success copy, or the failure's
  // localized body — never the server's `message`.
  const createReview = async (rating: number, comment?: string) => {
    const settled = await settleMutation(
      () =>
        createReviewMutation({
          variables: {
            // Client-minted id: a lost-response retry replays with the same id
            // and converges on the review instead of an indistinguishable
            // "already reviewed" CONFLICT.
            input: {
              id: generateEntityId(),
              recipeId,
              rating,
              comment: firstNonBlank(comment),
            },
          },
        }),
      {
        document: CreateRecipeReviewDocument,
        fallback: t('recipes.submitReviewFailed'),
        present: 'toast',
      },
    );
    if (!settled.failure) toastService.success(t('recipes.reviewSubmitted'));
  };

  // The version shown is the lock: an edit made over a newer one is refused.
  const updateReview = async (
    { id, version }: Pick<RecipeReviewFragment, 'id' | 'version'>,
    input: { rating?: number; comment?: string },
  ) => {
    const settled = await settleMutation(
      () =>
        updateReviewMutation({
          variables: {
            input: {
              id,
              version,
              rating: input.rating,
              comment: input.comment,
            },
          },
        }),
      {
        document: UpdateRecipeReviewDocument,
        fallback: t('recipes.updateReviewFailed'),
        present: 'toast',
      },
    );
    if (!settled.failure) toastService.success(t('recipes.reviewUpdated'));
  };

  const deleteReview = async (id: string) => {
    // Removed before the write, so "already gone" and "queued" both leave the
    // row absent — the `update` callback runs on a success payload only.
    const snapshot = apolloClient.cache.readFragment<RecipeReviewFragment>({
      fragment: RecipeReviewFragmentDoc,
      fragmentName: 'RecipeReviewFragment',
      from: { __typename: 'RecipeReview', id },
      optimistic: true,
    });
    removeReviewFromRecipe(apolloClient.cache, recipeId, id);

    const settled = await settleMutation(
      () => deleteReviewMutation({ variables: { input: { id } } }),
      {
        document: DeleteRecipeReviewDocument,
        fallback: t('recipes.deleteReviewFailed'),
        removal: true,
        present: 'toast',
        onFailed: () => {
          if (!snapshot) return;
          apolloClient.cache.writeFragment({
            fragment: RecipeReviewFragmentDoc,
            fragmentName: 'RecipeReviewFragment',
            data: snapshot,
          });
          addReviewToRecipe(apolloClient.cache, recipeId, {
            id: snapshot.id,
            rating: snapshot.rating,
          });
        },
      },
    );
    if (!settled.failure) toastService.success(t('recipes.reviewDeleted'));
  };

  const toggleHelpful = async (reviewId: string, isHelpful: boolean) => {
    await settleMutation(
      () =>
        toggleHelpfulMutation({
          variables: { input: { id: reviewId, isHelpful } },
        }),
      {
        document: ToggleReviewHelpfulDocument,
        fallback: t('recipes.helpfulVoteFailed'),
        present: 'toast',
      },
    );
  };

  // Server-computed per viewer; never derive it from the windowed
  // `review.helpfulVotes`, where a vote past the window reads as un-voted. The
  // `userId` guard is separate: a null id has no vote to toggle.
  const hasVotedHelpful = (review: RecipeReviewFragment) =>
    !!userId && review.viewerHasVotedHelpful;

  return {
    state: {
      reviews,
      reviewsState,
      totalReviews,
      averageRating,
      rating1Count,
      rating2Count,
      rating3Count,
      rating4Count,
      rating5Count,
      userReview,
      hasReviewed,
      isOwnRecipe,
      submitting,
    },
    actions: {
      retryReviews: () => {
        void refetch();
      },
      createReview,
      updateReview,
      deleteReview,
      toggleHelpful,
      hasVotedHelpful,
    },
  };
}
