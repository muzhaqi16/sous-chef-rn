import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { useUserId } from '#store/useAppStore';
import { removeRecipeFromFavoritesWrite } from '#features/recipes/offline/localWrites';

interface UnfavoriteOptions {
  /** The caller's copy for a failure nothing more specific describes. */
  fallback?: string;
  present?: 'alert' | 'toast';
}

export function useUnfavoriteRecipe() {
  const { t } = useTranslation('recipes');
  const viewerId = useUserId() ?? undefined;
  const removeFavorite = useLocalWrite(removeRecipeFromFavoritesWrite, {
    fallback: t('recipes.removeRecipeFailed'),
  });

  /** True when the removal was kept; false when it was refused and reported. */
  const unfavoriteRecipe = async (
    recipeId: string,
    { fallback, present }: UnfavoriteOptions = {},
  ): Promise<boolean> => {
    const settled = await removeFavorite.send(
      { input: { recipeId } },
      { viewerId, now: new Date().toISOString() },
      {
        settle: {
          fallback: fallback ?? t('recipes.removeRecipeFailed'),
          present,
        },
      },
    );
    return settled.status !== 'failed';
  };

  return { unfavoriteRecipe };
}
