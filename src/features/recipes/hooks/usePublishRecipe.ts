/**
 * Submit, withdraw or unpublish via `updateRecipe(status)`, an absolute set, so
 * idempotent on replay. Submitting lands in PENDING_REVIEW until a moderator
 * approves, which the row shows at once.
 */

import { useApolloClient } from '@apollo/client/react';
import { useTranslation } from '#i18n';
import { RecipeStatus } from '#graphql/generated/schemaTypes';
import { RECIPE_INGREDIENTS_PAGE_SIZE } from '#domain/recipeIngredientsPaging';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { readVersion } from '#apollo/utils/entityWriteChain';
import { heldRecipe } from '#entities/recipe/heldRecipes';
import { alertService } from '#services/alertService';
import { updateRecipeWrite } from '#features/recipes/offline/localWrites';

export function usePublishRecipe() {
  const { t } = useTranslation();
  const client = useApolloClient();
  const publish = useLocalWrite(updateRecipeWrite, {
    fallback: t('labels.failedToUpdateRecipe'),
  });

  /** `true` submits the recipe for review; `false` returns it to a draft. */
  const setSubmitted = async (
    recipeId: string,
    submitted: boolean,
  ): Promise<boolean> => {
    // The held row's, else what the online answer read.
    const version =
      heldRecipe(recipeId)?.version ??
      readVersion(client.cache, { __typename: 'Recipe', id: recipeId });
    if (version === undefined) {
      alertService.alert(t('labels.error'), t('labels.failedToUpdateRecipe'));
      return false;
    }

    const input = {
      id: recipeId,
      status: submitted ? RecipeStatus.Published : RecipeStatus.Draft,
      version,
    };
    const settled = await publish.send(
      { input, ingredientsFirst: RECIPE_INGREDIENTS_PAGE_SIZE },
      { recipe: input },
    );
    return settled.status !== 'failed';
  };

  return { setSubmitted, publishing: publish.sending };
}
