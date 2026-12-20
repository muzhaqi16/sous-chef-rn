/**
 * A held recipe is copied on the device at once; one the device does not hold
 * is copied by the server alone, so it needs a connection.
 */

import { useTranslation } from '#i18n';
import {
  heldForkSource,
  useForkRecipeWrite,
} from '#features/recipes/offline/recipeEdits';
import { offerAccount } from '#services/auth/accountOffer';
import { useIsApiUnavailable, useUsesWithoutAccount } from '#store/useAppStore';
import { toastService } from '#services/toastService';
import { MAX_RECIPE_INGREDIENTS } from '#domain/recipeIngredientsPaging';

export function useForkRecipe() {
  const { t } = useTranslation();
  const offline = useIsApiUnavailable();
  const withoutAccount = useUsesWithoutAccount();
  const fork = useForkRecipeWrite();

  // Returns the forked recipe's id (for navigation) or null on failure.
  const forkRecipe = async (recipeId: string): Promise<string | null> => {
    const source = heldForkSource(recipeId);
    if (!source && withoutAccount) {
      offerAccount();
      return null;
    }
    if (!source && offline) {
      toastService.error(t('recipes.forkNeedsConnection'));
      return null;
    }
    // The server copies at most this many lines.
    if (source && source.lineCount > MAX_RECIPE_INGREDIENTS) {
      toastService.error(
        t('recipes.ingredientsOverLimit', { count: MAX_RECIPE_INGREDIENTS }),
      );
      return null;
    }
    return fork.forkRecipe(
      recipeId,
      t('recipes.forkCopyName', { name: source?.name ?? '' }),
    );
  };

  return { forkRecipe, forking: fork.forking };
}
