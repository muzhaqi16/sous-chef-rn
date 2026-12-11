import { eq } from 'drizzle-orm';
import { skipToken, useApolloClient, useQuery } from '@apollo/client/react';
import { feedEngine } from '#apollo/feed/feedEngine';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import {
  readVersion,
  UnreadVersionError,
} from '#apollo/utils/entityWriteChain';
import {
  settleMutation,
  type SettleStatus,
} from '#apollo/utils/settleMutation';
import type {
  RecipeReview,
  ReviewChanges,
} from '#entities/recipe/domain/recipe';
import {
  readRecipe,
  readReviews,
  rowFirst,
  standingOf,
  type Standing,
} from '#entities/recipe/heldRecipes';
import { RecipeReview_RowFragmentDoc } from '#entities/recipe/recipe.generated';
import {
  RECIPE_REVIEW_TABLE,
  RECIPE_TABLE,
  type RecipeReviewFields,
} from '#entities/recipe/recipeRows.generated';
import {
  REVIEW_HELPFUL_TABLE,
  reviewHelpfulRows,
} from '#entities/recipe/savedRecipeRows.generated';
import { GetRecipeReviewsDocument } from '#features/recipes/graphql/recipe.generated';
import { UpdateRecipeReviewDocument } from '#features/recipes/graphql/recipeReview.generated';
import { SyncScopeKind } from '#graphql/generated/schemaTypes';
import { useFragmentList } from '#hooks/apollo/useFragmentList';
import { usePreservedQueryData } from '#hooks/apollo/usePreservedQueryData';
import { useTranslation } from '#i18n';
import { heldReplica } from '#replica/heldReplica';
import { scopesReadOf } from '#replica/localReplica';
import { mapRows, type MappedRows } from '#replica/mapRows';
import { rowDb } from '#replica/rowDb';
import { useTableRead } from '#replica/useLiveRows';
import { heldRow } from '#replica/useRow';
import { useUserId } from '#store/useAppStore';
import { firstNonBlank } from '#domain/firstNonBlank';
import { personName } from '#utils/formatters/memberFormatters';
import { generateEntityId } from '#utils/generateEntityId';
import {
  createRecipeReviewWrite,
  deleteRecipeReviewWrite,
  helpfulVoteId,
  toggleReviewHelpfulWrite,
  updateRecipeReviewWrite,
} from './localWrites';

// A position's kind is the feed's string.
const RECIPE_KIND: string = SyncScopeKind.Recipe;
const NO_VOTES: ReadonlySet<string> = new Set();

const toRecipeReview = (row: RecipeReviewFields): RecipeReview => ({
  id: row.id,
  rating: row.rating,
  comment: row.comment,
  helpfulCount: row.helpful,
  isVerified: row.verified,
  createdAt: row.createdAt,
  author: row.user
    ? {
        id: row.user.id,
        name: personName(row.user) ?? null,
        avatarUrl: row.user.profile?.avatar ?? null,
      }
    : null,
});

/** A held recipe's reviews, each keeping its value while its row is unchanged. */
const useHeldReviews = (recipeId: string) =>
  useTableRead<Standing<MappedRows<RecipeReview>>>(
    recipeId ? heldReplica() : null,
    [RECIPE_TABLE.name, RECIPE_REVIEW_TABLE.name],
    `reviewList:${recipeId}`,
    (store, previous) =>
      standingOf(
        readRecipe(store, recipeId)
          ? mapRows(
              readReviews(store, recipeId),
              previous && previous !== 'removed' ? previous.row : undefined,
              toRecipeReview,
            )
          : null,
        recipeId,
        scopesReadOf(store, RECIPE_KIND),
      ),
    null,
  );

/** The reviews the person voted helpful. */
const useVotedReviews = (): ReadonlySet<string> =>
  useTableRead<ReadonlySet<string>>(
    heldReplica(),
    REVIEW_HELPFUL_TABLE.name,
    'voted',
    store =>
      new Set(
        rowDb(store)
          .select()
          .from(reviewHelpfulRows)
          .where(eq(reviewHelpfulRows.isHelpful, true))
          .all()
          .map(vote => vote.reviewId),
      ),
    NO_VOTES,
  );

