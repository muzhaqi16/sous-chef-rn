import { useTranslation } from '#i18n';
import type { EmptyStateProps } from '#components/molecules/EmptyState';
import { useOfflineAwareError } from '#hooks/app/useOfflineAwareError';
import type { DataState } from '#hooks/app/useDataState';

interface RecipeLoadFailureInput {
  error: string | null;
  /** The recipe is drawn: a failed revalidation then changes nothing. */
  hasData: boolean;
  recipeId: string | undefined;
  /** The device read the recipe, so a missing one is the server's answer. */
  hasRecipe: boolean;
  onRetry: () => void;
}

/**
 * Why a recipe cannot be shown: offline and failed reads are the shared
 * failure views, and a recipe the server does not have is said in its words.
 */
export function useRecipeLoadFailure({
  error,
  hasData,
  recipeId,
  hasRecipe,
  onRetry,
}: RecipeLoadFailureInput): { value: DataState; empty: EmptyStateProps } {
  const { t } = useTranslation('recipes');
  const loadFailure = useOfflineAwareError(error ?? undefined, hasData);
  return {
    value: loadFailure.offline ? 'offline' : error ? 'error' : 'empty',
    empty: {
      icon: 'alert-circle-outline',
      title:
        recipeId && !hasRecipe
          ? t('recipes.recipeNotFoundDb')
          : t('recipes.recipeNotFound'),
      description: t('errors.codes.genericRetry'),
      action: { label: t('labels.tryAgain'), onPress: onRetry },
    },
  };
}
