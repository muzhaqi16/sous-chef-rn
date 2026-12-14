import { skipToken, useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useDataState } from '#hooks/app/useDataState';
import type { FinishedCapture } from '#features/recipes/domain/capture';
import { RecipeCaptureDocument } from './useRecipeCapture.generated';
import { useUnitIndex } from '#entities/unit/unitData';
import { heldEntry } from '#utils/heldEntry';

/** A capture that ended, read once, since it does not change. Null until read. */
export function useFinishedCapture(captureId: string | null | undefined) {
  const { data, loading, error, refetch } = useQuery(
    RecipeCaptureDocument,
    captureId
      ? {
          variables: { id: captureId },
          fetchPolicy: 'cache-first',
          refetchOn: false,
        }
      : skipToken,
  );
  useApolloErrorLogger(RecipeCaptureDocument, error);
  const units = useUnitIndex();
  const answer = data?.recipeCapture;
  const capture: FinishedCapture | null = answer
    ? {
        ...answer,
        draft: answer.draft && {
          ...answer.draft,
          lines: answer.draft.lines.map(line => ({
            ...line,
            unit: heldEntry(units, line.unit),
          })),
        },
      }
    : null;
  const state = useDataState({
    loading,
    error,
    hasResult: !!capture,
    isEmpty: false,
    skipped: !captureId,
  });
  return {
    capture,
    state,
    retry: () => {
      void refetch();
    },
  };
}
