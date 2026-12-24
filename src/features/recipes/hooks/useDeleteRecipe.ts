import { useLocalWrite } from '#apollo/pendingWrites/useLocalWrite';
import { useTranslation } from '#i18n';
import { deleteRecipeWrite } from '#features/recipes/offline/localWrites';

export function useDeleteRecipe() {
  const { t } = useTranslation('recipes');
  const removeRecipe = useLocalWrite(deleteRecipeWrite, {
    fallback: t('recipes.deleteRecipeFailed'),
    removal: true,
  });

  /** `true` once the recipe is gone or its removal is queued; `false` when refused. */
  const deleteRecipe = async (id: string): Promise<boolean> => {
    const settled = await removeRecipe.send({ input: { id } });
    return settled.status !== 'failed';
  };

  return { deleteRecipe };
}
