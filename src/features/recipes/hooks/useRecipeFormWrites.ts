import { noteTipFact } from '#hooks/settings/useFeatureHint';
import { UpdateRecipeDocument } from '#features/recipes/graphql/recipe.generated';
import type {
  CreateRecipeInput,
  UpdateRecipeInput,
} from '#graphql/generated/schemaTypes';
import type { CreateRecipeInputs } from '#features/recipes/offline/localWrites';
import type {
  RecipeFields,
  RecipeIngredientFields,
} from '#entities/recipe/recipeRows.generated';
import {
  useLocalWrite,
  type WriteSettle,
} from '#apollo/pendingWrites/useLocalWrite';
import {
  settleMutation,
  type SettledFailure,
} from '#apollo/utils/settleMutation';
import { generateEntityId } from '#utils/generateEntityId';
import { useDataState } from '#hooks/data/useDataState';
import { UnreadVersionError } from '#apollo/utils/entityWriteChain';
import { useTranslation } from '#i18n';
import { useUserId } from '#store/useAppStore';
import {
  MAX_RECIPE_INGREDIENTS,
  RECIPE_INGREDIENTS_PAGE_SIZE,
} from '#domain/recipeIngredientsPaging';
import {
  createRecipeWrite,
  updateRecipeWrite,
} from '#features/recipes/offline/localWrites';
import { useRecipeRows } from '#features/recipes/offline/recipeData';

/**
 * An edit's fields with what the FORM read, against which it is judged, not the
 * row at save time. `version` is null until the recipe loads;
 * `ingredientsUnread` means the form holds only the first page of ingredients.
 */
export type RecipeUpdateFields = Omit<UpdateRecipeInput, 'id' | 'version'> & {
  version: number | null;
  ingredientsUnread: boolean;
};

/** A refused save, as the form shows it: on its field, or as an alert. */
export type RecipeWriteFailure = SettledFailure;

export type RecipeWriteOutcome =
  | { status: 'ok' }
  | { status: 'rejected'; failure: RecipeWriteFailure };

/** The recipe as an edit session loads it: its row and its lines. */
export interface EditableRecipe {
  recipe: RecipeFields;
  lines: readonly RecipeIngredientFields[];
  /** The device has part of the list: a recipe over the ingredient limit. */
  linesUnread: boolean;
}

const outcomeOf = (
  failure: RecipeWriteFailure | undefined,
): RecipeWriteOutcome =>
  failure ? { status: 'rejected', failure } : { status: 'ok' };

/** The recipe an edit session loads, and the writes the form makes. */
export function useRecipeFormWrites(recipeId: string | undefined) {
  const { t } = useTranslation();
  const creatorId = useUserId();
  const rows = useRecipeRows(recipeId);
  const { recipe } = rows;
  const editable: EditableRecipe | null = recipe
    ? { recipe, lines: rows.lines, linesUnread: rows.linesUnread }
    : null;
  const recipeState = useDataState({
    loading: rows.loading,
    error: rows.error,
    hasResult: recipe !== undefined,
    isEmpty: !recipe,
    skipped: !recipeId,
  });

  const create = useLocalWrite(createRecipeWrite, {
    fallback: t('recipes.createRecipeFailed'),
    // The form shows the failure, on its field where it names one.
    present: 'none',
  });
  const updateSettle: WriteSettle = {
    fallback: t('recipes.updateRecipeFailed'),
    present: 'none',
  };
  const update = useLocalWrite(updateRecipeWrite, updateSettle);

  /** The minted cuid is the row's real PK, so a queued create replays onto it. */
  const createRecipe = async (
    input: Omit<CreateRecipeInput, 'id'>,
  ): Promise<RecipeWriteOutcome> => {
    const inputs: CreateRecipeInputs = {
      recipe: input,
      ...(creatorId && { creatorId }),
      lineIds: input.ingredients.map(() => generateEntityId()),
    };
    const settled = await create.send(
      { input: { ...input, id: generateEntityId() } },
      inputs,
    );
    if (!settled.failure) noteTipFact('recipeAdded');
    return outcomeOf(settled.failure);
  };

  /**
   * The fields and the ingredient list in one write under the version: both
   * land or neither does. The list REPLACES the recipe's, so the form of a
   * recipe over the ingredient limit, which holds part of it, sends nothing.
   */
  const updateRecipe = async (
    id: string,
    { version, ingredientsUnread, ...fields }: RecipeUpdateFields,
  ): Promise<RecipeWriteOutcome> => {
    if (ingredientsUnread) {
      return outcomeOf({
        code: null,
        field: null,
        title: t('labels.error'),
        body: t('recipes.editIngredientsOverLimit', {
          count: MAX_RECIPE_INGREDIENTS,
        }),
      });
    }
    if (version === null) {
      const unread = await settleMutation(
        () => Promise.reject(new UnreadVersionError('Recipe')),
        { ...updateSettle, document: UpdateRecipeDocument },
      );
      return outcomeOf(unread.failure);
    }
    const input = { ...fields, id, version };
    const settled = await update.send(
      { input, ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE },
      { recipe: input },
    );
    return outcomeOf(settled.failure);
  };

  return {
    editable,
    recipeState,
    retryRecipe: () => {
      void rows.refetch();
    },
    /**
     * Reads the recipe as the server now has it, for a form reopening after a
     * conflict; false when it could not, since what the device has is the copy
     * the save was refused against.
     */
    reloadRecipe: rows.refetch,
    createRecipe,
    updateRecipe,
    saving: create.sending || update.sending,
  };
}
