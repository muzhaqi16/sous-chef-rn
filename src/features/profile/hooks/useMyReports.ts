import { useQuery } from '@apollo/client/react';
import { type CatalogNameOf, useCatalogName } from '#hooks/data/useCatalogName';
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
  nameOf: CatalogNameOf,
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
        subject: nameOf(node.item),
        photoUrl: node.photo ? photoDisplayUrl(node.photo, 'small') : null,
      };
    case 'ItemEditSuggestionSubmission':
      return {
        ...sent,
        kind: 'suggestion',
        subject: nameOf(node.item),
        photoUrl: null,
      };
    case 'ItemPhotoSubmission':
      return {
        ...sent,
        kind: 'photo',
        subject: nameOf(node.item),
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

  const nameOf = useCatalogName();
  const connection = useConnectionData({
    data,
    selector: result => result.me?.reviewSubmissionsConnection,
    loading,
    observable,
    refetch,
  });

  // A reported recipe is named by its held row, else by the copy this query
  // cached; one the device removed names none.
  const reported = connection.items.flatMap(node =>
    node.__typename === 'UserReportSubmission' && node.recipe
      ? [node.recipe.id]
      : [],
  );
  const summaries = useRecipeSummaries(reported);
  const names = new Map(
    reported.flatMap((id, at): [string, string][] => {
      const recipe = summaries[at]?.recipe;
      return recipe ? [[id, recipe.name]] : [];
    }),
  );

  const state = useDataState({
    loading,
    error,
    hasResult: data !== undefined,
    isEmpty: connection.items.length === 0,
  });

  return {
    reports: connection.items.map(node => submissionOf(node, names, nameOf)),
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
