import { useQuery } from '@apollo/client/react';
import { useConnectionData } from '#hooks/utils/useConnectionData';
import { useDataState } from '#hooks/app/useDataState';
import { useRecipeSummaries } from '#entities/recipe/recipeData';
import { photoDisplayUrl } from '#utils/imageUtils';
import type { Submission } from '#features/profile/domain/submission';
import {
  MyReviewSubmissionsDocument,
  type MyReviewSubmissionsQuery,
} from './useMyReports.generated';

const PAGE_SIZE = 20;

type SubmissionNode = NonNullable<
  MyReviewSubmissionsQuery['me']
>['reviewSubmissionsConnection']['edges'][number]['node'];

/** The submission as the person's list shows it; `names` holds each recipe still shown. */
function submissionOf(
  node: SubmissionNode,
  names: ReadonlyMap<string, string>,
): Submission {
  const sent = {
    id: node.id,
    sentAt: node.sentAt,
    status: node.status,
    senderNote: node.senderNote,
    reviewNote: node.reviewNote,
  };
  switch (node.__typename) {
    case 'UserReportSubmission':
      return {
        ...sent,
        kind: 'report',
        about: node.report.contentType,
        reason: node.report.type,
        subject:
          (node.recipe && names.get(node.recipe.id)) ??
          node.reportedUser.displayName,
      };
    case 'ItemReportSubmission':
      return {
        ...sent,
        kind: 'itemReport',
        subject: node.item.name,
        photoUrl: node.photo ? photoDisplayUrl(node.photo, 'small') : null,
      };
    case 'ItemSuggestionSubmission':
      return {
        ...sent,
        kind: 'suggestion',
        subject: node.item.name,
        photoUrl: null,
      };
    case 'ItemPhotoSubmission':
      return {
        ...sent,
        kind: 'photo',
        subject: node.item.name,
        photoUrl: node.photo ? photoDisplayUrl(node.photo, 'small') : null,
      };
  }
}

/**
 * Everything the signed-in person sent for review, newest first, a page at a
 * time: their reports, suggested edits and photos awaiting moderation.
 */
export function useMyReports() {
  const { data, loading, error, refetch, observable } = useQuery(
    MyReviewSubmissionsDocument,
    { variables: { first: PAGE_SIZE } },
  );

  const connection = useConnectionData({
    data,
    selector: result => result.me?.reviewSubmissionsConnection,
    key: 'MyReviewSubmissions',
    loading,
    observable,
    refetch,
  });

  // The held row names a reported recipe; one the device removed names none.
  const reported = connection.items.flatMap(node =>
    node.__typename === 'UserReportSubmission' && node.recipe
      ? [node.recipe]
      : [],
  );
  const summaries = useRecipeSummaries(reported.map(recipe => recipe.id));
  const names = new Map(
    reported.flatMap((recipe, at): [string, string][] => {
      const summary = summaries[at];
      if (summary?.gone) return [];
      return [[recipe.id, summary?.recipe?.name ?? recipe.name]];
    }),
  );

  const state = useDataState({
    loading,
    error,
    hasResult: data !== undefined,
    isEmpty: connection.items.length === 0,
  });

  return {
    reports: connection.items.map(node => submissionOf(node, names)),
    state,
    hasMore: connection.hasMore,
    isLoadingMore: connection.isLoadingMore,
    loadMore: () => {
      void connection.loadMore();
    },
    retry: () => {
      void refetch();
    },
  };
}
