import { skipToken, useQuery } from '@apollo/client/react';
import { useApolloErrorLogger } from '#hooks/apollo/useApolloErrorLogger';
import { useCatalogName } from '#hooks/data/useCatalogName';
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
  const nameOf = useCatalogName();
  const answer = data?.recipeCapture;
  const draft = answer?.draft;
  const capture: FinishedCapture | null = answer
    ? {
        warnings: answer.warnings,
        measurementRegion: answer.measurementRegion,
        draft: draft
          ? {
              name: draft.name,
              description: draft.description,
              imageUploadKey: draft.imageUploadKey,
              servings: draft.servings,
              prepTimeMinutes: draft.prepTimeMinutes,
              cookTimeMinutes: draft.cookTimeMinutes,
              caloriesPerServing: draft.nutritionPerServing?.calories ?? null,
              category: draft.statedCategory,
              diets: draft.diets,
              authorName: draft.authorName,
              sourceName: draft.sourceName,
              lines: draft.lines.map(line => ({
                ...line,
                quantity: line.quantity?.value ?? null,
                unit: heldEntry(units, line.quantity?.unit),
                candidates: line.candidates.map(({ item }) => ({
                  item: { id: item.id, name: nameOf(item) },
                })),
              })),
              steps: draft.steps.map(({ text, section }) => ({
                text,
                section,
              })),
            }
          : null,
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
