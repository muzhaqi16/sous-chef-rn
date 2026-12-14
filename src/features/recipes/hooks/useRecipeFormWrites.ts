import { noteTipFact } from '#hooks/settings/useFeatureHint';
import type { SettledFailure } from '#apollo/utils/settleMutation';
import { useDataState } from '#hooks/app/useDataState';
import { useTranslation } from '#i18n';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';
import type {
  NewRecipe,
  RecipeEdit,
} from '#features/recipes/domain/recipeContent';
import {
  useEditableRecipe,
  useRecipeContentWrites,
} from '#features/recipes/offline/recipeEdits';

/** A refused save, as the form shows it: on its field, or as an alert. */
export type RecipeWriteFailure = SettledFailure;

export type RecipeWriteOutcome =
  | { status: 'ok' }
  | { status: 'rejected'; failure: RecipeWriteFailure };

const outcomeOf = (
  failure: RecipeWriteFailure | undefined,
): RecipeWriteOutcome =>
  failure ? { status: 'rejected', failure } : { status: 'ok' };

/** The recipe an edit session loads, and the writes the form makes. */
export function useRecipeFormWrites(recipeId: string | undefined) {
  const { t } = useTranslation();
  const { editable, loading, error, refetch } = useEditableRecipe(recipeId);
  const recipeState = useDataState({
    loading,
    error,
    hasResult: editable !== undefined,
    isEmpty: !editable,
    skipped: !recipeId,
  });
  const writes = useRecipeContentWrites();

  const createRecipe = async (
    recipe: NewRecipe,
  ): Promise<RecipeWriteOutcome> => {
    const failure = await writes.createRecipe(recipe);
    if (!failure) noteTipFact('recipeAdded');
    return outcomeOf(failure);
  };

  /**
   * The list REPLACES the recipe's, so the form of a recipe over the
   * ingredient limit, which holds part of it, sends nothing.
   */
  const updateRecipe = async (
    id: string,
    { content, seen, linesUnread }: RecipeEdit,
  ): Promise<RecipeWriteOutcome> => {
    if (linesUnread) {
      return outcomeOf({
        code: null,
        field: null,
        fieldPath: null,
        title: t('labels.error'),
        body: t('recipes.editIngredientsOverLimit', {
          count: MAX_RECIPE_INGREDIENTS,
        }),
      });
    }
    return outcomeOf(await writes.updateRecipe(id, content, seen));
  };

  return {
    editable: editable ?? null,
    recipeState,
    retryRecipe: () => {
      void refetch();
    },
    /**
     * Reads the recipe as the server now has it, for a form reopening after a
     * conflict; false when it could not, since what the device has is the copy
     * the save was refused against.
     */
    reloadRecipe: refetch,
    createRecipe,
    updateRecipe,
    saving: writes.saving,
  };
}
