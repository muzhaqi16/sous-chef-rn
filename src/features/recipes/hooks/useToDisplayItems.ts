import { useTranslation } from '#i18n';
import type { RecipeResult } from '#features/recipes/domain/discovery';
import { toDisplayItems } from '#features/recipes/utils/recipeDisplayItems';

/** `toDisplayItems` over this feature's copy, for a screen of another feature. */
export function useToDisplayItems() {
  const { t } = useTranslation('recipes');
  return (rows: readonly RecipeResult[], saved: ReadonlySet<string>) =>
    toDisplayItems(rows, t, saved);
}