/**
 * A recipe's reviews and the person's own writes on them. A held recipe's
 * scope holds every review the server counts, so they are written, edited,
 * deleted and voted on its rows; one no held scope reaches is read online,
 * and read again once a write applies. Each write resolves whether it stands;
 * a failure is told as a toast.
 */
export function useRecipeReviewData(recipeId: string) {
  const { t } = useTranslation();
  const { cache } = useApolloClient();
  const userId = useUserId();
  const held = useHeldReviews(recipeId);
  const voted = useVotedReviews();
  const online = held === null;

  const query = useQuery(
    GetRecipeReviewsDocument,
    recipeId && online ? { variables: { id: recipeId } } : skipToken,
  );
  const answered = usePreservedQueryData(query.data, undefined, recipeId);
  const answeredReviews = useFragmentList({
    fragment: RecipeReview_RowFragmentDoc,
    fragmentName: 'recipeReview_row',
    from:
      answered?.recipe?.reviewsConnection.edges.map(edge => edge.node) ?? [],
  }).flatMap(review => (review ? [toRecipeReview(review)] : []));
  const reviews = rowFirst<readonly RecipeReview[]>(
    held === null || held === 'removed' ? held : { row: held.row.values },
    answered ? answeredReviews : undefined,
  );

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

  const stands = (status: SettleStatus): boolean => {
    if (online && status === 'applied') void query.refetch();
    return status !== 'failed';
  };

  // The version the device holds as it sends is the lock: the row's, or the
  // online answer's for a recipe no held scope reaches.
  const heldVersion = (reviewId: string): number | undefined =>
    online
      ? readVersion(cache, { __typename: 'RecipeReview', id: reviewId })
      : heldRow(RECIPE_REVIEW_TABLE, reviewId)?.version;

  const writeReview = async (
    rating: number,
    comment?: string,
  ): Promise<boolean> => {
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
      { writerId: userId ?? undefined, now: new Date().toISOString() },
    );
    return stands(settled.status);
  };

  const editReview = async (
    reviewId: string,
    { rating, comment }: ReviewChanges,
  ): Promise<boolean> => {
    const version = heldVersion(reviewId);
    if (version === undefined) {
      await settleMutation(
        () => Promise.reject(new UnreadVersionError('RecipeReview')),
        {
          document: UpdateRecipeReviewDocument,
          fallback: t('recipes.updateReviewFailed'),
          present: 'toast',
        },
      );
      return false;
    }
    const settled = await updateWrite.send(
      { input: { id: reviewId, version, rating, comment } },
      { now: new Date().toISOString() },
    );
    return stands(settled.status);
  };

  const deleteReview = async (reviewId: string): Promise<boolean> => {
    const settled = await deleteWrite.send({ input: { id: reviewId } });
    return stands(settled.status);
  };

  const voteHelpful = async (
    reviewId: string,
    isHelpful: boolean,
  ): Promise<boolean> => {
    if (!userId) return false;
    const settled = await voteWrite.send(
      { input: { id: reviewId, isHelpful } },
      { voteId: helpfulVoteId(userId, reviewId) },
    );
    return stands(settled.status);
  };

  return {
    /** Undefined until read; in no particular order. */
    reviews,
    hasVotedHelpful: (reviewId: string) => voted.has(reviewId),
    loading: query.loading,
    error: online ? query.error : undefined,
    /** A held recipe's reviews come with its scope: the feed reads it again. */
    retry: () => {
      if (online) void query.refetch();
      else if (recipeId) feedEngine.refresh(SyncScopeKind.Recipe, recipeId);
    },
    sending: createWrite.sending || updateWrite.sending || deleteWrite.sending,
    writeReview,
    editReview,
    deleteReview,
    voteHelpful,
  };
}
