/**
 * The copy's id is minted here as `newRecipeId`, so a queued replay converges
 * on one row. A held recipe is copied on the device at once; one the device
 * does not hold is copied by the server alone, so it needs a connection.
 */

import { useTranslation } from '#i18n';
import type { ForkRecipeInputs } from '#features/recipes/offline/localWrites';
import { forkRecipeWrite } from '#features/recipes/offline/localWrites';
import { heldRecipe, heldRecipeLines } from '#entities/recipe/heldRecipes';
import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useIsApiUnavailable } from '#hooks/app/useIsApiUnavailable';
import { generateEntityId } from '#utils/generateEntityId';
import { useUserId } from '#store/useAppStore';
import { toastService } from '#services/toastService';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';

export function useForkRecipe() {
  const { t } = useTranslation();
  const userId = useUserId();
  const offline = useIsApiUnavailable();
  const fork = useLocalWrite(forkRecipeWrite, {
    fallback: t('recipes.forkFailed'),
  });

  // Returns the forked recipe's id (for navigation) or null on failure.
  const forkRecipe = async (recipeId: string): Promise<string | null> => {
    const source = heldRecipe(recipeId);
    if (!source && offline) {
      toastService.error(t('recipes.forkNeedsConnection'));
      return null;
    }
    // The server copies at most this many lines.
    if (heldRecipeLines(recipeId).length > MAX_RECIPE_INGREDIENTS) {
      toastService.error(
        t('recipes.ingredientsOverLimit', { count: MAX_RECIPE_INGREDIENTS }),
      );
      return null;
    }

    const id = generateEntityId();
    const inputs: ForkRecipeInputs = {
      name: t('recipes.forkCopyName', { name: source?.name ?? '' }),
      ...(userId && { creatorId: userId }),
    };
    const settled = await fork.send(
      { input: { id: recipeId, newRecipeId: id } },
      inputs,
    );

    // Online success or queued offline — the fork is in My Recipes either way.
    return settled.status === 'failed' ? null : id;
  };

  return { forkRecipe, forking: fork.sending };
}
