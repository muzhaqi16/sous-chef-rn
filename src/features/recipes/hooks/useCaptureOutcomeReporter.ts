import { useTranslation } from '#i18n';
import { toastService } from '#services/toastService';
import { useNavigationIntents } from '#platform/screen';
import { feedEngine } from '#apollo/feed/feedEngine';
import type { CaptureOutcome } from '#features/recipes/utils/recipeCaptureOutcome';
import { useRecipeCaptureActions } from '#features/recipes/store/recipeCaptureStore';
import { useRecipeSummaryReader } from '#entities/recipe/recipeData';

/**
 * Tells the user how a capture ended, from whichever tab they are on: a saved
 * recipe to open, a partial read to finish, or why nothing was read.
 */
export function useCaptureOutcomeReporter() {
  const { t } = useTranslation('recipes');
  const { toRecipeDetail, toRecipeCreate } = useNavigationIntents();
  const { settle, markIncomplete } = useRecipeCaptureActions();
  const readSummary = useRecipeSummaryReader();

  return (captureId: string, outcome: CaptureOutcome) => {
    switch (outcome.kind) {
      case 'saved': {
        const { recipe } = outcome;
        settle(captureId, recipe?.id);
        // A recipe the server made: the feed reads the scope it adds.
        if (!outcome.wasAlreadySaved) feedEngine.catchUp();
        if (!recipe) return;
        const named = readSummary(recipe.id);
        const name = named.recipe?.name ?? outcome.draftName;
        // Deleted, here or by the server, or saved with no title read.
        if (named.gone || !name) return;
        toastService.success(
          t(
            outcome.wasAlreadySaved
              ? 'recipes.captureAlreadySaved'
              : 'recipes.captureSaved',
            { name },
          ),
          {
            action: {
              label: t('labels.open'),
              onPress: () => toRecipeDetail({ recipeId: recipe.id }),
            },
          },
        );
        return;
      }
      case 'incomplete':
        // Kept as a row to finish: a missed toast must not lose the draft.
        markIncomplete(captureId);
        toastService.info(t('recipes.captureIncomplete'), {
          action: {
            label: t('recipes.captureFinish'),
            onPress: () => toRecipeCreate({ captureId }),
          },
        });
        return;
      case 'failed':
        settle(captureId);
        toastService.error(t(outcome.copy));
    }
  };
}
